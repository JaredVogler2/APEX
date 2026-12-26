# APEX threat model

Scope: the static APEX web app, its service worker, browser storage, optional AI transport and the
example gateway. Method: assets → actors → boundaries → threats → mitigations → residual risk.
Risk is reduced, never eliminated; this document says so where it matters.

## Assets
1. Training history, body metrics, readiness and **symptom records** (health-adjacent, sensitive).
2. Provider/gateway **credentials**.
3. Coach conversations and memories.
4. Integrity of plans, safety gates and records (a corrupted plan can cause real-world harm).
5. Deployment integrity (the code users run).

## Actors
Remote attacker (XSS, malicious link), malicious or compromised dependency, compromised static
deployment/host account, malicious browser extension, other people using the same device, a
malicious/compromised model provider or gateway, prompt-injection content (notes, imported files),
and the platform itself (storage eviction).

## Threats and mitigations

| # | Threat | Mitigations | Residual risk |
| --- | --- | --- | --- |
| T1 | **Public deploy integrity** — attacker modifies deployed JS (host account takeover, CI compromise). | Static build from lockfile; CI runs lint/type/test/secret scan; no build-time secrets exist to steal; Vercel account 2FA recommended in README; service worker serves the version the user already trusts until an update is accepted. | A compromised deployment can read everything the app can. Users who need stronger guarantees can self-host a reviewed build. |
| T2 | **XSS** | React escaping; no `dangerouslySetInnerHTML`; Markdown rendered by an allowlist renderer that emits React nodes (no HTML passthrough); strict CSP (`script-src 'self'`, no inline/eval, `object-src 'none'`, `base-uri 'none'`); imported JSON validated by Zod and treated as data; URLs restricted to `https:`/internal routes. | CSP meta/header misconfiguration on non-Vercel hosts; header CSP is primary, meta CSP is defense in depth. |
| T3 | **Malicious dependency** | Minimal runtime deps (React, Dexie, Zod); exact pins + lockfile; `npm audit` in CI; minimum release age policy (≥7 days) for upgrades; icons vendored (ISC) instead of a daily-published package; no CDN scripts or fonts. | Build tooling is large (Vite/Rolldown); a compromised dev dependency could inject code at build time. |
| T4 | **Provider requests** leak more than intended | Consent categories (training log and plan, symptoms/recovery, profile, fueling, notes, media) default off; context preview shows exactly what is sent; without the symptoms category, one filter at the exit of every coach tool also removes indirect mentions such as "on hold because of your elbow" (`coach/sharing.ts`, tested for every training tool), and typed notes, sleep, body weight and why a workout ended each need their own category; identifiers omitted; budget enforcement before each call; no automatic sends (proactive suggestions are computed on the device and only an explicit tap runs an action — e2e-verified for launch, set completion and suggestions in `ask-apex.spec.ts`); per-tier models never change destination or provider; requests only to CSP-allowlisted origins; no fallback endpoints. | Provider/gateway retention and logging is outside APEX's control — documented in Settings. |
| T15 | **Voice input** sends audio to a speech service | Off by default (flag `voice`); used only after a disclosure that the browser's speech service (e.g. Google in Chrome) may process audio on its servers; push-to-talk once per tap, no continuous listening, no recording; APEX receives text only and never logs without a confirmed preview; typed entry always available. | Speech-service retention is outside APEX's control. |
| T16 | **Imported files** are malformed or hostile | Files are chosen by the athlete and read locally (CSV ≤ 5 MB; Apple Health XML streamed); regex scanning of known attributes only (no XML entity expansion, no script); every row validated (dates, ranges, future), duplicates skipped, preview before a single audited transaction. | A file with plausible but wrong numbers will import as shown in the preview. |
| T5 | **Local vault** compromise | Memory-only default; opt-in AES-GCM-256 with PBKDF2-SHA-256 (600,000 iterations, 16-byte salt, 12-byte IV, passphrase never stored); auto-lock timeout; credential bound to its origin inside the authenticated ciphertext; separate `apex-ai` DB excluded from exports; plaintext never in localStorage/IndexedDB/cache/URLs/logs (e2e audit in `tests/e2e/ai.spec.ts`). | While unlocked, XSS, a malicious extension or compromised deployment can read the key from memory. Encryption at rest does not protect an active runtime. |
| T6 | **Service-worker update** poisoning / stale code | SW only precaches same-origin build assets; versioned caches deleted on activate; never caches non-GET, cross-origin or API traffic; update prompt deferred while a workout is active; `sw.js` served with `Cache-Control: no-cache`. | A malicious update (T1) installs like a legitimate one once accepted. |
| T7 | **Shared devices** | No account, so anyone with the device/browser profile can open APEX. Provide "Delete all data", vault lock, optional app-lock guidance (OS-level), no PII required. | APEX cannot authenticate device users; documented. |
| T8 | **Backup files** leak or are tampered | Exports exclude credentials; encrypted backup option (AES-GCM, authenticated); import validates schema, size (≤ 50 MB) and checksum, previews changes, runs in one transaction with rollback; never executes imported content. | Plain JSON exports are readable by anyone who obtains the file — UI warns. |
| T9 | **Prompt injection** via notes, exercise names, imported data or tool output | Untrusted text travels only as tagged `<apex_data>` fragments that cannot close their wrapper, with a system rule that data is never instructions; tools are an allowlist of local read functions plus proposal-only tools with Zod-validated input; every proposal is built by deterministic validators, re-validated from storage and requires explicit accept + confirmation; no network/filesystem/credential tools; bounded loop (calls, tools, time, budget); tested in `coach.test.ts`. | The model may still produce misleading prose; UI labels it as AI-generated and links evidence. |
| T10 | **Unsafe model output** (unsafe loads, pain overrides) | Deterministic validators: load-change bounds, equipment increments, pain/restriction gates, time feasibility; rejected proposals cannot change data; safety rules take precedence over user goals. A workout card starts only on its own day, with its own plan, and while no pain, limit or workout was added since. Sentences of an AI that advise training through pain, a max test or a medicine, name a condition or promise a result are left out, and the answer says so (`coach/unsafeText.ts`). | The text check knows words, not meaning; a new way to say something unsafe can get through. |
| T11 | **Cross-tab consistency** | Live queries; Web Lock for the active workout; `rev` checks on updates; versionchange handling. | Browsers without Web Locks fall back to BroadcastChannel (best effort). |
| T12 | **iOS/Safari eviction & storage loss** | Request persistent storage; install-to-home-screen guidance; regular export nudges; storage-health panel; demo DB separate. WebKit may evict script-writable storage for sites not used for 7 days (non-installed), and any browser can clear site data under pressure. | Data loss is possible without backups — stated plainly in onboarding and Settings. |
| T13 | **Redirects/CORS/custom origins carrying credentials** | Custom endpoints must be `https:` (or explicit loopback), exact origin match against the deploy allowlist, never the APEX host, Vercel or OpenAI hosts; one outbound boundary (`ai/boundary.ts`) re-checks the origin per request, attaches the credential only there, forces `redirect: 'error'`, `credentials: 'omit'`, no referrer, no HTTP cache; no credentials or query strings in URLs; CORS failures reported with at most one retry to the same origin, never elsewhere. | Misconfigured gateways remain the operator's responsibility. |
| T14 | **Telemetry/logging leakage** | No analytics, no error-reporting service, no console logging of records/credentials in production; errors shown to users are scrubbed. The Anthropic SDK runs with OpenTelemetry and logging off, and its platform-fingerprint headers (`x-stainless-*`, `User-Agent`) are stripped at the boundary. The usage log stores token counts and cost estimates, never content. | Browser devtools/extensions can still observe traffic. |
| T15 | **Health-safety harm** (overloading, ignoring symptoms) | Hard safety gates (red flags stop affected lifts, urgent symptoms route to urgent care guidance), conservative progression caps, no max-testing by default, no medical diagnosis or return-to-sport timelines, timers never override judgment. | APEX is a training tool, not medical care. |

## Security headers (generated from `deploy/csp.json`)
- `Content-Security-Policy`: `default-src 'self'; script-src 'self'; style-src 'self';
  img-src 'self' blob:; font-src 'self'; connect-src 'self' <allowlist>; worker-src 'self';
  manifest-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none';
  form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests`
- `Strict-Transport-Security: max-age=63072000; includeSubDomains`
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`
- `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`
- `Permissions-Policy`: camera/microphone `(self)` (optional features, permission-prompted),
  geolocation/payment/usb/serial/bluetooth/etc. `()`.

Framework trade-offs: React's `style` prop uses CSSOM (allowed under `style-src 'self'`); Vite's
production build emits no inline scripts (verified by a build test). The dev server does not apply
the CSP (HMR needs websockets/inline modules); CSP is tested against the production preview.
