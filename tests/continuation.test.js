import { test, assert, assertClose, assertEqual } from './harness.js';
import { createStaticSiteRepository, indexSiteManifest, verifySiteAsset } from '../app/src/infrastructure/data/static-site-repository.js';
import { blendWindowFor, createOrbitalPlanner, readBlendStrip } from '../app/src/infrastructure/routing/orbital-route-planner.js';
import { marsDistance, referenceArc, terrainWindow, topographicPath } from '../app/src/domain/routing/mars-route.js';
import { createRouteCore } from '../app/src/infrastructure/routing/route-core.js';
import { createMissionService } from '../app/src/application/use-cases.js';
import { atlasValueAt, readAtlasSamples } from '../app/src/infrastructure/data/atlas-samples.js';
import { SCENARIOS, readScenario, saveScenario } from '../app/src/application/scenarios.js';
import { summarizeMargin } from '../app/src/domain/contingency/return-margin.js';
import { ordinalUtcDay, radDay } from '../app/src/domain/radiation/dose.js';
import { localHoursForMinutes, checkWeatherWindow } from '../app/src/domain/weather/window.js';

const BASE = '../app/data/';
const repos = new Map();
function mission(id = 'jezero-issole') {
  if (!repos.has(id)) repos.set(id, (async () => {
    const repository = createStaticSiteRepository(BASE, id);
    const core = createRouteCore();
    const service = createMissionService({ repository, solver: core });
    const data = await service.loadSite();
    await service.preparePlanMargins();
    return { data, core, service };
  })());
  return repos.get(id);
}

test('clocks: SI duration gives distinct estimated finish and end with reserve in LTST', async () => {
  const { service } = await mission();
  const { recommended: r } = service.evaluate(service.defaultPlanOptions()).evaluation;
  assertClose(r.nominalMin, 144, 0.1);
  assertClose(r.returnHour, 9 + localHoursForMinutes(r.nominalMin), 1e-9);
  assertClose(r.budgetEndHour - r.returnHour, localHoursForMinutes(15), 1e-9);
  assertClose(r.doseUGy, r.outsideMin * 11.88 / 60, 1e-9);
  assertEqual(r.airlockMin + r.reserveMin, r.totalMin - r.outsideMin);
});

test('clocks: hour zero on the next sol is checked only when the budget crosses midnight', () => {
  const limits = { minGroundTempC: -20, maxMeanWindMs: 8 };
  const hours = { 23: { typical: { tempC: -10, windMs: 1 } } };
  assertEqual(checkWeatherWindow({ hours }, 'typical', 23.5, 30, limits), null);
  const missing = checkWeatherWindow({ hours }, 'typical', 23.5, 31, limits);
  assertEqual(missing.code, 'noWeatherData');
  assertEqual(missing.values.hour, 0);
});

test('RAD: date validation, actual UTC coverage and 28 October peak', async () => {
  const { data } = await mission();
  assertEqual(ordinalUtcDay('2020-366'), '2020-366');
  assertEqual(ordinalUtcDay('2021-366'), null);
  assertEqual(ordinalUtcDay('2021-02-29'), null);
  assertEqual(ordinalUtcDay('2021-10-28'), '2021-301');
  const row = radDay(data.radiation, '2021-10-28');
  assert(row.event);
  assertEqual(row.peakUGyH, 27.88);
  assertEqual(row.count, 104);
  assert(row.firstUtc < row.lastUtc);
});

test('tracing: 1 m blocked crossing, 2 m parity, 5 m recomputed in the return grid', async () => {
  const { service, core } = await mission();
  const trace = (res) => {
    const leg = service.officialLegs(res).landing_sampling;
    return core.legTimeline([leg]);
  };
  assertEqual(trace(1).code, 'blocked');
  assertClose(trace(2).legs.landing_sampling.cumMin.at(-1), 36.1, 0.2);
  assert(trace(5).legs.landing_sampling.cumMin.at(-1) > 40);
  assertEqual(core.legTimeline([{ id: 'test', coords: [[0, 0], service.officialLegs().landing_sampling.coords[0]] }]).code, 'outside');
});

test('margins: unknown and unreachable spans are preserved alongside the worst finite return', () => {
  const samples = [
    { distanceM: 5, startM: 0, endM: 10 }, { distanceM: 15, startM: 10, endM: 20 },
    { distanceM: 24, startM: 20, endM: 28 }, { distanceM: 32, startM: 28, endM: 36 },
  ];
  const result = summarizeMargin(samples, [16, 24, null, Infinity].map((fast) => ({ fast })), 'fast', 2, 45);
  assertEqual(result.worst.distanceM, 15);
  assertEqual(result.worst.timeMin, 48);
  assert(result.incomplete && result.unreachable && result.overLimit);
  assertEqual(result.unknownM, 8);
  assertEqual(result.unreachableM, 8);
});

