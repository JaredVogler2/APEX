// APEX reference gateway — a small server YOU run (never on the APEX static host / Vercel).
//
// It keeps the Anthropic API key on the server and lets one APEX deployment (one browser origin)
// call three Anthropic endpoints with a short-lived, revocable client token instead of the key:
//   POST /v1/messages   POST /v1/messages/count_tokens   GET /v1/models
//
// Web-standard fetch handler: runs on Cloudflare Workers, Deno, Bun, or Node 22+ (node-server.mjs).
// No dependencies, no logging of bodies or credentials, no caching, no redirects.
//
// Environment (secrets via your platform's secret store, never in source):
//   ANTHROPIC_API_KEY        required  provider key, used only for the upstream call
//   APEX_ALLOWED_ORIGIN      required  exact origin of your APEX deployment, e.g. https://apex.example.com
//   APEX_TOKEN_SECRET        required  ≥ 32 random characters; signs client tokens (rotate to revoke all)
//   APEX_PATH_PREFIX         optional  e.g. "/apex" if the gateway is mounted under a path
//   APEX_ALLOWED_MODELS      optional  comma-separated model IDs; others are refused
//   APEX_MAX_OUTPUT_TOKENS   optional  refuse requests asking for more output tokens than this
//   APEX_MAX_BODY_BYTES      optional  default 1000000
//   APEX_UPSTREAM            optional  default https://api.anthropic.com

export const ROUTES = new Map([
  ['/v1/messages', 'POST'],
  ['/v1/messages/count_tokens', 'POST'],
  ['/v1/models', 'GET'],
])

/** Request headers APEX may send (answer to CORS preflight). */
export const ALLOW_HEADERS =
  'authorization, content-type, accept, anthropic-version, anthropic-beta, anthropic-dangerous-direct-browser-access'
/** Request headers forwarded upstream. Everything else (client token, cookies, fingerprints) is dropped. */
const FORWARD = ['content-type', 'accept', 'anthropic-version', 'anthropic-beta']
/** Response headers passed back to the browser. */
const PASS_BACK = ['content-type', 'request-id', 'retry-after', 'retry-after-ms', 'x-should-retry']
const DEFAULT_VERSION = '2026-10-21'
const TOKEN_PREFIX = 'apex_v1'

const enc = new TextEncoder()

function b64url(bytes) {
  let s = ''
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)))
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * Client token: apex_v1.<expiry epoch seconds>.<label>.<HMAC-SHA256 signature>
 * Short-lived by construction; rotating APEX_TOKEN_SECRET revokes every token at once.
 */
export async function mintToken(secret, { days = 30, label = 'apex', now = Date.now() } = {}) {
  if (!secret || secret.length < 32)
    throw new Error('APEX_TOKEN_SECRET must be at least 32 characters.')
  if (!/^[a-z0-9-]{1,24}$/.test(label))
    throw new Error('Label: 1–24 lowercase letters, digits or dashes.')
  const exp = Math.floor(now / 1000) + Math.round(days * 86400)
  const body = `${TOKEN_PREFIX}.${exp}.${label}`
  return `${body}.${await hmac(secret, body)}`
}

export async function verifyToken(secret, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 300) return false
  const parts = token.split('.')
  if (parts.length !== 4 || parts[0] !== TOKEN_PREFIX) return false
  const exp = Number(parts[1])
  if (!Number.isInteger(exp) || exp * 1000 <= now) return false
  const expected = await hmac(secret, parts.slice(0, 3).join('.'))
  return safeEqual(parts[3], expected)
}

function cors(origin) {
  return {
    'access-control-allow-origin': origin,
    'access-control-expose-headers': 'request-id, retry-after, retry-after-ms, x-should-retry',
    vary: 'Origin',
  }
}

function errorResponse(status, type, message, origin) {
  return new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...(origin ? cors(origin) : {}),
    },
  })
}

