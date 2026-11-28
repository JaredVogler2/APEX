# ADR 0004 — Demo data in a separate database
Status: accepted (stage 00)

Decision: demonstration data lives only in `apex-demo`, opened when demo mode is on, with a
persistent "Demo data" banner. Real repositories never open the demo DB and vice versa; exports
from demo mode are labelled `mode: "demo"` and refused by real-mode import unless the user
explicitly confirms.
Consequences: example numbers cannot contaminate real records or analytics.
