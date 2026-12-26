# ADR 0019 — The plan evens out the week

Date: 2026-12-25 · Status: accepted

## Context
The muscle map could say that calves or side delts got no work for a month, and nothing happened. The
fix was left to the athlete, who then had to find an exercise, a day and the minutes. Left and right
were logged separately on one-sided exercises but never compared: a 40 lb left row next to a 70 lb
right row for eight weeks raised nothing.

A first version picked extra work from the last six days of the log. It chose a different exercise
from week to week, so nothing could progress.

## Decision
- **A normal week decides.** `weekContext` (`domain/planner/week.ts`) plans every day of the athlete's
  own plan at their usual minutes, in a build week, ignoring what happened lately. For each day it
  picks up to two exercises for muscles the rest of that week leaves short. The same exercise then
  comes back on the same day, so its weight can go up. What the day had the last two times stays unless
  something else helps clearly more. The log is otherwise only used to catch up on work that was cut
  short, and only with minutes to spare.
- **One measure of a good week.** `coverScore` (`domain/planner/coverage.ts`) scores a week by how close
  each muscle is to the low end of its typical range. Early sets count more than later ones, helper
  muscles such as front delts and forearms count half, and muscles with a goal count one and a half
  times. The same score decides which optional exercise goes first when time is short.
- **What it may touch.** Only optional accessories the plan chose itself, and third sets of
  accessories. Never the main or supporting lifts, tendon work, goal work or a change the athlete
  accepted.
- **It is visible and optional.** Extra work carries the badge "Evens out your week" and its reason.
  Anything that made room is listed. "Even out my week" turns it off (`training.autoBalance`).
  Choosing "Every week" on such an exercise keeps it for good; taking it out leaves that muscle alone
  for eight weeks.
- **When minutes aren't enough,** the muscle's sheet offers one change to the plan (ADR 0018). It is
  tried on the normal week first, so it states what it adds, what it takes the place of and what it
  should have moved by the review. It is only offered when the whole week gets better, it adds at
  least two sets or reaches the target, and no tendon work goes. Otherwise the sheet says there is no
  room and what would make some.
- **Left and right.** `sideGaps` (`domain/strength/sideBalance.ts`) compares the two sides of each
  one-sided exercise workout by workout, by estimated max, reps or time. It needs three workouts with
  both sides and the same side behind in three of four. From 10% it says "worth watching", from 15%
  "clear gap" with one extra set for the weaker side, unless the gap is already closing. Workouts with
  pain of 3 or more are left out.
- **Minutes left over after trimming** go back to work that was cut, in order of importance (ADR 0022).

## Consequences
- Short weeks change: at 50 minutes Foundations (3 days) now trains side delts and calves (0 → 3 sets
  each) in place of third rowing sets.
- At 30 minutes with two main lifts there is no room for extra work, and APEX says so.
- The ranges and the 15% line are rules of thumb. They steer training; they say nothing about injury.
