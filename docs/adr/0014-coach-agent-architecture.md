# ADR 0014 — Coach: intent-driven service, local evidence tools, proposals only

Status: accepted (stage 09)

## Context

Stage 09 asks for a conversational coach grounded in local data that never relies on model
arithmetic, cites real records, cannot change anything without the athlete, and keeps working
when AI is absent. Stage 13 requires the coach to be a reusable intent service, not a chat widget.

## Decision

- **Intent registry** (`src/coach/intents.ts`): typed, versioned one-tap actions (full-review — a
  cross-data review that needs no question — why-plateau,
  allocate-minutes, support-lift, compare-blocks, goal-status, review-session, explain-exposure,
  ask) declaring parameters (validated), tools, needed data categories, tier and availability from
  local data. Screens invoke intents; context is resolved fresh at invocation
  (`buildCoachEnv` loads from IndexedDB and runs the same pure builders as the screens).
- **Local tools** (`src/coach/tools.ts`): 14 read tools + 4 proposal tools, strict Zod inputs,
  bounded ranges/limits, unit-labelled outputs; every fact carries an evidence ID (`set:…`,
  `session:…`, `estimate:lift:session`, `goal:…`, `plateau:lift`, …) registered in an
  `EvidenceRegistry`. Each tool declares its consent category; tools whose data is not shared are
  not offered, and every tool result is a tagged fragment checked again at egress by the transport.
  No filesystem, network, shell or credential tools exist.
- **Proposals** (`src/coach/proposals.ts`): plan change, workout, set log, plateau change. Built
  by deterministic validators (catalog IDs, units and plausibility vs recent estimates, time
  feasibility via the planner, safety gates, plan version, one change per lift); stored with the
  message as JSON and re-validated with a Zod schema before display or apply. Applied only on
  explicit accept + confirmation, once (status check, idempotent `opId` for set logs), in the
  existing repository transactions with audit (`actor: coach-proposal`). Stale (plan version
  changed, workout ended) → refused. Declined → nothing changes.
- **Agent loop** (`src/coach/agent.ts`): ≤ 5 model calls, ≤ 4 tool calls per step, ≤ 12 per
  question, 150 s, one schema-repair attempt, cancellable, budget reserved for the remaining
  calls on every step. Native tool use for Anthropic (assistant turns echoed verbatim to keep
  reasoning blocks valid; tool inputs validated locally); a one-step JSON protocol for providers
  without native tools. Final answer: structured (`AnswerSchema`: kind, headline, summary,
  observation/hypothesis/uncertainty/recommendation points with evidence IDs, proposal IDs,
  follow-ups, needs). Unresolvable citations are removed and counted; text is rendered as text.
- **On-device answers** (`src/coach/local.ts`): the same tools composed into the same answer shape
  with no model — used when AI is off, unconfigured, locked, offline, over budget or failing.
- **Memory**: only what the athlete adds (preferences/notes), editable and deletable; sent to the
  model only under the "Free-text notes" category. Earlier turns are summarized locally (headline
  and summary with the date) and sent as a consent-checked fragment, never as replayed model
  output; no hidden reasoning is stored.
- **Persistence**: schema v6 `coachThreads`, `coachMessages`, `coachMemories` (exported with the
  athlete's data; audit entries never copy their text).
- **Scope confirmation**: before the first request to a destination, or when shared categories
  grow, the app shows destination, categories and worst-case cost; remembered per destination.

## Consequences

- The model never computes figures; it selects tools and explains. Quality depends on the model,
  safety does not. Live model quality is unmeasured until the athlete authorizes paid test calls.
- Hook logic for planner, plateau and resilience moved into pure exported builders reused by the
  coach and tests.
