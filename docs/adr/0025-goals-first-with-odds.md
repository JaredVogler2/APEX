# ADR 0025 — Goals come first, and dates come with odds

Date: 2026-12-25 · Status: accepted

## Context
Goals are the reason to open this app, and they were a form in Settings. A goal had no date and no
forecast outside the lift page. There was no way to aim for a muscle, for tendons or for training
regularly, and "General strength" at setup created no goal at all. A goal didn't change the plan
beyond the two main targets.

## Decision
- **Two sorts of goals** (`domain/goals/types.ts`). *Strength goals* are a weight: a total or one lift,
  reached only by confirmed singles. *Weekly goals* are a habit: sets for a muscle, days of tendon work
  for a lift, or workouts. They are judged on full weeks, Monday to Sunday, since the goal was set.
- **Goals live where they are used:** on Home, on Progress, on a page of their own with one page per goal,
  and in the sidebar on wide screens. The old address in Settings still works.
- **The sheet shows the consequence before saving.** For a weight: three dates (ambitious, likely, safe)
  and the odds of a date the athlete picks. For a weekly goal: what a normal week of the plan holds
  before and after, which exercise brings it, and which muscle loses work for it.
- **Goals are served first in the plan.** Work toward a goal is worth more than evening out the week
  (`GOAL_WEIGHT`), on top of what the muscle is worth anyway. Main and second lifts and the weekly
  tendon work of every lift are never given up for it. When the plan can't hold all of it, the app says
  how much fits and how many minutes would hold the rest.
- **Tendon goals go up to two days a week.** Each lift keeps its one day first. A second day is placed
  where it doesn't push out another lift's tendon work.
- **A forecast is odds, not a promise** (`domain/goals/outlook.ts`). It weighs the athlete's own trend
  against what lifters at their level usually gain, each by how exact it is. A date is "on pace" from
  even odds, "a stretch" from one in five, and "behind pace" below that. Beyond three years the app names
  no date and suggests a nearer step.
- **A date that passed or is out of reach** can be moved to the day with even odds in one tap.
- **The coach reads the same rows.** `get_goal_status` returns the texts and numbers of the goal pages.
  Without AI, the on-device answer uses them too. Tendon goals are shared only with recovery consent.
- **Every save, removal and "reached" can be undone.** Reached goals leave the plan and move to a list.

## Consequences
- The strength level behind "usual gains" comes from the estimated total, body weight and reference
  category on the device. Only the result (odds, dates) goes to a provider, under the training category.
- A muscle goal may take sets from other extra work. The sheet says so before it is saved, and the
  automatic balance work doesn't take them back.
- Two-day plans at 50 minutes hold almost no extra work next to the heavy lifts. The app says that
  instead of accepting a goal it can't serve.
- "General strength" now creates "Train N days a week", with N from the plan.
- Body weight goals stay on the Body screen with the fueling they need; Goals links there.
- No new database version: goals got new kinds and optional fields, and old backups still import.
