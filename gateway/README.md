# APEX reference gateway

A tiny, dependency-free server **you** run (never on the APEX static host) so APEX can use the
Anthropic API without a provider key in the browser. Full contract and setup:
[`docs/AI_GATEWAY.md`](../docs/AI_GATEWAY.md).

- `apex-gateway.mjs` — Web-standard `fetch` handler (Cloudflare Workers `export default`, Deno,
  Bun) plus `createGateway(env)` and token helpers.
- `node-server.mjs` — run it on Node 22+ behind your own HTTPS proxy.
- `mint-token.mjs` — mint a short-lived client token: `APEX_TOKEN_SECRET=… node gateway/mint-token.mjs --days 30`.
- `apex-gateway.test.ts` — contract tests (`npx vitest run gateway`).

Required secrets: `ANTHROPIC_API_KEY`, `APEX_ALLOWED_ORIGIN` (your APEX origin),
`APEX_TOKEN_SECRET` (≥ 32 random characters). This directory is excluded from Vercel uploads
(`.vercelignore`).
