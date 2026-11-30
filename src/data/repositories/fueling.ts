import {
  FuelingDraftSchema,
  FuelingGoalSchema,
  IntakeTotalsSchema,
  MAX_FUELING_KCAL,
  MIN_FUELING_KCAL,
  REVIEW_DAYS,
  balanceLimits,
  fuelingSummary,
  fuelingWeightTrend,
  proteinSuggestion,
  reviewFueling,
  sameMaintenanceInputs,
  startingBalance,
  startingMaintenance,
  type DatedIntake,
  type FuelingDraft,
  type FuelingGoal,
  type IntakeTotals,
} from '../../domain/fueling/fueling'
import { templateById } from '../../domain/planner/templates'
import { getExercise } from '../../domain/catalog/catalog'
import { median } from '../../domain/stats/robust'
import {
  addDays,
  isLocalDate,
  isoWeekKey,
  localDateOf,
  weekStart,
  type LocalDate,
} from '../../domain/time/time'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import { tx, validate, type RepoCtx } from '../repo'
import { parseSetting, SETTINGS } from '../settings'
import { getProfile } from './profile'
import { getActiveProgram } from './programs'

const INTAKE_PREFIX = 'fueling.intake.v1.'

async function strengthDays(db: ApexDB, day: LocalDate) {
  const [program, profile] = await Promise.all([getActiveProgram(db), getProfile(db)])
  const scheduled =
    (program ? templateById(program.templateId)?.days.length : null) ??
    profile?.trainingDaysPerWeek ??
    null
  const currentWeek = weekStart(day)
  const windowStart = addDays(currentWeek, -28)
  if (program && program.startedOn > windowStart)
    return { days: scheduled, basis: 'scheduled' as const }
  const [sessions, sets] = await Promise.all([
    db.sessions.where('localDate').between(windowStart, currentWeek, true, false).toArray(),
    db.sets.where('localDate').between(windowStart, currentWeek, true, false).toArray(),
  ])
  const completed = new Set(
    sessions
      .filter((session) => session.deletedAt === null && session.status === 'completed')
      .map((session) => session.id),
  )
  const daysByWeek = new Map<string, Set<LocalDate>>()
  for (const set of sets) {
    if (
      set.deletedAt !== null ||
      !completed.has(set.sessionId) ||
      !set.completed ||
      set.setType === 'warmup' ||
      (set.reps ?? 0) <= 0
    )
      continue
    const category = getExercise(set.exerciseId)?.category
    if (category !== 'competition' && category !== 'variation' && category !== 'accessory') continue
    const week = isoWeekKey(set.localDate)
    const days = daysByWeek.get(week) ?? new Set<LocalDate>()
    days.add(set.localDate)
    daysByWeek.set(week, days)
  }
  const observed =
    daysByWeek.size >= 3 ? median([...daysByWeek.values()].map((days) => days.size)) : null
  return observed !== null
    ? { days: Math.round(observed), basis: 'completed' as const }
    : { days: scheduled, basis: 'scheduled' as const }
}

async function weighIns(db: ApexDB, day: LocalDate) {
  const rows = await db.bodyMetrics
    .where('localDate')
    .between(addDays(day, -42), day, true, true)
    .toArray()
  return rows
    .filter((w) => w.deletedAt === null)
    .map((w) => ({
      id: w.id,
      localDate: w.localDate,
      at: w.measuredAt,
      kg: w.valueKg,
      morning: w.context === 'morning',
    }))
}

async function recentIntake(db: ApexDB, start: LocalDate, end: LocalDate): Promise<DatedIntake[]> {
  const rows = await db.settings
    .where('key')
    .between(INTAKE_PREFIX + start, INTAKE_PREFIX + end, true, true)
    .toArray()
  return rows.flatMap((row) => {
    const localDate = row.key.slice(INTAKE_PREFIX.length)
    const result = IntakeTotalsSchema.safeParse(row.value)
    return isLocalDate(localDate) &&
      result.success &&
      (result.data.kcal !== null || result.data.proteinG !== null)
      ? [{ ...result.data, localDate }]
      : []
  })
}

