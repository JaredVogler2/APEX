/** Test helpers for AI transport tests (fake fetch + SSE responses). Not imported by app code. */

export interface CapturedCall {
  url: string
  init: RequestInit
  headers: Headers
  body: Record<string, unknown> | null
}

export function fakeFetch(
  handler: (url: string, init: RequestInit, n: number) => Response | Promise<Response>,
): {
  fn: typeof fetch
  calls: CapturedCall[]
} {
  const calls: CapturedCall[] = []
  const fn = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const i = init ?? {}
    calls.push({
      url,
      init: i,
      headers: new Headers(i.headers),
      body: typeof i.body === 'string' ? (JSON.parse(i.body) as Record<string, unknown>) : null,
    })
    return handler(url, i, calls.length)
  }
  return { fn: fn as typeof fetch, calls }
}

/** A streaming Response that emits the given chunks; `hold` keeps the stream open until aborted. */
export function streamResponse(
  chunks: (string | Uint8Array)[],
  init: ResponseInit & { hold?: boolean; signal?: AbortSignal | null } = {},
): Response {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(typeof ch === 'string' ? enc.encode(ch) : ch)
      if (!init.hold) c.close()
      else
        init.signal?.addEventListener('abort', () => {
          c.error(new DOMException('The operation was aborted.', 'AbortError'))
        })
    },
  })
  return new Response(body, {
    status: init.status ?? 200,
    headers: {
      'content-type': 'text/event-stream',
      ...(init.headers as Record<string, string> | undefined),
    },
  })
}

export function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

/** A complete Anthropic Messages stream for `text`. */
export function anthropicEvents(
  text: string,
  opts: { stop?: string; model?: string; input?: number; output?: number; parts?: number } = {},
): string[] {
  const model = opts.model ?? 'claude-opus-5-5'
  const parts = Math.max(1, opts.parts ?? 3)
  const size = Math.ceil(text.length / parts) || 1
  const deltas: string[] = []
  for (let i = 0; i < text.length; i += size)
    deltas.push(
      sseEvent('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: text.slice(i, i + size) },
      }),
    )
  return [
    sseEvent('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: opts.input ?? 42,
          output_tokens: 1,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
        },
      },
    }),
    sseEvent('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    }),
    ...deltas,
    sseEvent('content_block_stop', { type: 'content_block_stop', index: 0 }),
    sseEvent('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: opts.stop ?? 'end_turn', stop_sequence: null },
      usage: { output_tokens: opts.output ?? 7 },
    }),
    sseEvent('message_stop', { type: 'message_stop' }),
  ]
}

export function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}
