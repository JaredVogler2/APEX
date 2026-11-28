# APEX — Strength intelligence

**by [jaredvogler.com](https://jaredvogler.com)**

This repository contains the implementation prompt series for Claude Code. The application itself is not yet implemented.

**Mission:** Build a world-class, local-first strength-training web application for a 1,000 lb bench/squat/deadlift total, a minimum 315 lb bench press, and productive 50-minute sessions. Integrate muscle and tendon conditioning, adaptive programming, objective analytics, and optional LLM coaching while keeping credentials and training data off Vercel infrastructure.

## Start Claude Code

Clone/open this repository in Claude Code. Use the following instruction:

> Read CLAUDE.md and every numbered Markdown file in prompts/. Build APEX in this repository, in order from stage 00 through 11, then stage 13, then final validation stage 12. Use the prompts as minimum functional requirements and acceptance criteria, not a restriction on creativity. Make architectural and design decisions independently where appropriate. Implement real functionality, run tests, maintain docs/BUILD_STATUS.md, and continue to the next stage when its prerequisites pass. Prioritize a reliable offline workout experience and the core release (00–09 plus 13 and final 12). Feature-flag optional stages 10–11 if necessary. Do not deploy to production, spend money or expose secrets without explicit authorization. Report blockers and unverified behavior accurately.

For later sessions: "Read CLAUDE.md, docs/BUILD_STATUS.md and the next incomplete prompt. Resume implementation, run the relevant tests, and update status."

## Prompt index

| Stage | File |
| --- | --- |
| Master | [CLAUDE.md](CLAUDE.md) |
| 00 | [00-product-architecture](prompts/00-product-architecture.md) |
| 01 | [01-foundation](prompts/01-foundation.md) |
| 02 | [02-exercise-graph](prompts/02-exercise-graph.md) |
| 03 | [03-workout-execution](prompts/03-workout-execution.md) |
| 04 | [04-strength-analytics](prompts/04-strength-analytics.md) |
| 05 | [05-resilience-engine](prompts/05-resilience-engine.md) |
| 06 | [06-plateau-diagnostics](prompts/06-plateau-diagnostics.md) |
| 07 | [07-workout-optimizer](prompts/07-workout-optimizer.md) |
| 08 | [08-ai-transport-security](prompts/08-ai-transport-security.md) |
| 09 | [09-coach-agent](prompts/09-coach-agent.md) |
| 10 | [10-strength-laboratory](prompts/10-strength-laboratory.md) |
| 11 | [11-advanced-interaction](prompts/11-advanced-interaction.md) |
| 13 | [13-seamless-ai-experience](prompts/13-seamless-ai-experience.md) — core AI UX and branding |
| 12 | [12-release-validation](prompts/12-release-validation.md) — execute last |

## Design and security notes
- Static Vercel hosting, IndexedDB, offline PWA, no server account required.
- AI optional; provider-specific support, session-only or explicitly encrypted local credential storage where appropriate, preferred separately controlled gateway. No raw OpenAI secret in browser mode; no Vercel proxy. See stage 08.
- Use actual logged records for statistics; no fabricated user baseline. Tendon exposure estimates are not medical diagnoses or injury risk predictions.
- This public repo must never contain personal training history, credentials, private health information or real user fixtures.
