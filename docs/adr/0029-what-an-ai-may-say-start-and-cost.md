# ADR 0029 — What an AI may say, start and cost

Date: 2026-12-25 · Status: accepted · Adds to ADR 0014 and ADR 0026

## Context
An independent review of the coach found six gaps. Only the second opinion was checked for unsafe advice,
and that check missed most ways to say it. A workout card from an earlier day could start exercises that a
later pain report rules out. Typed notes and hints about sleep, weight or how a workout ended went out with
the training log. A reply that was stopped counted only the words on the screen. A question that failed hid
what it had cost. And a quick double tap could ask, and pay, twice.

## Decision
- **One check for every sentence an AI writes** (`src/coach/unsafeText.ts`): training through pain, testing a
  max, naming a condition, promising a result, naming a medicine. Such a sentence is left out and the answer
  says how many were. Warnings against these things stay, and so does "see a clinician". A condition that the
  athlete named may be named back. APEX's own on-device answers are tested against the same check.
- **What leaves the device follows its category, not the tool that reads it.** The note on an exercise the
  athlete made needs "Free-text notes". Why a workout ended and a reported change in sleep need "Recovery".
  Body weight next to an experiment needs "Profile", and without it the change "Eat enough to hold your
  weight" is called "Two weeks for sleep and food". Reasons that an AI wrote for an earlier plan change are
  never passed on.
- **A workout card is for its moment.** It starts only on the day it was made, with the same plan, and while no
  workout, pain report or limit was added since. Otherwise it says so and asks for a new one.
- **A reply that breaks off counts at its highest possible cost.** Providers bill hidden reasoning too, and
  nobody says how much there was. A failed question shows what it cost.
- **One question at a time**, from the tap until the answer is stored.

## Consequences
- The check knows words, not meaning. It can leave out a harmless sentence, and a new way to say something
  unsafe can get through. The safety rules on every plan and card don't depend on it.
- The spending limits are reached a little sooner than the provider's bill would say.
- A pain report on an area that the workout doesn't touch makes the card old, too. Asking again is one tap.
