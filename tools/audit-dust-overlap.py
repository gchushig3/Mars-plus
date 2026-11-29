"""Pair Mastcam-Z and MEDA samples in the same rover clock for the dust replay."""
import csv
import json
import sys
from pathlib import Path
from xml.etree import ElementTree

tau = Path(sys.argv[1])
meda = Path(sys.argv[2])
sols = (311, 313, 316, 320)
columns = ('Eye', 'Type', 'sol', 'LTST', 'SCLK', 'sequence', 'filter', 'fractionalSol', 'Ls',
           'tauB', 'tauG', 'tauR', 'tau880', 'sigmaB', 'sigmaG', 'sigmaR', 'sigma880', 'SZA', 'interval')
with tau.open(encoding='utf-8') as stream:
    for line in stream:
        if line.startswith('Eye,Type,Sol,'):
            break
    else:
        raise ValueError('Mastcam-Z table header was not found')
    photos = [r for r in csv.DictReader(stream, fieldnames=columns, skipinitialspace=True)
              if r['sol'] and r['sol'].strip().isdigit() and int(r['sol']) in sols and float(r['tau880']) >= 0]


def meda_samples(path):
    label = ElementTree.parse(path.with_suffix('.xml'))
    lid = label.findtext('.//{*}logical_identifier') + '::' + label.findtext('.//{*}version_id')
    with path.open(encoding='utf-8') as stream:
        candidates = {int(r['SCLK']): r for r in csv.DictReader(stream)
                      if r['SCLK'] and float(r['SCLK']).is_integer()}
    return lid, candidates


report = []
for sol in sols:
    images = [r for r in photos if int(r['sol']) == sol]
    row = {'sol': sol, 'mastcamZ': [], 'medaProducts': {}}
    series = {}
    for instrument in ('TIRS', 'WS'):
        paths = list((meda / ('sol_' + str(sol))).glob('*' + instrument + '*.CSV'))
        if paths:
            lid, samples = meda_samples(paths[0])
            row['medaProducts'][instrument] = {'lidvid': lid, 'rows': len(samples)}
            series[instrument] = samples
    for image in images:
        sec = int(image['SCLK'])
        record = {key: float(image[key]) for key in ('LTST', 'tau880', 'sigma880')}
        record.update(sequence=image['sequence'], sclk=sec, nearestMeda={})
        for instrument, samples in series.items():
            if samples:
                nearest = min(samples, key=lambda x: abs(sec - x))
                meda_sample = samples[nearest]
                record['nearestMeda'][instrument] = {'deltaSclkS': abs(sec - nearest),
                    'sclk': nearest, 'ltst': meda_sample.get('LTST')}
        row['mastcamZ'].append(record)
    report.append(row)
print(json.dumps(report, indent=2))
