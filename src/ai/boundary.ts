/**
 * The single outbound boundary for AI traffic. Every provider request passes through here:
 * - the URL must be on the one validated origin (anything else is refused before sending);
 * - the credential is attached here, at the last moment, and only to that origin;
 * - redirects are errors (a redirect can never carry the credential elsewhere);
 * - no cookies, no referrer, no HTTP cache; SDK platform-fingerprint headers are removed.
 */
import { AiError, scrub } from './errors'
import { ANTHROPIC_API_ORIGIN } from './origins'

export interface BoundaryOptions {
  /** The only origin requests may reach, e.g. "https://api.anthropic.com". */
  origin: string
  /** Credential getter; return null when the endpoint needs no credential (local model). */
  secret: () => string | null
  /** Workspace routing for direct Anthropic requests. */
  workspaceId?: string | null
  fetchImpl?: typeof fetch
}

const STRIPPED = (name: string) =>
  name.startsWith('x-stainless-') ||
  name === 'user-agent' ||
  name === 'x-api-key' ||
  name === 'anthropic-workspace-id' ||
  name === 'cookie'

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

export function boundaryFetch(o: BoundaryOptions): typeof fetch {
  const base =
    o.fetchImpl ?? ((i: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(i, init))
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let url: URL
    try {
      url = new URL(urlOf(input))
    } catch {
      throw new AiError('origin', { detail: 'Blocked a request with an invalid address.' })
    }
    if (url.origin !== o.origin || url.username || url.password)
      throw new AiError('origin', { detail: `Blocked a request to ${url.origin}.` })
    const headers = new Headers(input instanceof Request ? input.headers : undefined)
    new Headers(init?.headers).forEach((v, k) => headers.set(k, v))
    for (const k of [...headers.keys()]) if (STRIPPED(k)) headers.delete(k)
    const secret = o.secret()
    if (secret) headers.set('authorization', `Bearer ${secret}`)
    else headers.delete('authorization')
    if (secret && o.workspaceId && url.origin === ANTHROPIC_API_ORIGIN)
      headers.set('anthropic-workspace-id', o.workspaceId)
    try {
      return await base(url.href, {
        ...init,
        headers,
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        mode: 'cors',
        keepalive: false,
      })
    } catch (e) {
      if (e instanceof DOMException && (e.name === 'AbortError' || e.name === 'TimeoutError'))
        throw e
      // The original error is dropped on purpose: only a scrubbed message crosses this boundary.
      // eslint-disable-next-line preserve-caught-error
      throw new TypeError(
        scrub(e instanceof Error ? e.message : 'Network request failed.', [secret]),
      )
    }
  }
}
