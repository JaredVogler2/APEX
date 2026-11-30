# APEX artwork

APEX uses the same shaded front and back anatomy plates for Muscle Balance, Strength Heat Map, Muscle Exposure, Tendon Focus, and exercise details. ChatGPT generated the plates and Codex aligned the region paths for each figure. Exercise details use the saved male or female figure and show primary and secondary muscle groups in two blue tones. The small exercise-only regions in `ExerciseMuscleMap.tsx` cover areas such as the front of the shin and rotator cuff.

## Exercise demonstrations

The 87 built-in exercises each have a WebP still and a caption in `src/assets/exercises/`. The exercise library and plan use the still as a thumbnail. A user can see the movement, equipment, and cues on the exercise page or open the same guide from their plan or active workout. Vite hashes the assets and the app's service worker caches them for offline use.

The illustrations are original APEX renders authored with Codex in Blender. The human base mesh and rig are [MakeHuman MPFB assets released under CC0](https://github.com/makehumancommunity/mpfb2/blob/d9648f3257a0b9712281d466245f30d656250154/LICENSE.ASSETS.md). Joint targets, equipment, clothing, lighting, cameras, and movement captions are in `scripts/artwork/`. The source mesh and rig stay in the rendering workspace. See [third-party notices](../THIRD_PARTY_NOTICES.md).

To update the set, add or edit the recipe for the exercise ID from `src/domain/catalog/seed.ts`. Review the pose and equipment against the catalog cues. Keep words and timing instructions in the caption or catalog so they are readable without the image. A new built-in ID requires both a still and a caption, which the exercise artwork test checks.

### Rendering

Use Blender 4.3 or later and Python with Pillow. Download the three CC0 inputs from the pinned MPFB revision into a rendering directory. Run the following from the repository root.

```bash
revision=d9648f3257a0b9712281d466245f30d656250154
asset_root="https://raw.githubusercontent.com/makehumancommunity/mpfb2/$revision/src/mpfb/data"
model=/tmp/apex-art-model
frames=/tmp/apex-art-frames
mkdir -p "$model" "$frames"
curl -fsSL "$asset_root/3dobjs/base.obj" -o "$model/base.obj"
curl -fsSL "$asset_root/rigs/standard/rig.game_engine.json" -o "$model/rig.json"
curl -fsSL "$asset_root/rigs/standard/weights.game_engine.json" -o "$model/weights.json"
blender -b --python-exit-code 1 -P scripts/artwork/render.py -- --model "$model" --out "$frames"
python scripts/artwork/package_frames.py "$frames"
```

Pass exercise IDs after the renderer options to update individual stills in an existing frame directory. Review at phone size, then run `npm run verify` and the artwork browser tests.

Plank and push-up also have a Body alignment view. Add `--alignment` to render those two plates, then export the `*-alignment.png` files as WebP to `src/assets/exercises/`. The line follows the projected shoulder, hip, and ankle landmarks in the guide pose.

## Interactive anatomy atlas

- `src/features/body/atlas/` contains the grayscale WebP plates and matching region paths. The left side of each 640 × 640 plate is the front view and the right side is the back view.
- `AnatomyAtlas.tsx` tints the shared art, adds a pattern to marked weak spots, and crops the ranked-area thumbnails. Keep the heat map's `data-region` IDs aligned with `BODY_REGIONS` in `src/domain/body/muscleBalance.ts`.
- Tendon Focus uses the same plates and its own attachment paths in `src/features/body/atlas/tendons.ts`. It shades relative area load from logs. A dashed outline marks a symptom flag.

## Welcome and brand assets

- ChatGPT generated the welcome workout photo in `src/assets/images/onboarding-hero.webp`. The welcome screen shows it at viewport heights of at least 800 px.
- `BrandMark` in `src/ui/Brand.tsx` provides the in-app mark. Regenerate the PWA icon PNGs with `node scripts/render-icons.mjs` from `public/icons/icon.svg` and `public/icons/maskable.svg`.
- The icons in `src/ui/iconData.ts` use vendored Lucide paths. Charts in `src/ui/charts.tsx` render from recorded data.
