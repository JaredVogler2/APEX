/**
 * Local spending controls. Every paid request is checked against per-call, per-session and
 * per-month limits *before* it is sent, using a worst-case estimate (estimated input + the full
 * output-token cap). This is a local guard, not a provider billing cap.
 */
import type { AiUsage, ConnectionMode } from './types'

/** USD per million tokens. */
export interface ModelPrice {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  /** Higher rates above an input-token threshold. */
  longContext?: { threshold: number; input: number; output: number }
}

/** List prices used for local estimates; the provider's bill is authoritative. */
export const PRICING_AS_OF = 'November 2026'

export const KNOWN_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    longContext: { threshold: 100_000, input: 0.5, output: 2.5 },
  },
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
}

export interface BudgetLimits {
  perCallUsd: number
  perSessionUsd: number
  perMonthUsd: number
}

export interface Spend {
  sessionUsd: number
  monthUsd: number
  /** Worst-case cost of requests still in flight. */
  reservedUsd: number
}

export type BudgetVerdict =
  | { ok: true; worstCaseUsd: number }
  | { ok: false; limit: 'per-call' | 'session' | 'month'; message: string; worstCaseUsd: number }

/** Conservative token estimate (over-counts typical English, ~3.5–4 chars/token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.2)
}

/**
 * The price used for estimates: known list price, else the user's entered price. Local models
 * (loopback) cost nothing unless the user enters a price.
 */
export function priceFor(
  model: string,
  custom: { input: number; output: number } | null,
  mode: ConnectionMode,
): ModelPrice | null {
  const known = KNOWN_PRICES[model]
  if (known) return known
  if (custom) return { input: custom.input, output: custom.output }
  if (mode === 'loopback') return { input: 0, output: 0 }
  return null
}

function rates(price: ModelPrice, inputTokens: number): { input: number; output: number } {
  const lc = price.longContext
  if (lc && inputTokens > lc.threshold) return { input: lc.input, output: lc.output }
  return { input: price.input, output: price.output }
}

export function costUsd(price: ModelPrice, usage: AiUsage): number {
  const totalIn = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
  const r = rates(price, totalIn)
  const cacheRead = price.cacheRead ?? r.input * 0.1
  const cacheWrite = price.cacheWrite ?? r.input * 1.25
  return (
    (usage.inputTokens * r.input +
      usage.outputTokens * r.output +
      usage.cacheReadTokens * cacheRead +
      usage.cacheWriteTokens * cacheWrite) /
    1_000_000
  )
}

/** Worst case for one call: every estimated input token uncached, full output cap used. */
export function worstCaseUsd(
  price: ModelPrice,
  inputTokens: number,
  maxOutputTokens: number,
): number {
  const r = rates(price, inputTokens)
  return (inputTokens * r.input + maxOutputTokens * r.output) / 1_000_000
}

const fmt = (usd: number) => formatUsd(usd)

/**
 * `calls` reserves a bounded tool loop up front (every planned call at worst case), so a loop
 * cannot overrun the limits midway.
 */
export function checkBudget(
  limits: BudgetLimits,
  spend: Spend,
  perCallWorstUsd: number,
  calls = 1,
): BudgetVerdict {
  const total = perCallWorstUsd * Math.max(1, calls)
  if (perCallWorstUsd > limits.perCallUsd + 1e-12)
    return {
      ok: false,
      limit: 'per-call',
      worstCaseUsd: total,
      message: `This request could cost up to ${fmt(perCallWorstUsd)}; your per-request limit is ${fmt(limits.perCallUsd)}.`,
    }
  if (spend.sessionUsd + spend.reservedUsd + total > limits.perSessionUsd + 1e-12)
    return {
      ok: false,
      limit: 'session',
      worstCaseUsd: total,
      message: `About ${fmt(spend.sessionUsd)} used this session; up to ${fmt(total)} more would pass your ${fmt(limits.perSessionUsd)} session limit.`,
    }
  if (spend.monthUsd + spend.reservedUsd + total > limits.perMonthUsd + 1e-12)
    return {
      ok: false,
      limit: 'month',
      worstCaseUsd: total,
      message: `About ${fmt(spend.monthUsd)} used this month; up to ${fmt(total)} more would pass your ${fmt(limits.perMonthUsd)} monthly limit.`,
    }
  return { ok: true, worstCaseUsd: total }
}

export function formatUsd(usd: number): string {
  if (usd === 0) return '$0.00'
  if (usd < 0.01) return `<$0.01`
  return `$${usd.toFixed(2)}`
}

/** Calendar month key in local time, e.g. "2026-11". */
export function monthKey(at: number): string {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
