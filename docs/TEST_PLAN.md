# APEX test plan

All gates run locally and in CI (`.github/workflows/ci.yml`). A test that is skipped is reported as
skipped — never as passed. Results of actual runs are recorded in BUILD_STATUS.md.

## Gates
| Gate | Command | Scope |
| --- | --- | --- |
| Lint | `npm run lint` | ESLint (TypeScript, React hooks, jsx-a11y, layering rules), 0 warnings |
| Types | `npm run typecheck` | `tsc -b` across app, service worker and node configs (strict) |
| Unit/integration/property | `npm test` | Vitest: domain golden fixtures, fast-check properties, repositories on fake-indexeddb, transport/agent with mock adapter |
| Build | `npm run build` | headers drift check, typecheck, production build, SW manifest |
| Secrets | `npm run scan:secrets` | regex scan of source + `dist/` for key patterns and personal data markers |
| Browser | `npm run e2e` | Playwright on the production preview: `mobile` (412×915, touch) and `desktop` (1280×800) Chromium |

Not gates, but how changes to the coaching rules are judged: `npm run eval:coach` and `npm run eval:ai`, below.

WebKit/Safari: Playwright's WebKit browser is not installed in the build container; Safari/iOS
behaviour is documented from platform docs and must be checked on a physical iPhone before release
(tracked in BUILD_STATUS "Manual verification outstanding"). Emulated mobile ≠ physical device.

## Domain test strategy
- **Golden fixtures**: hand-calculated values (e1RM, DOTS, plate loads, warm-up ramps, time model,
  goal totals, Theil–Sen slopes) written in the test with the arithmetic shown.
- **Properties** (fast-check): unit round-trip (lb↔kg), invariance of analytics to record order,
  duplicate-insensitivity (idempotent logging), monotonicity (more reps at same load ⇒ e1RM not
  lower), plate solutions never exceed target when rounding down, planner never exceeds budget
  except by an explained safety overrun, safety gates dominate any goal weighting.
- **Scenario histories** (synthetic, generated in code, clearly fake): true stagnation, noisy
  growth, single bad session, inconsistent RIR, planned deload, machine change, acute symptoms,
  sparse data, edited history, DST transitions, mixed units.

- **Plan changes**: applying, merging and undoing every kind on every template; the trimming order
  checked minute by minute from 120 down to 10 (work left out at one budget is left out at every
  shorter one, rests and warm-ups never change); reviews by rule, including "not done often enough".

## Data layer
Repository transactions roll back on any validation/reference failure; idempotent `opId`; soft
delete/undo; migrations from frozen fixtures; export → import round-trip equality; malicious import
(oversize, wrong types, prototype-pollution keys, script strings) rejected with no partial writes;
encrypted backup round-trip and wrong-passphrase failure; cross-tab live-query propagation.

## Browser journeys (Playwright)
1. New athlete onboarding (skip everything) → home empty states → start quick session.
2. Onboarding with baselines → 50-minute plan preview → full session: warm-up, working, timed hold,
   tempo set; rest timer; undo; edit; finish; review.
3. Reload mid-session: sets and rest deadline preserved; duplicate tap logs once.
4. Offline: after first load, go offline, reload, complete onboarding and a session. A page that
   loaded past the offline copy is taken back in and opens other screens without signal.
5. Export JSON → delete all → import preview → restore → data equal; bad file rolls back.
6. Cross-tab: two pages, workout lock, live updates.
7. Progress: actual vs estimated separation, table fallback, sparse states.
8. Resilience: symptom red flag blocks affected exercise in the next plan.
9. AI (mock/intercepted): consent preview, propose → accept applies once; reject changes nothing;
   CORS failure shows error with no fallback request.
10. Privacy capture: every request during journeys 1–9 is recorded; assert no request bodies or
    query strings to the app origin, no credential string outside the provider request headers,
    no third-party origins.
11. Accessibility: axe scan of each main screen (light and dark), keyboard-only session logging,
    320 px and 430 px widths without horizontal overflow.
12. Ask APEX (stage 13, `ask-apex.spec.ts`): two taps to an answer on every major screen with no
    typing; workout timer and unsaved entries preserved across open/close; proactive suggestions
    (snooze persists, tap runs in place); with AI configured, no request on launch, set completion
    or suggestions, exactly one request after tap + confirmation using the per-type model; offline
    answers on the device; axe and keyboard focus return.
13. Changing the plan (`plan-changes.spec.ts`): swap for today (survives reload, leaves the week
    alone, undo), swap and add for every week, the list of changes and Stop, exact sets for today
    used by the workout and then spent, ruling an exercise out and allowing it again; axe; 320 px.
14. An even week (`balance.spec.ts`): extra work shows its reason and can be turned off, kept or turned
    down; a muscle's sheet offers one change; a clear left/right gap offers one extra set; small gaps
    are left alone; axe; 320–430 px. `seedWorkouts` in `helpers.ts` adds finished workouts.
