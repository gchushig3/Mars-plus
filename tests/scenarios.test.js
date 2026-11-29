// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// The six plan scenarios from the project audit (docs: informe-datos-y-decisiones.md, D13).
import { test, assert, assertEqual } from './harness.js';
import { evaluatePlans, defaultPlanOptions } from '../app/src/domain/plans/evaluate.js';
import { explainEvaluation } from '../app/src/domain/explain/explain.js';
import { applyDustAlert } from '../app/src/domain/dust/dust.js';
import { loadSiteFixture } from './fixtures.js';
import { createMissionService } from '../app/src/application/use-cases.js';
import { createRouteCore } from '../app/src/infrastructure/routing/route-core.js';

async function run(overrides) {
  const f = await loadSiteFixture();
  const input = { params: f.params, legs: f.legs, stops: f.stops, weather: f.weather, radiation: f.radiation };
  return evaluatePlans(input, { ...defaultPlanOptions(f.params), ...overrides });
}

test('scenario 1 · typical sol, 180 min → Plan C at 09:00 (Plan A is 5 min over)', async () => {
  const e = await run({});
  assertEqual(e.recommended?.planId, 'C');
  assertEqual(e.recommended?.departure, 9);
  assertEqual(Math.round(e.recommended.totalMin), 159);
  const a9 = e.results.find((r) => r.planId === 'A' && r.departure === 9);
  assertEqual(a9.filter, 3);
  assertEqual(a9.reason.values.overMin, 5);
});

test('scenario 2 · typical sol, 210 min → Plan A at 09:00 (184 min)', async () => {
  const e = await run({ limitMin: 210 });
  assertEqual(e.recommended?.planId, 'A');
  assertEqual(e.recommended?.departure, 9);
  assertEqual(Math.round(e.recommended.totalMin), 184);
});

test('scenario 3 · worst recorded sol, 210 min → Plan A at 10:00 (09:00 too cold)', async () => {
  const e = await run({ limitMin: 210, weatherScenario: 'worst' });
  assertEqual(e.recommended?.planId, 'A');
  assertEqual(e.recommended?.departure, 10);
  assertEqual(e.results.find((r) => r.planId === 'A' && r.departure === 9).reason.code, 'tooCold');
});

// The app runs every evaluation through the measured dust alert (use-cases.js → applyDustAlert).
async function runWithMeasuredDust(overrides) {
  const f = await loadSiteFixture();
  const catalog = await fetch('../app/data/dust/catalog.json').then((r) => r.json());
  const options = applyDustAlert(f.params, catalog.jezeroTau, { ...defaultPlanOptions(f.params), ...overrides }).options;
  return evaluatePlans({ params: f.params, legs: f.legs, stops: f.stops, weather: f.weather, radiation: f.radiation }, options);
}

test('scenario 4 · storm day: measured Mastcam-Z τ ≥ 1.0 turns the alert on → postpone', async () => {
  const e = await runWithMeasuredDust({ limitMin: 210, weatherScenario: 'storm' });
  assertEqual(e.recommended, null);
  assertEqual(e.closest.reason.code, 'dustStorm');
});

test('data gaps: sol 313 remains unknown instead of opening the typical EVA', async () => {
  const e = await runWithMeasuredDust({ dustSol: 313 });
  assertEqual(e.recommended, null);
  assertEqual(e.closest.status, 'insufficient');
  assertEqual(e.closest.reason.code, 'noDustData');
  assertEqual(explainEvaluation(e)[0].code, 'insufficient');
});

test('data gaps: a missing RAD rate or an unobserved MEDA hour cannot recommend a departure', async () => {
  const f = await loadSiteFixture();
  const options = { ...defaultPlanOptions(f.params), departureHours: [9] };
  const missingRate = evaluatePlans({ ...f, radiation: {} }, options);
  assertEqual(missingRate.recommended, null);
  assertEqual(missingRate.closest.status, 'insufficient');
  assertEqual(missingRate.closest.reason.code, 'noRadiationData');
  const hours = [...f.weather.hours];
  hours[10] = null;
  const missingHour = evaluatePlans({ ...f, weather: { hours } }, options);
  assertEqual(missingHour.recommended, null);
  assertEqual(missingHour.closest.status, 'insufficient');
  assertEqual(missingHour.closest.reason.code, 'noWeatherData');
  assertEqual(missingHour.closest.reason.values.hour, 10);
});

test('data gaps: a truncated terrain grid leaves the planning view without a recommendation', async () => {
  const f = await loadSiteFixture();
  const service = createMissionService({
    repository: { loadSite: async () => f, loadTerrainBinary: async () => f.terrainBin.slice(0, -1) },
    solver: createRouteCore(),
  });
  await service.loadSite();
  const { evaluation } = service.evaluate(defaultPlanOptions(f.params));
  assertEqual(evaluation.recommended, null);
  assertEqual(evaluation.closest.status, 'insufficient');
  assertEqual(evaluation.closest.reason.code, 'noTerrainData');
});

test('scenario 4b · storm day with the alert switched off by the crew → Plan A at 10:00', async () => {
  const e = await runWithMeasuredDust({ limitMin: 210, weatherScenario: 'storm', dustAlertOverride: false });
  assertEqual(e.recommended?.planId, 'A');
  assertEqual(e.recommended?.departure, 10);
});

test('scenario 1b · typical sol: measured background dust stays below the alert → still Plan C at 09:00', async () => {
  const e = await runWithMeasuredDust({});
  assertEqual(e.recommended?.planId, 'C');
  assertEqual(e.recommended?.departure, 9);
});

test('scenario 5 · dust-storm alert → postpone (filter 4)', async () => {
  const e = await run({ limitMin: 210, weatherScenario: 'storm', dustStormAlert: true });
  assertEqual(e.recommended, null);
  assertEqual(e.closest.filter, 4);
  assertEqual(e.closest.reason.code, 'dustStorm');
  assertEqual(e.closest.planId, 'A', 'closest should be the plan that works without the alert');
  assertEqual(e.closest.departure, 10);
});

test('scenario 6 · solar particle event → postpone (filter 5)', async () => {
  const e = await run({ limitMin: 210, solarEventAlert: true });
  assertEqual(e.recommended, null);
  assertEqual(e.closest.filter, 5);
  assertEqual(e.closest.reason.code, 'solarEvent');
});

test('explanation: recommended plan comes with "why not" for the other plans', async () => {
  const ex = explainEvaluation(await run({}));
  assertEqual(ex[0].code, 'recommended');
  assert(ex.some((s) => s.code === 'whyNotPlan' && s.values.planId === 'A' && s.values.reason.code === 'overLimit'), 'should explain why Plan A is out');
});
