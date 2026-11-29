import { test, assert, assertClose, assertEqual } from './harness.js';
import { createStaticSiteRepository, indexSiteManifest, verifySiteAsset } from '../app/src/infrastructure/data/static-site-repository.js';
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
