import { getExercise } from '../catalog/catalog'
import { CURATED_EDGES } from '../catalog/graph'
import type { MuscleId } from '../catalog/types'
import { parseComparableKey } from '../lifts/comparable'
import { dayNumber, type LocalDate } from '../time/time'
import { isWorkSet, type AnalyticsSet } from './series'

export interface BenchmarkEvidence {
  id: string
  exerciseId: string
  key: string
  side: AnalyticsSet['side']
  reps: number
  recentKg: number
  previousKg: number | null
  /** The comparable work sets and sessions behind each window's best. */
  recentSource?: { setId: string; sessionId: string }
  previousSource?: { setId: string; sessionId: string }
  recentSessions?: { sessionId: string; localDate: LocalDate }[]
}

/** Best completed loads at exactly the same rep count, for each setup and side. */
export function benchmarkEvidence(
  sets: readonly AnalyticsSet[],
  asOf: LocalDate,
  lookup = getExercise,
): BenchmarkEvidence[] {
  return collectBenchmarks(sets, asOf, 'load', lookup).map(({ recentValue, previousValue, ...row }) => ({
    ...row,
    recentKg: recentValue,
    previousKg: previousValue,
  }))
}

export interface ComparableAssessment extends Omit<BenchmarkEvidence, 'recentKg' | 'previousKg'> {
  recentValue: number
  previousValue: number | null
  rir?: number
  /** Duration comparisons are grouped by fixed external load as well as setup. */
  fixedLoadKg?: number
}

/** Assessments compare strength at the same logged effort, or duration at the same external load. */
export function comparableAssessments(sets: readonly AnalyticsSet[], asOf: LocalDate, lookup = getExercise) {
  return {
    load: collectBenchmarks(sets, asOf, 'effort-matched', lookup),
    duration: collectBenchmarks(sets, asOf, 'duration', lookup),
  }
}

type PendingBenchmark = Omit<ComparableAssessment, 'recentValue'> & { recentValue: number | null }

function collectBenchmarks(
  sets: readonly AnalyticsSet[],
  asOf: LocalDate,
  mode: 'load' | 'effort-matched' | 'duration',
  lookup: typeof getExercise,
): ComparableAssessment[] {
  const end = dayNumber(asOf)
  const loads = new Map<string, PendingBenchmark>()
  for (const set of sets) {
    const age = end - dayNumber(set.localDate)
    if (age < 0 || age >= 84 || set.setType === 'drop') continue
    const exercise = lookup(set.exerciseId)
    if (!exercise || exercise.loadConvention === 'bodyweight-plus') continue
    if (parseComparableKey(set.key).equipmentId === 'unspecified') continue
    const effort = set.rir ?? (set.rpe === null ? null : 10 - set.rpe)
    if (
      mode === 'effort-matched' &&
      (effort == null || !Number.isFinite(effort) || effort < 0 || effort > 3)
    )
      continue
    if (mode === 'duration') {
      if (
        !set.completed ||
        set.setType !== 'timed' ||
        set.durationMeasured !== true ||
        !(set.durationSec && set.durationSec > 0)
      )
        continue
      if (set.loadMeaningful && !(set.loadKg && set.loadKg > 0)) continue
      if (exercise.loadConvention === 'band' || exercise.loadConvention === 'assistance') continue
    } else if (!isWorkSet(set)) continue
    const timed = mode === 'duration'
    const reps = timed ? 0 : set.reps!
    const fixedLoadKg = timed ? (set.loadKg ?? 0) : undefined
    const id = timed
      ? JSON.stringify(['duration', set.key, set.side, fixedLoadKg])
      : JSON.stringify([set.key, set.side, reps])
    const group = mode === 'effort-matched' ? JSON.stringify([id, effort]) : id
    const value = timed ? set.durationSec! : set.loadKg!
    const entry = loads.get(group) ?? {
      id,
      key: set.key,
      exerciseId: set.exerciseId,
      side: set.side,
      reps,
      recentValue: null,
      previousValue: null,
      ...(mode === 'effort-matched' ? { rir: effort! } : {}),
      ...(fixedLoadKg !== undefined ? { fixedLoadKg } : {}),
    }
    const period = age < 28 ? 'recentValue' : 'previousValue'
    if (period === 'recentValue') {
      const sessions = (entry.recentSessions ??= [])
      if (!sessions.some(({ sessionId }) => sessionId === set.sessionId))
        sessions.push({ sessionId: set.sessionId, localDate: set.localDate })
    }
    const source = period === 'recentValue' ? 'recentSource' : 'previousSource'
    if (
      value > (entry[period] ?? 0) ||
      (value === entry[period] && set.id.localeCompare(entry[source]?.setId ?? set.id) < 0)
    ) {
      entry[period] = value
      entry[source] = { setId: set.id, sessionId: set.sessionId }
    }
    loads.set(group, entry)
  }
  return [...loads.values()].filter((e): e is ComparableAssessment => e.recentValue !== null)
}

