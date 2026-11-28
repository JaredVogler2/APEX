/**
 * N-of-1 experiments: one planned change, a baseline window before it and a follow-up window
 * after it, compared on comparable sets of one competition lift. Pure and deterministic.
 *
 * Honest by construction: robust medians, the pre-change trend projected forward when it is
 * reliable (so continued progress is not credited to the change), an uncertainty interval from
 * the baseline's own noise, a smallest-worthwhile-change threshold instead of p-values, minimum
 * sample sizes, exclusion of incompatible records, and explicit confounding and
 * regression-to-the-mean cautions. A single uncontrolled comparison never proves causation.
 */
import { mad, median, theilSen } from '../stats/robust'
import { addDays, dayNumber, type LocalDate } from '../time/time'

export type LiftKey = 'bench' | 'squat' | 'deadlift'

export type ExperimentVariable =
  | 'paused-bench'
  | 'rest-duration'
  | 'accessory-swap'
  | 'progression-increment'
  | 'tendon-distribution'
  | 'plateau-change'

export type Verdict = 'improved' | 'no-clear-change' | 'worse' | 'inconclusive' | 'insufficient'

export interface ExperimentPoint {
  sessionId: string
  localDate: LocalDate
  /** Comparable-set estimate for the session (best), kg. */
  e1rm: number | null
  /** Comparable key of the sets behind the estimate (execution standard, equipment). */
  key: string
}

export interface Window {
  start: LocalDate
  end: LocalDate
}

export interface Pause {
  start: LocalDate
  end: LocalDate | null
}

export interface AnalysisInput {
  /** Keys that are comparable for this lift (records with any other key are excluded). */
  comparableKeys: readonly string[]
  points: readonly ExperimentPoint[]
  baseline: Window
  follow: Window
  pauses?: readonly Pause[]
  bodyweight?: readonly { localDate: LocalDate; kg: number }[]
  /** Dates the weekly plan changed (a new program version) — other programming changed too. */
  programChanges?: readonly LocalDate[]
  /** Symptom check-ins (caution or worse) in areas this lift loads. */
  symptoms?: readonly { localDate: LocalDate; level: 'caution' | 'stop' | 'urgent' }[]
  /** What the athlete reported about the follow-up period. */
  reported?: { sleep?: boolean; technique?: boolean; otherProgramming?: boolean }
  /** Sessions needed in each window (default 3). */
  minSessions?: number
  /** Smallest worthwhile change as a percentage of the baseline median (default 1 %). */
  swcPct?: number
  /** Floor for the smallest worthwhile change, kg (default 1.25 — half of a 2.5 kg plate pair). */
  swcMinKg?: number
  formatKg?: (kg: number) => string
}

export interface Analysis {
  verdict: Verdict
  headline: string
  baseline: {
    n: number
    medianKg: number | null
    trendKgPerWeek: number | null
    trendUsed: boolean
  }
  follow: { n: number; medianKg: number | null }
  /** Follow-up median minus the expected value without the change (baseline, trend-adjusted). */
  effectKg: number | null
  /** Plain follow-up median minus baseline median (shown for transparency). */
  rawDiffKg: number | null
  interval: { low: number; high: number } | null
  swcKg: number | null
  excluded: number
  coverage: { followDays: number; pausedDays: number; sessionsPerWeek: number | null }
  cautions: string[]
  /** What is missing for a conclusion, if anything. */
  needs: string | null
}

const kgText = (kg: number) => `${Math.round(kg * 10) / 10} kg`
const signed = (kg: number, f: (kg: number) => string) => `${kg >= 0 ? '+' : '−'}${f(Math.abs(kg))}`
const inWindow = (d: LocalDate, w: Window) =>
  dayNumber(d) >= dayNumber(w.start) && dayNumber(d) <= dayNumber(w.end)

function paused(d: LocalDate, pauses: readonly Pause[], end: LocalDate): boolean {
  return pauses.some(
    (p) => dayNumber(d) >= dayNumber(p.start) && dayNumber(d) <= dayNumber(p.end ?? end),
  )
}

function pausedDays(w: Window, pauses: readonly Pause[]): number {
  let n = 0
  for (let d = dayNumber(w.start); d <= dayNumber(w.end); d++)
    if (pauses.some((p) => d >= dayNumber(p.start) && d <= dayNumber(p.end ?? w.end))) n++
  return n
}

