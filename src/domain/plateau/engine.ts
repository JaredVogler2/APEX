/**
 * Deterministic trend / plateau engine for one comparable series. Observed outcomes only — causes
 * live in diagnose.ts. Explainable, configurable heuristics:
 *
 *  - Uses comparable sessions only (same exercise, standard, equipment key). After an execution
 *    change (standard, equipment, machine) the series restarts from the change.
 *  - Robust Theil–Sen slope with a rank-based interval; noise = 1.4826 × MAD of residuals.
 *  - Recent block (last `recentDays`) vs baseline block (before it) medians.
 *  - A single low session (residual below −outlierZ × noise) is reported, never decisive.
 *  - Same load with more reps counts as progress even when the top load is held.
 *  - Planned deloads are not judged; a clearly lighter period reads as recovery/deload.
 *
 * Statuses: progressing, stable, plateau (potential), regression, deload, insufficient.
 */
import { median, mad, theilSen } from '../stats/robust'
import { dayNumber, fromDayNumber, weekStart, type LocalDate } from '../time/time'

export type PlateauStatus = 'progressing' | 'stable' | 'plateau' | 'regression' | 'deload' | 'insufficient'

export interface PlateauConfig {
  analysisDays: number
  recentDays: number
  minExposures: number
  minSpanDays: number
  plateauMinWeeks: number
  /** Practical progress threshold, % of the series level per week. */
  practicalPctPerWeek: number
  regressionPct: number
  deloadVolumeRatio: number
  outlierZ: number
}

export const PLATEAU_DEFAULTS: PlateauConfig = {
  analysisDays: 84,
  recentDays: 28,
  minExposures: 4,
  minSpanDays: 21,
  plateauMinWeeks: 4,
  practicalPctPerWeek: 0.25,
  regressionPct: 3,
  deloadVolumeRatio: 0.6,
  outlierZ: 2.5,
}

export interface SeriesInput {
  sessionId: string
  localDate: LocalDate
  e1rm: number | null
  e1rmSetId: string | null
  topLoad: number | null
  topSetId: string | null
  avgRir: number | null
  setIds: readonly string[]
}

export interface PlateauContext {
  /** Weekly hard sets for this lift, oldest first (ISO week start dates). */
  weeklyHardSets?: readonly { start: LocalDate; sets: number }[]
  /** Execution changes (standard, equipment, machine) — the series restarts after the latest one. */
  keyChanges?: readonly { date: LocalDate; note: string }[]
  /** Planned deload windows. */
  deloads?: readonly { from: LocalDate; to: LocalDate }[]
  /** Symptoms in areas this lift loads (caution or worse), with dates. */
  symptoms?: readonly { localDate: LocalDate; level: 'caution' | 'stop' | 'urgent' }[]
  /** Formats a mass in kg for explanation text (default "12.5 kg"); numbers stay in kg. */
  formatKg?: (kg: number) => string
}

export interface PlateauAnalysis {
  status: PlateauStatus
  headline: string
  reasons: string[]
  confidence: 'low' | 'medium' | 'high'
  metrics: {
    exposures: number
    spanDays: number
    slopePerWeek: number | null
    slopeLow: number | null
    slopeHigh: number | null
    slopePctPerWeek: number | null
    recentMedian: number | null
    baselineMedian: number | null
    changePct: number | null
    noiseKg: number | null
    best: number | null
    bestDate: LocalDate | null
    weeksSinceBest: number | null
    exposuresSinceBest: number
    rirCoverage: number
    maxGapDays: number | null
    volumeRatio: number | null
    sameLoadGains: number
  }
  outlier: { sessionId: string; localDate: LocalDate; e1rm: number } | null
  sinceChange: { date: LocalDate; note: string } | null
  symptomContext: boolean
  evidence: { sessionIds: string[]; setIds: string[]; points: { sessionId: string; localDate: LocalDate; e1rm: number }[] }
  missing: string[]
}

const r1 = (v: number) => Math.round(v * 10) / 10

function emptyMetrics(): PlateauAnalysis['metrics'] {
  return {
    exposures: 0,
    spanDays: 0,
    slopePerWeek: null,
    slopeLow: null,
    slopeHigh: null,
    slopePctPerWeek: null,
    recentMedian: null,
    baselineMedian: null,
    changePct: null,
    noiseKg: null,
    best: null,
    bestDate: null,
    weeksSinceBest: null,
    exposuresSinceBest: 0,
    rirCoverage: 0,
    maxGapDays: null,
    volumeRatio: null,
    sameLoadGains: 0,
  }
}