export function compareBenchmark(evidence: BenchmarkEvidence, targets: Record<string, number>) {
  const personalTarget = targets[evidence.id]
  const targetKg = personalTarget ?? evidence.previousKg
  // Avoid classifying a negligible difference caused by load conversion or rounding.
  const ratio = targetKg === null ? null : evidence.recentKg / targetKg
  const below = ratio !== null && evidence.recentKg + 0.001 < targetKg!
  return { ...evidence, targetKg, personalTarget, ratio, below }
}

export type BenchmarkComparison = ReturnType<typeof compareBenchmark>

/** Explicit targets take priority. Within that group, surface the largest proportional gap. */
export function representativeBenchmark(rows: readonly BenchmarkComparison[]) {
  const comparable = rows.filter((row) => row.ratio !== null)
  return comparable.toSorted(
    (a, b) =>
      Number(b.personalTarget !== undefined) - Number(a.personalTarget !== undefined) ||
      a.ratio! - b.ratio! ||
      a.id.localeCompare(b.id),
  )[0]
}

interface ComparedLift {
  row: BenchmarkComparison
  benchmarkKg: number
  ratio: number
}
interface ExerciseComparisons {
  target?: ComparedLift
  history?: ComparedLift
}
export interface StrengthImbalance {
  lift: ComparedLift
  support: ComparedLift
  muscles: readonly MuscleId[]
  gap: number
  basis: 'targets' | 'history'
  relationship: string
  curated: boolean
  /** Both movements trail their own prior bests. The larger gap may share a recovery cause. */
  bothDeclining: boolean
}

/** Prioritize direct catalog links. Shared-muscle matches indicate a possible weak area only. */
export function strengthImbalances(rows: readonly BenchmarkComparison[]): {
  compared: number
  gaps: StrengthImbalance[]
} {
  const comparable = new Map<string, ExerciseComparisons>()
  for (const row of rows) {
    const entry = comparable.get(row.exerciseId) ?? {}
    if (row.personalTarget !== undefined)
      entry.target = preferComparison(entry.target, row, row.personalTarget)
    if (row.previousKg !== null)
      entry.history = preferComparison(entry.history, row, row.previousKg)
    comparable.set(row.exerciseId, entry)
  }
  const exercises = Array.from(comparable.entries()).flatMap(([id, entry]) => {
    const ex = getExercise(id)
    return ex && (entry.target || entry.history) ? [{ ex, entry }] : []
  })
  const gaps: StrengthImbalance[] = []
  let compared = 0
  for (const { ex: lift, entry: liftRefs } of exercises) {
    for (const { ex: support, entry: supportRefs } of exercises) {
      if (lift.id === support.id) continue
      const edge = CURATED_EDGES.find((item) => item.from === support.id && item.to === lift.id)
      const shared = support.primary.filter(
        (muscle) => lift.primary.includes(muscle) || lift.secondary.includes(muscle),
      )
      if (!edge && shared.length === 0) continue
      const targets = !!liftRefs.target && !!supportRefs.target
      const liftResult = targets ? liftRefs.target : liftRefs.history
      const supportResult = targets ? supportRefs.target : supportRefs.history
      if (!liftResult || !supportResult) continue
      compared++
      const gap = liftResult.ratio - supportResult.ratio
      if (gap + 1e-9 < 0.1) continue
      const bothDeclining = !targets && liftResult.ratio < 1 && supportResult.ratio < 1
      // Require an established support relationship to interpret unequal declines in two lifts.
      if (targets ? supportResult.ratio >= 1 : bothDeclining && edge?.type !== 'supports') continue
      gaps.push({
        lift: liftResult,
        support: supportResult,
        muscles: edge ? support.primary : shared,
        gap,
        basis: targets ? 'targets' : 'history',
        relationship:
          edge?.note ?? 'These exercises share muscles. This is a possible weak area to assess.',
        curated: !!edge,
        bothDeclining,
      })
    }
  }
  gaps.sort(
    (a, b) =>
      Number(b.curated) - Number(a.curated) ||
      b.gap - a.gap ||
      a.lift.row.id.localeCompare(b.lift.row.id) ||
      a.support.row.id.localeCompare(b.support.row.id),
  )
  return { compared, gaps }
}

function preferComparison(
  current: ComparedLift | undefined,
  row: BenchmarkComparison,
  benchmarkKg: number,
) {
  const candidate = { row, benchmarkKg, ratio: row.recentKg / benchmarkKg }
  if (!current) return candidate
  const order =
    Math.abs(row.reps - 6) - Math.abs(current.row.reps - 6) || row.id.localeCompare(current.row.id)
  return order < 0 ? candidate : current
}
