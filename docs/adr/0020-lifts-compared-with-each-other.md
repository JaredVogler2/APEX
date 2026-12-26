# ADR 0020 — Weak spots that never change are found by comparing lifts

Date: 2026-12-25 · Status: accepted

## Context
Every finding APEX had was a change over time: a stalled trend, a drop, a target not met. A lift that
has always been behind the others never changes, so it never appeared. That is the most common kind of
weakness, and the most useful one to know about.

## Decision
- **Lifts are compared with each other** (`compareLifts`, `domain/strength/ratios.ts`). The three
  competition lifts are each a share of the total. A supporting lift is a percentage of the lift it
  helps: close-grip and paused bench, incline and overhead press and row against the bench; front and
  paused squat against the squat; Romanian, paused and deficit deadlift against the deadlift.
- **Where a typical range comes from is always shown.** The shares come from public meet results
  (`norms.ts`; only summaries ship). Front squat and close-grip bench come from small studies. The rest
  are coaching rules of thumb and say so.
- **Two workouts must agree.** A low number from one workout is a "first look". A max the athlete
  typed in counts, is marked, and lapses after 180 days. 3% under the range still counts as typical.
- **A gap leads to one change to the plan** (ADR 0018): first a variation of the lift in place of
  another variation, then one more day or set, then an added exercise. Each is tried on a normal week
  first. It must land on its days, keep all main lifts and tendon work, and not leave the week more
  uneven. Otherwise the screen says there is no room or no fitting exercise.
- **Unknown lifts can be tested.** One set of five with about two reps left, offered on the plan at most
  once a week and never added by itself. It needs a steady number for the main lift, an ordinary day
  (no lighter week, no "run down") and room for it: no main or second lift gives way, and some tendon
  work stays. The first weight is the low end of the range, rounded down. A test has its own scheme
  (`check`), is marked in the workout, and its result shows on the review. "Not now" pauses tests for a
  week and that lift for eight.
- **Beginners get no tests.** In the first months every lift improves with practice.
- **Strength balance** (`/progress/balance`) shows it all, with the left/right comparison, which moved
  here from the muscle map.

## Consequences
- Whose meet results to compare with uses the existing reference category. Without one, the range
  covers men and women and is wider, so it finds less.
- People who enter meets train these lifts on purpose. The ranges describe lifters, not everyone.
- Build, technique and practice change ratios too. The wording stays "usually points to", and no change
  is made without the athlete's tap.
