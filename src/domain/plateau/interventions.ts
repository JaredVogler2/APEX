/**
 * Candidate plateau interventions, ranked by plausibility (of the hypotheses they address),
 * specificity, fatigue cost, time cost, evidence quality, safety restrictions and the athlete's
 * past choices. One conservative, reversible change is recommended at a time; load progression is
 * never offered while symptoms or restrictions hold the lift.
 */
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
  { kind: 'add-backoff', targets: { 'inadequate-stimulus': 0.9 }, fatigue: 1, minutesPerWeek: 8, evidence: 'moderate', progressesLoad: false, reviewDays: 21 },
  { kind: 'reduce-volume', targets: { 'excessive-fatigue': 0.9, recovery: 0.5 }, fatigue: 0, minutesPerWeek: -6, evidence: 'practice', progressesLoad: false, reviewDays: 10 },
  { kind: 'redistribute-frequency', targets: { 'inadequate-stimulus': 0.5, 'excessive-fatigue': 0.4 }, fatigue: 0, minutesPerWeek: 0, evidence: 'limited', progressesLoad: false, reviewDays: 28 },
  { kind: 'rep-range-lower', targets: { 'insufficient-specificity': 0.7 }, fatigue: 1, minutesPerWeek: 0, evidence: 'moderate', progressesLoad: false, reviewDays: 21 },
  { kind: 'heavy-single', targets: { 'insufficient-specificity': 0.9, technique: 0.3 }, fatigue: 1, minutesPerWeek: 5, evidence: 'limited', progressesLoad: false, reviewDays: 21 },
  { kind: 'variation', targets: { technique: 0.6, 'tissue-limitation': 0.5, 'insufficient-specificity': 0.3 }, fatigue: 1, minutesPerWeek: 10, evidence: 'limited', progressesLoad: false, reviewDays: 28 },
  { kind: 'accessory', targets: { 'tissue-limitation': 0.8, 'inadequate-stimulus': 0.2 }, fatigue: 1, minutesPerWeek: 10, evidence: 'limited', progressesLoad: false, reviewDays: 28 },
  { kind: 'technique-practice', targets: { technique: 0.8, 'inconsistent-execution': 0.6 }, fatigue: 0, minutesPerWeek: 6, evidence: 'practice', progressesLoad: false, reviewDays: 14 },
  { kind: 'recovery-focus', targets: { recovery: 0.9, 'excessive-fatigue': 0.3 }, fatigue: 0, minutesPerWeek: 0, evidence: 'practice', progressesLoad: false, reviewDays: 14 },
  { kind: 'log-effort', targets: { 'inconsistent-execution': 0.7 }, fatigue: 0, minutesPerWeek: 0, evidence: 'practice', progressesLoad: false, reviewDays: 14 },
  { kind: 'keep-standard', targets: { equipment: 0.9, 'inconsistent-execution': 0.4 }, fatigue: 0, minutesPerWeek: 0, evidence: 'practice', progressesLoad: false, reviewDays: 21 },
]

const VARIATION: Record<LiftKey, Record<string, { id: string; name: string }>> = {
  bench: { 'off-chest': { id: 'paused-bench', name: 'paused bench' }, midrange: { id: 'spoto-press', name: 'Spoto press' }, lockout: { id: 'close-grip-bench', name: 'close-grip bench' }, default: { id: 'paused-bench', name: 'paused bench' } },
  squat: { bottom: { id: 'paused-squat', name: 'paused squat' }, midrange: { id: 'tempo-squat', name: 'tempo squat' }, lockout: { id: 'box-squat', name: 'box squat' }, default: { id: 'paused-squat', name: 'paused squat' } },
  deadlift: { floor: { id: 'deficit-deadlift', name: 'deficit deadlift' }, knee: { id: 'paused-deadlift', name: 'paused deadlift' }, lockout: { id: 'block-pull', name: 'block pull' }, grip: { id: 'paused-deadlift', name: 'paused deadlift' }, default: { id: 'paused-deadlift', name: 'paused deadlift' } },
}
const ACCESSORY: Record<LiftKey, Record<string, { id: string; name: string }>> = {
  bench: { 'off-chest': { id: 'db-bench', name: 'dumbbell bench' }, midrange: { id: 'overhead-press', name: 'overhead press' }, lockout: { id: 'triceps-pushdown', name: 'triceps pushdowns' }, default: { id: 'skull-crusher', name: 'skull crushers' } },
  squat: { bottom: { id: 'bulgarian-split-squat', name: 'split squats' }, midrange: { id: 'back-extension', name: 'back extensions' }, lockout: { id: 'hip-thrust', name: 'hip thrusts' }, default: { id: 'bulgarian-split-squat', name: 'split squats' } },
  deadlift: { floor: { id: 'front-squat', name: 'front squats' }, knee: { id: 'romanian-deadlift', name: 'Romanian deadlifts' }, lockout: { id: 'barbell-row', name: 'barbell rows' }, grip: { id: 'farmer-carry', name: 'farmer carries' }, default: { id: 'romanian-deadlift', name: 'Romanian deadlifts' } },
}
const NAME: Record<LiftKey, string> = { bench: 'bench', squat: 'squat', deadlift: 'deadlift' }

