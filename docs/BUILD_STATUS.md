# APEX build status

Resume instructions for a fresh session: read `CLAUDE.md`, this file, then the next incomplete
prompt in `prompts/`. Run `npx -y npm@11.6.2 ci` (npm 10 cannot install this lockfile — see
ADR 0010), then `npm run verify` and `npm run e2e`.

## Paper workouts

- **Train → Paper workout** and **History → Import paper workout** open the same local scanner.
  The two-page PDF includes 21 set rows, 87 exercise codes and column instructions.
  A v2 sheet has optional body weight boxes. Review can also add weight to older sheets.
  Saved weigh-ins appear under **Progress → Body weight**.
  No account, AI key, new runtime package or feature flag is needed.
- See [ADR 0033](adr/0033-paper-workouts.md) for the data flow, code stability and limits.
  Handwritten numbers and X marks can be misread. Review all readings and enter free text
  manually. Paper workouts record session duration without estimating per-set times.
- Verified the generated PDF by rendering both pages. Tested synthetic paper photos including
  rotation and perspective changes, digit classification, transactional storage, duplicate
  blocking and restoration from backup. Chromium mobile and desktop checks covered offline
  scanning, editing, confirmation, History and unreadable-image recovery. A physical print
  and camera trial with the athlete's own handwriting is still useful.

## Usability and coaching overhaul (started 2026-12-25)

Nine recommendations from a full product review, built in stages. Each stage is tested and committed
before the next. Status here is updated as stages land.

### 1. The planner progresses, and everyone starts with a plan ✅
- Fixed: following the plan used to lower the weights every week; beginner plans never added weight;
  onboarding never started a weekly plan; Foundations (3 days) dropped a day because two days shared
  a name; planks were planned as "8–12 reps at a chosen weight". See ADR 0017.
- New: plans for 2, 5 and 6 days and a 4-day beginner plan; progression for accessories, holds and
  each side of one-sided exercises; lighter restarts after a break; sets logged by the coach now
  count toward the next target.
- Tests: 8-week simulations of every template with three logging styles, a 15,000-combination check
  that no weight drops without a reason, and an onboarding-to-session-five run on a real database.

### 2. One editable plan, and one kind of change ✅
- Every exercise on the plan has **Change**: swap it, re-size it or take it out, for today or for
  every week, with Undo. **Add an exercise** picks well-spaced days. **Never plan this exercise**
  rules one out for good. See ADR 0018.
- **Plan changes** (`/train/plan/changes`) lists everything that differs from the base plan, why,
  who suggested it and when it is reviewed, including plateau changes, focuses and experiments.
  Reviews compare the aim with the log and offer keep, four more weeks, or stop.
- Day, minutes, readiness and one-off changes for today are shared by Train and the plan and survive
  a reload.
- The coach can propose the same kind of change (`propose_plan_edit`). APEX works out the days, the
  aim and the review date, checks equipment and safety, and refuses to take out a main lift.
- Fixed: with no equipment listed, safety replacements were limited to bodyweight exercises.
- Schema v9 (`planEdits`), with a frozen v8 fixture test.
- Tests run on 2026-12-25: 696 unit tests, lint, types, secret scan, build; Playwright phone 110 passed + 1
  skipped by design and desktop 111 passed, with one regression (a checkbox that lagged behind the
  database) fixed and re-run green on both.

### 3. The plan corrects imbalances ✅
- Spare minutes and third accessory sets now go to muscles the week leaves short. The extra exercise is
  chosen once from a normal week, so it stays the same and its weight can go up. "Even out my week"
  turns it off. See ADR 0019.
- A muscle's sheet on the muscle map says what the plan gives it and offers one change, with what it
  adds and what it takes the place of, or says that there is no room.
- **Left and right** on the muscle map compares both sides of one-sided exercises and offers one extra
  set for a side that is clearly behind.
- Minutes left over after trimming go back to due tendon work and accepted changes first.
- Fixed: checkboxes on the plan lagged behind a tap; "Add an exercise" hid exercises that were already
  in today's workout and said "No matches".
- Tests run on 2026-12-25: 740 unit tests, lint, types, secret scan, build; Playwright `balance`, `plan`,
  `plan-changes`, `goal-priorities`, `heatmap` and `lab` on phone and `balance`, `plan` and
  `plan-changes` on desktop.

### 4. Weak spots that were always there ✅
- **Strength balance** (`/progress/balance`) compares squat, bench and deadlift with each other and
  supporting lifts with the lift they help, next to the range that is typical for lifters and where that
  range comes from. A clear gap, seen in two workouts, offers one change to the plan. See ADR 0020.
- **Test sets**: one set of five for a lift that isn't in the log, offered on the plan at most once a
  week when it fits, marked in the workout, with the result on the review.
- Left and right moved here from the muscle map. A plan without one-sided exercises can swap one in.
- Fixed: the coach planned with the usual minutes and day instead of today's choices, so "Ask APEX"
  could describe a different workout from the one on screen.
- Tests run on 2026-12-25: 770 unit tests, lint, types, secret scan, build; Playwright on phone
  `strength-balance`, `balance`, `plan`, `plan-changes`, `goal-priorities`, `heatmap`, `ask-apex` and
  `progress` (36 passed, 1 skipped by design), on desktop `strength-balance`, `balance`, `plan`,
  `session`, `foundation` and `fueling`. One offline test timed out once while two suites ran at the
  same time; it waited 7 s for a 7 MB offline copy. That wait is now 25 s everywhere, and the test passed
  6 of 6 on its own.

### 5. One answer to "what's holding me back?" ✅
- **Progress** opens with one finding: its numbers, the likely cause and one change that fits the
  athlete's week, with Try it, Not now and Undo. The order is fixed and shown: pain, missed workouts,
  workouts too short, lifts that stalled together, one stalled lift, a lift or muscle behind the
  others, then smaller gaps. The coach's full review and "For you" use the same answer. See ADR 0021.
- Detailed screens stay one tap away in a row at the top of Progress. **Weak links** has its own screen.
- Fixed: accepting "a lighter week", "less volume for a week", "one more back-off" or "spread the sets"
  changed nothing in the workouts for some or all plans; "smaller jumps" could add more weight than
  usual; back-offs shown as 3 reps in reserve were really 5–6; flat lifts still read "Progressing";
  a falling lift was explained with too little work.
- Fixed: changing only the minutes restarted the training block; readiness answers were never saved; a
  painful knee or hamstring didn't rule out some deadlift variations; a main lift replaced for pain kept
  its heavy sets on an isolation exercise.
- Fixed (privacy): the coach's training tools could send text about pain or readiness to the AI provider
  without consent for recovery data. One filter now covers every tool.
- Fixed (offline): about 3 in 100 first visits left the open page outside the offline copy, so the next
  screen failed without signal until a reload. A dropped connection no longer restarts the whole download.
- Tests run on 2026-12-25: 870 unit tests, lint, types, secret scan, build; the full Playwright suite on
  phone and desktop (238 passed, 1 skipped by design, 3 tests with old expectations or a moved link),
  then the affected specs again on both; all offline tests 30 times each on both layouts (300 passed).

