// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// Composition root: builds adapters, wires use cases, mounts the UI.
import { MISSIONS, SCENARIOS, saveScenario, readScenario } from './application/scenarios.js';
import { createStore } from './application/store.js';
import { createRouteSession, settleRoute } from './application/route-session.js';
import { createMissionService } from './application/use-cases.js';
import { createStaticSiteRepository } from './infrastructure/data/static-site-repository.js';
import { createWorkerRouteSolver } from './infrastructure/routing/worker-route-solver.js';
import { createLeafletMapView } from './infrastructure/map/leaflet-map-view.js';
import { createI18n } from './ui/i18n.js';
import { createMissionPanel } from './ui/panels/mission-panel.js';
import { createRoutePanel } from './ui/panels/route-panel.js';
import { createPlansPanel } from './ui/panels/plans-panel.js';
import { createWeatherPanel, createRadiationPanel } from './ui/panels/conditions-panels.js';
import { createGeologyPanel, createAssumptionsPanel, createSourcesPanel } from './ui/panels/info-panels.js';
import { createSummaryBar } from './ui/panels/summary-bar.js';
import { createWelcome } from './ui/panels/welcome.js';
import { createWebGLGlobe, isWebGL2Supported } from './infrastructure/globe/webgl-globe.js';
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

  // --- GLOBE first (state GLOBE) when WebGL2 is available; "?view=local" opens the EVA map directly ---
  const globeRoot = document.getElementById('globe-view');
  const viewToggle = document.getElementById('view-toggle');
  let globe = null, globeView = null, store = null, openCoverage;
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
      globeView = createGlobeView(globeRoot, { i18n, assetBase: 'assets/globe/', dustMaps, meta, onEnterMission: () => openCoverage?.(), preferFlat: flatDust || !webgl });
      if (webgl) {
        globe = createWebGLGlobe(globeView.canvas, { assetBase: 'assets/globe/', meta, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
        globe.start().then(() => {
          globeView.attach(globe);
          if (openDust && !flatDust) globeView.showDustLayer();
        }).catch((err) => {
          console.error(err);
          globeView.useFlat(); // the dust map still works as a flat Leaflet view
        });
      }
    } catch (err) {
      console.error(err);
      globeRoot.hidden = true; globe = null; globeView = null; loading.hidden = false;
    }
  }

  const repository = createStaticSiteRepository('data/', SITE_ID);
  const service = createMissionService({ repository, solver: createWorkerRouteSolver() });
  let data;
  try {
    data = await service.loadSite();
  } catch (err) {
    console.error(err);
    globeRoot.hidden = true;
    loading.hidden = false;
    loading.textContent = i18n.t('app.loadError');
    return;
  }

  i18n.target = MISSIONS[data.site.id] ?? data.site.name;
  const map = createLeafletMapView(document.getElementById('map'), { data, assetUrl: repository.assetUrl });
  const storageKey = 'marsplus.scenario.' + data.site.id;
  let saved = null;
  try { saved = readScenario(data, JSON.parse(sessionStorage.getItem(storageKey))); } catch { /* First visit or incompatible package. */ }
  const paceKey = saved?.paceKey ?? 'normal';
  const lastItinerary = saved?.itinerary;
  const firstPlan = service.evaluate({ ...service.defaultPlanOptions(), ...saved?.options, paceFactor: data.params.pace[paceKey] });
  const firstOptions = firstPlan.evaluation.options;
  const firstAlert = firstOptions.dustStormAlert || firstOptions.solarEventAlert;
  store = createStore({
    view: globeView ? 'globe' : 'local',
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
  let comparisonSeq = 0;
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
    returnLimit: () => store.get().planOptions.returnLimitMin,
    setOption: (patch) => {
      const previous = store.get();
      const prev = previous.planOptions;
      const next = { ...prev, ...patch };
      const affectsComparison = ['returnLimitMin', 'returnPolicy', 'paceFactor'].some((key) => next[key] !== prev[key]);
      if (affectsComparison) ++comparisonSeq;
      const result = service.evaluate(next);
      store.set({
        ...(affectsComparison ? { comparison: { status: 'idle' } } : {}),
        planOptions: result.evaluation.options, dustInfo: result.dustInfo, solarInfo: result.solarInfo,
        evaluation: result.evaluation, explanation: result.explanation,
        sensitivityView: sensitivityView(store.get().sensitivity.rows, result.evaluation.options),
      });
      followPlanAlerts(prev, result.evaluation.options, previous.evaluation);
    },
    selectMission(id) {
      if (!Object.hasOwn(MISSIONS, id) || id === data.site.id) return;
      const url = new URL(location.href);
      url.searchParams.set('site', id);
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
      store.set({ paceKey: imported.paceKey, officialRes: i.resolutionM, pointA: i.pointA, pointB: i.pointB,
        pick: null, userRoute: null, routeStatus: { kind: 'idle' },
        emergency: { ...previous.emergency, routeId: i.routeId, distanceM: i.distanceM, marginView: i.marginView, result: null } });
      actions.setOption({ ...imported.options, paceFactor: data.params.pace[imported.paceKey] });
      if (i.pointA && i.pointB) computeIfReady();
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
      const routeId = store.get().emergency.routeId || (previousEvaluation.recommended ?? previousEvaluation.closest)?.planId || '';
      actions.setEmergency({ show: true, trigger: 'plan', alerts: now, routeId, marginView: 'auto' });
    } else if (store.get().emergency.trigger === 'plan') actions.setEmergency({ show: false, trigger: null, alerts: now });
  }
  /** Prepares the return plan for the plan in effect (recommended, or the closest one when the EVA is postponed). */
  async function prepareEmergency() {
    const s = store.get();
    if (!s.routingReady || s.routingReady === 'error') return;
    const routeId = s.emergency.routeId || (s.evaluation.recommended ?? s.evaluation.closest)?.planId;
    const customCoords = routeId === 'custom' ? s.userRoute?.coords : undefined;
    const waterId = routeId?.replace(/-round$/, '');
    const isWater = data.site.waterSites?.some(({ id }) => id === waterId);
    const water = isWater ? s.waterSites.find(({ id }) => id === waterId) : null;
    const detour = routeId?.endsWith('-round') ? water?.roundTrip : water?.detour;
    const paceFactor = s.planOptions.paceFactor;
    const resM = s.officialRes;
    const limit = s.planOptions.returnLimitMin;
    const input = [routeId, paceFactor, resM, customCoords, detour?.legs, limit];
    if (preparationInput?.every((value, i) => value === input[i])) {
      if (!s.emergency.result) await refreshEmergencyReturn();
      return;
    }
    preparationInput = input;
    const id = ++preparationSeq;
    ++emergencySeq;
    const ready = routeId && (routeId !== 'custom' || customCoords?.length > 1) && (!isWater || detour);
    store.set((st) => ({ emergency: { ...st.emergency, prepared: null, result: null, farthest: null, rows: null,
      status: ready ? 'preparing' : 'unavailable' } }));
    if (!ready) return;
    try {
      const prepared = await service.prepareContingency(routeId, paceFactor, { resM, customCoords, detour, limit });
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
    i18n, getProfile: (coords) => service.routeProfile(coords), onProbe: (p) => map.showProbe(p), onToggle: () => setTimeout(() => map.invalidate(), 0),
  });
  map.onProfileRoutes((routes) => profileDrawer.setRoutes(routes));
  map.onRouteHover((routeId, p) => profileDrawer.followMap(routeId, p));
  // Optional detours to places with signs of water alteration (recomputed when the plan changes).
  let waterSeq = 0;
  async function refreshWater() {
    const s = store.get();
    if (!s.routingReady || s.routingReady === 'error') return;
    const id = ++waterSeq;
    try {
      const list = await service.waterDetours(s.evaluation);
      if (id !== waterSeq) return;
      store.set({ waterSites: list });
    } catch (err) { console.error(err); }
  }
  map.onClick((p) => {
    const { pick } = store.get();
    if (!pick) return;
    store.set({ [pick === 'A' ? 'pointA' : 'pointB']: p, pick: pick === 'A' && !store.get().pointB ? 'B' : null, userRoute: null, routeStatus: { kind: 'idle' } });
    computeIfReady();
  });

  // --- panels: the answer first (GO / NO-GO), then mission, plans, own route and details ---
  const sidebar = document.getElementById('sidebar');
  const ctx = { i18n, data, store, actions, gravity: service.gravityFacts(), radiationReplay: service.radiationReplay() };
  const summaryEl = document.createElement('div');
  sidebar.append(summaryEl);
  const panels = [createSummaryBar(summaryEl, ctx)];
  // What the crew acts on stays open; background and reference details start folded (less to read at once).
  // Rover photos now open from the Issole point on the map.
  const sections = [['mission', createMissionPanel], ['plans', createPlansPanel], ['emergency', createContingencyPanel], ['route', createRoutePanel]];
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
    map.setLabels(i18n.html);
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
  };

  // --- view switching: GLOBE <-> LOCAL (EVA map) ---
  viewToggle.hidden = !globeView && !openLocal;
  viewToggle.addEventListener('click', () => {
    if (openLocal) {
      const url = new URL(location.href);
      url.searchParams.delete('view');
      url.searchParams.set('lang', i18n.lang);
      location.assign(url);
      return;
    }
    store.set((s) => ({ view: s.view === 'globe' ? 'local' : 'globe' }));
  });
  function applyView(view) {
    const onGlobe = view === 'globe' && Boolean(globeView);
    globeRoot.hidden = !onGlobe;
    if (globe) (onGlobe ? globe.resume() : globe.pause());
    document.getElementById('subtitle').textContent = i18n.t(onGlobe ? 'app.globeSubtitle' : 'app.subtitle');
    viewToggle.textContent = i18n.t(onGlobe ? 'app.toMap' : 'app.toGlobe');
    viewToggle.setAttribute('aria-pressed', String(onGlobe));
    if (!onGlobe) map.invalidate();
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
    map.showEmergencyReturn((e.show || e.marginView !== 'off') && e.result && {
      position: e.result.position, coords: e.result.choice?.coords, policy: e.result.choice?.policy, alt: e.result.alt,
      itinerary: e.marginView === 'off'
        ? e.prepared.timeline.segments.filter(({ kind }) => kind === 'walk') : [],
      label: i18n.t('emergency.crewHere'),
    });
  }

  let last = {};
  store.subscribe((s) => {
    if (s.planOptions !== last.planOptions || s.paceKey !== last.paceKey ||
      s.officialRes !== last.officialRes || s.pointA !== last.pointA || s.pointB !== last.pointB ||
      s.emergency.routeId !== last.emergency?.routeId || s.emergency.distanceM !== last.emergency?.distanceM ||
      s.emergency.marginView !== last.emergency?.marginView) {
      try { sessionStorage.setItem(storageKey, JSON.stringify(saveScenario(data, s))); } catch { /* Browser storage unavailable. */ }
    }
    if (s.view !== last.view) { applyView(s.view); if (s.view === 'globe') globeView?.focus(); }
    panels.forEach((p) => p.update(s));
    if (s.officialRes !== last.officialRes) map.showOfficial(s.officialRes);
    if (s.pointA !== last.pointA) map.setPoint('A', s.pointA);
    if (s.pointB !== last.pointB) map.setPoint('B', s.pointB);
    if (s.userRoute !== last.userRoute) map.showUserRoute(s.userRoute?.coords ?? null);
    if (s.waterSites !== last.waterSites) map.setWaterSites(s.waterSites);
    if (s.comparison !== last.comparison) map.showAlternatives(s.comparison.visible ? s.comparison.result?.rows : null);
    if (s.emergency.prepared !== last.emergency?.prepared || s.emergency.marginView !== last.emergency?.marginView ||
        s.emergency.alerts.dust !== last.emergency?.alerts.dust) renderReturnMargin(s.emergency);
    if (s.emergency.result !== last.emergency?.result || s.emergency.show !== last.emergency?.show ||
        s.emergency.marginView !== last.emergency?.marginView) {
      renderEmergency(s.emergency);
    }
    if (s.evaluation !== last.evaluation || s.routingReady !== last.routingReady) refreshWater();
    if (s.evaluation !== last.evaluation || s.routingReady !== last.routingReady || s.officialRes !== last.officialRes ||
        s.userRoute !== last.userRoute || s.waterSites !== last.waterSites || s.emergency.routeId !== last.emergency?.routeId) queueMicrotask(prepareEmergency);
    map.setPickCursor(Boolean(s.pick));
    last = s;
  });
  document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
    i18n.setLang(b.dataset.lang);
    try { localStorage.setItem('marsplus.lang', b.dataset.lang); } catch { /* ignore */ }
  }));
  i18n.onChange(buildAll);

  openCoverage = () => {
    if (store.get().view !== 'globe') return;
    store.set({ view: 'local' });
    map.showPilotCoverage();
    document.getElementById('map').focus({ preventScroll: true });
  };
  globeView?.setCoverage(data.terrainMeta.bounds);
  buildAll();
  map.showOfficial(store.get().officialRes);
  last = store.get();
  map.setPoint('A', last.pointA);
  map.setPoint('B', last.pointB);
  if (last.pointA && last.pointB) computeIfReady();
  loading.remove();
  if (store.get().view === 'local' && welcome.shouldShowOnLoad()) welcome.open();
  service.whenRoutingReady().then(() => store.set({ routingReady: true })).catch((err) => { console.error(err); store.set({ routingReady: 'error' }); });
  service.preparePlanMargins().then(() => actions.setOption({})).catch((err) => console.error(err));
  service.traverseValidation().then((v) => store.set({ traverseValidation: v })).catch((err) => console.error(err));
  window.MARSPLUS = { store, service, map, globe }; // debugging aid for the team (map.setTrekUrlForTest simulates an outage)
}

main();
