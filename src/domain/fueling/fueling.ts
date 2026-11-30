import { z } from 'zod'
import { bodyTrend } from '../body/trend'
import { theilSen } from '../stats/robust'
import { dayNumber, isLocalDate, type LocalDate } from '../time/time'
import { roundToStep } from '../units/mass'

const MODES = ['gain', 'maintain', 'lose'] as const
const ACTIVITIES = ['mostly-seated', 'light', 'moderate', 'high'] as const
export const MIN_FUELING_KCAL = 1200
export const MAX_FUELING_KCAL = 8000
export const MAX_DAILY_PROTEIN_G = 800
export const REVIEW_DAYS = 28

const dateSchema = z.string().refine(isLocalDate)
const maintenanceInputs = {
  sex: z.enum(['female', 'male']),
  age: z.number().int().min(18).max(100),
  heightCm: z.number().min(120).max(230),
  activity: z.enum(ACTIVITIES),
}
const MaintenanceInputSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('entered'),
    dailyKcal: z.number().int().min(MIN_FUELING_KCAL).max(MAX_FUELING_KCAL),
  }),
  z.object({ source: z.literal('estimated'), ...maintenanceInputs }),
])

export const FuelingDraftSchema = z.object({
  mode: z.enum(MODES),
  targetKg: z.number().min(20).max(400),
  pacePctPerWeek: z.number().min(0).max(0.75),
  maintenance: MaintenanceInputSchema,
  balanceKcal: z.number().int().min(-500).max(400).nullable(),
  proteinG: z.number().int().min(1).max(MAX_DAILY_PROTEIN_G).nullable(),
})
export type FuelingDraft = z.infer<typeof FuelingDraftSchema>

export const FuelingGoalSchema = FuelingDraftSchema.extend({
  version: z.literal(1),
  startedOn: dateSchema,
  reviewedFrom: dateSchema,
  referenceKg: z.number().min(20).max(400),
  maintenanceKcal: z.number().int().min(MIN_FUELING_KCAL).max(MAX_FUELING_KCAL),
  calibrationKcal: z.number().int().min(-1000).max(1000),
  balanceKcal: z.number().int().min(-500).max(400),
  proteinG: z.number().int().min(1).max(MAX_DAILY_PROTEIN_G),
  proteinDaysPerWeek: z.number().int().min(1).max(7).nullable().optional(),
}).refine((g) => fuelingCalories(g) >= MIN_FUELING_KCAL && fuelingCalories(g) <= MAX_FUELING_KCAL)
export type FuelingGoal = z.infer<typeof FuelingGoalSchema>

export const IntakeTotalsSchema = z.object({
  kcal: z.number().int().min(0).max(12000).nullable(),
  proteinG: z.number().int().min(0).max(MAX_DAILY_PROTEIN_G).nullable(),
})
export type IntakeTotals = z.infer<typeof IntakeTotalsSchema>
export type DatedIntake = IntakeTotals & { localDate: LocalDate }

export interface FuelingWeighIn {
  id: string
  localDate: LocalDate
  at: number
  kg: number
  morning: boolean
}

export const DEFAULT_PACE: Record<FuelingDraft['mode'], number> = {
  gain: 0.25,
  maintain: 0,
  lose: 0.5,
}

const ACTIVITY_MULTIPLIER: Record<(typeof ACTIVITIES)[number], number> = {
  'mostly-seated': 1.25,
  light: 1.45,
  moderate: 1.6,
  high: 1.8,
}

/** Mifflin–St Jeor (PMID 2305711), scaled by total usual activity including regular training. */
export function startingMaintenance(kg: number, inputs: FuelingDraft['maintenance']): number {
  if (inputs.source === 'entered') return inputs.dailyKcal
  const resting =
    10 * kg + 6.25 * inputs.heightCm - 5 * inputs.age + (inputs.sex === 'male' ? 5 : -161)
  return roundToStep(ACTIVITY_MULTIPLIER[inputs.activity] * resting, 50)
}

export function sameMaintenanceInputs(
  a: FuelingDraft['maintenance'],
  b: FuelingDraft['maintenance'],
): boolean {
  if (a.source === 'entered') return b.source === 'entered' && a.dailyKcal === b.dailyKcal
  return (
    b.source === 'estimated' &&
    a.age === b.age &&
    a.sex === b.sex &&
    a.heightCm === b.heightCm &&
    a.activity === b.activity
  )
}

