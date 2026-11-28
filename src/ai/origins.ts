/**
 * Endpoint validation for AI connections. An endpoint is accepted only if it is an exact origin
 * this deployment's CSP already allows (deploy/csp.json) — APEX never widens the allowlist on its
 * own — and it is not the APEX host itself, Vercel, or a provider that forbids browser secrets.
 */
import type { ConnectionMode, ProviderKind } from './types'

export const ANTHROPIC_API_ORIGIN = 'https://api.anthropic.com'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Hosts that must never receive APEX credentials or training data from the browser. */
const BLOCKED: { suffix: string; message: string }[] = [
  {
    suffix: 'openai.com',
    message:
      'OpenAI secret keys must not be used in a browser. Run a gateway that holds the key, then enter the gateway’s address.',
  },
  ...['vercel.app', 'vercel.com', 'vercel.sh', 'now.sh'].map((suffix) => ({
    suffix,
    message:
      'Gateways must not run on Vercel: APEX keeps keys and training data off its static host by design. Host your gateway elsewhere (see the gateway guide).',
  })),
]

export function deploymentAllowlist(): readonly string[] {
  return typeof __APEX_CONNECT_ALLOWLIST__ === 'undefined' ? [] : __APEX_CONNECT_ALLOWLIST__
}

export function appOrigin(): string | null {
  return typeof location === 'undefined' ? null : location.origin
}

export type EndpointProblem =
  | 'empty'
  | 'invalid'
  | 'scheme'
  | 'credentials-in-url'
  | 'query'
  | 'path'
  | 'blocked'
  | 'same-origin'
  | 'direct-only'
  | 'loopback-only'
  | 'not-loopback'
  | 'not-allowlisted'

export type EndpointCheck =
  | { ok: true; origin: string; baseUrl: string }
  | { ok: false; problem: EndpointProblem; message: string; fix?: string; origin?: string }

export interface EndpointContext {
  allowlist: readonly string[]
  appOrigin: string | null
}

function hostMatches(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith(`.${suffix}`)
}

/** Validates the base URL for a connection. Direct mode always uses the provider's own origin. */
export function checkEndpoint(
  raw: string,
  mode: ConnectionMode,
  provider: ProviderKind,
  ctx: EndpointContext,
): EndpointCheck {
  if (mode === 'direct') {
    if (provider !== 'anthropic')
      return {
        ok: false,
        problem: 'blocked',
        message: 'Direct browser connections are only offered for Anthropic.',
      }
    return withAllowlist(ANTHROPIC_API_ORIGIN, ANTHROPIC_API_ORIGIN, mode, ctx)
  }
  const text = raw.trim()
  if (!text) return { ok: false, problem: 'empty', message: 'Enter the address.' }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { ok: false, problem: 'invalid', message: 'This is not a valid web address.' }
  }
  if (url.username || url.password)
    return {
      ok: false,
      problem: 'credentials-in-url',
      message: 'Don’t put credentials in the address. Use the credential field instead.',
    }
  if (url.search || url.hash || text.includes('?') || text.includes('#'))
    return {
      ok: false,
      problem: 'query',
      message: 'Remove the ?query or #fragment. APEX never sends secrets in URLs.',
    }
  const path = url.pathname.replace(/\/+$/, '')
  // Checked on the raw text: the URL parser silently resolves dot segments.
  const rawPath = text.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '')
  if (/\/\.{1,2}(\/|$)|%2e|%2f|%5c|\\/i.test(rawPath) || path.includes('//'))
    return { ok: false, problem: 'path', message: 'The address path is not allowed.' }
  const host = url.hostname.toLowerCase()
  const loopback = LOOPBACK_HOSTS.has(host)
  if (mode === 'loopback') {
    if (!loopback)
      return {
        ok: false,
        problem: 'not-loopback',
        message: 'Local connections must use localhost, 127.0.0.1 or [::1].',
      }
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
      return { ok: false, problem: 'scheme', message: 'Use http:// or https://.' }
  } else {
    if (loopback)
      return {
        ok: false,
        problem: 'loopback-only',
        message: 'For a model on this computer, choose the Local connection.',
      }
    if (url.protocol !== 'https:')
      return { ok: false, problem: 'scheme', message: 'Gateways must use https://.' }
  }
  for (const b of BLOCKED)
    if (hostMatches(host, b.suffix)) return { ok: false, problem: 'blocked', message: b.message }
  if (url.origin === ANTHROPIC_API_ORIGIN)
    return {
      ok: false,
      problem: 'direct-only',
      message:
        'To call Anthropic itself, choose “Direct to Anthropic” (it asks you to acknowledge the risks first).',
    }
  if (ctx.appOrigin && url.origin === ctx.appOrigin)
    return {
      ok: false,
      problem: 'same-origin',
      message:
        'This is the APEX website itself. APEX never sends keys or training data to its own host.',
    }
  return withAllowlist(url.origin, url.origin + path, mode, ctx)
}

function withAllowlist(
  origin: string,
  baseUrl: string,
  mode: ConnectionMode,
  ctx: EndpointContext,
): EndpointCheck {
  if (!ctx.allowlist.includes(origin))
    return {
      ok: false,
      problem: 'not-allowlisted',
      origin,
      message: `This deployment’s security policy doesn’t allow connections to ${origin}.`,
      fix: `Add "${origin}" to ${mode === 'loopback' ? 'loopbackConnectSrc' : 'connectSrc'} in deploy/csp.json, run npm run headers:generate, and redeploy. APEX never widens this list on its own.`,
    }
  return { ok: true, origin, baseUrl }
}

/** Provider IDs accepted for manual model entry (no URLs, spaces or control characters). */
export const MODEL_ID_RE = /^(?!.*\/\/)(?!.*:\/)[A-Za-z0-9][A-Za-z0-9._:/@-]{1,127}$/
