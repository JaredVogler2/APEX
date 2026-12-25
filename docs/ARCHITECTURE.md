# APEX architecture

Status: living document. Last full review: stage 00 (2026-11-28). Sections marked _(planned)_ describe
intent that a later stage implements; BUILD_STATUS.md is the source of truth for what is done.

## 1. System context and trust boundaries

APEX is a static single-page Progressive Web App. Every computation that matters — math, safety
gates, timing, records, constraints and state transitions — runs in the browser in deterministic,
independently tested TypeScript modules. Vercel (or any static host) only serves immutable assets.

```mermaid
flowchart LR
  subgraph Device["Athlete device (browser origin)"]
    UI["React UI<br/>(features/*, ui/*)"]
    Domain["Pure domain modules<br/>(domain/*) — no UI, no SDKs"]
    Worker["Analytics worker<br/>(workers/analytics)"]
    Data["Data layer (data/*)<br/>Dexie repositories + audit"]
    IDB[("IndexedDB<br/>apex (real) / apex-demo (demo)")]
    Vault[("IndexedDB<br/>apex-ai: AI settings (no secrets), encrypted credential, usage log")]
    AI["AI transport (ai/*)<br/>adapters + agent loop + tools"]
    SW["Service worker<br/>app-shell precache only"]
    UI --> Domain
    UI --> Data
    UI --> Worker
    Worker --> Domain
    Data --> IDB
    AI --> Data
    AI --> Domain
    AI -.unlock.-> Vault
  end
  Host["Static host (Vercel)<br/>HTML/JS/CSS/icons only"]
  Gateway["User-operated HTTPS gateway<br/>(holds provider secret)"]
  Provider["Model provider API<br/>(e.g. api.anthropic.com)"]
  SW -- "GET same-origin static assets" --> Host
  AI -- "opt-in, consented minimal context<br/>scoped client token" --> Gateway
  Gateway --> Provider
  AI -. "browser-direct opt-in only where the<br/>provider documents it (Anthropic)" .-> Provider
```

Hard boundaries (enforced in code, CSP and tests):

1. **Host boundary.** The app never sends training data, chat content, media, health data or
   credentials to its own origin. There are no Vercel functions, server actions, edge middleware,
   analytics or log drains. The service worker only fetches same-origin static assets.
2. **Provider boundary.** Network calls to model providers happen only after explicit opt-in, only
   to origins listed in the deployment CSP `connect-src` allowlist (`deploy/csp.json`), and only
   with the context categories the user consented to. No automatic fallback to any other endpoint.
3. **Credential boundary.** Credentials live in memory by default. Optional persistence stores only
   an AES-GCM ciphertext (PBKDF2-derived key from a passphrase that is never stored) in a separate
   database (`apex-ai`) that is excluded from exports. Credentials are injected only at the single
   outbound boundary (`ai/boundary.ts`, after the origin check) and are scrubbed from errors.
4. **Model-output boundary.** Model output is untrusted data. It is rendered as sanitized plain
   text/limited Markdown (no raw HTML), tool calls are schema-validated against an allowlist, and
   anything that would change data is only ever a _proposal_ that the user must accept.

## 2. Module layout

