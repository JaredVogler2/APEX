# APEX data dictionary

Canonical definitions live in `src/data/schema.ts` (Zod) and `src/data/db.ts` (Dexie stores). This
document explains semantics; if they disagree, the code wins and this file must be fixed.

## Conventions (all tables)

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string (UUIDv7) | Stable, time-ordered, globally unique. Never reused. Seeded catalog IDs are human-readable slugs (`bench-press`) and are never deleted, only deprecated. |
| `createdAt`, `updatedAt` | number (epoch ms, UTC) | Wall-clock instants. |
| `tz` | string (IANA) | Time zone in effect when the event happened (e.g. `America/Chicago`). |
| `localDate` | `YYYY-MM-DD` | Calendar date in `tz` at the event. Day/week bucketing uses this, never re-derived from UTC, so DST and travel do not move workouts between days. |
| `source` | enum | `user`, `baseline` (self-reported starting point), `import`, `demo`, `planner`, `coach-proposal`, `system`. |
| `rev` | integer ≥ 1 | Incremented on every update; used for optimistic concurrency and stale-proposal detection. |
| `deletedAt` | number \| null | Soft delete. Analytics ignore rows with a value. Undo clears it. |

**Missing vs zero.** Unknown numeric values are `null`, never `0`. `reps: 0` means a failed attempt
with zero completed reps; `reps: null` means "not a rep-based set" (e.g. timed hold).

**Mass.** Canonical unit is **kilograms** (`*Kg` fields, IEEE double). Every user-entered mass also
stores `entered: { value, unit }` exactly as typed so display and audits can reproduce it without
rounding drift. Comparisons use an epsilon of 1e-6 kg. Display converts with `1 lb = 0.45359237 kg`
(exact by definition) and rounds for presentation only.

**Load convention** (`loadConvention`, snapshotted on every set):

| Value | `loadKg` means | Comparable with |
| --- | --- | --- |
| `total` | Total external load including bar (barbell, trap bar, machine total). | Same exercise + standard. |
| `per-hand` | Load in each hand (dumbbells, kettlebells). | Same exercise, per hand. |
| `stack` | Selected pin weight on a specific machine. | **Only the same equipment instance.** |
| `plate-loaded` | Plates added to a specific plate-loaded machine (sled weight noted separately). | Only the same equipment instance. |
| `assistance` | Counterweight assisting the athlete (higher = easier). | Same machine; never treated as added load. |
| `bodyweight-plus` | Added external load on a bodyweight movement (belt/vest); body mass snapshotted separately. | Same exercise. |
| `band` | No mass; band label recorded. | Same band label only. |
| `none` | Unloaded/bodyweight only, no added load. | Same exercise. |

## Training tables (database `apex`; mirror schema in `apex-demo`)

### `profiles` (one active profile)
`displayName?` (optional, never required), `unitSystem` (`lb`/`kg`), `experience`
(`new`/`novice`/`intermediate`/`advanced`/`unknown`), `trainingDaysPerWeek?`, `preferredDays?`
(0–6), `sessionMinutes` (default 50), `dotsCategory?` (`male`/`female`; optional reference
category: DOTS coefficient set and FFMI reference points), `heightCm` (v3; null until entered; FFMI
only), `liftStandards` (bench pause `paused`/`touch-and-go`, squat depth
`competition`/`parallel`/`unspecified`, deadlift style `conventional`/`sumo`/`either`, gear
`raw`/`wraps`/`equipped`, deadlift straps allowed), `limitationsNote?`, `onboardingCompletedAt?`.

### `goals`
Common to all kinds: `title`, `status` (`active` steers the plan; `achieved` is in the "Reached" list;
`archived`), `priority` (then the creation time decides the order), `targetDate` (local date or null; only
strength goals have one).

- **Strength goals** (`kind`: `total` | `lift` | `bodyweight`): `lifts` (subset of
  `squat`/`bench`/`deadlift`), `targetKg` + `entered`, `rule` (`actual-single`; e.g.
  verified/self-confirmed completed singles), `window` (`rolling-days` with `days` | `same-day`),
  `minVerification`, `includeBaselines` (default false), `independent` (bench 315 is evaluated
  independently of the total).
- **Weekly goals** (ADR 0025): `kind: 'muscle'` with `region` (one of the 17 body regions) and
  `setsPerWeek`; `kind: 'tendon'` with `lift` and `daysPerWeek` (1–2); `kind: 'consistency'` with
  `daysPerWeek`. Judged on full weeks, Monday to Sunday, since the goal was set.