### 6. Time, tendon work and your real pace ✅
- **Weekly tendon work:** each lift in the plan gets one targeted tendon exercise a week, the same one on
  the same day so it can progress. A workout that leaves it out hands it to the next one. It ranks above
  extra exercises when time is short. The Resilience screen shows what is done, what is next, and lets the
  athlete do it on its own, swap it or turn it off. Once a week is a product default, labelled as one.
- **Time during a workout:** tap the clock, say how many minutes are left, see what would go, and apply it
  with one tap. More time brings back exactly what was left out. When a workout runs late, APEX offers to
  trim; keeping everything is as easy. The coach can propose the same change. Rests are never shortened.
- **Real pace:** estimates follow how long the last workouts really took, with a switch to turn that off.
- **Rest by effort:** the longest rest goes with hard triples, not with every set. Easier main-lift sets and
  beginners rest up to 3 minutes. Sources are in SCIENCE.md.
- When only one lift fits, the one that has waited longest goes first. See ADR 0022.
- Fixed: changing the time mid-workout trimmed nothing until the next set; second lifts had no planned
  warm-up sets; a first workout without known weights had no warm-ups; with very short workouts the squat
  could go untrained for weeks; extra exercises traded places from week to week; suggestions could promise
  sets that didn't fit, or give up although another day had room; the set counts in the workout's exercise
  strip were too faint.
- The example data now has realistic changeovers: its workouts average 44 minutes, not 56.
- Tests run on 2026-12-25: 927 unit tests, lint, types, secret scan, build; the full Playwright suite on
  phone and desktop (249 passed, 1 skipped by design, 3 failing on both layouts: one suggestion that gave
  up too early, one unclear sentence, one expectation that ignored real pace), then the affected specs
  again on both layouts, all passing.

### 7. Today first, and one button in the workout ✅
- **Home is today's workout:** the exercises with sets and weights, the minutes, and a Start that starts.
  One tap for less time, a run-down day or pain. Swap an exercise from its row. While a workout runs,
  Home leads back to it; afterwards it says "Done for today" and what comes next.
- **New athletes** see what their first weeks bring instead of empty numbers.
- **The workout has one button in one place:** log, start or stop a hold, resume or finish. It says what
  it will save, or what is missing. The rest timer and Undo sit right above and beside it, in view on
  every phone size tested.
- **Every set in one row:** correct or remove any of them, leave one out, go straight to one, add one.
  A finished exercise opens again. A changed weight stays for the sets that follow.
- **Holds** count down five seconds first, then show a clock that can be read from the floor.
- **"Something hurts"** in the workout menu; plan messages name the sore area. See ADR 0023.
- Fixed: Home's Start only opened Train; "Log set" was off screen while resting on common phone sizes;
  only the last set could be corrected; undoing a set lost what was typed; the "One-hand layout"
  setting did nothing; every tendon area read "Lower than usual" on the morning of a training day.
- Tests run on 2026-12-25: lint, typecheck, secret scan, 941 unit tests, and the whole browser suite on
  phone and desktop layouts (289 passed, 1 skipped by design). The workout was looked at on four phone
  sizes and desktop, in light and dark; Home and the plan on phone and desktop.

### 8. Goals up front, with odds and one number per lift ✅
- **Five kinds of goals:** a total, one lift, a muscle, tendons, or training days. They show on Home and
  Progress and have a page of their own, with one page per goal. "General strength" at setup now creates
  a weekly goal.
- **Before saving**, the sheet shows the odds of a date and three dates to choose from, or what changes in
  the week: which exercise comes in, on which day, and which muscle loses sets for it.
- **The plan serves goals first.** Main lifts and the weekly tendon work of every lift are never given up
  for one. When a goal doesn't fit, the app says how much does and how many minutes would hold the rest.
- **Dates come with odds.** One forecast weighs your own trend against what lifters of your level usually
  gain. A date that passed or is out of reach moves in one tap.
- **One estimated max per lift** on every screen, in the plan and for the coach. It counts the reps you
  had left.
- **The coach** answers from the same goal rows as the screens. See ADR 0024 and ADR 0025.
- Fixed: estimated maxes read 3 to 7% too low; up to three bench numbers at once; lifts that improve
  slowly were called a plateau far too often; line-chart labels of about 6 px on phones.
- Tests run on 2026-12-25: lint, typecheck, secret scan, 1,049 unit tests, and the whole browser suite on
  phone and desktop layouts: 300 passed, 1 skipped by design, 1 failed. The failure was the test's own
  timing: the contrast check read a button halfway through its colour fade (reproduced by slowing the
  fade; no fault once it has settled). The check now waits for fades and passed 12 of 12 repeats. Goals,
  Home, Progress and the lift page were looked at on phone and desktop, in light and dark. The estimate,
  the forecast and the stall check were measured on simulated lifters; the numbers are in SCIENCE.md.

### 9. One decision a week, a second opinion, and a score for both ✅
- **A weekly review** (`/review`, on the Coach tab): what was done and new bests, whether the last four
  weeks went as APEX had forecast, and exactly one decision for the week ahead. It works without AI. See
  ADR 0026.
- **What came of a change counts.** At its review date the log gives a verdict and the athlete keeps it, gives it
  more weeks or stops it, with Undo. A kept change stays in the plan. What didn't help isn't suggested again
  for twelve weeks.
- **Has a lift stalled?** is answered with odds that hold up on simulated lifters, or with "not clear yet".
  Three lifts that each look a bit flat count together. A falling lift gets less work first, unless it was
  trained less than before. See ADR 0027.
- **A second opinion** from the athlete's own AI, on the same facts and without knowing APEX's answer. It picks
  from changes that APEX has tried on the athlete's week, and every sentence is checked.
- **The sharing preview** in Settings runs the same code as a real question, so it shows word for word what the
  coach would read.
- **Scores** (`npm run eval:coach`): on 320 simulated athletes with one known problem, APEX names it first 66% of
  the time; when it says "clear", it is right 96% of the time. An AI that picks from the same list could reach
  67% on the athletes it is asked about, against 63% for APEX's own answer. The numbers and their limits
  are in SCIENCE.md.
- **Not run:** `npm run eval:ai` with a real AI. It costs money, so it needs the owner's approval, a key and a
  limit. It is built and tested with scripted replies, and says beforehand what it would cost.
- Fixed: every fourth week was meant to be lighter and wasn't, because extra exercises filled the freed
  minutes; a change that worked was taken out of the plan once it was marked "Improved"; the same change was
  listed twice while an experiment ran; a stalled lift was described as "being worked on" during a lighter
  week although nothing ran.
- Fixed (cost): a reply that was cut off, declined or unreadable was logged at almost no cost although the
  provider bills it, so the athlete's own spending limit could be passed unnoticed.
- Fixed (privacy): an earlier answer that drew on recovery data could go along with a follow-up question after
  that sharing was turned off; the sharing preview showed something other than what was sent.
- Tests run on 2026-12-25: lint, type check, production build and secret scan clean; 1,176 unit tests passed;
  the full browser suite on phone and desktop sizes passed (309, 1 skipped by design).

### 10. Going over all of it again ✅
- **A stalled lift gets what it needs.** "Too little work" was often followed by "use smaller jumps", because one
  more set had no room: on the default plan at 50 minutes for both squat and deadlift. Now the set can go on one
  day only, a lift with ten or more hard sets a week can give one up, and when only longer workouts would do,
  APEX says how long. Leftover minutes in short workouts go back to the lifts and the tendon work first. See
  ADR 0028.