test('margins: advisory, required, dose and dust return from the same Issole waypoint', async () => {
  const { service } = await mission();
  const base = service.defaultPlanOptions();
  assertEqual(service.evaluate({ ...base, returnPolicy: 'fast' }).evaluation.recommended.planId, 'C');
  const strict = service.evaluate({ ...base, returnPolicy: 'fast', returnLimitMin: 30 }).evaluation;
  assert(!strict.recommended && strict.results.some(({ reason }) => reason?.code === 'returnOverLimit'));
  const prepared = await service.prepareContingency('C', 1);
  const p = prepared.timeline.segments.find((s) => s.kind === 'task');
  const outcome = await service.emergencyReturn(prepared, p.distanceM, { dust: true, sep: true, solarRateUGyH: 27.88 });
  assertEqual(outcome.position.kind, 'task');
  assertClose(outcome.comparison.fast, 37.9, 0.3);
  assertClose(outcome.choice.timeMin, 63.1, 0.3);
  assertClose(outcome.choice.doseUGy, outcome.choice.timeMin * 27.88 / 60, 1e-9);
  assert(prepared.summaries.dust.worst.timeMin > outcome.choice.timeMin);
});

test('scenario presets reproduce alerts, and portable state restores inputs rather than verdicts', async () => {
  const { data, service } = await mission();
  const base = service.defaultPlanOptions();
  for (const [key, options] of Object.entries(SCENARIOS)) {
    const { evaluation, dustInfo, solarInfo, explanation } = service.evaluate({ ...base, ...options });
    assertEqual(Boolean(evaluation.recommended), key === 'normal');
    assertEqual(evaluation.options.dustStormAlert, ['dust','combined'].includes(key));
    assertEqual(evaluation.options.solarEventAlert, ['solar','combined'].includes(key));
    const state = { paceKey: 'normal', planOptions: evaluation.options, dustInfo, solarInfo, explanation,
      pointA: null, pointB: null, officialRes: 2, emergency: { routeId: 'C', distanceM: 955, marginView: 'auto' } };
    const saved = saveScenario(data, state);
    const restored = readScenario(data, JSON.parse(JSON.stringify(saved)));
    assertEqual(restored.itinerary.distanceM, 955);
    assertEqual(restored.options.radiationDay, options.radiationDay);
    assert(!('solarEventAlert' in restored.options));
    let rejected = false;
    try { readScenario(data, { ...saved, packageVersion: 'different' }); } catch { rejected = true; }
    assert(rejected);
  }
});

test('comparison: same endpoints, ordered corridors and a tight margin filters routes', async () => {
  const { service } = await mission();
  const current = await service.compareRoutes(service.defaultPlanOptions());
  const byId = Object.fromEntries(current.rows.map((row) => [row.id, row]));
  assert(byId.nominal.out.timeMin < byId.slope.out.timeMin);
  assert(byId.straight.summary.unreachable);
  assert(current.corridor[1].areaM2 > current.corridor[0].areaM2);
  const strict = await service.compareRoutes({ ...service.defaultPlanOptions(), returnLimitMin: 30 });
  assertEqual(strict.rows.find(({ id }) => id === 'margin').out, null);
});

test('Rimplas: separate hashed terrain, photography only and the same site loader', async () => {
  const { data, service, core } = await mission('jezero-rimplas');
  const { data: issole } = await mission();
  assertEqual(data.site.id, 'jezero-rimplas');
  assert(data.packageVersion !== issole.packageVersion);
  assertEqual(data.site.sharedConditionsSite, issole.site.id);
  assertEqual(data.params.plans.map(({ id }) => id).join(','), 'B');
  const { recommended } = service.evaluate(service.defaultPlanOptions()).evaluation;
  assertEqual(recommended.planId, 'B');
  assertClose(recommended.totalMin, 125, 0.9);
  const clone = core.route(data.site.points.landing, data.stops.observation);
  assert(clone.ok);
  assertClose(clone.stats.timeMin, service.officialLegs().landing_observation.timeMin, 1);
  const manifest = await (await fetch(BASE + 'sites/jezero-rimplas/manifest.json')).json();
  const files = indexSiteManifest(manifest, data.site.id, data.params.version);
  for (const entry of files.values()) {
    const response = await fetch(BASE + 'sites/jezero-rimplas/' + entry.file);
    await verifySiteAsset(entry, await response.arrayBuffer());
  }
  const config = await (await fetch('../config/site.jezero-rimplas.json')).json();
  assertEqual(JSON.stringify(config), JSON.stringify(data.site));
});

