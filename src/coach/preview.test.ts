/** The preview in the AI settings shows what a real question sends: the same text, by the same rules. */
import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { NO_CONSENT, renderFragments, type Consent } from '../ai/consent'
import { addMemory } from '../data/repositories/coach'
import { addSymptom, NO_RED_FLAGS } from '../data/repositories/symptoms'
import { fakeAi, TRAINING } from '../test/fakeAi'
import { CASES, knownAthlete } from '../test/knownAthlete'
import { runCoach } from './agent'
import type { CoachEnv } from './env'
import { opening, readPart, sharedParts } from './preview'
import { TOOL_NAMES } from './tools'

const EVERYTHING: Consent = { training: true, recovery: true, profile: true, nutrition: true, notes: true, media: false }

let env: CoachEnv
beforeAll(async () => {
  const s = await knownAthlete({
    ...CASES.benchStalled,
    sim: {
      setup: async (ctx, on) => {
        on('2026-12-25')
        await addMemory(ctx, { kind: 'preference', text: 'I train before work' })
        await addSymptom(ctx, { phase: 'after', region: 'elbow', side: 'right', pain: 5, quality: 'ache', morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
      },
    },
  })
  env = await s.again()
}, 60_000)
const withConsent = (consent: Consent): CoachEnv => ({ ...env, consent })

describe('what would be shared', () => {
  it('has a name for every tool that reads', () => {
    expect(sharedParts(EVERYTHING).map((p) => p.name).sort()).toEqual(TOOL_NAMES.filter((n) => !n.startsWith('propose_')).sort())
  })

  it('lists only what is switched on', () => {
    expect(sharedParts(NO_CONSENT)).toEqual([])
    expect(new Set(sharedParts(TRAINING).map((p) => p.category))).toEqual(new Set(['training']))
    expect(sharedParts({ ...NO_CONSENT, recovery: true }).map((p) => p.name)).toEqual(['get_recovery_profile'])
    expect(opening(withConsent(NO_CONSENT))).toBe('')
    expect(opening(withConsent(TRAINING))).not.toContain('I train before work')
    expect(opening(withConsent(EVERYTHING))).toContain('I train before work')
  })

  it.each([['training alone', TRAINING], ['everything', EVERYTHING]])('is word for word what a question sends (%s)', async (_, consent) => {
    const now = withConsent(consent)
    const { ai, sent } = await question(now, ['get_goal_status', 'get_limiters', 'get_strength_trends'])
    expect(ai.mock.calls).toHaveLength(2)
    expect(sent.first).toEqual(opening(now))
    for (const [name, fragment] of sent.results) expect(await readPart(now, name as never), name).toBe(renderFragments([{ ...fragment, body: JSON.stringify(JSON.parse(fragment.body), null, 2) }]))
  })

  it('leaves pain out of every part while it isn’t shared, and shows it once it is', async () => {
    const text = async (consent: Consent) => (await Promise.all(sharedParts(consent).filter((p) => p.name !== 'get_exercise_info').map((p) => readPart(withConsent(consent), p.name)))).join('\n')
    expect(await text(TRAINING)).not.toMatch(/elbow pain|pain 5|symptom/i)
    expect(await text(EVERYTHING)).toMatch(/elbow/i)
    // Every part can be read: none of the examples is refused.
    expect(await text(EVERYTHING)).not.toMatch(/Invalid input|failed on local data|not available for this question/)
  }, 30_000)
})

/** Asks a real question whose AI reads some tools first, and returns what went out. */
async function question(now: CoachEnv, tools: string[]) {
  const ai = fakeAi(
    (_, call) => (call === 1 ? { toolCalls: tools.map((name, i) => ({ id: `t${i}`, name, input: {} })) } : JSON.stringify({ kind: 'explanation', headline: 'Fine.', summary: '', points: [], proposalIds: [], followUps: [], needs: [] })),
    { consent: now.consent },
    true,
    now.now,
  )
  await ai.ready()
  await runCoach({ call: { id: 'ask', params: {} }, question: 'What now?', env: now }, ai.deps)
  const parts = (n: number) => ai.mock.calls[n]!.messages.flatMap((m) => (typeof m.content === 'string' ? [] : m.content))
  const first = renderFragments(parts(0).flatMap((p) => (p.type === 'data' ? [p.fragment] : [])))
  const results = parts(1).flatMap((p) => (p.type === 'tool-result' && p.fragment ? [[p.name, p.fragment] as const] : []))
  expect(results).toHaveLength(tools.length)
  return { ai, sent: { first, results } }
}
