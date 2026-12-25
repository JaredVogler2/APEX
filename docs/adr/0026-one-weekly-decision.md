# ADR 0026 — One decision a week, a second opinion, and a score for both

Date: 2026-12-25 · Status: accepted

## Context
The coach answered questions one at a time. Nothing looked back at a week as a whole, nothing checked
whether APEX's own forecast came true, and nothing used what had come of earlier changes: a change that
had already failed could be suggested again. The AI could be asked about anything, and nobody could say
how good its answers were.

## Decision
- **A review of the week** (`/review`, `domain/review`). It covers this week once its planned workouts are
  done, otherwise the last full week. It shows what was done and new bests, checks APEX's forecast of four
  weeks ago against today, and ends in **exactly one decision**: something to do about pain, a change that is
  due for a look, one change to try, or nothing. When a lighter week is on, a stalled lift waits for it.
  Everything is worked out on the device. No AI is needed.
- **The forecast is checked, not remembered** (`domain/goals/expectation.ts`). The goals' forecast is worked
  out again from the log as it stood 28 days ago, with an 80% range. Nothing is stored, so it works on old
  logs too and can't drift from what the goals say.
- **What came of a change is used.** At its review date the log gives a verdict; the athlete keeps the
  change, gives it more weeks, or stops it. A kept change stays in the plan and leaves the lift free for the
  next idea. What didn't help isn't suggested again for twelve weeks, and the finding says what was tried.
- **Lighter weeks are lighter.** The planner used to fill the minutes they free with extra exercises.
- **One deep question for the AI: a second opinion** (`coach/caseFile.ts`, `coach/secondOpinion.ts`). It gets
  the same facts as APEX, prepared in one go, and picks one finding, one explanation and one change.
  - *Blind.* It isn't told what APEX would do. Findings, explanations and changes come in alphabetical order
    without rank, confidence or odds, and what the log can only make likely is put as an open question
    ("may have stopped improving"). The screen then says whether both agree.
  - *Bounded.* It can only pick from changes that APEX has already tried on the athlete's own week. It
    can't write a change of its own.
  - *Checked.* Each sentence needs a source, and every number in it must be in the facts. Diagnoses,
    promises, max tests and training through pain are taken out. What is left out is counted and shown.
  - *Not asked* when pain decides, or when too little is logged.
  - When no reply can be used, APEX's own review is shown and says so.
- **Its cost has a ceiling before it is asked.** Prepared questions declare how many calls they can take and
  how long an answer may get, and the confirmation shows the worst case. A reply that is cut off, declined
  or unreadable is billed by the provider, so it counts toward the athlete's limits as well.
- **Both answers are scored** on simulated athletes whose problem is known (`eval/`): `npm run eval:coach`
  for APEX's own answer, `npm run eval:ai` for an AI. The rules were tuned on one set of athletes and are
  reported on another. The AI's score is shown next to three that need no AI: the best pick possible,
  always the first on the list, and always "change nothing". See docs/TEST_PLAN.md.

## Consequences
- **A second opinion can explain, but hardly be more often right.** On 288 simulated athletes APEX's own answer
  is right 63% of the time, and the best pick from the same list 67%. What APEX misses isn't in the log yet.
  That is why the weekly review never waits for an AI and the second opinion is an extra tap.
- How good a real model is **has not been measured yet:** `eval:ai` costs money and needs the owner's approval
  and key. Without a limit in dollars it only says what it would cost.
- Simulated athletes have exactly one problem, and their logs are tidier than life. The scores compare
  versions of APEX with each other. They don't say how often it is right about a real person.
- The check of the AI's text knows digits, not number words or months. A wrong "three weeks" can get
  through. The change it offers is always APEX's own.
- With a single finding the choice is that one or nothing, so agreement means little then.
- Opinions depend on the model, and an athlete can choose a model that has never been scored.
