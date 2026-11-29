"""Audit UTC co-coverage of archived MAVEN and RAD samples (requires cdflib)."""
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from cdflib import CDF

repo = Path(__file__).resolve().parents[1]
rad = json.loads((repo / 'app/data/sites/jezero-issole/radiation-oct2021.json').read_text(encoding='utf-8'))
rad_times = np.array([datetime.strptime(stamp, '%Y-%j %H:%M:%S').replace(tzinfo=timezone.utc).timestamp()
                      for stamp, rate in rad['series'] if np.isfinite(rate) and rate >= 0])
archive = 'https://spdf.gsfc.nasa.gov/pub/data/maven/sep/l2/'
products = sorted(Path(sys.argv[1]).glob('mvn_sep_l2_s[12]-cal-svy-full_2021102[789]_*.cdf'))
if not products:
    raise FileNotFoundError('No calibrated MAVEN CDF for 27–29 October 2021')
result = []
for path in products:
    cdf = CDF(path)
    times = cdf.varget('time_unix')
    flag = cdf.varget('quality_flag')
    # Conservative coverage screen. Instrument-specific corrections and physical
    # flux-to-dose conversions are outside this comparison of observation times.
    samples = np.sort(times[np.isfinite(times) & (flag == 0)])
    if not len(samples):
        raise ValueError(f'No valid timestamp with quality flag zero in {path.name}')
    day = datetime.strptime(path.stem.split('_')[4], '%Y%m%d').replace(tzinfo=timezone.utc)
    start = day.timestamp()
    rad_on_day = rad_times[(rad_times >= start) & (rad_times < start + 86400)]
    right = np.searchsorted(samples, rad_on_day)
    near_start = np.minimum(np.abs(samples[np.maximum(right - 1, 0)] - rad_on_day),
                            np.abs(samples[np.minimum(right, len(samples) - 1)] - rad_on_day))
    window_seconds = 60
    iso = lambda stamp: datetime.fromtimestamp(float(stamp), timezone.utc).isoformat()
    with path.open('rb') as source:
        sha256 = hashlib.file_digest(source, 'sha256').hexdigest()
    result.append(dict(product=path.name, utcDay=day.date().isoformat(), bytes=path.stat().st_size,
                       source=archive + path.stem.split('_')[3] + '/2021/10/' + path.name,
                       sha256=sha256,
                       flagZeroSamples=len(samples), firstUtc=iso(samples[0]), lastUtc=iso(samples[-1]),
                       medianCadenceS=float(np.median(np.diff(samples))), radObservations=len(rad_on_day),
                       nearestWindowS=window_seconds, radStartsWithinWindow=int((near_start <= window_seconds).sum())))
print(json.dumps(result, indent=2))
