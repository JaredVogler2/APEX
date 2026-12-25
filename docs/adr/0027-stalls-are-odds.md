# ADR 0027 — Whether a lift has stalled is a matter of odds

Date: 2026-12-25 · Status: accepted · Replaces the stall rule of ADR 0021 and ADR 0024

## Context
"Stopped improving" meant: no new best for 4, 6 or 8 weeks, and a slope under half the usual pace. Scored on
simulated lifters whose true strength is known, that rule found 44% of the stalls that were 11 to 14 weeks
old, and a quarter of its "high confidence" calls were wrong.

The reason is the log, not the threshold. The best set of a day misses the true max by about 3.4%, because
form changes from day to day and nobody counts the reps left exactly. An intermediate lifter gains about 1%
in four weeks. No rule can read the last few weeks of one lift with certainty, so a rule that answers yes
or no hides how little it knows.

## Decision
- **One question:** did the lift gain at least half the usual pace of the athlete's level over the last four
  weeks? The answer is odds (`domain/plateau/odds.ts`).
- **How:** the possible stories of the log are weighed against each other. The lift kept one pace all along,
  or it changed it some weeks ago. What usually happens at the athlete's level decides how likely each story
  is beforehand, and the workouts decide the rest. How far this athlete's workouts scatter is learned from
  their log. One odd day counts, but only so much.
- **The words follow the odds.** From 50% a lift "may have stopped improving", from 60% it is called stalled,
  from 80% (with effort logged) APEX is sure. "Progressing" needs 70% and workouts that really rise.
  Everything between is **"Not clear yet"**, and the screens say so instead of leaving the lift out.
- **"May have" doesn't jump the queue.** An unsure stall ranks behind sure findings.
- **Lifts are judged together too.** What lifts share, such as sleep, food or tiredness, stops them together.
  Three lifts that each look a bit flat are better evidence than any one of them.
- **A falling lift gets less work first.** Only what *changed* counts as the cause: fewer sets or days than
  before, or easier ones. Without that, more work isn't offered.

## Consequences
- On fresh simulated lifters the odds are right about as often as they say (docs/SCIENCE.md).
- More is found, and earlier when a lift falls. The price is that some lifts read "Not clear yet" for weeks.
  That is the truth about them.
- Many real stalls stay out of sight in their first weeks, and much longer when effort isn't logged. APEX
  asks for effort first in that case.
- The assumptions (how often lifts change pace, how much days differ) come from the simulation and from
  studies of test–retest strength, not from this athlete. They matter less with every workout.
