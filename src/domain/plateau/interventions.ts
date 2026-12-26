/**
 * Candidate plateau interventions, ranked by plausibility (of the hypotheses they address),
 * specificity, fatigue cost, time cost, evidence quality, safety restrictions and the athlete's
 * past choices. One conservative, reversible change is recommended at a time; load progression is
 * never offered while symptoms or restrictions hold the lift.
 */
import { exerciseName, inSentence } from '../catalog/catalog'
import type { PlateauAnalysis } from './engine'
import type { Hypothesis, HypothesisId, LiftKey } from './diagnose'

export type InterventionKind =
  | 'hold-load'
  | 'smaller-increments'
  | 'add-backoff'
  | 'reduce-volume'
  | 'redistribute-frequency'
  | 'rep-range-lower'
  | 'heavy-single'
  | 'variation'
  | 'accessory'
  | 'technique-practice'
  | 'recovery-focus'
  | 'log-effort'
  | 'keep-standard'

export interface InterventionOption {
  kind: InterventionKind
  title: string
  detail: string
  /** The recommended test that decides whether it worked. */
  test: string
  reviewDays: number
  fatigue: 0 | 1 | 2
  minutesPerWeek: number
  evidence: 'moderate' | 'limited' | 'practice'
  progressesLoad: boolean
  addresses: HypothesisId[]
  score: number
  exerciseId?: string
  /** What it takes the place of in the athlete's week, once tried on their plan (onPlan.ts). */
  cost?: string
  /** The one plan day it is for, when the week has no room for it on every day with the lift. */
  dayKey?: string
}

interface Spec {
  kind: InterventionKind
  targets: Partial<Record<HypothesisId, number>>
  fatigue: 0 | 1 | 2
  minutesPerWeek: number
  evidence: InterventionOption['evidence']
  progressesLoad: boolean
  reviewDays: number
}

const SPECS: Spec[] = [
  { kind: 'hold-load', targets: { 'excessive-fatigue': 0.6, 'inconsistent-execution': 0.5, technique: 0.3, recovery: 0.4 }, fatigue: 0, minutesPerWeek: 0, evidence: 'practice', progressesLoad: false, reviewDays: 14 },
  { kind: 'smaller-increments', targets: { 'inadequate-stimulus': 0.3, 'insufficient-specificity': 0.2 }, fatigue: 0, minutesPerWeek: 0, evidence: 'practice', progressesLoad: true, reviewDays: 21 },
  { kind: 'add-backoff', targets: { 'inadequate-stimulus': 0.9, 'same-work': 0.4 }, fatigue: 1, minutesPerWeek: 8, evidence: 'moderate', progressesLoad: false, reviewDays: 21 },
  { kind: 'reduce-volume', targets: { 'excessive-fatigue': 0.9, recovery: 0.5 }, fatigue: 0, minutesPerWeek: -6, evidence: 'practice', progressesLoad: false, reviewDays: 10 },
  { kind: 'redistribute-frequency', targets: { 'inadequate-stimulus': 0.5, 'excessive-fatigue': 0.4 }, fatigue: 0, minutesPerWeek: 0, evidence: 'limited', progressesLoad: false, reviewDays: 28 },
  { kind: 'rep-range-lower', targets: { 'insufficient-specificity': 0.7, 'same-work': 0.3 }, fatigue: 1, minutesPerWeek: 0, evidence: 'moderate', progressesLoad: false, reviewDays: 21 },
  { kind: 'heavy-single', targets: { 'insufficient-specificity': 0.9, technique: 0.3 }, fatigue: 1, minutesPerWeek: 5, evidence: 'limited', progressesLoad: false, reviewDays: 21 },
  { kind: 'variation', targets: { 'same-work': 0.8, technique: 0.6, 'tissue-limitation': 0.5, 'insufficient-specificity': 0.3 }, fatigue: 1, minutesPerWeek: 10, evidence: 'limited', progressesLoad: false, reviewDays: 28 },
  { kind: 'accessory', targets: { 'tissue-limitation': 0.8, 'inadequate-stimulus': 0.2 }, fatigue: 1, minutesPerWeek: 10, evidence: 'limited', progressesLoad: false, reviewDays: 28 },
  { kind: 'technique-practice', targets: { technique: 0.8, 'inconsistent-execution': 0.6 }, fatigue: 0, minutesPerWeek: 6, evidence: 'practice', progressesLoad: false, reviewDays: 14 },
  { kind: 'recovery-focus', targets: { recovery: 0.9, 'excessive-fatigue': 0.3 }, fatigue: 0, minutesPerWeek: 0, evidence: 'practice', progressesLoad: false, reviewDays: 14 },
  { kind: 'log-effort', targets: { 'inconsistent-execution': 0.7 }, fatigue: 0, minutesPerWeek: 0, evidence: 'practice', progressesLoad: false, reviewDays: 14 },
  { kind: 'keep-standard', targets: { equipment: 0.9, 'inconsistent-execution': 0.4 }, fatigue: 0, minutesPerWeek: 0, evidence: 'practice', progressesLoad: false, reviewDays: 21 },
]

