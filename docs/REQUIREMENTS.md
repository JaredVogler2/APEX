# Requirements traceability

Status legend: ✅ implemented + tested · 🟡 partial (see note) · ⏳ planned · 🚩 flagged/optional ·
❌ not done. "Tests" names the test file(s) or Playwright spec that verifies the row.

## Immutable constraints (CLAUDE.md)
| ID | Requirement | Implementation | Tests | Status |
| --- | --- | --- | --- | --- |
| C1 | Vercel serves static assets only; no data/keys/chat/video to Vercel functions, analytics, logs, gateways | static build, `vercel.json` headers only | e2e privacy capture | ⏳ |
| C2 | No secrets in source/env/URLs/telemetry/errors/backups/fixtures | secret scan, vault design | `scan:secrets`, vault/export tests | ⏳ |
| C3 | IndexedDB local data, offline-first, no account | Dexie, SW | offline e2e | ⏳ |
| C4 | Explicit opt-in minimal context to provider/gateway | consent + context builder | consent tests | ⏳ |
| C5 | Gateway preferred; browser-direct only where documented + risk ack; no raw OpenAI secret in browser | adapters | adapter tests | ⏳ |
| C6 | Session-memory credentials default; optional passphrase-encrypted persistence | vault | vault tests | ⏳ |
| C7 | Deterministic, tested math/safety/timing/records/state | `src/domain` | unit + property | ⏳ |
| C8 | LLM proposals only; user approves; rejected plan cannot change data | proposals | proposal tests | ⏳ |
| C9 | 50 min includes warm-up/setup/rest/transitions/tendon work; trim lower priorities, never compress safety | planner time model | planner fixtures | ⏳ |
| C10 | One-handed, accessible, minimal typing, works without network/API key | session runner | e2e a11y/offline | ⏳ |
| C11 | No invented athlete history; demo isolated and labelled; actual vs estimated separate | demo DB, analytics | demo + analytics tests | ⏳ |
| C12 | No personal data in public repo | synthetic fixtures only | `scan:secrets` | ⏳ |

## Stage acceptance criteria
| ID | Stage | Acceptance criterion | Tests | Status |
| --- | --- | --- | --- | --- |
| S00.1 | 00 | Architecture diagram, data dictionary, wireflow/design tokens, ADRs, test plan, requirements matrix | docs/ | ✅ |
| S00.2 | 00 | Threat model covering all listed topics | THREAT_MODEL.md | ✅ |
| S00.3 | 00 | Sourced science references with confidence and scope | SCIENCE.md | ✅ |
| S01.1 | 01 | Production build | build gate | ⏳ |
| S01.2 | 01 | Onboarding works offline after initial load | e2e offline | ⏳ |
| S01.3 | 01 | Records survive reload and migration | repo + e2e | ⏳ |
| S01.4 | 01 | Backup round-trip, bad import rollback | export/import tests | ⏳ |
| S01.5 | 01 | Cross-tab tests | e2e cross-tab | ⏳ |
| S01.6 | 01 | 320–430 px mobile and desktop usable | e2e viewport | ⏳ |
| S01.7 | 01 | No server API required | e2e privacy | ⏳ |
| S02.1 | 02 | Seeded catalog with sources, valid refs, unique IDs | catalog tests | ⏳ |
| S02.2 | 02 | Exercise search within two taps | e2e | ⏳ |
| S02.3 | 02 | Substitutions respect equipment and restrictions | graph tests | ⏳ |
| S02.4 | 02 | Machine comparability, conversion, graph relationship tests | catalog tests | ⏳ |
| S03.1 | 03 | Full session with no internet/API | e2e | ⏳ |
| S03.2 | 03 | Reload midway preserves timer and sets | e2e | ⏳ |
| S03.3 | 03 | Duplicate tap idempotent | repo + e2e | ⏳ |
| S03.4 | 03 | Screen reader and one-hand flow | e2e a11y | ⏳ |
| S03.5 | 03 | Edge cases and edit/undo tested | repo tests | ⏳ |
| S03.6 | 03 | 50-minute default includes all overhead | time model tests | ⏳ |
| S04.1 | 04 | Hand-calculated golden fixtures | strength tests | ⏳ |
| S04.2 | 04 | Property tests (units, invariance, duplicates) | property tests | ⏳ |
| S04.3 | 04 | Real vs estimated separation | analytics + UI | ⏳ |
| S04.4 | 04 | Sparse/irregular data, performant histories | tests | ⏳ |
| S04.5 | 04 | Charts driven by actual records only | UI tests | ⏳ |
| S05.1 | 05 | Timed/tempo and standard sets logged | tests | ⏳ |
| S05.2 | 05 | Exposure computed once (no double counting) | resilience tests | ⏳ |
| S05.3 | 05 | Next-day check-in, no-data states | UI + tests | ⏳ |
| S05.4 | 05 | Pain flags block affected prescriptions | safety tests | ⏳ |
| S05.5 | 05 | Overlapping loading and symptom escalation scenarios | scenario tests | ⏳ |
| S06.1 | 06 | Synthetic histories: stagnation, noisy growth, bad session, inconsistent RIR, deload, machine change, symptoms, sparse, edits | plateau tests | ⏳ |
| S06.2 | 06 | No unsupported diagnosis; traceable evidence; reproducible; configurable thresholds | plateau tests | ⏳ |
| S07.1 | 07 | Fixtures for 20/30/50/75 min, unknown baseline, unavailable bench, missed reps, symptoms, low readiness, short sessions, progress, plateau | planner tests | ⏳ |
| S07.2 | 07 | Time accounting, no duplicate exposure, safety precedence; offline | planner tests | ⏳ |
| S08.1 | 08 | Real documented adapter + mock adapter tests | transport tests | ⏳ |
| S08.2 | 08 | Network interception: no key/training data to Vercel | e2e privacy | ⏳ |
| S08.3 | 08 | Secrets absent from exports/storage/logs; vault round-trip | vault tests | ⏳ |
| S08.4 | 08 | Failed CORS → no proxy fallback; malformed/aborted streams handled | transport tests | ⏳ |
| S08.5 | 08 | No live paid test without explicit authorization | BUILD_STATUS | ⏳ |
| S09.1 | 09 | End-to-end mock tool loop; evidence IDs resolve | agent tests | ⏳ |
| S09.2 | 09 | Injection tests; invalid weights/time/pain blocked | agent tests | ⏳ |
| S09.3 | 09 | Accepted diff applied once; rejection no state change | proposal tests | ⏳ |
| S09.4 | 09 | Provider unavailable fallback; deletion and consent tests | tests | ⏳ |
| S10.1 | 10 | Known-improvement, no-effect, confounded, sparse cases; incompatible records excluded | lab tests | ⏳ |
| S11.1 | 11 | Feature detection/fallback; voice preview confirmation; QR mapping; video uncertainty/no upload | tests | ⏳ |
| S12.1 | 12 | Clean install, all gates, offline, privacy, security review, docs | final report | ⏳ |