15. Strength balance (`strength-balance.spec.ts`): a lift that is always behind is named with its range,
    its source and one change; ordinary proportions need none; the comparison group; a test is offered,
    added, logged and read back on the review; axe; 320–430 px.
16. What's holding you back (`holding-back.spec.ts`): the first finding with its cause and one change;
    put aside, undo, try, take back; a new athlete is told what to log; pain always comes first and
    can't be put aside; axe; 320–430 px. The plateau check (`plateau.spec.ts`) uses the same cards, and
    a lighter week shows in the plan.
17. Time, tendon work and pace (`workout-time.spec.ts`): fewer minutes in a running workout show what
    goes first, apply with one tap, survive a reload and can be undone or brought back; running late
    offers to trim or keep everything; estimates follow the athlete's pace and that can be turned off;
    the weekly tendon card, doing it on its own, swapping it, turning it off and on; axe; no overflow.
18. Home as today's workout (`today.spec.ts`): exercises, weights and Start; less time, a run-down day
    and pain change it with one tap and back; one exercise swapped with undo; in progress; done for
    today; a new athlete's first weeks. The workout screen (`workout-screen.spec.ts`): log, rest and
    undo in full view at four phone sizes; the button names what it saves or what is missing; correct,
    leave out, jump to, add and remove a set; reopen a finished exercise; the hold countdown (fake
    clock); a check-in from the menu; axe; no overflow.
19. Goals (`goals.spec.ts`): a muscle goal shows what it changes, changes the plan, can be removed and
    brought back; a weight needs a number, gets odds, and a date out of reach moves in one tap with
    undo; tendon work twice a week from Resilience; only a confirmed single reaches a strength goal,
    which then moves to "Reached" and can be reopened; "General strength" creates a weekly goal; the old
    address in Settings; Save stays in sight for every kind at 320 px; axe; 320–430 px.
20. The week's review (`weekly-review.spec.ts`): the Coach tab offers it, it shows what was done, checks the
    forecast of four weeks ago and ends in one decision with Try it, Not now and Undo; a change that is due
    is looked at first; pain decides; a new athlete is told what to log; the AI's second opinion agrees or
    names another finding, costs one confirmation, and falls back to APEX's own review when its reply can't
    be used; axe; 320–430 px.

## Scoring the coach (`eval/`)
Ordinary tests check that a rule does what it says. They can't say whether the rules are any good. For that,
simulated athletes with **one known problem** train for 10 to 17 weeks on their own plan, and the answer is
compared with the problem.

- **Who:** 10 problems and healthy athletes (`eval/cases.ts`), on 4 plans, with effort logged honestly, too
  low, too high or not at all. Their form differs from day to day by 3% (SCIENCE.md) and they misjudge the
  reps they have left.
- **Two sets of athletes.** `tuning` is for working on the rules. `scoring` is for the report, and rules are
  never adjusted to it.
- **What counts as right:** the *first* finding names the problem. "Change goes at it" means that the one
  change it offers addresses it. For healthy athletes only a false alarm counts as wrong. Asking for effort
  first, and saying "not clear yet", are shown in columns of their own.

```bash
npm run eval:coach
```

prints the report and saves it to `eval/out/` (not in git). 160 athletes take about a minute and a half.
`EVAL_SET=tuning` picks the other athletes, `EVAL_REPEATS=2` doubles them, `EVAL_DAYS=0,1.5,3` compares how
much their days differ, in percent.

### An AI's second opinion
```bash
npm run eval:ai
```

builds the same questions the app would ask and says what they would cost. **It sends nothing** until
`APEX_EVAL_MAX_USD` names the most to spend and `ANTHROPIC_API_KEY` holds a key. It then goes through the app's
own code: same facts, same checks, the same spending limits. The report shows the AI next to APEX's own answer
and to three answers that need no AI: the best pick there was, always the first on the list, and always
"change nothing". No reply, a refusal and a reply that was cut off are counted apart from wrong answers.

| Setting | Meaning | Without it |
| --- | --- | --- |
| `APEX_EVAL_MAX_USD` | The most to spend, in dollars. The run stops before a question that could pass it. | nothing is sent |
| `APEX_EVAL_QUESTIONS` | Athletes to ask about, problems in turn. | 20 |
| `APEX_EVAL_TIMES` | How often each is asked, to see how steady the answers are. | 1 |
| `APEX_EVAL_MODEL`, `APEX_EVAL_DEPTH` | As in Settings → AI coach (`fast`, `balanced`, `deep`). | the app's default, `balanced` |
| `APEX_EVAL_PRICE` | Dollars per million tokens read and written (`2,10`), for a model APEX has no price for. | |

The replies, about simulated athletes only, are saved next to the report in `eval/out/`. The key is never
printed or saved.
