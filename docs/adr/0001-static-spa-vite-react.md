# ADR 0001 — Static SPA with Vite + React 19 + TypeScript (strict)
Status: accepted (stage 00)

Context: Vercel may only serve static assets; the app must work offline as an installable PWA.
Options: Vite SPA; Next.js static export; SvelteKit static.
Decision: Vite 8 + React 19 SPA, TypeScript 6 strict (TypeScript 7 native is not yet supported by
typescript-eslint). A tiny typed history router (no dependency) with Vercel rewrites to
`index.html` and an offline navigation fallback in the service worker.
Consequences: no SSR/server features exist to misuse; build output is plain files. Next.js static
export would add framework surface with no benefit for a client-only, offline-first app.
