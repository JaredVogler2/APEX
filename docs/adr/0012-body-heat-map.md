# ADR 0012 — Body heat map (tendon focus + muscle balance)

## Status
Accepted (2026-11-28), requested by the creator: "a heat map of the focus areas and a heat map red
yellow green for muscle balance/strength/weak spot visualization; ensure the visualization doesn't
blend into background."

## Decision
- One original front/back body figure (APEX artwork, simple stylized regions; no third-party muscle
  map assets) with two modes, shared by Resilience (default: tendon focus) and Progress (default:
  muscle balance).
- **Tendon focus**: blurred radial "glows" at tendon areas, sized and coloured by each area's
  last-7-day exposure relative to the busiest area; dashed (and gently pulsing, still under reduced
  motion) rings mark symptom flags. Blue ramp that glows on dark (`screen`) and deepens on light
  (`multiply`) so it stays distinct from the red/yellow/green semantics.
- **Muscle balance**: red / yellow / green per region from `domain/body/muscleBalance.ts` —
  average weekly set exposure vs wide typical ranges, push/pull, rear/front delt and
  hamstring/quad ratios (can only worsen a status), and sticking-point weak-spot hypotheses
  (dashed outline). Red regions are also hatched so colour is never the only cue. Strength per
  competition lift vs its goal or planning target is shown beside it, not painted onto muscles
  (no causal mapping from a lift number to a muscle is claimed).
- **Contrast**: the figure sits on its own panel (`--body-panel`) with a strong outline
  (`--body-outline`); an e2e test asserts ≥ 3:1 (WCAG 1.4.11) between outline and panel, page and
  body in both themes. The SVG is decorative (`aria-hidden`); the list beside it is the accessible
  source of truth and the tap target for keyboard users.

## Revision (2026-11-28, creator feedback: "look more human, select gender"; mockups set the quality bar)
- The figure is now an original anatomical illustration: 8-head proportions, sculpted face
  planes, ears, neck straps, hands and feet; every muscle drawn separately (three deltoid heads,
  two pectoral heads, rectus abdominis blocks, obliques, quadriceps heads, hamstrings,
  gastrocnemius heads, soleus, trapezius, lats, erectors, glutes …) with a sheen for depth and
  fibre striations that follow each muscle's direction; unmapped muscles stay neutral grey.
- **Male / Female** toggle (defaults from the profile reference category, remembered per device
  in `ui.bodyFigure`). The female figure comes from the same drawing through a smooth width warp
  (narrower shoulders and waist, wider hips) plus hair and modest contour lines, so regions match.
- Progress opens on a **strength heat map** (weekly sets per muscle on a blue ramp) next to the
  red / yellow / green **muscle balance** with a two-line legend, "tap a region for details" and
  a **Weakest areas** list with thumbnails cropped from the same artwork. Resilience keeps the
  tendon-focus view.

## Consequences
- Ranges are product rules informed by dose–response research and kept wide; labels avoid grades
  ("typical range", "check", "weak spot") and say it is a training-distribution view, not muscle
  size or a diagnosis.
- Stage 06 plateau diagnostics can add evidence to the same weak-spot channel.
