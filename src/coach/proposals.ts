/**
 * Coach proposals. The model can only *propose*: every proposal is built and validated by
 * deterministic code (catalog IDs, units, plausible loads, time budget, safety gates, current plan
 * version), shown with before/after, and applied only after the athlete accepts — once, in a
 * repository transaction with an audit entry. A rejected or stale proposal changes nothing.
 */
import { startPlan } from '../app/planActions'
import { slotDraft } from '../app/startPlan'
import type { PlannerState } from '../app/usePlanner'
import { getActiveProgram } from '../data/repositories/programs'
import { acceptIntervention, isTrial } from '../data/repositories/interventions'
import { acceptPlanEdit, declinePlanEdit, suggestionSettled, type PlanEditDraft } from '../data/repositories/planEdits'
import { getProfile, standardFor } from '../data/repositories/profile'
import { fitSession, getActiveSession, logSet, startSession } from '../data/repositories/sessions'
import { listRestrictions, listSymptoms } from '../data/repositories/symptoms'
import { z } from 'zod'
import type { RepoCtx } from '../data/repo'
import type { PlannedSet, SessionRecord } from '../data/records'
import { PlannedSetSchema } from '../data/schema'
import { getExercise, liftFamily } from '../domain/catalog/catalog'
import { equipmentAvailable, TYPICAL_GYM } from '../domain/catalog/graph'
import { aimText, PLAN_METRICS } from '../domain/planner/editReview'
import { applyEdits, describeEdit, EDIT_KINDS, EDIT_PURPOSES, type EditKind, type EditPurpose, type PlanEdit } from '../domain/planner/edits'
import { addedSets, predictEdit, REVIEW_DAYS, suggestionKeyOf, type SuggestedEdit } from '../domain/planner/suggest'
import type { Limiter, LimiterAction } from '../domain/insights/limiters'
import { checkExercise } from '../domain/resilience/safety'
import type { SessionPlan } from '../domain/planner/generate'
import { templateById } from '../domain/planner/templates'
import { refitWords, type Refit } from '../domain/session/refit'
import { localDateOf } from '../domain/time/time'
import { formatMass, toKg, type MassUnit } from '../domain/units/mass'
import type { InterventionKind } from '../domain/plateau/interventions'
import { optionDetail } from '../domain/plateau/onPlan'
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
  planEditId: z.string().max(80).optional(),
  test: z.boolean().optional(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
  due: z.boolean().optional(),
  chosen: z.boolean().optional(),
})
export type ProposalSlot = z.infer<typeof ProposalSlotSchema>

const PlanEditProposalSchema = ProposalBaseSchema.extend({
  kind: z.literal('plan-edit'),
  /** The plan it was written for; null when the athlete had not started one. */
  base: z.object({ programId: z.string().max(80).nullable(), templateId: z.string().max(40) }),
  title: z.string().max(200),
  /** The plan days it lands on. */
  days: z.array(z.string().max(60)).min(1).max(7),
  purpose: z.enum(EDIT_PURPOSES),
  reviewDays: z.number().int().min(7).max(84),
  suggestionKey: z.string().max(200),
  prediction: z
    .object({
      metric: z.enum(PLAN_METRICS),
      target: z.string().max(80),
      label: z.string().max(120),
      baseline: z.number().min(0).max(2000).nullable(),
      expected: z.number().min(0).max(2000),
    })
    .nullable(),
  edit: z.object({
    kind: z.enum(EDIT_KINDS),
    exerciseId: z.string().max(80),
    withExerciseId: z.string().max(80).nullable(),
    dayKey: z.string().max(40).nullable(),
    sets: z.number().int().min(1).max(8).nullable(),
    timesPerWeek: z.number().int().min(1).max(7).nullable(),
    side: z.enum(['left', 'right']).nullable(),
  }),
})
export type PlanEditProposal = z.infer<typeof PlanEditProposalSchema>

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
    pace: z.number().min(0.5).max(2.5).optional(),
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
      dayKey: z.string().min(1).max(8).optional(),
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
  PlanEditProposalSchema,
  ProposalBaseSchema.extend({
    kind: z.literal('fit-workout'),
    sessionId: z.string().max(80),
    minutesLeft: z.number().int().min(1).max(180),
    /** What it leaves out, in words. Worked out again from the workout as it is when accepted. */
    changes: z.array(z.string().max(400)).min(1).max(3),
    /** Minutes of work that stay. */
    workMinutes: z.number().int().min(0).max(300),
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
    ...(plan.pace !== 1 ? { pace: plan.pace } : {}),
    programId: env.programs.find((p) => p.status === 'active')?.id ?? null,
    slots: plan.slots.map((s) => {
      const { equipmentId: _e, supersetGroup: _g, rationale = '', ...draft } = slotDraft(s)
      return { ...draft, rationale, exerciseName: name(s.exerciseId), summary: describePrescription(draft.prescription, env.unit) }
    }),
    leftOut: plan.trimmed
      .map(
        (t) =>
          `${name(t.exerciseId)}${t.what && t.what !== name(t.exerciseId) ? ` (${t.what})` : ''} — ${t.reason}`,
      )
      .slice(0, 8),
    warnings: plan.warnings.slice(0, 6),
  }
}

