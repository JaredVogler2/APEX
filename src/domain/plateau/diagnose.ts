/**
 * Evidence-linked plateau hypotheses. Each candidate explanation lists evidence for and against,
 * what is missing, and a safe way to gather more evidence. Plausibility is a transparent weighted
 * tally — not a probability, never a diagnosis, never a causal conclusion from correlation.
 * Sticking points alone do not prove muscle weakness.
 */
import type { BalanceTone, BodyRegionId } from '../body/muscleBalance'
import { median } from '../stats/robust'
import { addDays, dayNumber, weekStart, type LocalDate } from '../time/time'
import { isLighterWeek, type DateRange, type LiftWeek, type PlateauAnalysis, type SeriesInput } from './engine'

export type LiftKey = 'bench' | 'squat' | 'deadlift'
export type HypothesisId =
  | 'inadequate-stimulus'
  | 'excessive-fatigue'
  | 'inconsistent-execution'
  | 'insufficient-specificity'
  | 'recovery'
  | 'equipment'
  | 'technique'
  | 'tissue-limitation'
  | 'same-work'

export interface EvidenceItem {
  text: string
  weight: 1 | 2 | 3
  sessionIds?: string[]
  /** About the other lifts rather than this one. */
  others?: true
  /** Shared with an AI provider only when the athlete allows this category too. */
  needs?: 'recovery' | 'profile'
}

export interface Hypothesis {
  id: HypothesisId
  title: string
  plausibility: number
  level: 'likely' | 'possible' | 'unlikely' | 'unknown'
  for: EvidenceItem[]
  against: EvidenceItem[]
  missing: string[]
  check: string
}

export interface DiagnosisInput {
  lift: LiftKey
  asOf: LocalDate
  analysis: PlateauAnalysis
  points: readonly SeriesInput[]
  /** The lift's weeks. */
  weeks: readonly LiftWeek[]
  /** Scheduled lighter weeks, which say nothing about the usual dose. */
  lighterWeeks?: readonly DateRange[]
  bodyMassChangePctPerWeek: number | null
  sticking: Readonly<Record<string, number>>
  regions?: Partial<Record<BodyRegionId, { tone: BalanceTone; weakSpot: boolean; weeklySets: number | null }>>
  /** Related tendon areas with a spike, gap or symptom flag (labels). */
  tendonFlags?: readonly string[]
  /** How the other lifts are doing. A shared cause would slow them too. */
  others?: readonly { lift: LiftKey; status: PlateauAnalysis['status'] }[]
  /** When the athlete's plan last changed; null when it never did. */
  changedOn?: LocalDate | null
  /** Workouts of the last four weeks, and before how many the athlete said they felt run down or fine. */
  feelings?: { runDown: number; fine: number; workouts: number }
}

const NAME: Record<LiftKey, string> = { bench: 'bench press', squat: 'squat', deadlift: 'deadlift' }

export const LIFT_REGIONS: Record<LiftKey, BodyRegionId[]> = {
  bench: ['chest', 'front-delts', 'triceps'],
  squat: ['quads', 'glutes', 'adductors', 'lower-back'],
  deadlift: ['hamstrings', 'glutes', 'lower-back', 'upper-back', 'forearms'],
}

/** Fewer hard sets or training days a week than this is little for a lift. Deadlifts need less of both. */
const LITTLE: Record<LiftKey, { sets: number; days: number }> = { bench: { sets: 6, days: 1.5 }, squat: { sets: 5, days: 1.5 }, deadlift: { sets: 4, days: 0.75 } }

const TITLES: Record<HypothesisId, string> = {
  'inadequate-stimulus': 'Not enough training stimulus',
  'excessive-fatigue': 'Too much accumulated fatigue',
  'inconsistent-execution': 'Inconsistent execution or logging',
  'insufficient-specificity': 'Not enough heavy, specific practice',
  recovery: 'Recovery (sleep, food, stress)',
  equipment: 'Equipment or setup changes',
  technique: 'Technique',
  'tissue-limitation': 'A muscle or connective-tissue limit',
  'same-work': 'The same work for a long time',
}