export function balanceLimits(mode: FuelingGoal['mode'], maintenanceKcal: number) {
  return {
    min:
      mode === 'lose'
        ? -Math.min(
            500,
            Math.max(0, maintenanceKcal - MIN_FUELING_KCAL),
            Math.floor(maintenanceKcal * 0.2),
          )
        : 0,
    max: mode === 'gain' ? Math.min(400, Math.max(0, MAX_FUELING_KCAL - maintenanceKcal)) : 0,
  }
}

/** Estimate a starting offset using 7,700 kcal/kg as a coarse scale (not a weight forecast),
 * constrained to a modest range. The follow-up uses observed weight and reported intake. */
export function startingBalance(
  mode: FuelingGoal['mode'],
  kg: number,
  pacePctPerWeek: number,
  maintenanceKcal: number,
) {
  if (mode === 'maintain') return 0
  const estimate = roundToStep(kg * pacePctPerWeek * 11 * (mode === 'gain' ? 1 : -1), 25)
  const { min, max } = balanceLimits(mode, maintenanceKcal)
  return Math.max(min, Math.min(max, estimate))
}

/** Editable block-level suggestion, based on the ISSN daily range (PMID 28642676)
 * and the ~1.6 g/kg starting point (PMID 28698222). */
export function proteinSuggestion(
  kg: number,
  mode: FuelingGoal['mode'],
  sessionsPerWeek: number | null,
) {
  const gramsPerKg = mode === 'lose' ? 2 : (sessionsPerWeek ?? 0) >= 4 ? 1.8 : 1.6
  return roundToStep(kg * gramsPerKg, 5)
}

export function fuelingCalories(goal: {
  maintenanceKcal: number
  calibrationKcal: number
  balanceKcal: number
}): number {
  return goal.maintenanceKcal + goal.calibrationKcal + goal.balanceKcal
}

/** Use one weigh-in per date. Prefer the earliest morning entry over a later same-day reading. */
function dailyWeights(entries: readonly FuelingWeighIn[]): FuelingWeighIn[] {
  const byDate = new Map<LocalDate, FuelingWeighIn>()
  for (const next of entries) {
    const prev = byDate.get(next.localDate)
    if (
      !prev ||
      (next.morning && !prev.morning) ||
      (next.morning === prev.morning && next.at < prev.at)
    )
      byDate.set(next.localDate, next)
  }
  return [...byDate.values()].sort((a, b) => a.localDate.localeCompare(b.localDate))
}

export function fuelingWeightTrend(entries: readonly FuelingWeighIn[], asOf: LocalDate) {
  const end = dayNumber(asOf)
  const days = dailyWeights(
    entries.filter((w) => w.localDate <= asOf && end - dayNumber(w.localDate) <= 42),
  )
  const latest = days.at(-1)
  if (!latest || end - dayNumber(latest.localDate) > 28)
    return { currentKg: null, enoughData: false }
  const trend = bodyTrend(days)
  return {
    currentKg: trend.currentKg,
    enoughData:
      trend.enoughData && dayNumber(latest.localDate) - dayNumber(days[0]!.localDate) >= 7,
  }
}

export function fuelingSummary(
  goal: FuelingGoal,
  currentKg: number | null,
  sessionsPerWeek: number | null,
  enoughWeights = false,
) {
  const targetPaceKgPerWeek =
    ((goal.mode === 'lose' ? -1 : 1) * goal.referenceKg * goal.pacePctPerWeek) / 100
  const reached =
    currentKg === null || !enoughWeights
      ? null
      : goal.mode === 'gain'
        ? currentKg >= goal.targetKg
        : goal.mode === 'lose'
          ? currentKg <= goal.targetKg
          : Math.abs(currentKg - goal.targetKg) <= goal.targetKg * 0.01
  return {
    mode: goal.mode,
    currentKg,
    targetKg: goal.targetKg,
    targetPaceKgPerWeek,
    reached,
    dailyKcal: fuelingCalories(goal),
    maintenanceKcal: goal.maintenanceKcal + goal.calibrationKcal,
    balanceKcal: goal.balanceKcal,
    proteinG: goal.proteinG,
    suggestedProteinG:
      currentKg === null ? null : proteinSuggestion(currentKg, goal.mode, sessionsPerWeek),
  }
}
export type FuelingSummary = ReturnType<typeof fuelingSummary>

