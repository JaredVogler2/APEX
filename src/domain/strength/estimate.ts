/**
 * One estimated max per lift. Every screen, the plan and the coach use this number, so they can't
 * disagree: the best of the last three workouts with the lift in eight weeks, counting the reps left.
 * After missed reps, the newest workout counts alone.
 *
 *  - Effort counts. Reps left in reserve are part of what a set shows about strength, so 200 × 3 with
 *    2 left is worth more than 200 × 3 to failure. The plan stops short of failure on purpose, so
 *    without this the same sets come out 3 to 7% too low (measured in docs/SCIENCE.md).
 *  - Blank is not zero. When reps left were not logged but every planned rep was done, the set is
 *    assumed to have gone as planned.
 *  - A set the athlete made heavier on purpose isn't a miss. A single at 215 where 5 × 180 was planned
 *    counts as a single at 215.
 *  - It stays an estimate. Only a lifted single counts toward a goal.
 */
import { dayNumber, type LocalDate } from '../time/time'
import { epley } from './e1rm'

/** Estimates look back this far; older sets describe a different athlete. */
export const ESTIMATE_DAYS = 56
const ESTIMATE_WORKOUTS = 3
/** Reserve above this is a guess; count no more than this toward an estimate. */
const MAX_RESERVE = 5
/** High-rep sets say little about a one-rep max, so reps + reserve is capped here. */
const MAX_EFFECTIVE_REPS = 12

export interface EffortSet {
  loadKg: number | null
  reps: number | null
  rir: number | null
  rpe: number | null
  completed: boolean
  failedReps?: number | null
  planned?: PlannedEffort | null
}

/** What the plan asked for, as far as a max is concerned. */
export interface PlannedEffort {
  targetReps: number | null
  targetRir: number | null
  targetLoadKg?: number | null
}

/** Reps left as logged (RIR, or 10 − RPE), or null when the athlete left effort blank. */
export function loggedReserve(s: Pick<EffortSet, 'rir' | 'rpe'>): number | null {
  return s.rir ?? (s.rpe !== null ? Math.max(0, 10 - s.rpe) : null)
}

/** More than this above the planned weight is a choice, not the plates at hand. */
const OTHER_WEIGHT = 1.05

const failed = (s: Pick<EffortSet, 'completed' | 'failedReps'>) => !s.completed || (s.failedReps ?? 0) > 0

type Done = Pick<EffortSet, 'completed' | 'failedReps' | 'reps' | 'rir' | 'rpe' | 'loadKg' | 'planned'>

/**
 * The athlete did another set than the planned one: fewer reps at a clearly heavier weight or, where
 * the plan left the weight open, two or more reps short without failing. It says nothing about the
 * planned reps.
 */
export function anotherSet(s: Done): boolean {
  const { targetReps = null, targetLoadKg = null } = s.planned ?? {}
  // Without a weight of its own there is no other set to do: 5 of 8 pull-ups are 5 of 8.
  if (targetReps === null || s.reps === null || s.reps >= targetReps || !((s.loadKg ?? 0) > 0)) return false
  return targetLoadKg === null ? targetReps - s.reps >= 2 && !failed(s) : s.loadKg! > targetLoadKg * OTHER_WEIGHT
}

/** The attempt failed, or the planned reps weren't there: neither done nor left when the athlete stopped. */
export function missedReps(s: Done): boolean {
  if (failed(s)) return true
  const target = s.planned?.targetReps ?? null
  return target !== null && s.reps !== null && s.reps + (loggedReserve(s) ?? 0) < target && !anotherSet(s)
}

/** Reps left after a set. A blank is taken as planned, but only when the planned reps were done. */
function reserveOf(s: EffortSet): number {
  if (missedReps(s)) return 0
  const target = s.planned?.targetReps ?? null
  return loggedReserve(s) ?? (target !== null && s.reps !== null && s.reps < target ? 0 : (s.planned?.targetRir ?? 0))
}

/** Reps a set showed: those done and those left. */
export const shownReps = (s: EffortSet): number => (s.reps ?? 0) + Math.min(MAX_RESERVE, reserveOf(s))

/** Strength shown by one set, counting reps left. Missed sets had nothing left. */
export function effortEstimate(s: EffortSet): number | null {
  if (s.loadKg === null || !(s.loadKg > 0) || s.reps === null || s.reps < 1) return null
  const reps = Math.min(MAX_EFFECTIVE_REPS, shownReps(s))
  return reps <= 1 ? s.loadKg : epley(s.loadKg, reps)
}

/** The main work of a workout, not what came after it: missing a back-off or drop set says little. */
export const isMainWork = (setType: string) => setType === 'top' || setType === 'working' || setType === 'amrap'

/** What one workout says about a lift. */
export interface WorkoutEstimate {
  localDate: LocalDate
  /** When its last set was done, to order two workouts on one day. */
  at: number
  /** Its best set as an estimated max, counting the reps left. */
  estimate: number | null
  /** Its main work missed planned reps. */
  missed: boolean
}

/** The workouts of the last eight weeks that say something about the lift's max, oldest first. */
export function estimateWorkouts<W extends WorkoutEstimate>(workouts: readonly W[], asOf: LocalDate): W[] {
  const end = dayNumber(asOf)
  return workouts
    .filter((w) => w.estimate !== null && dayNumber(w.localDate) <= end && end - dayNumber(w.localDate) <= ESTIMATE_DAYS)
    .sort((a, b) => a.at - b.at)
}

/** The workout the lift's estimated max comes from, or null without one in the last eight weeks. */
export function estimateNow<W extends WorkoutEstimate>(workouts: readonly W[], asOf: LocalDate): W | null {
  const recent = estimateWorkouts(workouts, asOf).slice(-ESTIMATE_WORKOUTS).reverse()
  if (!recent.length) return null
  return (recent[0]!.missed ? recent.slice(0, 1) : recent).reduce((a, b) => (b.estimate! > a.estimate! ? b : a))
}
