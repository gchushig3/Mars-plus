/** Take one point in each crossed raster cell. The fallback supports untraced timelines. */
export function sampleItinerary(timeline) {
  const samples = [];
  for (const leg of timeline.segments.filter(({ kind }) => kind === 'walk')) {
    for (let i = 1; i < leg.coords.length; i++) {
      const from = leg.startM + leg.dist[i - 1];
      const length = leg.dist[i] - leg.dist[i - 1];
      if (length <= 0) continue;
      const [lon, lat] = leg.coords[i - 1];
      const [nextLon, nextLat] = leg.coords[i];
      const at = (f) => [lon + f * (nextLon - lon), lat + f * (nextLat - lat)];
      const spans = leg.spans?.[i - 1] ?? evenlySpaced(length);
      for (const { start, end } of spans) {
        const [midLon, midLat] = at((start + end) / 2);
        samples.push({
          legId: leg.legId, lon: midLon, lat: midLat, distanceM: from + (start + end) / 2 * length,
          from: at(start), to: at(end), startM: from + start * length, endM: from + end * length,
        });
      }
    }
  }
  return samples;
}

/** Group consecutive samples in the same time band, keeping metres from the start for map clicks. */
export function returnBands(samples, times, policy, factor, limit) {
  const bands = [];
  for (const [i, point] of samples.entries()) {
    const raw = times[i][policy];
    const min = raw === null ? null : raw * factor;
    let key;
    if (min === null) key = 'unknown';
    else if (!Number.isFinite(min)) key = 'unreachable';
    else if (min > limit) key = 'over';
    else if (min > limit * 2 / 3) key = 'long';
    else if (min > limit / 3) key = 'medium';
    else key = 'short';
    const last = bands.at(-1);
    if (last?.key === key && last.legId === point.legId) {
      last.coords.push(point.to);
      last.distances.push(point.endM);
    } else {
      bands.push({ key, legId: point.legId, coords: [point.from, point.to], distances: [point.startM, point.endM] });
    }
  }
  return bands;
}

/** Reduce the entire itinerary to the worst measured point and the unassessed distance. */
export function summarizeMargin(samples, times, policy, factor, limit) {
  let worst = null, unknownM = 0, unreachableM = 0, incomplete = false, unreachable = false;
  for (const [i, p] of samples.entries()) {
    const value = times[i]?.[policy];
    const length = (p.endM ?? 0) - (p.startM ?? 0);
    if (value == null || Number.isNaN(value)) {
      unknownM += length;
      incomplete = true;
    } else if (!Number.isFinite(value)) {
      unreachableM += length;
      unreachable = true;
    } else {
      const timeMin = value * factor;
      if (!worst || timeMin > worst.timeMin) worst = {
        legId: p.legId, stop: p.stop, distanceM: p.distanceM, lon: p.lon, lat: p.lat, timeMin,
      };
    }
  }
  return { worst, unknownM, unreachableM, incomplete, unreachable, maxMinutes: limit, overLimit: Boolean(worst && worst.timeMin > limit) };
}

export function assessReturnScenarios(summaries, { paceFactor, returnLimitMin: limit }) {
  return Object.fromEntries(['fast', 'dust'].map((policy) => {
    const summary = summaries?.[policy];
    const worst = summary?.worst;
    const timeMin = Number.isFinite(worst?.timeMin) ? worst.timeMin * paceFactor : null;
    const marginMin = timeMin === null ? null : limit - timeMin;
    const status = summary?.unreachable ? 'unreachable'
      : summary?.incomplete || marginMin === null ? 'unknown' : marginMin < 0 ? 'over' : 'within';
    return [policy, { status, timeMin, marginMin, limit, worst }];
  }));
}

function evenlySpaced(length) {
  const count = Math.ceil(length);
  return Array.from({ length: count }, (_, j) => ({ start: j / count, end: (j + 1) / count }));
}