test('free mission: changing the refuge changes both legs and the emergency return endpoint', async () => {
  const { data, service } = await mission();
  const landing = data.site.points.landing;
  const target = service.scienceTargets().find(({ id }) => id === 'sid');
  const draft = { landing, shelter: landing, target, targetId: target.id, task: 'photo' };
  const base = await service.planFreeMission(draft);
  assert(!base.code);
  const { shelter } = await service.siteCandidates();
  const candidate = shelter.footprints.find(({ point }) => point.lon < 77.447 && point.lat > 18.435 && point.lat < 18.441);
  assert(candidate, 'a second real refuge candidate is available');
  const alternative = await service.planFreeMission({ ...draft, shelter: candidate.point });
  assert(!alternative.code && alternative.transfer.ok);
  assert(Math.abs(base.out.distanceM - alternative.out.distanceM) > 100);
  const prep = await service.prepareContingency('free', 1, {
    detour: { legs: alternative.shapes, itinerary: alternative.itinerary }, home: candidate.point,
  });
  const task = prep.timeline.segments.find(({ kind }) => kind === 'task');
  const outcome = await service.emergencyReturn(prep, task.distanceM, { sep: true, solarRateUGyH: 27.88 });
  const [lon, lat] = outcome.choice.coords.at(-1);
  assertClose(lon, candidate.point.lon, 1e-7);
  assertClose(lat, candidate.point.lat, 1e-7);
  assert(!outcome.atHome);
  assert(service.evaluateFreeMission(alternative, service.defaultPlanOptions()).evaluation.recommended);
  const alerted = service.evaluateFreeMission(alternative, { ...service.defaultPlanOptions(), ...SCENARIOS.solar }).evaluation;
  assertEqual(alerted.closest.reason.code, 'solarEvent');
});

test('free mission: unknown objective cannot claim sampling, and points outside the package are distinguished', async () => {
  const { data, service } = await mission();
  const shelter = data.site.points.landing, target = data.site.points.issole;
  const options = { shelter, target, task: 'sample', targetId: null };
  assertEqual((await service.planFreeMission(options)).code, 'samplingEvidence');
  assertEqual((await service.planFreeMission({ ...options, target: { lon: 0, lat: 0 } })).code, 'outside');
  const choice = await service.planFreeMission({ ...options, targetId: 'issole' });
  assert(!choice.code && choice.plan.id === 'C');
});

test('free mission: valid screening sites are fully mapped and can be reopened', async () => {
  const { data, service } = await mission();
  const screen = await service.siteCandidates();
  assert(screen.ok && screen.landing.footprints.length > 0 && screen.shelter.footprints.length > 0);
  assert(screen.shelter.footprints.every((candidate) => candidate.passShare === 1));
  assert(screen.landing.footprints.every(({ areaM2, passShare }) => areaM2 > 1000 && passShare >= 0.95));
  const draft = { shelter: screen.shelter.footprints[0].point, landing: null, target: data.site.points.issole,
    targetId: 'issole', task: 'photo' };
  const state = { mode: 'free', draft, freeRoute: {}, planOptions: service.defaultPlanOptions(), paceKey: 'normal',
    officialRes: 2, pointA: null, pointB: null, emergency: { routeId: '', distanceM: 0, marginView: 'off' } };
  const restored = readScenario(data, JSON.parse(JSON.stringify(saveScenario(data, state))));
  assert(restored.freeCalculated && restored.mode === 'free');
  assertEqual(restored.draft.shelter.lon, draft.shelter.lon);
});

test('atlas: each official regional scene has valid assets, coordinates, and an inspectable elevation grid', async () => {
  const base = BASE + 'atlas/';
  const catalog = await (await fetch(base + 'regions.json')).json();
  assertEqual(Object.keys(catalog).join(','), 'gale,arcadia');
  for (const entry of Object.values(catalog)) {
    const [[south, west], [north, east]] = entry.bounds;
    assert(south < north && west < east && west >= -180 && east <= 180);
    assert(entry.nativeM < Math.min(...entry.overviewM) && entry.geologyUnits.length > 0);
    for (const file of Object.values(entry.files)) {
      const bytes = await (await fetch(base + file.file)).arrayBuffer();
      await verifySiteAsset(file, bytes);
    }
    const values = await readAtlasSamples(entry, base);
    const center = atlasValueAt(entry, values, { lat: (south + north) / 2, lon: (west + east) / 2 });
    assert(center && Number.isFinite(center.elevationM) && center.unit);
    assertEqual(atlasValueAt(entry, values, { lat: north + 1, lon: east + 1 }), null);
  }
});

