"""Prepare aligned routing inputs from the archived Jezero HiRISE GeoTIFFs.

Run with QGIS Python (GDAL + NumPy). Pass the folder containing the elevation and
orthophoto named in the Issole–Rimplas source inventory.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from osgeo import gdal

gdal.UseExceptions()
repo = Path(__file__).resolve().parents[2]
config = json.loads((repo / 'config/site.jezero-rimplas.json').read_text(encoding='utf-8'))
source = Path(sys.argv[1]).resolve()
elevation = gdal.Open(str(source / 'hirise_elevacion_1m.tif'))
ortho = gdal.Open(str(source / 'hirise_ortoimagen_25cm.tif'))
x0, xres, rx, y0, ry, yres = elevation.GetGeoTransform()
if (xres, rx, ry, yres) != (1, 0, 0, -1) or ortho.GetProjection() != elevation.GetProjection():
    raise ValueError('Expected the original 1 m Jezero grid and matching ortho CRS')
bounds = config['bboxLonLat']
radius = config['marsRadiusM']
west, south, east, north = (radius * math.radians(bounds[key]) for key in ('west', 'south', 'east', 'north'))
col, row = math.floor(west - x0), math.floor(y0 - north)
cols, rows = math.ceil(east - x0) - col, math.ceil(y0 - south) - row
if col < 0 or row < 0 or col + cols > elevation.RasterXSize or row + rows > elevation.RasterYSize:
    raise ValueError('Requested crop is outside the source DEM')
band = elevation.GetRasterBand(1)
z = band.ReadAsArray(col, row, cols, rows).astype('<f4')
z[z == band.GetNoDataValue()] = np.nan
x, y = x0 + col, y0 - row
# Match the established exporter: nearest ortho pixel at the DEM window corner,
# preserving source samples. The quarter-metre mosaic has a separate tie point.
ox, oxres, _, oy, _, oyres = ortho.GetGeoTransform()
if (oxres, oyres) != (0.25, -0.25):
    raise ValueError('Expected the 25 cm HiRISE mosaic')
oc, orow = round((x - ox) / 0.25), round((oy - y) / 0.25)
pixels = ortho.GetRasterBand(1).ReadAsArray(oc, orow, cols * 4, rows * 4).astype('u1')


def write(kind, data, res, origin_x, origin_y):
    path = repo / config['rawData'][kind]
    path.parent.mkdir(parents=True, exist_ok=True)
    data.tofile(path)
    meta = dict(source=config['sources'][kind], rows=data.shape[0], cols=data.shape[1], resM=res,
                originXM=origin_x, originYM=origin_y, marsRadiusM=radius, projection=config['projection'])
    (repo / config['rawData'][kind + 'Meta']).write_text(json.dumps(meta, indent=2), encoding='utf-8')


write('dtm', z, 1, x, y)
write('ortho', pixels, 0.25, ox + oc * 0.25, oy - orow * 0.25)
print(f'HiRISE: {cols} × {rows} elevation samples, {int(np.isfinite(z).sum())} valid')
