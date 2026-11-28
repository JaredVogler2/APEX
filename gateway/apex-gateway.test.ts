import { describe, expect, it } from 'vitest'
// @ts-expect-error -- plain JavaScript module with JSDoc, tested as shipped
import { createGateway, mintToken, verifyToken } from './apex-gateway.mjs'

const ORIGIN = 'https://apex.example.com'
const PROVIDER_KEY = ['sk', 'ant', 'api03', 'GATEWAYTEST'.repeat(4)].join('-')
const SECRET = 'x'.repeat(16) + 'y'.repeat(16) + 'z'.repeat(8)
const env = {
  ANTHROPIC_API_KEY: PROVIDER_KEY,
  APEX_ALLOWED_ORIGIN: ORIGIN,
  APEX_TOKEN_SECRET: SECRET,
  APEX_PATH_PREFIX: '/apex',
  APEX_ALLOWED_MODELS: 'claude-opus-5-5,claude-sonnet-5-5',
  APEX_MAX_OUTPUT_TOKENS: '16000',
}

interface Upstream {
  url: string
  init: RequestInit & { headers: Headers }
}

function gateway(
  reply: (u: string) => Response = () =>
    new Response('event: message_stop\ndata: {}\n\n', {
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'request-id': 'req_1' },
    }),
) {
  const calls: Upstream[] = []
  const g = createGateway(env, {
    fetchImpl: async (u: string, init: Upstream['init']) => {
      calls.push({ url: u, init })
      return reply(u)
    },
  }) as { fetch(r: Request): Promise<Response> }
  return { g, calls }
}

const req = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  new Request(`https://gw.example.org${path}`, {
    ...init,
    headers: { origin: ORIGIN, ...init.headers },
  })

