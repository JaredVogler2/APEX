# ADR 0008 — Hand-built SVG charts and vendored icons
Status: accepted (stage 00)

Decision: charts are small React SVG components with table fallbacks; icons are a vendored subset
of Lucide path data (ISC license, notice in THIRD_PARTY_NOTICES.md) rather than a runtime package.
Rationale: smaller bundle, strict-CSP friendly, full accessibility control, fewer supply-chain
dependencies (lucide-react publishes daily).
