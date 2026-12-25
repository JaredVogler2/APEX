# ADR 0021 — One ranked answer to "what's holding me back?"

Date: 2026-12-25 · Status: accepted

## Context
APEX had seven places that each looked for problems: the plateau check, the muscle map, strength
balance, left and right, tendon exposure, weak links and the coach. Each was right about its own part.
None said which finding mattered most, and an athlete had to open them all and choose.

While joining them up, simulated athletes with a known problem showed that some answers were wrong:
lifts still read "Progressing" weeks after their last best, a lift made lighter by tiredness was
explained as "too few heavy sets", and three accepted changes never reached the workout.

## Decision
- **One pure function ranks everything** (`findLimiters`, `domain/insights/limiters.ts`). Progress
  opens with its first finding: what it is, the numbers behind it, the most likely cause, what else it
  could be, and **one** change with its cost and the date it gets a look. Up to three more findings and
  every detailed screen stay a tap away.
- **The order is fixed and shown to the athlete** ("How APEX decides what comes first"): pain → missed
  workouts → workouts too short for the lifts → lifts stalling together → one lift stalling → a lift or
  muscle behind the others → gaps in muscles and sides → missing information. Inside a step, the lift
  furthest from its goal comes first. There is no hidden score.
- **Shared causes before single ones.** When all lifts stop together the answer is a lighter week, food
  or sleep, not three separate exercises. While losing weight on purpose, holding strength is a good
  result and nothing is suggested.
- **Options are tried on the athlete's own week first** (`fitReport`). One that has no room is left
  out; the others say what they cost. The same `opensGap` rule applies as for muscles: closing one gap
  may not open another.
- **An accepted change must change the workout.** Every plateau option is tested against every plan
  template (`trials.test.ts`).
- **Yes and no are both reversible.** Each returns an undo, offered in the message. "Not now" on a lift
  brings the next option; on a plan change it holds for eight weeks whoever asks next.
- **A stalled trend is judged by its last best.** After two thirds of the patience period without a
  best, a lift only counts as progressing when the sessions since then still rise. Patience depends on
  training age. Lighter weeks, time away and the first three weeks back don't count against a lift.
- **A lighter week is one thing** with one name, whether the plan brings it every fourth week or the
  athlete asks for it. It makes the plan lighter and is never judged.
- **The coach uses the same list** (`get_limiters`) and is told to keep its order and suggest one
  change. The on-device review is built from it as well.
- **Only what was agreed to leaves the device.** Training tools can mention symptoms indirectly ("on
  hold because of your elbow"). Without the "Symptoms and recovery" category, one filter at the exit of
  `runTool` (`coach/sharing.ts`) removes such sentences and states, and refusals become neutral. A test
  runs every training tool for an athlete in pain and checks the output.

## Consequences
- The order is a product decision, written down and testable, not a statistical ranking.
- The filter works on words. A new tool that describes symptoms in other words needs those words in
  the filter; the test covers every tool in the registry, so a new one is at least checked.
- "What limits me" now needs the planner. It is worked out after the first paint and takes up to 0.2 s.
- `src/test/knownAthlete.ts` holds the simulated athletes with a known limit. The coach's weekly review
  is scored against the same ones.
