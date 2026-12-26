/**
 * How long the athlete's own workouts take, compared with the time model. Each workout is compared
 * with the model for the work that was logged in it, not with its plan. So a workout that was cut
 * short still counts, and planning with the result doesn't change the next measurement.
 *
 * The result stretches or shrinks whole estimates. It never shortens a rest. Pure.
 */
import type { CatalogExercise } from '../catalog/types'
import { activeElapsedSec, type PlannedSetLike } from '../session/state'
import { median } from '../stats/robust'
import { dayNumber, type LocalDate } from '../time/time'
import { estimateSession, type TimedSet } from './timeModel'

/** The last workouts that count, how recent they are, and how many it takes. */
export const PACE_WORKOUTS = 8
export const PACE_DAYS = 56
const ENOUGH = 3
/** Differences this small are noise. */
const NOISE = 0.05
const STEP = 0.05
const RANGE = [0.85, 1.4] as const
/** Outside this, sets were logged afterwards or the workout was left open. */
const BELIEVABLE = [0.5, 2.5] as const
const SHORTEST_SEC = 900
/** Finished long after the last set: the workout was left open. */
const LEFT_OPEN_SEC = 600
const PACK_UP_SEC = 120

export interface TimedWorkout {
  id: string
  localDate: LocalDate
  startedAt: number
  endedAt: number | null
  pauses: readonly { start: number; end: number | null }[]
}

export interface PaceSet {
  sessionId: string
  exerciseId: string
  setType: PlannedSetLike['setType']
  side: PlannedSetLike['side']
  reps: number | null
  durationSec: number | null
  completedAt: number
  planned: PlannedSetLike | null
}

export interface PaceSlot {
  sessionId: string
  exerciseId: string
  prescription: readonly PlannedSetLike[]
}

export interface Pace {
  /** 1 = as the model says, 1.15 = 15% longer. */
  factor: number
  /** Workouts it rests on. */
  workouts: number
}

/** What the model gives for the sets that were logged, warm-up sets left unlogged included. */
function modelledSec(sets: readonly PaceSet[], slots: readonly PaceSlot[], exerciseOf: (id: string) => CatalogExercise | undefined): number {
  const items = [...new Set(sets.map((s) => s.exerciseId))].flatMap((id) => {
    const ex = exerciseOf(id)
    if (!ex) return []
    const mine = sets.filter((s) => s.exerciseId === id)
    const rest = (p: PlannedSetLike | null) => p?.restSec ?? (ex.typical.restSec[0] + ex.typical.restSec[1]) / 2
    const logged = mine.map((s): TimedSet => ({ reps: s.reps ?? s.planned?.targetReps ?? null, durationSec: s.durationSec ?? s.planned?.targetDurationSec ?? null, restSec: rest(s.planned), tempo: s.planned?.tempo ?? null }))
    // Many athletes do the warm-up sets without logging them.
    const planned = slots.find((s) => s.exerciseId === id)?.prescription.filter((p) => p.setType === 'warmup') ?? []
    const silent = planned.slice(mine.filter((s) => s.setType === 'warmup').length)
    return [
      {
        setupSec: ex.typical.setupSec,
        secPerRep: ex.typical.secPerRep,
        perSide: ex.laterality === 'unilateral' && mine.every((s) => s.side === 'both'),
        sets: [...silent.map((p): TimedSet => ({ reps: p.targetReps, durationSec: p.targetDurationSec, restSec: p.restSec, tempo: p.tempo })), ...logged],
      },
    ]
  })
  return estimateSession(items).total
}

/** Workouts recent enough to measure, newest first. */
export const pacedWorkouts = <T extends TimedWorkout & { status: string; deletedAt?: number | null }>(sessions: readonly T[], asOf: LocalDate): T[] =>
  sessions
    .filter((s) => s.status === 'completed' && !s.deletedAt && s.endedAt !== null && dayNumber(asOf) - dayNumber(s.localDate) <= PACE_DAYS && s.localDate <= asOf)
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, PACE_WORKOUTS)

/** Real time divided by the model's, for one workout. Null when its times can't be trusted. */
export function paceOf(workout: TimedWorkout, sets: readonly PaceSet[], slots: readonly PaceSlot[], exerciseOf: (id: string) => CatalogExercise | undefined): number | null {
  const mine = sets.filter((s) => s.sessionId === workout.id)
  if (!mine.length || workout.endedAt === null) return null
  const model = modelledSec(mine, slots.filter((s) => s.sessionId === workout.id), exerciseOf)
  if (model < SHORTEST_SEC) return null
  const last = Math.max(...mine.map((s) => s.completedAt))
  const end = workout.endedAt - last > LEFT_OPEN_SEC * 1000 ? last + PACK_UP_SEC * 1000 : workout.endedAt
  const ratio = activeElapsedSec(workout.startedAt, workout.pauses, end, end) / model
  return ratio >= BELIEVABLE[0] && ratio <= BELIEVABLE[1] ? ratio : null
}

/** The athlete's usual pace, or null with too few workouts to tell. */
export function realPace(workouts: readonly TimedWorkout[], sets: readonly PaceSet[], slots: readonly PaceSlot[], exerciseOf: (id: string) => CatalogExercise | undefined): Pace | null {
  const ratios = workouts.flatMap((w) => paceOf(w, sets, slots, exerciseOf) ?? [])
  if (ratios.length < ENOUGH) return null
  const typical = median(ratios)!
  const factor = Math.abs(typical - 1) < NOISE ? 1 : Math.min(RANGE[1], Math.max(RANGE[0], Math.round(typical / STEP) * STEP))
  return { factor: Math.round(factor * 100) / 100, workouts: ratios.length }
}
