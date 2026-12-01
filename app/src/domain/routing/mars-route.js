import { findPath } from './astar.js';

const R = 3396190;
const RAD = Math.PI / 180;
export const wrapMarsLongitude = (lon) => ((lon + 180) % 360 + 360) % 360 - 180;
export const longitudeNear = (lon, near) => near + wrapMarsLongitude(lon - near);
const fix = (i, size) => Math.max(0, Math.min(size - 1, i));
const position = ({ lon, lat }) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0);

export function inBounds(p, [[south, west], [north, east]]) {
  return Boolean(p && Number.isFinite(p.lon) && Number.isFinite(p.lat) &&
    p.lat >= south && p.lat <= north && p.lon >= west && p.lon <= east);
}

export function marsDistance(a, b) {
  const dLat = (b.lat - a.lat) * RAD / 2, dLon = wrapMarsLongitude(b.lon - a.lon) * RAD / 2;
  const half = Math.sin(dLat) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, half)));
}

export function referenceArc(a, b) {
  const first = position(a), last = position(b);
  const cosine = Math.max(-1, Math.min(1, dot(first, last)));
  const angle = Math.acos(cosine);
  let tangent = last.map((v, i) => v - cosine * first[i]);
  if (Math.hypot(...tangent) < 1e-10) {
    const auxiliary = Math.abs(first[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
    const projection = dot(first, auxiliary);
    tangent = auxiliary.map((v, i) => v - projection * first[i]);
  }
  const norm = Math.hypot(...tangent);
  const steps = Math.max(1, Math.ceil(angle * R / 7400));
  let previous = a.lon;
  const points = [[a.lon, a.lat]];
  for (let i = 1; i < steps; i++) {
    const t = angle * i / steps;
    const [x, y, z] = first.map((v, j) => v * Math.cos(t) + tangent[j] / norm * Math.sin(t));
    previous = longitudeNear(Math.atan2(y, x) / RAD, previous);
    points.push([previous, Math.atan2(z, Math.hypot(x, y)) / RAD]);
  }
  points.push([longitudeNear(b.lon, previous), b.lat]);
  return points;
}

/** A bounded, optionally wrapped window on the source grid. */
export function terrainWindow(grid, a, b, maxCells = 140000) {
  const { west, north, width, height, dx, dy, wrap } = grid;
  if (Math.abs((a.lat + b.lat) / 2) > 88) return null;
  const cell = (p, lon) => [fix(Math.floor((north - p.lat) / dy), height), Math.floor((lon - west) / dx)];
  const x = cell(a, a.lon);
  const y = cell(b, wrap ? longitudeNear(b.lon, a.lon) : b.lon);
  const pad = (delta) => Math.min(72, Math.max(4, Math.ceil(delta * 0.25)));
  const pr = pad(Math.abs(x[0] - y[0])), pc = pad(Math.abs(x[1] - y[1]));
  const r0 = Math.max(-1, Math.min(x[0], y[0]) - pr);
  const r1 = Math.min(height + 1, Math.max(x[0], y[0]) + pr + 1);
  const c0 = wrap ? Math.min(x[1], y[1]) - pc : Math.max(-1, Math.min(x[1], y[1]) - pc);
  const c1 = wrap ? Math.max(x[1], y[1]) + pc + 1 : Math.min(width + 1, Math.max(x[1], y[1]) + pc + 1);
  const rows = r1 - r0, cols = c1 - c0;
  if (rows * cols > maxCells || rows < 3 || cols < 3) return null;
  return { r0, r1, c0, c1, rows, cols, start: (x[0] - r0) * cols + x[1] - c0, end: (y[0] - r0) * cols + y[1] - c0 };
}

export function summarizeTerrain(coords) {
  let distanceM = 0, climbM = 0, maxGradeDeg = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lon0, lat0, z0] = coords[i - 1], [lon, lat, z] = coords[i];
    const step = marsDistance({ lon: lon0, lat: lat0 }, { lon, lat });
    distanceM += step;
    if (!Number.isFinite(z0) || !Number.isFinite(z)) continue;
    climbM += Math.max(0, z - z0);
    if (step > 0) maxGradeDeg = Math.max(maxGradeDeg, Math.atan(Math.abs(z - z0) / step) / RAD);
  }
  return { coords, distanceM, climbM, maxGradeDeg };
}

export function topographicPath(source, window, z, a, b, params) {
  const { rows, cols, r0, c0, start, end } = window;
  if (!Number.isFinite(z[start]) || !Number.isFinite(z[end])) return null;
  const pointAt = (i) => [source.west + (c0 + i % cols + 0.5) * source.dx,
    source.north - (r0 + Math.floor(i / cols) + 0.5) * source.dy, z[i]];
  const first = [a.lon, a.lat, z[start]];
  const last = [longitudeNear(b.lon, a.lon), b.lat, z[end]];
  if (start === end) return { ...summarizeTerrain([first, last]), method: 'sameCell' };
  const res = source.dy * R * RAD;
  const xRatio = source.dx / source.dy * Math.cos(((a.lat + b.lat) / 2) * RAD);
  const grid = { rows, cols, size: rows * cols, z, res, cosLat: xRatio };
  const blocked = Uint8Array.from(z, (v) => Number(!Number.isFinite(v)));
  const model = { grid, blocked, params, mult: new Float32Array(grid.size).fill(1) };
  const solved = findPath(model, start, end);
  if (!solved) return null;
  const coords = solved.path.map(pointAt);
  // Endpoint heights are on their cells. Replace the centres or the snap offsets distort the first grades.
  coords[0] = first;
  coords[coords.length - 1] = last;
  const outward = summarizeTerrain(coords);
  const chainage = [0];
  for (let i = 1; i < coords.length; i++) {
    const [lon, lat] = coords[i], [lo, la] = coords[i - 1];
    chainage.push(chainage[i - 1] + marsDistance({ lon: lo, lat: la }, { lon, lat }));
  }
  // Reuse the exact terrain window and its directional walking costs for early returns.
  // The chosen position is a resolved waypoint on this path, including the true endpoints.
  function returnFrom(fraction) {
    if (!Number.isFinite(fraction)) return null;
    const distance = Math.min(1, Math.max(0, fraction)) * outward.distanceM;
    let i = chainage.findIndex(d => d >= distance);
    if (i < 0) i = chainage.length - 1;
    if (i > 0 && distance - chainage[i - 1] < chainage[i] - distance) i--;
    if (i === 0) return { ...summarizeTerrain([first]), atM: 0, position: first };
    const found = findPath(model, solved.path[i], start);
    if (!found) return null;
    const points = found.path.map(pointAt);
    points[0] = coords[i];
    points[points.length - 1] = first;
    return { ...summarizeTerrain(points), atM: chainage[i], position: coords[i] };
  }
  return { ...outward, method: 'terrain', back: returnFrom(1), returnFrom };
}
