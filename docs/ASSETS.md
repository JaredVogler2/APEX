# APEX artwork

APEX uses the same shaded front and back anatomy plates for Muscle Balance, Strength Heat Map, Muscle Exposure, Tendon Focus, and exercise details. ChatGPT generated the plates and Codex aligned the region paths for each figure. Exercise details use the saved male or female figure and show primary and secondary muscle groups in two blue tones. The small exercise-only regions in `ExerciseMuscleMap.tsx` cover areas such as the front of the shin and rotator cuff.

## Exercise demonstrations

The 87 built-in exercises each have a WebP still and a caption in `src/assets/exercises/`. The library, plan, and workout use the same movement references. Back squat, bench press, conventional deadlift, hip thrust, and Pallof press each show two selectable positions. Plank and push-up also have a body-alignment view. Vite hashes the assets and the app's service worker caches them for offline use.

ChatGPT generated the exercise photos in `src/assets/exercises/`, including the five additional position photos. Codex authored the posed references in Blender and used them to guide and review the photo set. The base mesh, shape target, and rig are [MakeHuman MPFB assets released under CC0](https://github.com/makehumancommunity/mpfb2/blob/d9648f3257a0b9712281d466245f30d656250154/LICENSE.ASSETS.md). Joint targets, equipment, lighting, cameras, and captions are in `scripts/artwork/`. See [third-party notices](../THIRD_PARTY_NOTICES.md).

To update the set, add or edit the recipe for the exercise ID from `src/domain/catalog/seed.ts`. Review the grip, joint angles, and contact with the floor or equipment against the catalog cues. The pin press needs visible shaft support and the Spoto press needs a visible gap above the chest. Keep timing instructions in the caption. The artwork tests check catalog, photo, and phase coverage, and the browser tests decode the graphics in their exercise and workout routes.

### Rendering

Use Blender 4.3 or later and Python with Pillow and NumPy. Download the four CC0 inputs from the pinned MPFB revision into a rendering directory. Run the following from the repository root.

```bash
revision=d9648f3257a0b9712281d466245f30d656250154
asset_root="https://raw.githubusercontent.com/makehumancommunity/mpfb2/$revision/src/mpfb/data"
model=/tmp/apex-art-model
frames=/tmp/apex-art-frames
mkdir -p "$model" "$frames"
curl -fsSL "$asset_root/3dobjs/base.obj" -o "$model/base.obj"
curl -fsSL "$asset_root/rigs/standard/rig.game_engine.json" -o "$model/rig.json"
curl -fsSL "$asset_root/rigs/standard/weights.game_engine.json" -o "$model/weights.json"
curl -fsSL "$asset_root/targets/macrodetails/universal-male-young-maxmuscle-averageweight.target.gz" -o "$model/athletic-build.target.gz"
blender -b --python-exit-code 1 -P scripts/artwork/render.py -- --model "$model" --out "$frames" --phase-views
blender -b --python-exit-code 1 -P scripts/artwork/render.py -- --model "$model" --out "$frames" --alignment
python scripts/artwork/package_frames.py "$frames"
```

Pass exercise IDs after the renderer options to update individual stills in an existing frame directory. `--check-reach --phase-views` checks whether the rig can reach the wrist and ankle targets without rendering. Review floor, equipment, and grip contact separately at phone size and full size. Then run `npm run verify` and the artwork browser tests.

For Blender builds with Open Image Denoise, add `--denoise` to the render commands. To use the standalone filter instead, pass `--denoiser /path/to/oidnDenoise` to the packaging command. `--photos /path/to/originals` packages generated PNGs named by exercise and phase. Rerendering the pose references preserves published photos unless you supply replacements. The body-alignment views draw a line through the projected shoulder, hip, and ankle landmarks of the illustrated pose.

## Interactive anatomy atlas

- `src/features/body/atlas/` contains the grayscale WebP plates and matching region paths. The left side of each 640 × 640 plate is the front view and the right side is the back view.
- `AnatomyAtlas.tsx` tints the shared art, adds a pattern to marked weak spots, and crops the ranked-area thumbnails. Keep the heat map's `data-region` IDs aligned with `BODY_REGIONS` in `src/domain/body/muscleBalance.ts`.
- Tendon Focus uses the same plates and its own attachment paths in `src/features/body/atlas/tendons.ts`. It shades relative area load from logs. A dashed outline marks a symptom flag.

## Welcome and brand assets

- ChatGPT generated the original strength photo in `src/assets/images/onboarding-hero.webp`. The welcome screen loads it with high priority, and Home shows it behind today's workout (`features/home/TodayShell.tsx`), so a replacement must work with white text on its left half. Its entrance respects the system and APEX reduced-motion settings.
- `BrandMark` in `src/ui/Brand.tsx` uses the same angular summit monogram as the favicon. Regenerate the PWA and iOS icon PNGs with `node scripts/render-icons.mjs` from `public/icons/icon.svg` and `public/icons/maskable.svg`.
- The icons in `src/ui/iconData.ts` use vendored Lucide paths. Charts in `src/ui/charts.tsx` render from recorded data.
