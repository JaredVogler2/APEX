# ADR 0005 — Hand-written service worker built by a small Vite plugin
Status: accepted (stage 00)

Decision: a ~150-line TypeScript service worker with a build-injected precache manifest and
content-hash version, instead of Workbox/vite-plugin-pwa.
Rationale: exact, auditable control over the two critical rules — never cache non-GET/cross-origin
(AI) traffic and never force reload during a workout — with zero additional runtime dependencies.
Consequences: we own update/caching logic and its tests.
