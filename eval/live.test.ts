/** The scoring of an AI, tried out with scripted replies. Nothing goes over a network. */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createAnthropicAdapter } from '../src/ai/adapters/anthropic'
import type { MockOptions } from '../src/ai/adapters/mock'
import { resetSessionSpend } from '../src/ai/client'
import { AiError } from '../src/ai/errors'
import { anthropicEvents, fakeFetch, jsonResponse, streamResponse } from '../src/ai/testing'
import type { AiDeps } from '../src/ai/client'
import { choicesOf } from '../src/coach/caseFile'
import { fakeAi } from '../src/test/fakeAi'
import { cases, PROBLEMS } from './cases'
import type { Athlete } from './athlete'
import { liveDeps, pickCases, prepare, quote, report, run, type LiveOptions } from './live'
import { ask, GUESSES, replyFor, type Guess } from './opinion'

const KEY = ['sk', 'ant', 'api03', 'EVALTEST'.repeat(5)].join('-')
const MODEL = 'claude-sonnet-5-5'
const options: LiveOptions = { questions: 3, times: 1, model: MODEL, depth: 'balanced', price: null, maxUsd: 1 }

// Without good and bad days, so that every problem is on the list.
let athletes: Record<'stalled' | 'fine' | 'sore', Athlete>
beforeAll(async () => {
  const of = (problem: string) => cases('scoring', 1, 0).find((c) => c.id === `${problem}/apex-3/honest/1`)!
  const [stalled, fine, sore] = await prepare(['bench-stalled', 'none', 'pain'].map(of))
  athletes = { stalled: stalled!, fine: fine!, sore: sore! }
}, 60_000)
beforeEach(() => resetSessionSpend())

const guess = (a: Athlete, g: Guess) => JSON.stringify(replyFor(GUESSES[g].pick(a.case, choicesOf(a.env))))
const answered = async (a: Athlete, reply: MockOptions['reply']) => {
  const ai = fakeAi(reply, { consent: a.env.consent }, true, a.env.now)
  await ai.ready()
  return { ai, asked: await ask(a.case, 0, a.env, ai.deps) }
}

describe('scoring an AI', () => {
  it('goes through the app’s own question, and judges the pick like APEX’s own answer', async () => {
    const { ai, asked } = await answered(athletes.stalled, () => guess(athletes.stalled, 'best'))
    expect(asked).toMatchObject({ outcome: 'answered', calls: 1, leftOut: 0, models: [expect.any(String)], row: { said: 'stall:bench', sure: 'medium', right: true, solved: true, offered: true } })
    expect(asked.costUsd).toBeGreaterThan(0)
    expect(ai.mock.calls[0]!.system).toContain('second opinion')

    // Doing nothing misses a stall, and is just right for an athlete who does well.
    expect((await answered(athletes.stalled, () => guess(athletes.stalled, 'nothing'))).asked.row).toMatchObject({ said: null, right: false, offered: true })
    expect((await answered(athletes.fine, () => guess(athletes.fine, 'nothing'))).asked.row).toMatchObject({ said: null, right: true, solved: true })
  })

  it('counts what APEX leaves out, and keeps no answer apart from a wrong one', async () => {
    const pick = GUESSES.best.pick(athletes.stalled.case, choicesOf(athletes.stalled.env))
    const invented = JSON.stringify(replyFor(pick, { reasons: [{ text: 'Your bench press stopped.', evidence: ['limiter:stall:bench'] }, { text: 'You lost 777 lb.', evidence: ['limiter:stall:bench'] }] }))
    expect((await answered(athletes.stalled, () => invented)).asked).toMatchObject({ outcome: 'answered', leftOut: 1, row: { right: true } })

    const useless = (await answered(athletes.stalled, () => 'I would bench more.')).asked
    expect(useless).toMatchObject({ outcome: 'unusable', row: null, calls: 2, problems: [expect.stringContaining('JSON'), expect.stringContaining('JSON')] })
    expect(useless.costUsd).toBeGreaterThan(0)
    for (const [kind, outcome] of [['refusal', 'refused'], ['truncated', 'cut-off'], ['overloaded', 'failed']] as const)
      expect((await answered(athletes.stalled, () => new AiError(kind))).asked, kind).toMatchObject({ outcome, row: null, calls: 1 })
    const { ai, asked } = await answered(athletes.sore, () => 'unused')
    expect(asked).toMatchObject({ outcome: 'not-asked', problems: ['safety'], calls: 0 })
    expect(ai.mock.calls).toHaveLength(0)
  })
})

