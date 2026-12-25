# Requirements traceability

Status legend: ✅ implemented + tested · 🟡 partial (see note) · ⏳ planned · 🚩 flagged/optional ·
❌ not done. "Tests" names the test file(s) or Playwright spec that verifies the row.

## Immutable constraints (CLAUDE.md)
| ID | Requirement | Implementation | Tests | Status |
| --- | --- | --- | --- | --- |
| C1 | Vercel serves static assets only; no data/keys/chat/video to Vercel functions, analytics, logs, gateways | static build, `vercel.json` headers only; app refuses its own origin and `*.vercel.app` as AI endpoints; `.vercelignore` excludes `gateway/` | `ai.spec.ts` network capture (static host only receives GETs without credentials; only two origins contacted), `origins.test.ts` | ✅ |
| C2 | No secrets in source/env/URLs/telemetry/errors/backups/fixtures | secret scan; boundary-only credential injection; scrubbed errors; no query strings in endpoints; keys built at runtime in tests | `scan:secrets`, `vault.test.ts`, adapter tests (echoed key scrubbed), `ai.spec.ts` (storage/cache/export/console audit) | ✅ |
| C3 | IndexedDB local data, offline-first, no account | Dexie, SW | foundation.spec, session.spec offline | ✅ |
| C4 | Explicit opt-in minimal context to provider/gateway | per-category consent (all off), egress guard, minimized context builder, preview | `consent.test.ts`, `client.test.ts`, `ai.spec.ts` preview | ✅ |
| C5 | Gateway preferred; browser-direct only where documented + risk ack; no raw OpenAI secret in browser | gateway default; Anthropic direct after acknowledgement (SDK browser header); OpenAI hosts and provider-shaped gateway tokens refused | `anthropic.test.ts`, `origins.test.ts`, `vault.test.ts`, `ai.spec.ts` | ✅ |
| C6 | Session-memory credentials default; optional passphrase-encrypted persistence | `CredentialVault` (memory default; AES-GCM/PBKDF2 600k; origin-bound; auto-lock) | `vault.test.ts`, `ai.spec.ts` | ✅ |
| C7 | Deterministic, tested math/safety/timing/records/state | `src/domain` (pure, lint-enforced layering) | domain unit + property tests (strength, timing, resilience, plateau, planner) | ✅ |
| C8 | LLM proposals only; user approves; rejected plan cannot change data | `coach/proposals.ts` (deterministic builders, Zod re-validation, apply once, stale refusal) | `coach.test.ts` proposals, `coach.spec.ts` accept/decline | ✅ |
| C9 | 50 min includes warm-up/setup/rest/transitions/tendon work; trim lower priorities, never compress safety | planner time model | `timeModel.test.ts`, `planner.test.ts` budgets | ✅ |
| C10 | One-handed, accessible, minimal typing, works without network/API key | session runner | session.spec | ✅ |
| C11 | No invented athlete history; demo isolated and labelled; actual vs estimated separate | demo DB (atomic), initialDraft never invents loads, goals count confirmed singles only | demo.test, state.test, analytics.test, progress.spec | ✅ |
| C12 | No personal data in public repo | synthetic fixtures only | `scan:secrets` (CI) | ✅ |