```
src/
  domain/        Pure, deterministic, side-effect free. Imports nothing from React, Dexie or SDKs.
    units/       mass conversion (canonical kg), rounding, increments
    time/        UTC epoch ms + IANA tz + local date helpers, ISO weeks, DST-safe bucketing
    ids/         UUIDv7 generation (injectable randomness/clock for tests)
    catalog/     exercise catalog types, seed data, graph edges, search, substitution
    lifts/       comparable-lift keys, lift standards, canonical lift groups
    strength/    the one estimated max per lift, trends, PR detection, confirmed singles, usual gains
    goals/       strength and weekly goals: where they stand, odds and dates, their place in the plan
    body/        body-mass trend (time-aware EWMA), strength-to-bodyweight, DOTS
    load/        volume, hard sets, muscle exposure proxies, intensity distribution, density
    stats/       Theil–Sen, medians/MAD, bootstrap (seeded), robust trend + uncertainty
    plates/      plate calculator (exact/round-down search over inventory)
    warmup/      warm-up ramp generator
    timing/      rest timer deadline math, session time model, the athlete's real pace
    session/     draft of the next set, progress, fitting a running workout to the time left
    resilience/  tendon/region exposure, symptom rules, safety constraints
    plateau/     odds that a lift has stalled, diagnostics, ranking of changes, what came of a trial
    insights/    the ranked answer to "what's holding me back"
    review/      the week's review: which week, its facts, and the one decision
    planner/     program/block model, templates, session generator, in-session adaptation
    lab/         N-of-1 experiment comparisons (stage 10)
    nlp/         natural-language set parsing for typed/voice logging (stage 11)
  data/          Dexie schema + migrations, repositories (transactional, audited), export/import,
                 encrypted backup, storage health, tab coordination, demo database
  workers/       analytics worker + typed RPC client with main-thread fallback
  ai/            provider adapters, capability flags, vault, consent, budgets
  coach/         one-tap questions, local tools and their privacy filter, agent loop, second opinion,
                 on-device answers, proposal validation/application
  features/      screens: onboarding, home, train (session runner, history), exercises, progress,
                 resilience, coach, settings
  ui/            design system: tokens, primitives, icons, charts (SVG), sheets, toasts
  app/           router, shell (bottom nav), providers, error boundary, update prompt
  sw/            service worker source (built to /sw.js with a generated precache manifest)
eval/            scores the coaching rules, and an AI's second opinion, on simulated athletes
```

Dependency rule: `domain` ← `data`/`workers`/`ai` ← `features`/`app`. `domain` never imports from
other layers (enforced by an ESLint `no-restricted-imports` rule).

## 3. Data layer

- **Dexie over IndexedDB**, one database per mode: `apex` (real data) and `apex-demo` (isolated,
  labelled demonstration data). Switching modes swaps the database handle; demo records can never
  be written into the real database.