function config(env) {
  const need = ['ANTHROPIC_API_KEY', 'APEX_ALLOWED_ORIGIN', 'APEX_TOKEN_SECRET']
  for (const k of need) if (!env[k]) throw new Error(`Gateway misconfigured: ${k} is not set.`)
  if (!/^https?:\/\/[^/]+$/.test(env.APEX_ALLOWED_ORIGIN))
    throw new Error('APEX_ALLOWED_ORIGIN must be an exact origin.')
  if (env.APEX_TOKEN_SECRET.length < 32)
    throw new Error('APEX_TOKEN_SECRET must be at least 32 characters.')
  return {
    key: env.ANTHROPIC_API_KEY,
    origin: env.APEX_ALLOWED_ORIGIN,
    secret: env.APEX_TOKEN_SECRET,
    prefix: (env.APEX_PATH_PREFIX ?? '').replace(/\/+$/, ''),
    models: env.APEX_ALLOWED_MODELS
      ? new Set(
          env.APEX_ALLOWED_MODELS.split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        )
      : null,
    maxOut: env.APEX_MAX_OUTPUT_TOKENS ? Number(env.APEX_MAX_OUTPUT_TOKENS) : null,
    maxBody: env.APEX_MAX_BODY_BYTES ? Number(env.APEX_MAX_BODY_BYTES) : 1_000_000,
    upstream: (env.APEX_UPSTREAM ?? 'https://api.anthropic.com').replace(/\/+$/, ''),
  }
}

/** Creates the request handler. `fetchImpl` is injectable for tests. */
export function createGateway(
  env,
  { fetchImpl = (u, i) => fetch(u, i), now = () => Date.now() } = {},
) {
  const c = config(env)
  return {
    async fetch(request) {
      const origin = request.headers.get('origin')
      // Browsers always send Origin on these cross-origin requests; anything else is not APEX.
      if (origin !== c.origin)
        return errorResponse(403, 'permission_error', 'Origin not allowed.', null)
      const url = new URL(request.url)
      if (url.search)
        return errorResponse(
          400,
          'invalid_request_error',
          'Query strings are not accepted.',
          origin,
        )
      const path =
        c.prefix && url.pathname.startsWith(c.prefix)
          ? url.pathname.slice(c.prefix.length)
          : url.pathname
      const method = ROUTES.get(path)
      if (request.method === 'OPTIONS') {
        if (!method || request.headers.get('access-control-request-method') !== method)
          return errorResponse(404, 'not_found_error', 'Not found.', origin)
        return new Response(null, {
          status: 204,
          headers: {
            ...cors(origin),
            'access-control-allow-methods': `${method}, OPTIONS`,
            'access-control-allow-headers': ALLOW_HEADERS,
            'access-control-max-age': '600',
          },
        })
      }
      if (!method || request.method !== method)
        return errorResponse(404, 'not_found_error', 'Not found.', origin)

      const auth = request.headers.get('authorization') ?? ''
      const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
      if (!(await verifyToken(c.secret, token, now())))
        return errorResponse(
          401,
          'authentication_error',
          'Invalid or expired client token.',
          origin,
        )

      let body
      if (method === 'POST') {
        const declared = Number(request.headers.get('content-length') ?? '0')
        if (declared > c.maxBody)
          return errorResponse(413, 'request_too_large', 'Request too large.', origin)
        body = await request.text()
        if (enc.encode(body).length > c.maxBody)
          return errorResponse(413, 'request_too_large', 'Request too large.', origin)
        let json
        try {
          json = JSON.parse(body)
        } catch {
          return errorResponse(400, 'invalid_request_error', 'Body must be JSON.', origin)
        }
        if (c.models && !c.models.has(json?.model))
          return errorResponse(
            400,
            'invalid_request_error',
            'Model not allowed by this gateway.',
            origin,
          )
        if (path === '/v1/messages' && c.maxOut && !(json?.max_tokens <= c.maxOut))
          return errorResponse(
            400,
            'invalid_request_error',
            `max_tokens above this gateway's limit (${c.maxOut}).`,
            origin,
          )
      }

      const headers = new Headers()
      for (const h of FORWARD) {
        const v = request.headers.get(h)
        if (v) headers.set(h, v)
      }
      if (!headers.has('anthropic-version')) headers.set('anthropic-version', DEFAULT_VERSION)
      headers.set('x-api-key', c.key)
      let upstream
      try {
        upstream = await fetchImpl(`${c.upstream}${path}`, {
          method,
          headers,
          body,
          redirect: 'error',
          signal: request.signal,
        })
      } catch {
        return errorResponse(502, 'api_error', 'Upstream unreachable.', origin)
      }
      const out = new Headers({ ...cors(origin), 'cache-control': 'no-store' })
      for (const h of PASS_BACK) {
        const v = upstream.headers.get(h)
        if (v) out.set(h, v)
      }
      return new Response(upstream.body, { status: upstream.status, headers: out })
    },
  }
}

// Cloudflare Workers / module-worker entry point: secrets arrive as `env`.
export default {
  fetch(request, env) {
    return createGateway(env).fetch(request)
  },
}