/** Close variations and supporting exercises by where the lift slows down, the best match first. */
const VARIATION: Record<LiftKey, Record<string, readonly string[]>> = {
  bench: {
    'off-chest': ['paused-bench', 'spoto-press', 'tempo-bench', 'incline-bench'],
    midrange: ['spoto-press', 'close-grip-bench', 'incline-bench', 'pin-press'],
    lockout: ['close-grip-bench', 'pin-press', 'floor-press'],
    default: ['paused-bench', 'close-grip-bench', 'spoto-press', 'incline-bench'],
  },
  squat: {
    bottom: ['paused-squat', 'front-squat', 'tempo-squat'],
    midrange: ['tempo-squat', 'front-squat', 'paused-squat'],
    lockout: ['box-squat', 'front-squat'],
    default: ['paused-squat', 'front-squat', 'tempo-squat', 'box-squat'],
  },
  deadlift: {
    floor: ['deficit-deadlift', 'paused-deadlift'],
    knee: ['paused-deadlift', 'deficit-deadlift'],
    lockout: ['block-pull', 'paused-deadlift'],
    grip: ['paused-deadlift', 'deficit-deadlift'],
    default: ['paused-deadlift', 'deficit-deadlift', 'block-pull'],
  },
}
const ACCESSORY: Record<LiftKey, Record<string, readonly string[]>> = {
  bench: {
    'off-chest': ['db-bench', 'cable-fly', 'dip'],
    midrange: ['overhead-press', 'db-shoulder-press', 'dip'],
    lockout: ['triceps-pushdown', 'skull-crusher', 'dip'],
    default: ['skull-crusher', 'triceps-pushdown', 'db-bench', 'dip'],
  },
  squat: {
    bottom: ['bulgarian-split-squat', 'leg-press', 'hack-squat'],
    midrange: ['back-extension', 'good-morning', 'leg-press'],
    lockout: ['hip-thrust', 'leg-press'],
    default: ['bulgarian-split-squat', 'leg-press', 'hack-squat', 'leg-extension'],
  },
  deadlift: {
    floor: ['leg-press', 'back-extension'],
    knee: ['romanian-deadlift', 'back-extension'],
    lockout: ['hip-thrust', 'barbell-row'],
    grip: ['farmer-carry', 'dead-hang'],
    default: ['romanian-deadlift', 'back-extension', 'leg-curl'],
  },
}

/** What the athlete's own plan and gym allow. */
export interface OptionRules {
  /** An exercise that is available, wanted and not in the plan yet. */
  usable?: (exerciseId: string) => boolean
  /** False when every day of the plan already trains the lift, so its sets can't be spread further. */
  canSpread?: boolean
  /** Heavy singles are for athletes with some practice. */
  novice?: boolean
}

const NAME: Record<LiftKey, string> = { bench: 'bench', squat: 'squat', deadlift: 'deadlift' }
/** Below this score nothing in the log speaks for an option. */
const LEAST = 0.1

