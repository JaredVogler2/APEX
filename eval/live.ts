/** A run with a real AI: which athletes, what it costs at most, the questions, the report. */
import { costUsd, formatUsd, priceFor, worstCaseUsd } from '../src/ai/budget'
import { createAdapterFor, type AiDeps } from '../src/ai/client'
import { NO_CONSENT } from '../src/ai/consent'
import { asAiError } from '../src/ai/errors'
import { ANTHROPIC_API_ORIGIN } from '../src/ai/origins'
import { route } from '../src/ai/routing'
import { DEFAULT_AI_CONFIG, type AiConfig } from '../src/ai/store'
import type { Depth } from '../src/ai/types'
import { CredentialVault, memoryVaultStorage } from '../src/ai/vault'
import { whyNotAsked } from '../src/coach/agent'
import { INTENTS } from '../src/coach/intents'
import { fakeAi } from '../src/test/fakeAi'
import { athlete, type Athlete } from './athlete'
import { cases, PROBLEMS, USUAL_DAYS, type CaseSet, type EvalCase } from './cases'
import { ask, GUESSES, replyFor, type Asked, type Guess } from './opinion'
import { certainty, compare, table } from './score'

export interface LiveOptions {
  questions: number
  /** Each question is asked this many times, to see how steady the answers are. */
  times: number
  model: string
  depth: Depth
  /** USD per million tokens, for a model that APEX has no price for. */
  price: { input: number; output: number } | null
  maxUsd: number | null
}

/** What an answer usually takes, reasoning included. A guess for the estimate; the limit uses the most possible. */
const USUAL_OUTPUT = 2500
const CALLS = INTENTS['weekly-review'].prepared!.calls
const AT_ONCE = 4

/** Problems in turn, on another plan and way of logging each time. The ones that are never asked about are left out. */
export function pickCases(n: number, set: CaseSet = 'scoring'): EvalCase[] {
  const byProblem = PROBLEMS.filter((p) => p.id !== 'pain').map((p) => cases(set, 1).filter((c) => c.problem.id === p.id))
  const out: EvalCase[] = []
  for (let round = 0; out.length < n && round < 16; round++)
    for (const [k, mine] of byProblem.entries()) {
      // Five and sixteen share no divisor, so sixteen rounds take each athlete once.
      if (round < mine.length && out.length < n) out.push(mine[(round * (mine.length === 16 ? 5 : 1) + k) % mine.length]!)
    }
  return out
}

/** Lets the athletes train, and asks APEX first. */
export async function prepare(picked: readonly EvalCase[]): Promise<Athlete[]> {
  const out: Athlete[] = []
  for (const c of picked) out.push(await athlete(c, USUAL_DAYS))
  return out
}

/** What the run would cost, from the real questions. Nothing is sent for it. */
export async function quote(athletes: readonly Athlete[], { model, depth, price: custom, times }: LiveOptions): Promise<string> {
  const price = priceFor(model, custom, 'direct')
  if (!price) throw new Error(`APEX has no price for ${model}. Set APEX_EVAL_PRICE to its dollars per million tokens read and written, for example 2,10.`)
  const limit = route('strategist', depth, DEFAULT_AI_CONFIG.limits.maxOutputTokens).maxOutputTokens
  let [usual, most] = [0, 0]
  let asked = 0
  for (const { case: c, env } of athletes) {
    if (whyNotAsked(env)) continue
    const fake = fakeAi(() => JSON.stringify(replyFor(null)), { consent: env.consent }, true, env.now)
    await fake.ready()
    await ask(c, USUAL_DAYS, env, fake.deps)
    const read = fake.records[0]!.inputTokens
    usual += costUsd(price, { inputTokens: read, outputTokens: USUAL_OUTPUT, cacheReadTokens: 0, cacheWriteTokens: 0 })
    most += CALLS * worstCaseUsd(price, read, limit)
    asked++
  }
  return `${many(asked * times, 'question')} to ${model} about ${many(athletes.length, 'simulated athlete')}${times > 1 ? `, ${times} times each` : ''}: about ${formatUsd(usual * times)}, at most ${formatUsd(most * times)}.`
}

