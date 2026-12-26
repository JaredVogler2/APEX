/**
 * Anthropic Messages adapter built on the official SDK (@anthropic-ai/sdk), for two connections:
 * - gateway: the SDK's baseURL points at the athlete's own gateway, which holds the provider key
 *   and accepts a scoped client token (sent as `Authorization: Bearer`).
 * - direct: the provider-documented browser access. The SDK only runs in a browser with
 *   `dangerouslyAllowBrowser`, which sends `anthropic-dangerous-direct-browser-access: true`;
 *   APEX enables it only after the athlete acknowledges the risks.
 *
 * Server-oriented SDK defaults are turned off: no telemetry spans or trace headers, no logging,
 * one bounded retry. The SDK never holds the real credential: it gets a placeholder, and
 * boundaryFetch attaches the credential only after checking the request's origin.
 */
import Anthropic, {
  type Anthropic as AnthropicTypes,
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AnthropicError,
  AuthenticationError,
  BadRequestError,
  ContentTooLargeError,
  InternalServerError,
  NotFoundError,
  OverloadedError,
  PaymentRequiredError,
  PermissionDeniedError,
  RateLimitError,
} from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { boundaryFetch } from '../boundary'
import { ANTHROPIC_CAPABILITIES } from '../capabilities'
import { renderFragments } from '../consent'
import { AiError, asAiError, type Billed } from '../errors'
import { renderToolResult } from '../messages'
import { parseStructured } from '../structured'
import type { AdapterRequest, AdapterResult, AiMessage, AiUsage, ProviderAdapter, ToolCall } from '../types'

type MessageParam = AnthropicTypes.Beta.Messages.BetaMessageParam
type ContentBlockParam = AnthropicTypes.Beta.Messages.BetaContentBlockParam
type ToolParam = AnthropicTypes.Beta.Messages.BetaTool

export const REFUSAL_FALLBACK_BETA = 'server-side-fallback-2026-07-01'

/** Model families that accept `output_config.effort`. */
const EFFORT_MODELS = /^claude-(opus|sonnet|haiku|fable|mythos)-(5|4-[6-9])/

export { ANTHROPIC_CAPABILITIES }

/**
 * Maps provider-neutral messages to Messages API params. Assistant turns from a tool loop are
 * echoed verbatim (`raw`), which keeps reasoning blocks valid; tool results lead their message.
 */
export function toAnthropicMessages(messages: readonly AiMessage[]): MessageParam[] {
  return messages.map((m): MessageParam => {
    if (m.role === 'assistant' && Array.isArray(m.raw))
      return { role: 'assistant', content: m.raw as ContentBlockParam[] }
    if (typeof m.content === 'string') return { role: m.role, content: m.content }
    const blocks: ContentBlockParam[] = []
    const results: ContentBlockParam[] = []
    for (const p of m.content) {
      if (p.type === 'text') blocks.push({ type: 'text', text: p.text })
      else if (p.type === 'data') blocks.push({ type: 'text', text: renderFragments([p.fragment]) })
      else if (p.type === 'tool-call')
        blocks.push({
          type: 'tool_use',
          id: p.id,
          name: p.name,
          input: p.input as Record<string, unknown>,
        })
      else
        results.push({
          type: 'tool_result',
          tool_use_id: p.callId,
          content: renderToolResult(p),
          ...(p.error ? { is_error: true } : {}),
        })
    }
    return { role: m.role, content: [...results, ...blocks] }
  })
}

const usageOf = (u: AnthropicTypes.Beta.Messages.BetaUsage): AiUsage => ({
  inputTokens: u.input_tokens,
  outputTokens: u.output_tokens,
  cacheReadTokens: u.cache_read_input_tokens ?? 0,
  cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
})

