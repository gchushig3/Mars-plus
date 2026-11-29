// AI-assisted (Claude). Reviewed by the MARS+ team.
// Module Web Worker: keeps A* off the main thread so the UI never freezes.
import { createRouteCore } from './route-core.js';

const core = createRouteCore();
self.onmessage = (e) => {
  const { id, type, payload } = e.data;
  try {
    let result;
    if (type === 'init') { core.init(payload.meta, payload.buffer, payload.params); result = { ok: true }; }
    else if (type === 'route') result = core.route(payload.a, payload.b);
    else if (type === 'compareRoutes') result = core.compareRoutes(payload.start, payload.stop, payload.options);
    else if (type === 'legs') result = core.legs(payload.legs, payload.params);
    else if (type === 'validateTraverse') result = core.validateTraverse(payload.coords);
    else if (type === 'profileElevations') result = core.profileElevations(payload.coords);
    else if (type === 'legTimeline') result = core.legTimeline(payload.legs);
    else if (type === 'siteCandidates') result = core.siteCandidates();
    else if (type === 'prepareReturn') result = core.prepareReturn(payload.home, payload.visibility, payload.fieldId);
    else if (type === 'returnsFrom') result = core.returnsFrom(payload.points, payload.fieldId);
    else if (type === 'returnTimes') result = core.returnTimes(payload.points, payload.fieldId);
    else if (type === 'scienceWorkspace') result = core.scienceWorkspace(payload.point, payload.radiusM, payload.platformM);
    else result = { ok: false, code: 'unknownMessage' };
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, result: { ok: false, code: 'error', message: String(err) } });
  }
};
