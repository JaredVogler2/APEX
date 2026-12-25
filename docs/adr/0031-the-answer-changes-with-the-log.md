# ADR 0031 — The answer changes with the log, not with the calendar

Date: 2026-12-25 · Status: accepted · Adds to ADR 0021, ADR 0026 and ADR 0027

## Context
An independent review followed simulated athletes through days on which they logged nothing. Within six rest
days 12% of 1,440 logs changed their verdict: "progressing" became "not clear yet", or a stall appeared,
although nobody had trained. The question was whether the lift gained over the last four weeks *up to today*,
so every empty day moved the window and with it the odds.

The review also found answers that didn't hold together:
- "Your lifts are moving and your plan covers the rest" right after a "not now" to a stalled bench press.
- For missed workouts, a plan with fewer days or minutes that had no room for one of the lifts.
- Two findings that asked for longer workouts at once, or one that asked for more of them next to one that said
  too many are missed.
- A plan change that was kept after its review went on counting as "running", so the same gap could never get a
  second step.
- "Your lifts still go up" where they weren't all judged, and a "new best" on numbers lower than an older one.

## Decision
- **A lift is judged on the day it was last trained.** Rest days change nothing. After four weeks without it, it
  isn't judged, and the app says when it was last trained. The calendar only decides what is about today: a
  planned lighter week, pain, and full weeks of work, which are compared once they are over.
- **A new best has to beat the old one.** The date next to a best estimate is the day of that estimate.
- **Fewer days or minutes never cost a lift.** For missed workouts APEX offers a plan or a length only if every
  lift keeps most of its sets there. If that takes longer workouts than usual, it says so. If nothing fits, it
  suggests a short workout on a busy day instead.
- **One suggestion about days and minutes at a time.** Anything else that needs room says to settle that first.
- **"Not now" isn't "all is well".** Once everything is put aside or turned down, APEX says that it has nothing
  new to suggest and names the lifts that still don't go up. One tap brings back what was put aside, with
  everything it suggested.
- **How long a no holds.** A plan change: eight weeks. An option for a stalled lift, another plan, or a page to
  open: four. A lighter week, or two weeks for sleep and food: two. A change that was tried and stopped: twelve.
- **A change that was kept is part of the plan.** It no longer stands for the finding behind it, so if the gap is
  still there, the next step can be suggested, but never the one that the plan already has.
- **Only a promise that is kept.** A day for the next look is named only for changes that have a review.

## Consequences
- Nine rest days change no verdict in those 1,440 logs. On the tenth, 3% change: a whole week without the lift
  reads as a lighter period.
- The odds stay as close to the truth as before (docs/SCIENCE.md, same logs judged both ways).
- A lift that is trained rarely keeps its last verdict for up to four weeks. The date of its best estimate is
  shown with it.