/** Body-weight change over the follow-up, as a fraction (median of the first vs last week). */
function bodyweightChange(
  bw: readonly { localDate: LocalDate; kg: number }[],
  baseline: Window,
  follow: Window,
): number | null {
  const before = bw
    .filter(
      (b) =>
        dayNumber(b.localDate) >= dayNumber(follow.start) - 14 &&
        dayNumber(b.localDate) <= dayNumber(follow.start),
    )
    .map((b) => b.kg)
  const after = bw
    .filter(
      (b) =>
        dayNumber(b.localDate) >= dayNumber(follow.end) - 14 &&
        dayNumber(b.localDate) <= dayNumber(follow.end),
    )
    .map((b) => b.kg)
  const b0 = median(
    before.length ? before : bw.filter((b) => inWindow(b.localDate, baseline)).map((b) => b.kg),
  )
  const b1 = median(after)
  return b0 && b1 ? (b1 - b0) / b0 : null
}

export function analyzeExperiment(input: AnalysisInput): Analysis {
  const f = input.formatKg ?? kgText
  const minN = input.minSessions ?? 3
  const pauses = input.pauses ?? []
  const keys = new Set(input.comparableKeys)
  const relevant = input.points.filter(
    (p) =>
      p.e1rm !== null &&
      (inWindow(p.localDate, input.baseline) || inWindow(p.localDate, input.follow)),
  )
  const excluded = relevant.filter((p) => !keys.has(p.key)).length
  const usable = relevant
    .filter((p) => keys.has(p.key))
    .sort(
      (a, b) =>
        dayNumber(a.localDate) - dayNumber(b.localDate) || a.sessionId.localeCompare(b.sessionId),
    )
  const B = usable.filter((p) => inWindow(p.localDate, input.baseline))
  const F = usable.filter(
    (p) => inWindow(p.localDate, input.follow) && !paused(p.localDate, pauses, input.follow.end),
  )

  const followSpan = Math.max(1, dayNumber(input.follow.end) - dayNumber(input.follow.start) + 1)
  const pDays = pausedDays(input.follow, pauses)
  const activeDays = Math.max(0, followSpan - pDays)
  const coverage = {
    followDays: activeDays,
    pausedDays: pDays,
    sessionsPerWeek: activeDays >= 7 ? Math.round((F.length / (activeDays / 7)) * 10) / 10 : null,
  }

  const cautions: string[] = []
  if (excluded)
    cautions.push(
      `${excluded} session${excluded === 1 ? '' : 's'} with a different setup or standard ${excluded === 1 ? 'was' : 'were'} left out — only comparable sets count.`,
    )

  const bVals = B.map((p) => p.e1rm!)
  const fVals = F.map((p) => p.e1rm!)
  const bMed = median(bVals)
  const fMed = median(fVals)
  const base = {
    n: B.length,
    medianKg: bMed,
    trendKgPerWeek: null as number | null,
    trendUsed: false,
  }
  const fol = { n: F.length, medianKg: fMed }

  if (B.length < minN || F.length < minN) {
    const need = [
      B.length < minN ? `${minN - B.length} more before` : '',
      F.length < minN ? `${minN - F.length} more after the change` : '',
    ]
      .filter(Boolean)
      .join(' and ')
    return {
      verdict: 'insufficient',
      headline: `Not enough comparable sessions yet: ${B.length} before, ${F.length} after (need ${minN} each).`,
      baseline: base,
      follow: fol,
      effectKg: null,
      rawDiffKg: bMed !== null && fMed !== null ? fMed - bMed : null,
      interval: null,
      swcKg: null,
      excluded,
      coverage,
      cautions,
      needs: `Log ${need}.`,
    }
  }

  // Pre-change trend: used only when it is clearly non-zero (its interval excludes zero), so a
  // noisy baseline is never extrapolated into a large fake effect.
  const ts =
    B.length >= 5 ? theilSen(B.map((p) => ({ x: dayNumber(p.localDate), y: p.e1rm! }))) : null
  const reliable = !!ts && ts.low !== null && ts.high !== null && (ts.low > 0 || ts.high < 0)
  base.trendKgPerWeek = ts ? ts.slope * 7 : null
  base.trendUsed = reliable
  const midB = median(B.map((p) => dayNumber(p.localDate)))!
  const midF = median(F.map((p) => dayNumber(p.localDate)))!
  const gap = midF - midB
  const expected = bMed! + (reliable ? ts!.slope * gap : 0)
  const effect = fMed! - expected
  const raw = fMed! - bMed!

  // Noise from the baseline's own scatter (around its trend when used); floor at 0.5 % of the
  // baseline so identical numbers never look perfectly certain.
  const resid = reliable
    ? B.map((p) => p.e1rm! - (ts!.intercept + ts!.slope * dayNumber(p.localDate)))
    : bVals
  const sigma = Math.max(1.4826 * (mad(resid) ?? 0), 0.005 * bMed!)
  // Standard error of a difference of medians (≈ 1.2533·σ/√n each) plus trend-projection error.
  let se = 1.2533 * sigma * Math.sqrt(1 / B.length + 1 / F.length)
  if (reliable && ts!.low !== null && ts!.high !== null)
    se = Math.sqrt(se ** 2 + (((ts!.high - ts!.low) / 3.92) * gap) ** 2)
  const interval = { low: effect - 1.96 * se, high: effect + 1.96 * se }
  const swc = Math.max(((input.swcPct ?? 1) / 100) * bMed!, input.swcMinKg ?? 1.25)

  let verdict: Verdict =
    effect > swc && interval.low > 0
      ? 'improved'
      : effect < -swc && interval.high < 0
        ? 'worse'
        : interval.low >= -swc && interval.high <= swc
          ? 'no-clear-change'
          : 'inconclusive'

  // Confounding: other things that changed during the follow-up.
  const major: string[] = []
  const bwc = input.bodyweight?.length
    ? bodyweightChange(input.bodyweight, input.baseline, input.follow)
    : null
  if (bwc !== null && Math.abs(bwc) >= 0.03)
    major.push(
      `body weight ${bwc > 0 ? 'rose' : 'fell'} about ${Math.round(Math.abs(bwc) * 100)}% — strength often moves with body weight`,
    )
  const progChange = (input.programChanges ?? []).filter((d) => inWindow(d, input.follow))
  if (progChange.length) major.push('your weekly plan changed during the experiment')
  if (input.reported?.otherProgramming) major.push('you reported other programming changes')
  if (input.reported?.technique) major.push('you reported a technique change')
  const sym = (input.symptoms ?? []).filter((s) => inWindow(s.localDate, input.follow))
  if (sym.length)
    major.push(
      `${sym.length} symptom check-in${sym.length === 1 ? '' : 's'} affected this lift during the follow-up`,
    )
  if (input.reported?.sleep)
    cautions.push('You reported a change in sleep — it can move performance either way.')
  if (major.length) {
    cautions.push(`Also changed: ${major.join('; ')}.`)
    if (verdict === 'improved' || verdict === 'worse') verdict = 'inconclusive'
  }

  // Regression to the mean: starting right after an unusually low stretch makes a rebound likely.
  const tail = B.slice(-2).map((p) => p.e1rm!)
  if (tail.length === 2 && (tail[0]! + tail[1]!) / 2 < bMed! - 1.5 * sigma)
    cautions.push(
      'The experiment started right after an unusually low stretch, so some rebound was likely anyway (regression to the mean).',
    )
  if (reliable && ts!.slope > 0)
    cautions.push(
      `You were already improving about ${f(ts!.slope * 7)}/week before the change; that trend is subtracted.`,
    )
  else if (!reliable && B.length >= 5)
    cautions.push(
      'Your earlier trend was too noisy to project, so the comparison is with your plain baseline median.',
    )
  else if (B.length < 5)
    cautions.push(
      'Too few baseline sessions to estimate a trend; continued progress could look like an effect.',
    )
  cautions.push(
    'One athlete, no control: a change after the experiment is not proof the experiment caused it.',
  )

  const range = `${signed(interval.low, f)} to ${signed(interval.high, f)}`
  const headline = (() => {
    switch (verdict) {
      case 'improved':
        return `Up about ${f(effect)} versus what your earlier numbers predicted (likely range ${range}).`
      case 'worse':
        return `Down about ${f(-effect)} versus what your earlier numbers predicted (likely range ${range}).`
      case 'no-clear-change':
        return `No meaningful change: within ±${f(swc)} of what your earlier numbers predicted.`
      default:
        return major.length && (effect > swc || effect < -swc)
          ? `${effect > 0 ? 'Up' : 'Down'} about ${f(Math.abs(effect))}, but other things changed too — the effect can't be separated.`
          : `Too uncertain to call: likely somewhere between ${range}.`
    }
  })()

  return {
    verdict,
    headline,
    baseline: base,
    follow: fol,
    effectKg: effect,
    rawDiffKg: raw,
    interval,
    swcKg: swc,
    excluded,
    coverage,
    cautions,
    needs:
      verdict === 'inconclusive' && !major.length
        ? 'More follow-up sessions would narrow the range.'
        : null,
  }
}

