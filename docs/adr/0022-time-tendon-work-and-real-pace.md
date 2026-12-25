# ADR 0022 — Time, tendon work and real pace

Date: 2026-12-25 · Status: accepted

## Context
"50 minutes" is the promise most sessions break. Five things were wrong:

- **Tendon work was the first to go.** It was planned as an optional extra, so a full day never had it,
  and work that was missed on Monday was simply gone.
- **Estimates never learned.** An athlete who always took 65 minutes for a 50-minute plan got the same
  plan again.
- **Changing the time in a workout did nothing** until the next set, and then the first suggestion was
  to skip the tendon hold. The plan, the running workout and the coach each had their own trimming rule.
- **Every hard set rested as long as the hardest one.** Five minutes after a back-off set with three
  reps in reserve cost a whole exercise a day.
- **Very short workouts starved a lift.** At 20 minutes the squat could go untrained for weeks.

## Decision
- **One order for less time** (`domain/planner/fit.ts`), used by the plan, the running workout and the
  coach. First to go: tendon work the week doesn't need, third accessory sets, optional accessories,
  supporting accessories, accepted changes, a second tendon set, the second lift's third set, the main
  lift's fourth set, tendon work that is due, more back-off sets, the second lift. Minutes that come
  free go back in the reverse order. Rests and warm-ups are never shortened.
- **A weekly tendon target** (`domain/planner/tendon.ts`, `tendonWeek.ts`). Each competition lift in the
  plan has one targeted tendon exercise a week, always the same one on the same day, so it can progress.
  It is planned, not optional. What a workout leaves out is due again in the next workout with room.
  Nothing is planned within two days of the last targeted work. **Once a week is a product default,**
  shown as such, on top of what the lifts already ask of a tendon.
- **The app learns how long workouts really take** (`domain/timing/pace.ts`). Active time, without
  pauses, is divided by the time model for the work that was really logged. The median of the last eight
  workouts within eight weeks (three at least) stretches or shrinks the whole estimate, between 0.85
  and 1.4 times. It never shortens a rest. A workout left open ends two minutes after its last set.
  Measuring against the raw model, not the adjusted plan, keeps the factor from feeding on itself.
  "Plan with my real pace" turns it off.
- **Rest follows effort** (`restAfter`). The longest rest is for heavy triples with two in reserve, the
  middle of the lift's range for other hard sets, three minutes for sets with three or more in reserve
  and in the first year of training. No main lift ever gets less because time is short.
- **Re-planning starts from the workout as planned** (`domain/session/refit.ts`). Less time trims in the
  same order; more time brings back exactly what was left out. Sets already done stay. An exercise the
  athlete warmed up for keeps a work set. Exercises the athlete skipped stay skipped, and their own
  choices go last. Running more than five minutes over, the workout offers "Trim to fit" and "Keep
  everything" side by side. Nothing changes without a tap, and Undo keeps sets logged since.
- **The lift that waited longest goes first** when only one fits and it has waited at least a week.
- **The coach may propose the same thing** (`propose_shorter_workout`). It is worked out again when the
  athlete accepts, and goes stale after 15 minutes or when the workout has ended.
- **Suggestions promise only what fits.** All sets named in a title must fit on every day it names. A
  change never costs a tendon exercise, sets of another lift or sets of the competition lift itself, and
  its price is named, fewer tendon sets included.
- **Extra work keeps its place.** The exercise that evened out a day the last two times stays unless
  another one helps clearly more (half as much again) or it no longer fits within two minutes. Before,
  one more warm-up set could swap rows for raises for a week (adds to ADR 0019).

## Consequences
- At 50 minutes the default plan (APEX 1,000, 3 days) now has a tendon exercise for every lift each week,
  all sets of its lifts, and room for calves, side delts and rows. The same exercises come back on the
  same days for eight simulated weeks.
- At 30 minutes some plans have no room for one lift's tendon work. APEX says which lift, and what
  length would fit.
- A new athlete's plan starts with three sets to find the weight, and counts their time.
- Estimates move with the athlete. Someone who pauses the clock, or not, gets a different pace; the plan
  says how it was measured.