How a goal is going, its odds and its place in the plan are always worked out from the log and never
stored.

### `baselines`
Self-reported starting points entered during onboarding (`liftGroup`, `exerciseId`, `loadKg`,
`entered`, `reps`, `performedOn?`, `standard`, `note?`). Used to seed planning loads; shown as
"self-reported"; excluded from verified achievements unless the goal opts in.

### `exercises` (custom only)
Same shape as catalog entries (`domain/catalog/types.ts`) with `source: 'custom'`.

### `exercisePrefs`
`exerciseId`, `favorite`, `hidden`, `note?`, `lastUsedAt?` — user preferences layered on seeded
or custom exercises without mutating catalog data.

### `equipment`
`kind` (`barbell`, `plates`, `dumbbells`, `kettlebells`, `machine-selectorized`,
`machine-plate-loaded`, `cable`, `bench`, `rack`, `band`, `bodyweight-station`, `other`), `name`,
`unit`, `available`, `location?`, plus kind-specific fields: `barKg`, `plates` (weight + pair
count), `collarsKg`, `dumbbellKg[]`, `stack` (min/max/step, add-on weights), `cableRatio`,
`brand?`, `model?`, `settings` (seat/pad positions as free key/value), `smallestIncrementKg`.

### `sessions`
`status` (`in-progress`/`completed`/`abandoned`), `kind` (`freeform`/`repeat`/`template`/
`generated`), `title`, `planSnapshot?` (planned items + time estimate at start), `programId?`,
`dayKey?` (day of the weekly plan; older sessions are matched by title),
`startedAt`, `endedAt?`, `tz`, `localDate`, `timeBudgetMin`, `pauses[]` (start/end),
`restTimer?` (`startedAt`, `durationSec`, `deadlineAt`, `afterSetId`) — the timer is an absolute
deadline so reloads, background throttling and screen lock cannot drift it — `activeSlotId?`,
`endReason?`, `notes?`, `nextSessionNote?`, `readinessId?`, `pace?` (how long this athlete's workouts take
against the time model, when it was planned; 0.5–2.5; absent means 1).

A completed freeform session with `paper: true` comes from a reviewed paper log. It uses
the local start date and time in the importing device's zone. The recorded duration fills
`timeBudgetMin` and determines the end time. Set completion times preserve row order with
one-millisecond spacing ending at the session end. They are ordering placeholders. Individual
rest, pace within the workout, calorie estimates and lift verification cannot be derived from
these timestamps. A timed hold entered from the sheet has `durationMeasured: false`.
An optional confirmed body weight creates or reuses a `bodyMetrics` reading and sets
`bodyMassKg` on each imported set. The weigh-in and workout have separate deletion histories.
Leaving the field blank keeps `bodyMassKg` null and does not create a reading.

### `slots` (planned exercises within a session)
`sessionId`, `order`, `exerciseId`, `equipmentId?`, `role` (`main`/`secondary`/`accessory`/
`resilience`), `prescription` (`sets[]` of `{setType, targetReps?, targetRepsMax?, targetLoadKg?,
targetRir?, targetDurationSec?, restSec, tempo?, side?}`), `status` (`pending`/`active`/`done`/
`skipped`), `skipReason?`, `substitutedFrom?`, `supersetGroup?`, `addedMidSession`, `planEditId?`
(the plan change that put it there), `test?` (a test set, to compare this lift with the main one),
`lastOn?` (the day of the workout that its weight, reps or time follow from; "Last" on the workout screen
shows that set).
For fitting a running workout to the time left: `priority?` (1–4), `due?` (tendon work the week still
needs), `chosen?` (the athlete's own choice, last to go) and `fullPrescription?` (the sets as planned,
kept only while the exercise is cut short, so more time brings them back).

### `sets` (actual performed sets — the ground truth)
`sessionId`, `slotId?`, `exerciseId`, `equipmentId?`, `opId` (client idempotency key: a repeated
log with the same `opId` returns the existing set), `order`, `setType` (`warmup`/`working`/`top`/
`backoff`/`amrap`/`drop`/`timed`), `side` (`both`/`left`/`right`), `loadConvention`, `loadKg?`,
`entered?`, `assistanceKg?`, `bodyMassKg?` (snapshot), `bandLabel?`, `reps?`, `failedReps?`,
`completed` (false = failed attempt), `durationSec?` + `durationMeasured` (never inferred),
`rir?`, `rpe?` (either, neither required), `tempo?` (`ecc`/`pauseBottom`/`con`/`pauseTop` seconds),
`isometricAngle?`, `romNote?`, `standard?` (lift-standard snapshot), `verification` (`none`/
`self-confirmed`/`witnessed`/`video`), `stickingPoint?`, `techniqueNote?`, `painScore?` +
`painRegion?`, `note?`, `planned?` (snapshot of the target), `startedAt?`, `completedAt`,
`restBeforeSec?` (measured only), `tz`, `localDate`.

