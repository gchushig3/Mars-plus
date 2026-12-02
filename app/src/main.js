// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// Composition root: builds adapters, wires use cases, mounts the UI.
import { MISSIONS, SCENARIOS, newMissionDraft, saveScenario, readScenario } from './application/scenarios.js';
import { createStore } from './application/store.js';
import { createRouteSession, settleRoute } from './application/route-session.js';
import { createMissionService } from './application/use-cases.js';
import { atlasValueAt, readAtlasSamples } from './infrastructure/data/atlas-samples.js';
import { createStaticSiteRepository } from './infrastructure/data/static-site-repository.js';
import { createOrbitalPlanner } from './infrastructure/routing/orbital-route-planner.js';
import { inBounds, wrapMarsLongitude } from './domain/routing/mars-route.js';
import { createWorkerRouteSolver } from './infrastructure/routing/worker-route-solver.js';
import { createLeafletMapView } from './infrastructure/map/leaflet-map-view.js';
import { createI18n } from './ui/i18n.js';
import { createAtlasPanel } from './ui/panels/atlas-panel.js';
import { createFreeMissionPanel } from './ui/panels/free-mission-panel.js';
import { createMissionPanel } from './ui/panels/mission-panel.js';
import { createRoutePanel } from './ui/panels/route-panel.js';
import { createPlansPanel } from './ui/panels/plans-panel.js';
import { createWeatherPanel, createRadiationPanel } from './ui/panels/conditions-panels.js';
import { createGeologyPanel, createAssumptionsPanel, createSourcesPanel } from './ui/panels/info-panels.js';
import { createSummaryBar } from './ui/panels/summary-bar.js';
import { createWelcome } from './ui/panels/welcome.js';
import { geologicUnitAt, createWebGLGlobe, isWebGL2Supported } from './infrastructure/globe/webgl-globe.js';
import { createGlobeView } from './ui/views/globe-view.js';
import { createDustMaps } from './application/dust-maps.js';
import { createContingencyPanel } from './ui/panels/contingency-panel.js';
import { createGravityPanel } from './ui/panels/gravity-panel.js';
import { createProfileDrawer } from './ui/views/profile-drawer.js';
import { headingDeg } from './domain/contingency/contingency.js';
import { fetchDustCatalog, fetchGzipBytes, productSpec } from './infrastructure/dust/load-dust.js';
import { createDustFlatMap } from './infrastructure/map/dust-flat-map.js';

const request = new URLSearchParams(location.search);
const requestedSite = request.get('site');
const SITE_ID = Object.hasOwn(MISSIONS, requestedSite) ? requestedSite : 'jezero-issole';

