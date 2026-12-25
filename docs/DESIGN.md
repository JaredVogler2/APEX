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

## Design tokens (`src/styles/index.css`) — see ADR 0011
Two first-class themes: **Midnight** (dark) and **Daylight** (light); System follows the OS.

| Token | Daylight | Midnight | Use |
| --- | --- | --- | --- |
| `--bg` | `#f2f5f9` | `#05080d` | app background |
| `--surface` | `#ffffff` | `#0c121a` | glass cards, sheets (with `--card-hi` highlight + `--card-border`) |
| `--surface-2` / `-3` | `#edf1f6` / `#e0e6ee` | `#131b25` / `#1b2531` | wells, steppers, chips |
| `--text` | `#0b1220` | `#eef3fa` | primary text (≥ 16:1) |
| `--text-2` / `-3` | `#3d4a5c` / `#5b687b` | `#a7b4c6` / `#7c8a9e` | secondary / tertiary (≥ 5:1) |
| `--accent` → `--accent-2` | `#1d4ed8` → `#2563eb` | `#2563eb` → `#1d4ed8` | gradient primary buttons, white text ≥ 5.1:1 |
| `--accent-bright` | `#2563eb` | `#4f8dff` | rings, bars, active indicators |
| `--accent-ink` | `#1e40af` | `#7fb0ff` | accent text and links |
| `--good` | `#0e7490` | `#67e8f9` | achieved / in range (cyan, stays in the blue family) |
| `--warn` | `#8a5d00` | `#f5b83d` | caution (always icon + text) |
| `--bad` | `#b42318` | `#ff7a7a` | stop / red flag (always icon + text) |
| `--info` | `#4338ca` | `#a5b4fc` | estimates, neutral info |
| `--body-panel` / `--body-base` / `--body-outline` | `#eef2f7` / `#cfd6df` / `#4a5568` | `#0f1824` / `#5a687e` / `#c3d0e2` | body heat map panel, silhouette, outline (outline ≥ 3:1 vs panel, page and body — e2e-checked) |
| `--heat-green` / `-yellow` / `-red` | `#15803d` / `#e0a800` / `#dc2626` | `#34d399` / `#fbbf24` / `#f87171` | muscle balance (red is also hatched; legend + list carry the text) |
| `--hm-0` → `--hm-4` | `#dbe7f7` → `#10308a` | `#3b4a63` → `#e0f2fe` | strength heat map ramp (deeper/brighter = more weekly sets) |
| Tendon Focus palette | `#d3e7fa` → `#174fc5` | `#d3e7fa` → `#174fc5` | Relative load on the traced attachment paths. Dashed outlines use `--heat-flag` to show symptoms. |

Type: system UI stack (no web fonts); italic heavy wordmark; numerals in tabular figures.
Radius 12/16/20/24 px; spacing on a 4 px grid; motion 120–220 ms, off under reduced motion.

## Information architecture
Bottom navigation (5 tabs): **Home · Train · Progress · Coach · Settings**. Resilience is reached
from Train ("Tendon & recovery"), Progress ("Resilience") and its card on Home. Home opens with
today's workout and its Start button, then what needs attention and the goals. Goals have their own
screen, one tap from Home and Progress and in the sidebar on wide screens. An active workout shows a persistent "In progress" bar above the
nav on every other tab.

## Core journeys (wireflow)
```mermaid
flowchart TD
  L[First launch] --> W[Welcome: Start · Explore demo]
  W -->|Start| G[Goal: 1,000 lb total + 315 bench preset, own numbers, or train every week · units]
  G --> A[About you — every field skippable]
  A --> B[Known lifts? weight × reps or Skip/calibrate]
  B --> E[Equipment preset: commercial / home / custom]
  E --> H[Home]
  W -->|Explore demo| D[Demo database, banner 'Demo data']
  H -->|Start| R[Session runner]
  H -->|Pick another day, change| P[Plan: time breakdown · trade-offs]
  P -->|Start| R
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

## Session runner layout (portrait, one button in the thumb zone)
```
┌──────────────────────────────┐
│ ⌄   Bench heavy + squat   ✦ ⋯│  minimise · title · Ask APEX · menu
│    18:42 · ~31 min left ⌄    │  tap to change the time
│ (Bench 3/10)(Squat 0/6) ⏸ ✕ │  exercises · Pause · Cancel
├──────────────────────────────┤
│ [pic] Bench press          ⇄ │  how-to · name · swap
│       Last: 225 × 5 · Nov 21 │  previous comparable set
│ ✓45×8 ✓95×5 [135×3] 185×2 …+ │  every set: done, current, planned
│ Set 3 of 10     Warm-up ⌄    │
│      [ − ]  135 lb  [ + ]    │  weight; plates and kg below
│      [ − ]    3     [ + ]    │  reps (or the hold clock)
│ Reps left 0 1 2 3 4 5+       │  optional effort
├──────────────────────────────┤
│ 1:12 Rest        −15 +15 Skip│  the bar: always in view
│ ↺  │  LOG SET 3 · 135 lb × 3 │  Undo · the one next step
└──────────────────────────────┘
```
See ADR 0023.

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