export interface AnthropicAdapterOptions {
  mode: 'gateway' | 'direct'
  /** SDK base URL (provider origin, or the gateway origin plus its path prefix). */
  baseUrl: string
  /** The single origin requests may reach. */
  origin: string
  secret: () => string
  workspaceId?: string | null
  fallbacks: boolean
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export function toAiError(
  e: unknown,
  secret: string | null,
  mode?: AnthropicAdapterOptions['mode'],
): AiError {
  if (e instanceof AiError) return e
  if (e instanceof APIUserAbortError) return new AiError('aborted')
  if (e instanceof APIConnectionTimeoutError) return new AiError('timeout')
  if (e instanceof APIConnectionError) {
    if (e.cause instanceof AiError) return e.cause
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    return new AiError(offline ? 'offline' : 'network')
  }
  if (e instanceof APIError) {
    const opts = { detail: e.apiMessage, status: e.status ?? null, secrets: [secret] }
    const message = typeof e.apiMessage === 'string' ? e.apiMessage : ''
    if (mode === 'direct') {
      if (e instanceof BadRequestError && /\banthropic-workspace-id\b/i.test(message))
        return new AiError('workspace', opts)
      if (e instanceof NotFoundError && /^Workspace .+ not found\.?$/i.test(message))
        return new AiError('workspace', {
          ...opts,
          hint: 'Check the ID under Connection → Workspace settings and confirm your key has access to that workspace.',
        })
      if (
        e instanceof AuthenticationError &&
        /CORS requests are not allowed for this Organization/i.test(message)
      )
        return new AiError('auth', {
          ...opts,
          hint: 'Your Anthropic organization blocks direct browser access. Choose Your gateway in Settings → AI coach.',
        })
    }
    if (e instanceof AuthenticationError) return new AiError('auth', opts)
    if (e instanceof PermissionDeniedError) return new AiError('permission', opts)
    if (e instanceof NotFoundError) return new AiError('not-found', opts)
    if (e instanceof RateLimitError) {
      const retryAfter = Number(e.headers?.get('retry-after'))
      // `x-should-retry: false` marks a 429 that waiting will not fix (a spend limit).
      const kind = e.headers?.get('x-should-retry') === 'false' ? 'spend-cap' : 'rate-limit'
      return new AiError(kind, {
        ...opts,
        retryAfterSec: Number.isFinite(retryAfter) ? retryAfter : null,
      })
    }
    if (e instanceof PaymentRequiredError) return new AiError('spend-cap', opts)
    if (e instanceof ContentTooLargeError) return new AiError('too-large', opts)
    if (e instanceof BadRequestError) return new AiError('bad-request', opts)
    if (e instanceof OverloadedError) return new AiError('overloaded', opts)
    if (e instanceof InternalServerError) return new AiError('server', opts)
    return new AiError('unknown', opts)
  }
  // SDK-side stream/format errors (unexpected event order, unparseable chunk, early end).
  if (e instanceof AnthropicError)
    return new AiError('malformed', { detail: e.message, secrets: [secret] })
  return asAiError(e, [secret])
}

export function createAnthropicAdapter(o: AnthropicAdapterOptions): ProviderAdapter {
  const client = new Anthropic({
    // Placeholder only: boundaryFetch replaces the Authorization header after the origin check.
    apiKey: 'apex-boundary-placeholder',
    baseURL: o.baseUrl,
    dangerouslyAllowBrowser: true,
    maxRetries: 1,
    timeout: o.timeoutMs ?? 120_000,
    fetch: boundaryFetch({
      origin: o.origin,
      secret: o.secret,
      workspaceId: o.mode === 'direct' ? o.workspaceId : null,
      fetchImpl: o.fetchImpl,
    }),
    openTelemetry: false,
    logLevel: 'off',
  })

  return {
    provider: 'anthropic',
    mode: o.mode,
    capabilities: ANTHROPIC_CAPABILITIES,

    async send<T>(req: AdapterRequest<T>): Promise<AdapterResult<T>> {
      const secret = o.secret() // fails fast (locked / wrong origin) before any network work
      const format = req.schema ? betaZodOutputFormat(req.schema) : null
      const outputConfig = {
        ...(req.effort && EFFORT_MODELS.test(req.model) ? { effort: req.effort } : {}),
        // Schema only (no SDK auto-parse): the reply is parsed and validated by parseStructured.
        ...(format ? { format: { type: 'json_schema' as const, schema: format.schema } } : {}),
      }
      let billed: Billed | null = null
      try {
        const stream = client.beta.messages.stream(
          {
            model: req.model,
            max_tokens: req.maxOutputTokens,
            system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
            messages: toAnthropicMessages(req.messages),
            ...(req.tools?.length
              ? {
                  tools: req.tools.map((t): ToolParam => ({
                    name: t.name,
                    description: t.description,
                    input_schema: t.inputSchema as ToolParam['input_schema'],
                    // Inputs stream as generated; APEX validates every input itself.
                    eager_input_streaming: true,
                  })),
                }
              : {}),
            ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
            ...(o.fallbacks
              ? { betas: [REFUSAL_FALLBACK_BETA], fallbacks: 'default' as const }
              : {}),
          },
          { signal: req.signal },
        )
        stream.on('streamEvent', (_event, soFar) => {
          billed = { usage: usageOf(soFar.usage), model: soFar.model, complete: false }
        })
        if (req.onText) stream.on('text', (delta) => req.onText?.(delta))
        const msg = await stream.finalMessage()
        billed = { usage: usageOf(msg.usage), model: msg.model, complete: true }
        const texts = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : []))
        const toolCalls: ToolCall[] = msg.content.flatMap((b) =>
          b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [],
        )
        if (msg.stop_reason === 'refusal')
          throw new AiError('refusal', { detail: msg.stop_details?.explanation ?? null })
        // The reply never took the required form, so nothing in it counts. (The SDK's types lack this ending.)
        if ((msg.stop_reason as string) === 'schema_enforcement_failed')
          throw new AiError('malformed', { detail: 'The reply never took the required form.' })
        // A cut-off turn never runs its tools or yields a structured answer.
        if ((format || toolCalls.length) && msg.stop_reason === 'max_tokens')
          throw new AiError('truncated')
        const wantsTools = toolCalls.length > 0 && msg.stop_reason === 'tool_use'
        return {
          text: texts.join(''),
          // An earlier block can hold unfinished JSON; the last one is the answer.
          parsed: req.schema && !wantsTools ? parseStructured(texts.at(-1) ?? '', req.schema) : null,
          usage: usageOf(msg.usage),
          model: msg.model,
          stopReason: msg.stop_reason,
          fallbackUsed: msg.content.some((b) => b.type === 'fallback'),
          requestId: msg.id,
          toolCalls: wantsTools ? toolCalls : [],
          raw: msg.content,
        }
      } catch (e) {
        throw Object.assign(toAiError(e, secret, o.mode), { billed })
      }
    },

    async listModels(signal?: AbortSignal) {
      const secret = o.secret()
      try {
        const page = await client.models.list({ limit: 100 }, { signal })
        return page.data.map((m) => ({
          id: m.id,
          name: m.display_name,
          maxOutputTokens: m.max_tokens ?? null,
          contextTokens: m.max_input_tokens ?? null,
          vision: m.capabilities?.image_input?.supported ?? null,
          effort: m.capabilities?.effort
            ? m.capabilities.effort.low.supported || m.capabilities.effort.high.supported
            : null,
        }))
      } catch (e) {
        throw toAiError(e, secret, o.mode)
      }
    },
  }
}