/** Default windows: a baseline of up to 6 weeks before the start, a follow-up until the review. */
export function defaultWindows(
  startedOn: LocalDate,
  weeks: number,
): { baseline: Window; reviewOn: LocalDate } {
  return {
    baseline: { start: addDays(startedOn, -42), end: addDays(startedOn, -1) },
    reviewOn: addDays(startedOn, weeks * 7),
  }
}

export interface ExperimentTemplate {
  id: string
  variable: ExperimentVariable
  /** Lifts this template applies to. */
  lifts: readonly LiftKey[]
  title: (lift: string) => string
  hypothesis: (lift: string) => string
  /** What the athlete does differently (one main variable). */
  change: (lift: string) => string
  weeks: number
  /**
   * Applied to the weekly plan through an intervention when the athlete accepts. For 'accessory'
   * the athlete picks the exercise (exerciseId null here).
   */
  planChange: {
    kind: 'variation' | 'smaller-increments' | 'accessory'
    exerciseId: string | null
  } | null
  safety: string
}

const LIFT_NAME: Record<LiftKey, string> = {
  bench: 'bench press',
  squat: 'squat',
  deadlift: 'deadlift',
}

/** Safe, single-variable templates. None asks for maximal testing or provokes symptoms. */
export const EXPERIMENT_TEMPLATES: readonly ExperimentTemplate[] = [
  {
    id: 'paused-bench',
    variable: 'paused-bench',
    lifts: ['bench'],
    title: () => 'Paused bench for secondary bench work',
    hypothesis: () =>
      'Using paused bench (1–2 s on the chest) for my secondary bench work improves strength off the chest and my comparable bench.',
    change: () =>
      'Your plan swaps the secondary bench work for paused bench; the main bench stays the same.',
    weeks: 4,
    planChange: { kind: 'variation', exerciseId: 'paused-bench' },
    safety:
      'Use loads you can pause with control; stop the experiment if the shoulder or elbow complains.',
  },
  {
    id: 'rest-duration',
    variable: 'rest-duration',
    lifts: ['bench', 'squat', 'deadlift'],
    title: (l) => `Longer rests on ${l} top sets`,
    hypothesis: (l) =>
      `Resting 3–4 minutes instead of about 2 between top sets improves my ${l} performance.`,
    change: (l) =>
      `Rest 3–4 minutes between top sets of the ${l} (use +15 s on the timer); keep sets and reps the same.`,
    weeks: 3,
    planChange: null,
    safety: 'Longer rests only — no extra sets or load jumps.',
  },
  {
    id: 'smaller-increments',
    variable: 'progression-increment',
    lifts: ['bench', 'squat', 'deadlift'],
    title: (l) => `Smaller ${l} increments`,
    hypothesis: (l) => `Smaller load jumps keep my ${l} progressing for longer.`,
    change: (l) =>
      `Progress the ${l} with the smallest available jumps; keep the plan otherwise unchanged.`,
    weeks: 4,
    planChange: { kind: 'smaller-increments', exerciseId: null },
    safety: 'Progression only when the previous session hit its target.',
  },
  {
    id: 'accessory-swap',
    variable: 'accessory-swap',
    lifts: ['bench', 'squat', 'deadlift'],
    title: (l) => `Add a ${l} support exercise`,
    hypothesis: (l) => `A targeted support exercise helps my ${l}.`,
    change: (l) =>
      `Your plan adds the support exercise you choose to sessions with the ${l}, at moderate effort.`,
    weeks: 4,
    planChange: { kind: 'accessory', exerciseId: null },
    safety: 'Moderate effort (2–3 reps in reserve); stop if it causes symptoms.',
  },
  {
    id: 'tendon-distribution',
    variable: 'tendon-distribution',
    lifts: ['bench', 'squat', 'deadlift'],
    title: () => 'Spread tendon work across more days',
    hypothesis: (l) =>
      `Short tendon work on more days (same weekly total) keeps tissues calmer and my ${l} consistent.`,
    change: () =>
      'Split your weekly tendon conditioning into 3 short blocks instead of 1–2 longer ones.',
    weeks: 4,
    planChange: null,
    safety: 'Same weekly total; easy holds and slow tempo only.',
  },
]

export function templatesFor(lift: LiftKey): ExperimentTemplate[] {
  return EXPERIMENT_TEMPLATES.filter((t) => t.lifts.includes(lift))
}

export function liftName(lift: LiftKey): string {
  return LIFT_NAME[lift]
}

/** An experiment is not started on a lift that safety rules pause or hold. */
export function experimentBlocked(
  lift: LiftKey,
  held: { paused: boolean; holdLoads: boolean; reason: string | null },
): string | null {
  if (held.paused)
    return held.reason ?? `The ${LIFT_NAME[lift]} is paused by a safety rule — resolve that first.`
  if (held.holdLoads)
    return held.reason ?? `Loads on the ${LIFT_NAME[lift]} are on hold — not a time to experiment.`
  return null
}