export interface FuelingReview {
  status:
    | 'collecting'
    | 'goal-reached'
    | 'follow-target'
    | 'outside-weight-band'
    | 'on-pace'
    | 'uncertain'
    | 'adjust'
    | 'target-limit'
  daysWithIntake: number
  morningWeighIns: number
  kcalAverage: number | null
  paceKgPerWeek: number | null
  deltaKcal: number | null
}

/** Reviews complete days at the same calorie target. Take a small step only when a robust
 * trend is outside the goal band and recent recorded intake is consistent with the target. */
export function reviewFueling(
  goal: FuelingGoal,
  summary: FuelingSummary,
  asOf: LocalDate,
  weights: readonly FuelingWeighIn[],
  intake: readonly DatedIntake[],
): FuelingReview {
  const end = dayNumber(asOf)
  const start = end - REVIEW_DAYS
  const revised = dayNumber(goal.reviewedFrom)
  const inWindow = (day: LocalDate) => {
    const index = dayNumber(day)
    return index >= Math.max(start, revised) && index < end
  }
  const morning = dailyWeights(weights.filter((w) => w.morning && inWindow(w.localDate)))
  const calorieDays = intake.filter((item) => item.kcal !== null && inWindow(item.localDate))
  const kcalAverage = calorieDays.length
    ? Math.round(calorieDays.reduce((sum, item) => sum + item.kcal!, 0) / calorieDays.length)
    : null
  const review: FuelingReview = {
    status: 'collecting',
    daysWithIntake: calorieDays.length,
    morningWeighIns: morning.length,
    kcalAverage,
    paceKgPerWeek: null,
    deltaKcal: null,
  }
  if (summary.reached && goal.mode !== 'maintain') return { ...review, status: 'goal-reached' }

  // Require coverage across each of the four weeks, not clustered in a few days.
  const counts = [0, 1, 2, 3].map((week) => {
    const inWeek = (day: LocalDate) => Math.floor((dayNumber(day) - start) / 7) === week
    return {
      weighs: morning.filter((w) => inWeek(w.localDate)).length,
      intakes: calorieDays.filter((d) => inWeek(d.localDate)).length,
    }
  })
  if (
    revised > start ||
    morning.length < 10 ||
    calorieDays.length < 21 ||
    counts.some((week) => week.weighs < 2 || week.intakes < 4)
  )
    return review

  const trend = theilSen(morning.map((w) => ({ x: dayNumber(w.localDate), y: w.kg })))
  if (!trend || trend.low === null || trend.high === null) return review
  review.paceKgPerWeek = 7 * trend.slope
  const tolerance =
    goal.mode === 'maintain'
      ? goal.referenceKg * 0.0015
      : Math.min(goal.referenceKg * 0.001, Math.abs(summary.targetPaceKgPerWeek) * 0.5)
  const lower = summary.targetPaceKgPerWeek - tolerance
  const upper = summary.targetPaceKgPerWeek + tolerance
  const difference = 7 * trend.high < lower ? 100 : 7 * trend.low > upper ? -100 : null
  if (difference === null) {
    if (review.paceKgPerWeek < lower || review.paceKgPerWeek > upper)
      return { ...review, status: 'uncertain' }
    if (goal.mode === 'maintain' && summary.reached === false)
      return { ...review, status: 'outside-weight-band' }
    return { ...review, status: 'on-pace' }
  }

  if (
    kcalAverage === null ||
    Math.abs(kcalAverage - summary.dailyKcal) > Math.max(125, summary.dailyKcal * 0.08)
  )
    return { ...review, status: 'follow-target' }

  const nextCalories = summary.dailyKcal + difference
  const nextCalibration = goal.calibrationKcal + difference
  const revisedMaintenance = summary.maintenanceKcal + difference
  const { min, max } = balanceLimits(goal.mode, revisedMaintenance)
  if (
    nextCalories < MIN_FUELING_KCAL ||
    nextCalories > MAX_FUELING_KCAL ||
    revisedMaintenance < MIN_FUELING_KCAL ||
    revisedMaintenance > MAX_FUELING_KCAL ||
    Math.abs(nextCalibration) > 1000 ||
    goal.balanceKcal < min ||
    goal.balanceKcal > max
  )
    return { ...review, status: 'target-limit' }

  return { ...review, status: 'adjust', deltaKcal: difference }
}