describe('reference gateway', () => {
  it('answers CORS preflight for the APEX origin only', async () => {
    const { g } = gateway()
    const ok = await g.fetch(
      req('/apex/v1/messages', {
        method: 'OPTIONS',
        headers: { 'access-control-request-method': 'POST' },
      }),
    )
    expect(ok.status).toBe(204)
    expect(ok.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(ok.headers.get('access-control-allow-headers')).toContain('authorization')
    expect(ok.headers.get('access-control-allow-headers')).toContain('anthropic-beta')
    const other = await g.fetch(
      new Request('https://gw.example.org/apex/v1/messages', {
        method: 'OPTIONS',
        headers: { origin: 'https://evil.example' },
      }),
    )
    expect(other.status).toBe(403)
    expect(other.headers.get('access-control-allow-origin')).toBeNull()
    const unknown = await g.fetch(
      req('/apex/v1/files', {
        method: 'OPTIONS',
        headers: { 'access-control-request-method': 'POST' },
      }),
    )
    expect(unknown.status).toBe(404)
  })

  it('requires a valid, unexpired client token', async () => {
    const { g, calls } = gateway()
    const none = await g.fetch(req('/apex/v1/messages', { method: 'POST', body: '{}' }))
    expect(none.status).toBe(401)
    expect(none.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    const expired = await mintToken(SECRET, { days: 1, now: Date.now() - 2 * 86400_000 })
    const old = await g.fetch(
      req('/apex/v1/messages', {
        method: 'POST',
        body: '{}',
        headers: { authorization: `Bearer ${expired}` },
      }),
    )
    expect(old.status).toBe(401)
    const forged = (await mintToken(SECRET)).slice(0, -2) + 'AA'
    expect(await verifyToken(SECRET, forged)).toBe(false)
    expect(await verifyToken('w'.repeat(40), await mintToken(SECRET))).toBe(false)
    expect(calls).toHaveLength(0)
  })

  it('forwards an allowed request with the provider key, dropping client credentials and extra headers', async () => {
    const { g, calls } = gateway()
    const token = await mintToken(SECRET, { label: 'phone' })
    const res = await g.fetch(
      req('/apex/v1/messages', {
        method: 'POST',
        body: JSON.stringify({
          model: 'claude-opus-5-5',
          max_tokens: 64,
          stream: true,
          messages: [],
        }),
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'anthropic-version': '2026-10-21',
          'anthropic-beta': 'server-side-fallback-2026-07-01',
          'anthropic-dangerous-direct-browser-access': 'true',
          cookie: 'session=abc',
        },
      }),
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(res.headers.get('request-id')).toBe('req_1')
    expect(await res.text()).toContain('message_stop')
    const up = calls[0]!
    expect(up.url).toBe('https://api.anthropic.com/v1/messages')
    expect(up.init.redirect).toBe('error')
    expect(up.init.headers.get('x-api-key')).toBe(PROVIDER_KEY)
    expect(up.init.headers.get('authorization')).toBeNull()
    expect(up.init.headers.get('cookie')).toBeNull()
    expect(up.init.headers.get('anthropic-dangerous-direct-browser-access')).toBeNull()
    expect(up.init.headers.get('anthropic-beta')).toBe('server-side-fallback-2026-07-01')
  })

  it('enforces model and output limits, body size, routes and query strings', async () => {
    const { g, calls } = gateway()
    const auth = { authorization: `Bearer ${await mintToken(SECRET)}` }
    const post = (body: unknown, path = '/apex/v1/messages') =>
      g.fetch(req(path, { method: 'POST', body: JSON.stringify(body), headers: auth }))
    expect((await post({ model: 'some-other-model', max_tokens: 10 })).status).toBe(400)
    expect((await post({ model: 'claude-opus-5-5', max_tokens: 64000 })).status).toBe(400)
    expect((await post({ model: 'claude-opus-5-5', pad: 'x'.repeat(1_100_000) })).status).toBe(413)
    expect(
      (await g.fetch(req('/apex/v1/files', { method: 'POST', body: '{}', headers: auth }))).status,
    ).toBe(404)
    expect((await g.fetch(req('/apex/v1/models?key=1', { headers: auth }))).status).toBe(400)
    expect(calls).toHaveLength(0)
    expect((await g.fetch(req('/apex/v1/models', { headers: auth }))).status).toBe(200)
    expect(calls).toHaveLength(1)
  })

  it('passes provider errors back readable by the browser, never leaking the provider key', async () => {
    const { g } = gateway(
      () =>
        new Response(
          JSON.stringify({
            type: 'error',
            error: { type: 'rate_limit_error', message: 'slow down' },
          }),
          {
            status: 429,
            headers: {
              'content-type': 'application/json',
              'retry-after': '3',
              'x-should-retry': 'true',
              'set-cookie': 'a=b',
            },
          },
        ),
    )
    const res = await g.fetch(
      req('/apex/v1/messages', {
        method: 'POST',
        body: JSON.stringify({ model: 'claude-opus-5-5', max_tokens: 64 }),
        headers: { authorization: `Bearer ${await mintToken(SECRET)}` },
      }),
    )
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('3')
    expect(res.headers.get('access-control-expose-headers')).toContain('retry-after')
    expect(res.headers.get('set-cookie')).toBeNull()
    const text = await res.text()
    expect(text).not.toContain(PROVIDER_KEY)
  })

  it('refuses to start misconfigured', () => {
    expect(() => createGateway({ ...env, APEX_TOKEN_SECRET: 'short' })).toThrow(/32/)
    expect(() =>
      createGateway({ ...env, APEX_ALLOWED_ORIGIN: 'https://apex.example.com/path' }),
    ).toThrow(/exact origin/)
    expect(() => createGateway({ ...env, ANTHROPIC_API_KEY: '' })).toThrow(/ANTHROPIC_API_KEY/)
  })

  it('tokens look nothing like provider keys (APEX accepts them as gateway tokens)', async () => {
    const t = await mintToken(SECRET, { label: 'phone' })
    expect(t.startsWith('apex_v1.')).toBe(true)
    expect(/^[\x21-\x7e]{8,300}$/.test(t)).toBe(true)
  })
})
