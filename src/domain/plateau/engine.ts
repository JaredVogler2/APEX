/**
 * Deterministic trend / plateau engine for one comparable series. Observed outcomes only — causes
 * live in diagnose.ts. Explainable, configurable heuristics:
 *
 *  - Uses comparable sessions only (same exercise, standard, equipment key). After an execution
 *    change (standard, equipment, machine) the series restarts from the change.
 *  - Whether a lift gained over the last four weeks is a matter of odds (odds.ts). It is called stalled,
 *    or going down, when that is more likely than not, and progressing when the log shows a rise and
 *    the odds are for it. What lies between is said to be unclear. The odds also say how sure a call is.
 *  - Stronger lifters gain more slowly, so the same flat weeks say less about them (FOR_LEVEL).
 *  - Robust Theil–Sen slope with a rank-based interval; noise = 1.4826 × MAD of residuals.
 *  - A single low session (residual below −outlierZ × noise) is reported, never decisive.
 *  - Same load with more reps counts as progress even when the top load is held.
 *  - Planned lighter weeks are not judged; a clearly lighter period reads as one.
 *  - The lighter fourth week of a plan never counts against a lift; a new best in one still counts.
 *  - Time away isn't a stall, and the first three weeks back aren't a loss of strength.
 *  - A lift is judged on the day it was last trained, so a rest day never changes the answer. Today only
 *    decides whether a lighter week is on, and whether the lift was trained lately at all.
 *
 * Statuses: progressing, stable (unclear), plateau (potential), regression, deload, insufficient.
 */
import { median, mad, theilSen } from '../stats/robust'
import { LEVEL_OF, typicalPctPerWeek } from '../strength/typicalGains'
import { dayNumber, formatLocalDate, fromDayNumber, weekStart, type LocalDate } from '../time/time'
import { liftOdds, type LiftOdds } from './odds'

export type PlateauStatus = 'progressing' | 'stable' | 'plateau' | 'regression' | 'deload' | 'insufficient'

export interface PlateauConfig {
  analysisDays: number
  recentDays: number
  minExposures: number
  minSpanDays: number
  /** What lifters of this level usually gain, % per week. */
  usualPctPerWeek: number
  deloadVolumeRatio: number
  outlierZ: number
}

export const PLATEAU_DEFAULTS: PlateauConfig = {
  analysisDays: 84,
  recentDays: 28,
  minExposures: 4,
  minSpanDays: 21,
  usualPctPerWeek: typicalPctPerWeek(LEVEL_OF.novice),
  deloadVolumeRatio: 0.6,
  outlierZ: 2.5,
}

export type TrainingLevel = 'novice' | 'intermediate' | 'advanced'

/**
 * Stronger lifters improve more slowly, so a flat stretch means less. Between meets, novices usually
 * gain about 0.4% a week, intermediates 0.25% and advanced lifters 0.13% (typicalGains.ts).
 */
export const FOR_LEVEL: Record<TrainingLevel, Partial<PlateauConfig>> = {
  novice: {},
  intermediate: { usualPctPerWeek: typicalPctPerWeek(LEVEL_OF.intermediate) },
  advanced: { usualPctPerWeek: typicalPctPerWeek(LEVEL_OF.advanced) },
}
/** Odds from which a lift counts as stalled, from which that is likely instead of possible, and clear. */
const STALLED = { possible: 0.5, likely: 0.6, clear: 0.8 } as const
/** Odds from which a visible rise counts as progress, and from which that is clear. */
const GAINING = { likely: 0.7, clear: 0.85 } as const
/** A workout without logged effort says less: its estimate follows the plan. */
const UNRATED = 0.5

export interface SeriesInput {
  sessionId: string
  localDate: LocalDate
  estimate: number | null
  estimateSetId: string | null
  topLoad: number | null
  topSetId: string | null
  /** Its main work missed planned reps, so there was nothing left. */
  missed?: boolean
  /** Average reps left over the work sets, and on the heaviest set. */
  avgRir: number | null
  topRir: number | null
  setIds: readonly string[]
}

/** A week of a lift, its variations included. */
export interface LiftWeek {
  start: LocalDate
  /** Work sets, however hard. */
  sets: number
  /** Sets with at most three reps left, and sets without logged effort. */
  hard: number
  unrated: number
  /** Workouts that trained it. */
  days: number
}

