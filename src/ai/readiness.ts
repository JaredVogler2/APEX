/** Whether the configured AI connection can be used right now, and what is missing if not. */
import { priceFor } from './budget'
import { modelForTier } from './routing'
import { checkEndpoint, type EndpointContext } from './origins'
import type { AiConfig } from './store'
import type { VaultState } from './vault'

export type Readiness =
  | { ready: true; origin: string; label: string }
  | {
      ready: false
      label: string
      reason: 'off' | 'address' | 'acknowledge' | 'credential' | 'locked' | 'mismatch' | 'pricing'
      origin: string | null
    }

export function readiness(config: AiConfig, v: VaultState, ctx: EndpointContext): Readiness {
  if (!config.enabled) return { ready: false, reason: 'off', label: 'Off', origin: null }
  const check = checkEndpoint(config.endpoint, config.mode, config.provider, ctx)
  if (!check.ok)
    return {
      ready: false,
      reason: 'address',
      label:
        config.mode === 'direct' ? 'Not allowed by this deployment' : 'Needs an allowed address',
      origin: check.origin ?? null,
    }
  if (config.mode === 'direct' && !config.directAcknowledgedAt)
    return {
      ready: false,
      reason: 'acknowledge',
      label: 'Needs risk acknowledgement',
      origin: check.origin,
    }
  const hasSecret = v.state === 'memory' || v.state === 'unlocked'
  if (hasSecret && v.origin !== check.origin)
    return {
      ready: false,
      reason: 'mismatch',
      label: 'Credential is for another address',
      origin: check.origin,
    }
  if (config.mode !== 'loopback') {
    if (v.state === 'locked')
      return { ready: false, reason: 'locked', label: 'Locked', origin: check.origin }
    if (!hasSecret)
      return {
        ready: false,
        reason: 'credential',
        label: 'Needs a credential',
        origin: check.origin,
      }
  }
  if (!priceFor(config.model, config.customPrice, config.mode))
    return { ready: false, reason: 'pricing', label: 'Needs model prices', origin: check.origin }
  return { ready: true, origin: check.origin, label: 'Ready' }
}

export const ANTHROPIC_MODELS: readonly { id: string; name: string; note: string }[] = [
  {
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    note: 'Higher-cost option for complex analysis',
  },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', note: 'Default for reviews and planning' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', note: 'Fastest and cheapest' },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', note: 'Most capable, highest price' },
]

export function connectionLabel(config: AiConfig): string {
  if (config.mode === 'direct') return 'Direct to Anthropic'
  if (config.mode === 'loopback') return 'Model on this computer'
  return config.provider === 'anthropic' ? 'Your gateway (Anthropic)' : 'OpenAI-compatible gateway'
}

export function modelName(id: string): string {
  return ANTHROPIC_MODELS.find((m) => m.id === id)?.name.replace(/^Claude /, '') ?? id
}

/** "Opus 5.5", or the per-tier models in tier order when the athlete chose different ones. */
export function modelSummary(config: AiConfig): string {
  const ids = [
    ...new Set((['live', 'analyst', 'strategist'] as const).map((t) => modelForTier(config, t))),
  ]
  return ids.map(modelName).join(' · ')
}
