/**
 * Capability-aware routing: request tiers (LIVE / ANALYST / STRATEGIST) map to a default depth,
 * and the athlete's Fast / Balanced / Deep preference caps it. Routing never escalates beyond the
 * preference and never switches model or provider on its own.
 */
import type { Depth, Effort, Tier } from './types'

const ORDER: readonly Depth[] = ['fast', 'balanced', 'deep']

export const TIER_DEPTH: Record<Tier, Depth> = {
  live: 'fast',
  analyst: 'balanced',
  strategist: 'deep',
}

export const DEPTH_INFO: Record<
  Depth,
  { label: string; description: string; effort: Effort; maxOutputTokens: number }
> = {
  fast: {
    label: 'Fast',
    description: 'Short answers between sets. Lowest cost.',
    effort: 'low',
    maxOutputTokens: 2000,
  },
  balanced: {
    label: 'Balanced',
    description: 'Thoughtful answers for reviews and planning.',
    effort: 'medium',
    maxOutputTokens: 8000,
  },
  deep: {
    label: 'Deep',
    description: 'Most thorough analysis. Slower and costs more.',
    effort: 'high',
    maxOutputTokens: 16000,
  },
}

export interface Route {
  depth: Depth
  effort: Effort
  maxOutputTokens: number
}

export function route(tier: Tier, preference: Depth, maxOutputCap: number): Route {
  const depth =
    ORDER[Math.min(ORDER.indexOf(TIER_DEPTH[tier]), ORDER.indexOf(preference))] ?? 'fast'
  const info = DEPTH_INFO[depth]
  return {
    depth,
    effort: info.effort,
    maxOutputTokens: Math.min(info.maxOutputTokens, maxOutputCap),
  }
}

/**
 * The model for a request tier: the athlete's own per-tier choice on Anthropic connections, else the
 * main model. Per-tier choices are ignored for other providers (their prices are not known here).
 */
export function modelForTier(
  config: {
    provider: string
    model: string
    tierModels?: Partial<Record<Tier, string | null>> | undefined
  },
  tier: Tier,
): string {
  if (config.provider !== 'anthropic') return config.model
  return config.tierModels?.[tier] ?? config.model
}

export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5-5'

/** Cost-saving model choices for quick questions, analysis and planning. */
export const RECOMMENDED_TIER_MODELS: Record<Tier, string> = {
  live: 'claude-haiku-5-5',
  analyst: DEFAULT_ANTHROPIC_MODEL,
  strategist: DEFAULT_ANTHROPIC_MODEL,
}

export const TIER_INFO: Record<Tier, { label: string; description: string }> = {
  live: { label: 'Quick answers', description: 'During a workout: loads, cues, swaps.' },
  analyst: { label: 'Analysis', description: 'Session reviews, trends, plateaus, today’s plan.' },
  strategist: {
    label: 'Deep planning',
    description: 'Full reviews, plan comparisons, programming.',
  },
}