function describeOption(kind: InterventionKind, lift: LiftKey, sticking: string | null, usable: OptionRules['usable']): { title: string; detail: string; test: string; exerciseId?: string } | null {
  const n = NAME[lift]
  const first = (from: Record<string, readonly string[]>) => (from[sticking ?? 'default'] ?? from.default!).find((id) => usable?.(id) ?? true)
  const named = (id: string) => ({ id, name: inSentence(exerciseName(id)) })
  switch (kind) {
    case 'hold-load':
      return { title: `Hold the ${n} load for two weeks`, detail: 'Keep the weight of your top set. Aim for one more rep, or one more rep left, before you add weight.', test: 'Success: one more rep, or one more rep left, at the same weight within two weeks.' }
    case 'smaller-increments':
      return { title: 'Use smaller load jumps', detail: `Add the smallest weight you can to your ${n} top sets, with micro plates if you have them.`, test: 'Success: a new best within three weeks.' }
    case 'add-backoff':
      return { title: `Add one back-off set to ${n} workouts`, detail: 'After the top set, one more lighter set that leaves about 3 reps.', test: 'Success: your estimated max is up after three weeks, by more than good and bad days alone.' }
    case 'reduce-volume':
      return { title: `Cut ${n} volume for one week`, detail: 'Keep the weight of your top set and do about a third fewer sets for a week. Then go back to normal.', test: 'Success: the workout after the lighter week matches or beats your recent best.' }
    case 'redistribute-frequency':
      return { title: `Spread ${n} sets over one more day`, detail: 'The same sets a week on one more day, so you do each of them fresher.', test: 'Success: your estimated max goes up again within four weeks.' }
    case 'rep-range-lower':
      return { title: 'Shift working sets to 3–5 reps', detail: `Heavier ${n} sets with fewer reps, still with 2 reps left.`, test: 'Success: top sets of 3 rise over three weeks.' }
    case 'heavy-single':
      return { title: `Add one weekly ${n} single at about RIR 2`, detail: 'It gets you used to heavy weights without testing a max. Stop if the bar slows down sharply.', test: 'Success: after three weeks the same single leaves more reps, or you do it with more weight.' }
    case 'variation': {
      const id = first(VARIATION[lift])
      if (!id) return null
      const { name } = named(id)
      return { title: `Try the ${name} for your ${n}`, detail: `A close variation once a week, which trains ${sticking ? 'the range where your reps slow' : 'position and control'}. Your other ${n} work stays.`, test: `Success: ${n} estimate up after four weeks, and more weight on the ${name}.`, exerciseId: id }
    }
    case 'accessory': {
      const id = first(ACCESSORY[lift])
      if (!id) return null
      const { name } = named(id)
      return { title: `Add ${name} for your ${n}`, detail: 'Three sets on up to two days a week. It tests whether that muscle holds the lift back; it isn’t proof.', test: `Success: ${n} estimate up after four weeks, and more weight on the ${name}.`, exerciseId: id }
    }
    case 'technique-practice':
      return { title: 'Technique practice and video', detail: `Two lighter ${n} sets with 4 reps left, for your setup and bar path. Film your top sets.`, test: 'Success: a new best within two weeks.' }
    case 'recovery-focus':
      return { title: 'Recovery first', detail: 'Train as planned without adding weight, and give sleep and food the attention for two weeks.', test: 'Success: your lifts go up again within two weeks.' }
    case 'log-effort':
      return { title: 'Log reps in reserve on top sets', detail: 'Two weeks of it are enough to tell tiredness from lost strength.', test: 'Success: most of your sets have it after two weeks.' }
    case 'keep-standard':
      return { title: 'Keep one standard and setup', detail: 'The same pause, depth, bar and setup for three weeks, so your workouts can be compared.', test: 'Success: enough comparable workouts to judge the lift.' }
  }
}

/** One more back-off set a week instead of one in every workout with the lift. */
export const oneDayOption = (lift: LiftKey, day: { key: string; label: string }): Pick<InterventionOption, 'title' | 'detail' | 'minutesPerWeek' | 'dayKey'> => ({
  title: `Add one ${NAME[lift]} back-off set a week`,
  detail: `On ${day.label}, after the top set: one more lighter set that leaves about 3 reps.`,
  minutesPerWeek: 4,
  dayKey: day.key,
})

