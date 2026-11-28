/** What each adapter can do (kept apart from the adapters so it loads without the SDK). */
import type { Capabilities, ProviderKind } from './types'

export const ANTHROPIC_CAPABILITIES: Capabilities = {
  streaming: true,
  structuredOutput: 'native',
  toolCalls: true,
  vision: true,
  modelList: true,
  usage: true,
  effort: true,
  refusalFallback: true,
}

export const OPENAI_COMPATIBLE_CAPABILITIES: Capabilities = {
  streaming: true,
  structuredOutput: 'prompted',
  toolCalls: false,
  vision: false,
  modelList: true,
  usage: true,
  effort: false,
  refusalFallback: false,
}

export function capabilitiesFor(provider: ProviderKind): Capabilities {
  return provider === 'anthropic' ? ANTHROPIC_CAPABILITIES : OPENAI_COMPATIBLE_CAPABILITIES
}