test('world: seam crossing takes the short arc and keeps continuous longitude', () => {
  const a = { lat: 12, lon: 179.6 }, b = { lat: 12.1, lon: -179.5 };
  const coords = referenceArc(a, b);
  assert(coords.at(-1)[0] > 180);
  assertClose(marsDistance(a, b), 52529, 0.03);
  assert(coords.every(([lon], i) => i === 0 || Math.abs(lon - coords[i - 1][0]) < 1));
  const far = referenceArc({ lat: 0, lon: 0 }, { lat: 0, lon: -180 });
  assert(far.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat)));
});

test('world: actual MOLA data produce a terrain route and a long-distance reference', async () => {
  const params = await fetch(BASE + 'model-parameters.json').then((r) => r.json());
  const planner = createOrbitalPlanner({}, params, BASE + 'world/');
  const a = { lon: -90, lat: 5 }, b = { lon: -89.2, lat: 5.3 };
  const route = await planner.plan(a, b);
  assertEqual(route.sourceId, 'mola');
  assertEqual(route.method, 'terrain');
  const regional = await planner.surveyPoint(a);
  assert(Number.isFinite(regional.elevationM) && regional.slopeDeg >= 0);
  assert((await planner.surveyPoint({ lon: 179, lat: 89.9 })).slopeDeg === null);
  assert(route.back && Math.abs(route.back.coords[0][0] - b.lon) < 1e-9 && route.back.coords.at(-1)[0] === a.lon);
  assert(route.returnFrom(0).distanceM === 0 && route.returnFrom(1).distanceM === route.back.distanceM);
  const early = route.returnFrom(0.5);
  assert(early.atM > 0 && early.atM < route.distanceM && early.distanceM > 0);
  assert(early.coords[0][0] === early.position[0] && early.coords.at(-1)[1] === a.lat);
  assert(route.reasons.includes('blendDistance'));
  assert(route.distanceM >= marsDistance(a, b) - 0.001);
  assert(route.coords.every(([, , z]) => Number.isFinite(z)));
  const reference = await planner.plan(a, { lon: 137.4, lat: -4.7 });
  assertEqual(reference.method, 'reference');
  assertEqual(reference.sourceId, 'mola');
  assert(reference.coords.length > 500);
});

test('world: same-cell picks retain their actual distance without a terrain detour', async () => {
  const params = await fetch(BASE + 'model-parameters.json').then((r) => r.json());
  const grid = { west: -180, north: 90, width: 5760, height: 2880, dx: 1 / 16, dy: 1 / 16, wrap: true };
  const a = { lon: -21.01, lat: -17.01 }, b = { lon: -21.02, lat: -17.02 };
  const window = terrainWindow(grid, a, b);
  const route = topographicPath(grid, window, new Float32Array(window.rows * window.cols).fill(-50), a, b, params);
  assertEqual(route.method, 'sameCell');
  assertEqual(route.coords[0][2], -50);
  assertClose(route.distanceM, marsDistance(a, b), 1e-9);
});

test('world: USGS strip reads a bounded byte range and rejects a whole-file response', async () => {
  const grid = { url: 'https://example.test/dem.tif', dataOffset: 854272, rowBytes: 213388, fileBytes: 11384463908 };
  const values = await readBlendStrip(grid, 2, 5, 3, async (_url, { headers }) => {
    assertEqual(headers.Range, 'bytes=1281058-1281063');
    return new Response(new Int16Array([-600, -32768, 12000]), {
      status: 206, headers: { 'Content-Range': 'bytes 1281058-1281063/11384463908' },
    });
  });
  assertEqual(values[0], -600);
  assertEqual(values[2], 12000);
  let rejected = false;
  try { await readBlendStrip(grid, 2, 5, 3, async () => new Response('', { status: 200 })); }
  catch { rejected = true; }
  assert(rejected);
  rejected = false;
  try {
    await readBlendStrip(grid, 2, 5, 3, async () => new Response(new Int16Array(3), {
      status: 206, headers: { 'Content-Range': 'bytes 1281060-1281065/11384463908' },
    }));
  } catch { rejected = true; }
  assert(rejected, 'reject mismatched range metadata before decoding');
});