### `bodyMetrics`
`kind` (`body-mass`), `valueKg`, `entered`, `measuredAt`, `tz`, `localDate`, `context?`
(`morning`/`evening`/`post-workout`/`other`), `note?`.

### `bodyComps` (v3)
Body-composition readings: `measuredAt`, `tz`, `localDate`, `bodyFatPct` (3–60), `method`
(`dexa`/`bia-scale`/`bia-device`/`calipers`/`tape`/`bod-pod`/`visual`/`other`), `weightKg?` +
`weightEntered?` (weight at the reading; if absent the nearest weigh-in within 3 days is used, never
interpolated), `muscleMassKg?` + `muscleEntered?` (skeletal muscle mass reported by a scan/scale —
distinct from lean mass), `note?`, soft delete. Derived (never stored): fat mass, lean (fat-free)
mass, FFMI and normalized FFMI.

### `readiness`
`at`, `sessionId?`, `sleepHours?`, `sleepQuality?` (1–5), `energy?`, `soreness?`, `stress?`
(1–5), `note?`. All optional; missing ≠ neutral. Written when a planned workout starts, and only if the
athlete said how they feel: run down = energy 2, normal = 3, good = 4. The plateau check reads the last
28 days.

### `symptoms`
`at`, `phase` (`before`/`during`/`after`/`next-day`/`general`), `region`, `side?`, `pain`
(0–10), `quality?` (`ache`/`sharp`/`stiffness`/`burning`/`tingling`/`other`),
`morningStiffnessMin?`, `redFlags` (`suddenPop`, `severeWeakness`, `lossOfFunction`,
`numbness`, `rapidSwelling`, `worsening`, `systemic` — e.g. chest pain, fainting), `sessionId?`,
`exerciseId?`, `note?`. Privacy-sensitive: never sent to AI without the `symptoms` consent
category; individually deletable; included in exports (user-controlled), excluded from CSV.

### `restrictions`
`origin` (`clinician`/`self`), `regions[]`, `exerciseIds[]`, `patterns[]`, `rule` (`avoid`/
`no-progression`/`max-load`/`rom-limit`), `maxLoadKg?`, `note?`, `startsOn`, `reviewOn?`,
`active`. Clinician restrictions are entered by the user; APEX never diagnoses.

### `programs` (v5, stage 07)
`templateId` (code-defined template: days, slot specs, schemes, progression policy), `name`,
`daysPerWeek` (2–6), `minutesPerSession`, `startedOn` (week index and 4-week block phase derive from
it), `status` (`active`/`superseded`/`archived`), `version`, `parentId?` (previous version),
`createdBy` (`user`/`planner`/`coach-proposal`), `changeNote?`. Sessions started from a plan
carry `programId`, `dayKey`, the day label as `title` and `planEstimateSec` for planned-vs-actual.
Onboarding creates version 1 in the same transaction as the profile.
Choosing another template saves a new version. Changing only the minutes updates the record in place
(`rev` + 1, audited), so the four-week block goes on where it was.

### `planEdits` (v9)
The athlete's accepted, ended and declined changes to the weekly plan (ADR 0018): `kind`
(`add`/`swap`/`remove`/`sets`), `exerciseId`, `withExerciseId?` (swap), `dayKey?` with `templateId?`
(one plan day; null = every day it fits), `sets?`, `timesPerWeek?`, `side?` (one extra set for that
side), `purpose` (`preference`/`muscle`/`tendon`/`weakness`/`side`/`plateau`/`goal`/`comfort`),
`origin` (`athlete`/`balance`/`sides`/`limiter`/`goal`/`coach`), `title`, `reason`,
`suggestionKey?` (what it was meant to move; a "no" is remembered by it), `evidence[]`,
`prediction?` (`metric`, `target`, `label`, `baseline`, `expected`), `reviews[]` (date, verdict,
measured value, times done, decision), `status` (`active`/`ended`/`rejected`), `startedOn`,
`reviewOn?`, `endedOn?`, `endReason?` (`stopped`/`replaced`). A rejection is a preference record
only. The published template is never modified.

