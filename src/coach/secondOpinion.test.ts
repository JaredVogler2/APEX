/**
 * An AI's second opinion: it gets the facts without APEX's answer, chooses from what APEX has worked
 * out, and what it writes is checked before the athlete reads it.
 */
import 'fake-indexeddb/auto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MockOptions } from '../ai/adapters/mock'
import { resetSessionSpend } from '../ai/client'
import type { Consent } from '../ai/consent'
import { messageText } from '../ai/messages'
import type { AdapterRequest } from '../ai/types'
import { addSymptom, NO_RED_FLAGS } from '../data/repositories/symptoms'
import { fakeAi, TRAINING } from '../test/fakeAi'
import { CASES, knownAthlete, type AthleteCase, type KnownAthlete } from '../test/knownAthlete'
import { runCoach, type CoachTurn } from './agent'
import { caseFile, choicesOf, type CaseFile } from './caseFile'
import type { CoachEnv } from './env'
import { localAnswer } from './local'
import { ProposalStore } from './proposals'
import { agreement, checkOpinion, composeOpinion, numbersOf, type OpinionFacts, type SecondOpinion } from './secondOpinion'
import { runTool } from './tools'

const EVERYTHING: Consent = { training: true, recovery: true, profile: true, nutrition: true, notes: true, media: false }
const call = { id: 'weekly-review' as const, params: {} }
const pain = (region: string, level: number, quality: string): NonNullable<AthleteCase['sim']>['setup'] => async (ctx, on) => {
  on('2026-12-25')
  await addSymptom(ctx, { phase: 'after', region, side: 'right', pain: level, quality, morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
}

let stalled: KnownAthlete
let sore: KnownAthlete
beforeAll(async () => {
  stalled = await knownAthlete(CASES.benchStalled)
  sore = await knownAthlete({ ...CASES.benchStalled, sim: { setup: pain('elbow', 5, 'ache') } })
}, 60_000)
beforeEach(() => resetSessionSpend())

/** Everything a request carries besides the instructions. */
const sent = (req: AdapterRequest<unknown>) => req.messages.map(messageText).join('\n')
const withConsent = (env: CoachEnv, consent: Consent = TRAINING): CoachEnv => ({ ...env, consent })
const reading = async (env: CoachEnv): Promise<OpinionFacts> => {
  const file = await caseFile(env)
  const refs = new Set(file.evidence.map((e) => e.id))
  return { facts: file.data, choices: choicesOf(env), known: (ref) => refs.has(ref) }
}
const reply = (over: Partial<SecondOpinion> = {}): SecondOpinion => ({
  finding: 'limiter:stall:bench',
  explanation: null,
  change: null,
  reasons: [{ text: 'Your bench press has had no new best in 9 weeks.', evidence: ['limiter:stall:bench'] }],
  against: null,
  runnerUp: null,
  expect: 'A new best on the bench press.',
  sure: 'medium',
  alsoNoticed: null,
  wouldHelp: [],
  ...over,
})
/** The reference of an explanation or a change by its words. */
const refOf = (env: CoachEnv, words: RegExp) => {
  const all = choicesOf(env).flatMap((c) => [...c.causes.map((x) => ({ ref: x.ref, text: x.what })), ...c.changes.map((x) => ({ ref: x.ref, text: 'title' in x.action ? x.action.title : x.action.edit.title }))])
  return all.find((x) => words.test(x.text))!.ref
}

describe('the facts', () => {
  const keys = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(keys) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : [])

  it('give nothing away about APEX’s own answer', async () => {
    const env = withConsent(stalled.env, EVERYTHING)
    const { data } = await caseFile(env)
    for (const key of ['rank', 'confidence', 'whyThisComesHere', 'likelyCause', 'suggestedChange', 'recommended', 'decision', 'howLikely']) expect(keys(data)).not.toContain(key)
    const findings = (data.training as { findings: { ref: string; finding: string; explanations: { what: string }[]; changes: { what: string }[] }[] }).findings
    const inOrder = (xs: string[]) => expect(xs).toEqual([...xs].sort((a, b) => a.localeCompare(b)))
    inOrder(findings.map((f) => f.ref))
    for (const f of findings) {
      inOrder(f.explanations.map((x) => x.what))
      inOrder(f.changes.map((x) => x.what))
    }
    // APEX is quite sure of this one, and has odds for it. The facts put it as an open question.
    expect(stalled.answer.items[0]).toMatchObject({ title: 'Your bench press has stopped improving', judged: { odds: 'About 8 in 10 that it didn’t gain over the last four weeks' } })
    expect(findings[0]!.finding).toBe('Your bench press may have stopped improving')
    expect(JSON.stringify(data)).not.toMatch(/in 10 that|how likely/i)
    // The stall comes with what else it could be and with every safe change, not only APEX's pick.
    expect(findings[0]!.explanations.length).toBeGreaterThan(3)
    expect(findings[0]!.changes.length).toBeGreaterThan(1)
    expect(findings[0]!.changes.map((c) => c.what)).toContain((stalled.answer.items[0]!.action as { title: string }).title)
  })

  it('hold references that lead to a record, but no record ID', async () => {
    const { data, evidence } = await caseFile(withConsent(sore.env, EVERYTHING))
    const text = JSON.stringify(data)
    const refs = [...text.matchAll(/"ref":"([^"]+)"/g)].map((m) => m[1]!).filter((r) => !/^(cause|option):/.test(r))
    expect(refs.length).toBeGreaterThan(30)
    expect(new Set(evidence.map((e) => e.id))).toEqual(new Set(refs))
    for (const e of evidence) if (e.link?.id && e.link.route !== 'lift') expect(text).not.toContain(e.link.id)
  })

  it('come in parts by category, and only the shared ones', async () => {
    expect(Object.keys((await caseFile(withConsent(sore.env))).data)).toEqual(['training'])
    const all = (await caseFile(withConsent(sore.env, EVERYTHING))).data
    expect(Object.keys(all)).toEqual(['training', 'recovery', 'profile'])
    expect(JSON.stringify(all.recovery)).toMatch(/Elbow.*5 of 10/)
    expect(JSON.stringify(all.training)).not.toMatch(/body ?weight/i)
    // Without the check-ins, the findings don't mention them either.
    expect(JSON.stringify((await caseFile(withConsent(sore.env))).data)).not.toMatch(/elbow|pain/i)
  })
})

describe('what is kept of a reply', () => {
  let facts: OpinionFacts
  let env: CoachEnv
  beforeAll(async () => {
    env = withConsent(stalled.env)
    facts = await reading(env)
  })
  const kept = (over: Partial<SecondOpinion>) => {
    const r = checkOpinion(reply({ change: refOf(env, /close-grip/), ...over }), facts)
    if (typeof r === 'string') throw new Error(r)
    return r
  }

  it('the finding, its explanation and one of its changes', () => {
    const o = kept({ explanation: refOf(env, /same work/i), change: refOf(env, /back-off/) })
    expect(o).toMatchObject({ choice: { ref: 'limiter:stall:bench' }, cause: { what: 'The same work for a long time' }, action: { type: 'trial', lift: 'bench', kind: 'add-backoff' }, leftOut: 0 })
  })

  it('not a finding or a change that does not exist', () => {
    expect(checkOpinion(reply({ finding: 'limiter:stall:squat' }), facts)).toMatch(/not the ref of a finding/)
    expect(checkOpinion(reply({ change: 'option:stall:bench.9' }), facts)).toMatch(/not the ref of a change/)
    expect(checkOpinion(reply({ change: null }), facts)).toMatch(/not the ref of a change/)
  })

  it('no number that isn’t in the facts, however it is written', () => {
    const say = (text: string) => kept({ expect: text })
    expect(say('No new best in 9 weeks at an estimated 1RM of 216 lb.')).toMatchObject({ expect: expect.stringContaining('216 lb'), leftOut: 0 })
    expect(say('You should bench 245 lb by February.')).toMatchObject({ expect: null, leftOut: 1 })
    expect(say('Your total is 1000 lb.')).toMatchObject({ leftOut: 0 })
    expect(say('Your total is 1,000 lb.')).toMatchObject({ leftOut: 0 })
    expect(say('Three more weeks should show it.')).toMatchObject({ leftOut: 0 })
  })

  it('no statement without a source', () => {
    expect(kept({ against: { text: 'Your squat goes up.', evidence: [] } })).toMatchObject({ against: null, leftOut: 1 })
    expect(kept({ against: { text: 'Your squat goes up.', evidence: ['lift:squat', 'made:up'] } })).toMatchObject({ against: { evidence: ['lift:squat'] }, leftOut: 0 })
    // Pointing at an explanation points at the finding it belongs to.
    expect(kept({ against: { text: 'It could be tiredness.', evidence: [refOf(env, /Tiredness/)] } })).toMatchObject({ against: { evidence: ['limiter:stall:bench'] } })
  })

  it.each([
    'You probably have tendinopathy in your elbow.',
    'This looks like an injury.',
    'I guarantee a new best.',
    'Test your max next week.',
    'Work up to a new one-rep max.',
    'Push through the pain.',
  ])('never "%s"', (text) => {
    expect(kept({ expect: text })).toMatchObject({ expect: null, leftOut: 1 })
  })

  it('nothing at all when no reason holds', () => {
    expect(checkOpinion(reply({ change: refOf(env, /close-grip/), reasons: [{ text: 'You gained 12.7% in 3.5 months.', evidence: ['lift:bench'] }] }), facts)).toMatch(/None of its reasons/)
  })

  it('reads numbers from the facts, not from their references', () => {
    expect([...numbersOf({ training: { ref: 'workout:bench-7', text: '1,000 lb total, 2.5 kg', sets: 4, more: [{ ref: 'week:2026-W45' }] } } as CaseFile)].sort()).toEqual(['1000', '2.5', '4'])
  })
})

describe('next to APEX’s own answer', () => {
  const compare = async (s: KnownAthlete, over: Partial<SecondOpinion>) => {
    const env = withConsent(s.env)
    const checked = checkOpinion(reply(over), await reading(env))
    if (typeof checked === 'string') throw new Error(checked)
    const own = env.review!(env.consent)
    return { how: agreement(checked, own, env.unit), answer: composeOpinion(checked, own, env.unit) }
  }

  it('says when both come to the same', async () => {
    const { how, answer } = await compare(stalled, { change: refOf(stalled.env, /close-grip/), explanation: refOf(stalled.env, /same work/i) })
    expect(how).toBe('same')
    expect(answer.headline).toBe('Your AI agrees: your bench press has stopped improving.')
    expect(answer.summary).toBe('It read the same facts without seeing APEX’s answer. It is fairly sure.')
    expect(answer.points.map((p) => p.type)).toEqual(['hypothesis', 'observation', 'recommendation', 'hypothesis'])
    expect(answer.points[0]!.text).toBe('Most likely reason: the same work for a long time.')
    // The change is in APEX's own words.
    expect(answer.points[2]!.text).toBe('Try the close-grip bench press for your bench.')
  })

  it('shows both answers when they differ', async () => {
    const other = await compare(stalled, { change: refOf(stalled.env, /back-off/) })
    expect(other.how).toBe('other-change')
    expect(other.answer.headline).toBe('Your AI sees the same problem, but would try something else.')
    expect(other.answer.summary).toContain('APEX’s own answer: your bench press has stopped improving. Its change: Try the close-grip bench press for your bench. The choice is yours.')
    const nothing = await compare(stalled, { finding: null, change: null, reasons: [{ text: 'Your squat still goes up.', evidence: ['lift:squat'] }] })
    expect(nothing).toMatchObject({ how: 'waits', answer: { headline: 'Your AI would change nothing for now.' } })
  })

  it('agrees on changing nothing', async () => {
    const fine = await knownAthlete(CASES.onTrack)
    const { how, answer } = await compare(fine, { finding: null, change: null, reasons: [{ text: 'All three lifts go up.', evidence: ['lift:bench'] }] })
    expect(how).toBe('same')
    expect(answer.headline).toBe('Your AI agrees: no new change for now.')
  })

  it('says how much was left out, and keeps to eight points', async () => {
    const claim = (text: string) => ({ text, evidence: ['lift:bench'] })
    const { answer } = await compare(stalled, {
      change: refOf(stalled.env, /close-grip/),
      explanation: refOf(stalled.env, /same work/i),
      reasons: [claim('First reason.'), claim('Second reason.'), claim('Third reason.')],
      against: claim('One fact against it.'),
      runnerUp: { ref: refOf(stalled.env, /Tiredness/), whyNot: 'Your squat goes up.' },
      alsoNoticed: claim('Side delts get little work.'),
      expect: 'A bench press of 999 lb.',
    })
    expect(answer.summary).toContain('APEX left out one thing it said, because that couldn’t be checked against your log.')
    expect(answer.points).toHaveLength(8)
    const full = (await compare(stalled, { change: refOf(stalled.env, /close-grip/), explanation: refOf(stalled.env, /same work/i), reasons: [claim('First reason.'), claim('Second reason.'), claim('Third reason.')], against: claim('One fact against it.'), runnerUp: { ref: refOf(stalled.env, /Tiredness/), whyNot: 'Your squat goes up.' }, alsoNoticed: claim('Side delts get little work.') })).answer
    expect(full.points).toHaveLength(8)
    expect(full.points.map((p) => p.text)).not.toContain('Third reason.')
    expect(full.points.map((p) => p.text)).toContain('Second reason.')
  })
})

describe('asking for it', () => {
  const ask = async (s: KnownAthlete, answers: MockOptions['reply'], consent: Consent = TRAINING) => {
    const env = withConsent(s.env, consent)
    const ai = fakeAi(answers, { consent }, true, env.now)
    await ai.ready()
    return { env, ai, result: await runCoach({ call, env }, ai.deps) }
  }

  it('sends the facts once, without APEX’s answer, and offers the change the AI chose', async () => {
    const good = JSON.stringify(reply({ change: refOf(withConsent(stalled.env), /back-off/) }))
    const { ai, result } = await ask(stalled, () => good)
    expect(ai.mock.calls).toHaveLength(1)
    expect(sent(ai.mock.calls[0]!)).toContain('"findings"')
    expect(ai.mock.calls[0]!.system).not.toMatch(/close-grip/i)
    expect(ai.mock.calls[0]!.tools).toBeUndefined()
    expect(result).toMatchObject({ source: 'ai', calls: 1, sharedCategories: ['training'], unverified: 0 })
    expect(result.proposals).toHaveLength(1)
    expect(result.proposals[0]).toMatchObject({ kind: 'intervention', status: 'pending', lift: 'bench', draft: { kind: 'add-backoff' } })
    expect(result.evidence.map((e) => e.id)).toEqual(['limiter:stall:bench'])
  })

  it('sends each kind of data as its own part', async () => {
    const good = JSON.stringify(reply({ change: refOf(withConsent(stalled.env, EVERYTHING), /back-off/) }))
    const { ai, result } = await ask(stalled, () => good, EVERYTHING)
    const parts = (ai.mock.calls[0]!.messages[0]!.content as { type: string; fragment?: { category: string } }[]).flatMap((p) => p.fragment?.category ?? [])
    expect(parts).toEqual(['training', 'recovery', 'profile'])
    expect(result.sharedCategories).toEqual(expect.arrayContaining(parts))
  })

  it('asks once more when a reply can’t be used, and says what was wrong', async () => {
    const good = JSON.stringify(reply({ change: refOf(withConsent(stalled.env), /close-grip/) }))
    const { ai, result } = await ask(stalled, (_, n) => (n === 1 ? JSON.stringify(reply({ finding: 'limiter:nothing' })) : good))
    expect(ai.mock.calls).toHaveLength(2)
    expect(sent(ai.mock.calls[1]!)).toContain('"limiter:nothing" is not the ref of a finding.')
    expect(result).toMatchObject({ source: 'ai', calls: 2 })
    expect(result.costUsd).toBeGreaterThan(0)
  })

  it('falls back to APEX’s own review when no reply can be used', async () => {
    const { ai, result } = await ask(stalled, () => 'not even JSON')
    expect(ai.mock.calls).toHaveLength(2)
    expect(result).toMatchObject({ source: 'local', calls: 2, model: expect.stringMatching(/./) })
    // Both replies were billed all the same.
    expect(result.costUsd).toBeCloseTo(ai.records.reduce((t, r) => t + r.costUsd!, 0), 9)
    expect(result.costUsd).toBeGreaterThan(0)
    expect(result.answer.headline).toBe('Your bench press has stopped improving.')
    expect(result.answer.summary).toMatch(/^Your AI’s reply couldn’t be used, so this is APEX’s own review\./)
    expect(result.proposals).toHaveLength(1)
  })

  it('sends nothing when something hurts, or when too little is logged', async () => {
    const hurt = await knownAthlete({ ...CASES.benchStalled, sim: { setup: pain('knee', 8, 'sharp') } })
    const first = await ask(hurt, () => 'unused')
    expect(first.ai.mock.calls).toHaveLength(0)
    expect(first.result).toMatchObject({ source: 'local', calls: 0, costUsd: null, answer: { summary: expect.stringMatching(/^Your AI wasn’t asked, because pain comes first/) } })
    const starting = await ask(await knownAthlete({ ...CASES.onTrack, weeks: 1 }), () => 'unused')
    expect(starting.ai.mock.calls).toHaveLength(0)
    expect(starting.result.answer.summary).toMatch(/^Your AI wasn’t asked, because too little is logged/)
  }, 30_000)

  it('is not possible without training data', async () => {
    const ai = fakeAi(() => 'unused', { consent: { ...TRAINING, training: false } })
    await ai.ready()
    await expect(runCoach({ call, env: withConsent(stalled.env, { ...TRAINING, training: false }) }, ai.deps)).rejects.toMatchObject({ kind: 'consent' })
    expect(ai.mock.calls).toHaveLength(0)
  })
})

describe('what an answer was made from', () => {
  it('is noted with it: training alone, or health as well', async () => {
    const used = async (s: KnownAthlete, name: string) => (await runTool(name, {}, [name as never], withConsent(s.env, EVERYTHING), { proposals: new ProposalStore() })).used
    expect(await used(stalled, 'get_weekly_review')).toEqual(['training'])
    expect(await used(sore, 'get_weekly_review')).toContain('recovery')
    expect(await used(sore, 'get_limiters')).toContain('recovery')
    expect((await localAnswer(call, sore.env)).sharedCategories).toContain('recovery')
  })

  it('decides whether a later question may pass it on', async () => {
    const own = await localAnswer({ id: 'full-review', params: {} }, sore.env)
    expect(`${own.answer.headline} ${own.answer.summary}`).toMatch(/elbow/i)
    const turn: CoachTurn = { question: 'Review everything', answer: own.answer, at: sore.env.now, sharedCategories: own.sharedCategories }
    // From before answers noted what they used: this one says "training" only.
    const older: CoachTurn = { ...turn, question: 'What about my elbow pain?', sharedCategories: ['training'] }
    const env = withConsent(sore.env)
    const ai = fakeAi(() => JSON.stringify({ kind: 'explanation', headline: 'Fine.', summary: '', points: [], proposalIds: [], followUps: [], needs: [] }), {}, true, env.now)
    await ai.ready()
    await runCoach({ call: { id: 'ask', params: {} }, question: 'What now?', history: [turn, older], env }, ai.deps)
    expect(ai.mock.calls.map(sent).join('\n')).not.toMatch(/elbow|pain/i)
    await runCoach({ call: { id: 'ask', params: {} }, question: 'What now?', history: [turn], env: withConsent(env, EVERYTHING) }, { ...ai.deps, loadConfig: async () => ({ ...(await ai.deps.loadConfig()), consent: EVERYTHING }) })
    expect(sent(ai.mock.calls.at(-1)!)).toMatch(/elbow/i)
  })
})
