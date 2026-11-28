# APEX build status

Resume instructions for a fresh session: read `CLAUDE.md`, this file, then the next incomplete
prompt in `prompts/`. Run `npx -y npm@11.6.2 ci` (npm 10 cannot install this lockfile — see
ADR 0010), then `npm run verify` and `npm run e2e`.

## Stage status
| Stage | Status | Notes |
| --- | --- | --- |
| 00 product/architecture | ✅ complete | docs/ARCHITECTURE, DATA_DICTIONARY, THREAT_MODEL, DESIGN, TEST_PLAN, REQUIREMENTS, SCIENCE, adr/0001–0010 |
| 01 foundation | 🟡 core done | Vite/React/TS strict, Dexie v1 schema + audited repositories, onboarding (atomic, skippable), settings (profile/standards, goals, display, data, privacy, about), JSON/CSV export, encrypted backup, previewed transactional import, delete-all, storage persistence, demo DB isolation, custom SW (precache, offline nav, deferred update), CSP via headers + meta. Workout lock (Web Locks) wired in stage 03. |
| 02 exercise graph | ✅ complete | 82 curated exercises (competition lifts, variations, accessories, 25+ tendon/stability options) with muscles, tissue exposure, load conventions, timing, cues, cautions, evidence notes and source registry; graph (curated supports with phase/evidence, derived variation/transfer, symmetric similarity, fatigue overlap, equipment/tissue-aware substitution); comparable-lift keys; library/search/filters/favorites; detail with original body map; custom exercise editor; equipment inventory editor. |
| 03 workout execution | ✅ complete | Train hub (quick, single-lift, repeat last, saved templates, time budget), session runner (one-handed controls, plate math per side, dumbbell/stack stepping, warm-up ramp, timed holds with measured duration, unilateral L/R, assisted/band/bodyweight semantics, optional RIR/RPE, set types incl. bounded AMRAP), deadline rest timer (reload/lock safe, ±15 s, optional chime/vibration), idempotent logging, undo/edit/delete with audit, swap/skip/add/reorder, pause, time budget tracking, end-early reasons, set details (pain → stop prompt, sticking point, goal verification for singles), session review (PRs, duration breakdown from timestamps, hard sets), history calendar, Web Locks single-tab workout control, update prompt deferred during workouts, schema v2 (templates) with migration test, synthetic demo history. |
| 04 analytics | ✅ complete | e1RM (Epley/Brzycki/mean, configurable window, singles never inflated, RIR-adjusted shown separately); comparable series per session; Theil–Sen trends with minimum data + interval; forecast as hedged ranges only; goal status / 1,000 lb club (confirmed singles meeting saved standards, rolling vs same-day totals, estimates separate, planning targets that protect the bench goal); body-mass EWMA trend; DOTS (verified against OpenPowerlifting coefficients); weekly hard sets, muscle exposure proxy, intensity distribution, volume per comparable key, consistency streak; analytics Web Worker with revision-memoized client; Home dashboard (mockup-inspired), Progress, lift detail (actual vs estimate chart + table fallback, trend, forecast, best sets by reps), body weight screen, deterministic offline Coach insights; desktop sidebar layout. |
| 05 resilience | ⏳ | |
| 06 plateau | ⏳ | |
| 07 planner | ⏳ | |
| 08 AI transport | ⏳ | |
| 09 coach | ⏳ | |
| 10 lab | ⏳ optional | |
| 11 advanced interaction | ⏳ optional | |
| 12 release validation | ⏳ | |

## Tests actually run
### Stage 04 + brand (2026-11-28)
- `npx vitest run` — 23 files, 146 tests pass (adds robust stats incl. order-invariance property, series/trend/forecast, goal status and standards gating, supporting targets, weekly metrics, body trend golden + property, DOTS golden + clamping, dashboard over demo history, revision invalidation after an edit, deterministic insights, demo atomicity/rollback).
- `npx playwright test` — 63 pass, 1 skipped by design (desktop-only check in the mobile project): adds honest empty states for a new athlete, confirmed single vs estimate separation, chart table fallback + axe, goal totals separation, body-weight logging with undo, desktop sidebar.
- Visual review: screenshots of welcome, home dashboard (demo), lift detail, runner (rest), light and dark, mobile and desktop. Found and fixed: demo seeding raced the onboarding redirect (now one atomic transaction, profile written last); toasts covered the runner's controls (now top); rest panel too tall (now one row); data-table region not keyboard-focusable.

### Stages 02–03 (2026-11-28)
- `npx vitest run` — 18 files, 119 tests pass (adds catalog integrity/graph/substitution/comparability/search, plates golden + properties, warm-up golden + properties, rest timer, time model, e1RM golden + properties, PR detection incl. order-invariance property, session state, default prescriptions, session repository (idempotent double tap, deadline timer, edit/delete/undo audit trail, substitution, early end, soft delete/restore, repeat), schema v1→v2 migration from a frozen v1 DB, v1 export import, demo generator isolation).
- `npx playwright test` — 54/54 pass on mobile + desktop Chromium: adds exercise library flows (alias search, supporters with evidence, favorites, custom exercise, equipment-driven substitution, plate validation) and the workout flow (log + reload mid-rest + finish + review, double-tap idempotency, baseline-seeded rounded-down load + undo, timed hold + add + swap + skip, repeat from history, fully offline session with reload, single-tab workout lock, keyboard + axe on the runner), plus a wide-font 320 px layout check (CI font metrics).
- CI fix: the 320 px overflow failure on GitHub runners (wider system-ui font) was reproduced locally with DejaVu Sans and fixed (segmented options wrap).

### Stage 01 (2026-11-28)
- `npx tsc -b` — pass (app, sw, node configs).
- `npx eslint . --max-warnings=0` — pass.
- `npx vitest run` — 5 files, 32 tests pass (units, time/DST, ids, onboarding atomicity/rollback/demo source, export/import round-trip, idempotent re-import, checksum tamper, invalid-record rollback, forbidden keys, demo→real refusal, replace strategy, encrypted backup round-trip + wrong passphrase + KDF tamper, secret-like settings excluded, CSV formula injection).
- `npx vite build` — pass; `dist/sw.js` precache manifest verified (21 URLs incl. `/`).
- `npx playwright test` (mobile Pixel 7 + desktop Chromium, production preview with production headers) — 24/24 pass: onboarding + reload persistence, baseline provenance, offline onboarding via SW, export→delete-all→restore UI round-trip, corrupted import rejected, cross-tab settings propagation, demo isolation, no horizontal overflow at 320/375/430 px, axe (WCAG 2.2 AA serious/critical) on welcome/home/settings light+dark, CSP header blocks unknown origins.
- `node scripts/secret-scan.mjs` — pass.

## Decisions
See `docs/adr/` (0011: creator-directed blue/black palette and jaredvogler.com identity). Key: Vite + React SPA, Dexie + Zod, canonical kg + entered values, demo DB
isolation, custom SW, single-source CSP allowlist, gateway-preferred AI transport, SVG charts,
pure deterministic domain, npm 11 lockfile.

## Feature flags
_(none yet)_

## Known limitations
- Safari/WebKit not testable in this container (no Playwright WebKit); physical iPhone testing
  outstanding.

## Next tasks
- Stage 05 resilience (tendon exposure, symptom check-ins, safety gates, resilience view on Home, tempo guide/isometric timer).
- Then 06 plateau, 07 planner, 08 transport, 09 coach, 10–11 flagged, 13 seamless AI + branding completion, 12 release validation.
