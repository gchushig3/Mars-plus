// Portable inputs only. Alert flags and results are computed again from the current evidence.
export const MISSIONS = Object.freeze({ 'jezero-issole': 'Issole', 'jezero-rimplas': 'Rimplas' });
export const newMissionDraft = () => ({ landing: null, shelter: null, target: null, targetId: null, task: 'photo', stationIds: [] });
export const targetOf = (site) => MISSIONS[site.id] ?? site.name;

export const SCENARIOS = Object.freeze({
  normal: { weatherScenario: 'typical', dustSol: null, radiationDay: null },
  dust: { weatherScenario: 'storm', dustSol: 316, radiationDay: null },
  solar: { weatherScenario: 'typical', dustSol: null, radiationDay: '2021-301' },
  combined: { weatherScenario: 'storm', dustSol: 316, radiationDay: '2021-301' },
});

const fields = ['weatherScenario', 'dustSol', 'radiationDay', 'returnPolicy', 'returnLimitMin', 'limitMin'];
const itineraryChoices = ['extraFirst', 'primaryFirst', 'direct'];
const units = { duration: 'SI min', departure: 'Jezero LTST', radiationDate: 'UTC YYYY-DDD', radiationDose: 'µGy', distance: 'm' };
export const scenarioId = (options) => Object.keys(SCENARIOS).find((key) =>
  Object.entries(SCENARIOS[key]).every(([k, v]) => v === options[k])) ?? 'custom';

export function saveScenario(data, state) {
  const e = state.emergency;
  const routeId = e.routeId === 'custom' && !(state.pointA && state.pointB) ? '' : e.routeId;
  const selected = state.freeVariants?.find(({ route }) => route === state.freeRoute)?.key;
  const ev = state.freeEvaluation?.evaluation;
  const local = state.freeRoute;
  const orbital = state.orbitalRoute;
  return {
    schemaVersion: 1, modelVersion: data.params.version, packageVersion: data.packageVersion,
    siteId: data.site.id, units, paceKey: state.paceKey,
    options: Object.fromEntries(fields.map((key) => [key, state.planOptions[key]])),
    itinerary: { routeId, pointA: state.pointA, pointB: state.pointB, resolutionM: state.officialRes,
      distanceM: e.distanceM, marginView: e.marginView },
    evidence: { dust: state.dustInfo, rad: state.solarInfo, combinedIllustration: Boolean(state.planOptions.dustStormAlert && state.planOptions.solarEventAlert) },
    explanation: state.mode === 'free' ? state.freeEvaluation?.explanation ?? [] : state.explanation,
    ...(selected ? { selectedItinerary: selected } : {}),
    ...(local?.stations ? { result: {
      kind: 'localSimulation', resolutionM: data.terrainMeta.resM,
      stations: local.stations.map(({ key, name, task, minutes, workspace }) => ({
        key, name, task, minutes, lon: workspace.lon, lat: workspace.lat,
      })),
      travel: { outM: local.out.distanceM, backM: local.back.distanceM },
      assessment: ev?.recommended ?? ev?.closest,
      returns: ev?.returnScenarios,
    } } : orbital ? { result: {
      kind: orbital.method, source: orbital.source, sourceId: orbital.sourceId, resolutionM: orbital.overviewM,
      distanceM: orbital.distanceM, reasons: orbital.reasons,
      ...(orbital.back ? { backM: orbital.back.distanceM, totalM: orbital.distanceM + orbital.back.distanceM } : {}),
      ...(orbital.diversion ? { earlyReturn: { percent: orbital.returnPercent, atM: orbital.diversion.atM, backM: orbital.diversion.distanceM, position: orbital.diversion.position } } : {}),
    } } : {}),
    ...(state.surveyArea ? { surveyPoint: state.surveyArea.point } : {}),
    ...(state.draft ? { mode: state.mode, draft: state.draft, freeCalculated: Boolean(state.freeRoute || state.orbitalRoute) } : {}),
  };
}