/** The app's own connection from a browser to Anthropic, with the run's limit as the athlete's limit. */
export async function liveDeps({ model, depth, price, maxUsd }: LiveOptions, key: string, createAdapter: AiDeps['createAdapter'] = createAdapterFor): Promise<AiDeps> {
  const limit = maxUsd ?? 0
  const config: AiConfig = {
    ...DEFAULT_AI_CONFIG,
    enabled: true,
    mode: 'direct',
    endpoint: ANTHROPIC_API_ORIGIN,
    model,
    depth,
    customPrice: price,
    directAcknowledgedAt: 1,
    consent: { ...NO_CONSENT, training: true },
    limits: { ...DEFAULT_AI_CONFIG.limits, perCallUsd: limit, perSessionUsd: limit, perMonthUsd: limit },
  }
  const vault = new CredentialVault(memoryVaultStorage())
  await vault.storeInMemory(key, ANTHROPIC_API_ORIGIN)
  return {
    loadConfig: async () => config,
    vault,
    createAdapter,
    record: async () => {},
    monthSpend: async () => 0,
    now: () => Date.now(),
    allowlist: () => [ANTHROPIC_API_ORIGIN],
    appOrigin: () => null,
  }
}

export interface LiveRun {
  asked: Asked[]
  stopped: string | null
  /** Every call that was made, also for a question that ended without an answer. */
  calls: number
  costUsd: number
}

/** Asks a few at a time, until all are done, the limit is reached, or something fails that would fail again. */
export async function run(athletes: readonly Athlete[], { times }: Pick<LiveOptions, 'times'>, deps: AiDeps): Promise<LiveRun> {
  const out: LiveRun = { asked: [], stopped: null, calls: 0, costUsd: 0 }
  const counted: AiDeps = {
    ...deps,
    record: (e) => {
      out.calls++
      out.costUsd += e.costUsd ?? 0
      return deps.record(e)
    },
  }
  // Every athlete once before anyone twice: a run that stops early still covers the problems, and the
  // same question is never asked twice at once, which the app would answer with one reply for both.
  for (let round = 0; round < times && !out.stopped; round++) {
    const queue = [...athletes]
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        while (queue.length && !out.stopped) {
          const next = queue.shift()!
          try {
            out.asked.push(await ask(next.case, USUAL_DAYS, next.env, counted))
          } catch (e) {
            out.stopped ??= asAiError(e).message
          }
        }
      }),
    )
  }
  return out
}

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function report(athletes: readonly Athlete[], { asked, stopped, calls, costUsd: cost }: LiveRun, o: LiveOptions): string {
  const rows = asked.flatMap((a) => a.row ?? [])
  const what = new Map(PROBLEMS.map((p) => [p.id, p.what]))
  const mine = new Map(athletes.map((a) => [a.case.id, a]))
  // The same questions for everyone: only athletes that the AI gave an answer on.
  const same = [...new Set(rows.map((r) => r.id))].map((id) => mine.get(id)!)
  const of = (outcome: Asked['outcome']) => asked.filter((a) => a.outcome === outcome).length
  const served = [...new Set(asked.flatMap((a) => a.models))]
  const perAthlete = new Map<string, Set<string>>()
  for (const r of rows) perAthlete.set(r.id, (perAthlete.get(r.id) ?? new Set()).add(r.said ?? 'nothing'))
  const seconds = asked.filter((a) => a.calls).map((a) => a.seconds).sort((a, b) => a - b)
  return [
    `# A second opinion on ${many(athletes.length, 'simulated athlete')}, by ${o.model}`,
    [
      `- Asked ${many(asked.length, 'question')} in ${many(calls, 'call')} for ${formatUsd(cost)}${stopped ? `. Stopped early: ${stopped}` : ''}`,
      `- ${of('answered')} answered, ${of('unusable')} with no usable reply, ${of('refused')} refused, ${of('cut-off')} cut off, ${of('failed')} failed on the way, ${of('not-asked')} not asked because too little was logged`,
      `- Answers came from ${served.join(', ') || 'no model'}${served.some((m) => m !== o.model) ? ' (not only the model that was asked)' : ''}`,
      `- APEX left out ${many(asked.reduce((t, a) => t + a.leftOut, 0), 'sentence')} that it couldn’t check`,
      ...(seconds.length ? [`- The middle question took ${seconds[seconds.length >> 1]!.toFixed(1)} s, the slowest ${seconds.at(-1)!.toFixed(1)} s`] : []),
      ...(o.times > 1 ? [`- ${[...perAthlete.values()].filter((s) => s.size === 1).length} of ${perAthlete.size} athletes got the same finding every time`] : []),
    ].join('\n'),
    compare([
      { what: 'The AI', scores: rows },
      { what: 'APEX’s own answer', scores: same.map((a) => a.own) },
      ...(Object.keys(GUESSES) as Guess[]).map((g) => ({ what: GUESSES[g].what, scores: same.flatMap((a) => a.guesses?.[g] ?? []) })),
    ]),
    table('Problem', rows, (r) => what.get(r.problem)!),
    '## How sure it was',
    certainty(rows),
  ].join('\n\n')
}
