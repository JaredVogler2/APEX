/**
 * Comparable strength series. One point per session per comparable key, derived only from actual
 * logged sets: estimated max with and without the reps left, best actual single and top load, with
 * evidence IDs. Trends use Theil–Sen with minimum-data rules; forecasts are ranges and only when data
 * allow.
 */
import { dayNumber, type LocalDate } from '../time/time'
import type { StandardLike } from '../lifts/comparable'
import { theilSen } from '../stats/robust'
import { estimate1rm, type E1rmMethod } from './e1rm'
import { effortEstimate, isMainWork, missedReps, type EffortSet, type WorkoutEstimate } from './estimate'

export interface AnalyticsSet {
  id: string
  sessionId: string
  exerciseId: string
  key: string
  liftGroup: 'squat' | 'bench' | 'deadlift' | null
  setType: string
  loadKg: number | null
  reps: number | null
  rir: number | null
  rpe: number | null
  completed: boolean
  completedAt: number
  localDate: LocalDate
  verification: 'none' | 'self-confirmed' | 'witnessed' | 'video'
  standard: StandardLike | null
  /** True when more load means harder (excludes assistance, bands, unloaded). */
  loadMeaningful: boolean
  side: 'both' | 'left' | 'right'
  durationSec: number | null
  durationMeasured?: boolean
  failedReps?: number | null
  planned?: EffortSet['planned']
}

/** One workout with a lift. `estimate` counts the reps left; `repsOnly` is what the reps alone show. */
export interface SeriesPoint extends WorkoutEstimate {
  key: string
  sessionId: string
  estimateSetId: string | null
  repsOnly: number | null
  bestSingle: number | null
  bestSingleSetId: string | null
  topLoad: number | null
  topSetId: string | null
  workSets: number
  avgRir: number | null
  /** Reps left on the heaviest set. */
  topRir: number | null
  setIds: string[]
}

const WORK = new Set(['working', 'top', 'backoff', 'amrap', 'drop'])

export function isWorkSet(s: AnalyticsSet): boolean {
  return (
    WORK.has(s.setType) &&
    s.completed &&
    s.loadMeaningful &&
    s.loadKg !== null &&
    s.loadKg > 0 &&
    s.reps !== null &&
    s.reps >= 1
  )
}

export function buildSeries(
  sets: readonly AnalyticsSet[],
  opts: { method?: E1rmMethod; maxReps?: number } = {},
): Map<string, SeriesPoint[]> {
  const method = opts.method ?? 'epley'
  const maxReps = opts.maxReps ?? 8
  const byKeySession = new Map<string, Map<string, AnalyticsSet[]>>()
  for (const s of sets) {
    if (!isWorkSet(s)) continue
    const m = byKeySession.get(s.key) ?? new Map<string, AnalyticsSet[]>()
    m.set(s.sessionId, [...(m.get(s.sessionId) ?? []), s])
    byKeySession.set(s.key, m)
  }
  const out = new Map<string, SeriesPoint[]>()
  for (const [key, sessions] of byKeySession) {
    const pts: SeriesPoint[] = []
    for (const [sessionId, ss] of sessions) {
      let repsOnly: number | null = null
      let estimate: number | null = null
      let estimateSetId: string | null = null
      let bestSingle: number | null = null
      let bestSingleSetId: string | null = null
      let topLoad: number | null = null
      let topSetId: string | null = null
      let topRir: number | null = null
      const rirs: number[] = []
      for (const s of [...ss].sort((a, b) => a.id.localeCompare(b.id))) {
        const e = estimate1rm(s.loadKg!, s.reps!, method, maxReps)
        if (e !== null && (repsOnly === null || e > repsOnly)) repsOnly = e
        const shown = effortEstimate(s)
        if (shown !== null && (estimate === null || shown > estimate)) {
          estimate = shown
          estimateSetId = s.id
        }
        if (s.reps === 1 && (bestSingle === null || s.loadKg! > bestSingle)) {
          bestSingle = s.loadKg
          bestSingleSetId = s.id
        }
        const r = s.rir ?? (s.rpe !== null ? 10 - s.rpe : null)
        if (topLoad === null || s.loadKg! > topLoad) {
          topLoad = s.loadKg
          topSetId = s.id
          topRir = r
        }
        if (r !== null) rirs.push(r)
      }
      const first = ss.reduce((a, b) => (a.completedAt <= b.completedAt ? a : b))
      pts.push({
        key,
        sessionId,
        localDate: first.localDate,
        at: Math.max(...ss.map((s) => s.completedAt)),
        estimate,
        estimateSetId,
        missed: ss.some((s) => isMainWork(s.setType) && missedReps(s)),
        repsOnly,
        bestSingle,
        bestSingleSetId,
        topLoad,
        topSetId,
        workSets: ss.length,
        avgRir: rirs.length ? rirs.reduce((a, b) => a + b, 0) / rirs.length : null,
        topRir,
        setIds: ss.map((s) => s.id),
      })
    }
    pts.sort(
      (a, b) =>
        dayNumber(a.localDate) - dayNumber(b.localDate) || a.sessionId.localeCompare(b.sessionId),
    )
    out.set(key, pts)
  }
  return out
}

export interface TrendResult {
  status: 'insufficient' | 'ok'
  reason?: string
  /** kg per week. */
  slopePerWeek: number | null
  lowPerWeek: number | null
  highPerWeek: number | null
  /** Fitted value at the latest point (kg). */
  current: number | null
  n: number
  spanDays: number
  evidence: string[]
}

export const TREND_DEFAULTS = { minPoints: 4, minSpanDays: 21, windowDays: 84 }

/** The trend of the estimated max. Effort rises through a block, so reps alone would look like progress. */
export function e1rmTrend(
  points: readonly SeriesPoint[],
  asOf: LocalDate,
  opts: Partial<typeof TREND_DEFAULTS> = {},
): TrendResult {
  const o = { ...TREND_DEFAULTS, ...opts }
  const end = dayNumber(asOf)
  const used = points.filter(
    (p) =>
      p.estimate !== null &&
      dayNumber(p.localDate) <= end &&
      end - dayNumber(p.localDate) <= o.windowDays,
  )
  const span = used.length
    ? dayNumber(used[used.length - 1]!.localDate) - dayNumber(used[0]!.localDate)
    : 0
  const base = {
    n: used.length,
    spanDays: span,
    evidence: used.map((p) => p.estimateSetId!).filter(Boolean),
  }
  if (used.length < o.minPoints || span < o.minSpanDays) {
    return {
      status: 'insufficient',
      reason: `Needs at least ${o.minPoints} sessions over ${o.minSpanDays} days with this exact lift and standard.`,
      slopePerWeek: null,
      lowPerWeek: null,
      highPerWeek: null,
      current: used.length ? used[used.length - 1]!.estimate : null,
      ...base,
    }
  }
  const ts = theilSen(used.map((p) => ({ x: dayNumber(p.localDate), y: p.estimate! })))!
  const lastX = dayNumber(used[used.length - 1]!.localDate)
  return {
    status: 'ok',
    slopePerWeek: ts.slope * 7,
    lowPerWeek: ts.low !== null ? ts.low * 7 : null,
    highPerWeek: ts.high !== null ? ts.high * 7 : null,
    current: ts.intercept + ts.slope * lastX,
    ...base,
  }
}
