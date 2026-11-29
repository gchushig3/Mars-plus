"""Build georeferenced overview tiles for the atlas from NASA MRO/HiRISE PDS scenes.

Run with GDAL, NumPy and Pillow from QGIS Python. Pass a folder with the original
PDS DTM IMG and its orthoimage JP2. Keep the raster resolution in the metadata.
"""
import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from osgeo import gdal
from PIL import Image

gdal.UseExceptions()
source = Path(sys.argv[1])
out = Path(__file__).resolve().parents[2] / 'app/data/atlas'
out.mkdir(parents=True, exist_ok=True)
geographic = '+proj=longlat +a=3396190 +b=3396190 +no_defs'
scenes = [
    ('gale', 'DTEEC_009149_1750_009294_1750_U01.IMG', 'PSP_009149_1750_RED_C_01_ORTHO.JP2',
     'https://www.uahirise.org/dtm/PSP_009149_1750'),
    ('arcadia', 'DTEEC_060706_2195_060416_2195_A01.IMG', 'ESP_060706_2195_RED_C_01_ORTHO.JP2',
     'https://www.uahirise.org/dtm/dtm.php?ID=ESP_060706_2195'),
]
catalog = {}
globe = out.parents[1] / 'assets/globe'
meta = json.loads((globe / 'globe.json').read_text(encoding='utf-8'))['geology']
geo = np.frombuffer(gzip.decompress((globe / meta['file']).read_bytes()), dtype='uint8').reshape(meta['height'], meta['width'])
palette = np.array([[0, 0, 0], *[list(bytes.fromhex(u['color'][1:])) for u in meta['units']]])


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def rgba(path, rgb, mask):
    array = np.dstack((np.round(rgb).astype('uint8'), np.where(mask, 255, 0).astype('uint8')))
    Image.fromarray(array).save(path, optimize=True)


for key, dtm, ortho, reference in scenes:
    raw = gdal.Open(str(source / dtm))
    grid = gdal.Warp('', raw, format='MEM', dstSRS=geographic, height=1100, width=820,
                     resampleAlg='average', dstNodata=np.nan)
    z = grid.ReadAsArray().astype('float64')
    z = z * (raw.GetRasterBand(1).GetScale() or 1) + (raw.GetRasterBand(1).GetOffset() or 0)
    valid = np.isfinite(z)
    west, step_x, _, north, _, step_y = grid.GetGeoTransform()
    east, south = west + grid.RasterXSize * step_x, north + grid.RasterYSize * step_y
    lo, hi = np.percentile(z[valid], [1, 99])
    m_per_deg = 3396190 * np.pi / 180
    y_spacing = -step_y * m_per_deg
    x_spacing = step_x * m_per_deg * np.cos(np.radians((north + south) / 2))
    dy, dx = np.gradient(z, y_spacing, x_spacing)
    slope = np.degrees(np.arctan(np.hypot(dx, dy)))
    hill = np.clip(0.86 + (dy - dx) * 0.48, 0.5, 1.07)
    norm = np.clip((z - lo) / (hi - lo), 0, 1)
    colors = np.array([[45, 57, 67], [68, 106, 112], [150, 145, 112], [210, 157, 95], [247, 220, 174]])
    terrain = np.dstack([np.interp(norm, np.linspace(0, 1, len(colors)), colors[:, i]) for i in range(3)])
    relief = out / (key + '-relief.png')
    rgba(relief, np.clip(np.nan_to_num(terrain * hill[:, :, None], nan=0), 0, 255), valid)
    slope_img = np.select([(slope < 5), (slope < 10), (slope < 20)], [0, 1, 2], default=3)
    slope_palette = np.array([[121, 213, 161], [239, 200, 100], [242, 150, 84], [177, 73, 65]])
    slopes = out / (key + '-slopes.png')
    rgba(slopes, slope_palette[slope_img], np.isfinite(slope))
    photo = gdal.Warp('', str(source / ortho), format='MEM', dstSRS=geographic, width=820, height=1100,
                      resampleAlg='average', outputBounds=(west, south, east, north))
    gray = photo.GetRasterBand(1).ReadAsArray()
    gray = np.clip((gray - np.percentile(gray[valid], 1)) * 1.5, 0, 255)
    image = out / (key + '-ortho.png')
    rgba(image, np.repeat(gray[:, :, None], 3, axis=-1), valid)
    longitudes = west + (np.arange(grid.RasterXSize) + 0.5) * step_x
    latitudes = north + (np.arange(grid.RasterYSize) + 0.5) * step_y
    gj = (((longitudes + 180) % 360) * meta['width'] / 360).astype(int)
    gi = ((90 - latitudes) * meta['height'] / 180).astype(int)
    unit = geo[np.ix_(gi, gj)]
    geology = out / (key + '-geology.png')
    rgba(geology, palette[unit], unit > 0)
    unit_legend = [dict(index=int(i), **meta['units'][i - 1]) for i in np.unique(unit) if i]
    values = out / (key + '-samples.bin.gz')
    base = int(np.floor(z[valid].min()))
    if (z[valid].max() - base) * 10 >= 65535:
        raise ValueError('Elevation range exceeds atlas encoding')
    elevation = np.full(z.shape, 65535, dtype='<u2')
    elevation[valid] = np.round((z[valid] - base) * 10).astype('<u2')
    inclination = np.full(z.shape, 255, dtype='uint8')
    inclination[np.isfinite(slope)] = np.round(np.clip(slope[np.isfinite(slope)] * 2, 0, 180)).astype('uint8')
    values.write_bytes(gzip.compress(elevation.tobytes() + inclination.tobytes() + unit.astype('uint8').tobytes(), mtime=0))
    catalog[key] = dict(bounds=[ [south, west], [north, east] ], catalog=reference, nativeM=abs(raw.GetGeoTransform()[1]),
                        overviewM=[round(x_spacing, 1), round(y_spacing, 1)], elevationM=[round(lo), round(hi)],
                        credit='NASA/JPL-Caltech/University of Arizona · MRO HiRISE', products=[dtm, ortho],
                        sourceProjection=raw.GetSpatialRef().ExportToProj4(), geologyUnits=unit_legend,
                        samples=dict(file=values.name, sha256=digest(values), bytes=values.stat().st_size,
                                     width=grid.RasterXSize, height=grid.RasterYSize, elevationBaseM=base),
                        sourceHashes={name: digest(source / name) for name in (dtm, ortho)},
                        files={name: dict(file=path.name, sha256=digest(path), bytes=path.stat().st_size) for name, path in
                               [('relief', relief), ('slope', slopes), ('ortho', image), ('geology', geology)]})
(out / 'regions.json').write_text(json.dumps(catalog, indent=2) + '\n', encoding='utf-8', newline='\n')
