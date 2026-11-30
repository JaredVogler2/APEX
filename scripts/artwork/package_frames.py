"""Compress the rendered catalog and any photographic references for on-device use."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageOps


def denoise(frame, program):
    # Blender distributions without the integrated filter can pass the same
    # SDR data through the standalone Open Image Denoise command.
    width, height = frame.size
    pixels = np.asarray(frame, dtype='<f4') / 255
    with tempfile.TemporaryDirectory(prefix='apex-denoise-') as work:
        source = Path(work) / 'source.pfm'
        target = Path(work) / 'filtered.pfm'
        with source.open('wb') as stream:
            stream.write(f'PF\n{width} {height}\n-1.0\n'.encode())
            stream.write(pixels[::-1].tobytes())
        subprocess.run(
            [str(program), '--device', 'cpu', '--threads', '2', '--quality', 'balanced',
             '--ldr', str(source), '--srgb', '--output', str(target)],
            stdout=subprocess.DEVNULL, check=True,
        )
        with target.open('rb') as stream:
            stream.readline()
            stream.readline()
            byte_order = '<' if float(stream.readline()) < 0 else '>'
            filtered = np.fromfile(stream, dtype=f'{byte_order}f4').reshape(height, width, 3)[::-1]
    return Image.fromarray(np.rint(np.clip(filtered, 0, 1) * 255).astype('uint8'))


root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('frames', type=Path)
parser.add_argument('--denoiser', type=Path, help='Path to the standalone oidnDenoise command')
parser.add_argument('--photos', type=Path, help='Optional original PNGs named by exercise and phase')
options = parser.parse_args()
frames = options.frames
output = root / 'src/assets/exercises'
ids = re.findall(r"\bid: '([a-z0-9-]+)',", (root / 'src/domain/catalog/seed.ts').read_text())
captions = json.loads((frames / 'captions.json').read_text())
phases = json.loads((frames / 'phases.json').read_text())
missing = [exercise for exercise in ids if not (frames / f'{exercise}.png').is_file() or not captions.get(exercise)]
alignment = {'plank-alignment', 'push-up-alignment'}
extras = sorted(alignment) + [f'{exercise}-alternate' for exercise in phases]
missing.extend(exercise for exercise in extras if not (frames / f'{exercise}.png').is_file())
if missing:
    raise SystemExit('Missing frames or captions for ' + ', '.join(missing))
photos = {path.stem: path for path in options.photos.glob('*.png')} if options.photos else {}
if unknown := photos.keys() - set(ids + extras):
    raise SystemExit('Unknown photographic references for ' + ', '.join(sorted(unknown)))

output.mkdir(parents=True, exist_ok=True)
total_size = 0
for exercise in [*ids, *extras]:
    target = output / f'{exercise}.webp'
    if exercise in photos:
        with Image.open(photos[exercise]) as frame:
            photo = ImageOps.pad(frame.convert('RGB'), (900, 666), Image.Resampling.LANCZOS, color='#282d31')
            photo.save(target, 'WEBP', quality=87, method=6)
    elif exercise in alignment or not target.is_file():
        with Image.open(frames / f'{exercise}.png') as frame:
            rgb = frame.convert('RGB')
            if options.denoiser:
                rgb = denoise(rgb, options.denoiser)
            rgb.save(target, 'WEBP', quality=86, method=6)
    total_size += target.stat().st_size

(output / 'captions.json').write_text(json.dumps({exercise: captions[exercise] for exercise in sorted(ids)}, indent=2) + '\n')
(output / 'phases.json').write_text(json.dumps(phases, indent=2, sort_keys=True) + '\n')
print(f'Packaged {len(ids)} exercise stills and {len(extras)} additional views ({total_size / (1024 * 1024):.2f} MiB).')