export interface DateRange {
  from: LocalDate
  to: LocalDate
}

/** Days of `[from, to]` (day numbers, inclusive) that fall in any of the ranges. */
export function daysWithin(ranges: readonly DateRange[], from: number, to: number): number {
  let n = 0
  for (let d = from; d <= to; d++) if (ranges.some((r) => d >= dayNumber(r.from) && d <= dayNumber(r.to))) n++
  return n
}
/** A lift trained once a week is never this long without a session; more is time away from it. */
const USUAL_GAP_DAYS = 10
const BREAK_DAYS = 14
const COMING_BACK_DAYS = 21

/** Days away from a lift: what a gap between sessions has beyond the usual, up to `end`. */
function timeAway(days: readonly number[], end: number): DateRange[] {
  return days.flatMap((d, i) => {
    const next = days[i + 1] ?? end + 1
    return next - d > USUAL_GAP_DAYS ? [{ from: fromDayNumber(d + USUAL_GAP_DAYS), to: fromDayNumber(next - 1) }] : []
  })
}

/** A calendar week is lighter when most of it is. */
export const isLighterWeek = (ranges: readonly DateRange[] | undefined, start: LocalDate) => !!ranges?.length && daysWithin(ranges, dayNumber(start), dayNumber(start) + 6) >= 4

export interface PlateauContext {
  /** The lift's weeks, oldest first. */
  weeks?: readonly LiftWeek[]
  /** Execution changes (standard, equipment, machine) — the series restarts after the latest one. */
  keyChanges?: readonly { date: LocalDate; note: string }[]
  /** Planned deload windows. */
  deloads?: readonly DateRange[]
  /** Scheduled lighter weeks of the training plan. */
  lighterWeeks?: readonly DateRange[]
  /** Symptoms in areas this lift loads (caution or worse), with dates. */
  symptoms?: readonly { localDate: LocalDate; level: 'caution' | 'stop' | 'urgent' }[]
  /** Formats a mass in kg for explanation text (default "12.5 kg"); numbers stay in kg. */
  formatKg?: (kg: number) => string
  /** The same for an estimated max, which the app shows in whole numbers. */
  formatMax?: (kg: number) => string
  /** The weekly trend that the rest of the app shows for this lift, so that a verdict never names another one. */
  trendPerWeekKg?: number | null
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
    /** The highest estimate, and the day of it. */
    best: number | null
    bestOn: LocalDate | null
    /** The last week that beat every week before it by more than chance, and the training since then. */
    newBestOn: LocalDate | null
    weeksSinceNewBest: number | null
    exposuresSinceNewBest: number
    /** Odds of what the lift did over the four weeks up to its last workout. */
    odds: Omit<LiftOdds, 'flatWeeks'> | null
    /** If it didn't gain: for about how many weeks, and in how many workouts. */
    flatWeeks: number | null
    flatWorkouts: number
    rirCoverage: number
    maxGapDays: number | null
    /** Weekly sets of the last two full weeks against the weeks before; null while there are too few. */
    volumeRatio: number | null
    sameLoadGains: number
  }
  outlier: { sessionId: string; localDate: LocalDate; estimate: number } | null
  sinceChange: { date: LocalDate; note: string } | null
  symptomContext: boolean
  evidence: { sessionIds: string[]; setIds: string[]; points: { sessionId: string; localDate: LocalDate; estimate: number }[] }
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
    bestOn: null,
    newBestOn: null,
    weeksSinceNewBest: null,
    exposuresSinceNewBest: 0,
    odds: null,
    flatWeeks: null,
    flatWorkouts: 0,
    rirCoverage: 0,
    maxGapDays: null,
    volumeRatio: null,
    sameLoadGains: 0,
  }
}

/** Said when recent symptoms affect a lift. Private, so they can be left out of what an AI provider gets. */
export const SYMPTOM_REASON = 'You reported symptoms in an area this lift loads, so your numbers may reflect that. No more weight until they settle.'
export const SYMPTOM_HEADLINE = ' Recent symptoms come first.'

