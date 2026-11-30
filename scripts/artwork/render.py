"""Run with Blender to render the catalog's offline exercise illustrations."""

import argparse
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))

from poses import (
    ankle_work, cables, carries, chest_press, deadlifts, dip, elbow_work, hanging, hip_work,
    lateral_planks, leg_machines, machine_chest, machine_isolations, pushups, rollout, rows,
    shoulder_work, squats, step_work, vertical_press,
)
from studio import Studio


RECIPES = {
    squats: 'back-squat paused-squat tempo-squat front-squat box-squat goblet-squat spanish-squat wall-sit',
    deadlifts: 'deadlift sumo-deadlift paused-deadlift deficit-deadlift block-pull romanian-deadlift trap-bar-deadlift good-morning',
    chest_press: 'bench-press paused-bench close-grip-bench spoto-press pin-press tempo-bench incline-bench db-bench db-incline-bench floor-press',
    pushups: 'push-up push-up-iso-hold plank',
    vertical_press: 'overhead-press db-shoulder-press',
    dip: 'dip',
    leg_machines: 'hack-squat leg-press leg-press-slow',
    step_work: 'single-leg-rdl bulgarian-split-squat walking-lunge step-up',
    hip_work: 'hip-thrust hamstring-bridge-iso back-extension nordic-curl',
    machine_isolations: 'leg-extension leg-extension-iso leg-curl hip-adduction-machine hip-abduction-machine',
    machine_chest: 'machine-chest-press',
    ankle_work: 'standing-calf-raise seated-calf-raise single-leg-calf-raise-slow calf-raise-iso tibialis-raise pogo-hops',
    lateral_planks: 'side-plank copenhagen-plank',
    hanging: 'pull-up assisted-pull-up dead-hang hanging-leg-raise',
    rows: 'lat-pulldown barbell-row db-row chest-supported-row seated-cable-row',
    shoulder_work: 'band-pull-apart lateral-raise rear-delt-fly cable-external-rotation side-lying-external-rotation prone-y-raise',
    cables: 'triceps-pushdown face-pull cable-fly pallof-press',
    elbow_work: 'overhead-triceps-extension skull-crusher db-curl hammer-curl reverse-curl wrist-flexion-slow wrist-extension-slow',
    rollout: 'ab-rollout',
    carries: 'farmer-carry suitcase-carry plate-pinch',
}

PHASES = {
    'back-squat': ('At depth', 'Standing setup', True),
    'bench-press': ('Lockout', 'Chest touch', False),
    'deadlift': ('Floor setup', 'Lockout', False),
    'hip-thrust': ('Hips extended', 'Lowered position', True),
    'pallof-press': ('Arms extended', 'Handle at chest', True),
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--model', type=Path, required=True, help='Directory containing base.obj, rig.json and weights.json')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--samples', type=int, default=16)
    parser.add_argument('--width', type=int, default=900)
    parser.add_argument('--engine', choices=('cycles', 'eevee'), default='cycles')
    parser.add_argument('--denoise', action='store_true', help='Enable Cycles denoising in Blender builds with OpenImageDenoise')
    parser.add_argument('--check-reach', action='store_true', help='Report unreachable joint targets without rendering')
    views = parser.add_mutually_exclusive_group()
    views.add_argument('--alignment', action='store_true', help='Render the plank and push-up alignment illustrations')
    views.add_argument('--phase-views', action='store_true', help='Also render second positions for selected exercises')
    parser.add_argument('ids', nargs='*', help='Render only these IDs when provided')
    options = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    recipe = {exercise: pose for pose, ids in RECIPES.items() for exercise in ids.split()}
    catalog = (ROOT / 'src/domain/catalog/seed.ts').read_text()
    default_ids = re.findall(r"\bid: '([a-z0-9-]+)',", catalog)
    ids = options.ids or (['plank', 'push-up'] if options.alignment else default_ids)
    if missing := set(ids) - recipe.keys():
        parser.error('Missing recipes for ' + ', '.join(sorted(missing)))
    options.out.mkdir(parents=True, exist_ok=True)
    if options.alignment and set(ids) - {'plank', 'push-up'}:
        parser.error('Alignment marks are defined for plank and push-up.')
    studio = Studio(options.model, (options.width, round(options.width * 0.74)), options.samples, options.engine,
                    alignment=options.alignment, denoise=options.denoise)
    captions_file = options.out / 'captions.json'
    captions = json.loads(captions_file.read_text()) if captions_file.exists() else {}
    phases_file = options.out / 'phases.json'
    phases = json.loads(phases_file.read_text()) if phases_file.exists() else {}
    for exercise in ids:
        studio.clear()
        view, caption = recipe[exercise](studio, exercise)
        if options.check_reach:
            if studio.athlete.unreached:
                print(exercise + ' ' + ', '.join(studio.athlete.unreached))
            if options.phase_views and exercise in PHASES:
                studio.clear()
                recipe[exercise](studio, exercise, phase='alternate')
                if studio.athlete.unreached:
                    print(exercise + ' alternate ' + ', '.join(studio.athlete.unreached))
            continue
        if options.alignment:
            joints = studio.athlete.transforms
            marks = [(joints[f'{joint}_l'][0] + joints[f'{joint}_r'][0]) / 2
                     for joint in ('upperarm', 'thigh', 'foot')]
            studio.render(options.out / f'{exercise}-alignment.png', view, marks)
            continue
        studio.render(options.out / f'{exercise}.png', view)
        captions[exercise] = caption
        captions_file.write_text(json.dumps(captions, indent=2, sort_keys=True) + '\n')
        if options.phase_views and exercise in PHASES:
            studio.clear()
            view, caption = recipe[exercise](studio, exercise, phase='alternate')
            studio.render(options.out / f'{exercise}-alternate.png', view)
            main, alternate, alternate_first = PHASES[exercise]
            phases[exercise] = {
                'main': main,
                'alternate': alternate,
                'alternateFirst': alternate_first,
                'caption': caption,
            }
            phases_file.write_text(json.dumps(phases, indent=2, sort_keys=True) + '\n')


if __name__ == '__main__':
    main()
