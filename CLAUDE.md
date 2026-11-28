# APEX — Claude Code operating instructions

Build APEX, an exceptionally polished local-first strength training PWA, from this repository. The product is an adaptive strength coach for a 1,000 lb verified bench/squat/deadlift total with a minimum 315 lb bench. Default session budget: 50 minutes. Generalize to other athletes and goals without compromising those defaults. Tendon conditioning is a first-class requirement.

**Product identity:** APEX — by jaredvogler.com. Use the exact lowercase domain as subtle creator attribution in onboarding, About/Settings and desktop footer; local logo assets and intentional link only. See stage 13. No DNS or domain deployment changes authorized.

## How to execute
Read all files in `prompts/` before implementation. Execute stages in the order specified below, treating them as requirements and acceptance gates, not rigid implementation recipes. Inspect the existing repository first; do not overwrite working code or unrelated user changes. Use your best engineering judgment, creative product design, and current official documentation. Build actual functionality, not mockups or placeholder pages. Keep a durable `docs/BUILD_STATUS.md` with stage status, tests actually run, decisions, known limitations, next tasks, and feature flags. Maintain architecture decision records and a requirements traceability checklist. After every stage run lint, typecheck, unit tests and relevant browser tests; repair regressions before continuing. Commit coherent changes if authorized; do not force push, deploy to production, or enable paid services without authorization. Do not ask for minor design decisions; make documented, reversible choices. Stop and report genuine blockers; never claim unrun tests passed.

## Immutable constraints
- Vercel serves static application assets only. No provider key, workout data, chat content, video or health data sent to Vercel functions, analytics, logs or gateways. Never include secrets in source, public env vars, URLs, telemetry, error reports, backups by default or fixtures.
- Browser-local training data in IndexedDB; offline-first essential workout functionality; no account required. Explicit opt-in to share minimum relevant context with the selected model provider or separately controlled gateway.
- Prefer a separately user-controlled gateway holding provider secrets, with scoped client credentials; offer browser-direct BYOK only where provider documentation explicitly supports it and user acknowledges risk. Never silently proxy via Vercel. Default session-memory credential storage; optional passphrase-encrypted local persistence for supported credentials, with clear limitations. Standard OpenAI secret keys are not appropriate for browser-direct mode.
- All math, safety gates, timing, records, constraints and state transitions are deterministic and independently tested. LLM produces evidence-linked hypotheses and structured proposals; no unrestricted execution, medical diagnosis, guaranteed injury prevention or automatic high-risk prescriptions. User approves program changes and writes; a rejected plan cannot change data.
- 50 minutes includes warm-up, setup, rests, transitions and targeted tendon work. Preserve safe rest and technique; trim lower priorities rather than compress safety. Never imply a timer overrides the user's judgment.
- Keep the gym flow one-handed, accessible, large targets, minimal typing, usable without network or API key. Do not invent athlete history. Demonstration data must be isolated and labeled. Actual lifts and estimated 1RMs are separate.
- Public repository: no personal health records, private training logs, credentials or identifiable user data in commits.

## Suggested stack (change with justification)
TypeScript strict; React with Vite or statically exported Next.js; Tailwind or equivalent, accessible components, IndexedDB/Dexie, Zod or equivalent schemas, Web Workers for expensive analytics, service worker/PWA, Vitest and Playwright. Use pinned stable dependencies and verify APIs against version-matched docs; no default Vercel AI Gateway given the privacy constraint. Pure domain modules must not depend on UI or provider SDKs.

## Prompt sequence
00 product/architecture; 01 foundation; 02 exercise graph; 03 workout execution; 04 analytics; 05 resilience; 06 plateau diagnostics; 07 optimization/programming; 08 secure AI transport; 09 coach; 10 experiments; 11 advanced interaction; 13 seamless AI experience and branding; 12 final release validation.

Core release includes stages 00–09, 13 and final production validation 12; stages 10–11 may be gated behind feature flags until validated. Do not let optional features delay a reliable workout logger. In a fresh Claude session read BUILD_STATUS and the next prompt, then implement and test rather than merely describing code.

## Definition of done
A new athlete can onboard, start a 50-minute plan, log/edit/undo sets and recovery, see goal progress and tendon exposure, resume after offline interruption, export/restore data, optionally connect an eligible AI provider, obtain grounded proposals through context-aware one-tap actions without typing, and accept/edit/reject them. APEX remains useful when AI is absent or fails. Release documentation accurately describes what is implemented and verified.
