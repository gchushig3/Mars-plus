// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// Use cases. They depend on the domain and on ports, never on the DOM or on Leaflet.

import { evaluatePlans, defaultPlanOptions } from '../domain/plans/evaluate.js';
import { applyDustAlert } from '../domain/dust/dust.js';
import { explainEvaluation } from '../domain/explain/explain.js';
import { withLargeDuneFactor, largeDuneFactor } from '../domain/terrain/params.js';
import { legsOfPlan, stopOfTask } from '../domain/plans/tasks.js';
import { buildTimeline, positionAt, positionAtDistance, checkpoints, chooseReturn } from '../domain/contingency/contingency.js';
import { assessReturnScenarios, returnBands, sampleItinerary, summarizeMargin } from '../domain/contingency/return-margin.js';
import { exerciseMargin } from '../domain/contingency/exercise.js';
import { dustPolicy, eventRateUGyH } from '../domain/contingency/return-policy.js';
import { radDay } from '../domain/radiation/dose.js';
import { profileOf, indexAtDistance, nearestIndex, gradeAt } from '../domain/routing/profile.js';
import { classMask, pointInRing } from '../domain/routing/route-highlights.js';
import { gravityFacts, earthEquivalentKg } from '../domain/physics/gravity.js';
import { walkingSpeed } from '../domain/terrain/cost.js';
import { taskMinutes } from '../domain/plans/tasks.js';

/**
 * @param {{repository: import('./ports.js').SiteRepository, solver: import('./ports.js').RouteSolver}} deps
 */