function describeOption(kind: InterventionKind, lift: LiftKey, sticking: string | null): { title: string; detail: string; test: string; exerciseId?: string } {
  const n = NAME[lift]
  const v = VARIATION[lift][sticking ?? 'default'] ?? VARIATION[lift].default!
  const acc = ACCESSORY[lift][sticking ?? 'default'] ?? ACCESSORY[lift].default!
  switch (kind) {
    case 'hold-load':
      return { title: `Hold the ${n} load for two weeks`, detail: 'Repeat your current top-set load and aim for one more rep or one more rep in reserve before adding weight.', test: 'Success: one more rep, or the same reps at 1 higher RIR, at the same load within two weeks.' }
    case 'smaller-increments':
      return { title: 'Use smaller load jumps', detail: `Add the smallest load you can (micro plates if you have them) to ${n} top sets instead of a full jump.`, test: 'Success: three consecutive sessions with a small load increase and RIR held.' }
    case 'add-backoff':
      return { title: `Add one back-off set to ${n} sessions`, detail: 'After the top set, one more set at about 90% of its load, RIR 2–3. About two hard sets a week more.', test: 'Success: estimated max up by more than the usual noise after three weeks.' }
    case 'reduce-volume':
      return { title: `Cut ${n} volume for one week`, detail: 'Keep the top-set load, drop roughly a third of the sets for a week, then return to normal.', test: 'Success: the session after the lighter week matches or beats your recent best.' }
    case 'redistribute-frequency':
      return { title: `Spread ${n} sets over one more day`, detail: 'Same weekly sets, one extra session — fresher sets without more total work.', test: 'Success: estimated max trending up again over four weeks.' }
    case 'rep-range-lower':
      return { title: 'Shift working sets to 3–5 reps', detail: `Heavier ${n} sets with fewer reps, keeping RIR 2.`, test: 'Success: top sets of 3 rise over three weeks.' }
    case 'heavy-single':
      return { title: `Add one weekly ${n} single at about RIR 2`, detail: 'Practice heavier loads without testing a max. Stop if the bar speed drops sharply.', test: 'Success: the same single feels easier (higher RIR) or moves up after three weeks.' }
    case 'variation':
      return { title: `Swap one ${n} session for ${v.name}`, detail: `A close variation that trains ${sticking ? 'the range where your reps slow' : 'position and control'}. Keep the competition lift in your other session.`, test: `Success: ${n} estimate up after four weeks, with ${v.name} loads rising.`, exerciseId: v.id }
    case 'accessory':
      return { title: `Add ${acc.name} twice a week`, detail: 'Two to three sets at RIR 2. A test of whether that muscle is limiting — not proof that it is.', test: `Success: ${n} estimate up after four weeks while ${acc.name} progress.`, exerciseId: acc.id }
    case 'technique-practice':
      return { title: 'Technique practice and video', detail: `Two lighter ${n} sets at RIR 4 focusing on setup and bar path; film top sets.`, test: 'Success: steadier session-to-session numbers over two weeks.' }
    case 'recovery-focus':
      return { title: 'Recovery first', detail: 'Keep training as planned (no load increases) and prioritize sleep and food for two weeks.', test: 'Success: body-weight trend stable and numbers back within the normal range.' }
    case 'log-effort':
      return { title: 'Log reps in reserve on top sets', detail: 'Two weeks of consistent effort ratings so fatigue and strength can be told apart.', test: 'Success: RIR recorded on at least 4 of 5 sessions.' }
    case 'keep-standard':
      return { title: 'Keep one standard and setup', detail: 'Same pause, depth, bar and setup for three weeks so sessions are comparable.', test: 'Success: three weeks of comparable sessions.' }
  }
}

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
}

export function rankInterventions(input: RankInput): InterventionOption[] {
  const a = input.analysis
  if (a.status === 'progressing' || a.status === 'deload') return []
  const plaus = new Map(input.hypotheses.map((h) => [h.id, h.level === 'unlikely' ? h.plausibility * 0.3 : h.plausibility]))
  const evidenceW = { moderate: 0.15, limited: 0.08, practice: 0.05 }
  const out: InterventionOption[] = []
  for (const s of SPECS) {
    if (input.active?.includes(s.kind)) continue
    if (a.status === 'insufficient' && !['log-effort', 'keep-standard', 'hold-load'].includes(s.kind)) continue
    // Safety first: no progression and nothing that adds fatigue while symptoms or restrictions apply.
    if (input.safety !== 'ok' || a.symptomContext) {
      if (s.progressesLoad || s.fatigue > 0) continue
    }
    if (input.safety === 'blocked' && s.kind !== 'recovery-focus') continue
    const addresses = (Object.keys(s.targets) as HypothesisId[]).filter((h) => (plaus.get(h) ?? 0) > 0)
    let score = 0
    for (const [h, w] of Object.entries(s.targets) as [HypothesisId, number][]) score += (plaus.get(h) ?? 0) * w
    score += evidenceW[s.evidence] - s.fatigue * 0.05 - Math.max(0, s.minutesPerWeek) * 0.004
    if (a.status === 'insufficient') score += s.kind === 'log-effort' ? 0.3 : s.kind === 'keep-standard' && a.sinceChange ? 0.3 : 0
    if (a.symptomContext && s.kind === 'recovery-focus') score += 0.3
    if (input.rejected?.includes(s.kind)) score -= 0.25
    const d = describeOption(s.kind, input.lift, input.sticking)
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
