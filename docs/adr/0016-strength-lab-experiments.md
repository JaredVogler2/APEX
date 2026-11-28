# ADR 0016 — Strength lab: honest N-of-1 experiments behind a flag

Status: accepted (stage 10)

## Context

Stage 10 asks for an optional experiment engine that helps the athlete learn which changes help
them without treating observational patterns as causal proof, plus exploratory exercise-transfer
insights and deterministic plan comparisons. It must stay out of the gym flow, keep data local
(unless the athlete shares it with the AI), and never run risky interventions automatically.

## Decision

- **Behind a flag.** `flags.lab` (Settings → Labs, off by default). The route, Progress card,
  sidebar item and Home suggestion appear only when it is on. Training never depends on it.
- **Experiment record (schema v7 `experiments`).** Template, variable, lift, title, hypothesis,
  the one change, safety rule, optional linked plan change (`interventionId`), evidence IDs,
  baseline window (6 weeks before the start), start/review/end dates, pauses, athlete-reported
  confounders (sleep, technique, other training, note), status (active / paused / completed /
  inconclusive / stopped), result snapshot and decision (keep / modify / revert).
- **Safe templates only.** Paused bench as the secondary bench work, longer rests, smaller
  increments, an added support exercise (athlete picks), spreading tendon work. No maximal
  testing, nothing that provokes symptoms; one experiment per lift; a lift paused or held by a
  safety rule cannot start one. Options already in the plan are not offered (nothing to test).
- **Plan changes go through the existing intervention mechanism**, created in the same
  transaction as the experiment only when the athlete taps Start. Revert, "adjust and test again"
  and Stop undo it (`abandonIntervention`); Keep leaves it. Logged training is never touched.
- **Analysis (`domain/lab/experiment.ts`, pure).** Comparable-set session estimates only
  (other setups/standards excluded and counted); medians; the pre-change Theil–Sen trend is
  projected forward only when its interval excludes zero; noise from the baseline's own MAD
  (floored at 0.5 %); interval = effect ± 1.96·SE (difference of medians plus trend-projection
  error); smallest worthwhile change = max(1 % of baseline, 1.25 kg). Verdicts: likely improved
  (effect > SWC and interval above 0), likely worse, no meaningful change (interval within ±SWC),
  inconclusive, not enough data (< 3 sessions in a window). Major confounders (body weight ±3 %,
  plan version change, reported technique or other training change, symptoms in the lift's areas)
  turn a directional verdict into inconclusive; sleep is a caution. Regression-to-the-mean and
  "one athlete, no control" cautions are always shown. No p-values.
- **Transfer (`domain/lab/transfer.ts`).** Weekly hard sets of curated support exercises in week
  w−1 against the main lift's week-to-week change in comparable estimate (first differences remove
  the shared trend), Spearman rank correlation, ≥ 8 paired weeks, labels none / weak / moderate,
  multiple-comparison and shared-fatigue cautions, a testable experiment instead of advice to
  drop an exercise.
- **Plan comparison (`domain/lab/compare.ts`).** Runs the planner for every day of two scenarios
  (template + minutes): weekly minutes, sessions over budget, work sets per lift, tendon minutes,
  items trimmed; states assumptions; no gain forecasts.
- **Coach.** Read-only `get_experiments` tool (training category, consent-gated) using the same
  pure analysis as the screen; "How are my experiments going?" intent with an on-device answer.
  The coach cannot start, change or decide experiments.

## Consequences

- A planner bug surfaced while building this: a "variation" plan change stacked an extra
  secondary slot onto every day with the lift, crowding out tendon work. It now replaces existing
  secondary work and is added once a week only when the plan has none (regression test).
- Results need weeks of comparable sessions; most experiments will honestly read "not enough data"
  or "inconclusive" for a while. That is the intended behaviour.
