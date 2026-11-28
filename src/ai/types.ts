/**
 * Provider-neutral AI transport types. Adapters declare what they can actually do (capabilities)
 * instead of pretending every provider supports one universal API.
 */
import type { z } from 'zod'
import type { ContextFragment } from './consent'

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

/**
 * Message content. Athlete data only ever travels as tagged `data` / `tool-result` parts, so the
 * pipeline can enforce consent on every piece at egress — including tool results mid-loop.
 */
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'data'; fragment: ContextFragment }
  | { type: 'tool-call'; id: string; name: string; input: unknown }
  | {
      type: 'tool-result'
      callId: string
      name: string
      /** Tagged data returned by a local tool (null when the tool failed or returned nothing). */
      fragment: ContextFragment | null
      error?: string
    }

export interface AiMessage {
  role: 'user' | 'assistant'
  content: string | ContentPart[]
  /** Provider-native assistant content, echoed back verbatim (keeps reasoning blocks valid). */
  raw?: unknown
}

/** A local tool offered to the model (JSON Schema input). */
export interface ToolSpec {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface ToolCall {
  id: string
  name: string
  input: unknown
}

export interface AdapterRequest<T = unknown> {
  model: string
  system: string
  messages: AiMessage[]
  maxOutputTokens: number
  effort?: Effort
  /** Structured output: the final reply must parse as JSON and validate against this schema. */
  schema?: z.ZodType<T>
  /** Native tools (only for adapters with `capabilities.toolCalls`). */
  tools?: ToolSpec[]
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
  /** Tool calls requested by the model (native tool use); empty for a final reply. */
  toolCalls: ToolCall[]
  /** Provider-native assistant content to append verbatim when continuing a tool loop. */
  raw: unknown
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
