import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AiError } from '../errors'
import { anthropicEvents, fakeFetch, jsonResponse, sseEvent, streamResponse } from '../testing'
import { createAnthropicAdapter, REFUSAL_FALLBACK_BETA } from './anthropic'

const KEY = ['sk', 'ant', 'api03', 'UNITTEST'.repeat(5)].join('-')
const TOKEN = 'apex_client_' + 'g'.repeat(24)
const API = 'https://api.anthropic.com'
const WORKSPACE = 'wrkspc_' + 'A'.repeat(24)

function direct(fetchImpl: typeof fetch, secret = () => KEY, workspaceId?: string) {
  return createAnthropicAdapter({
    mode: 'direct',
    baseUrl: API,
    origin: API,
    secret,
    workspaceId,
    fallbacks: true,
    fetchImpl,
  })
}

const basic = {
  model: 'claude-opus-5-5',
  system: 'sys',
  messages: [{ role: 'user' as const, content: 'Hi' }],
  maxOutputTokens: 256,
}

async function failure(p: Promise<unknown>): Promise<AiError> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(AiError)
    return e as AiError
  }
  throw new Error('expected a failure')
}

describe('Anthropic adapter (official SDK through the APEX boundary)', () => {
  it('direct: streams text and usage; the credential is attached only at the boundary', async () => {
    const f = fakeFetch(() =>
      streamResponse(anthropicEvents('Hello there', { input: 30, output: 5 })),
    )
    const deltas: string[] = []
    const res = await direct(f.fn).send({ ...basic, effort: 'low', onText: (d) => deltas.push(d) })
    expect(res.text).toBe('Hello there')
    expect(deltas.join('')).toBe('Hello there')
    expect(res.usage).toEqual({
      inputTokens: 30,
      outputTokens: 5,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    })
    expect(res.model).toBe('claude-opus-5-5')

    expect(f.calls).toHaveLength(1)
    const c = f.calls[0]!
    expect(c.url).toBe(`${API}/v1/messages`)
    expect(c.headers.get('authorization')).toBe(`Bearer ${KEY}`)
    expect(c.headers.get('anthropic-workspace-id')).toBeNull()
    expect(c.headers.get('anthropic-dangerous-direct-browser-access')).toBe('true')
    expect(c.headers.get('anthropic-version')).toBeTruthy()
    expect(c.headers.get('anthropic-beta')).toContain(REFUSAL_FALLBACK_BETA)
    expect(c.headers.get('x-api-key')).toBeNull()
    expect(c.headers.get('user-agent')).toBeNull()
    expect([...c.headers.keys()].filter((k) => k.startsWith('x-stainless'))).toEqual([])
    expect(c.init).toMatchObject({
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
    expect(c.body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 256,
      stream: true,
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: [{ type: 'text', text: 'sys', cache_control: { type: 'ephemeral' } }],
    })
    // The SDK never saw the real credential: it is not in the body either.
    expect(JSON.stringify(c.body)).not.toContain(KEY)
  })

  it('gateway: posts to the gateway path with the scoped client token', async () => {
    const f = fakeFetch(() => streamResponse(anthropicEvents('ok')))
    const a = createAnthropicAdapter({
      mode: 'gateway',
      baseUrl: 'https://ai.example.org/apex',
      origin: 'https://ai.example.org',
      secret: () => TOKEN,
      workspaceId: WORKSPACE,
      fallbacks: false,
      fetchImpl: f.fn,
    })
    await a.send(basic)
    expect(f.calls[0]!.url).toBe('https://ai.example.org/apex/v1/messages')
    expect(f.calls[0]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
    expect(f.calls[0]!.headers.get('anthropic-workspace-id')).toBeNull()
    expect(f.calls[0]!.body).not.toHaveProperty('fallbacks')
  })

  it('structured output: sends a JSON schema and returns validated data only', async () => {
    const schema = z.object({ title: z.string(), sets: z.number().int() })
    const good = fakeFetch(() => streamResponse(anthropicEvents('{"title":"Bench","sets":3}')))
    const res = await direct(good.fn).send({ ...basic, schema })
    expect(res.parsed).toEqual({ title: 'Bench', sets: 3 })
    expect(good.calls[0]!.body).toMatchObject({
      output_config: { format: { type: 'json_schema' } },
    })

    const notJson = fakeFetch(() => streamResponse(anthropicEvents('Sure! Here is the plan')))
    expect((await failure(direct(notJson.fn).send({ ...basic, schema }))).kind).toBe('malformed')
    const wrongShape = fakeFetch(() =>
      streamResponse(anthropicEvents('{"title":"Bench","sets":"three"}')),
    )
    const e = await failure(direct(wrongShape.fn).send({ ...basic, schema }))
    expect(e.kind).toBe('malformed')
    expect(e.detail).toContain('sets')
    const cut = fakeFetch(() =>
      streamResponse(anthropicEvents('{"title":"Be', { stop: 'max_tokens' })),
    )
    expect((await failure(direct(cut.fn).send({ ...basic, schema }))).kind).toBe('truncated')
  })

  it('a reply that ends badly still says what was billed', async () => {
    const schema = z.object({ title: z.string() })
    const billed = async (events: string[], req: Parameters<ReturnType<typeof direct>['send']>[0] = { ...basic, schema }) => (await failure(direct(fakeFetch(() => streamResponse(events)).fn).send(req))).billed
    const usage = (inputTokens: number, outputTokens: number) => ({ inputTokens, outputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 })
    // Cut off while it was still reasoning: no text at all, and the whole allowance billed.
    expect(await billed(anthropicEvents('', { stop: 'max_tokens', input: 9000, output: 8000 }))).toEqual({ usage: usage(9000, 8000), model: 'claude-opus-5-5', complete: true })
    expect(await billed(anthropicEvents('Sure!', { input: 900, output: 700 }))).toMatchObject({ usage: usage(900, 700), complete: true })
    expect(await billed(anthropicEvents('No.', { stop: 'refusal', input: 900, output: 60 }))).toMatchObject({ usage: usage(900, 60), complete: true })
    // The connection drops after the first words: the input is known, the rest isn't.
    expect(await billed(anthropicEvents('{"title":"Be', { input: 900 }).slice(0, 3))).toMatchObject({ usage: usage(900, 1), complete: false })
  })

  it('structured output: the last text block is the answer', async () => {
    const schema = z.object({ title: z.string() })
    const block = (index: number, text: string) => [
      sseEvent('content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }),
      sseEvent('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text } }),
      sseEvent('content_block_stop', { type: 'content_block_stop', index }),
    ]
    const [start, ...rest] = anthropicEvents('')
    const f = fakeFetch(() => streamResponse([start!, ...block(0, '{"title":"Be'), ...block(1, '{"title":"Bench"}'), ...rest.slice(-2)]))
    expect((await direct(f.fn).send({ ...basic, schema })).parsed).toEqual({ title: 'Bench' })
  })

  it('structured output: a reply that never took the required form is not used', async () => {
    const schema = z.object({ title: z.string() })
    const f = fakeFetch(() => streamResponse(anthropicEvents('{"title":"Bench"}', { stop: 'schema_enforcement_failed' })))
    expect((await failure(direct(f.fn).send({ ...basic, schema }))).kind).toBe('malformed')
  })

  it('a declined request surfaces as a refusal', async () => {
    const f = fakeFetch(() => streamResponse(anthropicEvents('', { stop: 'refusal' })))
    expect((await failure(direct(f.fn).send(basic))).kind).toBe('refusal')
  })

  it('401: credential rejected, and the key never appears in the error even if echoed', async () => {
    const f = fakeFetch(() =>
      jsonResponse(401, {
        type: 'error',
        error: { type: 'authentication_error', message: `invalid key ${KEY}` },
      }),
    )
    const e = await failure(direct(f.fn).send(basic))
    expect(e.kind).toBe('auth')
    expect(e.message).not.toContain(KEY)
    expect(e.detail).toContain('[redacted]')
  })

  it.each([
    [
      400,
      'invalid_request_error',
      'This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header with the ID of the workspace to use.',
    ],
    [400, 'invalid_request_error', 'anthropic-workspace-id header must be a valid workspace ID.'],
    [404, 'not_found_error', `Workspace \`${WORKSPACE}\` not found.`],
  ] as const)(
    'guides users to Workspace settings for a %s workspace error',
    async (status, type, message) => {
      const f = fakeFetch(() => jsonResponse(status, { type: 'error', error: { type, message } }))
      const e = await failure(direct(f.fn).send(basic))
      expect(e).toMatchObject({ kind: 'workspace', status, detail: message })
      expect(e.hint).toContain('Connection → Workspace settings')
    },
  )

  it('explains when an Anthropic organization blocks direct browser access', async () => {
    const f = fakeFetch(() =>
      jsonResponse(401, {
        type: 'error',
        error: {
          type: 'authentication_error',
          message: 'CORS requests are not allowed for this Organization',
        },
      }),
    )
    const e = await failure(direct(f.fn).send(basic))
    expect(e.kind).toBe('auth')
    expect(e.hint).toContain('Your Anthropic organization blocks direct browser access.')
  })

  it('429 that waiting will not fix is a spend cap (no retry)', async () => {
    const f = fakeFetch(() =>
      jsonResponse(
        429,
        { type: 'error', error: { type: 'rate_limit_error', message: 'monthly limit' } },
        { 'x-should-retry': 'false' },
      ),
    )
    expect((await failure(direct(f.fn).send(basic))).kind).toBe('spend-cap')
    expect(f.calls).toHaveLength(1)
  })

  it('429 is retried once (bounded), then reported', async () => {
    const f = fakeFetch(() =>
      jsonResponse(
        429,
        { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } },
        { 'retry-after-ms': '1' },
      ),
    )
    expect((await failure(direct(f.fn).send(basic))).kind).toBe('rate-limit')
    expect(f.calls).toHaveLength(2)
  })

  it('network/CORS failure: reported, retried once to the same origin only, never elsewhere', async () => {
    const f = fakeFetch(() => {
      throw new TypeError('Failed to fetch')
    })
    const e = await failure(direct(f.fn).send(basic))
    expect(e.kind).toBe('network')
    expect(f.calls.length).toBeLessThanOrEqual(2)
    expect(f.calls.every((c) => c.url.startsWith(API))).toBe(true)
  })

  it('a request to any other origin is refused before it is sent', async () => {
    const f = fakeFetch(() => streamResponse(anthropicEvents('nope')))
    const a = createAnthropicAdapter({
      mode: 'direct',
      baseUrl: 'https://evil.example',
      origin: API,
      secret: () => KEY,
      workspaceId: WORKSPACE,
      fallbacks: false,
      fetchImpl: f.fn,
    })
    expect((await failure(a.send(basic))).kind).toBe('origin')
    expect(f.calls).toHaveLength(0)
  })

  it('a locked credential fails before any network work', async () => {
    const f = fakeFetch(() => streamResponse(anthropicEvents('nope')))
    const a = direct(f.fn, () => {
      throw new AiError('locked')
    })
    expect((await failure(a.send(basic))).kind).toBe('locked')
    expect(f.calls).toHaveLength(0)
  })

  it('aborting mid-stream stops cleanly', async () => {
    const ac = new AbortController()
    const events = anthropicEvents('partial reply that never finishes', { parts: 4 })
    const f = fakeFetch((_u, init) =>
      streamResponse(events.slice(0, 3), { hold: true, signal: init.signal }),
    )
    const got: string[] = []
    const p = direct(f.fn).send({
      ...basic,
      signal: ac.signal,
      onText: (d) => {
        got.push(d)
        ac.abort()
      },
    })
    expect((await failure(p)).kind).toBe('aborted')
    expect(got.length).toBeGreaterThan(0)
  })

  it('a malformed stream is reported, not trusted', async () => {
    const f = fakeFetch(() =>
      streamResponse([anthropicEvents('x')[0]!, 'event: content_block_delta\ndata: {not json\n\n']),
    )
    const e = await failure(direct(f.fn).send(basic))
    expect(['malformed', 'unknown']).toContain(e.kind)
  })

  it('a stream that ends early is an error', async () => {
    const events = anthropicEvents('cut off')
    const f = fakeFetch(() => streamResponse(events.slice(0, 3)))
    const e = await failure(direct(f.fn).send(basic))
    expect(['malformed', 'network', 'truncated']).toContain(e.kind)
  })

  it('routes messages and model listing to the configured Anthropic workspace', async () => {
    const f = fakeFetch((url) =>
      url.startsWith(`${API}/v1/messages`)
        ? streamResponse(anthropicEvents('ok'))
        : jsonResponse(200, {
            data: [
              {
                type: 'model',
                id: 'claude-opus-5-5',
                display_name: 'Claude Opus 5.5',
                created_at: '2026-10-01T00:00:00Z',
                max_tokens: 128000,
                max_input_tokens: 1000000,
                capabilities: null,
              },
            ],
            has_more: false,
            first_id: 'claude-opus-5-5',
            last_id: 'claude-opus-5-5',
          }),
    )
    const adapter = direct(f.fn, () => KEY, WORKSPACE)
    await adapter.send(basic)
    const models = await adapter.listModels()
    expect(models[0]).toMatchObject({
      id: 'claude-opus-5-5',
      name: 'Claude Opus 5.5',
      maxOutputTokens: 128000,
    })
    expect(new URL(f.calls[0]!.url).pathname).toBe('/v1/messages')
    expect(new URL(f.calls[1]!.url).pathname).toBe('/v1/models')
    for (const call of f.calls) {
      expect(call.headers.get('authorization')).toBe(`Bearer ${KEY}`)
      expect(call.headers.get('anthropic-workspace-id')).toBe(WORKSPACE)
    }
  })

  it('SSE comments and keep-alives are tolerated', async () => {
    const ev = anthropicEvents('fine')
    const f = fakeFetch(() =>
      streamResponse([
        ': keep-alive\n\n',
        ev[0]!,
        sseEvent('ping', { type: 'ping' }),
        ...ev.slice(1),
      ]),
    )
    expect((await direct(f.fn).send(basic)).text).toBe('fine')
  })
})
