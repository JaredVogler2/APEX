"""Compress the rendered catalog to the WebP files shipped with APEX."""

import json
from pathlib import Path
import re
import sys

from PIL import Image


root = Path(__file__).resolve().parents[2]
frames = Path(sys.argv[1])
output = root / 'src/assets/exercises'
ids = re.findall(r"\bid: '([a-z0-9-]+)',", (root / 'src/domain/catalog/seed.ts').read_text())
captions = json.loads((frames / 'captions.json').read_text())
missing = [exercise for exercise in ids if not (frames / f'{exercise}.png').is_file() or not captions.get(exercise)]
if missing:
    raise SystemExit('Missing frames or captions for ' + ', '.join(missing))

output.mkdir(parents=True, exist_ok=True)
total_size = 0
for exercise in ids:
    target = output / f'{exercise}.webp'
    with Image.open(frames / f'{exercise}.png') as frame:
        frame.convert('RGB').save(target, 'WEBP', quality=82, method=6)
    total_size += target.stat().st_size

(output / 'captions.json').write_text(json.dumps({exercise: captions[exercise] for exercise in sorted(ids)}, indent=2) + '\n')
print(f'Packaged {len(ids)} exercise stills ({total_size / (1024 * 1024):.2f} MiB).')
