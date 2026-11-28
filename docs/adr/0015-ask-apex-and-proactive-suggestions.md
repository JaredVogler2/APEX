# ADR 0015 — Ask APEX in place, proactive local suggestions, per-tier models

Status: accepted (stage 13)

## Context

Stage 13 asks for AI that is reachable in two taps from every major screen without typing, that
never disturbs a workout in progress, that surfaces insights without waiting for a question, and
that never starts a paid request on its own (no automatic requests on launch, set completion or
weekly events). The creator also asked for the AI to "draw insights across all the data rather
than sitting stagnant". Stage 13 offers optional per-tier model settings.

## Decision

- **Ask APEX, in place.** `AskApex` is a tiny button (chip, or icon in the workout header). The
  panel (`AskApexPanel`) and the coach engine load on first open (preloaded on hover/focus/press),
  mount only while open and render in the shared `Sheet` — a bottom sheet on phones, a right-hand
  side panel on desktop. The screen underneath stays mounted, so a running workout keeps its
  deadline timer, unsaved entries and scroll position; focus returns to whatever opened the panel.
  The startup bundle is unchanged by this feature (measured: 197.7 → 198.0 kB gzip).
- **Screen actions.** `screenIntents(screen, context)` lists the actions per screen with the
  real IDs (current exercise, lift, session, minutes); `offerable()` drops actions local data
  cannot support. The workout screen offers "What to cut?" only when the plan no longer fits the
  time budget. Answers use the existing coach service: on-device when AI is off, offline, locked
  or unconfigured; otherwise the scope confirmation (destination, categories, worst-case cost)
  appears before the first request.
- **Proactive suggestions are local.** `localSuggestions()` is pure and runs on Home ("For you")
  whenever records change: safety pauses, check-in prompts, plateau or regression per lift,
  tendon-load spikes and gaps, a review after a finished session (36 h, once), review week, goal
  reached. IDs embed the state that produced them, so a changed situation produces a new
  suggestion and stale ones disappear; snooze (3 days) and dismiss (until expiry) are stored in
  settings; safety notices cannot be hidden. A suggestion's button runs its action only when
  tapped. The workout screen keeps a single contextual notice (the deterministic adjustment card).
- **No background AI.** Nothing calls a provider without an explicit tap; a review "on launch"
  would need the creator to amend the stage 13 rule (offered, not built).
- **Per-tier models.** `AiConfig.tierModels` (live / analyst / strategist, nullable) lets the
  athlete pick a model per request tier on Anthropic connections; unset tiers use the main model,
  other providers always use the main model (their prices are unknown here). Routing still caps
  depth by the Fast/Balanced/Deep preference and never escalates. "Use suggested: Haiku · Sonnet ·
  Opus" is an explicit choice; the default stays the main model everywhere. Budget checks, usage
  records and the pre-request cost estimate use the tier's model.
- **Guided setup.** Settings → AI coach starts with a checklist computed from the real readiness
  state (connection, credential, model/prices, test, sharing, limits); each step moves focus to its
  section.

## Consequences

- One more place renders coach answers; it reuses `AnswerCard` and the run store, so Stop and
  progress behave the same everywhere.
- Tool names moved to `toolNames.ts` so screens can describe actions without loading the tools.
- Proactive AI analysis still needs a tap. The on-device engine provides the always-on part.
