/**
 * Evidence-linked plateau hypotheses. Each candidate explanation lists evidence for and against,
 * what is missing, and a safe way to gather more evidence. Plausibility is a transparent weighted
 * tally — not a probability, never a diagnosis, never a causal conclusion from correlation.
 * Sticking points alone do not prove muscle weakness.
 */
import type { BalanceTone, BodyRegionId } from '../body/muscleBalance'
import { median } from '../stats/robust'
import { dayNumber, type LocalDate } from '../time/time'
import type { PlateauAnalysis, SeriesInput } from './engine'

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

export interface EvidenceItem {
  text: string
  weight: 1 | 2 | 3
  sessionIds?: string[]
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
  /** Weekly hard sets for this lift, oldest first. */
  weeklyHardSets: readonly { start: LocalDate; sets: number }[]
  bodyMassChangePctPerWeek: number | null
  sticking: Readonly<Record<string, number>>
  regions?: Partial<Record<BodyRegionId, { tone: BalanceTone; weakSpot: boolean; weeklySets: number | null }>>
  /** Related tendon areas with a spike, gap or symptom flag (labels). */
  tendonFlags?: readonly string[]
}

export const LIFT_REGIONS: Record<LiftKey, BodyRegionId[]> = {
  bench: ['chest', 'front-delts', 'triceps'],
  squat: ['quads', 'glutes', 'adductors', 'lower-back'],
  deadlift: ['hamstrings', 'glutes', 'lower-back', 'upper-back', 'forearms'],
}

const TITLES: Record<HypothesisId, string> = {
  'inadequate-stimulus': 'Not enough training stimulus',
  'excessive-fatigue': 'Too much accumulated fatigue',
  'inconsistent-execution': 'Inconsistent execution or logging',
  'insufficient-specificity': 'Not enough heavy, specific practice',
  recovery: 'Recovery (sleep, food, stress)',
  equipment: 'Equipment or setup changes',
  technique: 'Technique',
  'tissue-limitation': 'A muscle or connective-tissue limit',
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
}

