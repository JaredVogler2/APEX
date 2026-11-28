# APEX build status

Resume instructions for a fresh session: read `CLAUDE.md`, this file, then the next incomplete
prompt in `prompts/`. Run `npx -y npm@11.6.2 ci` (npm 10 cannot install this lockfile — see
ADR 0010), then `npm run verify` and `npm run e2e`.

## Stage status
| Stage | Status | Notes |
| --- | --- | --- |
| 00 product/architecture | ✅ complete | docs/ARCHITECTURE, DATA_DICTIONARY, THREAT_MODEL, DESIGN, TEST_PLAN, REQUIREMENTS, SCIENCE, adr/0001–0010 |
| 01 foundation | 🟡 core done | Vite/React/TS strict, Dexie v1 schema + audited repositories, onboarding (atomic, skippable), settings (profile/standards, goals, display, data, privacy, about), JSON/CSV export, encrypted backup, previewed transactional import, delete-all, storage persistence, demo DB isolation, custom SW (precache, offline nav, deferred update), CSP via headers + meta. Workout lock (Web Locks) wired in stage 03. |
| 02 exercise graph | ⏳ | |
| 03 workout execution | ⏳ | |
| 04 analytics | ⏳ | |
| 05 resilience | ⏳ | |
| 06 plateau | ⏳ | |
| 07 planner | ⏳ | |
| 08 AI transport | ⏳ | |
| 09 coach | ⏳ | |
| 10 lab | ⏳ optional | |
| 11 advanced interaction | ⏳ optional | |
| 12 release validation | ⏳ | |

## Tests actually run
### Stage 01 (2026-11-28)
- `npx tsc -b` — pass (app, sw, node configs).
- `npx eslint . --max-warnings=0` — pass.
- `npx vitest run` — 5 files, 32 tests pass (units, time/DST, ids, onboarding atomicity/rollback/demo source, export/import round-trip, idempotent re-import, checksum tamper, invalid-record rollback, forbidden keys, demo→real refusal, replace strategy, encrypted backup round-trip + wrong passphrase + KDF tamper, secret-like settings excluded, CSV formula injection).
- `npx vite build` — pass; `dist/sw.js` precache manifest verified (21 URLs incl. `/`).
- `npx playwright test` (mobile Pixel 7 + desktop Chromium, production preview with production headers) — 24/24 pass: onboarding + reload persistence, baseline provenance, offline onboarding via SW, export→delete-all→restore UI round-trip, corrupted import rejected, cross-tab settings propagation, demo isolation, no horizontal overflow at 320/375/430 px, axe (WCAG 2.2 AA serious/critical) on welcome/home/settings light+dark, CSP header blocks unknown origins.
- `node scripts/secret-scan.mjs` — pass.

## Decisions
See `docs/adr/`. Key: Vite + React SPA, Dexie + Zod, canonical kg + entered values, demo DB
isolation, custom SW, single-source CSP allowlist, gateway-preferred AI transport, SVG charts,
pure deterministic domain, npm 11 lockfile.

## Feature flags
_(none yet)_

## Known limitations
- Safari/WebKit not testable in this container (no Playwright WebKit); physical iPhone testing
  outstanding.

## Next tasks
- Stage 01 foundation.