const CHECKS: Record<HypothesisId, string> = {
  'inadequate-stimulus': 'Add one or two back-off sets per session for three weeks, keeping RIR 2–3, and see whether the estimate moves.',
  'excessive-fatigue': 'Hold loads and drop one set per session for a week; a rebound in the next sessions points to fatigue.',
  'inconsistent-execution': 'Log RIR on every top set and keep the same standard (pause, depth, setup) for three weeks.',
  'insufficient-specificity': 'Add one single at about RIR 2 each week for three weeks.',
  recovery: 'Keep training unchanged for two weeks while logging body weight and how you slept.',
  equipment: 'Use the same bar, bench or rack setup and standard for the next three weeks.',
  technique: 'Film top sets from the side and note where the bar slows; compare after two weeks of practice.',
  'tissue-limitation': 'Add one targeted accessory for four weeks and recheck — a test, not a fix.',
  'same-work': 'Change one thing for four weeks, such as a close variation or one more set, and keep the rest the same.',
}

export function diagnose(input: DiagnosisInput): Hypothesis[] {
  const a = input.analysis
  // Only a potential plateau or a regression needs explaining; stable lifts are watched, and
  // insufficient data calls for gathering evidence rather than guessing at causes.
  if (a.status !== 'plateau' && a.status !== 'regression') return []
  const end = dayNumber(input.asOf)
  const recentPts = input.points.filter((p) => p.estimate !== null && end - dayNumber(p.localDate) <= 28 && dayNumber(p.localDate) <= end && !isLighterWeek(input.lighterWeeks, weekStart(p.localDate)))
  const recentIds = recentPts.map((p) => p.sessionId)
  // What a normal week holds, from so many full weeks ago to so many. Lighter weeks are left out, and a
  // week without the lift counts as zero.
  const dose = (from: number, to: number) => {
    const starts = Array.from({ length: to - from + 1 }, (_, k) => addDays(weekStart(input.asOf), -7 * (from + k))).filter((start) => !isLighterWeek(input.lighterWeeks, start) && input.weeks.some((w) => w.start <= start))
    const mine = input.weeks.filter((w) => starts.includes(w.start))
    const total = (pick: (w: LiftWeek) => number) => mine.reduce((t, w) => t + pick(w), 0)
    const rated = total((w) => w.sets) - total((w) => w.unrated)
    return {
      weeks: starts.length,
      // Sets without logged effort are assumed to be like the others, as long as half of them have it.
      hard: mine.length && rated >= total((w) => w.sets) / 2 ? (total((w) => w.hard) * total((w) => w.sets)) / Math.max(rated, 1) / starts.length : null,
      days: starts.length ? total((w) => w.days) / starts.length : null,
    }
  }
  const { hard: hardPerWeek, days: perWeek } = dose(1, 4)
  const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null)
  const topRirOf = (pts: readonly SeriesInput[]) => mean(pts.flatMap((p) => (p.topRir !== null ? [p.topRir] : [])))
  const topRir = topRirOf(recentPts)
  const ref = median(input.points.filter((p) => p.estimate !== null).map((p) => p.estimate!))
  // A lift that goes down is compared with itself at the time. Otherwise the drop alone makes its sets look light.
  const down = a.status === 'regression'
  // Five reps with two left are 81% of a max; anything lighter is no heavy work.
  const isHeavy = (max: number | null) => (p: SeriesInput) => max !== null && p.topLoad !== null && p.topLoad >= 0.8 * max
  const heavy = recentPts.filter(isHeavy(down ? (a.metrics.recentMedian ?? ref) : ref)).length
  const heavyShare = recentPts.length ? heavy / recentPts.length : null
  const earlier = input.points.filter((p) => p.estimate !== null && end - dayNumber(p.localDate) > 28 && end - dayNumber(p.localDate) <= 84)
  // What was the same while the lift still went up doesn't explain why it goes down now.
  const alwaysLight = down && earlier.length >= 2 && earlier.filter(isHeavy(a.metrics.baselineMedian ?? ref)).length / earlier.length < 0.25
  const before = down ? dose(5, 12) : null
  const fellFrom = (now: number | null, then: number | null | undefined) => (before && before.weeks >= 2 && now !== null && then && now < 0.75 * then ? then : null)
  const level = a.metrics.recentMedian ?? a.metrics.baselineMedian ?? ref ?? null
  const noisePct = a.metrics.noiseKg !== null && level ? (a.metrics.noiseKg / level) * 100 : null
  const stickTotal = Object.values(input.sticking).reduce((x, y) => x + y, 0)
  const stickTop = Object.entries(input.sticking).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]
  const dominantSticking = stickTop && stickTotal >= 3 && stickTop[1] / stickTotal >= 0.5 ? stickTop : null

  const H = (id: HypothesisId) => ({ id, for: [] as EvidenceItem[], against: [] as EvidenceItem[], missing: [] as string[] })
  const hs = {
    stim: H('inadequate-stimulus'),
    fat: H('excessive-fatigue'),
    exec: H('inconsistent-execution'),
    spec: H('insufficient-specificity'),
    rec: H('recovery'),
    equip: H('equipment'),
    tech: H('technique'),
    tissue: H('tissue-limitation'),
    same: H('same-work'),
  }
  const others = input.others ?? []
  const rising = others.filter((o) => o.status === 'progressing').map((o) => NAME[o.lift])
  const stuck = others.filter((o) => o.status === 'plateau' || o.status === 'regression').map((o) => NAME[o.lift])
  const list = (xs: readonly string[]) => xs.join(' and ')
  const f1 = (n: number) => (Math.round(n * 10) / 10).toString()

  // Stimulus
  const little = LITTLE[input.lift]
  const times = (n: number, one: string) => `${f1(n)} ${f1(n) === '1' ? one : `${one}s`}`
  const setsBefore = fellFrom(hardPerWeek, before?.hard)
  const daysBefore = fellFrom(perWeek, before?.days)
  const rirBefore = down && topRir !== null && topRir >= 3.5 ? topRirOf(earlier) : null
  if (hardPerWeek === null) hs.stim.missing.push('Hard-set counts need RIR or RPE on working sets.')
  else if (setsBefore) hs.stim.for.push({ text: `About ${times(hardPerWeek, 'hard set')} a week on this lift, down from ${f1(setsBefore)}.`, weight: 3 })
  else if (hardPerWeek < little.sets && !down) hs.stim.for.push({ text: `About ${times(hardPerWeek, 'hard set')} a week on this lift.`, weight: 2 })
  else if (hardPerWeek >= 10) hs.stim.against.push({ text: `${f1(hardPerWeek)} hard sets a week is a solid dose.`, weight: 2 })
  if (daysBefore) hs.stim.for.push({ text: `About ${times(perWeek!, 'session')} a week with this lift, down from ${f1(daysBefore)}.`, weight: 2, sessionIds: recentIds })
  else if (perWeek !== null && perWeek < little.days && !down) hs.stim.for.push({ text: `About ${times(perWeek, 'session')} a week with this lift.`, weight: 1, sessionIds: recentIds })
  else if (perWeek !== null && perWeek >= 2) hs.stim.against.push({ text: `${f1(perWeek)} sessions a week.`, weight: 1 })
  if (topRir !== null && topRir >= 3.5 && !down) hs.stim.for.push({ text: `Top sets average ${f1(topRir)} reps in reserve — fairly far from failure.`, weight: 2, sessionIds: recentIds })
  else if (rirBefore !== null && topRir! - rirBefore >= 1) hs.stim.for.push({ text: `Top sets average ${f1(topRir!)} reps in reserve, up from ${f1(rirBefore)}.`, weight: 2, sessionIds: recentIds })
  else if (topRir !== null && topRir <= 2) hs.stim.against.push({ text: `Top sets average ${f1(topRir)} RIR.`, weight: 1 })
  else if (topRir === null) hs.stim.missing.push('Reps in reserve on top sets.')

  // Fatigue
  const vr = a.metrics.volumeRatio
  if (vr !== null && vr > 1.4) hs.fat.for.push({ text: `Weekly sets are up ${Math.round((vr - 1) * 100)}% over the last two weeks.`, weight: 2 })
  else if (vr !== null && vr >= 0.8 && vr <= 1.2 && !down) hs.fat.against.push({ text: 'Weekly volume has been steady.', weight: 1 })
  if (topRir !== null && topRir <= 1) hs.fat.for.push({ text: `Top sets average ${f1(topRir)} RIR — close to failure most sessions.`, weight: 2, sessionIds: recentIds })
  else if (topRir !== null && topRir >= 2) hs.fat.against.push({ text: `Top sets keep ${f1(topRir)} reps in reserve on average.`, weight: 1 })
  if (hardPerWeek !== null && hardPerWeek > 20) hs.fat.for.push({ text: `${f1(hardPerWeek)} hard sets a week on one lift is a lot.`, weight: 1 })
  if (rising.length) hs.fat.against.push({ text: `Your ${list(rising)} still ${rising.length > 1 ? 'go' : 'goes'} up.`, weight: 1 })
  else if (stuck.length) hs.fat.for.push({ text: `Your ${list(stuck)} stopped improving too.`, weight: 1, others: true })
  if (setsBefore || daysBefore) hs.fat.against.push({ text: 'You have done less for this lift lately, not more.', weight: 2 })
  else if (down) hs.fat.for.push({ text: 'Numbers are trending down rather than flat.', weight: 2, sessionIds: recentIds })

  // Execution / measurement
  if (a.metrics.rirCoverage < 0.5) hs.exec.for.push({ text: `RIR logged on ${Math.round(a.metrics.rirCoverage * 100)}% of sessions.`, weight: 1 })
  else if (a.metrics.rirCoverage >= 0.8) hs.exec.against.push({ text: 'Effort is logged consistently.', weight: 1 })
  if (noisePct !== null && noisePct > 3) hs.exec.for.push({ text: `Session-to-session swings of about ±${f1(noisePct)}% are large.`, weight: 2 })
  else if (noisePct !== null && noisePct <= 1.5) hs.exec.against.push({ text: `Sessions are consistent (±${f1(noisePct)}%).`, weight: 1 })
  if (a.sinceChange) hs.exec.for.push({ text: `Execution changed on ${a.sinceChange.date} (${a.sinceChange.note}).`, weight: 2 })

  // Specificity
  if (heavyShare !== null && recentPts.length >= 2) {
    if (heavyShare < 0.25 && !alwaysLight) hs.spec.for.push({ text: `${heavy} of ${recentPts.length} recent sessions had a top set at 80%+ of your usual max.`, weight: 2, sessionIds: recentIds })
    else if (heavyShare >= 0.5) hs.spec.against.push({ text: `${heavy} of ${recentPts.length} recent sessions included heavy top sets.`, weight: 2 })
  } else hs.spec.missing.push('Recent sessions with this lift.')

  // Recovery
  const bm = input.bodyMassChangePctPerWeek
  if (bm === null) hs.rec.missing.push('Body-weight trend.')
  else if (bm <= -0.5) hs.rec.for.push({ text: `Body weight is falling about ${f1(Math.abs(bm))}% a week.`, weight: 2, needs: 'profile' })
  else if (bm >= -0.2) hs.rec.against.push({ text: 'Body weight is stable or rising.', weight: 1, needs: 'profile' })
  if (a.symptomContext) hs.rec.for.push({ text: 'Recent symptoms in areas this lift loads.', weight: 2, needs: 'recovery' })
  if (rising.length) hs.rec.against.push({ text: `Your ${list(rising)} still ${rising.length > 1 ? 'go' : 'goes'} up. Poor sleep or food would slow ${rising.length > 1 ? 'them' : 'it'} too.`, weight: 2 })
  else if (stuck.length) hs.rec.for.push({ text: `Your ${list(stuck)} stopped improving too.`, weight: 2, others: true })
  const felt = input.feelings
  if (felt && felt.runDown >= 2 && felt.runDown * 5 >= felt.workouts)
    hs.rec.for.push({ text: `You felt run down before ${felt.runDown} of your last ${felt.workouts} workouts.`, weight: felt.runDown * 3 >= felt.workouts ? 2 : 1, needs: 'recovery' })
  else if (felt && felt.fine >= 4 && felt.runDown * 5 < felt.fine) hs.rec.against.push({ text: `You felt fine before ${felt.fine} of your last ${felt.workouts} workouts.`, weight: 1, needs: 'recovery' })
  else if (!felt || felt.runDown + felt.fine === 0) hs.rec.missing.push('How you felt before your workouts. You can say so when you start one.')

  // Equipment
  if (a.sinceChange) hs.equip.for.push({ text: `Comparable series restarted on ${a.sinceChange.date}: ${a.sinceChange.note}.`, weight: 2 })
  else hs.equip.against.push({ text: 'Same lift standard and setup throughout.', weight: 1 })

  // Technique
  if (dominantSticking) hs.tech.for.push({ text: `Most noted sticking points are "${dominantSticking[0]}" (${dominantSticking[1]} of ${stickTotal}).`, weight: 1 })
  else hs.tech.missing.push('Sticking-point notes on hard sets.')
  if (a.outlier) hs.tech.for.push({ text: `An off session on ${a.outlier.localDate}.`, weight: 1, sessionIds: [a.outlier.sessionId] })
  hs.tech.missing.push('Video of top sets.')

  // Tissue / muscle limitation (hypothesis only)
  const regs = LIFT_REGIONS[input.lift]
  for (const r of regs) {
    const rb = input.regions?.[r]
    if (!rb) continue
    if (rb.weakSpot) hs.tissue.for.push({ text: `Sticking-point pattern points at ${r.replace('-', ' ')} (a hypothesis — sticking points alone don't prove weakness).`, weight: 1 })
    if (rb.tone === 'red') hs.tissue.for.push({ text: `Very little direct work for ${r.replace('-', ' ')} (${rb.weeklySets ?? 0} sets/week).`, weight: 1 })
  }
  if (regs.every((r) => input.regions?.[r]?.tone === 'green')) hs.tissue.against.push({ text: 'The muscles this lift relies on get typical weekly volume.', weight: 1 })
  for (const t of input.tendonFlags ?? []) hs.tissue.for.push({ text: `Tendon area flagged: ${t}.`, weight: 1, needs: 'recovery' })
  if (!input.regions) hs.tissue.missing.push('Two or more weeks of logged sets for muscle balance.')

  // Enough hard work that has stopped paying off
  const { flatWeeks } = a.metrics
  if (a.status === 'plateau' && hardPerWeek !== null && hardPerWeek >= little.sets && (topRir === null || topRir < 3.5) && flatWeeks !== null) {
    hs.same.for.push({ text: `Enough hard sets every week, but no clear gain for about ${flatWeeks} weeks.`, weight: 2, sessionIds: recentIds })
    if (rising.length) hs.same.for.push({ text: `The same plan still works for your ${list(rising)}.`, weight: 1 })
  }
  const sinceChange = input.changedOn ? end - dayNumber(input.changedOn) : null
  if (sinceChange !== null && sinceChange < 28) hs.same.against.push({ text: `Your plan changed ${sinceChange < 7 ? 'this week' : `${times(Math.round(sinceChange / 7), 'week')} ago`}, so it needs more time.`, weight: 2 })

  const out: Hypothesis[] = Object.values(hs).map((h) => {
    const score = 0.15 + h.for.reduce((t, e) => t + e.weight * 0.12, 0) - h.against.reduce((t, e) => t + e.weight * 0.1, 0)
    const plausibility = Math.round(Math.min(0.95, Math.max(0, score)) * 100) / 100
    const level: Hypothesis['level'] = h.for.length === 0 && h.against.length === 0 ? 'unknown' : plausibility >= 0.45 ? 'likely' : plausibility >= 0.27 ? 'possible' : 'unlikely'
    return { id: h.id, title: TITLES[h.id], plausibility, level, for: h.for, against: h.against, missing: h.missing, check: CHECKS[h.id] }
  })
  const rank = { likely: 0, possible: 1, unknown: 2, unlikely: 3 }
  return out.sort((x, y) => rank[x.level] - rank[y.level] || y.plausibility - x.plausibility || x.id.localeCompare(y.id))
}
