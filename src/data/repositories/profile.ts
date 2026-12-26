/**
 * Profile, goals, baselines and the atomic onboarding transaction.
 */
import { equipmentPreset, type PresetId } from '../../domain/equipment/presets'
import { goalTitle } from '../../domain/goals/words'
import { templateById } from '../../domain/planner/templates'
import { stamp } from '../../domain/time/time'
import { enteredToKg, type EnteredMass, type MassUnit } from '../../domain/units/mass'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { Baseline, Equipment, Goal, LiftGroup, LiftStandards, Profile, StrengthGoalRecord } from '../records'
import { baseMeta, sourceFor, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import {
  BaselineSchema,
  BodyMetricSchema,
  EquipmentSchema,
  GoalSchema,
  ProfileSchema,
} from '../schema'
import { programRecord } from './programs'

export const PROFILE_ID = 'primary'

export const COMPETITION_STANDARDS: LiftStandards = {
  benchPause: 'paused',
  squatDepth: 'competition',
  deadliftStyle: 'either',
  gear: 'raw',
  deadliftStrapsAllowed: false,
}

export type Experience = Profile['experience']

export interface OnboardingInput {
  unitSystem: MassUnit
  goalPreset: 'apex' | 'general' | 'custom'
  benchTarget: EnteredMass | null
  totalTarget: EnteredMass | null
  bodyMass: EnteredMass | null
  experience: Experience
  trainingDaysPerWeek: number | null
  sessionMinutes: number
  dotsCategory: 'male' | 'female' | null
  /** Optional standing height in cm (for FFMI). */
  heightCm?: number | null
  standards: LiftStandards
  limitationsNote?: string
  baselines: {
    liftGroup: LiftGroup
    exerciseId: string
    entered: EnteredMass
    reps: number
    rir: number | null
    performedOn: string | null
  }[]
  equipmentPreset: PresetId | null
  /** Weekly plan to start with; null or absent starts without one. */
  weeklyPlan?: { templateId: string } | null
}

export async function getProfile(db: ApexDB): Promise<Profile | undefined> {
  return db.profiles.get(PROFILE_ID)
}

export function starterGoals(
  ctx: RepoCtx,
  bench: EnteredMass | null,
  total: EnteredMass | null,
): StrengthGoalRecord[] {
  const goals: StrengthGoalRecord[] = []
  const common = {
    rule: 'actual-single' as const,
    window: { kind: 'rolling-days' as const, days: 365 },
    minVerification: 'self-confirmed' as const,
    includeBaselines: false,
    status: 'active' as const,
    targetDate: null,
    deletedAt: null,
  }
  if (total) {
    goals.push({
      ...baseMeta(ctx),
      ...common,
      kind: 'total',
      lifts: ['squat', 'bench', 'deadlift'],
      title: goalTitle({ kind: 'total', entered: total }),
      targetKg: enteredToKg(total),
      entered: total,
      independent: false,
      priority: 0,
    })
  }
  if (bench) {
    goals.push({
      ...baseMeta(ctx),
      ...common,
      kind: 'lift',
      lifts: ['bench'],
      title: goalTitle({ kind: 'lift', lift: 'bench', entered: bench }),
      targetKg: enteredToKg(bench),
      entered: bench,
      independent: true,
      priority: 1,
    })
  }
  return goals
}

/** General strength has no weight to reach, so its goal is what builds it: training as often as planned. */
export function generalGoals(ctx: RepoCtx, daysPerWeek: number | null | undefined): Goal[] {
  if (!daysPerWeek) return []
  const goal = { kind: 'consistency' as const, daysPerWeek }
  return [{ ...baseMeta(ctx), ...goal, title: goalTitle(goal), status: 'active', priority: 3, targetDate: null, deletedAt: null }]
}

/** Writes profile, goals, baselines, body mass, equipment and the weekly plan atomically. */
export async function completeOnboarding(ctx: RepoCtx, input: OnboardingInput): Promise<Profile> {
  const { db } = ctx
  const s = stamp(ctx.clock)
  const now = s.at
  const profile = validate(
    ProfileSchema,
    {
      id: PROFILE_ID,
      createdAt: now,
      updatedAt: now,
      source: sourceFor(ctx),
      rev: 1,
      unitSystem: input.unitSystem,
      experience: input.experience,
      trainingDaysPerWeek: input.trainingDaysPerWeek,
      preferredDays: [],
      sessionMinutes: input.sessionMinutes,
      dotsCategory: input.dotsCategory,
      heightCm: input.heightCm ?? null,
      liftStandards: input.standards,
      ...(input.limitationsNote ? { limitationsNote: input.limitationsNote } : {}),
      onboardingCompletedAt: now,
    },
    'profile',
  )

  const goals = input.goalPreset === 'general' ? generalGoals(ctx, input.weeklyPlan ? templateById(input.weeklyPlan.templateId)?.daysPerWeek : input.trainingDaysPerWeek) : starterGoals(ctx, input.benchTarget, input.totalTarget)
  goals.forEach((g) => validate(GoalSchema, g, 'goal'))

  const baselines: Baseline[] = input.baselines.map((b) =>
    validate(
      BaselineSchema,
      {
        ...baseMeta(ctx, ctx.db.mode === 'demo' ? 'demo' : 'baseline'),
        deletedAt: null,
        liftGroup: b.liftGroup,
        exerciseId: b.exerciseId,
        loadKg: enteredToKg(b.entered),
        entered: b.entered,
        reps: b.reps,
        rir: b.rir,
        performedOn: b.performedOn,
        standard: standardFor(b.liftGroup, input.standards),
      },
      'baseline',
    ),
  )

  const body = input.bodyMass
    ? validate(
        BodyMetricSchema,
        {
          ...baseMeta(ctx),
          deletedAt: null,
          tz: s.tz,
          localDate: s.localDate,
          kind: 'body-mass',
          valueKg: enteredToKg(input.bodyMass),
          entered: input.bodyMass,
          measuredAt: now,
          context: null,
        },
        'body mass',
      )
    : null

  const equipment: Equipment[] = input.equipmentPreset
    ? equipmentPreset(input.equipmentPreset).map((d) =>
        validate(
          EquipmentSchema,
          { ...baseMeta(ctx), deletedAt: null, available: true, ...d },
          'equipment',
        ),
      )
    : []

  const program = input.weeklyPlan
    ? programRecord(ctx, { templateId: input.weeklyPlan.templateId, minutesPerSession: input.sessionMinutes }, null)
    : null

  return tx(ctx, [db.profiles, db.goals, db.baselines, db.bodyMetrics, db.equipment, db.programs], async () => {
    const existing = await db.profiles.get(PROFILE_ID)
    if (existing?.onboardingCompletedAt)
      throw new RepoError('state', 'Onboarding is already complete.')
    await db.profiles.put(profile)
    if (goals.length) await db.goals.bulkAdd(goals)
    if (baselines.length) await db.baselines.bulkAdd(baselines)
    if (body) await db.bodyMetrics.add(body)
    if (equipment.length) await db.equipment.bulkAdd(equipment)
    if (program) await db.programs.add(program)
    await writeAudit(ctx, {
      entity: 'profile',
      entityId: PROFILE_ID,
      action: 'create',
      summary: `Onboarding: ${goals.length} goals, ${baselines.length} baselines, ${equipment.length} equipment items${program ? `, weekly plan ${program.name}` : ''}`,
    })
    return profile
  })
}

export function standardFor(lift: LiftGroup, st: LiftStandards) {
  switch (lift) {
    case 'bench':
      return { pause: st.benchPause, gear: st.gear }
    case 'squat':
      return { depth: st.squatDepth, gear: st.gear }
    case 'deadlift':
      return { gear: st.gear, straps: false }
  }
}

export async function updateProfile(
  ctx: RepoCtx,
  patch: Partial<Omit<Profile, 'id' | 'rev' | 'createdAt'>>,
): Promise<Profile> {
  return updateRecord(ctx, ctx.db.profiles, ProfileSchema, PROFILE_ID, () => patch, {
    entity: 'profile',
    summary: `Updated ${Object.keys(patch).join(', ')}`,
  })
}

export async function listGoals(db: ApexDB): Promise<Goal[]> {
  const all = await db.goals.toArray()
  return all.filter((g) => g.deletedAt === null).sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt)
}

