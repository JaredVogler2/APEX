/**
 * Coach proposals. The model can only *propose*: every proposal is built and validated by
 * deterministic code (catalog IDs, units, plausible loads, time budget, safety gates, current plan
 * version), shown with before/after, and applied only after the athlete accepts — once, in a
 * repository transaction with an audit entry. A rejected or stale proposal changes nothing.
 */
import { clipReason } from '../app/startPlan'
import { getActiveProgram, startProgram } from '../data/repositories/programs'
import { acceptIntervention } from '../data/repositories/interventions'
import { getProfile, standardFor } from '../data/repositories/profile'
import { getActiveSession, logSet, startSession } from '../data/repositories/sessions'
import { z } from 'zod'
import type { RepoCtx } from '../data/repo'
import type { PlannedSet } from '../data/records'
import { PlannedSetSchema } from '../data/schema'
import { getExercise } from '../domain/catalog/catalog'
import { checkExercise } from '../domain/resilience/safety'
import type { SessionPlan } from '../domain/planner/generate'
import { templateById } from '../domain/planner/templates'
import { formatMass, toKg, type MassUnit } from '../domain/units/mass'
import type { InterventionKind } from '../domain/plateau/interventions'
import type { CoachEnv } from './env'

const ProposalStatusSchema = z.enum(['pending', 'accepted', 'rejected', 'stale', 'failed'])
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>
type LiftKey = 'bench' | 'squat' | 'deadlift'
const LiftKeySchema = z.enum(['bench', 'squat', 'deadlift'])

const ProposalBaseSchema = z.object({
  id: z.string().regex(/^prop_[a-z0-9]{4,40}$/),
  createdAt: z.number().int(),
  status: ProposalStatusSchema,
  reason: z.string().max(300),
  decidedAt: z.number().int().nullable(),
  error: z.string().max(300).nullable(),
})
type ProposalBase = z.infer<typeof ProposalBaseSchema>

const ProgramShapeSchema = z.object({
  templateId: z.string().max(40),
  name: z.string().max(120),
  daysPerWeek: z.number().int().min(1).max(7),
  minutesPerSession: z.number().int().min(15).max(180),
})
export type ProgramShape = z.infer<typeof ProgramShapeSchema>

const ProposalSlotSchema = z.object({
  exerciseId: z.string().max(80),
  exerciseName: z.string().max(120),
  role: z.enum(['main', 'secondary', 'accessory', 'resilience']),
  summary: z.string().max(300),
  prescription: z.array(PlannedSetSchema).max(40),
  rationale: z.string().max(200),
  focusId: z.string().max(80).optional(),
  focusTrial: z.number().int().positive().optional(),
})
export type ProposalSlot = z.infer<typeof ProposalSlotSchema>

/**
 * Runtime schema for proposals (stored with coach messages and re-validated before display or
 * apply, so a corrupted or imported record can never be applied).
 */
export const ProposalSchema = z.discriminatedUnion('kind', [
  ProposalBaseSchema.extend({
    kind: z.literal('program-change'),
    base: z.object({
      programId: z.string().max(80).nullable(),
      version: z.number().int().nullable(),
    }),
    before: ProgramShapeSchema.nullable(),
    after: ProgramShapeSchema,
  }),
  ProposalBaseSchema.extend({
    kind: z.literal('workout'),
    title: z.string().max(120),
    dayKey: z.string().max(40),
    minutes: z.number().int().min(10).max(180),
    estimateSec: z.number().min(0).max(36000),
    programId: z.string().max(80).nullable(),
    slots: z.array(ProposalSlotSchema).min(1).max(20),
    leftOut: z.array(z.string().max(300)).max(10),
    warnings: z.array(z.string().max(300)).max(10),
  }),
  ProposalBaseSchema.extend({
    kind: z.literal('set-log'),
    sessionId: z.string().max(80),
    exerciseId: z.string().max(80),
    exerciseName: z.string().max(120),
    setType: z.enum(['working', 'top', 'backoff', 'warmup', 'amrap']),
    entered: z
      .object({ value: z.number().min(0).max(1500), unit: z.enum(['kg', 'lb']) })
      .nullable(),
    loadKg: z.number().min(0).max(700).nullable(),
    reps: z.number().int().min(1).max(50),
    rir: z.number().min(0).max(10).nullable(),
  }),
  ProposalBaseSchema.extend({
    kind: z.literal('intervention'),
    lift: LiftKeySchema,
    title: z.string().max(200),
    detail: z.string().max(600),
    test: z.string().max(300),
    reviewDays: z.number().int().min(1).max(120),
    draft: z.object({
      liftKey: LiftKeySchema,
      kind: z.string().max(40),
      title: z.string().max(200),
      hypothesis: z.string().max(60).nullable(),
      evidenceIds: z.array(z.string().max(80)).max(200),
      exerciseId: z.string().max(80).nullable(),
      reviewDays: z.number().int().min(1).max(120),
      test: z.string().max(300),
      analysisStatus: z.enum([
        'progressing',
        'stable',
        'plateau',
        'regression',
        'deload',
        'insufficient',
      ]),
    }),
  }),
])
export type Proposal = z.infer<typeof ProposalSchema>

