# Image and artwork hand-off guide

The creator will have final images and illustrations produced separately (e.g. with ChatGPT or
Codex) after the build. Until then APEX ships clearly labelled placeholders and simple original
vector art. This guide lists every visual asset, where it lives, its size and format, and how to
replace it without breaking anything.

## How image slots work

- Component: `src/ui/AssetSlot.tsx`. Each slot has an ID and renders a dashed placeholder labelled
  "Image placeholder" (with `data-asset-slot="<id>"` and `data-asset-placeholder` attributes, so a
  tool can find every slot in the running app).
- To replace a placeholder, add a file named `<slot-id>.<ext>` to `src/assets/images/`
  (`.avif`, `.webp`, `.png`, `.jpg`, `.jpeg` or `.svg`) and rebuild. No code change: the build
  picks it up and the placeholder disappears for that slot only.
- Files are served from the app's own origin (CSP `img-src 'self'`) and cached for offline use, so
  keep them small: aim for ≤ 150 kB each (WebP/AVIF at 2× display size). Never hotlink remote
  images — the security policy blocks them and they would leak usage to a third party.
- Write meaningful artwork only: no text baked into images (it can't be translated or read by
  screen readers), no real people's likenesses or trademarks, no copied third-party artwork.
- Images must read on both the light and dark themes (backgrounds `#f2f5f9` light, `#05080d`
  dark; accents blue `#2563eb` / `#7fb0ff`). Transparent backgrounds work best.

## Slots

| Slot ID                  | Where                                                              | Aspect | Suggested size | Alt text (already wired)        |
| ------------------------ | ------------------------------------------------------------------ | ------ | -------------- | ------------------------------- |
| `onboarding-hero`        | Welcome screen above the headline (shown on screens ≥ 900 px tall) | 2 : 1  | 1200 × 600     | “Athlete training with APEX”    |
| `exercise-<exercise id>` | Exercise detail → “How to”, one per exercise                       | 16 : 9 | 1280 × 720     | “<Exercise name> demonstration” |

Exercise slot IDs (from `src/domain/catalog/seed.ts`; custom exercises fall back to the
placeholder):

| Slot ID                                 | Exercise                            |
| --------------------------------------- | ----------------------------------- |
| `exercise-back-squat`                   | Back squat                          |
| `exercise-bench-press`                  | Bench press                         |
| `exercise-deadlift`                     | Deadlift (conventional)             |
| `exercise-sumo-deadlift`                | Deadlift (sumo)                     |
| `exercise-paused-squat`                 | Paused squat                        |
| `exercise-front-squat`                  | Front squat                         |
| `exercise-box-squat`                    | Box squat                           |
| `exercise-tempo-squat`                  | Tempo squat (3-1-1)                 |
| `exercise-goblet-squat`                 | Goblet squat                        |
| `exercise-hack-squat`                   | Hack squat (machine)                |
| `exercise-leg-press`                    | Leg press                           |
| `exercise-leg-press-slow`               | Leg press, heavy-slow (3-0-3)       |
| `exercise-paused-bench`                 | Long-pause bench                    |
| `exercise-close-grip-bench`             | Close-grip bench press              |
| `exercise-spoto-press`                  | Spoto press                         |
| `exercise-pin-press`                    | Pin press (bench)                   |
| `exercise-tempo-bench`                  | Tempo bench (3-1-1)                 |
| `exercise-incline-bench`                | Incline bench press                 |
| `exercise-db-bench`                     | Dumbbell bench press                |
| `exercise-db-incline-bench`             | Incline dumbbell press              |
| `exercise-machine-chest-press`          | Machine chest press                 |
| `exercise-floor-press`                  | Floor press                         |
| `exercise-push-up`                      | Push-up                             |
| `exercise-dip`                          | Dip                                 |
| `exercise-overhead-press`               | Overhead press                      |
| `exercise-db-shoulder-press`            | Seated dumbbell shoulder press      |
| `exercise-push-up-iso-hold`             | Push-up isometric hold (mid-range)  |
| `exercise-paused-deadlift`              | Paused deadlift                     |
| `exercise-deficit-deadlift`             | Deficit deadlift                    |
| `exercise-block-pull`                   | Block / rack pull                   |
| `exercise-romanian-deadlift`            | Romanian deadlift                   |
| `exercise-trap-bar-deadlift`            | Trap bar deadlift                   |
| `exercise-good-morning`                 | Good morning                        |
| `exercise-hip-thrust`                   | Barbell hip thrust                  |
| `exercise-back-extension`               | Back extension (45°)                |
| `exercise-single-leg-rdl`               | Single-leg Romanian deadlift        |
| `exercise-bulgarian-split-squat`        | Bulgarian split squat               |
| `exercise-walking-lunge`                | Walking lunge                       |
| `exercise-step-up`                      | Step-up                             |
| `exercise-leg-extension`                | Leg extension                       |
| `exercise-leg-extension-iso`            | Leg extension isometric hold        |
| `exercise-leg-curl`                     | Leg curl                            |
| `exercise-nordic-curl`                  | Nordic hamstring curl               |
| `exercise-standing-calf-raise`          | Standing calf raise                 |
| `exercise-seated-calf-raise`            | Seated calf raise                   |
| `exercise-single-leg-calf-raise-slow`   | Single-leg calf raise, slow (3-1-3) |
| `exercise-calf-raise-iso`               | Calf raise isometric hold           |
| `exercise-hip-adduction-machine`        | Hip adduction machine               |
| `exercise-hip-abduction-machine`        | Hip abduction machine               |
| `exercise-copenhagen-plank`             | Copenhagen plank (short lever)      |
| `exercise-spanish-squat`                | Spanish squat hold                  |
| `exercise-wall-sit`                     | Wall sit                            |
| `exercise-hamstring-bridge-iso`         | Hamstring bridge hold               |
| `exercise-side-plank`                   | Side plank                          |
| `exercise-tibialis-raise`               | Tibialis raise                      |
| `exercise-pogo-hops`                    | Pogo hops                           |
| `exercise-pull-up`                      | Pull-up                             |
| `exercise-assisted-pull-up`             | Assisted pull-up (machine)          |
| `exercise-lat-pulldown`                 | Lat pulldown                        |
| `exercise-barbell-row`                  | Barbell row                         |
| `exercise-db-row`                       | One-arm dumbbell row                |
| `exercise-chest-supported-row`          | Chest-supported dumbbell row        |
| `exercise-seated-cable-row`             | Seated cable row                    |
| `exercise-face-pull`                    | Face pull                           |
| `exercise-band-pull-apart`              | Band pull-apart                     |
| `exercise-lateral-raise`                | Dumbbell lateral raise              |
| `exercise-rear-delt-fly`                | Rear delt fly                       |
| `exercise-cable-external-rotation`      | Cable external rotation             |
| `exercise-side-lying-external-rotation` | Side-lying external rotation        |
| `exercise-prone-y-raise`                | Prone Y raise                       |
| `exercise-cable-fly`                    | Cable fly                           |
| `exercise-triceps-pushdown`             | Triceps pushdown                    |
| `exercise-overhead-triceps-extension`   | Overhead triceps extension, slow    |
| `exercise-skull-crusher`                | EZ-bar skull crusher                |
| `exercise-db-curl`                      | Dumbbell curl                       |
| `exercise-hammer-curl`                  | Hammer curl                         |
| `exercise-reverse-curl`                 | Reverse curl (EZ bar)               |
| `exercise-wrist-flexion-slow`           | Wrist curl, slow lowering           |
| `exercise-wrist-extension-slow`         | Wrist extension, slow lowering      |
| `exercise-plank`                        | Plank                               |
| `exercise-ab-rollout`                   | Ab wheel rollout                    |
| `exercise-hanging-leg-raise`            | Hanging leg raise                   |
| `exercise-pallof-press`                 | Pallof press                        |
| `exercise-suitcase-carry`               | Suitcase carry                      |
| `exercise-dead-hang`                    | Dead hang                           |
| `exercise-plate-pinch`                  | Plate pinch hold                    |

