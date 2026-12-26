/**
 * An AI's second opinion on the simulated athletes, scored by the same rules as APEX's own answer. The
 * question goes through the app's real path: the same facts, instructions, checks and spending limits.
 */
import type { AiDeps } from '../src/ai/client'
import { asAiError } from '../src/ai/errors'
import { askSecondOpinion, whyNotAsked } from '../src/coach/agent'
import { choicesOf, type Choice } from '../src/coach/caseFile'
import type { CoachEnv } from '../src/coach/env'
import { INTENTS } from '../src/coach/intents'
import type { SecondOpinion } from '../src/coach/secondOpinion'
import type { LimiterAction } from '../src/domain/insights/limiters'
import type { EvalCase } from './cases'
import { judge, row, type Finding, type Row } from './score'

/** One finding with one of its changes; null changes nothing. */
export type Pick = { choice: Choice; action: LimiterAction | null } | null

const finding = (p: Pick): Finding[] => (p ? [{ key: p.choice.item.key, kind: p.choice.item.kind, action: p.action }] : [])
export const judgePick = (c: EvalCase, choices: readonly Choice[], p: Pick) => ({ ...judge(c, finding(p)), offered: judge(c, choices.map((x) => x.item)).offered })

/** Picks that need no AI. They show what a score means. */
export const GUESSES = {
  best: {
    what: 'The best pick there is on the list',
    pick: (c: EvalCase, choices: readonly Choice[]): Pick => {
      if (c.problem.id === 'none') return null
      const choice = choices.find((x) => c.problem.names(x.item))
      if (!choice) return null
      const actions = choice.changes.map((x) => x.action)
      return { choice, action: actions.find(c.problem.solves) ?? actions[0] ?? null }
    },
  },
  first: { what: 'Always the first on the list, which is in alphabetical order', pick: (_c: EvalCase, choices: readonly Choice[]): Pick => (choices[0] ? { choice: choices[0], action: choices[0].changes[0]?.action ?? null } : null) },
  nothing: { what: 'Always “change nothing”', pick: (): Pick => null },
} as const
export type Guess = keyof typeof GUESSES

/** A pick written the way an AI has to reply. */
export function replyFor(p: Pick, over: Partial<SecondOpinion> = {}): SecondOpinion {
  return {
    finding: p?.choice.ref ?? null,
    explanation: p?.choice.causes[0]?.ref ?? null,
    change: p?.choice.changes.find((x) => x.action === p.action)?.ref ?? null,
    reasons: [{ text: 'This is what your log shows.', evidence: [p?.choice.ref ?? 'lift:squat'] }],
    against: null,
    runnerUp: null,
    expect: 'A new best in the next weeks.',
    sure: 'medium',
    alsoNoticed: null,
    wouldHelp: [],
    ...over,
  }
}

export interface Asked {
  id: string
  problem: string
  /**
   * answered: it could be scored. unusable: every reply failed APEX's checks, so the athlete would get
   * APEX's own review. refused, cut-off and failed are no answers, and say nothing about how good one is.
   */
  outcome: 'answered' | 'unusable' | 'refused' | 'cut-off' | 'failed' | 'not-asked'
  row: Row | null
  /** What was wrong with replies, or why there was none. */
  problems: string[]
  /** Sentences that APEX left out. */
  leftOut: number
  calls: number
  costUsd: number
  seconds: number
  /** Which models answered. */
  models: string[]
  fellBack: boolean
  replies: string[]
}

const ENDS = { refusal: 'refused', truncated: 'cut-off' } as Partial<Record<string, Asked['outcome']>>
/** Trouble that every further question would run into as well. */
const HOPELESS = new Set(['auth', 'permission', 'not-found', 'spend-cap', 'budget', 'pricing-unknown', 'origin', 'consent', 'bad-request', 'not-configured'])

export async function ask(c: EvalCase, days: number, env: CoachEnv, deps: AiDeps): Promise<Asked> {
  const base = { id: c.id, problem: c.problem.id, row: null, problems: [], leftOut: 0, calls: 0, costUsd: 0, seconds: 0, models: [], fellBack: false, replies: [] }
  const reason = whyNotAsked(env)
  if (reason) return { ...base, outcome: 'not-asked', problems: [reason] }
  // The app's own usage log knows every call, also those whose reply was no good.
  const used: Parameters<AiDeps['record']>[0][] = []
  const watched: AiDeps = { ...deps, record: (e) => (used.push(e), deps.record(e)) }
  const started = performance.now()
  const spent = () => ({
    calls: used.length,
    costUsd: used.reduce((t, e) => t + (e.costUsd ?? 0), 0),
    seconds: (performance.now() - started) / 1000,
    models: [...new Set(used.filter((e) => e.status === 'ok').map((e) => e.model))],
  })
  try {
    const { opinion, results, problems } = await askSecondOpinion({ env, question: INTENTS['weekly-review'].question({}) }, watched)
    const pick: Pick = opinion?.choice ? { choice: opinion.choice, action: opinion.action } : null
    return {
      ...base,
      ...spent(),
      outcome: opinion ? 'answered' : 'unusable',
      row: opinion && row(c, days, { said: pick?.choice.item.key ?? null, sure: opinion.sure }, judgePick(c, choicesOf(env), pick)),
      problems,
      leftOut: opinion?.leftOut ?? 0,
      fellBack: results.some((r) => r.fallbackUsed),
      replies: results.map((r) => r.text),
    }
  } catch (e) {
    const err = asAiError(e)
    // The run stops here. What the question cost so far is in the run's own count.
    if (HOPELESS.has(err.kind)) throw err
    return { ...base, ...spent(), outcome: ENDS[err.kind] ?? 'failed', problems: [err.message] }
  }
}