export function analyzeSeries(points: readonly SeriesInput[], asOf: LocalDate, ctx: PlateauContext = {}, config: Partial<PlateauConfig> = {}): PlateauAnalysis {
  const c = { ...PLATEAU_DEFAULTS, ...config }
  const fmt = ctx.formatKg ?? ((kg: number) => `${r1(kg)} kg`)
  const end = dayNumber(asOf)
  const lastTrained = points.reduce<number | null>((last, p) => (p.estimate !== null && dayNumber(p.localDate) <= end ? Math.max(last ?? 0, dayNumber(p.localDate)) : last), null)
  // The day the lift is judged on.
  const judged = lastTrained ?? end
  const start = judged - c.analysisDays
  const reasons: string[] = []
  const missing: string[] = []

  // Execution changes inside the window restart the comparable series.
  const change = [...(ctx.keyChanges ?? [])].filter((k) => dayNumber(k.date) > start && dayNumber(k.date) <= end).sort((a, b) => dayNumber(b.date) - dayNumber(a.date))[0] ?? null
  const from = change ? Math.max(start, dayNumber(change.date)) : start
  if (change) reasons.push(`Compared only since ${formatLocalDate(change.date)}: ${change.note}.`)

  const inDeload = (d: number) => (ctx.deloads ?? []).some((w) => d >= dayNumber(w.from) && d <= dayNumber(w.to))
  const all = points
    .filter((p) => p.estimate !== null && dayNumber(p.localDate) >= from && dayNumber(p.localDate) <= end)
    .sort((a, b) => dayNumber(a.localDate) - dayNumber(b.localDate) || a.sessionId.localeCompare(b.sessionId))
  const lighterWeeks = ctx.lighterWeeks ?? []
  let bestSoFar = Infinity
  const pts = all.filter((p) => {
    const day = dayNumber(p.localDate)
    if (inDeload(day) || (daysWithin(lighterWeeks, day, day) && p.estimate! <= bestSoFar)) return false
    bestSoFar = bestSoFar === Infinity ? p.estimate! : Math.max(bestSoFar, p.estimate!)
    return true
  })
  const evidence = {
    sessionIds: all.map((p) => p.sessionId),
    setIds: all.flatMap((p) => (p.estimateSetId ? [p.estimateSetId] : [])),
    points: all.map((p) => ({ sessionId: p.sessionId, localDate: p.localDate, estimate: p.estimate! })),
  }
  const symptomContext = (ctx.symptoms ?? []).some((s) => end - dayNumber(s.localDate) <= 14 && end >= dayNumber(s.localDate))
  if (symptomContext) reasons.push(SYMPTOM_REASON)

  const metrics = emptyMetrics()
  metrics.exposures = pts.length
  metrics.spanDays = pts.length ? dayNumber(pts[pts.length - 1]!.localDate) - dayNumber(pts[0]!.localDate) : 0
  metrics.rirCoverage = all.length ? all.filter((p) => p.avgRir !== null).length / all.length : 0
  let maxGap: number | null = null
  for (let i = 1; i < pts.length; i++) maxGap = Math.max(maxGap ?? 0, dayNumber(pts[i]!.localDate) - dayNumber(pts[i - 1]!.localDate))
  metrics.maxGapDays = maxGap

  // Volume ratio: last two weeks vs the four before, lighter weeks left out. All work sets count, so
  // logging effort more or less often doesn't look like training more or less.
  const wk = ctx.weeks ?? []
  if (wk.length) {
    const sum = (a: number, b: number) => a + b
    const byStart = new Map(wk.map((w) => [dayNumber(w.start), w.sets]))
    const thisWeekStart = dayNumber(weekStart(asOf))
    // The first week on record often began in the middle, so it says nothing about a normal week.
    const firstWeek = Math.min(...byStart.keys())
    const ordinary = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => thisWeekStart - 7 * k).filter((d) => d > firstWeek && !isLighterWeek(lighterWeeks, fromDayNumber(d)))
    const perWeek = (days: readonly number[]) => days.map((d) => byStart.get(d) ?? 0).reduce(sum, 0) / days.length
    const [recent, before] = [ordinary.slice(0, 2), ordinary.slice(2, 6)]
    const prior = before.length >= 2 ? perWeek(before) : 0
    metrics.volumeRatio = prior > 0 ? perWeek(recent) / prior : null
  }

  // Planned deload covering today or the latest exposure: do not judge.
  const lastDay = all.length ? dayNumber(all[all.length - 1]!.localDate) : null
  const activeDeload = (ctx.deloads ?? []).find((w) => (end >= dayNumber(w.from) && end <= dayNumber(w.to) + 3) || (lastDay !== null && lastDay >= dayNumber(w.from) && lastDay <= dayNumber(w.to)))
  if (activeDeload) {
    return { status: 'deload', headline: `Lighter week, ${formatLocalDate(activeDeload.from)} to ${formatLocalDate(activeDeload.to)}: not judged.`, reasons, confidence: 'medium', metrics, outlier: null, sinceChange: change, symptomContext, evidence, missing }
  }

  if (lastTrained !== null && all.length && end - lastTrained > c.recentDays) {
    return {
      status: 'insufficient',
      headline: `Last trained on ${formatLocalDate(fromDayNumber(lastTrained))}, so the last four weeks say nothing about it.`,
      reasons,
      confidence: 'low',
      metrics,
      outlier: null,
      sinceChange: change,
      symptomContext,
      evidence,
      missing: ['A workout with this lift in the last four weeks.'],
    }
  }

  if (pts.length < c.minExposures || metrics.spanDays < c.minSpanDays) {
    missing.push(`At least ${c.minExposures} comparable workouts over ${Math.round(c.minSpanDays / 7)} weeks. So far there ${pts.length === 1 ? 'is 1' : `are ${pts.length}`}${metrics.spanDays ? ` over ${metrics.spanDays} days` : ''}.`)
    if (metrics.rirCoverage < 0.5) missing.push('Reps in reserve on top sets.')
    return {
      status: 'insufficient',
      headline: change ? 'Not enough workouts since the change to judge yet.' : 'Not enough comparable workouts to judge yet.',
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

  const xy = pts.map((p) => ({ x: dayNumber(p.localDate), y: p.estimate! }))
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
      outlier = { sessionId: pts[lastIdx]!.sessionId, localDate: pts[lastIdx]!.localDate, estimate: pts[lastIdx]!.estimate! }
      reasons.push(`One low workout on ${formatLocalDate(outlier.localDate)} looks like an off day. It isn’t counted as a trend.`)
    }
  }
  const use = outlier ? pts.slice(0, -1) : pts
  const recentCut = judged - c.recentDays

  // Week-to-week view: each ISO week's best estimate. Mixed rep schemes within a week (volume day,
  // heavy day) give systematically different estimates, so bests and block medians compare weeks.
  const byWeek = new Map<number, SeriesInput>()
  for (const p of use) {
    const wk = dayNumber(weekStart(p.localDate))
    const cur = byWeek.get(wk)
    if (!cur || p.estimate! > cur.estimate!) byWeek.set(wk, p)
  }
  const weekly = [...byWeek.entries()].sort((x, y) => x[0] - y[0]).map(([wk, p]) => ({ wk, p }))
  let noiseW = noise
  if (weekly.length >= 3) {
    const wts = theilSen(weekly.map((w) => ({ x: w.wk, y: w.p.estimate! })))!
    const wres = weekly.map((w) => w.p.estimate! - (wts.intercept + wts.slope * w.wk))
    noiseW = Math.max((mad(wres) ?? 0) * 1.4826, level * 0.005)
  }
  metrics.noiseKg = r1(noiseW)
  const recentW = weekly.filter((w) => w.wk + 6 > recentCut).map((w) => w.p.estimate!)
  const baseW = weekly.filter((w) => w.wk + 6 <= recentCut).map((w) => w.p.estimate!)
  const recentMedian = median(recentW)
  const baselineMedian = median(baseW)
  metrics.recentMedian = recentMedian !== null ? r1(recentMedian) : null
  metrics.baselineMedian = baselineMedian !== null ? r1(baselineMedian) : null
  metrics.changePct = recentMedian !== null && baselineMedian ? Math.round(((recentMedian - baselineMedian) / baselineMedian) * 1000) / 10 : null

  // Last meaningful best: a week whose best beats every earlier week by more than the noise.
  let runMax = weekly[0]!.p.estimate!
  let bestIdx = 0
  for (let i = 1; i < weekly.length; i++) {
    const v = weekly[i]!.p.estimate!
    if (v > runMax + noiseW) {
      bestIdx = i
      runMax = v
    } else if (v > runMax) runMax = v
  }
  const top = use.reduce((a, b) => (b.estimate! > a.estimate! ? b : a))
  metrics.best = r1(top.estimate!)
  metrics.bestOn = top.localDate
  const newBest = weekly[bestIdx]!.p
  metrics.newBestOn = newBest.localDate
  const bestDay = dayNumber(newBest.localDate)
  const trained = [...new Set(all.map((p) => dayNumber(p.localDate)))]
  const away = timeAway(trained, judged)
  metrics.weeksSinceNewBest = Math.floor((judged - bestDay - daysWithin([...lighterWeeks, ...(ctx.deloads ?? []), ...away], bestDay + 1, judged)) / 7)
  const breakBefore = trained.findLast((d, i) => i > 0 && d - trained[i - 1]! > BREAK_DAYS)
  const comingBack = breakBefore !== undefined && judged - breakBefore < COMING_BACK_DAYS
  metrics.exposuresSinceNewBest = use.filter((p) => dayNumber(p.localDate) > bestDay).length
  const recent = use.filter((p) => dayNumber(p.localDate) > recentCut)

  // Same load, more reps: at a top load used in both blocks (±1 kg, ≥ 2 sessions each), the recent
  // median estimate beats the earlier median by more than the noise. Medians keep random swings out.
  let sameLoadGains = 0
  const buckets = new Map<number, { before: number[]; recent: number[] }>()
  for (const p of use) {
    if (p.topLoad === null) continue
    const k = Math.round(p.topLoad)
    const b = buckets.get(k) ?? { before: [], recent: [] }
    if (dayNumber(p.localDate) > recentCut) b.recent.push(p.estimate!)
    else b.before.push(p.estimate!)
    buckets.set(k, b)
  }
  for (const [k, b] of buckets) {
    const near = [k - 1, k, k + 1].map((x) => buckets.get(x)).filter((x): x is { before: number[]; recent: number[] } => !!x)
    const before = near.flatMap((x) => x.before)
    const recent2 = b.recent
    if (before.length >= 2 && recent2.length >= 2 && median(recent2)! - median(before)! > noise) sameLoadGains++
  }
  metrics.sameLoadGains = sameLoadGains

  // Time away from the lift isn't training that failed, so it doesn't count as weeks.
  const workouts = use.map((p) => {
    const day = dayNumber(p.localDate)
    return { week: -(judged - day - daysWithin(away, day + 1, judged)) / 7, kg: p.estimate!, weight: p.avgRir === null && !p.missed ? UNRATED : 1 }
  })
  const odds = liftOdds(workouts, c.usualPctPerWeek)
  const stalled = odds.still + odds.falling
  metrics.odds = { gaining: odds.gaining, still: odds.still, falling: odds.falling, beforehand: odds.beforehand }
  metrics.flatWeeks = Math.round(odds.flatWeeks)
  metrics.flatWorkouts = workouts.filter((w) => w.week >= -odds.flatWeeks).length
  const lighter = metrics.volumeRatio !== null && metrics.volumeRatio < c.deloadVolumeRatio
  // Of two straight lines, the usual gain fits better than none from half of it on.
  const rising = (metrics.slopePctPerWeek ?? 0) >= c.usualPctPerWeek / 2

  let status: PlateauStatus
  let headline: string
  if (lighter && recent.length >= 1 && (metrics.changePct ?? 0) <= 0) {
    status = 'deload'
    headline = `You did ${Math.round((1 - metrics.volumeRatio!) * 100)}% fewer sets lately, so this lift isn’t judged until you train as usual again.`
  } else if (stalled >= STALLED.possible && odds.falling > odds.still) {
    status = 'regression'
    headline = (metrics.changePct ?? 0) <= -1 ? `Down ${Math.abs(metrics.changePct!)}% versus the weeks before.` : 'Going down over the last weeks.'
  } else if (stalled >= STALLED.possible) {
    status = 'plateau'
    headline = `No clear gain for about ${metrics.flatWeeks} weeks.`
  } else if (odds.gaining >= GAINING.likely && (rising || sameLoadGains > 0)) {
    status = 'progressing'
    const perWeek = ctx.trendPerWeekKg ?? ts.slope * 7
    headline = !rising ? 'Going up: more reps at the same weights.' : perWeek > 0 && fmt(perWeek) !== fmt(0) ? `Going up by about ${fmt(perWeek)} a week.` : 'Going up, lighter weeks left out.'
  } else {
    status = 'stable'
    headline = odds.gaining >= 0.6 ? 'Probably still gaining, but your log doesn’t show it clearly yet.' : 'Not clear yet. Your workouts fit slow progress about as well as none.'
  }
  if (comingBack && (status === 'regression' || status === 'plateau')) {
    status = 'deload'
    headline = `Back since ${formatLocalDate(fromDayNumber(breakBefore))} after a break. Judged again after three weeks of training.`
  }
  if (symptomContext && (status === 'regression' || status === 'plateau')) headline += SYMPTOM_HEADLINE
  const max = ctx.formatMax ?? fmt
  const moved = metrics.changePct
  if (moved !== null) {
    const against = Math.abs(moved) < 0.5 ? 'about the same as before' : `${Math.abs(moved)}% ${moved > 0 ? 'more' : 'less'} than before (${max(baselineMedian!)})`
    reasons.unshift(`Typical estimated max in the last ${Math.round(c.recentDays / 7)} weeks: ${max(recentMedian!)}, ${against}. Good and bad days alone move it by about ${fmt(noiseW)}.`)
  }
  if (sameLoadGains > 0) reasons.push('You did more reps at a weight you had used before. That is progress too.')
  if (use.length > weekly.length * 1.5) reasons.push('You train this lift more than once a week, so each week counts by its best workout.')
  if (metrics.rirCoverage < 0.5) missing.push('Reps in reserve on most top sets. They tell tiredness from lost strength.')
  if (maxGap !== null && maxGap > 14) reasons.push(`You went ${maxGap} days without this lift in between.`)

  const clear = status === 'progressing' ? odds.gaining >= GAINING.clear : stalled >= STALLED.clear
  const barely = status !== 'progressing' && stalled < STALLED.likely
  const confidence: PlateauAnalysis['confidence'] = status === 'deload' ? 'medium' : status === 'stable' || barely ? 'low' : clear && metrics.rirCoverage >= 0.6 ? 'high' : 'medium'
  return { status, headline, reasons, confidence, metrics, outlier, sinceChange: change, symptomContext, evidence, missing }
}

