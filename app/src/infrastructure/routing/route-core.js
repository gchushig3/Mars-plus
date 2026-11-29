// AI-assisted (Claude). Reviewed by the MARS+ team.
// Shared routing core used by the Web Worker and by the main-thread fallback.

import { screenSiteFootprints } from '../../domain/terrain/site-screen.js';
import { TerrainGrid } from '../../domain/terrain/grid.js';
import { buildCostModel } from '../../domain/terrain/cost.js';
import { findPath } from '../../domain/routing/astar.js';
import { routeStats } from '../../domain/routing/route-stats.js';
import { checkTraverse } from '../../domain/validation/traverse-check.js';
import { edgeTime } from '../../domain/terrain/cost.js';
import { returnField, pathHome, corridorMasks } from '../../domain/routing/time-field.js';
import { viewshedMask } from '../../domain/terrain/viewshed.js';
import { dustReturnModel, dustPolicy } from '../../domain/contingency/return-policy.js';
import { nearbyWorkspace } from '../../domain/terrain/workspace.js';
import { profileSamplePoints } from '../../domain/routing/profile.js';

export function createRouteCore() {
  let grid = null, model = null, siteFootprints = null;
  const fieldsByHome = new Map();
  let corridor = null;

  const summary = (path) => {
    const st = routeStats(model, path); // real walking time on the normal cost model
    return { walkMin: st.timeMin, distanceM: st.distanceM, largeDuneM: st.largeDuneM, coords: st.coords };
  };

  function routeOn(m, a, b) {
    const ca = m.grid.cellOf(a.lon, a.lat), cb = m.grid.cellOf(b.lon, b.lat);
    if (ca < 0 || cb < 0) return { ok: false, code: 'outside' };
    if (m.blocked[ca] || m.blocked[cb]) return { ok: false, code: 'blocked' };
    const res = findPath(m, ca, cb);
    if (!res) return { ok: false, code: 'noRoute' };
    return { ok: true, stats: routeStats(m, res.path) };
  }

  return {
    init(meta, buffer, params) { grid = new TerrainGrid(meta, buffer); model = buildCostModel(grid, params); fieldsByHome.clear(); corridor = siteFootprints = null; },

    siteCandidates() {
      if (!model) return { ok: false, code: 'notReady' };
      siteFootprints ??= screenSiteFootprints(model);
      return { ok: true, ...siteFootprints };
    },

    scienceWorkspace(point, radiusM, platformM) {
      return nearbyWorkspace(model, point, radiusM, platformM);
    },

    /** Cumulative walking minutes along each official leg (normal model), to place the crew in time. */
    legTimeline(legs) {
      if (!model) return { ok: false, code: 'notReady' };
      const out = {};
      for (const leg of legs) {
        const coords = leg.coords;
        if (!Array.isArray(coords) || coords.length < 2) return { ok: false, code: 'noRoute', legId: leg.id };
        const cells = leg.coords.map(([lon, lat]) => grid.cellOf(lon, lat));
        const cumMin = [0];
        const spans = [];
        const invalidCell = (c) => c < 0 || !Number.isFinite(grid.z[c]) ? 'outside' : model.blocked[c] ? 'blocked' : null;
        for (let i = 1; i < cells.length; i++) {
          const chord = grid.traceSegment(coords[i - 1], coords[i]);
          const crossed = [cells[i - 1], ...chord.map(({ cell }) => cell), cells[i]];
          spans.push(chord);
          const issue = crossed.map(invalidCell).find(Boolean);
          if (issue) return { ok: false, code: issue, legId: leg.id, edge: i - 1 };
          let s = 0;
          for (let j = 1; j < crossed.length; j++) {
            const a = crossed[j - 1], b = crossed[j];
            if (a === b) continue;
            const ac = a % grid.cols, bc = b % grid.cols;
            const ar = Math.floor(a / grid.cols), br = Math.floor(b / grid.cols);
            const dx = bc - ac, dy = br - ar;
            if (Math.abs(dx) > 1 || Math.abs(dy) > 1 ||
                (dx && dy && (model.blocked[ar * grid.cols + bc] || model.blocked[br * grid.cols + ac]))) {
              return { ok: false, code: 'blocked', legId: leg.id, edge: i - 1 };
            }
            s += edgeTime(model, a, b, grid.res * Math.hypot(dx * grid.cosLat, dy));
          }
          cumMin.push(cumMin[i - 1] + s / 60);
        }
        out[leg.id] = { coords, cumMin, spans };
      }
      return { ok: true, legs: out };
    },

    /** Builds the two return fields to the habitat (fast and dust-safe). Done once, ~1 s, in the Worker. */
    prepareReturn(home, visibility, fieldId = 'reference') {
      if (!model) return { ok: false, code: 'notReady' };
      const t0 = performance.now();
      const homeCell = grid.cellOf(home.lon, home.lat);
      if (homeCell < 0 || model.blocked[homeCell]) return { ok: false, code: 'blocked' };
      const existing = fieldsByHome.get(fieldId);
      if (existing?.homeCell === homeCell) return { ok: true, ms: 0, visibleShare: existing.visibleShare };
      const sees = viewshedMask(grid.z, grid.rows, grid.cols, grid.res, grid.cosLat, homeCell, visibility.habitatHeightM, visibility.crewEyeHeightM);
      let visible = 0;
      for (let i = 0; i < sees.length; i++) visible += sees[i];
      const visibleShare = visible / grid.size;
      if (fieldId !== 'reference') {
        const previous = [...fieldsByHome.keys()].filter((id) => id !== 'reference');
        if (previous.length >= 2) fieldsByHome.delete(previous[0]);
      }
      fieldsByHome.set(fieldId, { homeCell, visibleShare,
        fast: returnField(model, homeCell), dust: returnField(dustReturnModel(model, sees), homeCell, model) });
      return { ok: true, ms: Math.round(performance.now() - t0), visibleShare: visible / grid.size };
    },

    /** Batch lookup without reconstructing paths. Null = unknown terrain, Infinity = no path. */
    returnTimes(points, fieldId = 'reference') {
      const fields = fieldsByHome.get(fieldId);
      if (!fields) return { ok: false, code: 'notReady' };
      return { ok: true, results: points.map(({ lon, lat }) => {
        const c = grid.cellOf(lon, lat);
        if (c < 0 || !Number.isFinite(grid.z[c])) return { fast: null, dust: null };
        return { fast: fields.fast.travelSeconds[c] / 60, dust: fields.dust.travelSeconds[c] / 60 };
      }) };
    },

    /** Way home from each point under both policies (null when a policy has no route). */
    returnsFrom(points, fieldId = 'reference') {
      const fields = fieldsByHome.get(fieldId);
      if (!fields) return { ok: false, code: 'notReady' };
      const results = points.map((p) => {
        const c = grid.cellOf(p.lon, p.lat);
        const one = (f) => { const path = pathHome(f, c); return path ? summary(path) : null; };
        return { fast: one(fields.fast), dust: one(fields.dust) };
      });
      return { ok: true, results };
    },

    route(a, b) {
      if (!model) return { ok: false, code: 'notReady' };
      const t0 = performance.now();
      const r = routeOn(model, a, b);
      return r.ok ? { ...r, ms: Math.round(performance.now() - t0) } : r;
    },

    /** Compare the same endpoints and measure every candidate with the nominal cost model. */
    compareRoutes(start, stop, { policy, limitMin, paceFactor }) {
      const fields = fieldsByHome.get('reference');
      if (!model || !fields) return { ok: false, code: 'notReady' };
      const a = grid.cellOf(start.lon, start.lat), b = grid.cellOf(stop.lon, stop.lat);
      if (a < 0 || b < 0) return { ok: false, code: 'outside' };
      const slopeOnly = { ...model, mult: new Float32Array(grid.size).fill(1) };
      const field = fields[policy];
      const multiplier = paceFactor * (policy === 'dust' ? dustPolicy(model.params).lowVisibilityPaceFactor : 1);
      const bounded = { ...model, blocked: model.blocked.map((blocked, i) => Number(Boolean(blocked) || field.travelSeconds[i] * multiplier > limitMin * 60)) };
      function summaryFor(m, from, to) {
        const result = findPath(m, from, to);
        return result ? routeStats(model, result.path) : null;
      }
      const rows = [
        ['slope', slopeOnly], ['nominal', model], ['margin', bounded],
      ].map(([id, m]) => ({ id, out: summaryFor(m, a, b), back: summaryFor(m, b, a) }));
      const cellArea = grid.res ** 2 * grid.cosLat;
      if (corridor?.a !== a || corridor?.b !== b) {
        const factors = [0.05, 0.10];
        const masks = corridorMasks(model, a, b, factors);
        corridor = { a, b, areas: masks.map((mask, i) => ({
          factor: factors[i], areaM2: mask.reduce((n, v) => n + v, 0) * cellArea,
        })) };
      }
      return { ok: true, rows, corridor: corridor.areas };
    },

    /** Times of several legs under alternative parameters (sensitivity). legs: [{id, from:{lon,lat}, to:{lon,lat}}] */
    legs(legs, params) {
      if (!grid) return { ok: false, code: 'notReady' };
      const m = buildCostModel(grid, params);
      const out = {};
      for (const leg of legs) {
        const r = routeOn(m, leg.from, leg.to);
        out[leg.id] = r.ok ? r.stats : { timeMin: NaN, code: r.code };
      }
      return { ok: true, legs: out };
    },

    /** Sample recorded routes with no heights against the 2 m raster. NaN marks a gap. */
    profileElevations(coords) {
      if (!grid) return { ok: false, code: 'notReady' };
      const sampled = profileSamplePoints(coords, grid.res * grid.cosLat).map(([lon, lat]) => {
        const cell = grid.cellOf(lon, lat);
        return [lon, lat, grid.z[cell] ?? NaN];
      });
      return { ok: true, coords: sampled };
    },

    /** Obstacle model checked against the rover's real traverse. */
    validateTraverse(coords) {
      if (!model) return { ok: false, code: 'notReady' };
      return { ok: true, result: checkTraverse(model, coords) };
    },
  };
}