- **Repositories** wrap every write in a Dexie `rw` transaction that (1) validates input with Zod,
  (2) checks references (e.g. a set's session and exercise exist), (3) writes the change and (4)
  appends an `auditEvents` row in the same transaction. Failure rolls everything back.
- **Soft delete + undo**: training records carry `deletedAt`; analytics ignore deleted rows; undo
  restores them. A purge job can hard-delete soft-deleted rows older than the retention window.
- **Versioning**: each record has `rev` (monotonic per record) for optimistic concurrency and stale
  proposal detection. Database schema versions are Dexie versions with explicit upgrade functions
  (see DATA_DICTIONARY.md § Migrations) and migration tests against frozen fixtures.
- **Cross-tab**: Dexie live queries propagate changes between tabs. The active workout is guarded
  by a Web Lock (`navigator.locks`) with a BroadcastChannel fallback so only one tab drives the
  session runner; other tabs show a read-only view with "take over". `versionchange` events close
  old connections and prompt a reload.
- **Storage health**: request `navigator.storage.persist()` after onboarding (explaining that the
  browser can still evict data), show `estimate()` usage, catch `QuotaExceededError` with a
  recoverable error state, and nudge regular exports.

## 4. Analytics

Pure functions in `domain/strength`, `domain/load`, `domain/body`, `domain/stats`,
`domain/resilience` and `domain/plateau` take plain arrays of records and return typed results that
carry **evidence IDs** (record IDs used), sample counts, units and uncertainty. A dedicated worker
runs the expensive ones; the client memoizes by `(query, params, dataRevision)` where
`dataRevision` is derived from a live query over table change markers, so edits invalidate
results. The same typed query functions feed the UI, the planner and the coach tools.

## 5. Planner (stage 07)

Deterministic: same inputs + seed ⇒ same plan. Inputs: program/block state, goal priorities,
history-derived performance estimates, readiness, symptom constraints, restrictions, equipment
availability, time budget. Steps: candidate generation (main lift → specific support →
accessories → resilience), duration model per item (setup + warm-up + work + safe rest +
transitions + buffer), constrained greedy selection with explicit priority tiers and deterministic
tie-breaking, safety filter last (hard constraints can only remove or reduce work). Output: plan
with a time breakdown and trade-off explanations. In-session adaptation re-runs the same model on
the remaining work.

**One plan everywhere (ADR 0018).** Published template + active `planEdits` = the athlete's plan
(`applyEdits`), then today's one-off choices (`training.today`), then `planSession`. The pure
builder `plannerState` does this for the screens and the coach alike and also returns the reviews
that are due. `app/planActions.ts` is the only way screens change a plan; each action returns its
undo. `domain/planner/swapOptions.ts` ranks replacements for the planner, the plan screen, the
workout and the coach. `domain/planner/fit.ts` is the one order in which work is trimmed.

**Time and tendon work (ADR 0022).** `planner/tendonWeek.ts` places one targeted tendon exercise a week
for each lift; `planner/tendon.ts` says what is due today and how the week stands. `timing/pace.ts`
measures how long finished workouts took against the time model, and `usePlanner` passes the factor to
every estimate. `session/refit.ts` fits a running workout to the minutes left with the same `fitToTime`
as the planner; `fitSession` saves it in one transaction and returns what Undo needs.

**Lifts against each other (ADR 0020).** `strength/norms.ts` holds typical shares of the total from meet
results; `strength/ratios.ts` compares every lift with a usable estimate and picks the next one worth a
test. `planner/fixes.ts` turns a gap into one plan change (`liftFix`) and fits a test into today
(`checkOffer`).

**One ranked answer (ADR 0021).** `insights/limiters.ts` takes the results of every check and returns at
most four findings in a fixed order, each with one action. `insights/room.ts` tells whether workouts are
long enough for the lifts. `plateau/onPlan.ts` tries each plateau option on a normal week before it is
offered. `app/useLimiters.ts` feeds the screens; the coach reads the same list through `get_limiters`.

**Has a lift stalled? (ADR 0027).** `plateau/odds.ts` weighs how the lift may have moved against the log
and returns odds for the last four weeks; `noneGainedOdds` does so for several lifts at once. `engine.ts` turns
odds into a status and a confidence, `limiters.ts` into words. Every screen, the review and the coach use those.

**The week's review (ADR 0026).** `app/weeklyReview.ts` joins the ranked answer, the changes that are due
(`app/changeReviews.ts`), the week's facts (`review/week.ts`) and the forecast check (`goals/expectation.ts`),
and `review/decide.ts` picks exactly one decision. Nothing of it is stored except which week was seen last.

**An even week (ADR 0019).** `week.ts` plans a normal week of the athlete's own plan; `balance.ts`
uses it to choose each day's extra work, scored by `coverage.ts`. `fixes.ts` turns a finding (a short
muscle, a left/right gap) into one plan change by trying it on that normal week first.

## 6. AI transport and coach (stages 08–09, 13)

- **Adapters** declare capabilities (`streaming`, `toolCalls`, `structuredOutput`, `vision`,
  `modelList`, `usage`). Implemented: Anthropic Messages via user gateway (preferred), Anthropic
  browser-direct (off by default, explicit risk acknowledgement, documented header), OpenAI-
  compatible chat completions via user gateway or explicitly configured loopback, and a
  deterministic mock adapter for tests. No adapter talks to the app's own origin.
- **Agent loop**: bounded steps, wall-clock and token budgets, AbortController cancellation,
  schema validation with limited repair attempts, tool allowlist, untrusted-text framing of notes
  and tool output, no network or mutation tools. Mutations are proposals with exact diffs against a
  base `rev`; accepting applies them in one audited transaction; stale proposals are invalidated.
- **Prepared questions** (`IntentDef.prepared`): the facts go out with the question, in one go and without
  tool calls, so the number of calls and the worst-case cost are known before the athlete confirms.
- **Second opinion (ADR 0026)**: `coach/caseFile.ts` builds the facts without APEX's answer,
  `coach/secondOpinion.ts` checks the reply sentence by sentence and compares it with APEX's own decision.
- **One privacy filter** (`coach/sharing.ts`) at the exit of every tool. The preview in Settings runs the same
  tools through the same filter (`coach/preview.ts`), so it shows what would really be sent.