export async function readFueling(
  db: ApexDB,
  asOf: LocalDate,
  options?: { sessionsPerWeek?: number | null },
) {
  const [row, weights, intake, training] = await Promise.all([
    db.settings.get(SETTINGS.fuelingGoal.key),
    weighIns(db, asOf),
    recentIntake(db, addDays(asOf, -REVIEW_DAYS), asOf),
    options?.sessionsPerWeek !== undefined
      ? { days: options.sessionsPerWeek, basis: 'scheduled' as const }
      : strengthDays(db, asOf),
  ])
  const sessionsPerWeek = training.days
  const goal = parseSetting(SETTINGS.fuelingGoal, row?.value)
  const { currentKg, enoughData } = fuelingWeightTrend(weights, asOf)
  const summary = goal ? fuelingSummary(goal, currentKg, sessionsPerWeek, enoughData) : null
  return {
    goal,
    revision: row?.updatedAt ?? null,
    summary,
    review: goal && summary ? reviewFueling(goal, summary, asOf, weights, intake) : null,
    intake,
    currentKg,
    sessionsPerWeek,
    trainingBasis: training.basis,
  }
}

export type FuelingState = Awaited<ReturnType<typeof readFueling>>

export async function readIntakeDay(db: ApexDB, date: LocalDate): Promise<IntakeTotals | null> {
  if (!isLocalDate(date)) return null
  const row = await db.settings.get(INTAKE_PREFIX + date)
  const result = IntakeTotalsSchema.safeParse(row?.value)
  return result.success ? result.data : null
}

function asOf(ctx: RepoCtx) {
  return localDateOf(ctx.clock.now(), ctx.clock.timeZone())
}

function checkRevision(previous: number | null, expected: number | null) {
  if (previous !== expected)
    throw new RepoError(
      'conflict',
      'The fueling plan changed in another tab. Open the editor again.',
    )
}

function writeGoal(ctx: RepoCtx, goal: FuelingGoal | null, previous: number | null) {
  return ctx.db.settings.put({
    key: SETTINGS.fuelingGoal.key,
    value: goal,
    updatedAt: Math.max(ctx.clock.now(), (previous ?? -1) + 1),
  })
}

