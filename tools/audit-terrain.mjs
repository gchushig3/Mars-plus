// Reproduce the directional-slope, coverage and route-comparison audit for a published site.
import { readFile } from 'node:fs/promises';
import { TerrainGrid } from '../app/src/domain/terrain/grid.js';
import { buildCostModel } from '../app/src/domain/terrain/cost.js';
import { createRouteCore } from '../app/src/infrastructure/routing/route-core.js';

const siteId = process.argv[2] ?? 'jezero-issole';
if (!/^jezero-[a-z]+$/.test(siteId)) throw new Error('Invalid site id');
const base = new URL('../app/data/sites/' + siteId + '/', import.meta.url);
const json = async (name) => JSON.parse(await readFile(new URL(name, base), 'utf8'));
const [site, params, meta, routes, stops] = await Promise.all(
  ['site.json', '../../model-parameters.json', 'terrain-2m.json', 'routes.json', 'stops.json'].map(json),
);
const data = await readFile(new URL('terrain-2m.bin', base));
const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
const grid = new TerrainGrid(meta, buffer);
const model = buildCostModel(grid, params);
const { res, rows, cols, cosLat, z, slope } = grid;
const block = model.blocked;
const radToDeg = 180 / Math.PI;
const grade = (rise, run) => Math.atan(Math.abs(rise) / run) * radToDeg;
let edges = 0, maxEdge = 0, crossing = 0, acrossKnown = 0, acrossMax = 0;
const above = [];
for (let row = 2; row < rows - 2; row++) {
  for (let col = 2; col < cols - 2; col++) {
    const a = row * cols + col;
    if (block[a]) continue;
    for (const [dx, dy] of [[1, 0], [-1, 1], [0, 1], [1, 1]]) {
      const r = row + dy, c = col + dx;
      if (r < 2 || r >= rows - 2 || c < 2 || c >= cols - 2) continue;
      const b = r * cols + c;
      if (block[b] || (dx && dy && (block[row * cols + c] || block[r * cols + col]))) continue;
      const angle = grade(z[b] - z[a], res * Math.hypot(dx * cosLat, dy));
      edges++;
      maxEdge = Math.max(maxEdge, angle);
      const along = grid.coordOf(a);
      if (angle > params.terrain.slopeBlockDeg) {
        crossing++;
        above.push({ a, b, coordinate: along.slice(0, 2), cellA: slope[a], cellB: slope[b], edge: angle });
      }
      // Estimate cross-slope at the departure cell using the perpendicular pair.
      const left = (row - dx) * cols + col + dy, right = (row + dx) * cols + col - dy;
      if (Number.isFinite(z[left]) && Number.isFinite(z[right])) {
        acrossMax = Math.max(acrossMax, grade(z[right] - z[left], 2 * res * Math.hypot(dy * cosLat, dx)));
        acrossKnown++;
      }
    }
  }
}
const core = createRouteCore();
core.init(meta, buffer, params);
const prepared = core.prepareReturn(site.points.landing, params.visibility);
if (!prepared.ok) throw new Error(prepared.code);
const noCoords = (r) => r && Object.fromEntries(Object.entries(r).filter(([key]) => key !== 'coords'));
const comparison = Object.fromEntries(['fast','dust'].map((policy) => {
  const result = core.compareRoutes(site.points.landing, stops.sampling, { policy, limitMin: params.contingency.maxMinutesFromHabitat, paceFactor: 1 });
  return [policy, { ...result, rows: result.rows.map((r) => ({ id: r.id, out: noCoords(r.out), back: noCoords(r.back) })) }];
}));
const diagnostics = routes.runs.filter(({ id }) => ['landing_sampling','sampling_landing','landing_observation','observation_landing'].includes(id))
  .map((route) => {
    const { id, resM, coords } = route;
    const trace = core.legTimeline([{ id, coords }]);
    return { id, resM, source: noCoords(route), on2m: trace.ok ? trace.legs[id].cumMin.at(-1) : trace.code };
  });
const positions = [site.points.landing, stops.sampling, stops.observation].map(({ lon, lat }) => ({ lon, lat }));
const controls = positions.map(({ lon, lat }) => {
  const c = grid.cellOf(lon, lat);
  return { lon, lat, cell: c, zMolaM: z[c], slopeDeg: slope[c], rockFraction: grid.rock[c] };
});
const returnsAtStops = core.returnsFrom(positions).results.map(({ fast, dust }) => ({ fast: noCoords(fast), dust: noCoords(dust) }));
const holdoutSource = process.argv[3];
const holdout = holdoutSource ? JSON.parse(await readFile(holdoutSource, 'utf8')).features.map((f) => ({
  ...f.properties, ...core.validateTraverse(f.geometry.coordinates).result,
})) : undefined;
console.log(JSON.stringify({ siteId, meta: { res, rows, cols, bounds: meta.bounds, validCells: z.reduce((n,v) => n + Number(Number.isFinite(v)), 0) }, controls,
  terrain: { edges, crossing, maxEdge, acrossKnown, acrossMax, above }, comparison, diagnostics, returnsAtStops, holdout }, null, 2));