export function readScenario(data, saved) {
  const o = saved?.options, i = saved?.itinerary;
  const between = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
  const { west, east, south, north } = data.terrainMeta.bounds;
  const pointOK = (p) => p === null || (Number.isFinite(p?.lon) && p.lon >= west && p.lon <= east &&
    Number.isFinite(p.lat) && p.lat >= south && p.lat <= north);
  const routeIds = data.params.plans.map(({ id }) => id).concat((data.site.waterSites ?? []).flatMap(({ id }) => [id, id + '-round']));
  if (saved?.schemaVersion !== 1 || saved.siteId !== data.site.id || saved.modelVersion !== data.params.version ||
      saved.packageVersion !== data.packageVersion || !Object.entries(units).every(([key, value]) => saved.units?.[key] === value) ||
      !['slow', 'normal', 'fast'].includes(saved.paceKey) || !o || !i ||
      !['typical', 'worst', 'storm'].includes(o.weatherScenario) || !['advisory', 'fast', 'dust'].includes(o.returnPolicy) ||
      !(o.dustSol === null || between(o.dustSol, 0, 4000)) ||
      !(o.radiationDay === null || (typeof o.radiationDay === 'string' && /^[0-9]{4}-[0-9]{3}$/.test(o.radiationDay))) ||
      !between(o.limitMin, 60, 480) || !between(o.returnLimitMin, 1, 480) ||
      !data.routes.runs.some(({ resM }) => resM === i.resolutionM) || !between(i.distanceM, 0, 1000000) ||
      !['off', 'auto', 'fast', 'dust'].includes(i.marginView) ||
      !['', 'custom', ...routeIds].includes(i.routeId) || !pointOK(i.pointA) || !pointOK(i.pointB) ||
      (i.routeId === 'custom' && !(i.pointA && i.pointB))) throw new Error('Invalid or incompatible MARS+ scenario');
  const d = saved.draft;
  const worldPointOK = (p) => p === null || (Number.isFinite(p?.lon) && Math.abs(p.lon) <= 180 &&
    Number.isFinite(p?.lat) && Math.abs(p.lat) <= 90);
  const surveyPoint = saved.surveyPoint ?? null;
  const selectedItinerary = saved.selectedItinerary ?? null;
  const stationIds = d?.stationIds ?? [];
  if (d && (!['free','example'].includes(saved.mode) || !worldPointOK(d.landing) || !worldPointOK(d.shelter) || !worldPointOK(d.target) ||
      !['photo','sample'].includes(d.task) || !(d.targetId === null || typeof d.targetId === 'string') ||
      !Array.isArray(stationIds) || stationIds.length > 2 || new Set(stationIds).size !== stationIds.length ||
      stationIds.some((id) => typeof id !== 'string' || id === d.targetId || !data.site.waterSites?.some((site) => site.id === id) &&
        id !== data.site.targetId))) {
    throw new Error('Invalid mission draft');
  }
  if (!worldPointOK(surveyPoint)) throw new Error('Invalid survey area');
  if (selectedItinerary !== null && !itineraryChoices.includes(selectedItinerary)) throw new Error('Invalid itinerary choice');
  const clean = (p) => p && { lon: p.lon, lat: p.lat };
  return {
    mode: saved.mode, draft: d && { landing: clean(d.landing), shelter: clean(d.shelter), target: clean(d.target), targetId: d.targetId, task: d.task,
      ...(d.stationIds ? { stationIds: [...stationIds] } : {}) },
    surveyPoint: clean(surveyPoint), selectedItinerary,
    returnPercent: between(saved.result?.earlyReturn?.percent, 0, 100) ? saved.result.earlyReturn.percent : null,
    freeCalculated: saved.freeCalculated === true,
    options: Object.fromEntries(fields.map((key) => [key, o[key]])), paceKey: saved.paceKey,
    itinerary: { routeId: i.routeId, distanceM: i.distanceM, marginView: i.marginView, resolutionM: i.resolutionM,
      pointA: i.pointA && { lon: i.pointA.lon, lat: i.pointA.lat }, pointB: i.pointB && { lon: i.pointB.lon, lat: i.pointB.lat } },
  };
}
