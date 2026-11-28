# ADR 0011 — Product identity "APEX — by jaredvogler.com" and blue/black palette
Status: accepted (2026-11-28, creator direction)

Context: stage 13 requires creator attribution and suggests charcoal/white with a green accent.
The creator then supplied mockups (dark, premium glass cards, large numerals, rings, sparklines)
and stated a preference for blues and blacks, or black/white/gray, with both dark and light themes.
The creator's direct instruction supersedes the prompt's green suggestion.

Decision:
- Palette: "Midnight" dark theme (near-black blue-tinted backgrounds, blue accent #2563eb/#4f8dff,
  cyan for achievements) and "Daylight" light theme (cool grays, white cards, blue #1d4ed8).
  Amber and red are reserved for warnings and safety only. All text pairs ≥ 4.5:1 (checked).
- Style: glass cards (subtle top highlight + tinted hairline), gradient primary buttons, bold
  tabular numerals, progress rings and area sparklines driven by actual records only.
- Identity: original summit-over-bar mark (local SVG/PNG), italic APEX wordmark with an accent
  rule; "by jaredvogler.com" signature on welcome/onboarding, About, Settings and the desktop
  footer. Centralized in `src/brand.ts`. The domain is linked only on explicit click
  (`rel="noopener noreferrer"`, no prefetch, no embedded assets); no DNS or deployment implied.
- Mockup elements that conflict with safety rules are adapted: tendon/region status uses neutral
  exposure labels (In range / Building / Monitor / No recent data) instead of health scores, and
  imagery is original SVG (no stock or scraped photos).