export interface RankInput {
  lift: LiftKey
  analysis: PlateauAnalysis
  hypotheses: readonly Hypothesis[]
  /** Safety: the lift is blocked or held by symptoms or restrictions. */
  safety: 'ok' | 'hold' | 'blocked'
  sticking: string | null
  /** Kinds the athlete rejected recently for this lift (down-ranked). */
  rejected?: readonly InterventionKind[]
  /** Kinds currently active for this lift (not suggested again). */
  active?: readonly InterventionKind[]
  /** Kinds that were tried lately and didn't help (not suggested again). */
  failed?: readonly InterventionKind[]
  rules?: OptionRules
}

export function rankInterventions(input: RankInput): InterventionOption[] {
  const a = input.analysis
  if (a.status === 'progressing' || a.status === 'deload') return []
  const plaus = new Map(input.hypotheses.map((h) => [h.id, h.level === 'unlikely' ? h.plausibility * 0.3 : h.plausibility]))
  const evidenceW = { moderate: 0.15, limited: 0.08, practice: 0.05 }
  const out: InterventionOption[] = []
  const free = input.safety === 'ok' && !a.symptomContext
  for (const s of SPECS) {
    if (input.active?.includes(s.kind) || input.failed?.includes(s.kind) || (s.kind === 'redistribute-frequency' && input.rules?.canSpread === false) || (s.kind === 'heavy-single' && input.rules?.novice)) continue
    // Too little to judge: only what makes the next workouts easier to compare, and only where that is missing.
    if (a.status === 'insufficient' && !((s.kind === 'log-effort' && a.metrics.rirCoverage < 0.5) || (s.kind === 'keep-standard' && a.sinceChange) || (s.kind === 'hold-load' && !free))) continue
    // A lift that stalled is already at the same weight for weeks. Holding it is only for one that slips, or hurts.
    if (s.kind === 'hold-load' && a.status === 'plateau' && free) continue
    // A lift that goes down gets less to recover from first. More work is for one that got less than before.
    if (a.status === 'regression' && s.fatigue > 0 && !(plaus.get('inadequate-stimulus')! >= 0.27)) continue
    // Safety first: no progression and nothing that adds fatigue while symptoms or restrictions apply.
    if (!free && (s.progressesLoad || s.fatigue > 0)) continue
    if (input.safety === 'blocked' && s.kind !== 'recovery-focus') continue
    const addresses = (Object.keys(s.targets) as HypothesisId[]).filter((h) => (plaus.get(h) ?? 0) > 0)
    let score = 0
    for (const [h, w] of Object.entries(s.targets) as [HypothesisId, number][]) score += (plaus.get(h) ?? 0) * w
    score += evidenceW[s.evidence] - s.fatigue * 0.05 - Math.max(0, s.minutesPerWeek) * 0.004
    if (a.status === 'insufficient') score += s.kind === 'log-effort' ? 0.3 : s.kind === 'keep-standard' && a.sinceChange ? 0.3 : 0
    if (a.symptomContext && s.kind === 'recovery-focus') score += 0.3
    if (a.status === 'regression' && (s.kind === 'reduce-volume' || s.kind === 'hold-load')) score += 0.15
    if (input.rejected?.includes(s.kind)) score -= 0.25
    // For a stall, only what the log points to at least a little. "Not now" moves an option down, not out.
    if (free && (a.status === 'plateau' || a.status === 'regression') && score + (input.rejected?.includes(s.kind) ? 0.25 : 0) < LEAST) continue
    const d = describeOption(s.kind, input.lift, input.sticking, input.rules?.usable)
    if (!d) continue
    out.push({
      kind: s.kind,
      ...d,
      reviewDays: s.reviewDays,
      fatigue: s.fatigue,
      minutesPerWeek: s.minutesPerWeek,
      evidence: s.evidence,
      progressesLoad: s.progressesLoad,
      addresses,
      score: Math.round(score * 1000) / 1000,
    })
  }
  return out.sort((x, y) => y.score - x.score || x.fatigue - y.fatigue || x.kind.localeCompare(y.kind))
}