- **The example data follows a real plan** (APEX 1,000, 3 days, 50 minutes) and has a deadlift that stopped
  improving, so a visitor sees the ranked answer, a change that fits, plan days, pace and goal dates at work.
- Fixed: a correction typed right as a sheet opened ("Set details", check-in, body composition, custom exercise,
  workout menu) could be lost or added to the old number, because the sheet filled its fields a moment after it
  opened. This had also made four CI runs fail.
- **Three independent reviews** then went through the planner, the workout screens, and the coach with its analysis.
  Every finding was checked against the code before it was fixed, and got a test. What mattered most:
  - **Safety:** work for a sore area could still reach the plan through a test set, a tendon exercise in an old
    workout card or "more time"; the check on AI text missed most ways to say "train through pain" or "max out",
    and ordinary coach answers weren't checked at all; a weight limit didn't reach every kind of set.
  - **Weights:** a heavier single could become the next workout's weight for sets of five; after twelve weeks
    away the plan gave the full old weight; the weaker side could get the stronger side's weight; work done
    every three weeks got lighter each time, down to nothing. See ADR 0030.
  - **Logging:** a workout that opened on an exercise of one's own couldn't be logged; "82,5", "1,000" and
    half pounds were misread; an empty field was saved as a missed set; a failed save often said nothing; a
    double tap on Undo removed two sets; messages were hidden behind open sheets; many buttons were smaller
    than 44 px to touch.
  - **Privacy and cost:** a private technique note could go along with training data; a double tap could ask an
    AI twice; stopped and failed questions didn't show their cost. See ADR 0029.
  - **Analysis:** verdicts changed on rest days with nothing new in the log (12% of simulated logs within six
    days, now none); "Not now" led to "all is well"; two suggestions for longer workouts could stand side by
    side; shorter plans were offered that would have cost a lift most of its sets. See ADR 0031.
- **"Last" in the workout** now names the set that today's weight comes from. Before, it showed the newest set, which
  contradicted the plan's own reason for 41% of the main-lift weights in simulated training.
- **One set asks for one change.** Taking back a set also takes back the lighter weights that were accepted because
  of it; before, logging it again asked for another cut on top.
- **Every on-device answer was read** for ten simulated athletes, and most were rewritten in plain words. They
  now say the same as the plateau check, count full weeks only, leave out warm-ups, and never say "keep going"
  next to a sore area. A test reads all of them from now on. See ADR 0032.
- **Lifts that stopped together get one change first** on the plateau check too. Each lift's own options are one
  tap below it. In simulated training with three stopped lifts, APEX names what they share first for about one
  athlete in five, and one of the lifts for another half.
- **The Coach tab's list** took its own view of lifts and of the week and could contradict the plateau check. Both
  now come from the same place.
- **"Default session length" in Settings did nothing** while a weekly plan was active. It is "Usual workout
  length" now, shows the plan's minutes, and changes them everywhere, with Undo.
- **Forms point at what is missing**, at the field and in view. Weigh-ins and body measurements can be undone right
  after saving. An exercise of one's own without notes offers "Add notes" instead of repeating its name.
- **On narrow phones** no word is cut in two any more, and a long button gets a row of its own. Checked at 320, 360
  and 390 px on 31 screens and the main sheets.
- One word for one thing: "workout", never "session", unless it's about an AI connection.

**Tests run on this version (2026-12-25):** lint, typecheck, production build and secret scan clean; 1,486 unit
tests passed; full browser suite on phone and desktop layouts: 331 passed, 0 failed, 1 skipped by design (8.9
min). The on-device coaching was scored on 960 simulated athletes (`npm run eval:coach`, results in SCIENCE.md).
Not run: a physical iPhone, a live AI provider, `npm run eval:ai`.

## Public fitness site and product review (2026-12-06)