- **Every reply is paid for**, also one that is cut off, declined or unreadable. `AiError.billed` carries what the
  provider reported, and `runAi` counts it toward the athlete's limits.
- **Offline/no-AI coach**: deterministic summaries and suggestions from the same analytics.
- **Ask APEX in place (stage 13, ADR 0015)**: a small button on Home (For you), Train, Plan, the
  workout header, Progress, lift detail, Resilience and session review opens a lazily loaded panel
  (bottom sheet on phones, side panel on desktop) listing that screen's one-tap actions
  (`screenIntents` filtered by `offerable`); the answer renders in the panel, so the screen and any
  running workout stay mounted. Proactive suggestions (`coach/suggestions.ts`) are pure and local;
  only a tap runs an action. Optional per-tier models (`tierModels`) are chosen by the athlete;
  routing never escalates.

## 7. PWA

- Manifest with local icons; custom service worker built by a small Vite plugin that injects the
  precache list and a content-hash version. Strategy: precache app shell; navigation requests →
  cached `index.html` when offline; cache-first for hashed assets; **never** cache cross-origin or
  non-GET requests (all AI traffic is cross-origin and bypasses the worker entirely).
- The offline copy downloads six files at a time, keeps what has arrived, and carries on with the
  rest after a dropped connection (`src/sw/fillCache.ts`). It is only used once complete. A page that
  loaded while the worker was taking over asks to be taken in, so its next screen opens without signal.
- Updates: a new worker waits; the UI offers "Update" only when no workout is in progress, and
  never reloads mid-workout. Old caches are deleted on activate. IndexedDB is untouched by updates.

## 8. Security headers

Defined once in `deploy/csp.json` and generated into `vercel.json` (and a production `<meta>` CSP)
by `scripts/generate-headers.mjs`; CI fails if they drift. Strict CSP: `default-src 'self'`,
`script-src 'self'` (no `unsafe-eval`, no inline), `style-src 'self'`, explicit `connect-src`,
`object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, plus HSTS, `nosniff`,
`Referrer-Policy: no-referrer`, a restrictive `Permissions-Policy` and COOP. See THREAT_MODEL.md.

## 9. Testing

Vitest for pure modules (golden hand-calculated fixtures + fast-check properties), repositories
(fake-indexeddb), and agent/transport (mock adapter + intercepted fetch). `eval/` scores the coaching
rules on simulated athletes with a known problem, apart from the gates. Playwright (mobile and
desktop Chromium projects) against the production build for journeys, offline, reload recovery,
cross-tab, export/restore, accessibility (axe) and network-capture privacy proofs. See TEST_PLAN.md.

## 10. Stage dependencies and implementation plan

| Stage | Depends on | Deliverable gate |
| --- | --- | --- |
| 00 product/architecture | — | these docs, ADRs, threat model, test plan, requirements matrix |
| 01 foundation | 00 | shell, DB/repos/migrations, export/import/backup, PWA, onboarding, demo |
| 02 exercise graph | 01 | catalog + graph + equipment + search/substitution |
| 03 workout execution | 01, 02 | full offline session runner, timer, plates, warm-ups, history/review |
| 04 analytics | 03 | e1RM/PR/goal/body/load metrics, charts, worker |
| 05 resilience | 02, 03, 04 | exposure, symptom check-ins, safety constraints, timers |
| 06 plateau | 04, 05 | status engine, diagnostics, ranked interventions |
| 07 planner | 02–06 | templates, time model, generator, adaptation, weekly review |
| 08 AI transport | 01 | adapters, vault, consent, budgets, CSP allowlist |
| 09 coach | 04–08 | tools, proposals, agent loop, memory, Coach UI |
| 13 AI experience (core) | 08, 09 | Ask APEX on every major screen, proactive local suggestions, per-tier models, setup checklist |
| 10 lab (flagged) | 06, 07, 09 | N-of-1 experiments (schema v7), exploratory transfer, plan comparison (ADR 0016) |
| 11 advanced (flagged) | 03 | typed/voice parsing, QR/NFC, video annotation, wake lock, imports |
| 12 release | all | audit, red-team, docs, final status |

Principle: a reliable workout logger ships first; optional features never block it.