type OwnFields<G> = G extends Goal ? Omit<G, 'id' | 'createdAt' | 'updatedAt' | 'rev' | 'source'> & { id?: string } : never
/** A goal of any kind; with an `id` it replaces that goal. */
export type GoalInput = OwnFields<Goal>

export async function saveGoal(ctx: RepoCtx, goal: GoalInput): Promise<Goal> {
  if (goal.id) {
    const { id, ...rest } = goal
    return updateRecord(ctx, ctx.db.goals, GoalSchema, id, () => rest, {
      entity: 'goal',
      summary: `Updated goal ${goal.title}`,
    })
  }
  const g = validate(GoalSchema, { ...baseMeta(ctx), ...goal }, 'goal')
  return tx(ctx, [ctx.db.goals], async () => {
    await ctx.db.goals.add(g)
    await writeAudit(ctx, {
      entity: 'goal',
      entityId: g.id,
      action: 'create',
      summary: `Created goal ${g.title}`,
    })
    return g
  })
}

export async function deleteGoal(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.goals, GoalSchema, id, () => ({ deletedAt: ctx.clock.now() }), {
    entity: 'goal',
    summary: 'Deleted goal',
  })
}

/** Takes a removal back. */
export async function restoreGoal(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.goals, GoalSchema, id, () => ({ deletedAt: null }), { entity: 'goal', summary: 'Restored goal' })
}

/** Finished goals leave the plan and stay in the list of reached ones. */
export async function setGoalStatus(ctx: RepoCtx, id: string, status: Goal['status']): Promise<void> {
  await updateRecord(ctx, ctx.db.goals, GoalSchema, id, () => ({ status }), { entity: 'goal', summary: status === 'achieved' ? 'Marked goal as reached' : 'Reopened goal' })
}

export async function listBaselines(db: ApexDB): Promise<Baseline[]> {
  return (await db.baselines.toArray()).filter((b) => b.deletedAt === null)
}

export async function addBaseline(
  ctx: RepoCtx,
  b: OnboardingInput['baselines'][number],
  standards: LiftStandards,
): Promise<Baseline> {
  const rec = validate(
    BaselineSchema,
    {
      ...baseMeta(ctx, ctx.db.mode === 'demo' ? 'demo' : 'baseline'),
      deletedAt: null,
      liftGroup: b.liftGroup,
      exerciseId: b.exerciseId,
      loadKg: enteredToKg(b.entered),
      entered: b.entered,
      reps: b.reps,
      rir: b.rir,
      performedOn: b.performedOn,
      standard: standardFor(b.liftGroup, standards),
    },
    'baseline',
  )
  return tx(ctx, [ctx.db.baselines], async () => {
    await ctx.db.baselines.add(rec)
    await writeAudit(ctx, {
      entity: 'baseline',
      entityId: rec.id,
      action: 'create',
      summary: `Baseline ${b.liftGroup}`,
    })
    return rec
  })
}

export async function deleteBaseline(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(
    ctx,
    ctx.db.baselines,
    BaselineSchema,
    id,
    () => ({ deletedAt: ctx.clock.now() }),
    {
      entity: 'baseline',
      summary: 'Deleted baseline',
    },
  )
}
