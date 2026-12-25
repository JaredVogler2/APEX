# ADR 0017 — Progression follows the log, and every athlete starts with a plan

Date: 2026-12-25 · Status: accepted · Break, limit and side rules refined by ADR 0030

## Context
Following the plan exactly made it get easier every week. Top-set targets came from an estimated max
that ignored reps in reserve, so 200 × 3 with 2 left planned about 185 next time, then 170. The
linear plans compared each jump with that same low estimate and never allowed it. Tests checked one
session at a time, so nothing failed. Separately, onboarding never started a weekly plan: Day 1
repeated, there was no lighter week, and holds in the beginner plan were prescribed as reps.

## Decision
- `domain/planner/history.ts` is the only place that turns logged sets into planner inputs. It counts
  reps in reserve, compares like with like (exercise, lift standard, planned reps and effort, side),
  and ignores back-offs and deliberately light sessions. The app, the coach and the long-run tests
  share it.
- `progression.ts` anchors each target to the last comparable set and moves one step from there. A
  lighter weight must carry a reason; a test checks more than 15,000 combinations.
- Accessories, holds and one-sided work progress from their own logs (`prescribe.ts`).
- Onboarding starts the recommended plan in the same transaction as the profile. There is a plan for
  2–6 days a week; first-year lifters stop at four.
- Sessions store `dayKey`, so the next day never depends on titles. Older sessions still match by
  title.

## Consequences
- `src/test/followPlan.ts` follows every template for eight weeks with a simulated lifter who logs
  effort honestly, not at all, or badly. Any future planner change has to pass it.
- Planning estimates now differ from the estimates in Progress, which stay as they were: those are
  labelled records, these are only used to plan.
- Step sizes and break rules are practice-based defaults (see `docs/SCIENCE.md`).
