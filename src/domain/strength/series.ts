/**
 * Comparable strength series. One point per session per comparable key, derived only from actual
 * logged sets: best estimated max (rep window), best actual single and top load, with evidence IDs.
 * Trends use Theil–Sen with minimum-data rules; forecasts are ranges and only when data allow.
 */
import { dayNumber, type LocalDate } from '../time/time'
import type { StandardLike } from '../lifts/comparable'
import { theilSen } from '../stats/robust'
import { estimate1rm, estimate1rmWithRir, type E1rmMethod } from './e1rm'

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
}

export interface SeriesPoint {
  key: string
  sessionId: string
  localDate: LocalDate
  e1rm: number | null
  e1rmSetId: string | null
  rirE1rm: number | null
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
      let e1rm: number | null = null
      let e1rmSetId: string | null = null
      let rirE1rm: number | null = null
      let bestSingle: number | null = null
      let bestSingleSetId: string | null = null
      let topLoad: number | null = null
      let topSetId: string | null = null
      let topRir: number | null = null
      const rirs: number[] = []
      for (const s of [...ss].sort((a, b) => a.id.localeCompare(b.id))) {
        const e = estimate1rm(s.loadKg!, s.reps!, method, maxReps)
        if (e !== null && (e1rm === null || e > e1rm)) {
          e1rm = e
          e1rmSetId = s.id
        }
        const er = estimate1rmWithRir(
          s.loadKg!,
          s.reps!,
          s.rir ?? (s.rpe !== null ? 10 - s.rpe : null),
          method,
          maxReps,
        )
        if (er !== null && (rirE1rm === null || er > rirE1rm)) rirE1rm = er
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
        e1rm,
        e1rmSetId,
        rirE1rm,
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

export function e1rmTrend(
  points: readonly SeriesPoint[],
  asOf: LocalDate,
  opts: Partial<typeof TREND_DEFAULTS> = {},
): TrendResult {
  const o = { ...TREND_DEFAULTS, ...opts }
  const end = dayNumber(asOf)
  const used = points.filter(
    (p) =>
      p.e1rm !== null &&
      dayNumber(p.localDate) <= end &&
      end - dayNumber(p.localDate) <= o.windowDays,
  )
  const span = used.length
    ? dayNumber(used[used.length - 1]!.localDate) - dayNumber(used[0]!.localDate)
    : 0
  const base = {
    n: used.length,
    spanDays: span,
    evidence: used.map((p) => p.e1rmSetId!).filter(Boolean),
  }
  if (used.length < o.minPoints || span < o.minSpanDays) {
    return {
      status: 'insufficient',
      reason: `Needs at least ${o.minPoints} sessions over ${o.minSpanDays} days with this exact lift and standard.`,
      slopePerWeek: null,
      lowPerWeek: null,
      highPerWeek: null,
      current: used.length ? used[used.length - 1]!.e1rm : null,
      ...base,
    }
  }
  const ts = theilSen(used.map((p) => ({ x: dayNumber(p.localDate), y: p.e1rm! })))!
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

export interface Forecast {
  status: 'insufficient' | 'reached' | 'no-upward-trend' | 'beyond-horizon' | 'range'
  weeksLow?: number
  weeksHigh?: number | null
  note: string
}

/**
 * Scenario range for reaching a target if the recent trend continued. Never a promised date:
 * strength gains typically slow, and the range widens with noise.
 */
export function forecastToTarget(
  trend: TrendResult,
  targetKg: number,
  opts: { minPoints?: number; minSpanDays?: number; maxWeeks?: number } = {},
): Forecast {
  const minPoints = opts.minPoints ?? 6
  const minSpan = opts.minSpanDays ?? 28
  const maxWeeks = opts.maxWeeks ?? 26
  if (
    trend.status !== 'ok' ||
    trend.n < minPoints ||
    trend.spanDays < minSpan ||
    trend.current === null ||
    trend.slopePerWeek === null
  ) {
    return {
      status: 'insufficient',
      note: `A projection needs at least ${minPoints} comparable sessions over ${Math.round(minSpan / 7)} weeks.`,
    }
  }
  const gap = targetKg - trend.current
  if (gap <= 0)
    return {
      status: 'reached',
      note: 'Your estimated max is already at or above this target. Only a confirmed single counts as reaching it.',
    }
  const hi = trend.highPerWeek ?? trend.slopePerWeek
  const lo = trend.lowPerWeek
  if (hi <= 0)
    return {
      status: 'no-upward-trend',
      note: 'No upward trend in the recent window, so no projection is shown.',
    }
  const weeksLow = gap / hi
  const weeksHigh = lo !== null && lo > 0 ? gap / lo : null
  if (weeksLow > maxWeeks)
    return {
      status: 'beyond-horizon',
      note: `At the recent rate this is more than ${maxWeeks} weeks away — too far to project meaningfully.`,
    }
  return {
    status: 'range',
    weeksLow,
    weeksHigh: weeksHigh !== null && weeksHigh <= maxWeeks * 2 ? weeksHigh : null,
    note: 'If the recent trend held. Progress usually slows over time; this is a scenario, not a prediction.',
  }
}