export function createMissionService({ repository, solver }) {
  let site = null;
  let solverReady = null;
  let returnReady = null;
  let terrainAvailable = false;
  const detourCache = {};
  const legMarginCache = new WeakMap();
  let planMargins = null;

  async function ensureReturn(home = null) {
    await solverReady;
    if (home) {
      const fieldId = 'refuge:' + home.lon + ',' + home.lat;
      const result = await solver.prepareReturn(home, site.params.visibility, fieldId);
      return result.ok ? fieldId : null;
    }
    if (!returnReady) {
      returnReady = Promise.resolve().then(() => solver.prepareReturn(site.site.points.landing, site.params.visibility))
        .then((r) => { if (!r.ok) throw new Error(r.code); });
      returnReady.catch(() => { returnReady = null; });
    }
    await returnReady;
    return 'reference';
  }

  async function traceMargins(timeline, paceFactor, limit, fieldId = null) {
    fieldId ??= await ensureReturn();
    const samples = sampleItinerary(timeline);
    const stops = timeline.segments.filter((s) => s.kind === 'task').map((s) => ({
      stop: s.stop, lon: s.at[0], lat: s.at[1], distanceM: s.distanceM,
    }));
    const points = [...samples, ...stops];
    const times = await solver.returnTimes(points.map(({ lon, lat }) => ({ lon, lat })), fieldId);
    if (!times.ok) throw new Error(times.code);
    const dustFactor = dustPolicy(site.params).lowVisibilityPaceFactor;
    const factors = { fast: paceFactor, dust: paceFactor * dustFactor };
    return {
      bands: Object.fromEntries(Object.entries(factors).map(([key, factor]) => [key, returnBands(samples, times.results, key, factor, limit)])),
      summaries: Object.fromEntries(Object.entries(factors).map(([key, factor]) => [key, summarizeMargin(points, times.results, key, factor, limit)])),
    };
  }

  function legMargin(leg) {
    if (!leg?.coords?.length) return Promise.resolve({ fast: { incomplete: true }, dust: { incomplete: true } });
    if (!legMarginCache.has(leg.coords)) {
      const work = (async () => {
        const id = 'walk';
        const tl = await solver.legTimeline([{ id, coords: leg.coords }]);
        if (!tl.ok) {
          const issue = { incomplete: tl.code !== 'blocked', unreachable: tl.code === 'blocked' };
          return { fast: issue, dust: issue };
        }
        const timeline = buildTimeline(site.params, { id }, tl.legs, 1, { itinerary: [{ legId: id }] });
        return (await traceMargins(timeline, 1, site.params.contingency.maxMinutesFromHabitat)).summaries;
      })();
      legMarginCache.set(leg.coords, work);
      work.catch(() => legMarginCache.delete(leg.coords));
    }
    return legMarginCache.get(leg.coords);
  }

  async function aggregateMargins(legs) {
    const rows = await Promise.all(legs.map(legMargin));
    return Object.fromEntries(['fast', 'dust'].map((policy) => {
      const values = rows.map((row) => row[policy]);
      const worst = values.reduce((max, v) => v.worst && (!max || v.worst.timeMin > max.timeMin) ? v.worst : max, null);
      return [policy, { worst, incomplete: values.some((v) => v.incomplete), unreachable: values.some((v) => v.unreachable) }];
    }));
  }

  const planInput = (legs) => ({ params: site.params, legs, stops: site.stops, weather: site.weather, radiation: site.radiation, terrainAvailable });

  /** Walking legs used by the plans, with their end points (landing, observation stop, sampling stop). */
  function legDefinitions() {
    const p = { landing: site.site.points.landing, observation: site.stops.observation, sampling: site.stops.sampling };
    const pt = (k) => ({ lon: p[k].lon, lat: p[k].lat });
    return ['landing_observation', 'observation_sampling', 'sampling_landing', 'landing_sampling', 'observation_landing']
      .map((id) => { const [from, to] = id.split('_'); return { id, from: pt(from), to: pt(to) }; });
  }

  async function buildFreeItinerary({ shelter, landing, params, plan, stations, geology }) {
    const points = [shelter, ...stations.map(({ workspace }) => workspace), shelter];
    const routes = await Promise.all(points.slice(1).map((point, i) => solver.route(points[i], point)));
    const failure = routes.find(({ ok }) => !ok);
    if (failure) return { code: failure.code };
    const walks = routes.map(({ stats }) => stats);
    if (walks.some(({ coords }) => coords.length < 2)) return { code: 'sameCell' };
    const transfer = landing ? await solver.route(landing, shelter) : null;
    const fieldId = await ensureReturn(shelter);
    if (!fieldId) return { code: 'blocked' };
    const legs = Object.fromEntries(legsOfPlan(params, plan).map((id, i) => [id, walks[i]]));
    const shapes = walks.map(({ coords }, i) => ({
      id: i === stations.length ? 'free-back' : i === 0 ? 'free-out' : 'free-leg-' + (i + 1), coords,
    }));
    const itinerary = shapes.map(({ id }, i) => ({
      legId: id, task: plan.tasks[i], stop: stations.length === 1 && stations[i] ? 'free' : stations[i]?.key,
      stopName: stations[i]?.name,
    }));
    const trace = await solver.legTimeline(shapes);
    if (!trace.ok) return { code: trace.code };
    const timeline = buildTimeline(params, { id: 'free' }, trace.legs, 1, { itinerary });
    const { summaries } = await traceMargins(timeline, 1, params.contingency.maxMinutesFromHabitat, fieldId);
    const outbound = walks.slice(0, -1);
    const out = outbound.length === 1 ? outbound[0] : {
      coords: outbound.flatMap(({ coords }, i) => i ? coords.slice(1) : coords),
      distanceM: outbound.reduce((sum, leg) => sum + leg.distanceM, 0),
      timeMin: outbound.reduce((sum, leg) => sum + leg.timeMin, 0),
    };
    return { params, plan, legs, workspace: stations.find(({ primary }) => primary).workspace, out,
      back: walks.at(-1), transfer, shelter, shapes, itinerary, stations, geology, margins: { [plan.id]: summaries } };
  }

  return {
    /** Load the site and check that the terrain can initialize before evaluating an EVA. */
    async loadSite() {
      site = await repository.loadSite();
      solverReady = repository.loadTerrainBinary().then((buf) => solver.init(site.terrainMeta, buf, site.params));
      terrainAvailable = await solverReady.then(() => true, () => false);
      return site;
    },

    whenRoutingReady() { return solverReady; },

    /** Official legs at the primary resolution, keyed by id (used by the plan chain). */
    officialLegs(resM = site.routes.primaryResM) {
      return Object.fromEntries(site.routes.runs.filter((r) => r.resM === resM).map((r) => [r.id, r]));
    },

    defaultPlanOptions() { return defaultPlanOptions(site.params); },

    async preparePlanMargins() {
      if (!terrainAvailable) return;
      const legs = this.officialLegs();
      planMargins = Object.fromEntries(await Promise.all(site.params.plans.map(async (plan) =>
        [plan.id, await aggregateMargins(legsOfPlan(site.params, plan).map((id) => legs[id]))])));
    },

    /** Evaluates every plan x departure through the filter chain and explains the outcome. */
    evaluate(options, legs = null, margins = null, planContext = {}) {
      const returnMargins = legs === null ? planMargins : margins;
      legs ??= this.officialLegs();
      const applied = applyDustAlert(site.params, site.dust?.jezeroTau, { ...options, dustAlertOverride: null });
      const solarInfo = radDay(site.radiation, options.radiationDay);
      const evaluation = evaluatePlans({ ...planInput(legs), ...planContext, returnMargins }, {
        ...applied.options, solarEventAlert: solarInfo.event, solarRateUGyH: solarInfo.event ? solarInfo.peakUGyH : null,
        radiationDataMissing: Boolean(solarInfo.day && (solarInfo.peakUGyH === null || !Array.isArray(site.radiation?.event?.days))),
      });
      const selected = evaluation.recommended ?? evaluation.closest;
      evaluation.returnScenarios = assessReturnScenarios(returnMargins?.[selected?.planId], evaluation.options);
      return { evaluation, explanation: explainEvaluation(evaluation), dustInfo: applied.dustInfo, solarInfo };
    },

    async siteCandidates() {
      await solverReady;
      return solver.siteCandidates();
    },

    scienceTargets() {
      const id = site.site.targetId ?? 'issole';
      const target = site.site.points[id];
      return [
        { ...target, id, name: target.label, sampleDocumented: id === 'issole', localized: site.site.scienceStops?.[id] },
        ...(site.site.waterSites ?? []),
      ];
    },

    geologyAt(point) {
      return site.geology.features.find(({ geometry }) =>
        geometry?.type === 'Polygon' && pointInRing(point.lon, point.lat, geometry.coordinates[0]) &&
        !geometry.coordinates.slice(1).some((ring) => pointInRing(point.lon, point.lat, ring)))?.properties ?? null;
    },

    /** Builds an independently routed out-and-back EVA for a user-selected refuge and objective. */
    async planFreeMission(draft, primaryFirst = false) {
      await solverReady;
      const { shelter, landing, target, targetId, task } = draft;
      const { west, east, south, north } = site.terrainMeta.bounds;
      const inside = (p) => p && p.lon >= west && p.lon <= east && p.lat >= south && p.lat <= north;
      if (!inside(shelter) || !inside(target)) return { code: 'outside' };
      if (task !== 'photo' && task !== 'sample') return { code: 'noWorkspace' };
      const recorded = this.scienceTargets().find((p) => p.id === targetId && p.lon === target.lon && p.lat === target.lat);
      if (task === 'sample' && !recorded?.sampleDocumented) return { code: 'samplingEvidence' };
      const stationIds = draft.stationIds ?? [];
      if (stationIds.length > 2 || new Set(stationIds).size !== stationIds.length || stationIds.includes(targetId)) return { code: 'noWorkspace' };
      if (stationIds.length) {
        const targets = this.scienceTargets();
        const photos = stationIds.map((id) => targets.find((item) => item.id === id));
        if (photos.some((p) => !inside(p))) return { code: 'outside' };
        const primary = { target, task, name: recorded?.name, primary: true };
        const stops = photos.map((p) => ({ target: p, task: 'photo', name: p.name }));
        if (primaryFirst) stops.unshift(primary);
        else stops.push(primary);
        const plan = { id: 'multi', tasks: [], scienceValue: stops.length };
        const params = { ...site.params, tasks: { ...site.params.tasks }, plans: [plan] };
        const stations = await Promise.all(stops.map(async (entry, index) => {
          const action = site.params.tasks[entry.task];
          const rule = site.site.stopTargets[action.stop];
          const workspace = await solver.scienceWorkspace(entry.target, rule.searchRadiusM, rule.platformRadiusM);
          const key = 'station-' + (index + 1);
          params.tasks[key] = { ...action, stop: key };
          return { ...entry, workspace, key, minutes: action.minutes };
        }));
        if (stations.some(({ workspace }) => !workspace)) return { code: 'noWorkspace' };
        plan.tasks = stations.map(({ key }) => key);
        return buildFreeItinerary({ shelter, landing, params, plan, stations, geology: this.geologyAt(target) });
      }
      const rule = site.site.stopTargets[task === 'sample' ? 'sampling' : 'observation'];
      const workspace = await solver.scienceWorkspace(target, rule.searchRadiusM, rule.platformRadiusM);
      if (!workspace) return { code: 'noWorkspace' };
      const stop = task === 'sample' ? 'sampling' : 'observation';
      const plan = { id: task === 'sample' ? 'C' : 'B', tasks: [task], scienceValue: 1 };
      const params = { ...site.params, plans: [plan] };
      return buildFreeItinerary({ shelter, landing, params, plan, geology: this.geologyAt(target),
        stations: [{ key: stop, task, workspace, name: recorded?.name, primary: true, minutes: params.tasks[task].minutes }] });
    },

    evaluateFreeMission(result, options) {
      const stops = Object.fromEntries(result.stations.map(({ key, workspace }) => [key, workspace]));
      return this.evaluate(options, result.legs, result.margins, { params: result.params, stops });
    },

    async exploreFrom(shelter, options) {
      const results = [];
      // Same refuge for all candidates. Workspace and environmental filters match the selected EVA.
      for (const target of this.scienceTargets()) {
        const route = await this.planFreeMission({ shelter, target, targetId: target.id, task: 'photo' });
        const result = route.code ? null : this.evaluateFreeMission(route, options).evaluation;
        results.push({ id: target.id, name: target.name, code: route.code,
          outcome: result?.recommended ?? result?.closest });
      }
      return results.sort((a, b) => Number(b.outcome?.status === 'viable') - Number(a.outcome?.status === 'viable') ||
        (a.outcome?.totalMin ?? Infinity) - (b.outcome?.totalMin ?? Infinity));
    },

    radiationReplay() {
      return ['2021-300', '2021-301', '2021-302', '2021-303'].map((day) => radDay(site.radiation, day));
    },

    /** Least-effort route between two points of the pilot area. */
    async computeRoute(a, b) {
      await solverReady;
      return solver.route(a, b);
    },

    async compareRoutes(options) {
      await ensureReturn();
      const sampling = site.params.plans.some(({ tasks }) => tasks.includes('sample'));
      const stop = sampling ? site.stops.sampling : site.stops.observation;
      const policy = options.returnPolicy === 'dust' ? 'dust' : 'fast';
      const result = await solver.compareRoutes(site.site.points.landing, stop, {
        policy, paceFactor: options.paceFactor, limitMin: options.returnLimitMin,
      });
      if (!result.ok) throw new Error(result.code);
      const straight = this.officialLegs().straight_landing_sampling;
      const rows = [...result.rows, { id: 'straight', out: straight, back: null }];
      return { ...result, policy, rows: await Promise.all(rows.map(async (row) => ({
        ...row, summary: row.out ? (await aggregateMargins([row.out, ...(row.back ? [row.back] : [])]))[policy] : null,
      }))) };
    },

    /** Leg times for each sand factor (computed in the browser over the 2 m grid). Cached by the caller. */
    async sandSensitivity() {
      await solverReady;
      const defs = legDefinitions();
      const rows = [];
      for (const factor of site.params.sensitivity.largeDuneTimeFactors) {
        const res = await solver.legs(defs, withLargeDuneFactor(site.params, factor));
        const margins = res.ok ? Object.fromEntries(await Promise.all(site.params.plans.map(async (plan) =>
          [plan.id, await aggregateMargins(legsOfPlan(site.params, plan).map((id) => res.legs[id]))]))) : null;
        rows.push({ factor, margins, isModel: Math.abs(factor - largeDuneFactor(site.params)) < 1e-9, legs: res.ok ? res.legs : null });
      }
      return rows;
    },

    /**
     * Emergency-return plan for one EVA plan, prepared before leaving: timeline of outside time and
     * the way home (fast and dust-safe) from every checkpoint. Return fields are built once in the Worker.
     */
    async prepareContingency(routeId, paceFactor, { resM, customCoords, detour, home = null, limit = site.params.contingency.maxMinutesFromHabitat } = {}) {
      await solverReady;
      const official = this.officialLegs(resM);
      const plan = site.params.plans.find((p) => p.id === routeId);
      let legs, itinerary;
      if (detour) {
        legs = detour.legs;
        itinerary = detour.itinerary;
      } else if (customCoords) {
        legs = [{ id: 'custom', coords: customCoords }];
        itinerary = [{ legId: 'custom' }];
      } else {
        if (!plan) throw new Error(`unknown plan ${routeId}`);
        legs = legsOfPlan(site.params, plan).map((id) => ({ id, coords: official[id].coords }));
      }
      const tl = await solver.legTimeline(legs);
      if (!tl.ok) return { status: tl.code === 'blocked' ? 'blocked' : 'outside' };
      const timeline = buildTimeline(detour?.params ?? site.params, plan ?? { id: routeId }, tl.legs, paceFactor,
        { itinerary, homeEndpoints: !customCoords });
      const fieldId = await ensureReturn(home);
      if (!fieldId) return { status: 'blocked' };
      const positions = checkpoints(timeline, site.params.contingency.stepMin).map((m) => positionAt(timeline, m));
      const res = await solver.returnsFrom(positions, fieldId);
      if (!res.ok) throw new Error(`returnsFrom: ${res.code}`);
      const rows = positions.map((p, i) => ({ ...p, routes: res.results[i] }));
      const { bands, summaries } = await traceMargins(timeline, paceFactor, limit, fieldId);
      return { routeId, paceFactor, timeline, rows, bands, limit, summaries, fieldId, home };
    },

    /** Constants used to turn a route into minutes and dose. */
    returnConstants(paceFactor, solarRateUGyH) {
      return {
        paceFactor,
        lowVisibilityPaceFactor: dustPolicy(site.params).lowVisibilityPaceFactor,
        backgroundUGyH: site.radiation?.backgroundUGyH,
        eventUGyH: solarRateUGyH ?? eventRateUGyH(site.params, site.radiation),
      };
    },

    /** Way home if the alerts arrive at `distanceM` along the chosen itinerary. */
    async emergencyReturn(prepared, distanceM, alerts) {
      const position = positionAtDistance(prepared.timeline, distanceM);
      if (position.atHome) return { position, atHome: true };
      const field = prepared.home ? await ensureReturn(prepared.home) : prepared.fieldId;
      if (!field) throw new Error('Return field unavailable for the selected refuge');
      const [res, lookup] = await Promise.all([solver.returnsFrom([position], field), solver.returnTimes([position], field)]);
      if (!res.ok) throw new Error(`returnsFrom: ${res.code}`);
      if (!lookup.ok) throw new Error(`returnTimes: ${lookup.code}`);
      const routes = res.results[0];
      if (routes.fast?.distanceM === 0) return { position: { ...position, atHome: true }, atHome: true };
      const k = this.returnConstants(prepared.paceFactor, alerts.solarRateUGyH);
      const choice = chooseReturn(alerts, routes, k);
      const fastChoice = chooseReturn({ sep: true }, routes, k);
      const comparison = {
        fast: routes.fast ? routes.fast.walkMin * k.paceFactor : lookup.results[0].fast,
        dust: routes.dust ? routes.dust.walkMin * k.paceFactor * k.lowVisibilityPaceFactor : lookup.results[0].dust,
        solarDose: alerts.sep && !fastChoice.noRoute ? fastChoice.doseUGy : null,
      };
      const fast = routes.fast?.coords, dust = routes.dust?.coords;
      const same = fast && dust && fast.length === dust.length && fast.every(([lon, lat], i) => lon === dust[i][0] && lat === dust[i][1]);
      const alt = choice.policy === 'dust' && fast && !same ? { coords: fast, policy: 'fast' } : null;
      return { position, choice, alt, comparison };
    },

    async exerciseReturn(prepared, input, alerts) {
      const { distanceM, uncertaintyM, timeFactor } = input;
      const totalM = prepared.timeline.distanceM;
      const first = Math.max(0, distanceM - uncertaintyM);
      const last = Math.min(totalM, distanceM + uncertaintyM);
      const policy = alerts.dust ? 'dust' : 'fast';
      const points = [positionAtDistance(prepared.timeline, first), positionAtDistance(prepared.timeline, last),
        ...sampleItinerary(prepared.timeline).filter(step => step.startM < last && step.endM > first)];
      const field = prepared.home ? await ensureReturn(prepared.home) : prepared.fieldId;
      const lookup = await solver.returnTimes(points, field);
      if (!lookup.ok) throw new Error(lookup.code);
      const policyFactor = prepared.paceFactor * (alerts.dust ? dustPolicy(site.params).lowVisibilityPaceFactor : 1);
      const walkMinutes = lookup.results.map((row, i) => points[i].atHome ? 0 :
        row[policy] === null ? null : row[policy] * policyFactor);
      const route = await this.emergencyReturn(prepared, distanceM, alerts);
      if (route.choice?.noRoute) walkMinutes.push(route.comparison?.[policy] === null ? null : Infinity);
      else walkMinutes.push(route.choice?.timeMin ?? 0);
      return { ...exerciseMargin({ ...input, walkMinutes, timeFactor }), first, last, route };
    },

    /** Elevation profile of the displayed geometry, with large dunes and gaps in terrain coverage. */
    async routeProfile(coords, orbital = false) {
      if (coords.length < 2) return null;
      const sampled = coords.some(([, , z]) => !Number.isFinite(z));
      if (sampled && !orbital) {
        await solverReady;
        const res = await solver.profileElevations(coords);
        if (!res.ok) throw new Error(`profileElevations: ${res.code}`);
        coords = res.coords;
      }
      const p = profileOf(coords, orbital ? [] : classMask(coords, site.geology.features, 'largeDunes'));
      if (p.totalM === 0 || !Number.isFinite(p.minZ)) return null;
      return {
        coords, ...p, sampled, partial: p.elev.some((z) => !Number.isFinite(z)),
        indexAt: (d) => indexAtDistance(p, d),
        nearest: (lon, lat) => nearestIndex(coords, lon, lat),
        grade: (i) => gradeAt(p, i),
      };
    },

    /** Assess visits to documented outcrops, both as a stop on the active plan and as a round trip. */
    async waterDetours(evaluation) {
      await solverReady;
      const landing = site.site.points.landing;
      const planId = (evaluation.recommended ?? evaluation.closest)?.planId;
      const base = site.params.plans.find(({ id }) => id === planId);
      const official = this.officialLegs();
      const radius = site.site.stopTargets.sampling;
      return Promise.all((site.site.waterSites ?? []).map(async (ws) => {
        detourCache[ws.id] ??= (async () => {
          const workspace = await solver.scienceWorkspace(ws, radius.searchRadiusM, radius.platformRadiusM);
          const point = workspace ?? ws;
          const [out, landingBack, sampling, observation] = await Promise.all([
            solver.route(landing, point), solver.route(point, landing),
            solver.route(point, site.stops.sampling), solver.route(point, site.stops.observation),
          ]);
          return { workspace, out: out.stats, landing: landingBack.stats, sampling: sampling.stats, observation: observation.stats };
        })().catch((error) => { delete detourCache[ws.id]; throw error; });
        const { workspace, out, landing: back, sampling, observation } = await detourCache[ws.id];
        if (!out) return { ...ws, reachable: false };
        const first = base && stopOfTask(site.params, base.tasks[0]);
        const next = { sampling, observation }[first];
        const extraLegs = (base ? legsOfPlan(site.params, base) : []).slice(1).map((id) => ({ id, ...official[id] }));
        const assess = async (after, firstLeg, tasks, remainingLegs = {}) => {
          const legs = { ...remainingLegs, landing_water: out, [`water_${after}`]: firstLeg };
          const margin = await aggregateMargins([out, firstLeg, ...extraLegs.filter(({ id }) => remainingLegs[id])]);
          const mode = (sample) => {
            if (sample && ws.sampleDocumented === false) return { closest: { reason: { code: 'samplingEvidence' } } };
            const stops = { ...site.stops, water: workspace };
            const plan = { id: planId ?? 'water', tasks: [sample ? 'waterPhotoSample' : 'waterPhoto', ...tasks], scienceValue: 1 };
            const photo = taskMinutes(site.params, 'photo');
            const params = { ...site.params, plans: [plan],
              tasks: { ...site.params.tasks, waterPhoto: { minutes: photo, stop: 'water' },
                waterPhotoSample: { minutes: photo + taskMinutes(site.params, 'sample'), stop: 'water' } } };
            const { recommended, closest } = evaluatePlans({ ...planInput(legs), params, stops, returnMargins: { [plan.id]: margin } }, evaluation.options);
            return { recommended, closest };
          };
          return { photo: mode(false), photoSample: mode(true) };
        };
        const [assessments, standalone] = await Promise.all([next && assess(first, next, base.tasks, official), back && assess('landing', back, [])]);
        const route = (after, firstLeg, trailing, tasks) => {
          const legs = [{ id: `landing_${ws.id}`, coords: out.coords }, { id: `${ws.id}_${after}`, coords: firstLeg.coords }, ...trailing];
          return { legs, itinerary: legs.map(({ id }, i) => ({ legId: id, task: i === 0 ? 'photo' : tasks[i - 1],
            stop: i === 0 ? ws.id : undefined })) };
        };
        const detour = next ? route(first, next, extraLegs, base.tasks) : null;
        const roundTrip = back ? route('landing', back, [], []) : null;
        const via = detour && (!standalone?.photo?.recommended || assessments.photo.recommended);
        const displayed = (via ? detour : roundTrip) ?? detour;
        return {
          ...ws, workspace, reachable: Boolean(displayed), planId, assessments, standalone, detour, roundTrip,
          displayMode: via ? 'detour' : 'roundTrip',
          coords: displayed?.legs.flatMap(({ coords }, i) => i === 0 ? coords : coords.slice(1)),
        };
      }));
    },

    /** Mars gravity facts for the explanation panel, plus a weight converter. */
    gravityFacts() {
      const g = site.params.gravity;
      return { ...gravityFacts(g, walkingSpeed(0, site.params) * 3.6), earthEquivalentKg: (kg) => earthEquivalentKg(kg, g), source: g.source };
    },

    /** One row per stop (arrival): return minutes by the fast and the dust-safe route. */
    checkpointTable(prepared) {
      const k = this.returnConstants(prepared.paceFactor);
      const seen = new Set();
      return prepared.rows.filter((r) => r.kind === 'task' && !seen.has(r.stop) && seen.add(r.stop)).map((r) => ({
        distanceM: r.distanceM, kind: r.kind, stop: r.stop,
        fastMin: r.routes.fast ? r.routes.fast.walkMin * k.paceFactor : null,
        dustMin: r.routes.dust ? r.routes.dust.walkMin * k.paceFactor * k.lowVisibilityPaceFactor : null,
      }));
    },

    farthestFromHabitat(prepared, alerts) {
      return prepared.summaries[alerts.dust ? 'dust' : 'fast'];
    },

    /** Obstacle model checked against Perseverance's real traverse. */
    async traverseValidation() {
      await solverReady;
      const res = await solver.validateTraverse(site.routes.roverPath.coords);
      return res.ok ? res.result : null;
    },
  };
}
