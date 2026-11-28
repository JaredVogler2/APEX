# ADR 0006 — Single-source security headers and connect-src allowlist
Status: accepted (stage 00)

Decision: `deploy/csp.json` lists every permitted `connect-src` origin (default: `'self'` and
`https://api.anthropic.com`). `scripts/generate-headers.mjs` writes `vercel.json` headers and the
build injects an identical production `<meta>` CSP; CI fails if `vercel.json` drifts. The app
embeds the same allowlist so Settings can explain "this origin is not allowed by this deployment —
add it to deploy/csp.json and redeploy" instead of silently widening the policy.
Consequences: custom gateways require an explicit, reviewable redeploy. Loopback endpoints are not
allowed unless the deployer adds them.
