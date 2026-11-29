// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// RouteSolver implementation backed by a module Web Worker, with a main-thread fallback.
import { createRouteCore } from './route-core.js';

/**
 * Promise bridge over a Worker-like object. onerror rejects every in-flight call
 * and every later call, so a dead worker cannot leave the UI waiting forever.
 * @param {{postMessage:Function, onmessage:Function|null, onerror:Function|null}} worker
 */
export function createWorkerBridge(worker) {
  let seq = 0;
  let failed = null;
  const pending = new Map();
  const failAll = (err) => {
    failed = err;
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  };
  worker.onmessage = (event) => {
    const data = event && event.data;
    const p = data && pending.get(data.id);
    if (!p) return;
    pending.delete(data.id);
    p.resolve(data.result);
  };
  worker.onerror = (event) => {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const message = (event && event.message) || 'Worker failed';
    failAll(new Error(message));
  };
  return {
    call(type, payload, transfer = []) {
      if (failed) return Promise.reject(failed);
      return new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        try {
          worker.postMessage({ id, type, payload }, transfer);
        } catch (err) {
          pending.delete(id);
          reject(err);
        }
      });
    },
  };
}

function mainThreadSolver() {
  const core = createRouteCore();
  return {
    init: async (m, b, p) => core.init(m, b, p),
    route: async (a, b) => core.route(a, b),
    compareRoutes: async (start, stop, options) => core.compareRoutes(start, stop, options),
    legs: async (legs, params) => core.legs(legs, params),
    validateTraverse: async (coords) => core.validateTraverse(coords),
    profileElevations: async (coords) => core.profileElevations(coords),
    legTimeline: async (legs) => core.legTimeline(legs),
    siteCandidates: async () => core.siteCandidates(),
    prepareReturn: async (home, visibility, fieldId) => core.prepareReturn(home, visibility, fieldId),
    returnsFrom: async (points, fieldId) => core.returnsFrom(points, fieldId),
    returnTimes: async (points, fieldId) => core.returnTimes(points, fieldId),
    scienceWorkspace: async (point, radiusM, platformM) => core.scienceWorkspace(point, radiusM, platformM),
  };
}

/** @returns {import('../../application/ports.js').RouteSolver} */
export function createWorkerRouteSolver() {
  let worker = null;
  try {
    worker = new Worker(new URL('./route-worker.js', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  if (!worker) return mainThreadSolver();
  const bridge = createWorkerBridge(worker);
  return {
    async init(meta, buffer, params) {
      const result = await bridge.call('init', { meta, buffer, params }, [buffer]);
      if (!result?.ok) throw new Error(result?.message ?? 'Terrain initialization failed');
    },
    route: (a, b) => bridge.call('route', { a, b }),
    compareRoutes: (start, stop, options) => bridge.call('compareRoutes', { start, stop, options }),
    legs: (legs, params) => bridge.call('legs', { legs, params }),
    validateTraverse: (coords) => bridge.call('validateTraverse', { coords }),
    profileElevations: (coords) => bridge.call('profileElevations', { coords }),
    legTimeline: (legs) => bridge.call('legTimeline', { legs }),
    siteCandidates: () => bridge.call('siteCandidates'),
    prepareReturn: (home, visibility, fieldId) => bridge.call('prepareReturn', { home, visibility, fieldId }),
    returnsFrom: (points, fieldId) => bridge.call('returnsFrom', { points, fieldId }),
    returnTimes: (points, fieldId) => bridge.call('returnTimes', { points, fieldId }),
    scienceWorkspace: (point, radiusM, platformM) => bridge.call('scienceWorkspace', { point, radiusM, platformM }),
  };
}
