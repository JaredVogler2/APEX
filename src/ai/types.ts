/**
 * Provider-neutral AI transport types. Adapters declare what they can actually do (capabilities)
 * instead of pretending every provider supports one universal API.
 */
import type { z } from 'zod'

export type ProviderKind = 'anthropic' | 'openai-compatible'
/** gateway: a user-operated HTTPS gateway; direct: provider API from the browser; loopback: localhost. */
export type ConnectionMode = 'gateway' | 'direct' | 'loopback'
export type Effort = 'low' | 'medium' | 'high'
/** User preference for speed vs depth. */
export type Depth = 'fast' | 'balanced' | 'deep'
/** Request tiers used by the intent controller: quick in-gym answers → deep planning. */
export type Tier = 'live' | 'analyst' | 'strategist'

export interface Capabilities {
  streaming: boolean
  /** native: provider-enforced JSON schema; prompted: instructions + local validation only. */
  structuredOutput: 'native' | 'prompted'
  toolCalls: boolean
  vision: boolean
  modelList: boolean
  usage: boolean
  effort: boolean
  refusalFallback: boolean
}

export interface AiMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface AdapterRequest<T = unknown> {
  model: string
  system: string
  messages: AiMessage[]
  maxOutputTokens: number
  effort?: Effort
  /** Structured output: the reply must parse as JSON and validate against this schema. */
  schema?: z.ZodType<T>
  signal?: AbortSignal
  onText?: (delta: string) => void
}

export interface AiUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

export interface AdapterResult<T = unknown> {
  text: string
  /** Validated structured output, or null when no schema was requested. */
  parsed: T | null
  usage: AiUsage | null
  /** The model that actually served the reply (may differ after a refusal fallback). */
  model: string
  stopReason: string | null
  fallbackUsed: boolean
  requestId: string | null
}

export interface ModelOption {
  id: string
  name: string
  maxOutputTokens: number | null
  contextTokens: number | null
  vision: boolean | null
  effort: boolean | null
}

export interface ProviderAdapter {
  readonly provider: ProviderKind
  readonly mode: ConnectionMode
  readonly capabilities: Capabilities
  send<T>(req: AdapterRequest<T>): Promise<AdapterResult<T>>
  listModels(signal?: AbortSignal): Promise<ModelOption[]>
}

/** Characters streamed so far, used to estimate the cost of an aborted reply. */
export interface StreamProgress {
  outputChars: number
}