## Stage acceptance criteria
| ID | Stage | Acceptance criterion | Tests | Status |
| --- | --- | --- | --- | --- |
| S00.1 | 00 | Architecture diagram, data dictionary, wireflow/design tokens, ADRs, test plan, requirements matrix | docs/ | ✅ |
| S00.2 | 00 | Threat model covering all listed topics | THREAT_MODEL.md | ✅ |
| S00.3 | 00 | Sourced science references with confidence and scope | SCIENCE.md | ✅ |
| S01.1 | 01 | Production build | build gate | ✅ |
| S01.2 | 01 | Onboarding works offline after initial load | foundation.spec offline | ✅ |
| S01.3 | 01 | Records survive reload and migration | profile.test, migrations.test, foundation.spec | ✅ |
| S01.4 | 01 | Backup round-trip, bad import rollback | exportImport.test, foundation.spec | ✅ |
| S01.5 | 01 | Cross-tab tests | foundation.spec (settings), session.spec (workout lock) | ✅ |
| S01.6 | 01 | 320–430 px mobile and desktop usable | foundation.spec overflow (incl. wide font) | ✅ |
| S01.7 | 01 | No server API required | all e2e run against static preview; `ai.spec.ts` network capture | ✅ |
| S02.1 | 02 | Seeded catalog with sources, valid refs, unique IDs | catalog.test | ✅ |
| S02.2 | 02 | Exercise search within two taps | Train → Exercise library (search field); exercises.spec | ✅ |
| S02.3 | 02 | Substitutions respect equipment and restrictions | catalog.test, exercises.spec | ✅ (restriction wiring to symptoms in stage 05) |
| S02.4 | 02 | Machine comparability, conversion, graph relationship tests | catalog.test, mass.test | ✅ |
| S03.1 | 03 | Full session with no internet/API | session.spec offline | ✅ |
| S03.2 | 03 | Reload midway preserves timer and sets | session.spec, restTimer.test | ✅ |
| S03.3 | 03 | Duplicate tap idempotent | sessions.test, session.spec | ✅ |
| S03.4 | 03 | Screen reader and one-hand flow | session.spec (axe + keyboard); controls in bottom panel | ✅ (physical screen-reader pass outstanding) |
| S03.5 | 03 | Edge cases and edit/undo tested | sessions.test | ✅ |
| S03.6 | 03 | 50-minute default includes all overhead | timeModel.test, state.test | 🟡 planner fixtures in stage 07 |
| S04.1 | 04 | Hand-calculated golden fixtures | e1rm.test, analytics.test, body.test, robust.test | ✅ |
| S04.2 | 04 | Property tests (units, invariance, duplicates) | analytics.test, prs.test, robust.test, body.test, sessions.test (idempotency) | ✅ |
| S04.3 | 04 | Real vs estimated separation | goals (estimates never achievements), progress.spec | ✅ |
| S04.4 | 04 | Sparse/irregular data, performant histories | series trend minimums, worker + memoized client | ✅ (very long history perf check in stage 12) |
| S04.5 | 04 | Charts driven by actual records only | progress.spec empty states, dashboard.ts | ✅ |
| S05.1 | 05 | Timed/tempo and standard sets logged | `sessions.test.ts`, `session.spec.ts` (timed hold), `resilience.spec.ts` (tempo boxes) | ✅ |
| S05.2 | 05 | Exposure computed once (no double counting) | `resilience.test.ts` overlap golden (6.8 units) | ✅ |
| S05.3 | 05 | Next-day check-in, no-data states | `pendingCheckins` tests; "No recent data"/"No check-ins yet" UI; `resilience.spec.ts` | ✅ |
| S05.4 | 05 | Pain flags block affected prescriptions | `checkExercise` tests; runner banner + safe-only swap e2e; conditioning excludes constrained tissues | ✅ |
| S05.5 | 05 | Overlapping loading and symptom escalation scenarios | `resilience.test.ts` escalation/resolution, caution lapse, clinician review, urgent | ✅ |
| S05.6 | 05 | Symptom entry optional, private, deletable | local-only repository, audit without details, permanent delete e2e | ✅ |
| S05.7 | 05 | Clinician/self restrictions honored | restriction tests; avoid-restriction e2e | ✅ |
| S05.8 | 05 | Tempo guide and isometric timer with optional sound | `TempoGuide` (sound/vibration cues), `HoldTimer` (chime/vibration) | ✅ |
| S05.9 | 05 | Typed exposure + constraints for optimizer/coach | `useResilience()` → `TissueExposure` map + `SafetyConstraints` | ✅ |
| S06.1 | 06 | Synthetic histories: stagnation, noisy growth, bad session, inconsistent RIR, deload, machine change, symptoms, sparse, edits | `engine.test.ts` (13 scenarios incl. regression, lighter period, same-load reps, configurable thresholds) | ✅ |
| S06.2 | 06 | No unsupported diagnosis; traceable evidence; reproducible; configurable thresholds | `report.test.ts` (evidence for/against/missing on every hypothesis, sticking points labelled hypotheses, deterministic context), dated session links in UI | ✅ |
| S06.3 | 06 | Ranked conservative, reversible interventions; never progress load under symptoms/restrictions | `report.test.ts` safety cases; one active change per lift (`interventions.test.ts`) | ✅ |
| S06.4 | 06 | UI: status, why flagged, linked sets, evidence, recommended test + review date, accept/reject | `plateau.spec.ts` (seeded stalled history: accept / stop / not now / deload, axe, 320 px) | ✅ |
| S06.5 | 06 | Offline deterministic recommendations + typed diagnostic context for the LLM | `toDiagnosticContext` (numbers, labels, record IDs; no free text) | ✅ |
| S07.1 | 07 | Fixtures for 20/30/50/75 min, unknown baseline, unavailable bench, missed reps, symptoms, low readiness, short sessions, progress, plateau | `planner.test.ts` (27 tests) | ✅ |
| S07.2 | 07 | Time accounting, no duplicate exposure, safety precedence; offline | `planner.test.ts` (time model equality, unique exercises per template day, blocked/urgent/hold cases); pure + local data only | ✅ |
| S07.3 | 07 | Program/block model, templates, progression policies, versioned plans | `templates.ts`, `progression.ts`, schema v5 `programs` (`programs.test.ts`, migration test) | ✅ |
| S07.4 | 07 | In-session adaptation with reasons; consequential changes confirmed; safety never bypassed | `adapt.ts` tests; runner `AdaptNotice` (apply only on tap); `plan.spec.ts` missed-set flow | ✅ |
| S07.5 | 07 | Weekly review: adherence, planned vs actual, missed days not stacked | `weekly.ts` tests; Plan screen "This week" | ✅ |
| S08.1 | 08 | Real documented adapter + mock adapter tests | `anthropic.test.ts` (official SDK through the boundary: direct + gateway, streaming, structured output, refusal, 401/429/spend cap, network, origin, abort, malformed, models), `openaiCompatible.test.ts`, `client.test.ts` (mock adapter) | ✅ |
| S08.2 | 08 | Network interception: no key/training data to Vercel | `ai.spec.ts` (all requests recorded; static host receives only credential-free GETs; provider request carries only the test prompt) | ✅ |
| S08.3 | 08 | Secrets absent from exports/storage/logs; vault round-trip | `vault.test.ts` (round-trip, tamper, wrong passphrase, lock, auto-lock), `ai.spec.ts` (localStorage, sessionStorage, every IndexedDB store, Cache Storage, JSON export, console) | ✅ |
| S08.4 | 08 | Failed CORS → no proxy fallback; malformed/aborted streams handled | adapter tests + `ai.spec.ts` (aborted request → error, only provider origin contacted; malformed stream → error) | ✅ |
| S08.5 | 08 | No live paid test without explicit authorization | all provider traffic in tests is intercepted or faked; BUILD_STATUS states no live call was made | ✅ |
| S08.6 | 08 | Settings: off by default, connections, trust boundary, model validation (models endpoint or manual), connection test, rotate/delete, consent, budgets, troubleshooting | `SettingsAi` + `ai.spec.ts` (off by default, direct flow, refusals, preview, axe, 320–430 px) | ✅ |
| S08.7 | 08 | Custom endpoint requires CSP allowlist; HTTPS; no URL secrets; no redirects with credentials; loopback only when configured | `origins.test.ts`, boundary tests, `ai.spec.ts` refusal | ✅ |
| S08.8 | 08 | Local per-call/session/month budgets enforced before sending; usage + cost estimate | `budget.test.ts`, `client.test.ts` | ✅ |
| S08.9 | 08 | Documented gateway contract, reference gateway, unsupported providers, manual setup | `docs/AI_GATEWAY.md`, `gateway/` (+ `apex-gateway.test.ts`) | ✅ |
| S09.1 | 09 | End-to-end mock tool loop; evidence IDs resolve | `coach.test.ts` (native loop + structured fallback with the mock adapter; every tool ref resolves), `coach.spec.ts` (official SDK tool loop against an intercepted provider; evidence drill-down) | ✅ |
| S09.2 | 09 | Injection tests; invalid weights/time/pain blocked | `coach.test.ts` (injected note delivered as delimited data, obeying model still only creates a pending proposal; load range, unit/plausibility, missing load, safety pause, infeasible time, unknown template) | ✅ |
| S09.3 | 09 | Accepted diff applied once; rejection no state change | `coach.test.ts` (plan change once, stale refusal, declined no change, set log once under concurrent accepts), `coach.spec.ts` | ✅ |
| S09.4 | 09 | Provider unavailable fallback; deletion and consent tests | `coach.test.ts` (network failure → on-device answer, consent mid-loop, memory only with notes consent, thread/memory deletion without audit text), `coach.spec.ts` (failed request → on-device summary; nothing shared → only the question leaves) | ✅ |
| S09.5 | 09 | Local read tools with schemas/bounds/provenance; proposal tools; no filesystem/shell/HTTP/credential tools | `coach/tools.ts` (14 read + 4 proposal tools, Zod inputs) | ✅ |
| S09.6 | 09 | Bounded loop: steps, time, tokens, cancellation, repair limit | `coach.test.ts` (step limit, budget reservation, cancel, one repair) | ✅ |
| S09.7 | 09 | Memory with view/edit/delete; no unverified facts promoted; no hidden reasoning stored | `MemoryCard`, `coach.ts` repository, schema v6 | ✅ |
| S09.8 | 09 | Coach tab: starters, conversation, evidence drill-down, action cards, workout preview; post-session review opt-in; cost shown | `CoachScreen`, `CoachThread`, `AnswerCard`, `ProposalCard`, `EvidenceSheet`, scope sheet; `coach.spec.ts` | ✅ |
| S09.9 | 09 | Live provider verification | requires an authorized key and paid requests | ⏳ outstanding (not run) |
| S10.1 | 10 | Known-improvement, no-effect, confounded, sparse cases; incompatible records excluded | `domain/lab/lab.test.ts` (improvement, no effect, decline, pre-existing trend not credited, confounded by body weight + plan change, technique/symptoms veto, sleep caution, sparse with exact missing count, incompatible keys excluded and counted, paused days excluded, regression to the mean, determinism) | ✅ |
| S10.2 | 10 | Experiment record with hypothesis, baseline window, one variable, outcome, safety, review date, adherence, confounders, results, decision; pause; keep/modify/revert | schema v7 `experiments`, `repositories/experiments.ts`; `experiments.test.ts` (one linked plan change, one per lift, atomic refusal, pause/resume moves the review, revert/modify/stop roll the plan change back, keep leaves it, training data untouched, delete only when finished, v6 import) | ✅ |
| S10.3 | 10 | Exploratory transfer associations with trend, shared fatigue, sparse data and multiple comparisons handled; testable suggestions, no transfer coefficient | `domain/lab/transfer.ts`; tests (lagged association, shared trend is not a link, sparse listed, chance caution) | ✅ |
| S10.4 | 10 | Deterministic plan A vs B comparison (time fit, workload) with stated assumptions; no gain forecasts; agent proposes only | `domain/lab/compare.ts` + tests; coach `get_experiments` is read-only | ✅ |
| S10.5 | 10 | Lab UI: cards with status, timeline, results, keep/modify/revert, pause; surfaced only when due; local unless AI consent | `LabScreen` (flag `lab`), Home suggestion when due (`coach/lab.test.ts`), `lab.spec.ts` (off by default, Start-only plan change, pause/resume, revert rolls back, no network, comparison + links state limits, axe, 320 px) | ✅ |
| S11.1 | 11 | Voice/typed logging: capability detection, disclosure of remote speech processing, typed fallback, parse units/exercise/reps/RIR/side/set type, clarify ambiguity, preview + confirm, never auto-log, denial handled | `domain/input/parseSet.ts` + 7 tests (prompt example, gym shorthand, kg/lb, RPE/RIR, effort vs side, set types, body weight, holds, questions instead of guesses, leftovers, determinism); `SetEntrySheet` (flag `voice`); `input.spec.ts` (preview, incomplete → question and disabled, other exercise → refused, logged only on confirm; voice disclosure before first use, one tap starts listening, text only, nothing logged from speech; denied microphone explained, typing still works; axe) | ✅ |
| S11.2 | 11 | Bodyweight import from a user-selected file; no direct Apple Health claim; validate and dedupe; manual input stays | `domain/body/importWeights.ts` + 4 tests (CSV headers/units, ambiguous/impossible/future/implausible/repeated rows refused with reasons, Apple Health records with time zones, dedupe vs logged); streaming read for large exports; `BodyImport` preview + confirm (flag `bodyImport`); `input.spec.ts` (CSV + XML, re-import finds nothing new) | ✅ |
| S11.3 | 11 | Optional screen wake lock with graceful fallback; no keep-awake guarantee | `useWakeLock` (only while a workout is open, re-acquired on return, silent fallback), Display & timer switch disabled with a reason when unsupported; `input.spec.ts` (requested only in a workout when on; unsupported explained) | ✅ |
| S11.4 | 11 | QR/NFC equipment links | Not built: flag `equipmentTags` reserved and hidden (no non-functional buttons). | ⏳ not implemented |
| S11.5 | 11 | On-device video technique analysis | Not built: pose models could not be validated here; flag `videoAnnotation` reserved and hidden. No media is captured or uploaded anywhere. | ⏳ not implemented |
| S12.1 | 12 | Clean install, all gates, offline, privacy, security review, docs | BUILD_STATUS "Stage 12 release report"; `release.spec.ts` (attribution, full-tour network capture, SW cache inspection); `perf.test.ts`; README rewrite (dev, tests, PWA install, backup, AI modes, deployment, release checklist) | ✅ automated gates; ❌ WebKit / physical iPhone / live provider not tested |

