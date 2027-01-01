import type { BodyTrendPoint } from '../body/trend'
import { getExercise } from '../catalog/catalog'
import type { CatalogExercise } from '../catalog/types'
import type { SessionPlan } from '../planner/generate'
import { dayNumber, type LocalDate } from '../time/time'
import { estimateItem, setWorkSec, type ItemTime, type TimedSet } from '../timing/timeModel'

export const ENERGY_SOURCE_URL = 'https://pacompendium.com/conditioning-exercise/'

/** Modeled kcal above rest across plausible activity intensities. */
export interface EnergyRange {
  low: number
  high: number
}

interface ExerciseEnergy {
  exerciseId: string
  slotId: string | null
  range: EnergyRange
}

export interface WorkoutEnergy {
  range: EnergyRange
  /** Plan entries follow the final slot order. Logged entries are grouped by slot and exercise. */
  exercises: (ExerciseEnergy | null)[]
  generalWarmup: EnergyRange | null
  unestimatedBlocks: number
}

// The Compendium rates are bout-level activity anchors. Typical inter-set rest lives
// within the exercise bout; it is never added again. Setup and general warm-up are
// separate light-activity assumptions. Nothing is inferred from tonnage.
const ACTIVITY_MET = {
  light: [2.8, 3.5], // 02024, 02030: light and light/moderate calisthenics
  bodyweight: [3, 3.8], // 02056, 02022: general bodyweight and moderate calisthenics
  resistance: [3.5, 6], // 02054, 02050: general and vigorous resistance training
  warmup: [2.3, 3.5], // 02101, 02030: light mobility to easy general activity
  setup: [1, 2.3], // resting to light movement; conservative setup assumption
} as const

function exerciseMet(exercise: CatalogExercise): readonly [number, number] {
  if (exercise.tracking === 'time' && exercise.pattern !== 'carry') return ACTIVITY_MET.light
  if (exercise.category === 'resilience' && exercise.fatigue === 'low') return ACTIVITY_MET.light
  if (exercise.loadConvention === 'none' || exercise.loadConvention === 'band')
    return ACTIVITY_MET.bodyweight
  return ACTIVITY_MET.resistance
}

function validMass(kg: number | null): kg is number {
  return kg !== null && Number.isFinite(kg) && kg > 0
}

function activeKcal(kg: number, sec: number, met: readonly [number, number]): EnergyRange {
  const hours = Math.max(0, sec) / 3600
  return { low: (met[0] - 1) * kg * hours, high: (met[1] - 1) * kg * hours }
}

function sum(a: EnergyRange, b: EnergyRange): EnergyRange {
  return { low: a.low + b.low, high: a.high + b.high }
}

function estimateExercise(
  exercise: CatalogExercise,
  time: Pick<ItemTime, 'work' | 'rest' | 'setup'>,
  kg: number,
): EnergyRange {
  return sum(
    activeKcal(kg, time.work + time.rest, exerciseMet(exercise)),
    activeKcal(kg, time.setup, ACTIVITY_MET.setup),
  )
}

export function energyBodyMassOn(
  points: readonly Pick<BodyTrendPoint, 'kg' | 'at' | 'localDate'>[],
  date: LocalDate,
  at = Infinity,
): { kg: number; localDate: LocalDate; stale: boolean } | null {
  let latest: (typeof points)[number] | undefined
  for (const point of points) {
    if (point.localDate > date || point.at > at) continue
    if (
      !latest ||
      point.localDate > latest.localDate ||
      (point.localDate === latest.localDate && point.at > latest.at)
    )
      latest = point
  }
  if (!latest) return null
  const kg = latest.kg
  return validMass(kg)
    ? { kg, localDate: latest.localDate, stale: dayNumber(date) - dayNumber(latest.localDate) > 30 }
    : null
}

export function estimatePlanEnergy(
  plan: Pick<SessionPlan, 'blocked' | 'slots' | 'estimate'>,
  bodyKg: number | null,
  exerciseOf = getExercise,
): WorkoutEnergy | null {
  if (!validMass(bodyKg) || plan.blocked || !plan.slots.length) return null
  const exercises = plan.slots.map((slot, index) => {
    const exercise = exerciseOf(slot.exerciseId)
    const time = plan.estimate.items[index]
    return exercise && time
      ? {
          exerciseId: slot.exerciseId,
          slotId: null,
          range: estimateExercise(exercise, time, bodyKg),
        }
      : null
  })
  const generalWarmup = activeKcal(bodyKg, plan.estimate.generalWarmup, ACTIVITY_MET.warmup)
  const range = exercises.reduce(
    (total, item) => (item ? sum(total, item.range) : total),
    generalWarmup,
  )
  return {
    range,
    exercises,
    generalWarmup,
    unestimatedBlocks: exercises.filter((item) => item === null).length,
  }
}

