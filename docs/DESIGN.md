# APEX product design

## Principles
1. **The next action is always obvious.** Every screen has one primary action visible without
   scrolling on a 320 px phone. Analytics are progressive: headline → reason → evidence.
2. **One hand, sweaty fingers, bad lighting.** Primary controls live in the bottom 45% of the
   screen, targets ≥ 48 px (log button 64 px), high contrast, numbers in large tabular figures,
   minimal typing (steppers, chips, keypad only when needed).
3. **Honest numbers.** Actual lifts and estimates are never mixed: actual = solid, estimate =
   dashed and labelled "est.". Empty states explain what data is missing instead of faking it.
4. **Calm intelligence.** The planner and coach do sophisticated work, but surface it as a short
   reason ("−5 lb: last set was harder than planned") with a way to see why.
5. **Safety outranks goals.** Red-flag symptoms, restrictions and rest are never traded for
   completeness. Timers inform; they never override the athlete's judgment.

## Design tokens (`src/styles/tokens.css`)
| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#f6f6f4` | `#0b0b0c` | app background |
| `--surface` | `#ffffff` | `#161618` | cards, sheets |
| `--surface-2` | `#efefec` | `#202023` | wells, steppers |
| `--line` | `#e2e2de` | `#2c2c30` | hairlines |
| `--text` | `#111112` | `#f4f4f2` | primary text (≥ 15:1) |
| `--text-2` | `#55555a` | `#a8a8ad` | secondary text (≥ 7:1) |
| `--accent` | `#ff5c1a` | `#ff6b2c` | primary action fill (text on accent is `--on-accent` `#111112`, ≥ 6:1) |
| `--accent-ink` | `#c2410c` | `#ff8a52` | accent text/icons on surfaces (≥ 4.5:1) |
| `--good` | `#1a7f4b` | `#3ecf8e` | achieved / progressing |
| `--warn` | `#9a6700` | `#f5b83d` | caution (always with icon + text) |
| `--bad` | `#c62828` | `#ff6b6b` | stop / red flag (always with icon + text) |
| `--info` | `#1d5fd1` | `#7aa7ff` | neutral info, estimates |

Type: system UI stack (no web fonts). Scale 12/14/16/18/22/28/36/56/72 px; numerals use
`font-variant-numeric: tabular-nums`. Radius 12/16/24 px and full pills. Spacing on a 4 px grid.
Motion 120–220 ms ease-out; disabled under `prefers-reduced-motion`. Focus ring 3 px `--info`.
Themes: system (default), light, dark. Safe-area insets respected for the bottom nav.

## Information architecture
Bottom navigation (5 tabs): **Home · Train · Progress · Coach · Settings**. Resilience is reached
from Train ("Tendon & recovery") and Progress ("Resilience"), and from Home when a check-in is due.
An active workout shows a persistent "In progress" bar above the nav on every tab.

## Core journeys (wireflow)
```mermaid
flowchart TD
  L[First launch] --> W[Welcome: Start · Explore demo]
  W -->|Start| G[Goal: 1,000 lb total + 315 bench preset · units]
  G --> A[About you — every field skippable]
  A --> B[Known lifts? weight × reps or Skip/calibrate]
  B --> E[Equipment preset: commercial / home / custom]
  E --> H[Home]
  W -->|Explore demo| D[Demo database, banner 'Demo data']
  H -->|Start today's plan| P[Plan preview: time breakdown · trade-offs]
  P -->|Start| R[Session runner]
  H -->|Quick session| R
  R -->|Log set| T[Rest timer sheet · Undo · details]
  T --> R
  R -->|End| V[Session review: PRs · duration · next-session note]
  V --> H
  H --> C[Readiness / symptom check-in]
  H --> Pr[Progress: goals → lift detail → evidence]
  Pr --> Pl[Plateau report → accept/reject intervention]
  H --> Co[Coach: starters · conversation · proposal cards]
  Co -->|Accept| Ap[Audited apply] --> H
  S[Settings] --> X[Export · Import preview · Encrypted backup · Delete all]
  S --> Eq[Equipment setup]
  S --> AI[AI coach: off by default · gateway · consent · budget]
```

## Session runner layout (portrait, thumb zone at bottom)
```
┌──────────────────────────────┐
│ 18:42 elapsed · ~31 min left ⋯│  header: time vs budget, menu (pause/end/budget/reorder)
│ BENCH PRESS          Set 2/4 │  exercise + role chip
│ Target 230 × 5 · RIR 2       │  prescription (planned)
│ Last 225 × 5 @2 · Nov 21     │  previous comparable set
├──────────────────────────────┤
│      [ − ]  230 lb  [ + ]    │  weight stepper (tap value → keypad); plate chip below
│       45 25 10 / side        │
│      [ − ]   5 reps [ + ]    │  reps stepper (or hold timer for timed sets)
│  RIR  0  1  2  3  4+         │  optional effort chips
│ ┌──────────────────────────┐ │
│ │        LOG SET           │ │  64 px primary button
│ └──────────────────────────┘ │
└──────────────────────────────┘
After logging: rest sheet (big countdown, −15/+15, skip, next set preview, Undo, Add details).
```

## Empty, loading and error states
Skeletons for async panels; empty states say what will appear and the one action that creates it
("Log your first bench session to see a trend"). Errors explain recovery ("Storage is full — export
a backup, then free space"). Offline is a normal state, not an error; AI unavailable shows the
deterministic coach.

## Accessibility
WCAG 2.2 AA target: semantic landmarks, labelled controls, live regions for timer and toasts
(polite, rate-limited), charts with data tables, keyboard support everywhere, 44–64 px targets,
no information by color alone, reduced motion, screen-reader-friendly steppers
(`role="spinbutton"` semantics via native inputs), and a one-hand mode that keeps actions low.