export function diagnose(input: DiagnosisInput): Hypothesis[] {
  const a = input.analysis
  // Only a potential plateau or a regression needs explaining; stable lifts are watched, and
  // insufficient data calls for gathering evidence rather than guessing at causes.
  if (a.status !== 'plateau' && a.status !== 'regression') return []
  const end = dayNumber(input.asOf)
  const recentPts = input.points.filter((p) => p.e1rm !== null && end - dayNumber(p.localDate) <= 28 && dayNumber(p.localDate) <= end)
  const recentIds = recentPts.map((p) => p.sessionId)
  const weeks = [...input.weeklyHardSets].sort((x, y) => dayNumber(x.start) - dayNumber(y.start))
  const last4 = weeks.filter((w) => end - dayNumber(w.start) <= 35 && end - dayNumber(w.start) >= 7)
  const hardPerWeek = last4.length ? last4.reduce((t, w) => t + w.sets, 0) / Math.max(4, last4.length) : null
  const perWeek = recentPts.length / 4
  const rirs = recentPts.flatMap((p) => (p.avgRir !== null ? [p.avgRir] : []))
  const avgRir = rirs.length ? rirs.reduce((x, y) => x + y, 0) / rirs.length : null
  const ref = median(input.points.filter((p) => p.e1rm !== null).map((p) => p.e1rm!))
  const heavy = ref ? recentPts.filter((p) => p.topLoad !== null && p.topLoad >= 0.85 * ref).length : 0
  const heavyShare = recentPts.length ? heavy / recentPts.length : null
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
  }
  const f1 = (n: number) => (Math.round(n * 10) / 10).toString()

  // Stimulus
  if (hardPerWeek === null) hs.stim.missing.push('Hard-set counts need RIR or RPE on working sets.')
  else if (hardPerWeek < 6) hs.stim.for.push({ text: `About ${f1(hardPerWeek)} hard sets a week on this lift.`, weight: 2 })
  else if (hardPerWeek >= 10) hs.stim.against.push({ text: `${f1(hardPerWeek)} hard sets a week is a solid dose.`, weight: 2 })
  if (perWeek < 1.5) hs.stim.for.push({ text: `About ${f1(perWeek)} sessions a week with this lift.`, weight: 1, sessionIds: recentIds })
  else if (perWeek >= 2) hs.stim.against.push({ text: `${f1(perWeek)} sessions a week.`, weight: 1 })
  if (avgRir !== null && avgRir >= 3.5) hs.stim.for.push({ text: `Top sets average ${f1(avgRir)} reps in reserve — fairly far from failure.`, weight: 2, sessionIds: recentIds })
  else if (avgRir !== null && avgRir <= 2) hs.stim.against.push({ text: `Top sets average ${f1(avgRir)} RIR.`, weight: 1 })
  else if (avgRir === null) hs.stim.missing.push('Reps in reserve on top sets.')

  // Fatigue
  const vr = a.metrics.volumeRatio
  if (vr !== null && vr > 1.4) hs.fat.for.push({ text: `Weekly hard sets are up ${Math.round((vr - 1) * 100)}% over the last two weeks.`, weight: 2 })
  else if (vr !== null && vr >= 0.8 && vr <= 1.2) hs.fat.against.push({ text: 'Weekly volume has been steady.', weight: 1 })
  if (avgRir !== null && avgRir <= 1) hs.fat.for.push({ text: `Top sets average ${f1(avgRir)} RIR — close to failure most sessions.`, weight: 2, sessionIds: recentIds })
  else if (avgRir !== null && avgRir >= 2) hs.fat.against.push({ text: `Top sets keep ${f1(avgRir)} reps in reserve on average.`, weight: 1 })
  if (hardPerWeek !== null && hardPerWeek > 20) hs.fat.for.push({ text: `${f1(hardPerWeek)} hard sets a week on one lift is a lot.`, weight: 1 })
  if (a.status === 'regression') hs.fat.for.push({ text: 'Numbers are trending down rather than flat.', weight: 1, sessionIds: recentIds })

  // Execution / measurement
  if (a.metrics.rirCoverage < 0.5) hs.exec.for.push({ text: `RIR logged on ${Math.round(a.metrics.rirCoverage * 100)}% of sessions.`, weight: 1 })
  else if (a.metrics.rirCoverage >= 0.8) hs.exec.against.push({ text: 'Effort is logged consistently.', weight: 1 })
  if (noisePct !== null && noisePct > 3) hs.exec.for.push({ text: `Session-to-session swings of about ±${f1(noisePct)}% are large.`, weight: 2 })
  else if (noisePct !== null && noisePct <= 1.5) hs.exec.against.push({ text: `Sessions are consistent (±${f1(noisePct)}%).`, weight: 1 })
  if (a.sinceChange) hs.exec.for.push({ text: `Execution changed on ${a.sinceChange.date} (${a.sinceChange.note}).`, weight: 2 })

  // Specificity
  if (heavyShare !== null && recentPts.length >= 2) {
    if (heavyShare < 0.25) hs.spec.for.push({ text: `${heavy} of ${recentPts.length} recent sessions had a top set at 85%+ of your usual max.`, weight: 2, sessionIds: recentIds })
    else if (heavyShare >= 0.5) hs.spec.against.push({ text: `${heavy} of ${recentPts.length} recent sessions included heavy top sets.`, weight: 2 })
  } else hs.spec.missing.push('Recent sessions with this lift.')

  // Recovery
  const bm = input.bodyMassChangePctPerWeek
  if (bm === null) hs.rec.missing.push('Body-weight trend.')
  else if (bm <= -0.5) hs.rec.for.push({ text: `Body weight is falling about ${f1(Math.abs(bm))}% a week.`, weight: 2 })
  else if (bm >= -0.2) hs.rec.against.push({ text: 'Body weight is stable or rising.', weight: 1 })
  if (a.symptomContext) hs.rec.for.push({ text: 'Recent symptoms in areas this lift loads.', weight: 2 })
  hs.rec.missing.push('Sleep and readiness are not logged.')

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
  for (const t of input.tendonFlags ?? []) hs.tissue.for.push({ text: `Tendon area flagged: ${t}.`, weight: 1 })
  if (!input.regions) hs.tissue.missing.push('Two or more weeks of logged sets for muscle balance.')

  const out: Hypothesis[] = Object.values(hs).map((h) => {
    const score = 0.15 + h.for.reduce((t, e) => t + e.weight * 0.12, 0) - h.against.reduce((t, e) => t + e.weight * 0.1, 0)
    const plausibility = Math.round(Math.min(0.95, Math.max(0, score)) * 100) / 100
    const level: Hypothesis['level'] = h.for.length === 0 && h.against.length === 0 ? 'unknown' : plausibility >= 0.45 ? 'likely' : plausibility >= 0.27 ? 'possible' : 'unlikely'
    return { id: h.id, title: TITLES[h.id], plausibility, level, for: h.for, against: h.against, missing: h.missing, check: CHECKS[h.id] }
  })
  const rank = { likely: 0, possible: 1, unknown: 2, unlikely: 3 }
  return out.sort((x, y) => rank[x.level] - rank[y.level] || y.plausibility - x.plausibility || x.id.localeCompare(y.id))
}
