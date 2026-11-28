import { describe, expect, it } from 'vitest'
import { ANTHROPIC_API_ORIGIN, checkEndpoint, MODEL_ID_RE } from './origins'

const ctx = {
  allowlist: [ANTHROPIC_API_ORIGIN, 'https://ai.example.org', 'http://localhost:11434'],
  appOrigin: 'https://apex.example.com',
}

describe('endpoint validation', () => {
  it('direct mode is Anthropic only and uses the provider origin', () => {
    const ok = checkEndpoint('', 'direct', 'anthropic', ctx)
    expect(ok).toEqual({ ok: true, origin: ANTHROPIC_API_ORIGIN, baseUrl: ANTHROPIC_API_ORIGIN })
    expect(checkEndpoint('', 'direct', 'openai-compatible', ctx)).toMatchObject({
      ok: false,
      problem: 'blocked',
    })
    expect(checkEndpoint('', 'direct', 'anthropic', { ...ctx, allowlist: [] })).toMatchObject({
      ok: false,
      problem: 'not-allowlisted',
    })
  })

  it('accepts an allowlisted https gateway, keeping its path prefix', () => {
    expect(checkEndpoint(' https://ai.example.org/apex/ ', 'gateway', 'anthropic', ctx)).toEqual({
      ok: true,
      origin: 'https://ai.example.org',
      baseUrl: 'https://ai.example.org/apex',
    })
  })

  it('never widens the allowlist: unknown origins are refused with redeploy instructions', () => {
    const r = checkEndpoint('https://other.example.net', 'gateway', 'anthropic', ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.problem).toBe('not-allowlisted')
      expect(r.fix).toContain('deploy/csp.json')
    }
  })

  it.each([
    ['', 'empty'],
    ['not a url', 'invalid'],
    ['http://ai.example.org', 'scheme'],
    ['https://user:pass@ai.example.org', 'credentials-in-url'],
    ['https://ai.example.org/?key=abc', 'query'],
    ['https://ai.example.org/#token', 'query'],
    ['https://ai.example.org/a/../b', 'path'],
    ['https://ai.example.org/a/%2e%2e/b', 'path'],
    ['https://api.openai.com/v1', 'blocked'],
    ['https://my-gateway.vercel.app', 'blocked'],
    ['https://api.anthropic.com', 'direct-only'],
    ['https://apex.example.com/api', 'same-origin'],
    ['http://localhost:11434/v1', 'loopback-only'],
  ])('gateway %j → %s', (url, problem) => {
    expect(checkEndpoint(url, 'gateway', 'anthropic', ctx)).toMatchObject({ ok: false, problem })
  })

  it('loopback must be localhost and allowlisted by the deployer', () => {
    expect(
      checkEndpoint('http://localhost:11434/v1', 'loopback', 'openai-compatible', ctx),
    ).toEqual({
      ok: true,
      origin: 'http://localhost:11434',
      baseUrl: 'http://localhost:11434/v1',
    })
    expect(
      checkEndpoint('http://localhost:1234/v1', 'loopback', 'openai-compatible', ctx),
    ).toMatchObject({
      ok: false,
      problem: 'not-allowlisted',
    })
    expect(
      checkEndpoint('http://192.168.1.5:11434', 'loopback', 'openai-compatible', ctx),
    ).toMatchObject({
      ok: false,
      problem: 'not-loopback',
    })
  })

  it('model IDs are plain identifiers', () => {
    expect(MODEL_ID_RE.test('claude-opus-5-5')).toBe(true)
    expect(MODEL_ID_RE.test('llama3.1:8b-instruct')).toBe(true)
    expect(MODEL_ID_RE.test('https://x')).toBe(false)
    expect(MODEL_ID_RE.test('bad id')).toBe(false)
    expect(MODEL_ID_RE.test('')).toBe(false)
  })
})
