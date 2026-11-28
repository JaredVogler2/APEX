/** Stage 10 in the coach: the read-only experiments tool, its on-device evaluation, due suggestions. */
import { describe, expect, it } from 'vitest'
import { NO_CONSENT, type Consent } from '../ai/consent'
import { seedDemo } from '../data/demo'
import { startExperiment } from '../data/repositories/experiments'
import { ctxFor } from '../data/repo'
import { testDb } from '../test/fixtures'
import { buildCoachEnv } from './buildEnv'
import { localAnswer } from './local'
import { ProposalStore } from './proposals'
import { localSuggestions } from './suggestions'
import { runTool, TOOL_NAMES } from './tools'

const NOW = Date.UTC(2026, 10, 28, 12)
const TRAINING: Consent = { ...NO_CONSENT, training: true }

async function demoWithExperiment() {
  const db = testDb('demo')
  await seedDemo(db, NOW)
  const ctx = ctxFor(db, 'user', { now: () => NOW, timeZone: () => 'UTC' })
  const exp = await startExperiment(ctx, {
    templateId: 'rest-duration',
    variable: 'rest-duration',
    liftKey: 'bench',
    title: 'Longer rests on bench press top sets',
    hypothesis: 'Longer rests improve my bench.',
    change: 'Rest 3–4 minutes between top sets.',
    safety: 'Longer rests only.',
    evidenceIds: [],
    weeks: 3,
    planChange: null,
  })
  return {
    db,
    exp,
    env: await buildCoachEnv(db, { now: NOW, tz: 'UTC', consent: TRAINING, demo: true }),
  }
}

describe('experiments in the coach', () => {
  it('the tool reports each experiment with a resolvable evidence ID and the deterministic comparison', async () => {
    const { env, exp } = await demoWithExperiment()
    const r = await runTool('get_experiments', {}, TOOL_NAMES, env, {
      proposals: new ProposalStore(),
    })
    expect(r.ok, r.error).toBe(true)
    expect(r.result!.evidence.map((e) => e.id)).toEqual([`experiment:${exp.id}`])
    const row = (
      r.result!.data as {
        experiments: { ref: string; comparison: { verdict: string } | null; planChanged: boolean }[]
      }
    ).experiments[0]!
    expect(row.ref).toBe(`experiment:${exp.id}`)
    expect(row.planChanged).toBe(false)
    // Just started: no follow-up sessions yet, so nothing is claimed.
    expect(row.comparison!.verdict).toBe('insufficient')
    expect(JSON.stringify(r.result!.data)).toMatch(/not proof/)
  })

  it('on device: evaluates honestly, and says so when there are no experiments', async () => {
    const { env } = await demoWithExperiment()
    const a = await localAnswer({ id: 'evaluate-experiment', params: {} }, env)
    expect(a.answer.points.some((p) => p.type === 'uncertainty' && /not proof/.test(p.text))).toBe(
      true,
    )
    for (const p of a.answer.points)
      for (const id of p.evidence) expect(a.evidence.some((e) => e.id === id)).toBe(true)
    const empty = await localAnswer(
      { id: 'evaluate-experiment', params: {} },
      { ...env, experiments: [] },
    )
    expect(empty.answer.kind).toBe('insufficient-data')
  })

  it('a running experiment past its review date becomes a Home suggestion that opens the lab', async () => {
    const { env, exp } = await demoWithExperiment()
    const base = {
      now: NOW,
      dashboard: env.dashboard,
      plateau: null,
      resilience: env.resilience,
      review: null,
      lastSession: null,
      reviewed: new Set<string>(),
      dismissed: {},
    }
    expect(
      localSuggestions({ ...base, experiments: [exp] }).some((s) => s.kind === 'experiment'),
    ).toBe(false)
    const due = localSuggestions({
      ...base,
      experiments: [{ ...exp, reviewOn: env.dashboard.asOf }],
    }).find((s) => s.kind === 'experiment')
    expect(due).toMatchObject({ route: 'lab', intent: null })
    expect(
      localSuggestions({
        ...base,
        experiments: [{ ...exp, status: 'paused', reviewOn: env.dashboard.asOf }],
      }).some((s) => s.kind === 'experiment'),
    ).toBe(false)
  })
})
