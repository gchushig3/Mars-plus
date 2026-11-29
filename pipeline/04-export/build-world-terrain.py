"""Publish losslessly chunked NASA MOLA MEGDR and global preview overlays.

Input: original NASA PDS megt90n000eb.img (signed big-endian int16, 16 px/deg).
Run with Python, NumPy and Pillow.
"""
import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

source = Path(sys.argv[1])
app = Path(__file__).resolve().parents[2] / 'app'
out = app / 'data/world'
out.mkdir(parents=True, exist_ok=True)
rows, cols, tile = 2880, 5760, 960
raw = np.fromfile(source, dtype='>i2')
if raw.size != rows * cols:
    raise ValueError('MOLA file size differs from the PDS label')
dem = np.roll(raw.reshape(rows, cols), -cols // 2, axis=1).astype('<i2')
entries = {}
for r in range(rows // tile):
    for c in range(cols // tile):
        tile_data = dem[r * tile:(r + 1) * tile, c * tile:(c + 1) * tile]
        compressed = gzip.compress(tile_data.tobytes(), mtime=0)
        key = f'{r}-{c}'
        name = key + '.bin.gz'
        (out / name).write_bytes(compressed)
        entries[key] = dict(file=name, bytes=len(compressed), sha256=hashlib.sha256(compressed).hexdigest())

# Colour overview at one third resolution, for the map background. Numeric queries use the full tiles.
z = dem.astype('float32').reshape(960, 3, 1920, 3).mean(axis=(1, 3))
lo, hi = -8000, 22000
scale = np.clip((z - lo) / (hi - lo), 0, 1)
centers = [0, 0.22, 0.30, 0.48, 0.73, 1]
colors = [[29, 49, 76], [39, 120, 131], [107, 148, 129], [175, 138, 88], [214, 162, 108], [255, 233, 204]]
rgb = np.dstack([np.interp(scale, centers, np.array(colors)[:, i]) for i in range(3)])
Image.fromarray(rgb.astype('uint8')).save(out / 'relief.jpg', quality=88, optimize=True)

# Slope from native MOLA samples, with the longitude seam wrapped and zonal spacing by latitude.
# Save the steepest valid native cell in each 3×3 block for the display overview.
native = dem.astype('float32')
native[dem == -32768] = np.nan
degrees = 1 / 16
spacing = 3396190 * np.deg2rad(degrees)
latitude = 90 - (np.arange(rows) + 0.5) * degrees
east = (np.roll(native, -1, axis=1) - np.roll(native, 1, axis=1)) / (2 * spacing * np.cos(np.deg2rad(latitude[:, None])))
north = (native[:-2] - native[2:]) / (2 * spacing)
slope = np.full_like(native, np.nan)
slope[1:-1] = np.rad2deg(np.arctan(np.hypot(east[1:-1], north)))
slope[~np.isfinite(native) | (np.abs(latitude[:, None]) > 88)] = np.nan
steepest = np.where(np.isfinite(slope), slope, -1).reshape(960, 3, 1920, 3).max(axis=(1, 3))
bands = np.digitize(steepest, [0, 5, 10, 20]).astype('uint8')
slope_image = Image.fromarray(bands, mode='P')
slope_image.putpalette([41, 45, 52, 121, 213, 161, 239, 200, 100, 242, 150, 84, 177, 73, 65])
slope_image.save(out / 'slope.png', optimize=True)

globe = app / 'assets/globe'
geo = json.loads((globe / 'globe.json').read_text(encoding='utf-8'))['geology']
units = np.frombuffer(gzip.decompress((globe / geo['file']).read_bytes()), dtype='uint8').reshape(geo['height'], geo['width'])
palette = [0, 0, 0] + [v for unit in geo['units'] for v in bytes.fromhex(unit['color'][1:])]
geology = Image.fromarray(units, mode='P')
geology.putpalette(palette)
geology.save(out / 'geology.png', transparency=0, optimize=True)
with source.open('rb') as stream:
    source_hash = hashlib.file_digest(stream, 'sha256').hexdigest()
meta = dict(cols=cols, rows=rows, ppd=16, tile=tile, nodata=-32768, elevationM=[lo, hi],
            product=source.name, sourceSha256=source_hash,
            source='https://pds-geosciences.wustl.edu/missions/mgs/megdr.html', tiles=entries)
(out / 'mola.json').write_text(json.dumps(meta, indent=2) + '\n', encoding='utf-8', newline='\n')
