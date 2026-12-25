# APEX AI connections and the gateway contract

APEX works fully without AI. This document is for athletes (or whoever deploys APEX) who want the
optional AI coach. It describes every supported connection, the contract a gateway must meet, the
reference gateway in `gateway/`, and exactly what remains to set up by hand.

**Hard rule:** the APEX website (Vercel, static files only) never receives a key, token, training
data or question. There are no Vercel functions, no hosted AI gateway, no environment variables for
user keys, and no fallback through the APEX host. The app refuses gateway addresses on the APEX
origin or on `*.vercel.app`.

## Supported connections

| Connection                     | Provider API                                                        | Credential in the browser                                                                                                           | Where it goes                                       | Status                                                     |
| ------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------- |
| **Your gateway (recommended)** | Anthropic Messages (`/v1/messages`, `/v1/models`)                   | Scoped, expiring gateway token (`Authorization: Bearer`)                                                                            | Your gateway → Anthropic                            | Supported                                                  |
| **Direct to Anthropic**        | Anthropic Messages                                                  | Anthropic API key, after an explicit risk acknowledgement; the official SDK sends `anthropic-dangerous-direct-browser-access: true` | `https://api.anthropic.com`                         | Supported, off by default                                  |
| **Model on this computer**     | OpenAI-compatible Chat Completions (`/chat/completions`, `/models`) | Usually none                                                                                                                        | `http://localhost:…` (Ollama, LM Studio, llama.cpp) | Supported when the deployer allowlists the loopback origin |
| **OpenAI-compatible gateway**  | OpenAI-compatible Chat Completions                                  | Gateway token                                                                                                                       | Your gateway → any provider                         | Supported                                                  |

For a direct connection, paste your Personal, Service account, or legacy API key from the Claude
Console. If you created it without selecting a workspace, open **Connection → Workspace settings
(optional)** and save a workspace ID from the [Claude Console](https://platform.claude.com/settings/workspaces).
APEX sends the ID only to Anthropic. Then choose **Test connection**.

### Not supported (by design)

- **OpenAI (or any provider) secret keys in the browser.** OpenAI's key-safety guidance says
  secret keys must not be deployed in client-side environments. APEX refuses `*.openai.com`
  addresses and refuses provider-key-shaped tokens in gateway mode. Use a gateway.
- **Anthropic Admin keys** (`sk-ant-admin…`) — refused in every mode.
- **Any proxy through the APEX deployment**, Vercel functions or Vercel AI Gateway.
- **Automatic provider/model escalation or fallback endpoints.** The only automatic retry is one
  bounded retry to the _same_ origin, and (optional, on by default for Anthropic) Anthropic's own
  server-side refusal fallback, which runs inside the same request at Anthropic.
- Amazon Bedrock, Google Vertex AI and Microsoft Foundry directly from the browser (they need
  cloud credentials). Put them behind your own gateway that speaks the Anthropic Messages API.

## The Content-Security-Policy allowlist

The browser may only contact origins listed in `deploy/csp.json` (`connect-src`). The default list
contains only `https://api.anthropic.com`. To use a gateway or a local model:

1. Add your gateway's exact origin to `connectSrc` (or `http://localhost:11434`-style origins to
   `loopbackConnectSrc`).
2. Run `npm run headers:generate` (updates `vercel.json`; CI fails if it drifts).
3. Redeploy. The app reads the same list at build time and explains when an address is not
   allowed — it never widens the list on its own.

## Gateway contract (Anthropic Messages)

A gateway is a small HTTPS service **you** operate (not on the APEX host). APEX's Anthropic
adapter is the official `@anthropic-ai/sdk` with its base URL pointed at your gateway.

**Base URL.** Any HTTPS origin plus optional path prefix, e.g. `https://ai.example.com/apex`.
APEX appends `/v1/messages`, `/v1/messages/count_tokens` (reserved) and `/v1/models`.

**Requests APEX sends**

- `POST {base}/v1/messages` — JSON body in the Anthropic Messages format, `stream: true`.
  Bodies may include `output_config` (`effort`, `format: json_schema`), `fallbacks: "default"`
  (with `anthropic-beta: server-side-fallback-2026-07-01`) and `cache_control` on the system block.
- `GET {base}/v1/models?limit=100` — only when the athlete taps "Check available models".
- Headers: `Authorization: Bearer <gateway token>`, `Content-Type`, `Accept`,
  `anthropic-version`, optionally `anthropic-beta`, and `anthropic-dangerous-direct-browser-access`
  (the SDK always sends it in browsers; strip it before forwarding). APEX removes SDK fingerprint
  headers (`x-stainless-*`, `User-Agent`) before sending, and never sends cookies or a referrer.
