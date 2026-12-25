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
  planned?: { targetReps: number | null; targetRir: number | null } | null
}

/** Reps left as logged (RIR, or 10 − RPE), or null when the athlete left effort blank. */
export function loggedReserve(s: Pick<EffortSet, 'rir' | 'rpe'>): number | null {
  return s.rir ?? (s.rpe !== null ? Math.max(0, 10 - s.rpe) : null)
}

export function missedReps(s: Pick<EffortSet, 'completed' | 'failedReps' | 'reps' | 'planned'>): boolean {
  return !s.completed || (s.failedReps ?? 0) > 0 || (s.planned?.targetReps != null && s.reps !== null && s.reps < s.planned.targetReps)
}

/** Strength shown by one set, counting reps left. Missed sets had nothing left. */
export function effortEstimate(s: EffortSet): number | null {
  if (s.loadKg === null || !(s.loadKg > 0) || s.reps === null || s.reps < 1) return null
  const reserve = missedReps(s) ? 0 : (loggedReserve(s) ?? s.planned?.targetRir ?? 0)
  const reps = Math.min(MAX_EFFECTIVE_REPS, s.reps + Math.min(MAX_RESERVE, reserve))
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
