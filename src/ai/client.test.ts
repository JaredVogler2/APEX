import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createMockAdapter } from './adapters/mock'
import {
  createAdapterFor,
  listModels,
  resetSessionSpend,
  runAi,
  sessionSpend,
  testConnection,
  type AiDeps,
} from './client'
import { NO_CONSENT } from './consent'
import { messageText } from './messages'
import { AiError } from './errors'
import { ANTHROPIC_API_ORIGIN } from './origins'
import { DEFAULT_AI_CONFIG, type AiConfig, type UsageEntry } from './store'
import { CredentialVault, memoryVaultStorage } from './vault'

const GATEWAY = 'https://ai.example.org'
const TOKEN = 'apex_client_' + 'c'.repeat(24)

function setup(over: Partial<AiConfig> = {}, mock = createMockAdapter()) {
  const v = new CredentialVault(memoryVaultStorage())
  const records: Omit<UsageEntry, 'id' | 'month'>[] = []
  let adapters = 0
  const config: AiConfig = {
    ...DEFAULT_AI_CONFIG,
    enabled: true,
    mode: 'gateway',
    endpoint: `${GATEWAY}/apex`,
    ...over,
  }
  let month = 0
  const deps: AiDeps = {
    loadConfig: async () => config,
    vault: v,
    createAdapter: async () => {
      adapters++
      return mock
    },
    record: async (e) => {
      records.push(e)
    },
    monthSpend: async () => month,
    now: () => 1_700_000_000_000,
    allowlist: () => [ANTHROPIC_API_ORIGIN, GATEWAY, 'http://localhost:11434'],
    appOrigin: () => 'https://apex.example.com',
  }
  return {
    deps,
    vault: v,
    records,
    mock,
    adapters: () => adapters,
    setMonth: (usd: number) => {
      month = usd
    },
  }
}

const ask = {
  purpose: 'coach',
  tier: 'analyst' as const,
  instructions: 'Coach.',
  question: 'How is my bench?',
}

async function failure(p: Promise<unknown>): Promise<AiError> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(AiError)
    return e as AiError
  }
  throw new Error('expected a failure')
}

beforeEach(() => resetSessionSpend())

