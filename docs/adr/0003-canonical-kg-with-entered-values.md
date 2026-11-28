# ADR 0003 — Canonical kilograms plus exact entered values
Status: accepted (stage 00)

Context: the default athlete trains in pounds (315/1,000 lb goals) but the app must generalize.
Decision: store `loadKg` (canonical, exact conversion 0.45359237) for computation and
`entered {value, unit}` for provenance/display. Comparisons use a 1e-6 kg epsilon; display rounds.
Plate math runs in the equipment's own unit to avoid conversion artifacts.
Consequences: 315 lb round-trips exactly for display and goal checks; mixed-unit histories compare
correctly.
