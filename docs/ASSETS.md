# APEX artwork

APEX ships original ChatGPT-generated artwork for the welcome screen and the three competition
lifts. The muscle maps use shaded anatomy plates generated with ChatGPT. Codex traced their muscle
regions for live colour and selection. Icons and charts retain their existing vector rendering.

| Shipped slot | Artwork | Dimensions |
| --- | --- | --- |
| `onboarding-hero` | Strength athlete setting up at a loaded barbell | 1120 × 560 |
| `exercise-back-squat` | Bottom position of a barbell squat | 526 × 600 |
| `exercise-bench-press` | Barbell bench press at lockout | 568 × 600 |
| `exercise-deadlift` | Starting position of a conventional deadlift | 521 × 600 |

The four WebP files total about 78 KiB. They are served on the same origin and cached for offline use.
The welcome image appears at viewport heights of at least 800 px. Exercises without a dedicated
illustration show the existing muscle diagram and technique cues.

## Adding exercise artwork

- Add a file named `exercise-<id>.<ext>` to `src/assets/images/`. Supported formats are AVIF,
  WebP, PNG, JPEG and SVG.
- Use a near-portrait composition for the exercise detail slot and verify the full equipment and
  contact points are visible. Check the movement against the catalog cues before shipping.
- Keep the image under 150 KB. Use a clean background with daylight and dark-theme contrast.
- Keep instructional copy in the UI so screen readers can access it and translation can preserve it.
- Rebuild and verify the resulting local asset and offline cache.

Catalog slot IDs from `src/domain/catalog/seed.ts`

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

## Vector artwork

### Brand mark and app icons

- In-app mark: `BrandMark` in `src/ui/Brand.tsx` (inline SVG, 64 × 64 viewBox).
- PWA icons: `public/icons/icon.svg` and `public/icons/maskable.svg` (keep the important content
  inside the central 80 % safe zone for maskable icons). Regenerate the PNGs with
  `node scripts/render-icons.mjs` (writes `icon-192.png`, `icon-512.png`, `maskable-512.png`,
  `apple-touch-icon.png`).
- Product identity rules (CLAUDE.md, ADR 0011): “APEX — by jaredvogler.com”, local assets only,
  creator link only on an intentional tap.

### Interactive anatomy atlas

- `src/features/body/atlas/` contains the male and female grayscale WebP art and matching region
  paths. Each 640 × 640 plate places the anterior view on the left and the posterior view on the
  right. The art and both sets of paths share the same coordinates.
- `AnatomyAtlas.tsx` tints the shaded art with live Muscle Balance or Strength Heat Map values,
  adds a pattern to weak spots and crops the ranked-area thumbnails from the same plate. Keep
  `data-region` IDs aligned with `BODY_REGIONS` in `src/domain/body/muscleBalance.ts`.
- Tendon Focus reuses the shaded plates. Its attachment paths are aligned independently for each
  figure in `src/features/body/atlas/tendons.ts`. The blue shading represents relative area load
  from training logs, and a dashed outline marks a symptom flag.
- The illustrations orient training regions. The underlying data comes from recorded sets.

### Exercise muscle map

- `src/ui/BodyMap.tsx`: simple front/back figure on the exercise detail page with shapes keyed by
  muscle ID (`src/domain/catalog/types.ts` → `MuscleId`). Same rule: keep one shape per muscle ID.

### Icons

- `src/ui/iconData.ts`: vendored Lucide paths (ISC; notice in `THIRD_PARTY_NOTICES.md`). Icons are
  referenced by name (`<Icon name="dumbbell" />`); a replacement set must keep the names.

### Charts

- Generated from data (`src/ui/charts.tsx`); not artwork.

## Checklist for the hand-off

1. Produce files for the slots above and verify each exercise pose.
2. Drop them in `src/assets/images/` with exact slot names.
3. For brand or figure changes, edit the SVG sources listed above and keep the ID contracts.
4. Run `npm run verify` and `npm run e2e` (the heat-map tests check region IDs, contrast and taps).