export async function saveFuelingGoal(ctx: RepoCtx, input: FuelingDraft, expected: number | null) {
  const draft = validate(FuelingDraftSchema, input, 'fueling plan')
  const day = asOf(ctx)
  const { db } = ctx
  return tx(
    ctx,
    [db.settings, db.bodyMetrics, db.programs, db.profiles, db.sessions, db.sets],
    async () => {
      const [row, weights, training] = await Promise.all([
        db.settings.get(SETTINGS.fuelingGoal.key),
        weighIns(db, day),
        strengthDays(db, day),
      ])
      const days = training.days
      const revision = row?.updatedAt ?? null
      checkRevision(revision, expected)
      const previous = parseSetting(SETTINGS.fuelingGoal, row?.value)
      const sameWeightGoal = previous?.mode === draft.mode && previous.targetKg === draft.targetKg
      const current =
        fuelingWeightTrend(weights, day).currentKg ?? (sameWeightGoal ? previous.referenceKg : null)
      if (current === null)
        throw new RepoError('validation', 'Log a recent weigh-in to set your plan.')
      if (
        !sameWeightGoal &&
        ((draft.mode === 'gain' && draft.targetKg <= current) ||
          (draft.mode === 'lose' && draft.targetKg >= current))
      )
        throw new RepoError(
          'validation',
          draft.mode === 'gain'
            ? 'Choose a target above your current weight.'
            : 'Choose a target below your current weight.',
        )
      if (
        !sameWeightGoal &&
        draft.mode === 'maintain' &&
        Math.abs(draft.targetKg - current) > current * 0.01
      )
        throw new RepoError('validation', 'Choose a maintenance target near your current weight.')
      if (
        (draft.mode === 'maintain' && draft.pacePctPerWeek !== 0) ||
        (draft.mode === 'gain' && (draft.pacePctPerWeek < 0.1 || draft.pacePctPerWeek > 0.5)) ||
        (draft.mode === 'lose' && (draft.pacePctPerWeek < 0.1 || draft.pacePctPerWeek > 0.75))
      )
        throw new RepoError('validation', 'Choose a pace in the range shown for your goal.')

      const sameMaintenance =
        previous && sameMaintenanceInputs(previous.maintenance, draft.maintenance)
      const maintenanceKcal = sameMaintenance
        ? previous.maintenanceKcal
        : startingMaintenance(current, draft.maintenance)
      const calibrationKcal = sameMaintenance ? previous.calibrationKcal : 0
      const adjustedMaintenance = maintenanceKcal + calibrationKcal
      if (adjustedMaintenance < MIN_FUELING_KCAL || adjustedMaintenance > MAX_FUELING_KCAL)
        throw new RepoError('validation', 'Enter a maintenance intake in the supported range.')
      const balanceKcal =
        draft.balanceKcal ??
        startingBalance(draft.mode, current, draft.pacePctPerWeek, adjustedMaintenance)
      const { min, max } = balanceLimits(draft.mode, adjustedMaintenance)
      if (balanceKcal < min || balanceKcal > max)
        throw new RepoError(
          'validation',
          `Enter a calorie balance between ${min} and ${max} kcal/day.`,
        )

      const energyStable =
        sameWeightGoal &&
        sameMaintenance &&
        previous.pacePctPerWeek === draft.pacePctPerWeek &&
        previous.balanceKcal === balanceKcal
      const next = validate(
        FuelingGoalSchema,
        {
          ...draft,
          version: 1,
          startedOn: sameWeightGoal ? previous.startedOn : day,
          reviewedFrom: energyStable ? previous.reviewedFrom : day,
          referenceKg: energyStable ? previous.referenceKg : current,
          maintenanceKcal,
          calibrationKcal,
          balanceKcal,
          proteinG: draft.proteinG ?? proteinSuggestion(current, draft.mode, days),
          proteinDaysPerWeek: days,
        },
        'fueling plan',
      )
      await writeGoal(ctx, next, revision)
    },
  )
}

export async function stopFuelingGoal(ctx: RepoCtx, expected: number | null) {
  await tx(ctx, [ctx.db.settings], async () => {
    const row = await ctx.db.settings.get(SETTINGS.fuelingGoal.key)
    const revision = row?.updatedAt ?? null
    checkRevision(revision, expected)
    await writeGoal(ctx, null, revision)
  })
}

export async function applyFuelingAdjustment(
  ctx: RepoCtx,
  expected: number | null,
  expectedDelta: number,
) {
  const day = asOf(ctx)
  const { db } = ctx
  await tx(ctx, [db.settings, db.bodyMetrics], async () => {
    const state = await readFueling(db, day, { sessionsPerWeek: null })
    checkRevision(state.revision, expected)
    if (!state.goal || state.review?.deltaKcal !== expectedDelta)
      throw new RepoError(
        'conflict',
        'The fueling review changed. Check the latest recommendation.',
      )
    const next = validate(
      FuelingGoalSchema,
      {
        ...state.goal,
        calibrationKcal: state.goal.calibrationKcal + expectedDelta,
        reviewedFrom: day,
      },
      'fueling review',
    )
    await writeGoal(ctx, next, state.revision)
  })
}

export async function saveIntakeTotals(ctx: RepoCtx, date: LocalDate, input: IntakeTotals) {
  if (!isLocalDate(date) || date > asOf(ctx))
    throw new RepoError('validation', 'Choose today or a past day.')
  const totals = validate(IntakeTotalsSchema, input, 'daily intake')
  const { db } = ctx
  await tx(ctx, [db.settings], async () => {
    // An empty pair records a cleared day, so merging an older backup cannot bring it back.
    const key = INTAKE_PREFIX + date
    const current = await db.settings.get(key)
    await db.settings.put({
      key,
      value: totals,
      updatedAt: Math.max(ctx.clock.now(), (current?.updatedAt ?? -1) + 1),
    })
  })
}
