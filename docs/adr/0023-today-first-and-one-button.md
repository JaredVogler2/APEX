# ADR 0023 — Home is today's workout, and the workout has one button

Date: 2026-12-25 · Status: accepted

## Context
Two promises were broken at the moments that matter most.

- **Home didn't say what to do today.** Its "Start workout" button opened Train, where another button
  opened the plan, where a third one started the workout. The minutes, the exercises and the weights
  were only on that last screen.
- **The log button left the screen.** While resting, "Log set" was below the fold at 390 × 844 and cut
  off at 390 × 664 and 375 × 667: the common phone sizes with the browser bars showing. The rest timer,
  the undo button, the last set and the next set each took a block of their own.

And smaller ones: a finished exercise couldn't be opened again, only the very last set could be
corrected, a planned set couldn't be left out or skipped to, a weight changed for one set jumped back on
the next, a hold started the moment it was tapped, and the "One-hand layout" setting did nothing.

## Decision
- **Home is today's workout** (`features/home/Today.tsx`): the day, the exercises with their sets and
  weights, the minutes, and a Start button that starts. The two questions that change a session are on
  the card, one tap each: how much time, how do you feel. "Pain" opens the check-in. Each exercise can
  be swapped from its own row. Everything else on Home comes after it.
- **The same choices everywhere.** Home, Train and the plan show and change the same setting for today
  (ADR 0018), with the same controls (`TodayChoices`) and the same start (`useStartWorkout`).
- **The card follows the day:** today's workout, the one in progress, or "Done for today" with what
  comes next. A second workout stays one tap away.
- **One button in one place** (`LogBar`). The bar at the bottom of the workout always holds, from top to
  bottom, the rest that is running, one step back, and the one thing to do next: log this set, start or
  stop the hold, resume, finish. It says in numbers what the tap will save, or what is missing. For 0.7
  seconds after a set it says "Logged" and ignores taps, so a double tap can't save two sets.
- **Undo is always in the same spot,** next to it, and gives back what was typed. "Put it back" undoes
  the undo.
- **Every set is in one row** (`SetStrip`): done, current and planned. Tap a done set to correct or
  remove it, a planned one to go straight to it or leave it out, "+" for one more.
- **Finished exercises stay open to look at.** Tapping one shows its sets and lets the athlete add to
  it; "Next exercise" goes on.
- **Holds count down first:** five seconds to get into position, with "Start now" to skip them and a
  setting to switch them off. The running clock is large enough to read from the floor.
- **"Something hurts" is in the workout menu.** The check-in carries the workout and the exercise, and
  the safety rules react at once.
- **Pause and Cancel keep their own buttons** in the header, as decided on 2026-12-06.
- **A sore area is named.** "Bench press → Cable fly: easier on your elbow after your check-in" replaces
  "an area affected by symptoms or a restriction". The sentence still counts as health information for
  the coach's privacy filter.

## Consequences
- Log, rest and undo are in full view at 390 × 844, 390 × 664, 375 × 667 and 320 × 568, resting or not;
  a browser test checks each size. On the smallest phone the weight and reps need a short scroll.
- The runner is made of small parts with their own files. The old "Set logged" message is gone: the
  button, the row of sets and a screen-reader status say it.
- The seven-day tendon window ends yesterday until today's workout is done. Before, every area read
  "Lower than usual" on the morning of a training day.