## Stage 13 (core, executed before 12)
| ID | Requirement | Status |
| --- | --- | --- |
| S13.1 | APEX — by jaredvogler.com identity: local logo/icons/metadata, signature on welcome/About/Settings/desktop footer, intentional link only | ✅ brand (ADR 0011); link-only behavior to be re-verified in stage 12 network capture |
| S13.2 | Creator palette: blues/blacks, dark + light themes (supersedes green suggestion) | ✅ |
| S13.3 | Contextual one-tap AI actions ≤ 2 taps on every major screen, no typing, never obstruct workout controls; timer, drafts and scroll preserved on open/dismiss | ✅ Ask APEX on Home (For you), Train, Plan, workout header, Progress, lift detail, Resilience, session review (+ Coach tab); bottom sheet on phones, side panel on desktop; actions filtered by local data availability (`screenIntents` + `offerable`). `stage13.test.ts` (valid actions per screen, current exercise/lift/session IDs, clamped minutes, availability); `ask-apex.spec.ts` (two taps per screen on device with no network, 320 px fit, rest timer keeps counting and unsaved reps kept after open/close, entry point above the logging controls, focus returns) |
| S13.4 | Intent registry, consent at tool egress, reasoning modes/tiers, budget reservations, proactive local suggestions (launch, set/session completion, plateau change, review week, check-in; dedupe, dismiss/snooze, stale invalidation, safety first; ≤ 1 contextual suggestion in a workout); no paid request without an explicit tap | ✅ registry + tools (stages 08–09) plus 10 Stage 13 intents and 3 in-workout tools; `coach/suggestions.ts` (pure, state-keyed IDs, priority sort, safety cannot be hidden, snooze 3 days / dismiss until expiry); the workout screen shows only the single deterministic adjustment notice. `stage13.test.ts` (ordering, review within 36 h once, safety first, snooze/dismiss/new situation, plateau → Investigate); `ask-apex.spec.ts` (Not now persists across reload, tap reviews in place, reviewed sessions not re-suggested; with AI configured nothing is sent on launch, set completion or suggestions) |
| S13.5 | AI connection wizard, locked/offline/failed recovery | ✅ Settings → AI coach setup checklist (connection, credential, model, test, sharing, limits) with real state and jump-to-section; Ask APEX status line (off / offline / locked / needs credential → on-device answers + "Fix in Settings"), working/stop, error + hint + on-device fallback, budget and insufficient-data states. `ask-apex.spec.ts`, `ai.spec.ts`, `coach.spec.ts` |
| S13.6 | Fast/Balanced/Deep preference plus optional model per LIVE/ANALYST/STRATEGIST tier; selected model and estimated cost shown; no automatic escalation | ✅ `tierModels` (Anthropic connections; new configuration routes quick answers to Haiku and analysis/planning to Sonnet, saved settings can use the cost-saving preset); cost estimate before first use follows the tier model. `stage13.test.ts` (routing, old settings still load, quick question sent to and priced at the quick model); `ask-apex.spec.ts` (live request body carries `claude-haiku-5-5`) |