function initialLang() {
  const requested = new URLSearchParams(location.search).get('lang');
  if (requested === 'en' || requested === 'es') return requested;
  try { const saved = localStorage.getItem('marsplus.lang'); if (saved === 'en' || saved === 'es') return saved; } catch { /* storage unavailable */ }
  return (navigator.language || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
}

async function main() {
  const loading = document.getElementById('loading');
  const [en, es] = await Promise.all(['en', 'es'].map((l) => fetch(`i18n/${l}.json`).then((r) => r.json())));
  const i18n = createI18n({ en, es }, initialLang());
  document.documentElement.lang = i18n.lang;
  loading.textContent = i18n.t('app.loading');
  const atlasReady = fetch('data/atlas/regions.json').then((r) => r.ok ? r.json() : {}).catch(() => ({}));

  // --- GLOBE first (state GLOBE) when WebGL2 is available; "?view=local" opens the EVA map directly ---
  const globeRoot = document.getElementById('globe-view');
  const viewToggle = document.getElementById('view-toggle');
  let globe = null, globeView = null, store = null, openSurveyArea, probeArea;
  const openLocal = new URLSearchParams(location.search).get('view') === 'local';
  const flatDust = new URLSearchParams(location.search).get('dust') === 'flat';
  const openDust = new URLSearchParams(location.search).get('layer') === 'dust';
  if (!openLocal) {
    try {
      const meta = await fetch('assets/globe/globe.json').then((r) => { if (!r.ok) throw new Error(`globe.json: HTTP ${r.status}`); return r.json(); });
      const webgl = isWebGL2Supported();
      globeRoot.hidden = false;
      loading.hidden = true; // the globe shows its own progress while the EVA data loads underneath
      const dustBase = 'data/dust/';
      const dustMaps = createDustMaps({
        loadCatalog: () => fetchDustCatalog(dustBase),
        loadVolume: (file) => fetchGzipBytes(dustBase + file),
        specOf: productSpec,
        createFlatMap: createDustFlatMap,
      });
      globeView = createGlobeView(globeRoot, { i18n, assetBase: 'assets/globe/', dustMaps, meta,
        onProbe: async point => {
          const [terrain, geology] = await Promise.allSettled([probeArea?.(point), geologicUnitAt(point, 'assets/globe/', meta.geology)]);
          return { ...terrain.value, unit: geology.value };
        }, onOpenArea: (area) => openSurveyArea?.(area), preferFlat: flatDust || !webgl });
      if (webgl && !flatDust) {
        globe = createWebGLGlobe(globeView.canvas, { assetBase: 'assets/globe/', meta, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
        globe.start().then(() => {
          globeView.attach(globe);
          if (openDust && !flatDust) globeView.showDustLayer();
        }).catch((err) => {
          console.error(err);
          globeView.useFlat();
          if (openDust) globeView.showDustLayer();
        });
      } else if (openDust || flatDust) globeView.showDustLayer();
    } catch (err) {
      console.error(err);
      globeRoot.hidden = true; globe = null; globeView = null; loading.hidden = false;
    }
  }

  const repository = createStaticSiteRepository('data/', SITE_ID);
  const service = createMissionService({ repository, solver: createWorkerRouteSolver() });
  const makeSurveySite = (key, bounds, evidence = {}) => {
    const [[south, west], [north, east]] = bounds;
    return { key, bounds, center: { lat: (south + north) / 2, lon: (west + east) / 2 }, ...evidence };
  };
  const atlasSites = (regions) => Object.entries(regions).map(([key, { bounds, overviewM, catalog, credit }]) =>
    makeSurveySite(key, bounds, { overviewM, catalog, credit }));
  let data;
  try {
    data = await service.loadSite();
  } catch (err) {
    console.error(err);
    if (globeView) {
      globeView.setSurveySites(atlasSites(await atlasReady), false);
      document.getElementById('subtitle').textContent = i18n.t('app.globeSubtitle');
      return;
    }
    globeRoot.hidden = true;
    loading.hidden = false;
    loading.textContent = i18n.t('app.loadError');
    return;
  }

  const regions = await atlasReady;
  const orbitalPlanner = createOrbitalPlanner(regions, data.params);
  probeArea = orbitalPlanner.surveyPoint;
  const boundsOf = ({ bounds: { south, west, north, east } }) => [[south, west], [north, east]];
  const activeBounds = boundsOf(data.terrainMeta);
  const isDetailed = (p) => inBounds(p, activeBounds);
  const otherId = Object.keys(MISSIONS).find((id) => id !== data.site.id);
  const otherBounds = await createStaticSiteRepository('data/', otherId).loadTerrainMeta().then(boundsOf).catch(() => null);
  const fitsAlternate = (a, b) => Boolean(otherBounds && inBounds(a, otherBounds) && inBounds(b, otherBounds));
  const surveySites = [makeSurveySite('jezero', activeBounds, { overviewM: [2],
    credit: 'USGS/NASA · Mars 2020 HiRISE',
    catalog: 'https://www.jpl.nasa.gov/images/pia24167-jezeros-hazard-map/' }),
    ...atlasSites(regions)];
  const surveySite = (key) => surveySites.find((s) => s.key === key);
  const pointCoverage = (point) => surveySites.find(({ bounds }) => inBounds(point, bounds))?.key ??
    (otherBounds && inBounds(point, otherBounds) ? 'jezero' : null);
  const knownArea = (key) => ({ key, point: surveySite(key).center });
  const areaForPoint = ({ lat, lon }) => {
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon)) return null;
    const point = { lat, lon: wrapMarsLongitude(lon) };
    const match = surveySites.find(({ bounds }) => inBounds(point, bounds));
    return { key: match?.key ?? null, point };
  };
  const transferKey = 'marsplus.pendingRoute.' + data.site.id;
  let pendingRoute = null;
  try {
    pendingRoute = JSON.parse(sessionStorage.getItem(transferKey));
    sessionStorage.removeItem(transferKey);
    if (!isDetailed(pendingRoute?.shelter) || !isDetailed(pendingRoute?.target)) pendingRoute = null;
  } catch { /* Storage is optional. */ }
  const chooseOnMap = (s) => s.mode === 'free' && s.surveyArea && !s.atlasRegion && !['A', 'B'].includes(s.pick) &&
    (s.pick?.startsWith('free:') ? s.pick.slice(5) : !s.draft.shelter ? 'shelter' : !s.draft.target ? 'target' : null);
  const requestedAtlas = request.get('atlas');
  const firstRegion = Object.hasOwn(regions, requestedAtlas) ? requestedAtlas : null;
  i18n.target = MISSIONS[data.site.id] ?? data.site.name;
  const map = createLeafletMapView(document.getElementById('map'), { data, assetUrl: repository.assetUrl, regions });
  const storageKey = 'marsplus.scenario.' + data.site.id;
  let saved = null;
  try { saved = readScenario(data, JSON.parse(sessionStorage.getItem(storageKey))); } catch { /* First visit or incompatible package. */ }
  const paceKey = saved?.paceKey ?? 'normal';
  const lastItinerary = saved?.itinerary;
  const firstPlan = service.evaluate({ ...service.defaultPlanOptions(), ...saved?.options, paceFactor: data.params.pace[paceKey] });
  const firstOptions = firstPlan.evaluation.options;
  const initialMode = request.get('mode') === 'example' ? 'example' : request.get('mode') === 'free' ? 'free' : saved?.mode ?? 'free';
  const restoredPoint = pendingRoute?.shelter ?? saved?.surveyPoint ?? saved?.draft?.shelter ?? saved?.draft?.target;
  const initialArea = restoredPoint ? areaForPoint(restoredPoint) : null;
  const firstAlert = firstOptions.dustStormAlert || firstOptions.solarEventAlert;
  store = createStore({
    view: globeView && !firstRegion ? 'globe' : 'local',
    atlasRegion: firstRegion, atlasLayer: 'relief', atlasGeology: false, atlasProbe: null,
    mode: initialMode, draft: pendingRoute ?? saved?.draft ?? newMissionDraft(), freeRoute: null, orbitalRoute: null, freeEvaluation: null,
    worldBase: 'image', surveyArea: initialArea, surveyChoice: null, freeVariants: null,
    freeStatus: 'idle', freeSearch: null, siteCandidates: null,
    officialRes: lastItinerary?.resolutionM ?? data.routes.primaryResM,
    pick: null, pointA: lastItinerary?.pointA ?? null, pointB: lastItinerary?.pointB ?? null,
    routeStatus: { kind: 'idle' }, userRoute: null,
    paceKey, planOptions: firstPlan.evaluation.options, dustInfo: firstPlan.dustInfo, solarInfo: firstPlan.solarInfo, waterSites: [],
    evaluation: firstPlan.evaluation, explanation: firstPlan.explanation,
    comparison: { status: 'idle' },
    sensitivity: { status: 'idle', rows: null }, sensitivityView: null, traverseValidation: null, routingReady: false,
    emergency: { status: 'idle', show: firstAlert, trigger: firstAlert ? 'plan' : null,
      alerts: { sep: firstOptions.solarEventAlert, dust: firstOptions.dustStormAlert, solarRateUGyH: firstOptions.solarRateUGyH },
      routeId: lastItinerary?.routeId ?? '', distanceM: lastItinerary?.distanceM ?? 0, marginView: lastItinerary?.marginView ?? 'off',
      prepared: null, rows: null, result: null, farthest: null, astronautView: false },
  });

  // Sensitivity rows (leg times per sand factor) -> view with the recommended plan under the current options
  const sensitivityView = (rows, options) => (rows ?? []).filter((r) => r.legs).map((r) => ({
    factor: r.factor, isModel: r.isModel,
    outMin: r.legs.landing_sampling.timeMin, backMin: r.legs.sampling_landing.timeMin,
    rec: service.evaluate(options, r.legs, r.margins).evaluation.recommended,
  }));

  // --- actions (the only place that mutates state) ---
  const routes = createRouteSession();
  async function computeIfReady() {
    const id = routes.begin();
    const { pointA, pointB } = store.get();
    if (!pointA || !pointB) return;
    store.set({ routeStatus: { kind: 'computing' }, userRoute: null });
    const settled = await settleRoute(routes, id, () => service.computeRoute(pointA, pointB));
    if (settled.stale) return;
    if (settled.error) console.error(settled.error);
    store.set({ routeStatus: settled.status, userRoute: settled.userRoute });
  }
  let comparisonSeq = 0, freeSeq = 0, searchSeq = 0;
  function updateDraft(patch) {
    ++freeSeq;
    ++searchSeq;
    ++emergencySeq;
    store.set((s) => ({
      draft: { ...s.draft, ...patch }, pick: null, freeRoute: null, orbitalRoute: null, freeEvaluation: null, freeVariants: null,
      freeSearch: null, freeStatus: 'idle',
      emergency: { ...s.emergency, prepared: null, result: null, distanceM: 0, farthest: null },
    }));
  }
  const actions = {
    pick: (which) => store.set((s) => ({ pick: s.pick === which ? null : which })),
    clear: () => {
      routes.invalidate();
      store.set({ pick: null, pointA: null, pointB: null, userRoute: null, routeStatus: { kind: 'idle' } });
    },
    useMission: () => {
      store.set({ pick: null, pointA: { ...data.site.points.landing }, pointB: { lon: data.stops.sampling.lon, lat: data.stops.sampling.lat }, userRoute: null });
      computeIfReady();
    },
    showAtlas(key) {
      if (key && !Object.hasOwn(regions, key)) return;
      store.set({ atlasRegion: key, atlasProbe: null, view: 'local', pick: null });
    },
    planInAtlas(key) {
      actions.openSurvey({ ...knownArea(key), base: store.get().atlasLayer === 'ortho' ? 'image' : store.get().atlasLayer });
    },
    chooseSurvey(key) {
      const choice = knownArea(key);
      store.set({ surveyChoice: choice });
      map.fitRegion(surveySite(key).bounds);
    },
    confirmSurvey() {
      const { surveyChoice } = store.get();
      if (surveyChoice) actions.openSurvey(surveyChoice);
    },
    openSurvey({ key, point, base, intent }) {
      const area = surveySite(key) ? { key, point } : { ...areaForPoint(point), labelKey: key };
      if (!area.point) return;
      const { surveyArea: previous, worldBase } = store.get();
      const same = previous && ((area.key && previous.key === area.key) ||
        (area.point.lat === previous.point.lat && area.point.lon === previous.point.lon));
      if (!same) updateDraft(newMissionDraft());
      actions.setMode('free');
      store.set({ view: 'local', atlasRegion: null, surveyArea: area, surveyChoice: area, worldBase: base ?? worldBase, pick: null });
      if (area.key) map.fitRegion(surveySite(area.key).bounds);
      else map.focusArea(area.point);
      if (area.key === 'jezero') map.showCandidateIntent(intent);
      document.getElementById('map').focus({ preventScroll: true });
    },
    reviewSurvey() {
      const { surveyArea } = store.get();
      if (globeView) store.set({ view: 'globe', atlasRegion: null, pick: null });
      else {
        store.set({ surveyArea: null, surveyChoice: surveyArea, atlasRegion: null, pick: null });
        map.fitWorld();
      }
    },
    focusPoint(point) { map.focusPoint(point); },
    setWorldBase(key) { store.set({ worldBase: key }); },
    setAtlasLayer: (layer) => store.set({ atlasLayer: layer }),
    setAtlasGeology: (active) => store.set({ atlasGeology: active }),
    setMode(mode) {
      if (store.get().mode === mode) return;
      ++emergencySeq;
      if (mode === 'example') map.fitPilot();
      store.set((s) => ({ mode, pick: null, emergency: { ...s.emergency, routeId: '', distanceM: 0, prepared: null, result: null, farthest: null } }));
    },
    pickFree(kind) {
      store.set({ pick: 'free:' + kind });
      const target = document.getElementById('map');
      target.focus({ preventScroll: true });
      if (matchMedia('(max-width: 900px)').matches) target.scrollIntoView({ block: 'start' });
    },
    setFreePoint(kind, point, id = null) {
      if (!Number.isFinite(point.lat) || Math.abs(point.lat) > 90 || !Number.isFinite(point.lon)) return;
      point = { lat: point.lat, lon: Math.abs(point.lon) < 180 ? point.lon : wrapMarsLongitude(point.lon) };
      if (store.get().mode !== 'free') actions.setMode('free');
      updateDraft(kind === 'target' ? { target: point, targetId: id, task: 'photo',
        stationIds: (store.get().draft.stationIds ?? []).filter((stationId) => stationId !== id) } : { [kind]: point });
    },
    setFreeTask: (task) => updateDraft({ task }),
    toggleScienceStation(id) {
      const draft = store.get().draft;
      const ids = draft.stationIds ?? [];
      if (ids.includes(id)) updateDraft({ stationIds: ids.filter((selected) => selected !== id) });
      else if (ids.length < 2 && draft.targetId !== id) updateDraft({ stationIds: [...ids, id] });
    },
    selectFreeVariant(key) {
      const variant = store.get().freeVariants?.find((row) => row.key === key && !row.route.code);
      if (!variant) return;
      ++emergencySeq;
      store.set((s) => ({ freeRoute: variant.route, freeEvaluation: service.evaluateFreeMission(variant.route, s.planOptions),
        emergency: { ...s.emergency, prepared: null, result: null, distanceM: 0, farthest: null } }));
      actions.fitFreeResult();
    },
    chooseScienceTarget(id) {
      const target = service.scienceTargets().find((item) => item.id === id);
      if (target) {
        actions.setFreePoint('target', { lon: target.lon, lat: target.lat }, id);
        map.focusPoint(target);
      }
    },
    clearFree: () => updateDraft(newMissionDraft()),
    loadDemo(withStations = false) {
      if (store.get().surveyArea?.key !== 'jezero') actions.openSurvey(knownArea('jezero'));
      const target = service.scienceTargets()[0];
      updateDraft({ ...newMissionDraft(), shelter: data.site.points.landing,
        target: { lon: target.lon, lat: target.lat }, targetId: target.id,
        stationIds: withStations && data.site.id === 'jezero-issole' ? ['sid', 'rochette'] : [] });
      map.fitPilot();
      actions.runFree();
    },
    compareOrbitalReturn(percent) {
      const { orbitalRoute } = store.get();
      if (!orbitalRoute?.returnFrom) return;
      const diversion = orbitalRoute.returnFrom(percent / 100);
      store.set({ orbitalRoute: { ...orbitalRoute, diversion, returnPercent: percent } });
    },
    fitFreeResult() {
      const { orbitalRoute, freeRoute } = store.get();
      map.fitRoute(orbitalRoute ? orbitalRoute.coords.concat(orbitalRoute.back?.coords ?? [], orbitalRoute.diversion?.coords ?? []) : freeRoute?.out?.coords);
      if (matchMedia('(max-width: 900px)').matches) document.getElementById('map').scrollIntoView({ block: 'start' });
    },
    showWorstReturn(policy, worst) {
      if (!worst || !Number.isFinite(worst.lon) || !Number.isFinite(worst.lat)) return;
      map.showProbe(worst);
      actions.setEmergency({ marginView: policy, distanceM: Math.round(worst.distanceM) });
      document.getElementById('panel-emergency').scrollIntoView({ block: 'start' });
    },
    async runFree(preferredVariant = null, returnPercent = null) {
      const { draft } = store.get();
      if (!draft.shelter || !draft.target) return;
      const seq = ++freeSeq;
      const multiple = Boolean(draft.stationIds?.length);
      store.set({ freeStatus: 'running', pick: null, orbitalRoute: null, freeRoute: null, freeEvaluation: null, freeVariants: null });
      try {
        if (!isDetailed(draft.shelter) || !isDetailed(draft.target)) {
          if (multiple) { store.set({ freeStatus: 'stationExtent' }); return; }
          if (fitsAlternate(draft.shelter, draft.target)) {
            let canTransfer = false;
            try {
              sessionStorage.setItem('marsplus.pendingRoute.' + otherId,
                JSON.stringify({ ...draft, targetId: null, task: 'photo' }));
              canTransfer = true;
            } catch { /* Keep the current draft and use orbital terrain if storage is unavailable. */ }
            if (canTransfer) {
              actions.selectMission(otherId, 'free');
              return;
            }
          }
          const orbitalRoute = await orbitalPlanner.plan(draft.shelter, draft.target);
          if (seq === freeSeq) {
            if (returnPercent !== null && orbitalRoute.returnFrom) {
              orbitalRoute.diversion = orbitalRoute.returnFrom(returnPercent / 100);
              orbitalRoute.returnPercent = returnPercent;
            }
            store.set({ freeStatus: 'orbital', orbitalRoute });
            if (store.get().mode === 'free' && !store.get().atlasRegion) map.fitRoute(orbitalRoute.coords.concat(orbitalRoute.back?.coords ?? []));
          }
          return;
        }
        let variants = null;
        let result = await service.planFreeMission(draft);
        if (multiple && seq === freeSeq) {
          const primaryFirst = await service.planFreeMission(draft, true);
          if (seq !== freeSeq) return;
          const direct = await service.planFreeMission({ ...draft, stationIds: [] });
          variants = [{ key: 'extraFirst', route: result }, { key: 'primaryFirst', route: primaryFirst }, { key: 'direct', route: direct }];
          const evaluated = variants.filter(({ route }) => !route.code).map((variant) => ({
            ...variant, evaluation: service.evaluateFreeMission(variant.route, store.get().planOptions).evaluation,
          }));
          evaluated.sort((a, b) => Number(Boolean(b.evaluation.recommended)) - Number(Boolean(a.evaluation.recommended)) ||
            b.route.stations.length - a.route.stations.length ||
            (a.evaluation.recommended?.totalMin ?? Infinity) - (b.evaluation.recommended?.totalMin ?? Infinity));
          if (evaluated.length) result = (evaluated.find(({ key }) => key === preferredVariant) ?? evaluated[0]).route;
        }
        if (seq !== freeSeq) return;
        if (result.code) {
          store.set({ freeRoute: null, freeStatus: result.code, freeVariants: variants });
          return;
        }
        const evaluation = service.evaluateFreeMission(result, store.get().planOptions);
        store.set({ freeStatus: 'ready', freeRoute: result, freeEvaluation: evaluation, freeVariants: variants });
        if (store.get().mode === 'free' && !store.get().atlasRegion) map.fitRoute(result.out.coords);
      } catch (error) {
        console.error(error);
        if (seq === freeSeq) store.set({ freeRoute: null, freeStatus: 'error' });
      }
    },
    async findScience() {
      const { draft, planOptions } = store.get();
      if (!draft.shelter) return;
      const seq = ++searchSeq;
      store.set({ freeSearch: { status: 'running' } });
      try {
        const rows = await service.exploreFrom(draft.shelter, planOptions);
        if (seq === searchSeq) store.set({ freeSearch: { status: 'ready', rows } });
      } catch (error) {
        console.error(error);
        if (seq === searchSeq) store.set({ freeSearch: { status: 'error' } });
      }
    },
    returnLimit: () => store.get().planOptions.returnLimitMin,
    setOption: (patch) => {
      const previous = store.get();
      const prev = previous.planOptions;
      const next = { ...prev, ...patch };
      const affectsComparison = ['returnLimitMin', 'returnPolicy', 'paceFactor'].some((key) => next[key] !== prev[key]);
      if (affectsComparison) ++comparisonSeq;
      const result = service.evaluate(next);
      ++searchSeq;
      store.set({
        freeSearch: null,
        freeEvaluation: previous.freeRoute ? service.evaluateFreeMission(previous.freeRoute, result.evaluation.options) : null,
        ...(affectsComparison ? { comparison: { status: 'idle' } } : {}),
        planOptions: result.evaluation.options, dustInfo: result.dustInfo, solarInfo: result.solarInfo,
        evaluation: result.evaluation, explanation: result.explanation,
        sensitivityView: sensitivityView(store.get().sensitivity.rows, result.evaluation.options),
      });
      followPlanAlerts(prev, result.evaluation.options, previous.evaluation);
    },
    selectMission(id, mode = 'example') {
      if (!Object.hasOwn(MISSIONS, id) || id === data.site.id) return;
      const url = new URL(location.href);
      url.searchParams.set('site', id);
      url.searchParams.set('mode', mode);
      url.searchParams.set('view', 'local');
      url.searchParams.set('lang', i18n.lang);
      location.assign(url);
    },
    selectScenario: (key) => { if (Object.hasOwn(SCENARIOS, key)) actions.setOption(SCENARIOS[key]); },
    exportScenario: () => saveScenario(data, store.get()),
    importScenario(raw) {
      const previous = store.get();
      const imported = readScenario(data, raw);
      const i = imported.itinerary;
      routes.invalidate();
      updateDraft(imported.draft ?? newMissionDraft());
      const origin = imported.surveyPoint ?? imported.draft?.shelter ?? imported.draft?.target;
      store.set({ mode: imported.mode ?? 'example', ...(origin ? { surveyArea: areaForPoint(origin) } : {}),
        paceKey: imported.paceKey, officialRes: i.resolutionM, pointA: i.pointA, pointB: i.pointB,
        pick: null, userRoute: null, routeStatus: { kind: 'idle' },
        emergency: { ...previous.emergency, routeId: i.routeId, distanceM: i.distanceM, marginView: i.marginView, result: null } });
      actions.setOption({ ...imported.options, paceFactor: data.params.pace[imported.paceKey] });
      if (i.pointA && i.pointB) computeIfReady();
      if (imported.freeCalculated && imported.mode === 'free') actions.runFree(imported.selectedItinerary, imported.returnPercent);
      refreshEmergencyReturn();
    },
    showAlternatives: (visible) => store.set((s) => ({ comparison: { ...s.comparison, visible } })),
    runComparison: async () => {
      const options = store.get().planOptions;
      const seq = ++comparisonSeq;
      store.set({ comparison: { status: 'running' } });
      try {
        const result = await service.compareRoutes(options);
        if (seq === comparisonSeq) store.set({ comparison: { status: 'ready', result } });
      } catch (error) {
        console.error(error);
        if (seq === comparisonSeq) store.set({ comparison: { status: 'error' } });
      }
    },
    runSensitivity: async () => {
      if (store.get().sensitivity.status === 'running') return;
      store.set({ sensitivity: { status: 'running', rows: null }, sensitivityView: null });
      try {
        const rows = await service.sandSensitivity();
        store.set({ sensitivity: { status: 'done', rows }, sensitivityView: sensitivityView(rows, store.get().planOptions) });
      } catch (err) {
        console.error(err);
        store.set({ sensitivity: { status: 'error', rows: null } });
      }
    },
    setPace: (key) => {
      store.set({ paceKey: key });
      actions.setOption({ paceFactor: data.params.pace[key] });
    },
    evaluateReturnExercise: (prepared, input, alerts) => service.exerciseReturn(prepared, input, alerts),
    showExerciseRoute(result) {
      store.set(s => ({ emergency: { ...s.emergency, exerciseRoute: result } }));
    },
    fitExerciseRoute() {
      map.fitRoute(store.get().emergency.exerciseRoute?.choice?.coords);
      document.getElementById('map').scrollIntoView({ block: 'nearest' });
    },
    /** Emergency return: alert conditions, itinerary and distance walked. */
    setEmergency(patch) {
      const prev = store.get().emergency;
      const next = { ...prev, ...patch, alerts: { ...prev.alerts, ...(patch.alerts ?? {}) } };
      if (patch.alerts && !next.alerts.sep && !next.alerts.dust) {
        next.show = false;
        next.astronautView = false;
      }
      const routeChanged = next.routeId !== prev.routeId;
      if (routeChanged && patch.trigger !== 'plan') next.distanceM = 0;
      const recalculate = routeChanged || 'distanceM' in patch || 'alerts' in patch ||
        next.show !== prev.show || next.marginView !== prev.marginView;
      if (recalculate) {
        next.result = null;
        next.farthest = null;
        ++emergencySeq;
      }
      store.set({ emergency: next });
      if (recalculate && !routeChanged) refreshEmergencyReturn();
    },
  };
  let emergencySeq = 0, preparationSeq = 0, preparationInput;
  async function refreshEmergencyReturn() {
    const e = store.get().emergency;
    if (!e.prepared || (!e.show && e.marginView === 'off')) return;
    const alerts = e.show ? e.alerts : { dust: e.marginView === 'dust', sep: false };
    const id = ++emergencySeq;
    try {
      const result = await service.emergencyReturn(e.prepared, e.distanceM, alerts);
      if (id !== emergencySeq) return;
      const heading = result.choice && !result.choice.noRoute ? headingDeg(result.choice.coords) : null;
      const farthest = service.farthestFromHabitat(e.prepared, alerts);
      store.set((s) => ({ emergency: { ...s.emergency, status: 'ready', result: { ...result, heading }, farthest } }));
    } catch (err) {
      if (id !== emergencySeq) return;
      console.error(err);
      store.set((s) => ({ emergency: { ...s.emergency, status: 'error' } }));
    }
  }
  /**
   * A dust-storm or solar-event alert switched on in the plan proposes the way back to the habitat at once
   * (same alerts, route drawn on the map). Switching every alert off hides it again if the plan had shown it.
   */
  function followPlanAlerts(prev, next, previousEvaluation) {
    const was = { dust: Boolean(prev.dustStormAlert), sep: Boolean(prev.solarEventAlert) };
    const now = { dust: Boolean(next.dustStormAlert), sep: Boolean(next.solarEventAlert), solarRateUGyH: next.solarRateUGyH };
    if (was.dust === now.dust && was.sep === now.sep && prev.solarRateUGyH === now.solarRateUGyH) return;
    if (now.dust || now.sep) {
      const routeId = store.get().mode === 'free' ? '' : store.get().emergency.routeId || (previousEvaluation.recommended ?? previousEvaluation.closest)?.planId || '';
      actions.setEmergency({ show: true, trigger: 'plan', alerts: now, routeId, marginView: 'auto' });
    } else if (store.get().emergency.trigger === 'plan') actions.setEmergency({ show: false, trigger: null, alerts: now });
  }
  /** Prepares the return plan for the plan in effect (recommended, or the closest one when the EVA is postponed). */
  async function prepareEmergency() {
    const s = store.get();
    if (!s.routingReady || s.routingReady === 'error') return;
    const free = s.mode === 'free';
    const routeId = free ? 'free' : s.emergency.routeId || (s.evaluation.recommended ?? s.evaluation.closest)?.planId;
    const customCoords = routeId === 'custom' ? s.userRoute?.coords : undefined;
    const waterId = routeId?.replace(/-round$/, '');
    const isWater = data.site.waterSites?.some(({ id }) => id === waterId);
    const water = isWater ? s.waterSites.find(({ id }) => id === waterId) : null;
    const home = free ? s.freeRoute?.shelter : null;
    const detour = free ? (s.freeRoute && { legs: s.freeRoute.shapes, itinerary: s.freeRoute.itinerary, params: s.freeRoute.params }) :
      routeId?.endsWith('-round') ? water?.roundTrip : water?.detour;
    const paceFactor = s.planOptions.paceFactor;
    const resM = s.officialRes;
    const limit = s.planOptions.returnLimitMin;
    const input = [routeId, paceFactor, resM, customCoords, detour?.legs, limit, home];
    if (preparationInput?.every((value, i) => value === input[i])) {
      if (!s.emergency.result) await refreshEmergencyReturn();
      return;
    }
    preparationInput = input;
    const id = ++preparationSeq;
    ++emergencySeq;
    const ready = routeId && (!free || detour) && (routeId !== 'custom' || customCoords?.length > 1) && (!isWater || detour);
    store.set((st) => ({ emergency: { ...st.emergency, prepared: null, result: null, exerciseRoute: null, farthest: null, rows: null,
      status: ready ? 'preparing' : 'unavailable' } }));
    if (!ready) return;
    try {
      const prepared = await service.prepareContingency(routeId, paceFactor, { resM, customCoords, detour, limit, home });
      if (id !== preparationSeq) return;
      if (!prepared.timeline) {
        store.set((st) => ({ emergency: { ...st.emergency, status: prepared.status } }));
        return;
      }
      store.set((st) => ({ emergency: { ...st.emergency, status: 'ready', prepared,
        distanceM: Math.min(st.emergency.distanceM, Math.ceil(prepared.timeline.distanceM)), rows: service.checkpointTable(prepared) } }));
      await refreshEmergencyReturn();
    } catch (err) {
      if (id !== preparationSeq) return;
      console.error(err);
      preparationInput = null;
      store.set((st) => ({ emergency: { ...st.emergency, status: 'error' } }));
    }
  }
  // Elevation profile under the map, its red point shared with the map.
  const profileDrawer = createProfileDrawer(document.getElementById('map-wrap'), {
    i18n, getProfile: (coords, orbital) => service.routeProfile(coords, orbital), onProbe: (p) => map.showProbe(p), onToggle: () => setTimeout(() => map.invalidate(), 0),
  });
  map.onProfileRoutes((routes) => profileDrawer.setRoutes(routes));
  map.onRouteHover((routeId, p) => profileDrawer.followMap(routeId, p));
  // Optional detours to places with signs of water alteration (recomputed when the plan changes).
  let waterSeq = 0;
  async function refreshWater() {
    const s = store.get();
    if (s.mode !== 'example' || !s.routingReady || s.routingReady === 'error') return;
    const id = ++waterSeq;
    try {
      const list = await service.waterDetours(s.evaluation);
      if (id !== waterSeq) return;
      store.set({ waterSites: list });
    } catch (err) { console.error(err); }
  }
  let probeSeq = 0;
  const atlasCache = new Map();
  async function inspectAtlas(key, point) {
    const seq = ++probeSeq;
    const entry = regions[key];
    const current = () => seq === probeSeq && store.get().atlasRegion === key;
    store.set({ atlasProbe: { point, status: 'loading' } });
    try {
      if (!atlasCache.has(key)) atlasCache.set(key, readAtlasSamples(entry).catch((error) => { atlasCache.delete(key); throw error; }));
      const data = await atlasCache.get(key);
      if (current()) store.set({ atlasProbe: { point, status: 'ready', value: atlasValueAt(entry, data, point) } });
    } catch (error) {
      console.error(error);
      if (current()) store.set({ atlasProbe: { point, status: 'error' } });
    }
  }
  map.onClick((p) => {
    const s = store.get();
    const { pick, atlasRegion } = s;
    if (atlasRegion) { inspectAtlas(atlasRegion, p); return; }
    if (s.mode === 'free' && !s.surveyArea) {
      const choice = areaForPoint(p);
      if (choice) store.set({ surveyChoice: choice });
      return;
    }
    const kind = chooseOnMap(s);
    if (kind) { actions.setFreePoint(kind, p); return; }
    if (!pick) return;
    store.set({ [pick === 'A' ? 'pointA' : 'pointB']: p, pick: pick === 'A' && !store.get().pointB ? 'B' : null, userRoute: null, routeStatus: { kind: 'idle' } });
    computeIfReady();
  });

  // --- panels: the answer first (GO / NO-GO), then mission, plans, own route and details ---
  const sidebar = document.getElementById('sidebar');
  const ctx = { i18n, data, store, actions, surveySites, regions, isDetailed, fitsAlternate, pointCoverage, scienceTargets: service.scienceTargets(),
    evaluateVariant: (route, options) => service.evaluateFreeMission(route, options).evaluation,
    geologyAt: service.geologyAt, gravity: service.gravityFacts(), radiationReplay: service.radiationReplay() };
  const summaryEl = document.createElement('div');
  sidebar.append(summaryEl);
  const panels = [createSummaryBar(summaryEl, ctx)];
  // What the crew acts on stays open; background and reference details start folded (less to read at once).
  // Rover photos now open from the Issole point on the map.
  const sections = [['atlas', createAtlasPanel], ['free', createFreeMissionPanel], ['mission', createMissionPanel], ['plans', createPlansPanel], ['emergency', createContingencyPanel], ['route', createRoutePanel]];
  const folded = [['weather', createWeatherPanel], ['radiation', createRadiationPanel], ['geology', createGeologyPanel], ['gravity', createGravityPanel], ['assumptions', createAssumptionsPanel], ['sources', createSourcesPanel]];
  for (const [id, factory] of sections) {
    const el = document.createElement('section'); el.className = 'section'; el.id = `panel-${id}`; sidebar.append(el); panels.push(factory(el, ctx));
  }
  const foldTitles = [];
  for (const [id, factory] of folded) {
    const box = document.createElement('details'); box.className = 'section fold'; box.id = `panel-${id}`;
    const title = document.createElement('summary'); box.append(title); foldTitles.push([title, `${id}.title`]);
    const el = document.createElement('div'); el.className = 'fold-body'; box.append(el);
    sidebar.append(box); panels.push(factory(el, ctx));
  }

  const welcome = createWelcome(document.getElementById('welcome'), { i18n });
  const helpBtn = document.getElementById('help');
  helpBtn.addEventListener('click', () => welcome.open(helpBtn));

  const buildAll = () => {
    const { t } = i18n;
    document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === i18n.lang)));
    helpBtn.setAttribute('aria-label', t('welcome.help')); helpBtn.title = t('welcome.help');
    document.getElementById('skip').textContent = t('app.skip');
    const atlasToggle = document.getElementById('atlas-toggle');
    atlasToggle.textContent = 'Atlas';
    atlasToggle.setAttribute('aria-label', t('atlas.title'));
    atlasToggle.title = t('atlas.title');
    map.setLabels(i18n.html);
    map.setSurveySites(surveySites, actions.chooseSurvey, i18n.t);
    renderReturnMargin(store.get().emergency);
    renderEmergency(store.get().emergency);
    map.setWaterSites(store.get().waterSites);
    profileDrawer.build();
    foldTitles.forEach(([el, key]) => { el.textContent = t(key); });
    panels.forEach((p) => p.build(store.get()));
    panels.forEach((p) => p.update(store.get()));
    welcome.rerender();
    globeView?.setTexts();
    applyView(store.get().view);
    reflectPlanning(store.get());
  };

  // --- view switching: GLOBE <-> LOCAL (EVA map) ---
  const atlasToggle = document.getElementById('atlas-toggle');
  atlasToggle.hidden = !Object.keys(regions).length;
  atlasToggle.addEventListener('click', () => actions.showAtlas(store.get().atlasRegion ? null : Object.keys(regions)[0]));
  function applyAtlas(state) {
    const key = state.atlasRegion;
    sidebar.classList.toggle('atlas-active', Boolean(key));
    document.getElementById('map-wrap').classList.toggle('atlas-active', Boolean(key));
    atlasToggle.setAttribute('aria-pressed', String(Boolean(key)));
    map.showAtlas(regions[key], state.atlasLayer, state.atlasGeology);
  }
  viewToggle.hidden = !globeView && !openLocal;
  viewToggle.addEventListener('click', () => {
    if (openLocal) {
      const url = new URL(location.href);
      url.searchParams.delete('view');
      url.searchParams.delete('atlas');
      url.searchParams.set('lang', i18n.lang);
      location.assign(url);
      return;
    }
    const s = store.get();
    if (s.view === 'globe') {
      store.set({ view: 'local', atlasRegion: null, worldBase: globeView.mapBase });
      if (!s.surveyArea) map.fitWorld();
    } else actions.reviewSurvey();
  });
  let shownMap = false;
  function applyView(view) {
    const onGlobe = view === 'globe' && Boolean(globeView);
    globeRoot.hidden = !onGlobe;
    if (globe) (onGlobe ? globe.resume() : globe.pause());
    if (onGlobe) globeView.refresh();
    document.getElementById('subtitle').textContent = i18n.t(onGlobe ? 'app.globeSubtitle' : 'app.subtitle');
    viewToggle.textContent = i18n.t(onGlobe ? 'app.toMap' : 'app.toGlobe');
    viewToggle.setAttribute('aria-pressed', String(onGlobe));
    if (!onGlobe) {
      map.invalidate();
      if (!shownMap) {
        shownMap = true;
        const s = store.get();
        if (s.mode === 'example') map.fitPilot();
        else if (s.surveyArea?.key) map.fitRegion(surveySite(s.surveyArea.key).bounds);
        else if (s.surveyArea) map.focusArea(s.surveyArea.point);
        else map.fitWorld();
      }
    }
  }

  function renderReturnMargin(e) {
    const policy = e.marginView === 'dust' || (e.marginView === 'auto' && e.alerts.dust) ? 'dust' : 'fast';
    map.showReturnMargin(e.prepared && e.marginView !== 'off' ? {
      bands: e.prepared.bands[policy], policy, limit: e.prepared.limit,
      itinerary: e.prepared.timeline.segments.filter(({ kind }) => kind === 'walk'),
      onSelect: (distanceM) => {
        actions.setEmergency({ distanceM: Math.round(distanceM) });
        document.getElementById('emergency-position').scrollIntoView({ block: 'nearest' });
      },
    } : null);
  }

  function renderEmergency(e) {
    const result = e.exerciseRoute ?? ((e.show || e.marginView !== 'off') ? e.result : null);
    map.showEmergencyReturn(e.prepared && result && {
      position: result.position, coords: result.choice?.coords, policy: result.choice?.policy, alt: result.alt,
      itinerary: e.marginView === 'off'
        ? e.prepared.timeline.segments.filter(({ kind }) => kind === 'walk') : [],
      label: i18n.t('emergency.crewHere'),
    });
  }

  const mapWrap = document.getElementById('map-wrap');
  const hint = document.createElement('div');
  hint.className = 'planner-map-hint';
  hint.setAttribute('aria-hidden', 'true');
  const quick = document.createElement('button');
  quick.className = 'btn btn-primary planner-map-calculate';
  quick.type = 'button';
  quick.addEventListener('click', () => {
    if (store.get().freeStatus === 'idle') actions.runFree();
    document.querySelector('#panel-free .free-actions')?.scrollIntoView({ block: 'start' });
  });
  mapWrap.append(hint, quick);
  function reflectPlanning(s) {
    const kind = chooseOnMap(s);
    const surveying = s.mode === 'free' && !s.surveyArea && !s.atlasRegion;
    mapWrap.classList.toggle('surveying', surveying);
    map.setPickCursor(Boolean(surveying || kind || s.pick || s.atlasRegion));
    hint.hidden = !(kind || surveying);
    if (kind) hint.textContent = i18n.t(`world.mapPick.${kind}`);
    else if (surveying) hint.textContent = i18n.t('survey.mapHint');
    const pair = s.mode === 'free' && s.surveyArea && !s.atlasRegion && !kind && s.draft.shelter && s.draft.target;
    quick.hidden = !pair;
    quick.disabled = s.freeStatus === 'running';
    quick.textContent = i18n.t(s.freeStatus === 'idle' ? 'world.calculate' :
      s.freeStatus === 'running' ? 'world.calculating' : 'world.result');
    sidebar.classList.toggle('planner-free', s.mode === 'free');
    sidebar.classList.toggle('planner-eva', Boolean(s.freeRoute));
    map.setSurveyMode(surveying, s.mode === 'example' || s.surveyArea?.key === 'jezero', s.surveyChoice?.point,
      !s.atlasRegion && s.mode === 'free' ? surveySite(s.surveyArea?.key)?.bounds : null);
  }

  let last = {};
  map.onBaseChange(actions.setWorldBase);
  store.subscribe((s) => {
    if (s.draft !== last.draft || s.surveyArea !== last.surveyArea || s.mode !== last.mode || s.freeRoute !== last.freeRoute ||
      s.orbitalRoute !== last.orbitalRoute || s.planOptions !== last.planOptions || s.paceKey !== last.paceKey ||
      s.officialRes !== last.officialRes || s.pointA !== last.pointA || s.pointB !== last.pointB ||
      s.emergency.routeId !== last.emergency?.routeId || s.emergency.distanceM !== last.emergency?.distanceM ||
      s.emergency.marginView !== last.emergency?.marginView) {
      try { sessionStorage.setItem(storageKey, JSON.stringify(saveScenario(data, s))); } catch { /* Browser storage unavailable. */ }
    }
    if (s.view !== last.view) { applyView(s.view); if (s.view === 'globe') globeView?.focus(); }
    if (s.atlasProbe !== last.atlasProbe || s.atlasRegion !== last.atlasRegion) {
      map.showAtlasPoint(s.atlasRegion ? s.atlasProbe?.point : null);
    }
    if (s.atlasRegion !== last.atlasRegion || s.atlasLayer !== last.atlasLayer || s.atlasGeology !== last.atlasGeology) applyAtlas(s);
    document.getElementById('panel-mission').hidden = s.mode !== 'example';
    panels.forEach((p) => p.update(s));
    if (s.officialRes !== last.officialRes) map.showOfficial(s.officialRes);
    if (s.mode !== last.mode) map.setExampleVisible(s.mode === 'example');
    if (s.worldBase !== last.worldBase) map.setWorldBase(s.worldBase);
    if (s.mode !== last.mode || s.draft !== last.draft || s.freeRoute !== last.freeRoute || s.orbitalRoute !== last.orbitalRoute) {
      map.showFreeMission(s.mode === 'free' ? s.draft : null, s.mode === 'free' ? s.freeRoute : null,
        s.mode === 'free' ? s.orbitalRoute : null);
    }
    if (s.siteCandidates !== last.siteCandidates) map.setSiteCandidates(s.siteCandidates, actions.setFreePoint);
    if (s.pointA !== last.pointA) map.setPoint('A', s.pointA);
    if (s.pointB !== last.pointB) map.setPoint('B', s.pointB);
    if (s.userRoute !== last.userRoute) map.showUserRoute(s.userRoute?.coords ?? null);
    if (s.waterSites !== last.waterSites) map.setWaterSites(s.waterSites);
    if (s.comparison !== last.comparison) map.showAlternatives(s.comparison.visible ? s.comparison.result?.rows : null);
    if (s.emergency.prepared !== last.emergency?.prepared || s.emergency.marginView !== last.emergency?.marginView ||
        s.emergency.alerts.dust !== last.emergency?.alerts.dust) renderReturnMargin(s.emergency);
    if (s.emergency.exerciseRoute !== last.emergency?.exerciseRoute || s.emergency.result !== last.emergency?.result || s.emergency.show !== last.emergency?.show ||
        s.emergency.marginView !== last.emergency?.marginView) {
      renderEmergency(s.emergency);
    }
    if (s.evaluation !== last.evaluation || s.routingReady !== last.routingReady || s.mode !== last.mode) refreshWater();
    if (s.mode !== last.mode || s.freeRoute !== last.freeRoute || s.evaluation !== last.evaluation || s.routingReady !== last.routingReady || s.officialRes !== last.officialRes ||
        s.userRoute !== last.userRoute || s.waterSites !== last.waterSites || s.emergency.routeId !== last.emergency?.routeId) queueMicrotask(prepareEmergency);
    reflectPlanning(s);
    last = s;
  });
  document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
    i18n.setLang(b.dataset.lang);
    try { localStorage.setItem('marsplus.lang', b.dataset.lang); } catch { /* ignore */ }
  }));
  i18n.onChange(buildAll);

  openSurveyArea = actions.openSurvey;
  globeView?.setSurveySites(surveySites);
  buildAll();
  applyAtlas(store.get());
  document.getElementById('panel-mission').hidden = initialMode !== 'example';
  map.showOfficial(store.get().officialRes);
  map.setExampleVisible(store.get().mode === 'example');
  if (initialMode === 'free') {
    map.showFreeMission(store.get().draft, null);
    if (pendingRoute || saved?.freeCalculated) actions.runFree(pendingRoute ? null : saved.selectedItinerary, pendingRoute ? null : saved.returnPercent);
  }
  service.siteCandidates().then((value) => store.set({ siteCandidates: value })).catch((error) => console.error(error));
  last = store.get();
  map.setPoint('A', last.pointA);
  map.setPoint('B', last.pointB);
  if (last.pointA && last.pointB) computeIfReady();
  loading.remove();
  if (store.get().view === 'local' && request.has('exercise')) {
    const exercise = document.getElementById('return-exercise');
    exercise.open = true;
    requestAnimationFrame(() => exercise.scrollIntoView({ block: 'start' }));
  } else if (store.get().view === 'local' && welcome.shouldShowOnLoad()) welcome.open();
  service.whenRoutingReady().then(() => store.set({ routingReady: true })).catch((err) => { console.error(err); store.set({ routingReady: 'error' }); });
  service.preparePlanMargins().then(() => actions.setOption({})).catch((err) => console.error(err));
  service.traverseValidation().then((v) => store.set({ traverseValidation: v })).catch((err) => console.error(err));
  window.MARSPLUS = { store, service, map, globe }; // debugging aid for the team (map.setTrekUrlForTest simulates an outage)
}

main();
