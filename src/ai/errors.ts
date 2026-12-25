/**
 * Typed AI errors with user-facing copy. Every message that can reach the UI passes through
 * `scrub()`, so credentials never appear in errors, toasts or (non-existent) logs.
 */
import type { AiUsage } from './types'

export type AiErrorKind =
  | 'disabled'
  | 'not-configured'
  | 'locked'
  | 'consent'
  | 'budget'
  | 'pricing-unknown'
  | 'origin'
  | 'offline'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'auth'
  | 'workspace'
  | 'permission'
  | 'not-found'
  | 'rate-limit'
  | 'spend-cap'
  | 'overloaded'
  | 'server'
  | 'bad-request'
  | 'too-large'
  | 'refusal'
  | 'malformed'
  | 'truncated'
  | 'unknown'

interface Copy {
  title: string
  hint: string
  retryable: boolean
}

const COPY: Record<AiErrorKind, Copy> = {
  disabled: {
    title: 'AI is turned off.',
    hint: 'Everything else in APEX works without it. Turn it on in Settings → AI coach.',
    retryable: false,
  },
  'not-configured': {
    title: 'AI isn’t set up yet.',
    hint: 'Choose a connection and add a credential in Settings → AI coach.',
    retryable: false,
  },
  locked: {
    title: 'Your saved credential is locked.',
    hint: 'Unlock it with your passphrase in Settings → AI coach.',
    retryable: false,
  },
  consent: {
    title: 'That needs data you haven’t chosen to share.',
    hint: 'Allow the category in Settings → AI coach → What can be shared, or continue without it.',
    retryable: false,
  },
  budget: {
    title: 'This would go over your spending limit.',
    hint: 'Raise the limit in Settings → AI coach, or wait for the next session or month.',
    retryable: false,
  },
  'pricing-unknown': {
    title: 'APEX doesn’t know this model’s price.',
    hint: 'Enter its prices in Settings → AI coach so your spending limits can be enforced.',
    retryable: false,
  },
  origin: {
    title: 'This address isn’t allowed.',
    hint: 'Check the connection address in Settings → AI coach.',
    retryable: false,
  },
  offline: {
    title: 'You’re offline.',
    hint: 'AI needs a connection. Logging and every other feature keep working offline.',
    retryable: true,
  },
  network: {
    title: 'Couldn’t reach the AI service.',
    hint: 'Check the address and your connection. A gateway must allow this app’s origin (CORS). APEX never retries through another server.',
    retryable: true,
  },
  timeout: {
    title: 'The AI service took too long to answer.',
    hint: 'Try again, or choose a faster depth.',
    retryable: true,
  },
  aborted: { title: 'Stopped.', hint: 'Nothing was changed.', retryable: true },
  auth: {
    title: 'The credential was rejected.',
    hint: 'Check or replace the key or token. A revoked key stops working immediately.',
    retryable: false,
  },
  workspace: {
    title: 'Anthropic couldn’t use the workspace.',
    hint: 'Enter your Workspace ID under Connection → Workspace settings, or use a key scoped to one workspace.',
    retryable: false,
  },
  permission: {
    title: 'This credential isn’t allowed to do that.',
    hint: 'Check the key’s workspace and model access, or your gateway’s rules.',
    retryable: false,
  },
  'not-found': {
    title: 'Model or endpoint not found.',
    hint: 'Check the model ID (try “Check available models”) and the gateway address.',
    retryable: false,
  },
  'rate-limit': {
    title: 'Rate limited by the provider.',
    hint: 'Wait a moment, then try again.',
    retryable: true,
  },
  'spend-cap': {
    title: 'Your provider spending limit was reached.',
    hint: 'Raise it in your provider console, or wait for it to reset.',
    retryable: false,
  },
  overloaded: {
    title: 'The provider is busy right now.',
    hint: 'Try again in a minute.',
    retryable: true,
  },
  server: { title: 'The AI service had an error.', hint: 'Try again later.', retryable: true },
  'bad-request': {
    title: 'The request was rejected.',
    hint: 'Check the model ID and settings. Nothing was changed.',
    retryable: false,
  },
  'too-large': {
    title: 'Too much data for one request.',
    hint: 'Share fewer categories or a shorter period.',
    retryable: false,
  },
  refusal: {
    title: 'The model declined this request.',
    hint: 'Try rephrasing, or use the on-device insights instead.',
    retryable: false,
  },
  malformed: {
    title: 'The AI reply wasn’t in the expected format.',
    hint: 'Nothing was changed. Try again.',
    retryable: true,
  },
  truncated: {
    title: 'The AI reply was cut off.',
    hint: 'Nothing was changed. Try again, or allow more output tokens.',
    retryable: true,
  },
  unknown: {
    title: 'Something went wrong with the AI request.',
    hint: 'Nothing was changed. Try again.',
    retryable: true,
  },
}

