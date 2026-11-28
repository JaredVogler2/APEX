# ADR 0013 — Official Anthropic SDK behind an APEX-owned outbound boundary

Status: accepted (stage 08). Amends ADR 0007 (which planned fetch-only adapters).

## Context

Stage 08 requires capability-driven adapters verified against version-matched documentation and
the installed SDK. ADR 0007 planned hand-written `fetch` adapters for everything to keep headers,
retries and credential injection explicit. Re-implementing Anthropic's streaming protocol, typed
errors and structured-output schema handling by hand would duplicate the official SDK and drift
from it.

## Decision

- **Anthropic** (gateway and direct): `@anthropic-ai/sdk` 1.11.0 (pinned exact, ≥ 7 days old,
  Apache-2.0), loaded only in a lazy chunk when an AI request is made. Configured with
  `dangerouslyAllowBrowser: true` (required for any browser use; it sends the provider-documented
  `anthropic-dangerous-direct-browser-access` header), `maxRetries: 1`, `openTelemetry: false`,
  `logLevel: 'off'`, and a custom `fetch`.
- That `fetch` is **APEX's boundary** (`src/ai/boundary.ts`): it refuses any URL outside the one
  validated origin, attaches the real credential only there (the SDK holds a placeholder, so SDK
  errors can never contain it), strips `x-stainless-*`/`User-Agent`/`x-api-key`/cookies, and forces
  `redirect: 'error'`, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, `cache: 'no-store'`.
- Streaming via `client.beta.messages.stream()` + `finalMessage()`; structured output by sending
  the schema from `betaZodOutputFormat` and validating locally (no unvalidated data ever returned);
  refusal fallback `fallbacks: "default"` with `server-side-fallback-2026-07-01` (toggle, on);
  typed SDK error classes mapped to APEX error kinds, most specific first.
- **OpenAI-compatible** (gateway/loopback): plain `fetch` through the same boundary — there is no
  single official SDK contract for arbitrary compatible servers; structured output is prompted +
  locally validated.
- **Mock** adapter for deterministic tests. E2E tests exercise the real SDK against intercepted
  `api.anthropic.com` responses; no live paid calls.

## Consequences

- ~83 kB gzip chunk that only executes when AI is used. It is still part of the offline precache
  (like every build asset), so a deployed version stays self-consistent after later deploys.
- SDK 1.x sends API keys as `Authorization: Bearer` and API version `2026-10-21`; gateways must
  accept the bearer client token and use their own `x-api-key` upstream (documented contract).
- SDK upgrades follow the dependency policy (pinned, release-age, lockfile, audit) and must re-run
  `src/ai/adapters/anthropic.test.ts` and `tests/e2e/ai.spec.ts`.
