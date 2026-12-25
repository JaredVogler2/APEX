# ADR 0024 — One estimated max per lift

Date: 2026-12-25 · Status: accepted

## Context
The app showed up to three different bench numbers at the same time. Home and Goals took the best set of
twelve weeks, Progress took the newest workout, and the planner had a number of its own. A total of 955
sat next to three lifts that add up to 910.

All of them also came out too low. They counted the reps that were done and not the reps that were left,
and the plan stops short of failure on purpose. On simulated lifters whose true max is known, the newest
workout read 6.6% low. The trend had the opposite fault: effort rises through every block, so the reps
alone rose faster than the strength did.

## Decision
- **One rule, one function** (`domain/strength/estimate.ts`): the best of the last three workouts with the
  lift within 56 days, each by Epley on the reps done plus the reps left. After missed reps the newest
  workout counts alone.
- **Blank is not zero.** Without logged effort, a set that went as planned counts with the planned
  reserve.
- **When the log is old or empty,** the number is what the last workouts showed, or the newest set typed in
  at setup. Both are marked as rough, and the odds of a goal get wider with them.
- **Everything uses it:** Home, Goals, Progress, the lift page, the ranked answer, the planner's first
  weights, the strength balance and the coach.
- **The trend** is a Theil–Sen slope over the same estimates in the last 84 days.
- **The reps-only number stays visible** on the lift page as a muted line, because it is what a lifter
  sees in other apps, and in the personal records.
- **"Stopped improving" needs two things:** no new best for as long as the athlete's level allows (4, 6 or
  8 weeks), and sessions since that best which rise at less than half the usual pace for the level.

## Consequences
- The same number everywhere. Tests compare the screens' sources with the coach's tool
  (`src/app/oneMax.test.ts`).
- On the simulated lifters the shared number is 0.8% high with a typical error of 2.8% (reps only:
  6.6% low, 7.4%). See docs/SCIENCE.md.
- Estimated maxes went up by 3 to 7% for most athletes. Nobody got stronger that day: the old number was
  wrong. Confirmed singles didn't change, and only those reach a goal.
- Lifts that improve slowly are called a possible plateau less often: 27% instead of 37% of 16-week logs
  at 0.25% a week, 27% instead of 51% at 0.15%. Real standstills are found about as often as before.