const KEY_PATTERNS: [RegExp, string][] = [
  [/sk-ant-[A-Za-z0-9_-]{6,}/g, '[redacted]'],
  [/\bsk-[A-Za-z0-9_-]{12,}/g, '[redacted]'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [redacted]'],
  [/([?&#](?:key|token|api[_-]?key|access_token|auth)=)[^&\s]+/gi, '$1[redacted]'],
  [/\b(x-api-key|authorization)\s*[:=]\s*\S+/gi, '$1: [redacted]'],
]

/** Removes credentials (exact values and key-shaped strings) from text and bounds its length. */
export function scrub(text: string, secrets: readonly (string | null | undefined)[] = []): string {
  let out = String(text)
  for (const s of secrets) {
    if (s && s.length >= 6) out = out.split(s).join('[redacted]')
  }
  for (const [re, rep] of KEY_PATTERNS) out = out.replace(re, rep)
  return out.length > 300 ? `${out.slice(0, 297)}…` : out
}

/** What the provider had counted when a request failed. */
export interface Billed {
  usage: AiUsage
  model: string
  /** False when the stream broke off, so more may have been written than was counted. */
  complete: boolean
}

export class AiError extends Error {
  /** A reply that was cut off, declined or unreadable costs money too. */
  billed: Billed | null = null
  /** What all calls of the question cost, this one included. Null when no call was made, or a cost is unknown. */
  spentUsd: number | null = null
  readonly kind: AiErrorKind
  readonly title: string
  readonly hint: string
  readonly retryable: boolean
  /** Scrubbed provider or validation detail, safe to show. */
  readonly detail: string | null
  readonly status: number | null
  readonly retryAfterSec: number | null

  constructor(
    kind: AiErrorKind,
    opts: {
      detail?: string | null
      hint?: string
      status?: number | null
      retryAfterSec?: number | null
      secrets?: readonly (string | null | undefined)[]
    } = {},
  ) {
    const copy = COPY[kind]
    const detail = opts.detail ? scrub(opts.detail, opts.secrets) : null
    super(detail ? `${copy.title} ${detail}` : copy.title)
    this.name = 'AiError'
    this.kind = kind
    this.title = copy.title
    this.hint = opts.hint ?? copy.hint
    this.retryable = copy.retryable
    this.detail = detail
    this.status = opts.status ?? null
    this.retryAfterSec = opts.retryAfterSec ?? null
  }
}

export function isAiError(e: unknown): e is AiError {
  return e instanceof AiError
}

/** Best-effort conversion of anything thrown into a safe AiError. */
export function asAiError(
  e: unknown,
  secrets: readonly (string | null | undefined)[] = [],
): AiError {
  if (e instanceof AiError) return e
  if (e instanceof DOMException && e.name === 'AbortError') return new AiError('aborted')
  if (e instanceof DOMException && e.name === 'TimeoutError') return new AiError('timeout')
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  if (e instanceof TypeError) return new AiError(offline ? 'offline' : 'network')
  const msg = e instanceof Error ? e.message : String(e)
  return new AiError('unknown', { detail: msg, secrets })
}