test('world: equal-distance orientations use the same DEM eligibility near and past the limit', () => {
  const origin = { lat: 0.25, lon: 0.25 };
  for (const target of [{ lat: 0.35, lon: 0.25 }, { lat: 0.25, lon: 0.35 }]) {
    assert(Math.max(blendWindowFor(origin, target).rows, blendWindowFor(origin, target).cols) > 45);
  }
  for (const target of [{ lat: 0.45, lon: 0.25 }, { lat: 0.25, lon: 0.45 }]) assertEqual(blendWindowFor(origin, target), null);
  assert(blendWindowFor({ lat: 20, lon: 179.99 }, { lat: 20.002, lon: -179.99 }));
});

test('free mission: Issole can be viable nominally and exceed the dust return limit', async () => {
  const { data, service } = await mission();
  const target = service.scienceTargets()[0];
  const route = await service.planFreeMission({ shelter: data.site.points.landing, target, targetId: target.id, task: 'photo' });
  const options = service.defaultPlanOptions();
  const evaluation = service.evaluateFreeMission(route, options).evaluation;
  assert(evaluation.recommended);
  assertEqual(evaluation.returnScenarios.fast.status, 'within');
  assertEqual(evaluation.returnScenarios.dust.status, 'over');
  assertClose(evaluation.returnScenarios.dust.marginMin, -(67.214 - 45), 0.002);
  assert(Number.isFinite(evaluation.returnScenarios.dust.worst.lon));
  const required = service.evaluateFreeMission(route, { ...options, returnPolicy: 'dust' }).evaluation;
  assertEqual(required.closest.reason.code, 'returnOverLimit');
});

test('free mission: multi-stop Jezero itinerary preserves stops, time and contingency on export', async () => {
  const { data, service } = await mission();
  const target = service.scienceTargets()[0];
  const draft = { landing: null, shelter: data.site.points.landing, target, targetId: target.id, task: 'photo', stationIds: ['sid', 'rochette'] };
  const route = await service.planFreeMission(draft);
  assert(!route.code, route.code);
  assertEqual(route.stations.length, 3);
  assertEqual(route.stations.map(({ name }) => name).join(' | '), 'Sid · Alfalfa | Rochette · Bellegarde | ' + target.name);
  const planOptions = service.defaultPlanOptions();
  const freeEvaluation = service.evaluateFreeMission(route, planOptions);
  const evaluated = freeEvaluation.evaluation;
  assertEqual((evaluated.recommended ?? evaluated.closest).workMin, 75);
  const contingency = await service.prepareContingency('free', 1, {
    detour: { legs: route.shapes, itinerary: route.itinerary, params: route.params }, home: route.shelter,
  });
  assertEqual(contingency.timeline.segments.filter(({ kind }) => kind === 'task').length, 3);
  assertEqual(contingency.timeline.segments.find(({ kind }) => kind === 'task').stopName, 'Sid · Alfalfa');
  const encoded = saveScenario(data, { draft, mode: 'free', freeRoute: route, freeEvaluation,
    freeVariants: [{ key: 'extraFirst', route }], planOptions, paceKey: 'normal', pointA: null, pointB: null,
    officialRes: 2, emergency: { routeId: '', distanceM: 0, marginView: 'off' } });
  const restored = readScenario(data, JSON.parse(JSON.stringify(encoded)));
  assertEqual(restored.draft.stationIds.join(','), 'sid,rochette');
  assertEqual(restored.selectedItinerary, 'extraFirst');
  assertEqual(encoded.result.stations.length, 3);
});

test('world: saved orbital drafts round-trip coordinates outside both Jezero regions', async () => {
  const { data, service } = await mission();
  const draft = { shelter: { lon: 179.4, lat: 16 }, target: { lon: -179.75, lat: -3 }, landing: null, task: 'photo', targetId: null };
  const surveyArea = { point: { lon: -179.85, lat: 15 } };
  const saved = saveScenario(data, { draft, surveyArea, mode: 'free', orbitalRoute: { method: 'terrain', returnPercent: 45,
      diversion: { atM: 800, distanceM: 780, position: [179.4, 16] } },
    paceKey: 'normal', planOptions: service.evaluate(service.defaultPlanOptions()).evaluation.options,
    pointA: null, pointB: null, officialRes: 2, emergency: { routeId: '', distanceM: 0, marginView: 'off' } });
  const restored = readScenario(data, saved);
  assertEqual(restored.draft.target.lon, -179.75);
  assertEqual(restored.draft.shelter.lat, 16);
  assertEqual(restored.surveyPoint.lon, -179.85);
  assertEqual(restored.returnPercent, 45);
  assertEqual(restored.freeCalculated, true);
});
