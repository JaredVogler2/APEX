# ADR 0028 — Room for what a stalled lift needs

Date: 2026-12-25 · Status: accepted · Adds to ADR 0018 and ADR 0022

## Context
APEX could say "too little work for this lift" and then offer smaller weight jumps, because one more set had
no room. Measured on every plan, that was the answer for a stalled squat or deadlift on the default plan
at the default 50 minutes, and at 40 minutes for at least one lift on every plan past the first year. The rule
that no change may ever cost another lift a set protected a bench press with eleven hard sets a week from giving up one.

The same measurement showed two smaller faults in short workouts. A tendon exercise was put on the day where
most of its own sets survived, even if a day existed where the lifts lost none. And once trimming had taken
out something big, the minutes left over went to a new extra exercise before the second lift and the tendon
work got their own sets back.

## Decision
- **One more set may go on one day.** When it doesn't fit in every workout with the lift, it is tried on each
  day that has the lift. The change then stores its plan day (`dayKey`, optional, not indexed, so no new
  schema version) and says so: "Add one squat back-off set a week. On Bench medium + squat light …". On a plan
  without that day it applies to every day with the lift.
- **A lift with plenty may give up a set.** Plenty is ten or more hard sets a week after giving it up. A lift
  that is itself stalled, falling or not yet clear gives up nothing. The offer names the price: "It means fewer
  sets of Long-pause bench on Deadlift + bench volume." Tendon exercises still never go for it.
- **When only time is missing, APEX says that.** The finding names the first choice and the shortest workout
  that has room for it, next to the best change that fits today.
- **Tendon work goes on the day where it costs the lifts the fewest sets**, and only then where most of its
  own sets fit.
- **Minutes left over go back to what was cut first in importance:** the main lift, tendon work that is due,
  the second lift, a second tendon set, then accepted changes. New extras come last.

## Consequences
- At 50 minutes every plan except the 2-day plan and the advanced 4-day plan has room for one more set of any
  lift. Those two lack it for the deadlift only and say that 60 minutes would do.
- Over nine plans and ten lengths, short workouts keep 8 more lift sets in total (1,569 instead of 1,561). Tendon
  work loses 3 of 425 sets and no day.
- Ten hard sets a week as "plenty" follows the dose–response studies in SCIENCE.md. It is a product rule, not a
  personal limit.
- The example data now follows this plan, with a deadlift that stopped improving, so the first thing a visitor
  sees is a real finding with a change that fits.