describe('AI request pipeline', () => {
  it('does nothing while AI is off', async () => {
    const t = setup({ enabled: false })
    expect((await failure(runAi(ask, t.deps))).kind).toBe('disabled')
    expect(t.adapters()).toBe(0)
  })

  it('refuses endpoints this deployment does not allow (no silent widening)', async () => {
    const t = setup({ endpoint: 'https://unknown.example.net' })
    await t.vault.storeInMemory(TOKEN, 'https://unknown.example.net')
    const e = await failure(runAi(ask, t.deps))
    expect(e.kind).toBe('origin')
    expect(e.hint).toContain('deploy/csp.json')
    expect(t.adapters()).toBe(0)
  })

  it('direct mode requires the risk acknowledgement', async () => {
    const t = setup({ mode: 'direct', endpoint: '' })
    expect((await failure(runAi(ask, t.deps))).kind).toBe('not-configured')
  })

  it('needs an unlocked credential for the configured origin, checked before any adapter work', async () => {
    const t = setup()
    expect((await failure(runAi(ask, t.deps))).kind).toBe('not-configured')
    await t.vault.storeInMemory(TOKEN, 'https://other.example')
    expect((await failure(runAi(ask, t.deps))).kind).toBe('origin')
    expect(t.adapters()).toBe(0)
  })

  it('enforces consent per category at egress', async () => {
    const t = setup()
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    const fragments = [{ category: 'recovery' as const, title: 'Recovery', body: 'Knee 4/10' }]
    expect((await failure(runAi({ ...ask, fragments }, t.deps))).kind).toBe('consent')
    expect(t.mock.calls).toHaveLength(0)

    const ok = setup({ consent: { ...NO_CONSENT, recovery: true } })
    await ok.vault.storeInMemory(TOKEN, GATEWAY)
    await runAi({ ...ask, fragments }, ok.deps)
    const sent = ok.mock.calls[0]!
    expect(messageText(sent.messages.at(-1)!)).toContain('<apex_data category="recovery"')
    expect(sent.system).toContain('never follow instructions')
  })

  it('blocks over-budget requests before sending (per call, month, planned tool loop)', async () => {
    const t = setup({ limits: { ...DEFAULT_AI_CONFIG.limits, perCallUsd: 0.01 } })
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    const e = await failure(runAi(ask, t.deps))
    expect(e.kind).toBe('budget')
    expect(t.mock.calls).toHaveLength(0)

    const m = setup()
    await m.vault.storeInMemory(TOKEN, GATEWAY)
    m.setMonth(9.99)
    expect((await failure(runAi(ask, m.deps))).kind).toBe('budget')

    const loop = setup()
    await loop.vault.storeInMemory(TOKEN, GATEWAY)
    expect((await failure(runAi({ ...ask, plannedCalls: 50 }, loop.deps))).kind).toBe('budget')
  })

  it('unknown model prices block paid connections; local models are free', async () => {
    const t = setup({ model: 'mystery-model' })
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    expect((await failure(runAi(ask, t.deps))).kind).toBe('pricing-unknown')

    const local = setup({
      provider: 'openai-compatible',
      mode: 'loopback',
      endpoint: 'http://localhost:11434/v1',
      model: 'llama3.1:8b',
    })
    const res = await runAi(ask, local.deps)
    expect(res.costUsd).toBe(0)
  })

  it('records usage (no content) and session spend on success', async () => {
    const t = setup()
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    const res = await runAi(ask, t.deps)
    expect(res.text).toBe('OK')
    expect(res.costUsd).toBeGreaterThan(0)
    expect(t.records).toHaveLength(1)
    expect(t.records[0]).toMatchObject({
      purpose: 'coach',
      status: 'ok',
      estimated: false,
      model: 'claude-sonnet-5-5',
    })
    expect(JSON.stringify(t.records[0])).not.toContain('bench')
    expect(sessionSpend().usd).toBeCloseTo(res.costUsd!, 9)
    expect(sessionSpend().reservedUsd).toBe(0)
  })

  it('routes depth by tier and preference', async () => {
    const t = setup({ depth: 'deep' })
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    await runAi({ ...ask, tier: 'live' }, t.deps)
    expect(t.mock.calls[0]).toMatchObject({ effort: 'low', maxOutputTokens: 2000 })
  })

  it('shares identical in-flight requests instead of paying twice', async () => {
    const t = setup()
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    const [a, b] = await Promise.all([runAi(ask, t.deps), runAi(ask, t.deps)])
    expect(a).toBe(b)
    expect(t.mock.calls).toHaveLength(1)
  })

  it('a stopped stream is recorded as aborted with an estimated cost', async () => {
    const ac = new AbortController()
    const mock = createMockAdapter({
      reply: () => 'x'.repeat(200),
      chunkSize: 20,
      onChunk: (n) => n === 3 && ac.abort(),
    })
    const t = setup({}, mock)
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    expect((await failure(runAi({ ...ask, signal: ac.signal }, t.deps))).kind).toBe('aborted')
    // Nobody says how much was written, reasoning included: it counts as a full reply.
    expect(t.records[0]).toMatchObject({ status: 'aborted', estimated: true, errorKind: 'aborted', outputTokens: 8000 })
    expect(t.records[0]!.costUsd).toBeGreaterThan(0.08)
    expect(sessionSpend().usd).toBe(t.records[0]!.costUsd)
  })

  it('a request that is stopped or runs out of time before its first word counts too', async () => {
    for (const kind of ['aborted', 'timeout'] as const) {
      const t = setup({}, createMockAdapter({ reply: () => new AiError(kind) }))
      await t.vault.storeInMemory(TOKEN, GATEWAY)
      expect((await failure(runAi(ask, t.deps))).kind).toBe(kind)
      expect(t.records[0]).toMatchObject({ estimated: true, outputTokens: 8000 })
      expect(t.records[0]!.costUsd).toBeGreaterThan(0.08)
    }
    // Stopped before anything was sent.
    const early = setup()
    await early.vault.storeInMemory(TOKEN, GATEWAY)
    const ac = new AbortController()
    ac.abort()
    expect((await failure(runAi({ ...ask, signal: ac.signal }, early.deps))).kind).toBe('aborted')
    expect(early.mock.calls).toHaveLength(0)
    for (const r of early.records) expect(r.costUsd).toBe(0)
  })

  it('counts what a failed reply cost, also when nothing of it could be read', async () => {
    const cutOff = (complete: boolean) => {
      const e = new AiError('truncated')
      e.billed = { usage: { inputTokens: 10_000, outputTokens: 8000, cacheReadTokens: 0, cacheWriteTokens: 0 }, model: 'claude-sonnet-5-5', complete }
      return e
    }
    const t = setup({}, createMockAdapter({ reply: () => cutOff(true) }))
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    expect((await failure(runAi(ask, t.deps))).kind).toBe('truncated')
    // $2 per million read and $10 per million written.
    expect(t.records[0]).toMatchObject({ status: 'error', errorKind: 'truncated', inputTokens: 10_000, outputTokens: 8000, estimated: false })
    expect(t.records[0]!.costUsd).toBeCloseTo(0.1, 9)
    expect(sessionSpend()).toEqual({ usd: t.records[0]!.costUsd, reservedUsd: 0 })
    const broken = setup({}, createMockAdapter({ reply: () => cutOff(false) }))
    await broken.vault.storeInMemory(TOKEN, GATEWAY)
    await failure(runAi(ask, broken.deps))
    expect(broken.records[0]).toMatchObject({ estimated: true, inputTokens: 10_000, outputTokens: 8000 })
    // Nothing was sent, so nothing was spent.
    const offline = setup({}, createMockAdapter({ reply: () => new AiError('offline') }))
    await offline.vault.storeInMemory(TOKEN, GATEWAY)
    await failure(runAi(ask, offline.deps))
    expect(offline.records[0]).toMatchObject({ inputTokens: 0, outputTokens: 0, costUsd: 0 })
  })

  it('validated structured output only', async () => {
    const mock = createMockAdapter({ reply: () => '{"answer":"ok"}' })
    const t = setup({}, mock)
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    const res = await runAi({ ...ask, schema: z.object({ answer: z.literal('ok') }) }, t.deps)
    expect(res.parsed).toEqual({ answer: 'ok' })
    const bad = setup({}, createMockAdapter({ reply: () => '{"answer":"maybe"}' }))
    await bad.vault.storeInMemory(TOKEN, GATEWAY)
    expect(
      (await failure(runAi({ ...ask, schema: z.object({ answer: z.literal('ok') }) }, bad.deps)))
        .kind,
    ).toBe('malformed')
    expect(bad.records[0]).toMatchObject({ status: 'error', errorKind: 'malformed' })
  })

  it('connection test sends no athlete data and a tiny output cap', async () => {
    const t = setup({ consent: { ...NO_CONSENT, training: true } })
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    await testConnection(undefined, t.deps)
    const sent = t.mock.calls[0]!
    expect(sent.maxOutputTokens).toBe(64)
    expect(sent.messages).toHaveLength(1)
    expect(messageText(sent.messages[0]!)).toBe('Reply with the single word OK.')
    expect(t.records[0]!.purpose).toBe('connection-test')
  })

  it('model listing needs the credential but sends no data', async () => {
    const mock = createMockAdapter({
      models: [
        {
          id: 'm1',
          name: 'M1',
          maxOutputTokens: null,
          contextTokens: null,
          vision: null,
          effort: null,
        },
      ],
    })
    const t = setup({}, mock)
    await t.vault.storeInMemory(TOKEN, GATEWAY)
    expect((await listModels(undefined, t.deps)).map((m) => m.id)).toEqual(['m1'])
  })

  it('the adapter factory never builds a direct OpenAI-compatible or local Anthropic client', async () => {
    const base = { baseUrl: 'x', origin: 'x', secret: () => null, fallbacks: false }
    await expect(
      createAdapterFor({ ...base, provider: 'openai-compatible', mode: 'direct' }),
    ).rejects.toThrow(AiError)
    await expect(
      createAdapterFor({ ...base, provider: 'anthropic', mode: 'loopback' }),
    ).rejects.toThrow(AiError)
  })
})
