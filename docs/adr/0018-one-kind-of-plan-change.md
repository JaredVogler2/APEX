# ADR 0018 — One kind of plan change, whoever suggests it

Date: 2026-12-25 · Status: accepted

## Context
The weekly plan could only be replaced by another template. Everything that found a problem had its
own way of fixing it: plateau changes, training focuses, experiments and coach proposals each
altered the plan differently, and the muscle map and the left/right findings could not alter it at
all. An athlete could not swap one exercise for good.

## Decision
- A plan change is a small record (`planEdits`, schema v9): add, swap, take out or re-size **one**
  exercise, on one day or every day it fits, with who suggested it, why, what it should move, and
  when to look again.
- `applyEdits` (`domain/planner/edits.ts`) turns a template plus the active changes into the
  athlete's own plan. The planner, week view, coach and Strength lab read that plan. Published
  templates are never modified.
- Suggestions from the muscle map, weakness checks, goals and the coach are all this same record.
  Nothing applies until the athlete accepts it. A "no" is remembered for eight weeks by what the
  change would have moved (`suggestionKeyOf`), so the next source doesn't repeat it.
- Every suggested change states a measurable aim before it starts (`predictEdit`). At the review
  date `reviewEdit` checks it against the log and first asks whether it was done at all.
- Changes for **today only** are not records. They live in one setting, `training.today`, with
  today's day, minutes and readiness. Home, Train and the plan share it; it lapses at midnight and
  is used up when a workout starts.
- A number of sets picked for today is used exactly. A weekly number still gets lighter in review
  weeks.

## Consequences
- Plateau changes, focuses and experiments keep their own tables and screens. `planChanges` lists
  them all in one place, so there is one answer to "what is different, and why?".
- Merging keeps the list short: swapping twice leaves one swap, and swapping back leaves none.
- The athlete's own additions can drop out of a short session like anything else, but only after
  every optional exercise (`domain/planner/fit.ts`).
- The aims are planning targets chosen by rule, not forecasts.