### `interventions` (v4, stage 06)
Plateau changes and lighter weeks the athlete asked for (`deload`): `liftKey` (`bench`/`squat`/`deadlift`/`all`), `kind`
(`hold-load`, `smaller-increments`, `add-backoff`, `reduce-volume`, `redistribute-frequency`,
`rep-range-lower`, `heavy-single`, `variation`, `accessory`, `technique-practice`,
`recovery-focus`, `log-effort`, `keep-standard`, `deload`), `title`, `hypothesis?`,
`evidenceIds[]` (session IDs), `exerciseId?`, `status` (`active`/`completed`/`abandoned`/
`rejected` — a rejection is a preference record only), `startedOn`, `reviewOn?`, `test?`,
`analysisStatus?`, `outcome?` (`improved`/`no-change`/`worse`/`inconclusive`), `decidedAt?`.
One change per lift is on trial at a time; deloads may overlap. A change that the athlete keeps stays
`active`, gets an `outcome` and has no `reviewOn` any more: it goes on shaping the plan and leaves the lift
free for the next one. Stopped at its review it is `completed`, stopped before that `abandoned`.

### `experiments` (stage 10, planned)
N-of-1 experiments: baseline and follow-up windows, confounders, outcome, decision.

### Coach tables
`coachThreads` (`title`, `summary?`, `summaryProvenance?`), `coachMessages` (`threadId`, `role`,
`text`, `toolCalls?`, `toolResults?` (compact), `evidenceIds[]`, `usage?`, `provider?`,
`model?`), `proposals` (`kind`, `status` `pending`/`accepted`/`rejected`/`stale`/`invalid`,
`payload`, `base` {entity, id, rev}, `diff`, `rationale`, `evidenceIds`, `assumptions`, `risks`,
`alternatives`, `validation`, `decidedAt?`), `memories` (`kind` `preference`/`strategy`/
`hypothesis`/`fact`, `text`, `status` `confirmed`/`unconfirmed`, `provenance`, `reviewOn?`).
No hidden chain-of-thought is stored.

### `auditEvents` (append-only)
`at`, `entity`, `entityId`, `action` (`create`/`update`/`delete`/`restore`/`accept`/`reject`/
`import`/`migrate`), `actor` (`user`/`coach-proposal`/`planner`/`system`/`import`), `summary`,
`before?`, `after?` (compact JSON, no credentials).

