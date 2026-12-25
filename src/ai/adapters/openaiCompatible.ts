/**
 * OpenAI-compatible Chat Completions adapter for a user-operated gateway or an explicitly
 * configured local model server (e.g. Ollama, LM Studio, llama.cpp). Never used against
 * api.openai.com from the browser: OpenAI documents that secret keys must not be exposed in
 * client-side code, so origins.ts refuses OpenAI hosts. Plain fetch: there is no official
 * browser SDK contract for arbitrary compatible servers, and keeping the request explicit makes
 * the capability differences visible (structured output is best-effort and validated locally).
 */
import { z } from 'zod'
import { boundaryFetch } from '../boundary'
import { AiError, asAiError, scrub, type AiErrorKind } from '../errors'
import { readSse } from '../sse'
import { parseStructured } from '../structured'
import { OPENAI_COMPATIBLE_CAPABILITIES } from '../capabilities'
import { messageText } from '../messages'
import type { AdapterRequest, AdapterResult, AiUsage, ProviderAdapter } from '../types'

export { OPENAI_COMPATIBLE_CAPABILITIES }

export interface OpenAiCompatibleOptions {
  mode: 'gateway' | 'loopback'
  /** Base URL including the API version path, e.g. http://localhost:11434/v1 */
  baseUrl: string
  origin: string
  secret: () => string | null
  fetchImpl?: typeof fetch
  timeoutMs?: number
  /** Request provider-side JSON-schema output when a schema is given (validated locally either way). */
  jsonSchema?: boolean
  /** Delay before the single retry (tests use 0). */
  retryDelayMs?: number
}

const ChunkSchema = z.object({
  choices: z
    .array(
      z.object({
        delta: z.object({ content: z.string().nullish() }).partial().nullish(),
        finish_reason: z.string().nullish(),
      }),
    )
    .optional(),
  usage: z
    .object({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
      prompt_tokens_details: z.object({ cached_tokens: z.number().optional() }).nullish(),
    })
    .nullish(),
  model: z.string().optional(),
  error: z.object({ message: z.string().optional() }).nullish(),
})

const HTTP_KIND: Record<number, AiErrorKind> = {
  400: 'bad-request',
  401: 'auth',
  402: 'spend-cap',
  403: 'permission',
  404: 'not-found',
  408: 'timeout',
  413: 'too-large',
  422: 'bad-request',
  429: 'rate-limit',
  503: 'overloaded',
}

