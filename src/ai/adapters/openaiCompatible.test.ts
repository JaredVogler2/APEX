import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AiError } from '../errors'
import { readSse } from '../sse'
import { fakeFetch, jsonResponse, streamResponse } from '../testing'
import { createOpenAiCompatibleAdapter } from './openaiCompatible'

const TOKEN = 'apex_client_' + 'o'.repeat(24)
const basic = {
  model: 'llama3.1:8b',
  system: 'sys',
  messages: [{ role: 'user' as const, content: 'Hi' }],
  maxOutputTokens: 200,
}

function chunk(obj: unknown): string {
  return `data: ${JSON.stringify(obj)}\n\n`
}
const delta = (content: string, finish: string | null = null) =>
  chunk({ choices: [{ delta: { content }, finish_reason: finish }] })

function local(fetchImpl: typeof fetch, secret: () => string | null = () => null) {
  return createOpenAiCompatibleAdapter({
    mode: 'loopback',
    baseUrl: 'http://localhost:11434/v1',
    origin: 'http://localhost:11434',
    secret,
    fetchImpl,
    retryDelayMs: 0,
  })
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

describe('SSE reader', () => {
  it('handles chunk boundaries inside lines and multi-byte characters, CRLF, comments, multi-line data', async () => {
    const bytes = new TextEncoder().encode(
      ': hi\r\ndata: {"a":"é"}\r\n\r\nevent: x\ndata: line1\ndata: line2\n\n',
    )
    const pieces = [bytes.slice(0, 7), bytes.slice(7, 15), bytes.slice(15, 16), bytes.slice(16)]
    const got: [string, string][] = []
    await readSse(streamResponse(pieces).body!, (d, e) => {
      got.push([e, d])
    })
    expect(got).toEqual([
      ['message', '{"a":"é"}'],
      ['x', 'line1\nline2'],
    ])
  })
})

describe('OpenAI-compatible adapter (gateway / local model)', () => {
  it('streams deltas and usage from a local server; no credential header when none is set', async () => {
    const body =
      delta('Hel') +
      delta('lo') +
      chunk({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
      chunk({ choices: [], usage: { prompt_tokens: 20, completion_tokens: 3 } }) +
      'data: [DONE]\n\n'
    // Split mid-JSON to exercise buffering.
    const f = fakeFetch(() =>
      streamResponse([body.slice(0, 13), body.slice(13, 50), body.slice(50)]),
    )
    const seen: string[] = []
    const res = await local(f.fn).send({ ...basic, onText: (d) => seen.push(d) })
    expect(res.text).toBe('Hello')
    expect(seen.join('')).toBe('Hello')
    expect(res.usage).toEqual({
      inputTokens: 20,
      outputTokens: 3,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    })
    const c = f.calls[0]!
    expect(c.url).toBe('http://localhost:11434/v1/chat/completions')
    expect(c.headers.get('authorization')).toBeNull()
    expect(c.body).toMatchObject({
      model: 'llama3.1:8b',
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: 200,
    })
    expect(c.init).toMatchObject({ redirect: 'error', credentials: 'omit' })
  })

  it('gateway: sends the scoped token as a bearer credential', async () => {
    const f = fakeFetch(() => streamResponse([delta('ok', 'stop'), 'data: [DONE]\n\n']))
    const a = createOpenAiCompatibleAdapter({
      mode: 'gateway',
      baseUrl: 'https://ai.example.org/v1',
      origin: 'https://ai.example.org',
      secret: () => TOKEN,
      fetchImpl: f.fn,
    })
    await a.send(basic)
    expect(f.calls[0]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
  })

  it('structured output: asks for a JSON schema and validates the reply locally', async () => {
    const schema = z.object({ ok: z.boolean() })
    const f = fakeFetch(() =>
      streamResponse([delta('```json\n{"ok":'), delta('true}\n```', 'stop'), 'data: [DONE]\n\n']),
    )
    const res = await local(f.fn).send({ ...basic, schema })
    expect(res.parsed).toEqual({ ok: true })
    expect(f.calls[0]!.body).toMatchObject({ response_format: { type: 'json_schema' } })
    const bad = fakeFetch(() => streamResponse([delta('{"ok":"yes"}', 'stop'), 'data: [DONE]\n\n']))
    expect((await failure(local(bad.fn).send({ ...basic, schema }))).kind).toBe('malformed')
    // An unreadable or cut-off reply still says what was billed.
    const counted = (finish: string) => fakeFetch(() => streamResponse([delta('{"ok":', finish), chunk({ model: 'served', choices: [], usage: { prompt_tokens: 20, completion_tokens: 900 } }), 'data: [DONE]\n\n']))
    for (const finish of ['stop', 'length', 'content_filter'])
      expect((await failure(local(counted(finish).fn).send({ ...basic, schema }))).billed).toEqual({ usage: { inputTokens: 20, outputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0 }, model: 'served', complete: true })
  })

  it('malformed chunks and early ends are errors, never partial "successes"', async () => {
    const garbage = fakeFetch(() => streamResponse([delta('a'), 'data: {oops\n\n']))
    expect((await failure(local(garbage.fn).send(basic))).kind).toBe('malformed')
    const early = fakeFetch(() => streamResponse([delta('partial')]))
    expect((await failure(local(early.fn).send(basic))).kind).toBe('truncated')
    const filtered = fakeFetch(() =>
      streamResponse([delta('', 'content_filter'), 'data: [DONE]\n\n']),
    )
    expect((await failure(local(filtered.fn).send(basic))).kind).toBe('refusal')
  })

  it('maps HTTP errors and scrubs echoed credentials', async () => {
    const auth = fakeFetch(() => jsonResponse(401, { error: { message: `bad token ${TOKEN}` } }))
    const e = await failure(local(auth.fn, () => TOKEN).send(basic))
    expect(e.kind).toBe('auth')
    expect(e.message).not.toContain(TOKEN)
    const quota = fakeFetch(() =>
      jsonResponse(429, { error: { message: 'quota', code: 'insufficient_quota' } }),
    )
    expect((await failure(local(quota.fn).send(basic))).kind).toBe('spend-cap')
  })

  it('retries once on a 5xx, then succeeds; never more than one retry', async () => {
    const ok = fakeFetch((_u, _i, n) =>
      n === 1
        ? jsonResponse(502, { error: 'bad gateway' })
        : streamResponse([delta('ok', 'stop'), 'data: [DONE]\n\n']),
    )
    expect((await local(ok.fn).send(basic)).text).toBe('ok')
    expect(ok.calls).toHaveLength(2)
    const down = fakeFetch(() => jsonResponse(503, { error: 'down' }))
    expect((await failure(local(down.fn).send(basic))).kind).toBe('overloaded')
    expect(down.calls).toHaveLength(2)
  })

  it('network failure (e.g. CORS) is reported after one retry to the same origin', async () => {
    const f = fakeFetch(() => {
      throw new TypeError('Failed to fetch')
    })
    expect((await failure(local(f.fn).send(basic))).kind).toBe('network')
    expect(f.calls).toHaveLength(2)
    expect(f.calls.every((c) => c.url.startsWith('http://localhost:11434/'))).toBe(true)
  })

  it('stops cleanly when aborted mid-stream', async () => {
    const ac = new AbortController()
    const f = fakeFetch((_u, init) =>
      streamResponse([delta('par')], { hold: true, signal: init.signal }),
    )
    const p = local(f.fn).send({ ...basic, signal: ac.signal, onText: () => ac.abort() })
    expect((await failure(p)).kind).toBe('aborted')
  })

  it('lists models', async () => {
    const f = fakeFetch(() =>
      jsonResponse(200, { data: [{ id: 'llama3.1:8b' }, { id: 'qwen3:14b' }] }),
    )
    expect((await local(f.fn).listModels()).map((m) => m.id)).toEqual(['llama3.1:8b', 'qwen3:14b'])
    expect(f.calls[0]!.url).toBe('http://localhost:11434/v1/models')
  })
})