Demonstration images should show the movement's key position (or a two-frame start → finish
strip) with neutral lighting, a plain background, and the working side visible.

## Vector art already in the app (stand-ins; replace with care)

### Brand mark and app icons

- In-app mark: `BrandMark` in `src/ui/Brand.tsx` (inline SVG, 64 × 64 viewBox).
- PWA icons: `public/icons/icon.svg` and `public/icons/maskable.svg` (keep the important content
  inside the central 80 % safe zone for maskable icons). Regenerate the PNGs with
  `node scripts/render-icons.mjs` (writes `icon-192.png`, `icon-512.png`, `maskable-512.png`,
  `apple-touch-icon.png`).
- Product identity rules (CLAUDE.md, ADR 0011): “APEX — by jaredvogler.com”, local assets only,
  creator link only on an intentional tap.

### Body heat-map figures (interactive — keep the region contract)

- Files: `src/features/body/anatomy.ts` (geometry) rendered by `src/features/body/BodyHeatMap.tsx`.
- Four views: male/female × front/back, each drawn in a 200 × 440 design box.
- Every muscle region is its own path with a region ID used for colouring and tapping:
  `abs`, `adductors`, `biceps`, `calves`, `chest`, `forearms`, `front-delts`, `glutes`,
  `hamstrings`, `lats`, `lower-back`, `quads`, `rear-delts`, `side-delts`, `triceps`,
  `upper-back`, `upper-traps` (left/right sides share an ID; mirrored paths are allowed).
- A replacement must be SVG with one closed path (or group) per region per side, carrying the same
  IDs, plus non-interactive body/outline/detail layers. Thumbnails in “Weakest areas” are crops of
  each region's bounding box, so regions must sit where they anatomically belong.
- Region colours come from theme tokens (`--heat-*`, `--hm-*`, `--body-*` in
  `src/styles/index.css`); artwork should not hard-code fills for regions.

### Exercise muscle map

- `src/ui/BodyMap.tsx`: simple front/back figure on the exercise detail page with shapes keyed by
  muscle ID (`src/domain/catalog/types.ts` → `MuscleId`). Same rule: keep one shape per muscle ID.

### Icons

- `src/ui/iconData.ts`: vendored Lucide paths (ISC; notice in `THIRD_PARTY_NOTICES.md`). Icons are
  referenced by name (`<Icon name="dumbbell" />`); a replacement set must keep the names.

### Charts

- Generated from data (`src/ui/charts.tsx`); not artwork.

## Checklist for the hand-off

1. Produce files for the slots above (any subset; missing ones keep their placeholder).
2. Drop them in `src/assets/images/` with exact slot names.
3. For brand or figure changes, edit the SVG sources listed above and keep the ID contracts.
4. Run `npm run verify` and `npm run e2e` (the heat-map tests check region IDs, contrast and taps).