The [JaredVogler.com launch route](https://jaredvogler.com/apex-fitness) opens the production APEX project. [The product review](PRODUCT_REVIEW.md) tracks findings, changes, graphics, and storage behavior across the main journeys.

- The public portfolio includes APEX in its catalog, explorer and sitemap. Vercel accepted the preferred custom hostname. External DNS configuration is tracked separately from the app release.
- The new regression checks exercise baseline units and dates, workout control across tabs, timed carries, equipment-specific history, calendar windows, custom exercise analytics, restoring encrypted backups into a fresh browser, and service-worker readiness.
- A 375-pixel Chromium sweep found no horizontal overflow or automated WCAG A/AA violations on 15 main routes. Welcome and Today were checked separately at 320, 375, 390 and desktop widths. The screenshot in the review uses the isolated demo database.
- The full log → reload during rest → finish → review journey passed in Linux WebKit with iPhone 15 and desktop Safari profiles. Four additional iPhone-sized WebKit checks covered JSON and encrypted restores, passphrase retry, and storage status.
- The production dependency audit reported no known vulnerabilities. Provider responses in the transport tests are simulated. Physical iPhone background behavior, installation, and VoiceOver require device testing.

[Release branch CI](https://github.com/JaredVogler2/APEX/actions/workflows/ci.yml?query=branch%3Areview%2Ffitness-site-20261206)

## Exposure and strength comparisons (2026-11-28)

- Progress reuses the shaded atlas for muscle exposure over four completed weeks.
- The strength layer compares completed loads at matching reps, exercise standard, equipment and
  side. Personal targets take precedence over an earlier comparable best. Missing comparisons stay
  gray. Tendon Focus can display strength on exercises that meaningfully load each area.
- Related strength gaps compare each exercise with its own targets or earlier bests. Catalog
  support relationships and shared muscle roles identify plausible priorities to investigate.

## Vercel and anatomy update (2026-11-28)

- The Vercel header gate compares parsed configuration values so formatting changes made during
  deployment do not block a build. Changes to the generated security policy still fail the gate.
- Muscle Balance and Strength Heat Map use generated grayscale anatomy plates with traced
  muscle regions, live colour, and tappable front and rear views.

## Mobile and coach review (2026-11-28)

- Added the dedicated Progress → Muscle map screen, keyboard navigation and tappable region details.
- Added original WebP artwork for onboarding and the squat, bench press and conventional deadlift.
- New AI settings use Haiku 5.5 for quick questions and Sonnet 5.5 for analysis and planning.
  Existing setups can opt into these models from Settings.
- `npm run verify` passed with 411 unit tests across 47 files. The production dependency audit found
  zero vulnerabilities.
- Chromium passed 14 focused artwork and heat-map checks across mobile and desktop. The wider run
  found loading placeholders growing beyond the viewport at 320 px. After switching the animation
  to opacity, the production build, secret scan and four focused mobile checks passed, covering the
  wide-font layout, coach keyboard and accessibility behaviour, and the offline workout journey.
  The full browser matrix was interrupted in favour of these targeted retests.
- WebKit 26.6 with iPhone 13 emulation confirmed startup, both figure variants and region details.
  With the service worker controlling the page, stopping the local preview server confirmed
  offline logging, rest-timer reload and continued logging.
- A physical iPhone pass and a live Anthropic evaluation remain release checks.
  See [the mobile review](MOBILE_REVIEW.md) for priorities across the app.

## Stage status
| Stage | Status | Notes |
| --- | --- | --- |
| 00 product/architecture | ✅ complete | docs/ARCHITECTURE, DATA_DICTIONARY, THREAT_MODEL, DESIGN, TEST_PLAN, REQUIREMENTS, SCIENCE, adr/0001–0010 |
| 01 foundation | 🟡 core done | Vite/React/TS strict, Dexie v1 schema + audited repositories, onboarding (atomic, skippable), settings (profile/standards, goals, display, data, privacy, about), JSON/CSV export, encrypted backup, previewed transactional import, delete-all, storage persistence, demo DB isolation, custom SW (precache, offline nav, deferred update), CSP via headers + meta. Workout lock (Web Locks) wired in stage 03. |
| 02 exercise graph | ✅ complete | 82 curated exercises (competition lifts, variations, accessories, 25+ tendon/stability options) with muscles, tissue exposure, load conventions, timing, cues, cautions, evidence notes and source registry; graph (curated supports with phase/evidence, derived variation/transfer, symmetric similarity, fatigue overlap, equipment/tissue-aware substitution); comparable-lift keys; library/search/filters/favorites; detail with original body map; custom exercise editor; equipment inventory editor. |
| 03 workout execution | ✅ complete | Train hub (quick, single-lift, repeat last, saved templates, time budget), session runner (one-handed controls, plate math per side, dumbbell/stack stepping, warm-up ramp, timed holds with measured duration, unilateral L/R, assisted/band/bodyweight semantics, optional RIR/RPE, set types incl. bounded AMRAP), deadline rest timer (reload/lock safe, ±15 s, optional chime/vibration), idempotent logging, undo/edit/delete with audit, swap/skip/add/reorder, pause, time budget tracking, end-early reasons, set details (pain → stop prompt, sticking point, goal verification for singles), session review (PRs, duration breakdown from timestamps, hard sets), history calendar, Web Locks single-tab workout control, update prompt deferred during workouts, schema v2 (templates) with migration test, synthetic demo history. |
| 04 analytics | ✅ complete | e1RM (Epley/Brzycki/mean, configurable window, singles never inflated, RIR-adjusted shown separately); comparable series per session; Theil–Sen trends with minimum data + interval; forecast as hedged ranges only; goal status / 1,000 lb club (confirmed singles meeting saved standards, rolling vs same-day totals, estimates separate, planning targets that protect the bench goal); body-mass EWMA trend; DOTS (verified against OpenPowerlifting coefficients); weekly hard sets, muscle exposure proxy, intensity distribution, volume per comparable key, consistency streak; analytics Web Worker with revision-memoized client; Home dashboard (mockup-inspired), Progress, lift detail (actual vs estimate chart + table fallback, trend, forecast, best sets by reps), body weight screen, deterministic offline Coach insights; desktop sidebar layout. |
| 05 resilience | ✅ complete | Tissue exposure proxy (each set counted once per tissue, weighted high 1 / moderate 0.6 / low 0.3, warm-ups ¼, unilateral sides ½; targeted conditioning reported as part of the total; measured vs estimated time under tension kept apart); rolling 7-day vs prior-28-day status (in usual range / building / sharp increase / lower than usual / gap 2+ weeks / no recent data — neutral labels); symptom check-ins (before/during/after/next-day/general, pain 0–10, quality, morning stiffness, 7 warning signs, note; local only; permanent delete); conservative safety gates (monitor / caution → hold loads / stop → pause area until a calm follow-up / urgent → pause all training and seek care; clinician-review prompt for persistent symptoms); clinician or self-set restrictions (avoid, no increases, max load, review dates); next-day check-in prompts; 5–8 min conditioning suggestions that skip constrained tissues and advanced work; Resilience view (original body map, area list with exposure bars, last exercise, gaps, suggestions, isometric timer, tempo guide, recent check-ins, restrictions); Home resilience card; runner integration (tempo boxes with optional sound/vibration pacing, one-tap symptom chips for conditioning work, cause-specific safety banners, safety-aware swap that only offers alternatives avoiding the flagged area and offers "skip it today" logged as pain); optional joint angle / ROM notes on sets. Typed `exposure` + `constraints` exposed via `useResilience()` for the planner and coach. |
| 06 plateau | ✅ complete | Deterministic engine per comparable series (Theil–Sen + interval, MAD noise, week-to-week bests for multi-session weeks, recent vs baseline, same-load-more-reps, off-day detection, execution-change restart, planned and unplanned deload handling, symptom context, confidence/coverage, configurable thresholds); evidence-linked hypotheses (8 explanations with for/against/missing/safe check); ranked conservative interventions with safety filtering, past rejections and one active change per lift; schema v4 `interventions` (accept / not now / stop / outcome at review; planned deload weeks); Plateau check screen, status badges on Progress and lift detail; typed `DiagnosticContext` for the coach. |
| 07 planner | ✅ complete | Pure deterministic planner: templates (novice linear / double progression, APEX 3- and 4-day top-set + back-off with bench 2–3×/week, advanced undulating), 4-week blocks with a review week, RIR-based progression (one increment or ≤ +5%, miss → −5%, holds), safety and equipment precedence (swap or skip, urgent pauses all), accepted plateau changes applied, conditioning ≤ 6 min, time fitting by the session time model with transparent trimming (tendon work outranks optional accessories; rests and warm-ups never cut; infeasible → shorter-session advice), deterministic ties. Versioned `programs` (schema v5). Plan screen: plan setup/change with version history, day and time choice (20/30/50/75/custom), "feeling run down", plan preview with loads, rationale, estimate breakdown, what was left out and why, warnings; weekly review (adherence, planned vs actual, missed days continue without stacking). Runner: in-session suggestions (pain → stop; miss/harder → −5%; easy top set → one increment; over time → skip optional) applied only on tap. |
| 08 AI transport | ✅ complete | Optional, off by default. Connections: your gateway (recommended, Anthropic Messages via scoped expiring token), direct to Anthropic (explicit risk acknowledgement; official SDK's documented browser header), model on this computer and OpenAI-compatible gateways (fetch adapter). Official `@anthropic-ai/sdk` 1.11.0 behind an APEX outbound boundary (origin re-check, credential attached only there, redirects refused, no cookies/referrer/cache, SDK fingerprint headers stripped, telemetry/logging off; ADR 0013). Vault: memory default, optional AES-GCM/PBKDF2-600k encrypted persistence bound to the endpoint origin, lock/unlock/auto-lock/forget. Pipeline gates: enabled → CSP-allowlisted address (never the APEX host, Vercel or OpenAI) → acknowledgement → per-category consent at egress → unlocked credential → known price → per-request/session/month worst-case budget → send; dedupe, cancel, bounded retry; usage ledger without content. Settings → AI coach (connection, credential, model + models endpoint, Fast/Balanced/Deep, refusal fallback, connection test, sharing toggles + exact preview, limits, trust boundary, honest limits, troubleshooting); Coach tab status card. Separate `apex-ai` database excluded from exports. Reference gateway in `gateway/` + contract in `docs/AI_GATEWAY.md`. |
| 09 coach | ✅ complete | Intent-driven coach service (ADR 0014): typed, versioned one-tap intents resolved with fresh local context, led by "Review everything" (a cross-data review of trends, plateaus, workload, tendon load, goals and plan adherence that needs no question; on-device version without AI); 14 local read tools + 4 proposal tools with Zod inputs, bounds and evidence IDs on every fact; consent per tool and again at egress for every tool result; bounded agent loop (native Anthropic tool use with verbatim assistant echo, structured one-step fallback for other providers, cancel, one repair, budget reserved per remaining call); structured answers (observation / hypothesis / uncertainty / recommendation) with unresolvable citations removed; deterministic proposals (plan change, workout, set log, plateau change) applied once after confirmation, stale refused, declined no-op; on-device answers for every intent without AI; athlete-controlled memory; schema v6 conversations; Coach tab (starters, free text, conversations, memory, insights), conversation view with evidence drill-down, action cards, follow-ups, progress + Stop; scope confirmation (destination, categories, worst-case cost); "Review with the coach" hand-off from session review. Planner/plateau/resilience hook logic extracted into pure builders. |
| 13 AI experience + brand | ✅ complete (core) | Executed before the optional, flag-gated 10–11 (it is core to release). Ask APEX on Home (inside "For you"), Train, Plan, the workout header, Progress, lift detail, Resilience and session review: two taps to an answer, no typing; bottom sheet on phones, side panel on desktop; the screen and any running workout stay mounted (timer, unsaved entries, scroll), focus returns; panel + coach engine lazy-loaded (startup bundle unchanged). 10 new intents (why today, explain load, technique cues, substitute, what to cut, trends, forecast, conditioning review, safety check, compare plans) + 3 in-workout tools (active session, exercise info, safe substitutes), each with an on-device answer; actions filtered by what local data supports. Proactive local suggestions on Home (safety, check-in, plateau/regression → Investigate, tendon spike/gap, post-session review, review week, goal reached) with snooze/dismiss, state-keyed invalidation and safety that cannot be hidden; nothing is sent without a tap. Optional model per LIVE/ANALYST/STRATEGIST tier (default: main model everywhere; one-tap "Use suggested: Haiku · Sonnet · Opus"). Settings setup checklist with real state. Brand: ADR 0011 (stage 04). ADR 0015. |
| 10 lab | ✅ complete (behind flag `lab`, off by default) | Strength lab (ADR 0016): N-of-1 experiments (schema v7) from safe single-variable templates or the plateau check's top option; Start makes at most one plan change in the same transaction (revert / adjust / stop undo it, keep leaves it); pause excludes days and moves the review; live baseline-vs-follow-up analysis on comparable sets (trend projected only when reliable, robust noise, interval vs smallest worthwhile change, no p-values, confounder and regression-to-the-mean cautions, never causal); exploratory transfer associations (lagged rank correlation of support-exercise volume with main-lift change, sparse/chance/shared-fatigue caveats, testable next step); deterministic plan A/B comparison (time fit, workload, tendon minutes, trimming; no gain forecasts); Settings → Labs; Progress card + sidebar item; Home "ready for review" suggestion when due; coach read-only `get_experiments` + "How are my experiments going?" (on-device answer). |
| 11 advanced interaction | 🟡 partial (behind flags, off by default) | Built: typed / spoken set entry (pure parser for “bench 245 for five, one left”, gym shorthand, units, RIR/RPE, side, set type, holds; preview with assumptions and questions; logs only on confirm through the normal idempotent path; voice only where the browser has speech recognition, after a disclosure that its speech service may process audio remotely; push-to-talk once; denial handled; typed fallback everywhere); body-weight import from a chosen CSV or Apple Health export (streamed, validated, ambiguous dates refused, de-duplicated, previewed, one audited transaction); screen wake lock during workouts (best effort, disabled with a reason when unsupported). Not built (flags reserved and hidden, no non-functional buttons): QR/NFC equipment tags, on-device video technique analysis. |
| 12 release validation | ✅ automated gates pass — core release candidate, not declared production-ready | See "Stage 12 release report" below: clean install from the lockfile, all CI-equivalent gates, full-tour network capture, service-worker cache inspection, brand gates, long-history performance, README/deployment docs. Outstanding before calling it production-ready: a physical iPhone/Safari pass (not testable here) and, if AI is offered, one live provider check with an authorized key. Not deployed (not authorized). |

## Creator-requested additions (2026-11-28)
- **FFMI calculator + tracker** (schema v3 `bodyComps`, profile `heightCm`): Body screen tabs Weight /
  Composition / Calculator; imperial ft/in + lb (metric for kg users); optional U.S. Navy tape
  estimate; FFMI trend, fat (% or mass) and muscle (lean or scanned skeletal muscle) charts.
- **Body heat map** (ADR 0012): tendon-focus heat and red/yellow/green muscle balance with
  sticking-point weak-spot hypotheses and strength vs target; on Resilience and Progress.
- **Anatomical figure revision** (ADR 0012 revision): original illustrated male and female
  figures with separately drawn, shaded, fibre-textured muscles; Male/Female toggle; strength
  heat map; "Weakest areas" with cropped thumbnails; e2e for the toggle (remembered), modes,
  weakest areas, axe and contrast.
- **Image placeholders for a later art hand-off** (final images will be made separately with
  ChatGPT/Codex): `src/ui/AssetSlot.tsx` renders a labelled placeholder per slot and swaps in
  `src/assets/images/<slot>.<ext>` automatically at build time; slots `onboarding-hero` (tall
  screens only) and `exercise-<id>` (86 exercises). `docs/ASSETS.md` lists every slot with size,
  format and alt text, plus the contracts for the brand mark, PWA icons, heat-map figures (region
  IDs), exercise muscle map and icons. e2e: `assets.spec.ts`.

## Stage 12 release report (2026-11-28)
| Gate | Result | Evidence |
| --- | --- | --- |
| Clean install from lockfile | ✅ | `rm -rf node_modules && npx -y npm@11.6.2 ci` → 353 packages, 0 vulnerabilities; then `npm run verify` |
| Lint (0 warnings), strict typecheck | ✅ | `eslint .`, `tsc -b` (app, service worker, node configs) |
| Unit / integration / property tests | ✅ | `npm run verify`: 47 files, 411 tests (incl. hand-calculated goldens: Epley/Brzycki e1RM, plates per side, warm-up ramps, DOTS vs OpenPowerlifting coefficients, body-trend EWMA, tissue exposure 6.8-unit; fast-check properties) |
| Production static build + header check | ✅ | `vite build`; `vercel.json` headers verified against `deploy/csp.json` |
| Secret scan | ✅ | 444 tracked/untracked files |
| Dependency audit | ✅ | `npm audit` production and dev: 0 vulnerabilities; unused `jsdom`, `@testing-library/dom`, `@testing-library/react` removed |
| Playwright, mobile (Pixel 7) + desktop Chromium | ✅ | 177 passed, 1 skipped by design (a desktop-only sidebar check in the mobile project) |
| Offline | ✅ | full workout offline incl. reload mid-session; offline onboarding via the service worker; offline AI → on-device answers |
| Privacy / network capture | ✅ | `release.spec.ts` full tour of 24 screens + a workout + an in-place coach answer: only same-origin GETs, no request bodies, no query strings, no third parties; AI specs: the key and data go only to the chosen provider, nothing on launch, set completion or suggestions |
| Service-worker cache inspection | ✅ | only same-origin static files (hashed scripts, shell, icons, manifest); no training data or API responses |
| Creator attribution | ✅ | exact `jaredvogler.com` on welcome, Settings, About, desktop footer, manifest and meta; link opens only on click (new tab, `noopener noreferrer`, no referrer); zero automatic requests to the domain |
| Long history | ✅ | two years of synthetic training (3,953 sets, 312 sessions): dashboard analytics in 65 ms (`perf.test.ts`, bound 4 s) |
| Responsive 320–430 px, keyboard, screen reader, contrast | ✅ | 320 px checks with the CI-width font on all main screens; axe (WCAG 2.2 AA serious/critical) on main screens light + dark; keyboard-only logging |
| CI | ✅ | latest completed run (11b2104) green; earlier red runs explained above |
| Safari / WebKit | ❌ not tested | no WebKit in this container |
| Physical iPhone (PWA install, workout) | ❌ not tested | needs a device |
| Live AI provider | ❌ not tested | no authorized key; every provider response in tests is intercepted or mocked |
| Deployment | not executed | not authorized; steps in README |

**Security review.** Checked: dependency and secret scanning; no HTML-injection sinks (`dangerouslySetInnerHTML`, `innerHTML`, `eval`) in source; malicious import files (forbidden keys, checksum tamper, invalid records roll back, CSV formula injection, hostile XML scanned by attribute regex without entity expansion); prompt injection through notes and tool output delivered as tagged data, proposals still need the athlete; malformed and truncated streams; stale proposals refused; API key never in storage, caches, exports or logs; encrypted vault wrong-passphrase/tamper; CSP blocks inline script and unknown origins; redirects refused at the AI boundary; custom origins only via the deployment allowlist; delete-all removes both databases. No personal data, credentials or real training logs in the repository. Residual risks (not eliminated): XSS or a malicious extension while the vault is unlocked; provider/gateway retention; browser storage eviction (backups mitigate); speech-service processing when voice is used.

**Strength analytics review.** Actual lifts and estimates are stored and displayed separately (goal totals count confirmed singles meeting the saved standard only); comparable series never mix standards or equipment; trends report ranges and minimum-data guards; plateau and experiment analyses refuse to conclude on sparse data; planner time estimates include warm-ups, setup, rests and transitions and trim lower priorities rather than rests. Fixed during validation: a variation plan change that crowded out tendon work.

**UX review.** Screenshots inspected on every stage (`docs/screenshots/`: mobile home, workout, Ask APEX answer, lift detail, desktop home). Issues found and fixed in this pass: Plan screen overflow at 320 px with wide fonts, Home overflow with data, verbose checklist names, “Uncertain” label on a safety cue, wording leaks in on-device answers, a planner bug, Settings missing Equipment/Restrictions.

**Supported.** Browsers: Chromium-based browsers on desktop and Android (tested); Safari/iOS and Firefox expected to work but untested here. AI modes: own gateway (Anthropic Messages, scoped token), direct to Anthropic (browser header, explicit acknowledgement), OpenAI-compatible gateway, model on this computer. Manual setup: none for core training; for AI, a gateway or key, and the gateway origin in `deploy/csp.json` before deploying.

**Verdict.** Core release candidate: every automated gate in this container and in CI passes. Not called production-ready until the physical iPhone/Safari check is done and, if AI is offered, a live provider check is run with the creator's authorization.

## Tests actually run
### Stage 11 (2026-11-28)
- `npx vitest run src/domain/input src/domain/body/importWeights.test.ts` — 11 tests (parser: prompt example, gym shorthand incl. “four oh five” and “two hundred and five”, kg/lb, RPE/RIR precedence, effort vs side, set types, body weight + added load, “same weight”, holds, questions for missing reps/weight, implausible values, leftovers, determinism; import: CSV headers/units/semicolon decimals, refused rows with reasons, Apple Health records with offsets, dedupe vs logged).
- `npx playwright test tests/e2e/input.spec.ts` — 12 pass (mobile + desktop): typed entry off by default, incomplete input asks and disables Log, another exercise refused, logged only on confirm (IndexedDB shows exactly one set 225 lb × 5, RIR 2), axe; voice with a stand-in recognizer (both `SpeechRecognition` names): disclosure before first use, one tap starts listening, text only, nothing logged from speech; denied microphone explained and typing still works; body import CSV + Apple Health XML with preview, skipped reasons, re-import finds nothing new; wake lock requested only in a workout once turned on, unsupported → disabled with a reason.
- Full run: `npm run verify` pass (46 files, 410 unit tests, lint, typecheck, build, secret scan); `npx playwright test --workers=2` 171 pass, 1 skipped by design.
- Real speech recognition, physical microphones and Safari/iOS behaviour were not testable in this container.

### Stage 10 (2026-11-28)
- `npx vitest run src/domain/lab src/data/repositories/experiments.test.ts src/coach/lab.test.ts src/domain/planner` — lab analysis 12 (known improvement, no effect, decline, pre-existing trend not credited, confounded by +5 % body weight and a plan change, technique/symptom veto, sleep caution, sparse with the exact missing count, incompatible records excluded and counted, paused days excluded, regression to the mean, determinism), transfer 4 (Spearman, lagged positive association, shared trend is not a link, sparse + chance caution), comparison 2, templates/safety 1; repository 8 (linked plan change, one per lift, atomic refusal, pause/resume, revert/keep/stop rollback semantics with training data untouched, delete, v6 import); coach 3 (tool evidence + comparison, on-device evaluation incl. none, due suggestion); planner regression (a variation no longer stacks extra secondary work onto every day — tendon work kept).
- `npx playwright test tests/e2e/lab.spec.ts` — 6 pass (mobile + desktop): off by default (no Progress entry, /lab explains), turned on in Settings → Labs, Equipment and Restrictions now listed; experiment: options already in the plan not offered, no plan change until Start, then exactly one active change in IndexedDB, pause/resume, review early → revert → change abandoned, decision shown, zero cross-origin requests; plan comparison updates with the chosen template and states that it does not predict gains, exploratory caveats shown, axe on the lab and the new-experiment sheet, 320 px fit.
- Full run: `npm run verify` pass (44 files, 399 unit tests, lint, typecheck, build, secret scan); `npx playwright test --workers=2` 155 pass, 1 skipped by design.
- CI (Stage 13 run 46178012729) failed one check: at 320 px with the runner's wider system font the
  Plan screen overflowed by 35 px (exercise name + role badges on one line; the fixed Start and
  Resume bars widened with it). Fixed by letting the row wrap; the Stage 13/10 320 px checks now
  inject DejaVu Sans like `foundation.spec.ts`, and a sweep of 16 screens at 320 px with that font
  (desktop and mobile emulation) shows no overflow.
- Visual review (mobile dark, desktop light): found the planner bug above (comparison showed tendon work dropping to 0 min after a paused-bench change) and that the paused-bench template was a no-op on the APEX 3-day plan (now hidden as "already in your plan"); fixed the Settings list, which had never shown Equipment or Restrictions since stages 02/05.

### Stage 13 (2026-11-28)
- `npx vitest run src/coach/stage13.test.ts` — 15 tests: every screen offers only valid, resolvable actions; the workout screen carries the current exercise and clamps minutes; Progress investigates a plateau only for a stalled lift; unsupported actions are not offered (new athlete); every screen action has an on-device answer whose evidence resolves and whose text and evidence labels never show `null`/`undefined`/`NaN`/`..` (this caught three wording bugs, fixed); in-workout tools read the active session, cues and safe substitutes with resolvable refs; suggestions sorted, unique, review within 36 h once, safety first and never hidden, snooze/dismiss/new situation, review week and plateau → Investigate; per-tier routing (Anthropic only), old saved settings still load, a quick in-workout question is sent to and priced at the quick model while a full review stays on the main model, cost estimate follows the tier.
- `npx playwright test tests/e2e/ask-apex.spec.ts` — 10 pass (mobile + desktop): two taps to an on-device answer on Home, Train, Plan, Progress, lift detail, Resilience, session review and the live workout with zero cross-origin requests, and every header fits 320 px; during a workout the rest timer keeps counting and an unsaved reps change survives opening/closing, the entry point sits above the logging controls, focus returns to it; For you: a finished workout suggests a review, Not now persists across reload, a newer workout is suggested again and one tap reviews it in place, then it is not suggested again; with AI configured (direct mode, intercepted provider) nothing is sent on launch, set completion or suggestions, the panel shows connection and per-type models, the confirmation names the destination and Haiku 5.5, exactly one request is sent and its body carries `claude-haiku-5-5`, offline → on-device answer with no request or confirmation; axe (light + dark) on Home with a suggestion and the open panel, keyboard open/Escape/focus return, settings checklist moves focus to its section.
- `coach.spec.ts` updated: "Review with the coach" now runs in place (asserts the on-device answer in the panel) instead of the removed hand-off to the Coach tab.
- Visual review (mobile + desktop, light + dark, 320 px): found and fixed "null to go" in an evidence label, "not yet measurable to go", doubled full stops and raw region IDs in the on-device review; "What to cut?" offered when the plan fit easily (now only when running over); checklist rows used the whole status as their accessible name (now "Spending limits, complete" + description); a pre-existing 11 px horizontal overflow on Home at 320 px with data (lift tiles; the old 320 px test used an empty profile) — the grid column and tiles now shrink.
- Startup bundle measured before/after with a static-import walk of the built entry: 197.7 → 198.0 kB gzip (the panel and coach engine load on first open).
- Full run on the final code: `npm run verify` pass (41 files, 369 unit tests, lint, typecheck, build, secret scan); `npx playwright test` 149 pass, 1 skipped by design (desktop-only check in the mobile project).
- **No live provider call was made.**

### Stage 09 (2026-11-28)
- `npx vitest run src/coach src/ai` — 110 tests incl. `coach.test.ts` (18): every tool ref resolves to evidence; input validation, allowlist and consent refusals; symptom data hidden from training tools without consent; native loop with evidence resolution and unverifiable-citation removal; structured fallback; consent on tool results mid-loop; prompt injection (delimited data, pending-only proposals, no DB change); step limit; budget reservation; cancellation; one repair; provider failure + on-device answer; proposal validation (loads, units, missing load, safety pause, time, template); apply once / stale / declined; set log once under concurrent accepts; workout refused while another runs; thread/memory deletion with no audit text; memories only with notes consent.
- `npx playwright test tests/e2e/coach.spec.ts` — 12 pass (mobile + desktop): on-device answer with evidence → accept workout proposal → session starts, card shows Accepted, no network; AI path with scope sheet before the first request, official SDK tool loop against an intercepted provider (tool call → local tool → answer with resolvable evidence, 1 unverifiable citation removed, recovery tool not offered, static host only GETs, key only to the provider), second ask without re-confirmation; nothing shared → only the question leaves; failed request → on-device summary; memory add/delete, conversation delete, review hand-off never auto-sends; axe on coach screens.
- Full run: `npm run verify` pass (40 files, 353 unit tests); `npx playwright test` 135 pass + the two direct-mode cases re-run green after a fix, 1 skipped by design.
- `coach.test.ts` now 19 tests (adds "Review everything" on device and through the tool loop); `coach.spec.ts` 14 pass (adds the no-question review).
- **No live provider call was made.** Model quality per tier is unmeasured (see Known limitations).

### Stage 08 (2026-11-28)
- `npx vitest run src/ai gateway` — 99 tests: origins (allowlist never widened, scheme, URL credentials/query/dot-segments, OpenAI/Vercel/self refusal, loopback), budget + routing, consent at egress + context minimization (demo label, notes only with consent, relative dates), vault (memory, encrypted round-trip, tamper, wrong passphrase, lock/forget, auto-lock, stable snapshots, credential checks), Anthropic adapter through the real SDK (direct + gateway headers/body, streaming text + usage, structured output valid/invalid/truncated, refusal, 401 with echoed key scrubbed, spend-cap 429 without retry, bounded 429 retry, network failure same-origin only, foreign origin refused before sending, locked credential, mid-stream abort, malformed and early-ended streams, models endpoint, SSE keep-alives), OpenAI-compatible adapter (chunk boundaries, usage, token/no token, JSON schema, malformed/truncated/content filter, HTTP mapping, one retry, abort, models), pipeline (off, origin, acknowledgement, credential origin binding, consent, budgets incl. planned tool loop, unknown price vs free local, usage without content, tier routing, dedupe, aborted cost estimate, structured validation, connection test minimality), reference gateway (preflight origin, token expiry/forgery, header stripping + provider key upstream, limits, error passthrough, misconfiguration).
- `npx playwright test tests/e2e/ai.spec.ts` — 16 pass (mobile + desktop): off by default with zero AI requests; direct flow with risk acknowledgement, intercepted `api.anthropic.com` (only the test prompt and key sent; static host receives only credential-free GETs; only two origins contacted; console clean; memory-only credential gone after reload); encrypted vault (stored only as AES-GCM envelope; key absent from localStorage, sessionStorage, every IndexedDB store, Cache Storage and the JSON export; locked after reload; wrong passphrase refused; lock; forget empties the vault); aborted request reported without fallback; malformed stream reported; non-allowlisted gateway / OpenAI / loopback refused with no requests; sharing preview shows only allowed categories; axe.
- Full run: `npm run verify` pass (39 files, 335 unit tests, build, secret scan); `npx playwright test` 121 pass, 1 skipped by design; `npm audit --omit=dev` 0 vulnerabilities.
- **No live provider call was made** (no credential or authorization for paid usage was given); all provider traffic in tests is intercepted or faked.

### Stage 07 (2026-11-28)
- `npx vitest run src/domain/planner src/data/repositories/programs.test.ts src/data/migrations.test.ts` — planner 27 tests (budgets 20/30/50/75 incl. infeasible 12 min, time-model equality, tendon-before-accessory trimming, unknown baseline, baseline rounding, no bench, symptoms/urgent, hold, low readiness, duplicates across all templates, determinism, linear/missed/cap progression, plateau variation/add-backoff, review week, adaptation, weekly review); programs versioning; v4→v5 migration.
- Full run: `npm run verify` pass (31 files, 236 unit tests); `npx playwright test` 105 pass, 1 skipped by design.
- `npx playwright test tests/e2e/plan.spec.ts` — 6 pass (new athlete without invented loads + plan setup/versioning; budgets trim and report; axe; start planned session → missed top set → apply −5%).
- Visual review: plan screen at 50 and 20 min (light/dark).

### Stage 06 (2026-11-28)
- `npm run verify` — pass; `npx vitest run` 29 files, 208 tests; adds `engine.test.ts` (13 synthetic-history scenarios), `report.test.ts` (hypotheses, ranking, safety, rejections/active, stable/insufficient guard, deterministic context), `interventions.test.ts` (one change per lift, rejection touches no training data, deloads), v3→v4 migration.
- `npx playwright test` — 97 pass, 1 skipped by design; `plateau.spec.ts` 6 pass (new athlete: no guessing; seeded stalled bench: why/causes/evidence, not now → different first option, accept → active change → stop, planned deload → not judged, axe, 320 px; progress + lift detail status links).
- Visual review: found and fixed same-load false positives from noise, heavy-day vs volume-day estimates masquerading as new bests (now week-to-week), causes listed for stable lifts, kg text for lb users.

### Creator additions (2026-11-28)
- `npm run verify` — pass; `npx vitest run` 26 files, 183 tests (incl. body composition goldens/
  properties, v2→v3 migration from a frozen v2 database, muscle balance rules).
- `npx playwright test` — 91 pass, 1 skipped by design (desktop-only check on mobile); adds `body.spec.ts` (calculator with tape
  estimate → tracker, nearest weigh-in, delete/undo, profile height, metric, axe) and
  `heatmap.spec.ts` (modes, tap-for-reasons, strength vs target, contrast ≥ 3:1 both themes, axe).
- Visual review in light/dark (mobile + desktop): split fat and muscle charts after seeing lean/fat/
  muscle flattened on one axis.

### Stage 05 (2026-11-28)
- `npm run verify` (lint, typecheck, unit tests, build, secret scan) — pass; `npx vitest run` — 24 files, 164 tests (adds exposure once-per-tissue + overlap 6.8-unit golden, measured vs estimated TUT, spike/gap, rolling-window status incl. "new week is not low" and "below usual", symptom classification, pain blocks bench/skull crusher but not squat, escalation and calm-follow-up resolution, caution lapse vs stop persistence, clinician review, urgent pauses all, cause precedence, caution blocks only high exposure, restrictions avoid/no-progression/max-load, next-day prompts, conditioning respects stops and the 8-minute cap, default rep ranges, `lastComparableSet` never crosses exercises, ROM note persistence + audit).
- `npx playwright test` — 77 pass, 1 skipped by design (desktop-only check on mobile). Adds `resilience.spec.ts`: red-flag check-in → stop guidance → banners on Resilience, Home and the bench runner + safe-only swap sheet; stop not cleared by pain 3, cleared by a calm check-in; permanent delete; conditioning session with one-tap symptom chips that replace (not stack) records and trigger the caution banner; tempo boxes + "Pace me"; self-set avoid restriction blocks squat; axe + 320 px on Resilience/Restrictions. Session spec adds a regression for cross-exercise draft seeding.
- Visual review (mobile light/dark, desktop dark): found and fixed the runner seeding a newly added exercise from the previous exercise's history while its own history loaded (leg press inherited bench's 190 lb × 6 — now history is tagged by exercise and the draft waits for it); "— reps" target for exercises without a plan target (now typical rep range, e.g. 6–10); status "in usual range" while the current calendar week was nearly empty (now rolling windows); swap sheet listed only affected alternatives; sidebar highlighted Train on Resilience; wrapping "Check in" button.
- Also fixed a flaky unit assertion: encrypted-backup test checked that base64 ciphertext lacked the digits "315", which random ciphertext can contain (~4%/run); it now checks quoted plaintext keys that base64 cannot produce.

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
- Stage order: 13 (core) was executed after 09 and before the optional, feature-flagged 10–11, so
  the core release is complete first; 10–11 follow, then 12 validates everything.
- Ask APEX answers in place (sheet / side panel) instead of navigating to the Coach tab, so a
  workout is never interrupted; the Coach tab keeps conversations, memory and free text. The
  session review's "Review with the coach" now runs in place too (the old pending hand-off was
  removed).
- New Anthropic setups use Claude Haiku 5.5 for live questions and Claude Sonnet 5.5 for analysis
  and planning, with provider fallback disabled. Saved configurations retain their choices and
  can apply the cost-saving preset in Settings.
- The AI runs only on an explicit tap (CLAUDE.md "no automatic sends"; stage 13 forbids automatic
  paid requests on launch, set completion or weekly events). Always-on insight comes from the
  on-device engine; "Review everything" gives a one-tap cross-data AI review. An opt-in automatic
  review would need the creator to amend that rule (offered, not built).
See `docs/adr/` (0011: creator-directed blue/black palette and jaredvogler.com identity; 0013:
official Anthropic SDK behind an APEX-owned outbound boundary; 0014: coach agent architecture).
Key: Vite + React SPA, Dexie + Zod,
canonical kg + entered values, demo DB isolation, custom SW, single-source CSP allowlist,
gateway-preferred AI transport, SVG charts, pure deterministic domain, npm 11 lockfile.
- Artwork: ChatGPT-generated welcome and three competition-lift illustrations, plus responsive
  vector anatomy refined with Codex. See `docs/ASSETS.md` for asset slots and addition criteria.

## Feature flags
- `flags.lab` (per device, Settings → Labs, default off): Strength lab (stage 10).
- `flags.voice` (default off): typed / spoken set entry in the workout screen (stage 11).
- `flags.bodyImport` (default off): body-weight import from a file (stage 11).
- Screen wake lock is a normal setting (Display & timer, default off), not a flag.
- `equipmentTags`, `videoAnnotation`, `wakeLock` flag IDs are reserved and never shown.
- AI is not a build flag: it is a per-device setting, off by default (`apex-ai` config `enabled`).

## Known limitations
- Automated cross-platform regression projects use Chromium. The mobile review added a WebKit
  smoke pass. Physical iPhone testing remains open.
- Tissue exposure is a qualitative proxy from catalog tags (not tendon force or strain); upper-limb
  tendon evidence is sparse and labelled as such.
- Symptom thresholds are conservative product rules, not a clinical protocol; APEX never diagnoses
  or prescribes rehab / return-to-sport timelines.
- How good a real AI is as a coach has not been measured. `npm run eval:ai` is ready for it and needs an
  authorized key. Per-tier model choices apply to Anthropic connections.
- With normal good and bad days, many real stalls can't be seen in their first weeks. APEX says "not clear
  yet" then. The scores in SCIENCE.md come from simulated athletes with one problem each.
- AI: verified against intercepted responses and the installed SDK, not against the live Anthropic
  API (no authorized credential). Gateways and local models need the deployer to add their origin
  to `deploy/csp.json` and redeploy. Session spend resets on reload (the monthly ledger persists).
  Costs are local estimates at list prices. JS strings cannot be wiped from memory; locking drops
  references only.

## Next tasks
- Physical iPhone (Safari + installed PWA) pass of onboarding, a full workout, offline, backup/restore.
- With the creator's authorization: one live provider check per offered AI mode, and `npm run eval:ai` for the
  second opinion (about $0.63 for 20 athletes with the default model, at most $3.47). Then decide whether a
  cheaper model does as well. The other coach questions have no score yet.
- Supersets for accessories that don't compete, when time is short: the records have a field for them, the time
  model, the planner and the workout screen don't use it yet.
- Optional features: QR/NFC equipment tags; on-device video technique analysis (locally hosted pose
  models, validation first).
- Housekeeping: one-time repository-wide Prettier normalization (not enforced in CI today); startup
  size — zod's JSON-schema processors (~20 kB gzip) load at startup.