### `settings` (key/value)
Theme, units, feature flags (`lab`, `voice`, `bodyImport`; others reserved), timer sound/haptics,
five seconds to get into position before a hold (`timer.holdLead`; default on), screen wake lock
(`timer.wakeLock`), `input.voiceConsentAt` (when the voice disclosure was accepted),
body-figure choice, storage nudges,
`coach.suggestionsHidden` (suggestion ID → hidden-until epoch ms, written by "Not now" / dismiss on
Home's For you; pruned of expired entries on write; safety notices ignore it), `training.today`
(choices for today's workout only: day, minutes, readiness — `good`, `normal`, `low` or null for "not
said" — and one-off exercise changes, where
`check` marks an added test set; ignored once the date has passed, cleared when a workout starts), `training.autoBalance` (spare minutes go to
muscles the week leaves short; default on), `training.realPace` (estimates follow how long the last
workouts really took; default on), `coach.weeklyReviewSeen` (Monday of the last week whose review was
opened; the only thing the weekly review stores). (AI configuration lives in the separate device-level
`apex-ai` database below.)

### `coachThreads`, `coachMessages`, `coachMemories` (v6)
- `coachThreads`: `title`, `intentId`. Deleting a thread deletes its messages.
- `coachMessages`: `threadId`, `role` (`athlete`/`coach`), `text` (the athlete's question),
  `intent` (`{id, params}`), `answer` (structured coach answer JSON, re-validated on read),
  `answerSource` (`ai`/`local`), `model`, `costUsd` (estimate, including replies that couldn't be used),
  `sharedCategories?` (every kind of data the answer drew on; it is only sent along with a later question
  while all of them are shared), `evidence` (snapshot of the cited
  local records: id, kind, label, date, link), `proposals` (JSON, re-validated before display or
  apply), `unverified` (citations removed), `error`. No hidden model reasoning is stored.
- `coachMemories`: `kind` (`preference`/`note`), `text` (≤ 280). Only what the athlete adds.
Audit entries for these tables never copy their text.

### `experiments` (v7, Strength lab)
`templateId`, `variable` (`paused-bench`/`rest-duration`/`accessory-swap`/`progression-increment`/
`tendon-distribution`/`plateau-change`), `liftKey`, `title`, `hypothesis`, `change`, `safety`,
`interventionId` (the plan change made on Start, or null), `evidenceIds`, `baselineStart`,
`baselineEnd`, `startedOn`, `reviewOn`, `endedOn`, `status` (`active`/`paused`/`completed`/
`inconclusive`/`stopped`), `pauses[]` ({start, end}), `reported` ({sleep, technique,
otherProgramming, note}), `result` (snapshot at decision: verdict, headline, effect kg, interval,
sessions before/after, computedOn), `decision` (`keep`/`modify`/`revert`), `decidedAt`. Exported
with the athlete's data; v6 files import with an empty table. Deleting an experiment is permanent.

## AI database `apex-ai` (separate, device-level, never exported)
Shared by the real and demo training databases; deleted by "Delete all data".
- `config` (key `ai`): `enabled`, `provider` (`anthropic`/`openai-compatible`), `mode`
  (`gateway`/`direct`/`loopback`), `endpoint` (base URL, no credentials or query), `model`,
  `depth` (`fast`/`balanced`/`deep`), `tierModels` (`live`/`analyst`/`strategist` → model ID or
  null = main model; Anthropic connections only; absent in older configs → all null),
  `fallbacks`, `consent` (`training`, `recovery`, `profile`,
  `notes`, `media` — all false by default), `limits` (`perCallUsd`, `perSessionUsd`,
  `perMonthUsd`, `maxOutputTokens`), `customPrice`, `directAcknowledgedAt`, `autoLockMinutes`,
  `coachAck` (destination origin + categories the athlete confirmed for coach requests), `lastTest`.
  Validated by Zod on read (corrupt → defaults).
- `vault` (key `credential`): `{ envelope, hint, createdAt }` where `envelope` is the
  `data/crypto.ts` AES-GCM-256 envelope (PBKDF2-SHA-256, 600,000 iterations, 16-byte salt, 12-byte
  IV, header bound as AAD) of `{ v, secret, origin }` — the origin is authenticated, so the
  credential stays bound to the address it was entered for. `hint` is the last 4 characters.
  Present only when the athlete chooses encrypted persistence; otherwise the credential exists only
  in memory.
- `usage`: `id`, `at`, `month`, `purpose`, `provider`, `model`, token counts (input, output, cache
  read/write), `costUsd` (estimate), `estimated`, `status` (`ok`/`error`/`aborted`), `errorKind`.
  Never prompts, replies or athlete data.

## Export formats
- **JSON (lossless)**: `{ format: 'apex-export', formatVersion, schemaVersion, appVersion,
  exportedAt, mode: 'real', tables: {…}, checksum }`. Credentials and the `apex-ai` database are
  never included.
- **CSV**: `sets` and `body-mass` with explicit unit columns.
- **Encrypted backup** (`.apexbackup`): the JSON export encrypted with AES-GCM, PBKDF2-SHA-256 key
  from a passphrase; header carries KDF parameters, salt and IV.

## Retention
Data stays until the user deletes it. Soft-deleted rows are purged after 30 days (configurable).
Audit events are kept for 1 year by default. "Delete all data" removes the training databases,
the `apex-ai` database (settings, saved credential, usage log), caches and local preferences after
confirmation.

## Migrations
- v1 → v2 (stage 03): `templates` table (additive).
- v2 → v3: `bodyComps` table; `profiles.heightCm = null` on existing profiles (same pure
  `upgradeProfileV3` used by the IndexedDB upgrade and by import of v1/v2 files).
- v3 → v4 (stage 06): `interventions` table (additive).
- v5 → v6 (stage 09): `coachThreads`, `coachMessages`, `coachMemories` (additive; imports of older
  files get empty tables).
- v4 → v5 (stage 07): `programs` table (additive).
- v8 → v9: `planEdits` table (additive; older exports import with an empty table).

Dexie `version(n).stores(...).upgrade(fn)`. Rules: never drop user data silently; each upgrade has a
test that opens a frozen fixture of the previous version and verifies the result; import of an
older export runs the same pure migration functions before validation.
