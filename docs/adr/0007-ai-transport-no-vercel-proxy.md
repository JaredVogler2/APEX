# ADR 0007 — AI transport: user gateway preferred, provider-documented browser-direct only
Status: accepted (stage 00); amended by ADR 0013 (stage 08: the Anthropic adapter uses the official SDK behind an APEX-owned fetch boundary)

Decision: capability-flagged adapters: (1) Anthropic Messages via a user-operated gateway with a
scoped client token (preferred); (2) Anthropic browser-direct BYOK, off by default, using the
provider-documented `anthropic-dangerous-direct-browser-access` header after explicit risk
acknowledgement; (3) OpenAI-compatible chat completions via a user gateway or explicitly configured
loopback — never direct to api.openai.com with a standard secret key; (4) deterministic mock for
tests. Fetch-based adapters (no SDK) keep headers, retries and credential injection explicit.
No Vercel function, AI Gateway or environment variable ever carries keys or data.
Consequences: users wanting AI must run a gateway or accept direct-mode risk; APEX remains fully
useful without AI.
