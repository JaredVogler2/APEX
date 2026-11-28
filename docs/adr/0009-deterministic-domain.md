# ADR 0009 — Deterministic pure domain modules as the source of truth
Status: accepted (stage 00)

Decision: all math, safety gates, timing, records, constraints and state transitions live in
`src/domain` as pure functions with injected clock/randomness (seeded PRNG for bootstrap/tie-breaks).
The LLM may only call these through typed tools and produce proposals; it never performs arithmetic
that is shown as fact. ESLint forbids `domain` from importing UI, data or AI layers.
Consequences: reproducible plans and analytics, golden-fixture tests, offline parity.