## Usability and coaching overhaul (2026-12-25)
| ID | Requirement | Verification | Status |
| --- | --- | --- | --- |
| O1 | Following the plan makes it progress; every athlete starts with a plan (ADR 0017) | `followPlan` 8-week simulations of every template, `progression.test.ts`, `plan.integration.test.ts`, `plan.spec.ts` | ✅ |
| O2 | One editable plan: change an exercise, its sets or its days for today or every week; every suggestion is the same kind of change with a reason, an aim and a review; accept, decline, stop and undo (ADR 0018) | `edits.test.ts`, `changes.test.ts`, `fit.test.ts`, `swapOptions.test.ts`, `planEdits.test.ts`, `planActions.test.ts`, `planEdit.test.ts` (coach proposal), v8 → v9 migration test, `plan-changes.spec.ts` | ✅ |
| O3 | The plan corrects imbalances: optional minutes go to muscles the week leaves short, a short muscle or a clear left/right gap offers one plan change with its cost, and it says when there is no room (ADR 0019) | `balance.test.ts`, `fixes.test.ts`, `sideBalance.test.ts`, `fit.test.ts`, `planActions.test.ts`, `balance.spec.ts` | ✅ |
| O4 | Weak spots that were always there are found by comparing lifts with each other, with the source of every range shown; two workouts must agree; a gap leads to one plan change; untested lifts are offered one short test at most once a week (ADR 0020) | `ratios.test.ts` (including simulated athletes with one weak lift), `fixes.test.ts`, `plan.integration.test.ts`, `planActions.test.ts`, `strength-balance.spec.ts` | ✅ |
| O5 | One ranked answer to "what's holding me back": the first finding with its numbers, likely cause and one change that fits the athlete's week, in a fixed and visible order; accepted changes really change the workout; every yes and no can be undone; symptom content leaves the device only with consent (ADR 0021) | `limiters.test.ts` (simulated athletes with a known limit), `trials.test.ts`, `onPlan.test.ts`, `limiterActions.test.ts`, `coach/limiters.test.ts`, `sharing.test.ts`, `holding-back.spec.ts`, `plateau.spec.ts` | ✅ |
| O6 | The time available is kept, and tendon work survives it: each lift's targeted tendon exercise comes once a week, missed work moves to the next workout, estimates follow the athlete's real pace, rests follow effort and are never shortened, a running workout can be fitted to the minutes left and back, and extra work keeps its place (ADR 0022) | `fit.test.ts`, `tendon.test.ts`, `pace.test.ts`, `refit.test.ts`, `balance.test.ts`, `planner.test.ts`, `followPlan.test.ts` (long runs at 20–50 minutes and at a slow pace), `sessions.test.ts`, `coach.test.ts`, `plan.integration.test.ts`, `workout-time.spec.ts` | ✅ |
| O7 | Home is today's workout with a Start that starts: exercises, weights, minutes, and one tap for less time, a run-down day or pain. In the workout, logging, rest and undo are in view on every phone size; any set can be corrected, left out or added; a finished exercise opens again; holds count down first (ADR 0023) | `today.spec.ts`, `workout-screen.spec.ts` (four phone sizes), `session.spec.ts`, `plan.spec.ts`, `draft.test.ts`, `state.test.ts`, `hold.test.ts`, `sessions.test.ts`, `resilience.test.ts` | ✅ |
| O8 | Goals come first: a total, a lift, a muscle, tendons or training days, on Home, Progress and a page of their own. The sheet shows odds, dates and what changes in the week before saving; the plan serves goals first without touching main lifts or tendon work; dates come with odds and move in one tap; only confirmed singles reach a strength goal; one estimated max per lift everywhere; the coach reads the same rows (ADR 0024, 0025) | `estimate.test.ts`, `typicalGains.test.ts`, `outlook.test.ts`, `board.test.ts` (with the goal ideas), `plan.test.ts` (`domain/goals`, every plan × 40/50/60 min × every muscle), `goals.test.ts` (`app`, `coach`), `oneMax.test.ts`, `goals.spec.ts`, `progress.spec.ts`, `foundation.spec.ts` | ✅ |

## User-requested additions
| ID | Source | Requirement | Verification | Status |
| --- | --- | --- | --- | --- |
| U1 | Creator, 2026-11-28 | FFMI calculator with imperial height (ft/in) and weight (lb); metric for kg users | `composition.test.ts` goldens; `body.spec.ts` calculator flow | ✅ |
| U2 | Creator, 2026-11-28 | FFMI tracker with fat and muscle graphs | `bodyComps` (schema v3 + migration tests); Composition tab charts (FFMI, body fat % / fat mass, lean / skeletal muscle); `body.spec.ts` | ✅ |
| U4 | Creator, 2026-11-28 | Create original APEX artwork with ChatGPT/Codex | Welcome artwork, shared anatomy plates, and 87 exercise stills with technique guides. See `docs/ASSETS.md`, `exerciseArtwork.test.ts`, and `assets.spec.ts`. | ✅ |
| U3 | Creator, 2026-11-28 | Body visualization as heat maps: tendon focus areas and red/yellow/green muscle balance / weak spots, clearly visible on dark and light backgrounds | `muscleBalance.test.ts`; `heatmap.spec.ts` (modes, tap-for-reasons, strength vs target, ≥ 3:1 outline contrast in both themes, axe); ADR 0012 | ✅ |

