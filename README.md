# APEX — Strength intelligence

**by [jaredvogler.com](https://jaredvogler.com)**

APEX is a local-first strength-training web app (installable PWA) built around a 1,000 lb
squat + bench + deadlift total with a 315 lb bench, in 50-minute workouts that include warm-ups,
rests and tendon work. It plans workouts that fit your time, logs sets one-handed and offline,
says what holds you back and offers one change for it, keeps actual lifts apart from estimates,
watches tendon load and symptoms conservatively, and can optionally use an AI coach that only sees
what you allow. No account. Your training data stays in this browser.

[Open APEX Fitness](https://jaredvogler.com/apex-fitness) · [Project overview](https://jaredvogler.com/side-quests/apex-fitness) · [Product review](docs/PRODUCT_REVIEW.md)

Optional features are available in **Settings → Labs**.

## What it does
- **Home**: today's workout with its weights and minutes, and one button to start it. One tap for less
  time, a run-down day or pain.
- **Workout**: one button that logs, starts a hold, resumes or finishes; warm-up ramps, plate math per
  side, a rest timer that survives reloads and screen locks, any set corrected or undone, and the rest of
  the workout fitted to the minutes you have left without cutting warm-ups or rests.
- **Plan**: a weekly plan that adds weight as you follow it. Change any exercise for today or for every
  week, with undo. Spare minutes go to muscles the week leaves short, and each lift gets its tendon work.
- **Goals**: a total, a lift, a muscle, tendons or training days. Dates come with odds, the plan puts
  goals first, and only a confirmed single reaches a strength goal.
- **What's holding you back**: one ranked answer from everything in the log (pain, missed workouts, too
  little time, stalled lifts, a weak lift, muscle or side), with its evidence, the likely cause and one
  change that fits your week. Stalls come with odds, or "not clear yet".
- **Progress**: one estimated max per lift with its trend, confirmed singles versus estimates, lifts
  compared with each other and left with right, body weight and composition (FFMI), muscle and tendon maps.
- **Resilience**: tissue exposure, symptom check-ins with conservative safety gates (monitor /
  caution / stop / urgent), restrictions, short conditioning that skips affected areas.
- **Weekly review**: what you did, whether the last four weeks went as forecast, and one decision for the
  week ahead. Worked out on the device; your AI can add a second opinion.
- **Ask APEX / Coach**: one-tap questions on every main screen, answered on the device without AI or
  by your own AI connection; answers cite your records; changes are only proposals you accept.
- **Labs (optional, off by default)**: Strength lab (N-of-1 experiments), typed/spoken set entry,
  body-weight import from a CSV or Apple Health export.

## Log a workout on paper

1. [Download the APEX workout log](public/apex-workout.pdf) or open **Train → Paper workout**.
   Print page 1 for each workout. Keep page 2 as an exercise reference.
   The [12-page packet](docs/apex-workout-packet.pdf) includes a worked example, the same
   codes and ten blank logs for single-sided printing.
2. Fill in the date, 24-hour local start time, minutes and unit. Use dark ink and one digit per
   box. Enter one set per line. For 135 lb leave the tenths box empty. For 52.5 kg write 52
   before the dot and 5 after it. Mark warm-ups and sides with X. Use 00 for a custom exercise.
   For an optional weigh-in, write your body weight at the top in the same units as your lifts.
3. In **Train → Paper workout**, take a photo or choose one later. Include all four corners.
   APEX reads the boxes on your device, even offline after the app has cached once.
4. Compare every set with the photo, including rows without warnings. Check or clear the
   body weight, correct mistakes and type any notes or names. Confirm and save. The session
   appears in **History** and your weigh-in in **Progress → Body weight**.
   Leaving the screen discards the photo and draft.

If the scanner cannot align the sheet you can still type from the photo. The same option
works for a regular notebook. Only APEX log boxes support automatic recognition.

## Local development
Requirements: Node 22+, and npm 11.6.2 for installs (the lockfile needs it — see ADR 0010).

```bash
npx -y npm@11.6.2 ci
```

```bash
npm run dev
```

Open http://localhost:5173. To try it without entering anything, choose **Explore with demo data**
on the welcome screen (a separate, clearly labelled demo database).

## Tests and quality gates

```bash
npm run verify
```

`verify` runs lint (ESLint, zero warnings), strict type-checking, Vitest unit/property tests, the
production build (with a check that `vercel.json` headers match `deploy/csp.json`) and a secret scan.

```bash
npm run build && npm run e2e
```

Playwright runs every journey on a mobile (Pixel 7) and a desktop Chromium project against the
production build served with production headers. CI (`.github/workflows/ci.yml`) runs `npm ci`,
lint, typecheck, tests, build, the secret scan, `npm audit --omit=dev` and the e2e suite.

```bash
npm run eval:coach
```

Scores APEX's own coaching on simulated athletes with a known problem. `npm run eval:ai` does the same for
an AI's second opinion: it says what that would cost and sends nothing until you set a limit and a key. See
[docs/TEST_PLAN.md](docs/TEST_PLAN.md).

## Install on a phone
- **iPhone/iPad (Safari)**: open the site, tap Share → **Add to Home Screen**. Data lives in that
  home-screen app's storage; Safari may evict website data that is not used for weeks, so keep
  backups. Voice entry and vibration depend on what iOS allows.
- **Android (Chrome)**: menu → **Install app**.
- After the first visit the app works offline, including whole workouts.

## Backup and restore
Settings → **Data & backup**: export JSON (everything), CSV (sets), or an **encrypted backup**
(AES-GCM, passphrase you choose); restore with a preview of what will change, applied in one
transaction. AI settings and credentials are never included in exports. **Delete all data** removes
the training database, the AI database, caches and preferences on this device.

## AI coach: modes and trust boundaries
AI is optional and off by default; everything else works without it. Requests go straight from
your browser to the connection you choose — never through the APEX website or Vercel.
- **Your gateway (recommended)**: a small server you run keeps the provider key; APEX holds a scoped,
  expiring token. Reference implementation and contract: [gateway/](gateway/) and
  [docs/AI_GATEWAY.md](docs/AI_GATEWAY.md).
- **Direct to Anthropic (advanced)**: your API key in this browser after an explicit risk
  acknowledgement, using the provider's documented browser mode.
- **Model on this computer**: an OpenAI-compatible local server (e.g. Ollama, LM Studio).
- **OpenAI-compatible gateway**: your gateway in front of another provider. Raw OpenAI secret keys
  are refused in the browser.

Credentials are kept in memory by default (optional passphrase-encrypted persistence, bound to the
endpoint). You choose which data categories may be shared, see a preview, confirm the destination
and worst-case cost before the first request, and set per-request/session/month spending limits.
The AI explains and proposes; deterministic code does all math and safety checks, and nothing
changes without your confirmation. New Anthropic configurations use Haiku 5.5 for quick
answers and Sonnet 5.5 for reviews, projections and plans. To apply the same routing to a saved
connection, open Settings → AI coach → Model per question type → Use cost-saving models.
A gateway or local model origin must be added to `deploy/csp.json` (then `npm run headers:generate`) and redeployed. Details: [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## Restrictions and safety
APEX is not medical advice and does not diagnose. Red-flag symptoms (sudden pop, major weakness,
numbness, rapid swelling…) pause training and tell you to get checked. Clinician or self-set
restrictions (avoid, no progression, max load) are enforced by the planner and the workout screen.
Rest timers and plans are guides; your judgment overrides them.

## Exercise-science references
Methods, sources, confidence and explicit non-claims: [docs/SCIENCE.md](docs/SCIENCE.md).

## Deployment (static, Vercel) — run only when authorized
The app is a static Vite build; Vercel serves files only (no functions, no server-side data).
`vercel.json` sets: framework `vite`, install `npx -y npm@11.6.2 ci`, build `npm run build`,
output `dist`, SPA rewrites, and security headers (CSP from `deploy/csp.json`, HSTS, nosniff,
no referrer, permissions policy, `sw.js` not cached). Steps:
1. Import the repository in Vercel (framework preset **Vite**; the settings above come from `vercel.json`).
2. If you use a gateway or local model, add its origin to `deploy/csp.json`, run `npm run headers:generate`, commit.
3. Deploy a **preview** and run through the release checklist below; then promote to production.

Each origin has its own browser storage: data on a preview URL is separate from production, and
moving to a new domain starts empty — export from the old origin and restore on the new one. The
service worker versions its cache per build and never reloads during a workout.

## Release checklist
- [ ] `npx -y npm@11.6.2 ci && npm run verify` passes; `npm run build && npm run e2e` passes.
- [ ] CI green on the release commit; `npm audit --omit=dev` shows no high-severity issues.
- [ ] Preview deployment: install as PWA, complete an offline workout, export → delete all → restore.
- [ ] Headers on the preview match `deploy/csp.json`; no requests to third parties in DevTools.
- [ ] If AI is offered: gateway origin allowlisted; connection test passes; spending limits set.
- [ ] Physical iPhone (Safari/PWA) check of the workout flow (not testable in CI).
- [ ] BUILD_STATUS updated with what was verified and what was not.

## Repository guide
- `src/domain` — pure, deterministic logic (analytics, planner, safety, plateau, lab, parsers).
- `src/data` — IndexedDB (Dexie) schema, migrations, audited repositories, export/import.
- `src/ai`, `src/coach` — AI transport boundary, consent/budget gates, coach tools and agent.
- `src/features`, `src/ui`, `src/app` — screens, components, routing, PWA wiring.
- `eval/` — scores the coaching rules, and an AI's second opinion, on simulated athletes.
- `docs/` — architecture, ADRs, data dictionary, threat model, test plan, requirements traceability.

## Building with Claude Code
This repository was built from the prompt series in [prompts/](prompts/) with [CLAUDE.md](CLAUDE.md)
as the master instructions. To resume: "Read CLAUDE.md, docs/BUILD_STATUS.md and the next incomplete
prompt. Resume implementation, run the relevant tests, and update status."

| Stage | File |
| --- | --- |
| Master | [CLAUDE.md](CLAUDE.md) |
| 00 | [00-product-architecture](prompts/00-product-architecture.md) |
| 01 | [01-foundation](prompts/01-foundation.md) |
| 02 | [02-exercise-graph](prompts/02-exercise-graph.md) |
| 03 | [03-workout-execution](prompts/03-workout-execution.md) |
| 04 | [04-strength-analytics](prompts/04-strength-analytics.md) |
| 05 | [05-resilience-engine](prompts/05-resilience-engine.md) |
| 06 | [06-plateau-diagnostics](prompts/06-plateau-diagnostics.md) |
| 07 | [07-workout-optimizer](prompts/07-workout-optimizer.md) |
| 08 | [08-ai-transport-security](prompts/08-ai-transport-security.md) |
| 09 | [09-coach-agent](prompts/09-coach-agent.md) |
| 10 | [10-strength-laboratory](prompts/10-strength-laboratory.md) |
| 11 | [11-advanced-interaction](prompts/11-advanced-interaction.md) |
| 13 | [13-seamless-ai-experience](prompts/13-seamless-ai-experience.md) — core AI UX and branding |
| 12 | [12-release-validation](prompts/12-release-validation.md) — executed last |

This public repository contains no personal training history, credentials or health records.
