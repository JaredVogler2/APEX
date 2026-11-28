/**
 * Deterministic in-memory adapter for tests: no network. Streams a scripted reply in chunks,
 * honours abort signals, validates structured output exactly like the real adapters and records
 * every request so tests can assert what would have been sent.
 */
import { estimateTokens } from '../budget'
import { AiError } from '../errors'
import { parseStructured } from '../structured'
import type {
  AdapterRequest,
  AdapterResult,
  Capabilities,
  ModelOption,
  ProviderAdapter,
} from '../types'

export interface MockOptions {
  reply?: (req: AdapterRequest<unknown>) => string | AiError
  chunkSize?: number
  /** Called between chunks; tests use it to abort mid-stream. */
  onChunk?: (index: number) => void
  models?: ModelOption[]
  capabilities?: Partial<Capabilities>
  servedModel?: string
}

export function createMockAdapter(opts: MockOptions = {}): ProviderAdapter & {
  calls: AdapterRequest<unknown>[]
} {
  const calls: AdapterRequest<unknown>[] = []
  return {
    provider: 'anthropic',
    mode: 'gateway',
    calls,
    capabilities: {
      streaming: true,
      structuredOutput: 'native',
      toolCalls: false,
      vision: false,
      modelList: true,
      usage: true,
      effort: true,
      refusalFallback: false,
      ...opts.capabilities,
    },
    async send<T>(req: AdapterRequest<T>): Promise<AdapterResult<T>> {
      calls.push(req as AdapterRequest<unknown>)
      const out = opts.reply ? opts.reply(req as AdapterRequest<unknown>) : 'OK'
      if (out instanceof AiError) throw out
      const size = opts.chunkSize ?? 8
      for (let i = 0, n = 0; i < out.length; i += size, n++) {
        if (req.signal?.aborted) throw new AiError('aborted')
        opts.onChunk?.(n)
        if (req.signal?.aborted) throw new AiError('aborted')
        req.onText?.(out.slice(i, i + size))
        await Promise.resolve()
      }
      return {
        text: out,
        parsed: req.schema ? parseStructured(out, req.schema) : null,
        usage: {
          inputTokens: estimateTokens(req.system + req.messages.map((m) => m.content).join('')),
          outputTokens: estimateTokens(out),
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
        model: opts.servedModel ?? req.model,
        stopReason: 'end_turn',
        fallbackUsed: false,
        requestId: null,
      }
    },
    async listModels() {
      return opts.models ?? []
    },
  }
}
