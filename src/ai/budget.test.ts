import { describe, expect, it } from 'vitest'
import {
  checkBudget,
  costUsd,
  estimateTokens,
  formatUsd,
  KNOWN_PRICES,
  monthKey,
  priceFor,
  worstCaseUsd,
} from './budget'
import { route } from './routing'

const limits = { perCallUsd: 0.5, perSessionUsd: 2, perMonthUsd: 10 }

describe('budget', () => {
  it('estimates tokens conservatively', () => {
    expect(estimateTokens('')).toBe(0)
    expect(estimateTokens('x'.repeat(320))).toBe(100)
  })

  it('prices known models, entered prices, and free local models', () => {
    expect(priceFor('claude-opus-5-5', null, 'gateway')).toBe(KNOWN_PRICES['claude-opus-5-5'])
    expect(priceFor('my-model', null, 'gateway')).toBeNull()
    expect(priceFor('my-model', { input: 1, output: 2 }, 'gateway')).toEqual({
      input: 1,
      output: 2,
    })
    expect(priceFor('llama3', null, 'loopback')).toEqual({ input: 0, output: 0 })
  })

  it('computes cost from usage, including cache reads/writes and long-context rates', () => {
    const opus = KNOWN_PRICES['claude-opus-5-5']!
    // 1M in @ $4 + 100k out @ $20 + 1M cache reads @ $0.20
    expect(
      costUsd(opus, {
        inputTokens: 1e6,
        outputTokens: 1e5,
        cacheReadTokens: 1e6,
        cacheWriteTokens: 0,
      }),
    ).toBeCloseTo(4 + 2 + 0.2, 6)
    // cache writes default to 1.25× input
    expect(
      costUsd(opus, { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 1e6 }),
    ).toBeCloseTo(5, 6)
    const haiku = KNOWN_PRICES['claude-haiku-5-5']!
    expect(worstCaseUsd(haiku, 1000, 1000)).toBeCloseTo((1000 * 0.1 + 1000 * 0.5) / 1e6, 9)
    expect(worstCaseUsd(haiku, 200_000, 0)).toBeCloseTo((200_000 * 0.5) / 1e6, 9)
  })

  it('blocks a call whose worst case exceeds the per-call limit', () => {
    const v = checkBudget(limits, { sessionUsd: 0, monthUsd: 0, reservedUsd: 0 }, 0.6)
    expect(v).toMatchObject({ ok: false, limit: 'per-call' })
  })

  it('counts session spend and in-flight reservations', () => {
    expect(checkBudget(limits, { sessionUsd: 1.7, monthUsd: 1.7, reservedUsd: 0 }, 0.2).ok).toBe(
      true,
    )
    expect(
      checkBudget(limits, { sessionUsd: 1.7, monthUsd: 1.7, reservedUsd: 0.2 }, 0.2),
    ).toMatchObject({ ok: false, limit: 'session' })
  })

  it('blocks when the month would pass its limit', () => {
    expect(
      checkBudget(limits, { sessionUsd: 0, monthUsd: 9.9, reservedUsd: 0 }, 0.2),
    ).toMatchObject({ ok: false, limit: 'month' })
  })

  it('reserves every planned call of a bounded tool loop up front', () => {
    expect(
      checkBudget(limits, { sessionUsd: 0, monthUsd: 0, reservedUsd: 0 }, 0.4, 6),
    ).toMatchObject({ ok: false, limit: 'session' })
    expect(
      checkBudget(limits, { sessionUsd: 0, monthUsd: 0, reservedUsd: 0 }, 0.4, 5).worstCaseUsd,
    ).toBeCloseTo(2, 9)
  })

  it('formats money and months', () => {
    expect(formatUsd(0)).toBe('$0.00')
    expect(formatUsd(0.004)).toBe('<$0.01')
    expect(formatUsd(1.234)).toBe('$1.23')
    expect(monthKey(new Date(2026, 10, 28).getTime())).toBe('2026-11')
  })
})

describe('routing', () => {
  it('tiers map to depth, capped by the athlete’s preference and output limit', () => {
    expect(route('strategist', 'deep', 64000)).toEqual({
      depth: 'deep',
      effort: 'high',
      maxOutputTokens: 16000,
    })
    expect(route('strategist', 'balanced', 64000)).toMatchObject({
      depth: 'balanced',
      effort: 'medium',
    })
    expect(route('live', 'deep', 64000)).toMatchObject({
      depth: 'fast',
      effort: 'low',
      maxOutputTokens: 2000,
    })
    expect(route('analyst', 'fast', 64000).depth).toBe('fast')
    expect(route('strategist', 'deep', 4000).maxOutputTokens).toBe(4000)
  })
})