export function analyzeSeries(points: readonly SeriesInput[], asOf: LocalDate, ctx: PlateauContext = {}, config: Partial<PlateauConfig> = {}): PlateauAnalysis {
  const c = { ...PLATEAU_DEFAULTS, ...config }
  const fmt = ctx.formatKg ?? ((kg: number) => `${r1(kg)} kg`)
  const signed = (kg: number) => `${kg >= 0 ? '+' : '−'}${fmt(Math.abs(kg))}`
  const end = dayNumber(asOf)
  const start = end - c.analysisDays
  const reasons: string[] = []
  const missing: string[] = []

  // Execution changes inside the window restart the comparable series.
  const change = [...(ctx.keyChanges ?? [])].filter((k) => dayNumber(k.date) > start && dayNumber(k.date) <= end).sort((a, b) => dayNumber(b.date) - dayNumber(a.date))[0] ?? null
  const from = change ? Math.max(start, dayNumber(change.date)) : start
  if (change) reasons.push(`Compared only since ${change.date}: ${change.note}.`)

  const inDeload = (d: number) => (ctx.deloads ?? []).some((w) => d >= dayNumber(w.from) && d <= dayNumber(w.to))
  const all = points
    .filter((p) => p.e1rm !== null && dayNumber(p.localDate) >= from && dayNumber(p.localDate) <= end)
    .sort((a, b) => dayNumber(a.localDate) - dayNumber(b.localDate) || a.sessionId.localeCompare(b.sessionId))
  const pts = all.filter((p) => !inDeload(dayNumber(p.localDate)))
  const evidence = {
    sessionIds: all.map((p) => p.sessionId),
    setIds: all.flatMap((p) => (p.e1rmSetId ? [p.e1rmSetId] : [])),
    points: all.map((p) => ({ sessionId: p.sessionId, localDate: p.localDate, e1rm: p.e1rm! })),
  }
  const symptomContext = (ctx.symptoms ?? []).some((s) => end - dayNumber(s.localDate) <= 14 && end >= dayNumber(s.localDate))
  if (symptomContext) reasons.push('Recent symptoms in areas this lift loads — numbers may reflect that. No load increases until it settles.')

  const metrics = emptyMetrics()
  metrics.exposures = pts.length
  metrics.spanDays = pts.length ? dayNumber(pts[pts.length - 1]!.localDate) - dayNumber(pts[0]!.localDate) : 0
  metrics.rirCoverage = all.length ? all.filter((p) => p.avgRir !== null).length / all.length : 0
  let maxGap: number | null = null
  for (let i = 1; i < pts.length; i++) maxGap = Math.max(maxGap ?? 0, dayNumber(pts[i]!.localDate) - dayNumber(pts[i - 1]!.localDate))
  metrics.maxGapDays = maxGap

  // Volume ratio: last two weeks vs the four before (weekly hard sets for this lift).
  const wk = ctx.weeklyHardSets ?? []
  if (wk.length) {
    const sum = (a: number, b: number) => a + b
    const byStart = new Map(wk.map((w) => [dayNumber(w.start), w.sets]))
    const thisWeekStart = dayNumber(weekStart(asOf))
    const weekSets = (k: number) => byStart.get(thisWeekStart - 7 * k) ?? 0
    const recent = [1, 2].map(weekSets).reduce(sum, 0) / 2
    const prior = [3, 4, 5, 6].map(weekSets).reduce(sum, 0) / 4
    metrics.volumeRatio = prior > 0 ? recent / prior : null
  }

  // Planned deload covering today or the latest exposure: do not judge.
  const lastDay = all.length ? dayNumber(all[all.length - 1]!.localDate) : null
  const activeDeload = (ctx.deloads ?? []).find((w) => (end >= dayNumber(w.from) && end <= dayNumber(w.to) + 3) || (lastDay !== null && lastDay >= dayNumber(w.from) && lastDay <= dayNumber(w.to)))
  if (activeDeload) {
    return { status: 'deload', headline: `Planned deload (${activeDeload.from} to ${activeDeload.to}) — not judged.`, reasons, confidence: 'medium', metrics, outlier: null, sinceChange: change, symptomContext, evidence, missing }
  }

  if (pts.length < c.minExposures || metrics.spanDays < c.minSpanDays) {
    missing.push(`At least ${c.minExposures} comparable sessions over ${Math.round(c.minSpanDays / 7)}+ weeks (have ${pts.length} over ${metrics.spanDays} days).`)
    if (metrics.rirCoverage < 0.5) missing.push('Reps in reserve on top sets.')
    return {
      status: 'insufficient',
      headline: change ? 'Not enough data since the change to judge yet.' : 'Not enough comparable sessions to judge yet.',
      reasons,
      confidence: 'low',
      metrics,
      outlier: null,
      sinceChange: change,
      symptomContext,
      evidence,
      missing,
    }
  }

  const xy = pts.map((p) => ({ x: dayNumber(p.localDate), y: p.e1rm! }))
  const ts = theilSen(xy)!
  const level = median(xy.map((p) => p.y))!
  const resid = xy.map((p) => p.y - (ts.intercept + ts.slope * p.x))
  const noise = Math.max((mad(resid) ?? 0) * 1.4826, level * 0.005)
  metrics.slopePerWeek = r1(ts.slope * 7)
  metrics.slopeLow = ts.low !== null ? r1(ts.low * 7) : null
  metrics.slopeHigh = ts.high !== null ? r1(ts.high * 7) : null
  metrics.slopePctPerWeek = Math.round(((ts.slope * 7) / level) * 1000) / 10

  // A single low latest session is noted, never decisive.
  let outlier: PlateauAnalysis['outlier'] = null
  const lastIdx = pts.length - 1
  if (resid[lastIdx]! < -c.outlierZ * noise) {
    const others = resid.slice(Math.max(0, lastIdx - 3), lastIdx)
    if (others.every((r) => r > -c.outlierZ * noise)) {
      outlier = { sessionId: pts[lastIdx]!.sessionId, localDate: pts[lastIdx]!.localDate, e1rm: pts[lastIdx]!.e1rm! }
      reasons.push(`One low session on ${outlier.localDate} looks like an off day; it isn't counted as a trend.`)
    }
  }
  const use = outlier ? pts.slice(0, -1) : pts
  const recentCut = end - c.recentDays

  // Week-to-week view: each ISO week's best estimate. Mixed rep schemes within a week (volume day,
  // heavy day) give systematically different estimates, so bests and block medians compare weeks.
  const byWeek = new Map<number, SeriesInput>()
  for (const p of use) {
    const wk = dayNumber(weekStart(p.localDate))
    const cur = byWeek.get(wk)
    if (!cur || p.e1rm! > cur.e1rm!) byWeek.set(wk, p)
  }
  const weekly = [...byWeek.entries()].sort((x, y) => x[0] - y[0]).map(([wk, p]) => ({ wk, p }))
  let noiseW = noise
  if (weekly.length >= 3) {
    const wts = theilSen(weekly.map((w) => ({ x: w.wk, y: w.p.e1rm! })))!
    const wres = weekly.map((w) => w.p.e1rm! - (wts.intercept + wts.slope * w.wk))
    noiseW = Math.max((mad(wres) ?? 0) * 1.4826, level * 0.005)
  }
  metrics.noiseKg = r1(noiseW)
  const recentW = weekly.filter((w) => w.wk + 6 > recentCut).map((w) => w.p.e1rm!)
  const baseW = weekly.filter((w) => w.wk + 6 <= recentCut).map((w) => w.p.e1rm!)
  const recentMedian = median(recentW)
  const baselineMedian = median(baseW)
  metrics.recentMedian = recentMedian !== null ? r1(recentMedian) : null
  metrics.baselineMedian = baselineMedian !== null ? r1(baselineMedian) : null
  metrics.changePct = recentMedian !== null && baselineMedian ? Math.round(((recentMedian - baselineMedian) / baselineMedian) * 1000) / 10 : null

  // Last meaningful best: a week whose best beats every earlier week by more than the noise.
  let runMax = weekly[0]!.p.e1rm!
  let bestIdx = 0
  for (let i = 1; i < weekly.length; i++) {
    const v = weekly[i]!.p.e1rm!
    if (v > runMax + noiseW) {
      bestIdx = i
      runMax = v
    } else if (v > runMax) runMax = v
  }
  const bestPoint = weekly[bestIdx]!.p
  metrics.best = r1(Math.max(...use.map((p) => p.e1rm!)))
  metrics.bestDate = bestPoint.localDate
  metrics.weeksSinceBest = Math.floor((end - dayNumber(bestPoint.localDate)) / 7)
  metrics.exposuresSinceBest = use.filter((p) => dayNumber(p.localDate) > dayNumber(bestPoint.localDate)).length
  const recent = use.filter((p) => dayNumber(p.localDate) > recentCut)

  // Same load, more reps: at a top load used in both blocks (±1 kg, ≥ 2 sessions each), the recent
  // median estimate beats the earlier median by more than the noise. Medians keep random swings out.
  let sameLoadGains = 0
  const buckets = new Map<number, { before: number[]; recent: number[] }>()
  for (const p of use) {
    if (p.topLoad === null) continue
    const k = Math.round(p.topLoad)
    const b = buckets.get(k) ?? { before: [], recent: [] }
    if (dayNumber(p.localDate) > end - c.recentDays) b.recent.push(p.e1rm!)
    else b.before.push(p.e1rm!)
    buckets.set(k, b)
  }
  for (const [k, b] of buckets) {
    const near = [k - 1, k, k + 1].map((x) => buckets.get(x)).filter((x): x is { before: number[]; recent: number[] } => !!x)
    const before = near.flatMap((x) => x.before)
    const recent2 = b.recent
    if (before.length >= 2 && recent2.length >= 2 && median(recent2)! - median(before)! > noise) sameLoadGains++
  }
  metrics.sameLoadGains = sameLoadGains

  const rising = (metrics.slopePctPerWeek ?? 0) >= c.practicalPctPerWeek
  const clearRise = (ts.low !== null && ts.low > 0) || (recentMedian !== null && baselineMedian !== null && recentMedian - baselineMedian > noiseW)
  const recentLow = baselineMedian !== null ? recentW.filter((v) => v < baselineMedian - noiseW).length : 0
  const lighter = metrics.volumeRatio !== null && metrics.volumeRatio < c.deloadVolumeRatio

  let status: PlateauStatus
  let headline: string
  if (lighter && recent.length >= 1 && (metrics.changePct ?? 0) <= 0) {
    status = 'deload'
    headline = `Training volume is down ${Math.round((1 - metrics.volumeRatio!) * 100)}% — a lighter period. Judged again once training resumes.`
  } else if ((rising && clearRise) || (sameLoadGains > 0 && (metrics.changePct ?? 0) >= 0)) {
    status = 'progressing'
    headline = sameLoadGains > 0 && !rising ? 'Progressing: more reps at the same loads.' : `Progressing about ${signed(ts.slope * 7)}/week (${metrics.slopePctPerWeek}%/week).`
  } else if (metrics.changePct !== null && metrics.changePct <= -c.regressionPct && recentLow >= 2 && ts.slope < 0) {
    status = 'regression'
    headline = `Down ${Math.abs(metrics.changePct)}% versus the previous ${Math.round((c.analysisDays - c.recentDays) / 7)} weeks.`
  } else if (metrics.weeksSinceBest >= c.plateauMinWeeks && metrics.exposuresSinceBest >= 3) {
    status = 'plateau'
    headline = `Potential plateau: no new best beyond normal variation for ${metrics.weeksSinceBest} weeks (${metrics.exposuresSinceBest} sessions).`
  } else {
    status = 'stable'
    headline = metrics.weeksSinceBest < c.plateauMinWeeks ? 'Holding steady; a recent best is still within a few weeks.' : 'Holding steady.'
  }
  if (symptomContext && (status === 'regression' || status === 'plateau')) headline += ' Recent symptoms come first.'
  reasons.unshift(
    `Robust trend ${signed(ts.slope * 7)}/week${ts.low !== null && ts.high !== null ? ` (plausible ${signed(ts.low * 7)} to ${signed(ts.high * 7)})` : ''}; week-to-week noise about ±${fmt(noiseW)}.`,
  )
  if (metrics.changePct !== null) reasons.push(`Last ${Math.round(c.recentDays / 7)} weeks' median ${fmt(recentMedian!)} vs ${fmt(baselineMedian!)} before (${metrics.changePct >= 0 ? '+' : ''}${metrics.changePct}%).`)
  if (sameLoadGains > 0) reasons.push('More reps at a load used before — progress the top load alone would miss.')
  if (use.length > weekly.length * 1.5) reasons.push('More than one session a week: bests are compared week to week, so a heavy day and a volume day are never pitted against each other.')
  if (metrics.rirCoverage < 0.5) missing.push('Reps in reserve on most top sets (helps separate fatigue from strength).')
  if (maxGap !== null && maxGap > 14) reasons.push(`A ${maxGap}-day gap between sessions in this window.`)

  const confidence: PlateauAnalysis['confidence'] = pts.length >= 8 && metrics.rirCoverage >= 0.6 && (maxGap ?? 0) <= 14 ? 'high' : pts.length >= 5 ? 'medium' : 'low'
  return { status, headline, reasons, confidence, metrics, outlier, sinceChange: change, symptomContext, evidence, missing }
}

export const STATUS_LABEL: Record<PlateauStatus, string> = {
  progressing: 'Progressing',
  stable: 'Stable',
  plateau: 'Potential plateau',
  regression: 'Regression',
  deload: 'Recovery / deload',
  insufficient: 'Not enough data',
}

export function reviewDate(asOf: LocalDate, days: number): LocalDate {
  return fromDayNumber(dayNumber(asOf) + days)
}
