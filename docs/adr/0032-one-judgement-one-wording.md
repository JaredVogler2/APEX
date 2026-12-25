# ADR 0032 — One judgement, one wording

Date: 2026-12-25 · Status: accepted · Adds to ADR 0021 and ADR 0031

## Context
The same lift is described on Home, Progress, the lift page, the plateau check, the weekly review, in the Coach
tab and in the on-device answers. Reading all of them side by side for ten simulated athletes showed that they
could disagree, although each was right by its own rule:
- The Coach tab's list judged lifts itself ("flat or down") and counted the week's workouts in its own way.
- When all lifts stopped together, Progress suggested one shared change, but the plateau check and the coach
  still offered each lift its own.
- The coach said "keep going" about a lift whose weights are held because of pain, recommended a change for a
  lift that isn't clear yet, compared four weeks with a week that had only just begun, and praised a plan with
  more days while its main answer asked for fewer.
- "Session" and "workout" meant the same thing.
- "Default session length" in Settings changed a number that an active plan never reads.

## Decision
- **A sentence about a lift comes from the plateau check.** Screens and the coach show its headline, its odds
  and its advice. None of them judges a lift again.
- **Numbers about the week come from the plan** that the athlete follows: days done and wanted, minutes, what is
  next. A setting that a plan replaces shows and changes the plan's value.
- **What several lifts share comes first everywhere.** The plateau check opens with that one change. Each lift's
  own options are one tap below it.
- **Weeks are compared once they are full.** Sets are compared by effort only if at least half of them have it.
- **Pain and lighter weeks change the wording.** A lift with held weights is never told to keep going, and easy
  sets in a lighter week are called planned.
- **One word per thing.** Athletes read "workout". "Session" is only used for a time of using an AI connection.
- **The answers are tested as text.** `src/coach/answers.test.ts` asks every on-device question for every
  simulated athlete and checks that the answer is made of whole sentences, passes the safety check for AI text,
  and recommends only what the plateau check recommends.

## Consequences
- A new screen or answer about a lift needs no rule of its own, only `PlateauReport`.
- The names in the code (`sessions`, `sessionId`) and stored records stay as they are, so no migration is needed.
