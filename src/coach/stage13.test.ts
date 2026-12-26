/**
 * Stage 13: contextual one-tap actions per screen, proactive local suggestions, per-tier model
 * routing and the new in-workout tools. All local; no network.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createMockAdapter } from '../ai/adapters/mock'
import { resetSessionSpend, type AiDeps } from '../ai/client'
import { NO_CONSENT, type Consent } from '../ai/consent'
import { ANTHROPIC_API_ORIGIN } from '../ai/origins'
import { modelSummary } from '../ai/readiness'
import { modelForTier, RECOMMENDED_TIER_MODELS } from '../ai/routing'
import { AiConfigSchema, DEFAULT_AI_CONFIG, type AiConfig } from '../ai/store'
import { CredentialVault, memoryVaultStorage } from '../ai/vault'
import { seedDemo } from '../data/demo'
import type { SlotDraft } from '../data/records'
import { getExercise } from '../domain/catalog/catalog'
import { defaultPrescription } from '../domain/session/drafts'
import type { ApexDB } from '../data/db'
import { startSession } from '../data/repositories/sessions'
import { ctxFor } from '../data/repo'
import { categoriesFor, worstCaseQuestionUsd } from '../features/coach/coachService'
import { testDb } from '../test/fixtures'
import { runCoach } from './agent'
import { buildCoachEnv } from './buildEnv'
import type { CoachEnv } from './env'
import { addSymptom, NO_RED_FLAGS } from '../data/repositories/symptoms'
import { CASES, knownAthlete } from '../test/knownAthlete'
import { unsafe } from './unsafeText'
import {
  INTENTS,
  intentDef,
  offerable,
  resolveIntent,
  screenIntents,
  type CoachScreen,
  type IntentCall,
} from './intents'
import { localAnswer } from './local'
import { dismiss, localSuggestions, SNOOZE_MS, type SuggestionInput } from './suggestions'
import { ProposalStore } from './proposals'
import { runTool, TOOL_NAMES } from './tools'

const NOW = Date.UTC(2026, 10, 28, 12)
const HOUR = 3_600_000
const GATEWAY = 'https://ai.example.org'
const TOKEN = 'apex_client_' + 'q'.repeat(24)
const TRAINING: Consent = { ...NO_CONSENT, training: true }
const SCREENS: CoachScreen[] = [
  'home',
  'train',
  'plan',
  'session',
  'progress',
  'lift',
  'resilience',
  'review',
  'lab',
]

async function demo(consent: Consent = TRAINING): Promise<{ db: ApexDB; env: CoachEnv }> {
  const db = testDb('demo')
  await seedDemo(db, NOW)
  return { db, env: await buildCoachEnv(db, { now: NOW, tz: 'UTC', consent, demo: true }) }
}

function slot(exerciseId: string, role: 'main' | 'accessory'): SlotDraft {
  return {
    exerciseId,
    equipmentId: null,
    role,
    prescription: defaultPrescription(getExercise(exerciseId)!, {
      role,
      sets: 3,
      reps: role === 'main' ? 5 : 10,
    }),
    supersetGroup: null,
  }
}

function evidenceResolves(r: Awaited<ReturnType<typeof localAnswer>>): void {
  for (const p of r.answer.points)
    for (const id of p.evidence) expect(r.evidence.some((e) => e.id === id)).toBe(true)
  // No placeholder or formatting leaks in anything the athlete reads.
  const visible = [
    r.answer.headline,
    r.answer.summary,
    ...r.answer.points.map((p) => p.text),
    ...r.evidence.map((e) => e.label),
  ]
  for (const t of visible)
    expect(t, t).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b|\[object|\.\.(?!\.)/)
  // What an AI may not say, APEX doesn't say either.
  for (const t of [...visible, ...r.answer.followUps, ...r.answer.needs]) expect(unsafe(t), t).toBeNull()
}

function deps(
  over: Partial<AiConfig> = {},
  reply = '{"kind":"explanation","headline":"OK.","summary":"","points":[],"proposalIds":[],"followUps":[],"needs":[]}',
) {
  const mock = createMockAdapter({ reply: () => reply, capabilities: { toolCalls: true } })
  const vault = new CredentialVault(memoryVaultStorage())
  const config: AiConfig = {
    ...DEFAULT_AI_CONFIG,
    enabled: true,
    endpoint: GATEWAY,
    consent: TRAINING,
    limits: { ...DEFAULT_AI_CONFIG.limits, perSessionUsd: 50, perMonthUsd: 100 },
    ...over,
  }
  const records: { model: string }[] = []
  const d: AiDeps = {
    loadConfig: async () => config,
    vault,
    createAdapter: async () => mock,
    record: async (e) => {
      records.push(e)
    },
    monthSpend: async () => 0,
    now: () => NOW,
    allowlist: () => [ANTHROPIC_API_ORIGIN, GATEWAY],
    appOrigin: () => 'https://apex.example.com',
  }
  return { deps: d, mock, records, ready: () => vault.storeInMemory(TOKEN, GATEWAY) }
}

beforeEach(() => resetSessionSpend())

describe('screen actions', () => {
  it('every screen offers only valid, resolvable one-tap actions', () => {
    for (const s of SCREENS) {
      const calls = screenIntents(s, {
        lift: 'bench',
        sessionId: 'x1',
        exerciseId: 'bench-press',
        exerciseName: 'Bench press',
        minutesLeft: 20,
        minutes: 50,
      })
      expect(calls.length, s).toBeGreaterThan(0)
      for (const c of calls) expect(resolveIntent(c), `${s}:${c.id}`).not.toBeNull()
    }
  })

  it('the workout screen carries the current exercise and clamps the minutes left', () => {
    const calls = screenIntents('session', {
      exerciseId: 'bench-press',
      exerciseName: 'Bench press',
      minutesLeft: 2.4,
    })
    expect(calls.map((c) => c.id)).toEqual([
      'explain-load',
      'technique-cues',
      'substitute',
      'shorten-session',
    ])
    expect(calls[0]!.params).toEqual({ exerciseId: 'bench-press', name: 'Bench press' })
    expect(calls[3]!.params).toEqual({ minutes: 5 })
    expect(screenIntents('session', { minutesLeft: 900 }).at(-1)!.params).toEqual({ minutes: 180 })
    // Without an exercise (e.g. between exercises) only the time action remains.
    expect(screenIntents('session', { minutesLeft: 30 }).map((c) => c.id)).toEqual([
      'shorten-session',
    ])
  })

  it('Progress investigates a plateau only when one exists, and for that lift', () => {
    expect(screenIntents('progress').some((c) => c.id === 'why-plateau')).toBe(false)
    const calls = screenIntents('progress', { stalled: ['squat'] })
    expect(calls[0]).toEqual({ id: 'why-plateau', params: { lift: 'squat' } })
    expect(calls.find((c) => c.id === 'support-lift')!.params).toEqual({ lift: 'squat' })
    expect(
      screenIntents('lift', { lift: 'deadlift' }).every(
        (c) => (c.params as { lift?: string }).lift === 'deadlift',
      ),
    ).toBe(true)
    expect(screenIntents('review', { sessionId: 's-42' })[0]).toEqual({
      id: 'review-session',
      params: { sessionId: 's-42' },
    })
  })

  it('actions that local data cannot support are not offered', async () => {
    const { env } = await demo()
    const all = screenIntents('home', { minutes: 50 })
    expect(offerable(all, env).map((c) => c.id)).toEqual(all.map((c) => c.id))
    const empty = {
      ...env.dashboard,
      totalSessions: 0,
      goals: [],
      lifts: env.dashboard.lifts.map((l) => ({ ...l, points: [] })),
    }
    const fresh = { dashboard: empty, plateau: null, profile: env.profile, planner: {}, goals: [] }
    const offered = offerable(all, fresh).map((c) => c.id)
    expect(offered).not.toContain('full-review')
    expect(offered).not.toContain('goal-status')
    // A weekly goal is enough to ask about; it needs no lift and no history.
    expect(offerable(all, { ...fresh, goals: [{}] }).map((c) => c.id)).toContain('goal-status')
    expect(offered).toContain('why-today')
    // Accessory associations come from the exercise graph, so they work before any history.
    expect(
      offerable(screenIntents('progress', { stalled: ['bench'] }), fresh).map((c) => c.id),
    ).toEqual(['support-lift'])
  })

  it('every action has an on-device answer whose evidence resolves', async () => {
    const { db, env: base } = await demo()
    await startSession(ctxFor(db, 'user'), {
      kind: 'freeform',
      title: 'Bench day',
      timeBudgetMin: 50,
      slots: [slot('bench-press', 'main'), slot('db-row', 'accessory')],
    })
    const env = await buildCoachEnv(db, {
      now: NOW,
      tz: 'UTC',
      consent: { ...TRAINING, recovery: true },
      demo: true,
    })
    expect(base.dashboard.totalSessions).toBeGreaterThan(0)
    const seen = new Set<string>()
    for (const s of SCREENS)
      for (const c of screenIntents(s, {
        lift: 'bench',
        exerciseId: 'bench-press',
        exerciseName: 'Bench press',
        minutesLeft: 25,
        minutes: 50,
        stalled: ['bench'],
      })) {
        const key = `${c.id}:${JSON.stringify(c.params)}`
        if (seen.has(key)) continue
        seen.add(key)
        const r = await localAnswer(c, env)
        expect(r.answer.headline.length, key).toBeGreaterThan(0)
        evidenceResolves(r)
      }
    const shorten = await localAnswer({ id: 'shorten-session', params: { minutes: 15 } }, env)
    expect(shorten.answer.headline).toMatch(/Skip .*row/i)
    const load = await localAnswer(
      { id: 'explain-load', params: { exerciseId: 'bench-press' } },
      env,
    )
    expect(load.answer.points[0]!.text).toMatch(/^Plan: /)
  })

  it('every action answers an athlete in pain, too, without a word against the safety rules', async () => {
    const hurt = await knownAthlete({
      ...CASES.benchStalled,
      sim: {
        setup: async (ctx, on) => {
          on('2026-12-25')
          await addSymptom(ctx, { phase: 'after', region: 'elbow', side: 'right', pain: 5, quality: 'ache', morningStiffnessMin: 30, redFlags: NO_RED_FLAGS } as never)
          await addSymptom(ctx, { phase: 'after', region: 'knee', side: 'both', pain: 8, quality: 'sharp', morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
        },
      },
    })
    const params = { lift: 'bench', exerciseId: 'bench-press', name: 'Bench press', minutes: 50, minutesLeft: 20, weeks: 4 }
    for (const id of Object.keys(INTENTS) as (keyof typeof INTENTS)[]) {
      const r = await localAnswer({ id, params }, hurt.env)
      expect(r.answer.headline.length, id).toBeGreaterThan(0)
      evidenceResolves(r)
    }
  }, 60_000)

  it('in-workout tools read the active session, exercise cues and safe substitutes with evidence', async () => {
    const { db } = await demo()
    const ctx = ctxFor(db, 'user')
    const none = await buildCoachEnv(db, { now: NOW, tz: 'UTC', consent: TRAINING, demo: true })
    const tc = { proposals: new ProposalStore() }
    const idle = await runTool('get_active_session', {}, TOOL_NAMES, none, tc)
    expect(idle.ok && (idle.result!.data as { active: boolean }).active).toBe(false)
    await startSession(ctx, {
      kind: 'freeform',
      title: 'Bench day',
      timeBudgetMin: 50,
      slots: [slot('bench-press', 'main')],
    })
    const env = await buildCoachEnv(db, { now: NOW, tz: 'UTC', consent: TRAINING, demo: true })
    for (const [name, input] of [
      ['get_active_session', {}],
      ['get_exercise_info', { exerciseId: 'bench-press' }],
      ['get_substitutes', { exerciseId: 'bench-press' }],
    ] as const) {
      const r = await runTool(name, input, TOOL_NAMES, env, tc)
      expect(r.ok, `${name}: ${r.error}`).toBe(true)
      const ids = new Set(r.result!.evidence.map((e) => e.id))
      for (const ref of JSON.stringify(r.result!.data).matchAll(/"ref":"([^"]+)"/g))
        expect(ids.has(ref[1]!), `${name}: ${ref[1]}`).toBe(true)
    }
    const active = await runTool('get_active_session', {}, TOOL_NAMES, env, tc)
    expect(JSON.stringify(active.result!.data)).toMatch(/"ref":"session:/)
    const info = await runTool(
      'get_exercise_info',
      { exerciseId: 'bench-press' },
      TOOL_NAMES,
      env,
      tc,
    )
    expect((info.result!.data as { cues: string[] }).cues.length).toBeGreaterThan(0)
    const subs = await runTool(
      'get_substitutes',
      { exerciseId: 'bench-press' },
      TOOL_NAMES,
      env,
      tc,
    )
    expect((subs.result!.data as { options: unknown[] }).options.length).toBeGreaterThan(0)
    expect(
      (await runTool('get_exercise_info', { exerciseId: 'no-such-lift' }, TOOL_NAMES, env, tc)).ok,
    ).toBe(false)
  })
})

describe('proactive local suggestions', () => {
  let env: CoachEnv
  let base: SuggestionInput
  beforeAll(async () => {
    env = (await demo()).env
  })
  beforeEach(() => {
    base = {
      now: NOW,
      dashboard: env.dashboard,
      plateau: env.plateau,
      resilience: env.resilience,
      review: null,
      lastSession: null,
      reviewed: new Set(),
      dismissed: {},
    }
  })

  it('are sorted by priority, unique and never carry a paid action by themselves', () => {
    const out = localSuggestions({
      ...base,
      lastSession: { id: 's1', title: 'Heavy bench', endedAt: NOW - 2 * HOUR, status: 'completed' },
    })
    expect(out.length).toBeGreaterThan(0)
    expect(new Set(out.map((s) => s.id)).size).toBe(out.length)
    for (let i = 1; i < out.length; i++)
      expect(out[i - 1]!.priority).toBeGreaterThanOrEqual(out[i]!.priority)
    for (const s of out) {
      if (s.intent) expect(resolveIntent(s.intent)).not.toBeNull()
      expect(s.intent === null || s.action !== null).toBe(true)
    }
  })

  it('suggest a review after a finished session, once, for 36 hours', () => {
    const last = { id: 's1', title: 'Heavy bench', endedAt: NOW - 2 * HOUR, status: 'completed' }
    const r = localSuggestions({ ...base, lastSession: last }).find((s) => s.kind === 'review')
    expect(r?.intent).toEqual({ id: 'review-session', params: { sessionId: 's1' } })
    expect(
      localSuggestions({ ...base, lastSession: last, reviewed: new Set(['s1']) }).some(
        (s) => s.kind === 'review',
      ),
    ).toBe(false)
    expect(
      localSuggestions({ ...base, lastSession: { ...last, endedAt: NOW - 40 * HOUR } }).some(
        (s) => s.kind === 'review',
      ),
    ).toBe(false)
    expect(
      localSuggestions({ ...base, lastSession: { ...last, status: 'abandoned' } }).some(
        (s) => s.kind === 'review',
      ),
    ).toBe(false)
  })

  it('safety comes first and cannot be hidden', () => {
    const resilience = {
      ...env.resilience,
      constraints: {
        ...env.resilience.constraints,
        level: 'urgent' as const,
        regions: [
          {
            region: 'knee' as const,
            level: 'urgent' as const,
            since: '2026-11-27',
            symptomIds: [],
            clinicianReview: true,
          },
        ],
      },
    }
    const out = localSuggestions({ ...base, resilience })
    expect(out[0]).toMatchObject({ kind: 'safety', intent: null, route: 'resilience' })
    const hidden = localSuggestions({
      ...base,
      resilience,
      dismissed: { [out[0]!.id]: NOW + 10 * HOUR },
    })
    expect(hidden[0]!.id).toBe(out[0]!.id)
  })

  it('snooze hides for three days, dismiss until the suggestion expires; a new situation shows again', () => {
    const last = { id: 's1', title: 'Heavy bench', endedAt: NOW - 2 * HOUR, status: 'completed' }
    const s = localSuggestions({ ...base, lastSession: last }).find((x) => x.kind === 'review')!
    const snoozed = dismiss({}, s, NOW, 'snooze')
    expect(snoozed[s.id]).toBe(NOW + SNOOZE_MS)
    expect(
      localSuggestions({ ...base, lastSession: last, dismissed: snoozed }).some(
        (x) => x.id === s.id,
      ),
    ).toBe(false)
    const dismissed = dismiss({ old: NOW - 1 }, s, NOW, 'dismiss')
    expect(dismissed).toEqual({ [s.id]: s.expiresAt })
    // A different (newer) session is a new situation with a new ID.
    const next = localSuggestions({ ...base, lastSession: { ...last, id: 's2' }, dismissed })
    expect(next.some((x) => x.id === 'review:s2')).toBe(true)
  })

  it('a review week and a stalled lift become suggestions with the right one-tap action', () => {
    const review = {
      phase: 'review',
      weekStart: '2026-11-23',
    } as unknown as SuggestionInput['review']
    expect(
      localSuggestions({ ...base, review }).some((s) => s.kind === 'block' && s.route === 'plan'),
    ).toBe(true)
    const reports = (env.plateau?.reports ?? []).map((r, i) =>
      i === 0
        ? {
            ...r,
            analysis: {
              ...r.analysis,
              status: 'plateau' as const,
              headline: 'No gain in 6 comparable sessions.',
            },
          }
        : r,
    )
    const plateau = env.plateau ? { ...env.plateau, reports } : null
    const p = localSuggestions({ ...base, plateau }).find((s) => s.kind === 'plateau')
    expect(p).toBeDefined()
    expect(p!.action).toBe('Investigate')
    expect(p!.intent).toEqual({ id: 'why-plateau', params: { lift: reports[0]!.lift } })
  })
})

describe('per-tier models', () => {
  it('uses the athlete’s per-tier choice on Anthropic connections and the main model otherwise', () => {
    const c = {
      ...DEFAULT_AI_CONFIG,
      tierModels: { live: 'claude-haiku-5-5', analyst: null, strategist: null },
    }
    expect(modelForTier(c, 'live')).toBe('claude-haiku-5-5')
    expect(modelForTier(c, 'analyst')).toBe(DEFAULT_AI_CONFIG.model)
    expect(modelForTier({ ...c, provider: 'openai-compatible' }, 'live')).toBe(
      DEFAULT_AI_CONFIG.model,
    )
    expect(modelSummary(DEFAULT_AI_CONFIG)).toBe('Haiku 5.5 · Sonnet 5.5')
    expect(modelSummary({ ...DEFAULT_AI_CONFIG, tierModels: { ...RECOMMENDED_TIER_MODELS } })).toBe(
      'Haiku 5.5 · Sonnet 5.5',
    )
  })

  it('uses the cheaper models by default and preserves older saved model choices', () => {
    expect(modelForTier(DEFAULT_AI_CONFIG, 'live')).toBe('claude-haiku-5-5')
    expect(modelForTier(DEFAULT_AI_CONFIG, 'analyst')).toBe('claude-sonnet-5-5')
    expect(modelForTier(DEFAULT_AI_CONFIG, 'strategist')).toBe('claude-sonnet-5-5')
    expect(DEFAULT_AI_CONFIG.fallbacks).toBe(false)
    const { tierModels: _omit, ...old } = {
      ...DEFAULT_AI_CONFIG,
      model: 'claude-opus-5-5',
      fallbacks: true,
      enabled: true,
      endpoint: GATEWAY,
    }
    const parsed = AiConfigSchema.parse(old)
    expect(parsed.enabled).toBe(true)
    expect(parsed.tierModels).toEqual({ live: null, analyst: null, strategist: null })
    expect(parsed.fallbacks).toBe(true)
    expect(modelForTier(parsed, 'live')).toBe('claude-opus-5-5')
    expect(
      AiConfigSchema.safeParse({
        ...old,
        tierModels: { live: 'https://x.example.org/m', analyst: null, strategist: null },
      }).success,
    ).toBe(false)
  })

  it('a quick in-workout question is sent to the quick model and priced at its rate', async () => {
    const { db } = await demo()
    const env = await buildCoachEnv(db, { now: NOW, tz: 'UTC', consent: TRAINING, demo: true })
    const t = deps()
    await t.ready()
    const call: IntentCall = { id: 'technique-cues', params: { exerciseId: 'bench-press' } }
    expect(intentDef(call.id).tier).toBe('live')
    const r = await runCoach({ call, env }, t.deps)
    expect(t.mock.calls[0]!.model).toBe('claude-haiku-5-5')
    expect(t.records[0]!.model).toBe('claude-haiku-5-5')
    expect(r.model).toBe('claude-haiku-5-5')
    // A strategist question in the same configuration stays on the main model.
    await runCoach({ call: { id: 'full-review', params: {} }, env }, t.deps)
    expect(t.mock.calls.at(-1)!.model).toBe(DEFAULT_AI_CONFIG.model)
  })

  it('the worst-case estimate shown before asking follows the tier model', () => {
    const c: AiConfig = {
      ...DEFAULT_AI_CONFIG,
      tierModels: { live: 'claude-haiku-5-5', analyst: null, strategist: null },
    }
    const quick = worstCaseQuestionUsd(c, 'live')!
    const deep = worstCaseQuestionUsd(c, 'strategist')!
    const weakness = worstCaseQuestionUsd(c, 'analyst', 'investigate-weakness')!
    expect(quick).toBeGreaterThan(0)
    expect(quick).toBeLessThan(deep / 10)
    expect(weakness).toBeLessThan(worstCaseQuestionUsd(c, 'analyst')! / 2)
    // A second opinion reads one set of facts, twice at most.
    expect(worstCaseQuestionUsd(c, 'strategist', 'weekly-review')!).toBeLessThan(deep / 2)
  })

  it('names everything a question may share before it is asked, and only what is allowed', () => {
    const everything = { training: true, recovery: true, profile: true, nutrition: true, notes: true, media: true }
    expect(categoriesFor({ id: 'weekly-review', params: {} }, everything)).toEqual(['training', 'recovery', 'profile', 'nutrition', 'notes'])
    expect(categoriesFor({ id: 'weekly-review', params: {} }, { ...everything, recovery: false, notes: false })).toEqual(['training', 'profile', 'nutrition'])
    // The ranked list draws on more than training, so a question that reads it says so.
    expect(categoriesFor({ id: 'full-review', params: {} }, everything)).toContain('recovery')
    expect(categoriesFor({ id: 'investigate-weakness', params: {} }, everything)).not.toContain('notes')
  })
})