async function httpError(res: Response, secret: string | null): Promise<AiError> {
  let detail: string | null = null
  try {
    const text = await res.text()
    try {
      const j = JSON.parse(text) as { error?: { message?: string; code?: string } | string }
      detail = typeof j.error === 'string' ? j.error : (j.error?.message ?? null)
      if (
        res.status === 429 &&
        typeof j.error === 'object' &&
        j.error?.code === 'insufficient_quota'
      )
        return new AiError('spend-cap', { detail, status: 429, secrets: [secret] })
    } catch {
      detail = text.slice(0, 200) || null
    }
  } catch {
    /* body unreadable */
  }
  const kind = HTTP_KIND[res.status] ?? (res.status >= 500 ? 'server' : 'unknown')
  const retryAfter = Number(res.headers.get('retry-after'))
  return new AiError(kind, {
    detail,
    status: res.status,
    secrets: [secret],
    retryAfterSec: Number.isFinite(retryAfter) ? retryAfter : null,
  })
}

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const t = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([signal, t]) : t
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function createOpenAiCompatibleAdapter(o: OpenAiCompatibleOptions): ProviderAdapter {
  const f = boundaryFetch({ origin: o.origin, secret: o.secret, fetchImpl: o.fetchImpl })
  const timeout = o.timeoutMs ?? 120_000
  const retryDelay = o.retryDelayMs ?? 800

  function mapAbort(e: unknown, userSignal?: AbortSignal): AiError {
    if (userSignal?.aborted) return new AiError('aborted')
    if (e instanceof DOMException && e.name === 'TimeoutError') return new AiError('timeout')
    if (e instanceof DOMException && e.name === 'AbortError') return new AiError('aborted')
    return asAiError(e, [o.secret()])
  }

  return {
    provider: 'openai-compatible',
    mode: o.mode,
    capabilities: OPENAI_COMPATIBLE_CAPABILITIES,

    async send<T>(req: AdapterRequest<T>): Promise<AdapterResult<T>> {
      const secret = o.secret()
      const schemaJson = req.schema ? z.toJSONSchema(req.schema) : null
      const system = schemaJson
        ? `${req.system}\n\nReply with only a JSON object matching this JSON Schema, no prose:\n${JSON.stringify(schemaJson)}`
        : req.system
      const body = {
        model: req.model,
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: req.maxOutputTokens,
        // No native tool use here: tool calls and results travel as text (structured fallback).
        messages: [
          { role: 'system', content: system },
          ...req.messages.map((m) => ({ role: m.role, content: messageText(m) })),
        ],
        ...(schemaJson && o.jsonSchema !== false
          ? {
              response_format: {
                type: 'json_schema',
                json_schema: { name: 'apex_output', schema: schemaJson },
              },
            }
          : {}),
      }
      const signal = withTimeout(req.signal, timeout)
      let res: Response | null = null
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          res = await f(`${o.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
            body: JSON.stringify(body),
            signal,
          })
        } catch (e) {
          if (e instanceof AiError) throw e
          if (signal.aborted || attempt === 1) throw mapAbort(e, req.signal)
          await sleep(retryDelay)
          continue
        }
        if ((res.status === 429 || res.status >= 500) && attempt === 0) {
          const ra = Number(res.headers.get('retry-after'))
          await res.body?.cancel()
          await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 8) * 1000 : retryDelay)
          continue
        }
        break
      }
      if (!res) throw new AiError('network')
      if (!res.ok) throw await httpError(res, secret)
      if (!res.body) throw new AiError('malformed', { detail: 'Empty response.' })

      let text = ''
      let finish: string | null = null
      let done = false
      let usage: AiUsage | null = null
      let model = req.model
      try {
        await readSse(
          res.body,
          (data) => {
            if (data === '[DONE]') {
              done = true
              return 'stop'
            }
            let json: unknown
            try {
              json = JSON.parse(data)
            } catch {
              throw new AiError('malformed', {
                detail: 'The stream contained an unreadable chunk.',
              })
            }
            const c = ChunkSchema.safeParse(json)
            if (!c.success) throw new AiError('malformed', { detail: 'Unexpected stream format.' })
            if (c.data.error)
              throw new AiError('server', {
                detail: c.data.error.message ?? null,
                secrets: [secret],
              })
            if (c.data.model) model = c.data.model
            for (const choice of c.data.choices ?? []) {
              const delta = choice.delta?.content
              if (delta) {
                text += delta
                req.onText?.(delta)
              }
              if (choice.finish_reason) finish = choice.finish_reason
            }
            if (c.data.usage) {
              const cached = c.data.usage.prompt_tokens_details?.cached_tokens ?? 0
              usage = {
                inputTokens: Math.max(0, (c.data.usage.prompt_tokens ?? 0) - cached),
                outputTokens: c.data.usage.completion_tokens ?? 0,
                cacheReadTokens: cached,
                cacheWriteTokens: 0,
              }
            }
            return undefined
          },
          signal,
        )
      } catch (e) {
        if (e instanceof AiError) throw e
        throw mapAbort(e, req.signal)
      }
      let parsed: T | null = null
      try {
        if (!done && !finish) throw new AiError('truncated', { detail: 'The stream ended early.' })
        if (finish === 'content_filter') throw new AiError('refusal')
        if (req.schema && finish === 'length') throw new AiError('truncated')
        if (req.schema) parsed = parseStructured(text, req.schema)
      } catch (e) {
        throw Object.assign(e as AiError, { billed: usage && { usage, model, complete: true } })
      }
      return {
        text,
        parsed,
        usage,
        model,
        stopReason: finish,
        fallbackUsed: false,
        requestId: null,
        toolCalls: [],
        raw: null,
      }
    },

    async listModels(signal?: AbortSignal) {
      const secret = o.secret()
      let res: Response
      try {
        res = await f(`${o.baseUrl}/models`, { method: 'GET', signal: withTimeout(signal, 20_000) })
      } catch (e) {
        if (e instanceof AiError) throw e
        throw mapAbort(e, signal)
      }
      if (!res.ok) throw await httpError(res, secret)
      const j = (await res.json().catch(() => null)) as { data?: { id?: unknown }[] } | null
      const ids = (j?.data ?? [])
        .map((m) => m.id)
        .filter((id): id is string => typeof id === 'string')
      return ids.map((id) => ({
        id: scrub(id),
        name: id,
        maxOutputTokens: null,
        contextTokens: null,
        vision: null,
        effort: null,
      }))
    },
  }
}