/** The rest of the workout in progress, fitted to the time left (see domain/session/refit.ts). */
export function buildFitWorkout(
  env: CoachEnv,
  active: SessionRecord,
  refit: Refit,
  input: { minutesLeft: number; reason: string },
): Proposal {
  const changes = refitWords(refit.changes)
  if (!changes.length) throw new ProposalError('Nothing more can go from this workout.')
  return {
    ...base(env, input.reason),
    kind: 'fit-workout',
    sessionId: active.id,
    minutesLeft: Math.round(input.minutesLeft),
    changes: changes.map((c) => c.slice(0, 400)),
    workMinutes: Math.round(refit.remainingSec / 60),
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
  const active = env.plateau?.interventions.find((i) => i.liftKey === input.lift && isTrial(i))
  if (active)
    throw new ProposalError(
      `"${active.title}" is already running for ${input.lift}; one change at a time.`,
    )
  return {
    ...base(env, input.reason),
    kind: 'intervention',
    lift: input.lift,
    title: option.title,
    detail: optionDetail(option),
    test: option.test,
    reviewDays: option.reviewDays,
    draft: {
      liftKey: input.lift,
      kind: option.kind,
      title: option.title,
      hypothesis: option.addresses[0] ?? null,
      evidenceIds: report.analysis.evidence.sessionIds.slice(-50),
      exerciseId: option.exerciseId ?? null,
      ...(option.dayKey ? { dayKey: option.dayKey } : {}),
      reviewDays: option.reviewDays,
      test: option.test,
      analysisStatus: report.analysis.status,
    },
  }
}

export interface PlanEditInput {
  change: EditKind
  exerciseId: string
  withExerciseId?: string | null
  dayKey?: string | null
  sets?: number | null
  timesPerWeek?: number | null
  side?: 'left' | 'right' | null
  purpose: EditPurpose
  reason: string
}

/** One change to the weekly plan. APEX, not the model, works out the days, the target and the review date. */
export function buildPlanEdit(env: CoachEnv, input: PlanEditInput): Proposal {
  const planner = env.planner
  if (!planner) throw new ProposalError('Planner data is not available yet.')
  const { template } = planner
  const find = (id: string) => {
    const ex = env.exercises.find((e) => e.id === id && !e.deprecated)
    if (!ex) throw new ProposalError(`Unknown exerciseId "${id}".`)
    return ex
  }
  const ex = find(input.exerciseId)
  const incoming = input.change === 'swap' ? find(input.withExerciseId ?? '') : ex
  const day = input.dayKey ? template.days.find((d) => d.key === input.dayKey) : null
  if (input.dayKey && !day)
    throw new ProposalError(`Unknown dayKey "${input.dayKey}". This plan has: ${template.days.map((d) => d.key).join(', ')}.`)
  if (input.change === 'add' || input.change === 'swap') {
    const own = env.equipment.filter((e) => e.deletedAt === null && e.available)
    if (!equipmentAvailable(incoming, own.length ? { kinds: new Set(own.map((e) => e.kind)) } : TYPICAL_GYM))
      throw new ProposalError(`${incoming.name} needs equipment the athlete does not have.`)
    if (planner.input.avoid?.has(incoming.id)) throw new ProposalError(`The athlete asked never to plan ${incoming.name}.`)
    const check = checkExercise(incoming, env.resilience.constraints)
    if (check.mode === 'blocked') throw new ProposalError(`${incoming.name} is paused by a safety rule (${check.reasons[0] ?? 'symptoms'}).`)
  }
  const main = template.days.some((d) => (!day || d.key === day.key) && d.slots.some((s) => s.exerciseId === ex.id && s.role === 'main'))
  if (main && (input.change === 'remove' || (input.change === 'swap' && liftFamily(ex.id) !== liftFamily(incoming.id))))
    throw new ProposalError(`${ex.name} is a main lift. Keep it, or swap it for a variation of the same lift.`)
  if ((input.change === 'sets' || input.side) && !input.side && !input.sets) throw new ProposalError('Say how many sets.')
  if (input.side && ex.laterality === 'bilateral') throw new ProposalError(`${ex.name} is not trained one side at a time.`)
  const edit: PlanEdit = {
    kind: input.change,
    exerciseId: ex.id,
    withExerciseId: input.change === 'swap' ? incoming.id : null,
    dayKey: day?.key ?? null,
    sets: input.side || input.change === 'remove' || input.change === 'swap' ? null : (input.sets ?? (input.change === 'add' ? 3 : null)),
    timesPerWeek: input.change === 'add' && !day ? Math.min(template.days.length, input.timesPerWeek ?? 2) : null,
    side: input.change === 'sets' ? (input.side ?? null) : null,
  }
  if (edit.sets && edit.sets > 6) throw new ProposalError('At most 6 sets of one exercise in a session.')
  const { days, note } = daysOf(env, planner, edit)
  if (!days.length) throw new ProposalError(note ?? 'That would change nothing in the current plan.')
  if (edit.kind === 'add' && !addedSets(template, ex.id, edit.sets ?? 3, days)) throw new ProposalError(`The plan already has that much ${ex.name}.`)
  const prediction = predictEdit(edit, input.purpose, incoming, days, template, planner.measure)
  return planEditProposal(env, planner, {
    ...edit,
    purpose: input.purpose,
    title: describeEdit(edit, (id) => env.exercises.find((e) => e.id === id)?.name ?? id, day?.label),
    reason: input.reason,
    reviewDays: REVIEW_DAYS[input.purpose],
    suggestionKey: suggestionKeyOf(edit, prediction),
    prediction,
  })
}

const daysOf = (env: CoachEnv, planner: PlannerState, edit: PlanEdit) =>
  applyEdits(planner.template, [{ ...edit, id: 'preview' }], (id) => env.exercises.find((e) => e.id === id)).effects[0]!

function planEditProposal(
  env: CoachEnv,
  planner: PlannerState,
  edit: PlanEdit & Pick<SuggestedEdit, 'purpose' | 'title' | 'reason' | 'reviewDays' | 'suggestionKey' | 'prediction'>,
): Proposal {
  if (suggestionSettled(planner.planEdits, edit.suggestionKey, env.asOf))
    throw new ProposalError('The athlete already has a change for this, or turned one down in the last 8 weeks. Suggest something else.')
  const { days } = daysOf(env, planner, edit)
  return {
    ...base(env, edit.reason),
    kind: 'plan-edit',
    base: { programId: env.programs.find((p) => p.status === 'active')?.id ?? null, templateId: planner.baseTemplate.id },
    title: edit.title,
    days: planner.template.days.filter((d) => days.includes(d.key)).map((d) => d.label),
    purpose: edit.purpose,
    reviewDays: edit.reviewDays,
    suggestionKey: edit.suggestionKey,
    prediction: edit.prediction,
    edit: {
      kind: edit.kind,
      exerciseId: edit.exerciseId,
      withExerciseId: edit.withExerciseId ?? null,
      dayKey: edit.dayKey ?? null,
      sets: edit.sets ?? null,
      timesPerWeek: edit.timesPerWeek ?? null,
      side: edit.side ?? null,
    },
  }
}

/** A suggested change with the tool that can propose it and what to pass. */
export function describeAction(a: LimiterAction, unit: MassUnit) {
  if (a.type === 'edit') {
    const { kind, exerciseId, withExerciseId, dayKey, sets, timesPerWeek, side, purpose } = a.edit
    const args = { change: kind, exerciseId, withExerciseId, dayKey, sets, timesPerWeek, side, purpose }
    return {
      title: a.edit.title,
      detail: `${a.edit.reason} ${a.edit.cost}`.trim(),
      test: a.edit.prediction && `Aim: ${aimText(a.edit.prediction, (kg) => formatMass(kg, unit, { decimals: 0 }))}.`,
      reviewDays: a.edit.reviewDays,
      tool: 'propose_plan_edit',
      arguments: Object.fromEntries(Object.entries(args).filter(([, v]) => v !== null && v !== undefined)),
    }
  }
  const { title, detail, test, reviewDays } = a
  const about = { title, detail, test, reviewDays }
  if (a.type === 'trial' && a.lift !== 'all') return { ...about, tool: 'propose_intervention', arguments: { lift: a.lift, kind: a.kind } }
  if (a.type === 'plan') return { ...about, tool: 'propose_program_change', arguments: { templateId: a.templateId, minutesPerSession: a.minutes } }
  return { ...about, tool: null, where: a.type === 'open' ? a.to : 'progress' }
}

/** The change APEX suggests for a finding, as a proposal. Null when there is nothing to accept here. */
export function buildFromLimiter(env: CoachEnv, item: Limiter): Proposal | null {
  const { action } = item
  if (action?.type === 'edit' && env.planner) return planEditProposal(env, env.planner, action.edit)
  if (action?.type === 'plan') return buildProgramChange(env, { templateId: action.templateId, minutesPerSession: action.minutes, reason: item.why })
  if (action?.type === 'trial' && action.lift !== 'all') return buildIntervention(env, { lift: action.lift, kind: action.kind, reason: item.why })
  return null
}

export const planEditDraft = (p: PlanEditProposal): PlanEditDraft => ({
  ...p.edit,
  purpose: p.purpose,
  origin: 'coach',
  title: p.title,
  reason: p.reason,
  suggestionKey: p.suggestionKey,
  prediction: p.prediction,
  reviewDays: p.reviewDays,
})

// ---------------------------------------------------------------------------------------------
// Apply (data layer; only after the athlete accepts)
// ---------------------------------------------------------------------------------------------

/** "20 minutes left" is only true for so long. */
const FIT_HOLDS_MIN = 15

/** A planned workout is for its moment: that day and plan, and what APEX knew of pain, limits and training then. */
async function workoutIsOld({ db, clock }: RepoCtx, p: Extract<Proposal, { kind: 'workout' }>): Promise<boolean> {
  const day = (at: number) => localDateOf(at, clock.timeZone())
  if (day(p.createdAt) !== day(clock.now()) || ((await getActiveProgram(db))?.id ?? null) !== p.programId) return true
  const trained = await db.sessions.where('startedAt').above(p.createdAt).filter((s) => s.status === 'completed' && s.deletedAt === null).count()
  return trained > 0 || [...(await listSymptoms(db)), ...(await listRestrictions(db))].some((x) => x.updatedAt > p.createdAt)
}

export interface ApplyResult {
  proposal: Proposal
  /** The workout to open next. */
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
      await startPlan(ctx, {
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
      if (await workoutIsOld(ctx, p))
        return {
          proposal: done({
            status: 'stale',
            error: 'Something changed since this was planned: the day, your plan, your training, or what you told APEX about pain and limits. Ask again for an up-to-date workout.',
          }),
        }
      const s = await startSession(ctx, {
        kind: 'generated',
        title: p.title,
        timeBudgetMin: Math.round(p.minutes),
        programId: p.programId,
        dayKey: p.dayKey,
        planEstimateSec: p.estimateSec,
        ...(p.pace ? { pace: p.pace } : {}),
        slots: p.slots.map(({ exerciseName: _n, summary: _s, ...x }) => ({ ...x, equipmentId: null, supersetGroup: null })),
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
    case 'fit-workout': {
      const waited = (now - p.createdAt) / 60_000
      if ((await getActiveSession(ctx.db))?.id !== p.sessionId || waited > FIT_HOLDS_MIN)
        return {
          proposal: done({ status: 'stale', error: 'Your workout has moved on since. Ask again, or set the time in the workout itself.' }),
        }
      await fitSession(ctx, p.sessionId, Math.max(0, p.minutesLeft - waited))
      return { proposal: done({ status: 'accepted' }), sessionId: p.sessionId }
    }
    case 'intervention': {
      await acceptIntervention(ctx, { ...p.draft, kind: p.draft.kind as InterventionKind })
      return { proposal: done({ status: 'accepted' }) }
    }
    case 'plan-edit': {
      if (((await getActiveProgram(ctx.db))?.id ?? null) !== p.base.programId)
        return {
          proposal: done({
            status: 'stale',
            error: 'Your plan changed since this was proposed. Ask again for an up-to-date proposal.',
          }),
        }
      await acceptPlanEdit(ctx, planEditDraft(p), p.base.templateId)
      return { proposal: done({ status: 'accepted' }) }
    }
  }
}

/** Declining a plan change is remembered, so the same idea stays away for a while. */
export async function declineProposal(ctx: RepoCtx, p: Proposal): Promise<Proposal> {
  if (p.status === 'pending' && p.kind === 'plan-edit') await declinePlanEdit(ctx, planEditDraft(p))
  return rejectProposal(p, ctx.clock.now())
}

export function rejectProposal(p: Proposal, now: number): Proposal {
  return p.status === 'pending' ? ({ ...p, status: 'rejected', decidedAt: now } as Proposal) : p
}

/** Adds the change of a finding to an answer, and says so; one that is no longer safe or possible is left out. */
export function offerLimiter(env: CoachEnv, store: ProposalStore, item: Limiter): boolean {
  try {
    const p = buildFromLimiter(env, item)
    if (p) store.add(p)
    return p !== null
  } catch (e) {
    if (!(e instanceof ProposalError)) throw e
    return false
  }
}