describe('a run with a real AI', () => {
  /** The app's real adapter, with a scripted server behind it. */
  const wire = (o: LiveOptions, f: ReturnType<typeof fakeFetch>) =>
    liveDeps(o, KEY, async (c) => createAnthropicAdapter({ mode: 'direct', baseUrl: c.baseUrl, origin: c.origin, secret: () => c.secret() ?? '', fallbacks: c.fallbacks, fetchImpl: f.fn }))
  const says = (text: string, output = 1000) => streamResponse(anthropicEvents(text, { model: MODEL, input: 4000, output }))

  it('takes the problems in turn and nobody twice', () => {
    const picked = pickCases(10)
    expect(new Set(picked.slice(0, 10).map((c) => c.problem.id))).toEqual(new Set(PROBLEMS.map((p) => p.id).filter((id) => id !== 'pain')))
    const everyone = pickCases(1000).map((c) => c.id)
    expect(everyone).toHaveLength(cases('scoring', 1).filter((c) => c.problem.id !== 'pain').length)
    expect(new Set(everyone).size).toBe(everyone.length)
  })

  it('says beforehand what it costs, without sending anything', async () => {
    const two = [athletes.stalled, athletes.sore]
    const text = await quote(two, options)
    expect(text).toMatch(/^1 question to claude-sonnet-5-5 about 2 simulated athletes: about \$0\.0\d, at most \$0\.\d\d\.$/)
    await expect(quote(two, { ...options, model: 'some-new-model' })).rejects.toThrow('APEX_EVAL_PRICE')
    expect(await quote(two, { ...options, model: 'some-new-model', price: { input: 2, output: 10 }, times: 2 })).toMatch(/^2 questions .* 2 times each/)
  })

  it('asks Anthropic as the app does, and never writes the key down', async () => {
    const f = fakeFetch(() => says(guess(athletes.stalled, 'best')))
    const done = await run([athletes.stalled], options, await wire(options, f))
    const { asked } = done
    expect(done).toMatchObject({ stopped: null, calls: 1, costUsd: expect.closeTo(0.018, 6) })
    expect(f.calls[0]!.url).toBe('https://api.anthropic.com/v1/messages')
    expect(f.calls[0]!.headers.get('authorization')).toBe(`Bearer ${KEY}`)
    expect(f.calls[0]!.body).toMatchObject({ model: MODEL, max_tokens: 8000, output_config: { effort: 'medium' } })
    // $2 per million read and $10 per million written.
    expect(asked[0]).toMatchObject({ outcome: 'answered', models: [MODEL], costUsd: expect.closeTo(0.018, 6), row: { right: true } })
    const text = report([athletes.stalled], done, options)
    expect(text).toContain('Asked 1 question in 1 call for $0.02')
    expect(text).toMatch(/\| The AI \| 100% .*\n\| APEX’s own answer \| 100% /)
    expect(text).toMatch(/Always “change nothing” \| 0%/)
    expect(JSON.stringify(asked) + text).not.toContain(KEY)
  })

  it('stops before it could spend more than the limit', async () => {
    const f = fakeFetch(() => says(guess(athletes.stalled, 'best'), 8000))
    // A question can cost $0.18 in two calls, so the third doesn't fit.
    const o = { ...options, times: 9, maxUsd: 0.25 }
    const done = await run([athletes.stalled], o, await wire(o, f))
    expect(done.stopped).toMatch(/limit/i)
    expect(done.asked.length).toBeLessThan(4)
    expect(done.costUsd).toBeLessThanOrEqual(0.25)
    expect(report([athletes.stalled], done, o)).toContain('Stopped early')
  })

  it('counts what was spent on a question that ended the run', async () => {
    // The first reply is no good, and by the second the key no longer works.
    const f = fakeFetch(() => (f.calls.length === 1 ? says('I would bench more.', 8000) : jsonResponse(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })))
    const done = await run([athletes.stalled], options, await wire(options, f))
    expect(done).toMatchObject({ asked: [], stopped: expect.any(String), calls: 2, costUsd: expect.closeTo(0.088, 6) })
    expect(report([athletes.stalled], done, options)).toContain('- Asked 0 questions in 2 calls for $0.09. Stopped early:')
  })

  it('asks about the same athlete one after the other, so that every answer is a new one', async () => {
    let [now, most] = [0, 0]
    const f = fakeFetch(() => says(guess(athletes.stalled, 'best')))
    const o = { ...options, times: 3 }
    const deps = await wire(o, f)
    const watched: AiDeps = {
      ...deps,
      createAdapter: async (c) => {
        const adapter = await deps.createAdapter(c)
        return {
          ...adapter,
          send: async (req) => {
            most = Math.max(most, ++now)
            await new Promise((r) => setTimeout(r, 5))
            return adapter.send(req).finally(() => now--)
          },
        }
      },
    }
    const done = await run([athletes.stalled], o, watched)
    expect(done.asked).toHaveLength(3)
    expect(f.calls).toHaveLength(3)
    expect(most).toBe(1)
  })

  it('stops when the next question would fail for the same reason, but not for a hiccup', async () => {
    const refused = fakeFetch(() => jsonResponse(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }))
    const o = { ...options, times: 9 }
    expect((await run([athletes.stalled], o, await wire(o, refused))).asked).toEqual([])
    expect(refused.calls.length).toBeLessThanOrEqual(4)
    let n = 0
    const deps: AiDeps = { ...(await wire(o, fakeFetch(() => says('')))), createAdapter: async () => ({ send: async () => { throw new AiError(n++ ? 'overloaded' : 'network') } }) as never }
    const rough = await run([athletes.stalled, athletes.fine], options, deps)
    expect(rough).toMatchObject({ stopped: null, asked: [{ outcome: 'failed' }, { outcome: 'failed' }] })
  })
})
