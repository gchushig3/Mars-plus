"""Check three visual interpretations in the Rimplas sector south of the Issole grid.

Run in QGIS Python with the georeferenced PNG made by GDAL from the published
HiRISE orthomosaic. Pixel boxes were drawn on the ortho before checking model bands.
"""
import json
import sys
from pathlib import Path

import numpy as np
from osgeo import gdal, ogr, osr

gdal.UseExceptions()
repo = Path(__file__).resolve().parents[1]
package = repo / 'app/data/sites/jezero-rimplas'
meta = json.loads((package / 'terrain-2m.json').read_text(encoding='utf-8'))
params = json.loads((repo / 'config/model-parameters.json').read_text(encoding='utf-8'))['terrain']
raster = gdal.Open(sys.argv[1])
if (raster.RasterXSize, raster.RasterYSize) != (1600, 380):
    raise ValueError('Expected the 1600 by 380 PNG from the Rimplas south crop')
x0, px, _, y0, _, py = raster.GetGeoTransform()
if not raster.GetProjection() or not (px > 0 and py < 0):
    raise ValueError('Include the PNG georeferencing sidecar')
n = meta['rows'] * meta['cols']
data = (package / 'terrain-2m.bin').read_bytes()
bands = {name: np.frombuffer(data, dtype='<u2' if b['type'] == 'uint16' else 'u1', count=n, offset=b['offset']).reshape(meta['rows'], meta['cols'])
         for b in meta['bands'] for name in [b['name']]}
coeff = {b['name']: (b['scale'], b['add']) for b in meta['bands']}
x = meta['originXM'] + (np.arange(meta['cols']) + 0.5) * meta['resM']
y = meta['originYM'] - (np.arange(meta['rows']) + 0.5) * meta['resM']
driver = ogr.GetDriverByName('GPKG')
target = Path(sys.argv[2])
if target.exists():
    raise FileExistsError(target)
out = driver.CreateDataSource(str(target))
ref = osr.SpatialReference()
ref.ImportFromWkt(raster.GetProjection())
layer = out.CreateLayer('interpretaciones_hirise', ref, ogr.wkbPolygon)
for key, kind in [('clase', ogr.OFTString), ('celdas', ogr.OFTInteger), ('duna_grande', ogr.OFTReal),
                  ('duna_pequena', ogr.OFTReal), ('bloqueadas', ogr.OFTInteger)]:
    layer.CreateField(ogr.FieldDefn(key, kind))
report = []
for name, box in [
    ('Crestas eólicas grandes', (1000, 32, 1160, 112)),
    ('Ondulaciones finas', (401, 245, 503, 313)),
    ('Textura fracturada', (1358, 117, 1464, 169)),
]:
    x1, y1, x2, y2 = box
    west, east, south, north = x0 + x1 * px, x0 + x2 * px, y0 + y2 * py, y0 + y1 * py
    selected = np.ix_((y >= south) & (y < north), (x >= west) & (x < east))
    valid = bands['z'][selected] != meta['nodata']
    cell_count = int(valid.sum())

    def decoded(band):
        scale, offset = coeff[band]
        return bands[band][selected][valid] * scale + offset

    blocked = int(np.count_nonzero((decoded('slope') > params['slopeBlockDeg']) |
                                   (decoded('rock') > params['rockBlockFraction'])))
    large = float(decoded('duneLarge').mean())
    small = float(decoded('duneSmall').mean())
    ring = ogr.Geometry(ogr.wkbLinearRing)
    for coord in [(west, south), (west, north), (east, north), (east, south), (west, south)]:
        ring.AddPoint_2D(*coord)
    polygon = ogr.Geometry(ogr.wkbPolygon)
    polygon.AddGeometry(ring)
    feature = ogr.Feature(layer.GetLayerDefn())
    for key, value in [('clase', name), ('celdas', cell_count), ('duna_grande', large),
                       ('duna_pequena', small), ('bloqueadas', blocked)]:
        feature.SetField(key, value)
    feature.SetGeometry(polygon)
    layer.CreateFeature(feature)
    report.append(dict(label=name, boundsM=[west, south, east, north], pixelBox=box,
                       validCells=cell_count, meanLargeDune=large, meanSmallDune=small, blockedCells=blocked))
out = None
print(json.dumps(report, ensure_ascii=False, indent=2))