- Fetch options: `credentials: 'omit'`, `redirect: 'error'`, `cache: 'no-store'`. **Redirects
  fail**, so the gateway must answer at its configured URL.

**The gateway must**

1. Check `Origin` equals the APEX deployment's exact origin; reject everything else (no CORS headers).
2. Answer CORS preflight (`OPTIONS`) for the routes above with `Access-Control-Allow-Origin: <that
origin>` (never `*` with credentials), `Access-Control-Allow-Methods`, and
   `Access-Control-Allow-Headers: authorization, content-type, accept, anthropic-version,
anthropic-beta, anthropic-dangerous-direct-browser-access`; `Vary: Origin`.
3. Authenticate the bearer token (short-lived, revocable; never a provider key).
4. Forward only the allowlisted routes to `https://api.anthropic.com`, replacing the client
   token with its own `x-api-key`, forwarding only `content-type`, `accept`, `anthropic-version`,
   `anthropic-beta`.
5. Stream the response body back unchanged with the CORS headers and
   `Access-Control-Expose-Headers: request-id, retry-after, retry-after-ms, x-should-retry`
   (APEX uses them for rate-limit and spend-cap messages).
6. Not log request or response bodies or credentials; send `Cache-Control: no-store`.

**Recommended:** restrict models (`APEX_ALLOWED_MODELS`), cap `max_tokens`
(`APEX_MAX_OUTPUT_TOKENS`), cap body size, rate-limit per token with your platform, and set a
spend limit in the Anthropic Console for the gateway's key (use a dedicated workspace).

**Errors** should use Anthropic's error shape (`{"type":"error","error":{"type":…,"message":…}}`)
with the right status (401 bad token, 403 wrong origin, 404 unknown route, 413 too large, 429
rate-limited). APEX maps them to plain-language messages and never shows the token.

## Reference gateway (`gateway/`)

`gateway/apex-gateway.mjs` implements the contract with no dependencies (Web-standard `fetch`
handler; tests in `gateway/apex-gateway.test.ts`). Tokens are
`apex_v1.<expiry>.<label>.<HMAC-SHA256>` signed with `APEX_TOKEN_SECRET`; rotate the secret to
revoke every token.

Environment: `ANTHROPIC_API_KEY`, `APEX_ALLOWED_ORIGIN`, `APEX_TOKEN_SECRET` (required);
`APEX_PATH_PREFIX`, `APEX_ALLOWED_MODELS`, `APEX_MAX_OUTPUT_TOKENS`, `APEX_MAX_BODY_BYTES`
(optional). Store secrets in your platform's secret store — never in source or in APEX.

The new cost-saving routing needs both `claude-haiku-5-5` and `claude-sonnet-5-5`. Include both
when configuring `APEX_ALLOWED_MODELS` and include any additional models selected by the athlete.

### Manual setup (nothing is provisioned automatically)

1. Pick a host that is **not** the APEX deployment: Cloudflare Workers (`export default` entry,
   `wrangler secret put ANTHROPIC_API_KEY` etc.), Deno Deploy, Bun, or Node 22+
   (`node gateway/node-server.mjs` behind HTTPS such as Caddy).
2. Create a dedicated Anthropic API key in a separate workspace with a monthly spend limit.
3. Set the three required secrets; set `APEX_ALLOWED_ORIGIN` to your APEX URL's origin.
4. Mint a token: `APEX_TOKEN_SECRET=… node gateway/mint-token.mjs --days 30 --label phone`.
5. Add the gateway origin to `deploy/csp.json` → `npm run headers:generate` → redeploy APEX.
6. In APEX → Settings → AI coach: choose "Your gateway", enter the base URL, paste the token
   (memory only, or encrypted with a passphrase), tap **Test connection**.

### Local models (Ollama example)

1. Deployer adds `http://localhost:11434` to `loopbackConnectSrc`, regenerates headers, redeploys
   (or self-host APEX).
2. Start Ollama allowing the APEX origin: `OLLAMA_ORIGINS=https://apex.example.com ollama serve`.
3. APEX → AI coach → "Model on this computer" → `http://localhost:11434/v1`, model e.g.
   `llama3.1:8b` (use "Check available models"). Browsers may ask permission to reach local
   network devices. Structured output is best-effort on local servers and always validated by APEX.

## What APEX does on every AI request

Enabled → address allowed by the deployment CSP and not the APEX host → (direct) risks
acknowledged → every data fragment's category consented → credential unlocked and bound to this
origin → price known → per-request / per-session / per-month budget checked against the worst case
→ send through the single outbound boundary (origin re-checked, credential attached there only,
redirects refused) → validate structured output → record tokens and estimated cost locally (never
content). Requests start only from an explicit tap; identical in-flight requests are shared; every
request can be stopped. A reply that is stopped or breaks off counts at its highest possible cost.
