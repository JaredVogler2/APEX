# ADR 0030 — The rules for a weight hold for every set, side and day

Date: 2026-12-25 · Status: accepted · Refines ADR 0017, ADR 0018 and ADR 0022

## Context
An independent review ran the planner against logs that don't follow the plan: single heavier sets, long
breaks, a lift trained every three weeks, a weaker side, sore areas, changed plans, and workouts changed
half-way. The rules of ADR 0017 were right for the main case but had gaps:

- A set chosen heavier than planned, for fewer reps, could become the next weight for sets of five.
- After more than twelve weeks away the last weight came back in full. Work that came around every three
  weeks was made lighter each time, down to nothing.
- The side with more in the log could set the weight for the other side.
- A weight limit was checked for most sets, not for warm-ups, test sets, extra sets and holds.
- An exercise skipped or swapped because it hurt could come back when the athlete added time.
- A chain of plan changes could lose the lift it started from, or leave an exercise on one day after it was
  taken out on all days.

## Decision
- **What a set shows depends on why it differs from the plan.** Over 5% heavier than planned and short of the
  reps is another set, chosen on purpose: it says something about strength, but doesn't set the next weight
  for the planned reps. Reps missed by far make the next weight follow what the set showed.
- **A break counts once.** 21 days: about 5% lighter; 42: 10%; 84: 20%; half a year: 30%. It counts from the
  workout the weight comes from, also for a max entered by hand. If the last workout went well after a rest
  as long as this one, nothing is taken off.
- **Every planned set passes the same gate:** the limit of a sore area, a hold, and the side it is for. A side
  without a recent set of its own gets no weight instead of the other side's.
- **Between sets APEX names the weight** ("Use 185 lb"), not a percentage, and says nothing about a heavier
  set done on purpose.
- **Skipped by hand stays skipped.** Only work left out for time comes back with more time. Swapping during a
  workout plans only the sets still to do, in the new exercise's own reps, rests and sides.
- **A shorter list of changes must train the same week.** Merging changes is checked against applying them
  one after another; when the result differs, the new change goes on top. "On all days" means every day,
  adding never takes a set away, and the same change from two taps counts once.
- **One weekly plan is in force.** After a restore, the plan trained last goes on. The same plan on both sides
  is one block with the workouts of both, and the app names the plan it kept.
- **Goal work is added, never put in place of an exercise the athlete chose.**

## Consequences
- With one workout a week for 30 weeks, a simulated lifter's deadlift goes up 19–21%; before, breaks were
  counted again and again and it fell by 36–39%.
- `edits.test.ts` applies random chains of changes to every plan and checks each step against what it says.
- The steps are product defaults resting on the studies in `docs/SCIENCE.md`, not individual predictions.