/** Validated proposals from stored JSON; anything invalid is dropped (never applied). */
export function parseProposals(raw: readonly unknown[]): Proposal[] {
  return raw.flatMap((x) => {
    const r = ProposalSchema.safeParse(x)
    return r.success ? [r.data] : []
  })
}

/** A validation failure the model can see (as a tool error) and try to repair. */
export class ProposalError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProposalError'
  }
}

let counter = 0
function newId(now: number): string {
  counter = (counter + 1) % 1e6
  return `prop_${now.toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

export class ProposalStore {
  readonly #items = new Map<string, Proposal>()
  add(p: Proposal): Proposal {
    if (this.#items.size >= 6)
      throw new ProposalError('Too many proposals in one answer; keep the best one or two.')
    this.#items.set(p.id, p)
    return p
  }
  get(id: string): Proposal | undefined {
    return this.#items.get(id)
  }
  list(): Proposal[] {
    return [...this.#items.values()]
  }
}

const base = (env: CoachEnv, reason: string): ProposalBase => ({
  id: newId(env.now),
  createdAt: env.now,
  status: 'pending',
  reason: reason.trim().slice(0, 300),
  decidedAt: null,
  error: null,
})

function shapeOf(templateId: string, minutes: number): ProgramShape | null {
  const t = templateById(templateId)
  return t
    ? { templateId: t.id, name: t.name, daysPerWeek: t.daysPerWeek, minutesPerSession: minutes }
    : null
}

// ---------------------------------------------------------------------------------------------
// Builders (pure; throw ProposalError on anything unsafe or invalid)
// ---------------------------------------------------------------------------------------------

export function buildProgramChange(
  env: CoachEnv,
  input: { templateId: string; minutesPerSession: number; reason: string },
): Proposal {
  const after = shapeOf(input.templateId, input.minutesPerSession)
  if (!after)
    throw new ProposalError(
      `Unknown templateId "${input.templateId}". Use get_program to list templates.`,
    )
  if (
    !Number.isInteger(input.minutesPerSession) ||
    input.minutesPerSession < 15 ||
    input.minutesPerSession > 180
  )
    throw new ProposalError('minutesPerSession must be a whole number from 15 to 180.')
  const days = env.profile?.trainingDaysPerWeek ?? null
  if (days !== null && after.daysPerWeek > days)
    throw new ProposalError(
      `This template needs ${after.daysPerWeek} days a week; the athlete trains ${days}.`,
    )
  const current = env.programs.find((p) => p.status === 'active') ?? null
  const before = current ? shapeOf(current.templateId, current.minutesPerSession) : null
  if (
    before &&
    before.templateId === after.templateId &&
    before.minutesPerSession === after.minutesPerSession
  )
    throw new ProposalError('That is the current plan; nothing would change.')
  return {
    ...base(env, input.reason),
    kind: 'program-change',
    base: { programId: current?.id ?? null, version: current?.version ?? null },
    before,
    after,
  }
}

export function describePrescription(sets: readonly PlannedSet[], unit: MassUnit): string {
  const groups: { label: string; n: number }[] = []
  for (const s of sets) {
    if (s.setType === 'warmup') continue
    const reps = s.targetDurationSec
      ? `${s.targetDurationSec}s`
      : s.targetRepsMax && s.targetRepsMax !== s.targetReps
        ? `${s.targetReps}–${s.targetRepsMax}`
        : `${s.targetReps ?? '?'}`
    const load =
      s.targetLoadKg !== null ? ` @ ${formatMass(s.targetLoadKg, unit, { decimals: 0 })}` : ''
    const rir = s.targetRir !== null ? ` (RIR ${s.targetRir})` : ''
    const label = `${reps}${load}${rir}`
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.n++
    else groups.push({ label, n: 1 })
  }
  return groups.map((g) => `${g.n} × ${g.label}`).join(', ') || 'warm-up only'
}

export function buildWorkout(
  env: CoachEnv,
  plan: SessionPlan,
  input: { minutes: number; reason: string },
): Proposal {
  if (plan.blocked)
    throw new ProposalError('Training is paused by a safety rule; a workout cannot be proposed.')
  if (!plan.slots.length)
    throw new ProposalError('The planner produced no exercises for this budget.')
  if (!plan.feasible)
    throw new ProposalError(
      `Even the essentials do not fit ${input.minutes} minutes; propose a longer session or skip today.`,
    )
  const name = (id: string) => env.exercises.find((e) => e.id === id)?.name ?? id
  return {
    ...base(env, input.reason),
    kind: 'workout',
    title: plan.title,
    dayKey: plan.dayKey,
    minutes: input.minutes,
    estimateSec: plan.estimate.total,
    programId: env.programs.find((p) => p.status === 'active')?.id ?? null,
    slots: plan.slots.map((s) => ({
      exerciseId: s.exerciseId,
      exerciseName: name(s.exerciseId),
      role: s.role,
      summary: describePrescription(s.prescription as PlannedSet[], env.unit),
      prescription: s.prescription as PlannedSet[],
      rationale: clipReason(s.rationale),
      ...(s.focusId ? { focusId: s.focusId, focusTrial: s.focusTrial } : {}),
    })),
    leftOut: plan.trimmed
      .map(
        (t) =>
          `${name(t.exerciseId)}${t.what && t.what !== name(t.exerciseId) ? ` (${t.what})` : ''} — ${t.reason}`,
      )
      .slice(0, 8),
    warnings: plan.warnings.slice(0, 6),
  }
}

export function buildSetLog(
  env: CoachEnv,
  active: { id: string } | undefined,
  input: {
    exerciseId: string
    load: number | null
    reps: number
    rir: number | null
    setType: 'working' | 'top' | 'backoff' | 'warmup' | 'amrap'
    reason: string
  },
  bestEstimateKg: number | null,
): Proposal {
  if (!active)
    throw new ProposalError('No workout is in progress, so there is nothing to log a set into.')
  const ex = env.exercises.find((e) => e.id === input.exerciseId)
  if (!ex) throw new ProposalError(`Unknown exerciseId "${input.exerciseId}".`)
  if (!Number.isInteger(input.reps) || input.reps < 1 || input.reps > 50)
    throw new ProposalError('reps must be 1–50.')
  if (input.rir !== null && (input.rir < 0 || input.rir > 10))
    throw new ProposalError('rir must be 0–10.')
  const check = checkExercise(ex, env.resilience.constraints)
  if (check.mode === 'blocked')
    throw new ProposalError(
      `${ex.name} is paused by a safety rule (${check.reasons[0] ?? 'symptoms'}); it cannot be logged from the coach.`,
    )
  let loadKg: number | null = null
  if (input.load !== null) {
    if (!(input.load >= 0) || input.load > (env.unit === 'lb' ? 1500 : 700))
      throw new ProposalError(`Load ${input.load} ${env.unit} is outside the plausible range.`)
    loadKg = toKg(input.load, env.unit)
    // A load far above the athlete's best estimate is more likely a unit or typing error.
    if (bestEstimateKg !== null && loadKg > bestEstimateKg * 1.15)
      throw new ProposalError(
        `${input.load} ${env.unit} is more than 15% above the best recent estimate (${formatMass(bestEstimateKg, env.unit, { decimals: 0 })}); check the number and unit.`,
      )
  } else if (['total', 'per-hand', 'stack', 'plate-loaded'].includes(ex.loadConvention)) {
    throw new ProposalError(`${ex.name} needs a load.`)
  }
  return {
    ...base(env, input.reason),
    kind: 'set-log',
    sessionId: active.id,
    exerciseId: ex.id,
    exerciseName: ex.name,
    setType: input.setType,
    entered: input.load !== null ? { value: input.load, unit: env.unit } : null,
    loadKg,
    reps: input.reps,
    rir: input.rir,
  }
}

export function buildIntervention(
  env: CoachEnv,
  input: { lift: LiftKey; kind: string; reason: string },
): Proposal {
  const report = env.plateau?.reports.find((r) => r.lift === input.lift)
  if (!report) throw new ProposalError(`No plateau analysis for ${input.lift}.`)
  if (report.analysis.status !== 'plateau' && report.analysis.status !== 'regression')
    throw new ProposalError(`${input.lift} is "${report.analysis.status}"; no change is warranted.`)
  const option = report.options.find((o) => o.kind === input.kind)
  if (!option)
    throw new ProposalError(
      `"${input.kind}" is not one of the safe options for ${input.lift}: ${report.options.map((o) => o.kind).join(', ') || 'none'}.`,
    )
  const active = env.plateau?.interventions.find(
    (i) => i.liftKey === input.lift && i.status === 'active' && i.kind !== 'deload',
  )
  if (active)
    throw new ProposalError(
      `"${active.title}" is already running for ${input.lift}; one change at a time.`,
    )
  return {
    ...base(env, input.reason),
    kind: 'intervention',
    lift: input.lift,
    title: option.title,
    detail: option.detail,
    test: option.test,
    reviewDays: option.reviewDays,
    draft: {
      liftKey: input.lift,
      kind: option.kind,
      title: option.title,
      hypothesis: option.addresses[0] ?? null,
      evidenceIds: report.analysis.evidence.sessionIds.slice(-50),
      exerciseId: option.exerciseId ?? null,
      reviewDays: option.reviewDays,
      test: option.test,
      analysisStatus: report.analysis.status,
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Apply (data layer; only after the athlete accepts)
// ---------------------------------------------------------------------------------------------

export interface ApplyResult {
  proposal: Proposal
  /** Session to open after a workout proposal is accepted. */
  sessionId?: string
}

export async function applyProposal(ctx: RepoCtx, p: Proposal): Promise<ApplyResult> {
  // Applied once: anything already decided is returned unchanged.
  if (p.status !== 'pending') return { proposal: p }
  const now = ctx.clock.now()
  const done = (patch: Partial<ProposalBase>): Proposal =>
    ({ ...p, decidedAt: now, ...patch }) as Proposal
  switch (p.kind) {
    case 'program-change': {
      const current = await getActiveProgram(ctx.db)
      if (
        (current?.id ?? null) !== p.base.programId ||
        (current?.version ?? null) !== p.base.version
      )
        return {
          proposal: done({
            status: 'stale',
            error:
              'The plan changed since this was proposed. Ask again for an up-to-date proposal.',
          }),
        }
      await startProgram(ctx, {
        templateId: p.after.templateId,
        minutesPerSession: p.after.minutesPerSession,
        changeNote: `Coach proposal: ${p.reason}`.slice(0, 200),
        createdBy: 'coach-proposal',
      })
      return { proposal: done({ status: 'accepted' }) }
    }
    case 'workout': {
      if (await getActiveSession(ctx.db))
        return {
          proposal: done({ status: 'failed', error: 'Finish or end the current workout first.' }),
        }
      const s = await startSession(ctx, {
        kind: 'generated',
        title: p.title,
        timeBudgetMin: Math.round(p.minutes),
        programId: p.programId,
        dayKey: p.dayKey,
        planEstimateSec: p.estimateSec,
        slots: p.slots.map((x) => ({
          exerciseId: x.exerciseId,
          equipmentId: null,
          role: x.role,
          prescription: x.prescription,
          supersetGroup: null,
          ...(x.rationale ? { rationale: x.rationale } : {}),
          ...(x.focusId ? { focusId: x.focusId, focusTrial: x.focusTrial } : {}),
        })),
      })
      return { proposal: done({ status: 'accepted' }), sessionId: s.id }
    }
    case 'set-log': {
      const active = await getActiveSession(ctx.db)
      if (!active || active.id !== p.sessionId)
        return {
          proposal: done({ status: 'stale', error: 'That workout is no longer in progress.' }),
        }
      const slot = (await ctx.db.slots.where('sessionId').equals(p.sessionId).toArray()).find(
        (s) => s.exerciseId === p.exerciseId && s.deletedAt === null && s.status !== 'skipped',
      )
      const lift = getExercise(p.exerciseId)?.liftGroup
      const standards = lift ? (await getProfile(ctx.db))?.liftStandards : undefined
      await logSet(ctx, {
        opId: p.id, // idempotent: a repeated accept can never log the set twice
        sessionId: p.sessionId,
        slotId: slot?.id ?? null,
        exerciseId: p.exerciseId,
        equipmentId: null,
        setType: p.setType,
        side: 'both',
        entered: p.entered,
        reps: p.reps,
        durationSec: null,
        durationMeasured: false,
        rir: p.rir,
        rpe: null,
        // Same standard the workout screen records, so the planner can compare this set.
        standard: lift && standards ? standardFor(lift, standards) : null,
        restAfterSec: null,
      })
      return { proposal: done({ status: 'accepted' }) }
    }
    case 'intervention': {
      await acceptIntervention(ctx, { ...p.draft, kind: p.draft.kind as InterventionKind })
      return { proposal: done({ status: 'accepted' }) }
    }
  }
}

export function rejectProposal(p: Proposal, now: number): Proposal {
  return p.status === 'pending' ? ({ ...p, status: 'rejected', decidedAt: now } as Proposal) : p
}