/** "About 7 in 10". */
export function inTenths(odds: number): string {
  const tenths = Math.round(odds * 10)
  return `${tenths >= 10 ? 'More than 9' : `About ${tenths}`} in 10`
}

/** The odds in words, or null where they mean nothing. */
export function oddsText({ status, metrics: { odds } }: Pick<PlateauAnalysis, 'status' | 'metrics'>): string | null {
  if (!odds || status === 'deload') return null
  const gained = odds.gaining >= 0.5
  return `${inTenths(gained ? odds.gaining : 1 - odds.gaining)} that it ${gained ? 'gained' : 'didn’t gain'} over the last four weeks`
}

/** What to do with a lift that gets no suggested change; null when symptoms or a lighter week decide that. */
export function noChangeText(a: Pick<PlateauAnalysis, 'status' | 'symptomContext'>): string | null {
  if (a.symptomContext) return null
  if (a.status === 'progressing') return 'No change needed. Keep going.'
  if (a.status === 'stable') return 'No change needed yet. A few more workouts will show which it is.'
  return a.status === 'insufficient' ? 'No change needed. APEX can judge it after a few more workouts.' : null
}

export const STATUS_LABEL: Record<PlateauStatus, string> = {
  progressing: 'Progressing',
  stable: 'Not clear yet',
  plateau: 'Potential plateau',
  regression: 'Going down',
  deload: 'Lighter week',
  insufficient: 'Not enough data',
}

export function reviewDate(asOf: LocalDate, days: number): LocalDate {
  return fromDayNumber(dayNumber(asOf) + days)
}