export function estimateReferenceEnergy(exercise: CatalogExercise, bodyKg: number | null) {
  const sets = 3
  const reps = Math.round((exercise.typical.repRange[0] + exercise.typical.repRange[1]) / 2)
  const amount = exercise.tracking === 'time' ? (exercise.resilience?.holdSec ?? reps) : reps
  const restSec = Math.round((exercise.typical.restSec[0] + exercise.typical.restSec[1]) / 2)
  const perSide = exercise.laterality === 'unilateral'
  const timed = exercise.tracking === 'time'
  const set: TimedSet = {
    reps: timed ? null : amount,
    durationSec: timed ? amount : null,
    restSec,
    tempo: exercise.resilience?.tempo,
  }
  const time = estimateItem({
    sets: Array.from({ length: sets }, () => set),
    setupSec: exercise.typical.setupSec,
    secPerRep: exercise.typical.secPerRep,
    perSide,
  })
  return {
    sets,
    amount,
    timed,
    restSec,
    perSide,
    range: validMass(bodyKg) ? estimateExercise(exercise, time, bodyKg) : null,
  }
}

interface LoggedSession {
  id: string
  paper?: boolean
  deletedAt: number | null
  status: 'in-progress' | 'completed' | 'abandoned'
  startedAt: number
  endedAt: number | null
  pauses: readonly { start: number; end: number | null }[]
}

interface EnergySet {
  sessionId: string
  slotId: string | null
  exerciseId: string
  order: number
  completed: boolean
  deletedAt: number | null
  completedAt: number
  startedAt: number | null
  reps: number | null
  durationSec: number | null
  tempo: TimedSet['tempo']
  restBeforeSec: number | null
  planned: { restSec: number } | null
}

function activeTime(start: number, end: number, pauses: LoggedSession['pauses']): number {
  let active = Math.max(0, end - start)
  let cursor = start
  for (const pause of pauses) {
    const from = Math.max(cursor, pause.start)
    const until = Math.min(end, pause.end ?? end)
    if (until <= from) continue
    active -= until - from
    cursor = until
  }
  return active / 1000
}

/**
 * Attribute each non-paused time interval at most once. Estimate unmeasured work from
 * reps/tempo and cap inferred rest or setup at ordinary prescription values, so unlogged
 * warm-up and time left idle in the app do not inflate the estimate.
 */
export function estimateLoggedEnergy(
  session: LoggedSession,
  sets: readonly EnergySet[],
  bodyKg: number | null,
  exerciseOf = getExercise,
): WorkoutEnergy | null {
  if (
    !validMass(bodyKg) ||
    session.paper ||
    session.deletedAt !== null ||
    session.status !== 'completed' ||
    session.endedAt === null
  )
    return null
  const end = session.endedAt
  const pauses = session.pauses.toSorted((a, b) => a.start - b.start)
  const chronological = sets
    .filter(
      (set) =>
        set.deletedAt === null &&
        set.sessionId === session.id &&
        set.completedAt >= session.startedAt &&
        set.completedAt <= end,
    )
    .sort((a, b) => a.completedAt - b.completedAt || a.order - b.order)
  const rows = new Map<string, ExerciseEnergy>()
  const unknown = new Set<string>()
  let previous: EnergySet | undefined
  let previousKey: string | undefined
  for (const set of chronological) {
    const gapStart = previous?.completedAt ?? session.startedAt
    const key = JSON.stringify([set.slotId, set.exerciseId])
    const isContinuous = previousKey === key && previous?.completed
    const restLimit = previous?.planned?.restSec
    previous = set
    previousKey = key
    if (
      !set.completed ||
      (!(set.reps && set.reps > 0) && !(set.durationSec && set.durationSec > 0))
    )
      continue
    const exercise = exerciseOf(set.exerciseId)
    if (!exercise) {
      unknown.add(key)
      continue
    }
    const gap = activeTime(gapStart, set.completedAt, pauses)
    const work = Math.min(
      activeTime(Math.max(gapStart, set.startedAt ?? gapStart), set.completedAt, pauses),
      setWorkSec(
        { reps: set.reps, durationSec: set.durationSec, tempo: set.tempo, restSec: 0 },
        exercise.typical.secPerRep,
      ),
    )
    const existing = rows.get(key)
    const remaining = Math.max(0, gap - work)
    const rest =
      existing && isContinuous
        ? Math.min(remaining, restLimit ?? exercise.typical.restSec[1], set.restBeforeSec ?? gap)
        : 0
    const setup = existing ? 0 : Math.min(remaining, exercise.typical.setupSec)
    const range = estimateExercise(exercise, { work, rest, setup }, bodyKg)
    rows.set(key, {
      exerciseId: set.exerciseId,
      slotId: set.slotId,
      range: existing ? sum(existing.range, range) : range,
    })
  }
  if (!rows.size && !unknown.size) return null
  const exercises = [...rows.values()]
  const range = exercises.reduce((total, item) => sum(total, item.range), { low: 0, high: 0 })
  return { range, exercises, generalWarmup: null, unestimatedBlocks: unknown.size }
}

export function formatEnergyRange(range: EnergyRange, step = 5): string {
  const low = Math.floor(range.low / step) * step
  const high = Math.ceil(range.high / step) * step
  if (range.high === 0) return '0'
  if (low === 0) return `≤${high}`
  return low === high ? String(low) : `${low}–${high}`
}
