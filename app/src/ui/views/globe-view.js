// AI-assisted (Claude; dust layer with Cursor, used by Henry). Reviewed by the MARS+ team.
// Compare planetary layers and choose an area before opening the route planner.
// Layout, controls and design follow the MARS+ team's globe proposal; texts come from i18n.
// The renderer (infrastructure/globe) and the dust maps (application/dust-maps.js) are injected
// by main.js — this view never imports domain/ or infrastructure/.
import { h, s, clear } from '../../shared/dom.js';
import { surveyComparison, surveyEvidence } from '../panels/survey-coverage.js';

const LAYER_KEYS = ['viking', 'mola', 'slope', 'geology', 'dust'];

const PLACES = {
  olympus: { lat: 18.65, lon: 226.2, distance: 1.24 },
  valles: { lat: -14.01, lon: 301.41, distance: 1.73 },
  hellas: { lat: -42.43, lon: 70.5, distance: 1.44 },
  gale: { lat: -4.79, lon: 137.4, distance: 1.14 },
  arcadia: { lat: 39.09, lon: 189.8, distance: 1.14 },
  jezero: { lat: 18.44, lon: 77.45, distance: 1.14 },
};
const MAP_BASES = { viking: 'image', mola: 'relief', geology: 'geology', slope: 'slope', dust: 'image' };
const SLOPE_LEGEND = [['< 5°', '#79d5a1'], ['5–<10°', '#efc864'], ['10–<20°', '#f29654'], ['≥ 20°', '#b14941']];

export function createGlobeView(root, { i18n, assetBase, dustMaps, meta, onOpenArea, onProbe, preferFlat = false }) {
  const { t } = i18n;
  let globe = null, activeLayer = 'viking', layerError = null, lastUnit;
  let dustProduct = 'climatology', dustBin = 5, flat = false, flatMap = null, paintRequest = 0;
  let surveySites = [], selection = null, surveyReady = false, layerRequest = 0;
  const siteButtons = [];
  const intents = { landing: 'slope', base: 'mola', science: 'geology', conditions: 'dust' };
  let intent = '', pinned = null;
  const el = {};

  // --- static skeleton (created once; texts refreshed by setTexts) ---
  el.canvas = h('canvas', { class: 'g-canvas', tabindex: '0', 'aria-describedby': 'g-help' });
  el.flat = h('div', { class: 'g-flat', hidden: true });
  el.help = h('p', { id: 'g-help', class: 'sr-only' });
  el.status = h('p', { class: 'g-status', role: 'status' });
  el.center = h('span', { class: 'g-center', 'aria-hidden': 'true' });
  el.coverageShape = s('svg', { class: 'g-coverage-shape', 'aria-hidden': 'true' });
  el.siteMarks = h('div', { class: 'g-site-marks' });
  el.selectionMark = h('span', { class: 'g-selection-mark', hidden: true, 'aria-hidden': 'true' });
  el.surveyTitle = h('h2', { id: 'globe-survey-title' });
  el.surveyGuide = h('p', { class: 'g-survey-guide' });
  el.intent = h('select', { onchange: () => {
    intent = el.intent.value;
    renderIntent();
    if (intent) selectLayer(intents[intent]);
  } });
  el.intentNote = h('p', { class: 'g-intent-note', hidden: true });
  el.intentLink = h('a', { target: '_blank', rel: 'noopener' });
  el.surveyName = h('strong', {});
  el.surveyInfo = h('div', {});
  el.surveyCompare = h('div', {});
  el.pointUnit = h('p', { class: 'g-point-unit', hidden: true });
  el.pointTerrain = h('p', { class: 'g-point-terrain' });
  el.surveySelected = h('div', { class: 'g-survey-selected', 'aria-live': 'polite', hidden: true }, el.surveyName, el.pointTerrain, el.pointUnit, el.surveyInfo);
  el.pin = h('button', { type: 'button', class: 'btn', onclick: () => {
    pinned = pinned ? null : selection;
    renderSelection();
  } });
  el.comparison = h('p', { class: 'g-point-terrain', hidden: true });
  el.surveySelected.append(el.pin, el.comparison);
  el.surveyLens = h('button', { type: 'button', class: 'btn', onclick: () => selectPoint(flat ? flatMap.center() : globe?.camera) });
  el.surveyOpen = h('button', { type: 'button', class: 'btn btn-primary', disabled: true, onclick: openSelected });
  el.surveyAvailability = h('p', { class: 'note', role: 'status', hidden: true });
  el.survey = h('section', { class: 'g-survey', 'aria-labelledby': 'globe-survey-title' },
    el.surveyTitle, el.surveyGuide, el.intent, el.intentNote, el.surveySelected, h('div', { class: 'g-survey-buttons' }, el.surveyLens, el.surveyOpen),
    el.surveyAvailability, el.surveyCompare);
  el.placesToggle = h('button', { type: 'button', class: 'g-round', 'aria-expanded': 'false', 'aria-controls': 'g-places', onclick: () => showPlaces(el.places.hidden) }, h('span', { class: 'g-place-icon', 'aria-hidden': 'true' }));
  el.placesTitle = h('h3', { id: 'g-places-title' });
  el.placeButtons = Object.keys(PLACES).map((key) => h('button', { type: 'button', 'data-place': key, 'aria-pressed': 'false', onclick: () => goToPlace(key) }, h('span', {}), h('small', {})));
  el.places = h('nav', { id: 'g-places', class: 'g-destinations', 'aria-labelledby': 'g-places-title', hidden: true }, el.placesTitle, ...el.placeButtons);
  el.reset = h('button', { type: 'button', class: 'g-round', onclick: () => { showPlaces(false); showLayers(false); selectPoint(null); pinned = null; if (flat) flatMap.reset(); else globe?.reset(); } }, h('span', { class: 'g-globe-icon', 'aria-hidden': 'true' }));
  el.zoomOut = h('button', { type: 'button', onclick: () => (flat ? flatMap : globe)?.zoom(1.39) }, h('span', { class: 'g-zoom-icon', 'aria-hidden': 'true' }));
  el.zoomIn = h('button', { type: 'button', onclick: () => (flat ? flatMap : globe)?.zoom(0.72) }, h('span', { class: 'g-zoom-icon plus', 'aria-hidden': 'true' }));
  el.controls = h('div', { class: 'g-controls', role: 'group' }, h('div', { class: 'g-place-switcher' }, el.placesToggle, el.places), el.reset, h('div', { class: 'g-zoom', role: 'group' }, el.zoomOut, el.zoomIn));
  el.legendTitle = h('h3', {});
  el.legendDesc = h('p', { role: 'status' });
  el.legendBody = h('div', {});
  el.legend = h('section', { class: 'g-legend' }, el.legendTitle, el.legendDesc, el.legendBody);
  el.layersToggle = h('button', { type: 'button', class: 'g-layer-toggle', 'aria-expanded': 'false', 'aria-controls': 'g-layers', onclick: () => showLayers(el.layers.hidden) }, h('span', { class: 'g-layer-icon', 'aria-hidden': 'true' }), h('span', {}));
  el.layerInputs = LAYER_KEYS.map((key) => h('input', { type: 'radio', name: 'g-layer', value: key, checked: key === 'viking', onchange: () => selectLayer(key) }));
  el.layerLabels = el.layerInputs.map((input) => h('label', {}, input, h('span', {}, h('b', {}), h('small', {}))));
  el.layersLegend = h('legend', { class: 'sr-only' });
  el.layers = h('fieldset', { id: 'g-layers', class: 'g-layers', hidden: true }, el.layersLegend, h('div', { class: 'g-layer-options' }, ...el.layerLabels));
  el.tools = h('div', { class: 'g-tools' }, h('div', { class: 'g-layer-switcher' }, el.layersToggle, el.layers));
  el.stage = h('div', { class: 'g-stage', 'data-layer': 'viking' }, el.canvas, el.flat, el.help, el.status, el.center,
    el.coverageShape, el.siteMarks, el.selectionMark, el.legend, el.controls, el.tools, el.survey);
  el.source = h('a', { target: '_blank', rel: 'noopener' });
  el.credit = h('span', {});
  el.sky = h('a', { class: 'g-sky-credit', href: meta.sky.source, target: '_blank', rel: 'noopener' });
  el.team = h('span', { class: 'g-team-credit' });
  el.scaleText = h('output', {});
  el.scaleBar = h('span', { class: 'g-scale-bar', 'aria-hidden': 'true' });
  el.resolution = h('span', { class: 'g-resolution' });
  el.coords = h('output', {});
  el.detail = h('output', { class: 'g-detail', hidden: true });
  el.footer = h('footer', { class: 'g-footer' },
    h('div', { class: 'g-credit' }, h('div', { class: 'g-layer-credit' }, el.source, el.credit), el.sky, el.team),
    h('div', { class: 'g-position' }, h('div', { class: 'g-scale' }, el.scaleText, el.scaleBar), h('div', { class: 'g-readout' }, el.coords, el.detail, el.resolution)));
  root.append(el.stage, el.footer);
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!el.layers.hidden) { showLayers(false); el.layersToggle.focus(); } else if (!el.places.hidden) { showPlaces(false); el.placesToggle.focus(); }
  });

  const layerInfo = (key) => ({
    viking: { title: t('globe.legendViking'), desc: t('globe.vikingDesc'), src: meta.viking.source, credit: meta.viking.credit },
    slope: { title: t('globe.legendSlope'), desc: t('globe.slopeDesc'), src: meta.mola.source, credit: meta.mola.credit },
    mola: { title: t('globe.legendMola'), desc: t('globe.molaDesc'), src: meta.mola.source, credit: meta.mola.credit },
    geology: { title: t('globe.legendGeology'), desc: t('globe.geologyDesc'), src: meta.geology.source, credit: meta.geology.credit },
    dust: {
      title: t('globe.legendDust'),
      desc: t('globe.dustDesc'),
      src: dustProduct === 'frequency' ? 'https://doi.org/10.5281/zenodo.7480334' : (dustProduct === 'my34' ? 'https://doi.org/10.1029/2019JE006111' : 'https://doi.org/10.1016/j.icarus.2014.12.034'),
      credit: t(dustProduct === 'frequency' ? 'globe.dustCreditFreq' : (dustProduct === 'my34' ? 'globe.dustCreditMy34' : 'globe.dustCredit')),
    },
  }[key]);

  function renderIntent() {
    el.intentNote.hidden = !intent;
    if (!intent) return;
    el.intentLink.href = {
      landing: 'https://ntrs.nasa.gov/citations/20160001040',
      base: 'https://www.nasa.gov/centers-and-facilities/jpl/where-should-future-astronauts-land-on-mars-follow-the-water/',
      science: 'https://pubs.usgs.gov/sim/3292/',
      conditions: 'https://ntrs.nasa.gov/citations/20250006988',
    }[intent];
    el.intentLink.textContent = t('explore.source');
    el.intentNote.replaceChildren(t(`explore.hint.${intent}`) + ' ', el.intentLink);
  }

  function setTexts() {
    el.intent.setAttribute('aria-label', t('explore.intent'));
    el.intent.replaceChildren(...['', ...Object.keys(intents)].map(key =>
      h('option', { value: key }, t(key ? 'explore.intent.' + key : 'explore.intent'))));
    el.intent.value = intent;
    renderIntent();
    root.setAttribute('aria-label', t('globe.region'));
    el.canvas.setAttribute('aria-label', t('globe.canvas'));
    el.canvas.textContent = t('globe.noWebgl');
    el.help.textContent = t('globe.help');
    el.surveyTitle.textContent = t('survey.title');
    el.surveyGuide.textContent = t('survey.globeGuide');
    el.surveyLens.textContent = t('survey.useCenter');
    el.surveyOpen.textContent = t('survey.open');
    el.surveyAvailability.textContent = t('review.localUnavailable');
    siteButtons.forEach(({ key, button }) => {
      button.lastChild.textContent = t(`place.${key}`);
      button.setAttribute('aria-label', t('survey.inspect', { name: t(`place.${key}`) }));
    });
    syncFlatSites();
    el.surveyCompare.replaceChildren(surveyComparison(i18n, surveySites));
    renderSelection();
    el.controls.setAttribute('aria-label', t('globe.controls'));
    for (const [btn, label] of [[el.placesToggle, 'globe.places'], [el.reset, 'globe.reset'], [el.zoomOut, 'globe.zoomOut'], [el.zoomIn, 'globe.zoomIn']]) { btn.setAttribute('aria-label', t(label)); btn.title = t(label); }
    el.placesTitle.textContent = t('globe.places');
    el.placeButtons.forEach((b) => { const k = b.dataset.place; b.children[0].textContent = t(`place.${k}`); b.children[1].textContent = t(`place.${k}Kind`); });
    el.layersToggle.children[1].textContent = t('survey.globeLayers');
    el.layersLegend.textContent = t('globe.layers');
    LAYER_KEYS.forEach((k, i) => { const s = el.layerLabels[i].lastChild; s.children[0].textContent = t(`globe.layer.${k}`); s.children[1].textContent = t(`globe.layer.${k}Src`); });
    el.sky.textContent = t('globe.skyCredit');
    el.team.textContent = t('globe.teamCredit');
    el.coords.setAttribute('aria-label', t('globe.coords'));
    renderLegend();
    if (flat) onFlatMove();
    else if (globe) onFrame(globe.camera);
  }

  function renderLegend() {
    const info = layerInfo(activeLayer);
    el.stage.dataset.layer = activeLayer;
    el.legendTitle.textContent = info.title;
    el.legendDesc.textContent = layerError ? t('globe.layerError') : info.desc;
    el.source.textContent = info.title;
    el.source.href = info.src;
    el.credit.textContent = info.credit;
    clear(el.legendBody);
    lastUnit = undefined;
    if (activeLayer === 'mola') {
      const stops = flat ? [[-8, '#1d314c'], [-1.4, '#277883'], [1, '#6b9481'], [6.4, '#af8a58'], [13.9, '#d6a26c'], [22, '#ffe9cc']] : [[-8.2, '#33405c'], [-4, '#527a8e'], [0, '#acc2a1'], [4, '#d7bb82'], [8, '#b87550'], [12, '#a15141'], [17, '#da9b79'], [21.2, '#fff0dc']];
      const min = stops[0][0], max = stops[stops.length - 1][0], pct = (km) => (100 * (km - min)) / (max - min);
      el.legendBody.append(
        h('div', { class: 'g-ramp', style: `background:linear-gradient(90deg, ${stops.map(([km, c]) => `${c} ${pct(km)}%`).join(', ')})`, 'aria-hidden': 'true' }),
        h('ol', { class: 'g-ticks', 'aria-label': t('globe.elevationAxis') }, ...[min, 0, 8, 15, max].map((km) => h('li', { style: `left:${pct(km)}%` }, String(km).replace('-', '−')))),
        h('p', {}, t('explore.multiGrid')));
    } else if (activeLayer === 'geology') {
      el.unitNow = h('p', { class: 'g-unit-now' });
      const list = h('ul', {}, ...meta.geology.units.map((u, i) => h('li', { 'data-unit': String(i + 1) }, h('span', { class: 'g-swatch', style: `background:${u.color}`, 'aria-hidden': 'true' }), `${u.code} · ${u[i18n.lang] ?? u.en}`)));
      el.legendBody.append(el.unitNow, h('details', { class: 'g-key' }, h('summary', {}, t('globe.unitsLegend', { n: meta.geology.units.length })), list));
    } else if (activeLayer === 'slope') {
      const bands = [...SLOPE_LEGEND, [t('globe.slopeNoData'), '#292d34']];
      el.legendBody.append(h('ul', { class: 'g-slope-key' }, bands.map(([label, color]) =>
        h('li', {}, h('span', { class: 'g-swatch', style: 'background:' + color, 'aria-hidden': 'true' }), label))));
    } else if (activeLayer === 'dust') {
      const from = dustBin * 30;
      const product = h('select', {
        onchange: (e) => { dustProduct = e.target.value; paintDust().catch((err) => { console.error(err); layerError = 'dust'; renderLegend(); }); },
      }, ...['climatology', 'my34', 'frequency'].map((key) => h('option', { value: key, selected: dustProduct === key }, t(`globe.dust.${key}`))));
      const season = h('input', {
        type: 'range', min: '0', max: '11', step: '1', value: String(dustBin),
        'aria-valuemin': '0', 'aria-valuemax': '330', 'aria-valuenow': String(from),
        'aria-label': t('globe.dustLs', { from, to: from + 30 }),
        oninput: (e) => { dustBin = Number(e.target.value); e.target.setAttribute('aria-valuenow', String(dustBin * 30)); paintDust(false).catch((err) => { console.error(err); layerError = 'dust'; }); },
      });
      el.dustLs = h('p', { class: 'g-dust-ls' }, t('globe.dustLs', { from, to: from + 30 }));
      const legend = dustMaps.legend(dustProduct);
      const stops = legend ? legend.stops : [0, 1];
      const colors = legend ? legend.colors : ['#16343f', '#f3e6d0'];
      const ramp = h('div', { class: 'g-ramp', style: `background:linear-gradient(90deg, ${colors.join(', ')})`, 'aria-hidden': 'true' });
      const ticks = [stops[0], stops[Math.floor((stops.length - 1) / 2)], stops[stops.length - 1]];
      const max = stops[stops.length - 1];
      const pct = (value) => (100 * (value - stops[0])) / (max - stops[0] || 1);
      el.legendBody.append(
        h('label', { class: 'g-dust-field' }, t('globe.dustProduct'), product),
        el.dustLs,
        season,
        ramp,
        h('ol', { class: 'g-ticks', 'aria-label': t(dustProduct === 'frequency' ? 'globe.dustUnitFreq' : 'globe.dustUnitCdod') }, ...ticks.map((value) => h('li', { style: `left:${pct(value)}%` }, dustProduct === 'frequency' && value === max ? `≥${value}` : String(value)))),
        h('p', { class: 'g-dust-unit' }, t(dustProduct === 'frequency' ? 'globe.dustUnitFreq' : 'globe.dustUnitCdod')),
        h('p', {}, t('globe.dustResolution')),
        globe ? h('button', { type: 'button', class: 'g-flat-toggle', onclick: () => (flat ? useGlobe() : useFlat()) }, t(flat ? 'globe.dustGlobe' : 'globe.dustFlat')) : h('p', {}, t('globe.dustFlatOnly')),
      );
      el.legendBody.dataset.product = dustProduct;
    }
  }

  function showLayers(show) { if (show) showPlaces(false); el.layers.hidden = !show; el.layersToggle.setAttribute('aria-expanded', String(show)); }
  function showPlaces(show) { if (show) showLayers(false); el.places.hidden = !show; el.placesToggle.setAttribute('aria-expanded', String(show)); }
  function renderSelection() {
    el.surveySelected.hidden = !selection;
    el.surveyOpen.disabled = !selection || !surveyReady || Boolean(el.stage.dataset.loadingLayer);
    el.surveyLens.disabled = !flat && !globe;
    el.placeButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.place === selection?.key)));
    if (!selection) return;
    const { lat, lon } = selection.point;
    const site = surveySites.find(({ key, bounds: [[south, west], [north, east]] }) =>
      key === selection.key || (lat >= south && lat <= north && lon >= west && lon <= east));
    el.surveyName.textContent = selection.key ? t(`place.${selection.key}`) :
      coordinate(selection.point.lat, 'dir.N', 'dir.S') + ' · ' + coordinate(selection.point.lon, 'dir.E', 'dir.W');
    const terrain = selection.terrain;
    el.pointTerrain.textContent = terrain === undefined ? t('explore.sampling') :
      terrain?.elevationM == null ? t('explore.sampleGap') : t('explore.sample', {
        height: terrain.elevationM.toLocaleString(i18n.lang), slope: terrain.slopeDeg == null ? '—' :
          terrain.slopeDeg.toLocaleString(i18n.lang, { maximumFractionDigits: 1 }) + '°' });
    el.pointUnit.hidden = !terrain?.unit;
    if (terrain?.unit) el.pointUnit.textContent = t('explore.unit', { name: terrain.unit[i18n.lang], code: terrain.unit.code });
    el.pin.disabled = terrain?.elevationM == null && !pinned;
    el.pin.textContent = t(pinned ? 'explore.unpin' : 'explore.pin');
    el.comparison.hidden = !pinned;
    if (pinned) {
      const ref = pinned.key ? t(`place.${pinned.key}`) : coordinate(pinned.point.lat, 'dir.N', 'dir.S') + ' · ' +
        coordinate(pinned.point.lon, 'dir.E', 'dir.W');
      el.comparison.textContent = t('explore.pinned', { name: ref, height: pinned.terrain.elevationM.toLocaleString(i18n.lang),
        slope: pinned.terrain.slopeDeg?.toLocaleString(i18n.lang, { maximumFractionDigits: 1 }) ?? '—' });
    }
    el.surveyInfo.replaceChildren(surveyEvidence(i18n, site));
  }

  function selectPoint(point, key = null) {
    if (point && (!Number.isFinite(point.lat) || Math.abs(point.lat) > 90 || !Number.isFinite(point.lon))) return;
    selection = point ? { key, point: { lat: point.lat, lon: ((point.lon + 180) % 360 + 360) % 360 - 180 } } : null;
    const chosen = selection;
    if (chosen) {
      Promise.resolve(onProbe?.(chosen.point)).catch(() => null).then(terrain => {
        if (chosen !== selection) return;
        chosen.terrain = terrain ?? null;
        renderSelection();
      });
    }
    flatMap?.showSelection(selection?.point);
    renderSelection();
    renderCoverage();
  }
  function goToPlace(key) {
    showPlaces(false);
    const target = PLACES[key], site = surveySites.find((s) => s.key === key);
    const point = site?.center ?? target;
    selectPoint(point, key);
    if (flat) flatMap.focus(point);
    else globe?.flyTo({ ...target, ...point });
    el.surveyOpen.focus({ preventScroll: true });
  }

  function openSelected() {
    if (!selection || !surveyReady) return;
    showPlaces(false);
    showLayers(false);
    onOpenArea?.({ ...selection, intent, base: MAP_BASES[activeLayer] });
  }

  function renderCoverage() {
    const width = el.canvas.clientWidth, height = el.canvas.clientHeight;
    function position(marker, point) {
      const xy = !flat && point && globe?.project(point);
      marker.hidden = !xy || xy.x < 0 || xy.x > width || xy.y < 0 || xy.y > height;
      if (!marker.hidden) {
        marker.style.left = xy.x + 'px';
        marker.style.top = xy.y + 'px';
        marker.classList.toggle('label-left', xy.x > width - 140);
      }
    }
    position(el.selectionMark, selection?.point);
    for (const { key, center, corners, button, polygon } of siteButtons) {
      position(button, center);
      button.setAttribute('aria-pressed', String(selection?.key === key));
      const pixels = !button.hidden && corners.map((corner) => globe.project(corner));
      if (pixels && pixels.every(Boolean)) polygon.setAttribute('points', pixels.map(({ x, y }) => x + ',' + y).join(' '));
      else polygon.removeAttribute('points');
    }
  }

  function syncFlatSites() {
    flatMap?.setSites(surveySites.map((site) => ({ ...site, name: t(`place.${site.key}`) })), goToPlace);
  }

  async function paintDust(rebuildLegend = true) {
    const request = ++paintRequest;
    const frame = await dustMaps.frame(dustProduct, dustBin);
    if (request !== paintRequest) return false;
    if (flat) {
      flatMap.setPixels(frame.rgba, frame.width, frame.height);
    } else if (!(globe && globe.showRaster(frame.rgba, frame.width, frame.height))) {
      throw new Error('dust raster was not shown');
    }
    if (el.dustLs) {
      const from = dustBin * 30;
      el.dustLs.textContent = t('globe.dustLs', { from, to: from + 30 });
    }
    if (rebuildLegend || el.legendBody.dataset.product !== dustProduct) renderLegend();
    if (flat) onFlatMove();
    else onFrame(globe.camera);
    return true;
  }

  function useFlat() {
    flat = true;
    el.stage.dataset.flat = '1';
    el.flat.hidden = false;
    el.canvas.hidden = true;
    if (!flatMap) {
      flatMap = dustMaps.createFlatMap(el.flat);
      flatMap.onSelect(selectPoint);
      flatMap.onMove(onFlatMove);
    }
    syncFlatSites();
    flatMap.showSelection(selection?.point);
    flatMap.invalidate();
    globe?.pause();
    el.status.hidden = true;
    [el.placesToggle, el.reset, el.zoomIn, el.zoomOut, el.layersToggle].forEach((b) => { b.disabled = false; });
    renderCoverage();
    renderSelection();
    return selectLayer(activeLayer);
  }

  function useGlobe() {
    if (!globe) return;
    flat = false;
    globe.resume();
    delete el.stage.dataset.flat;
    el.flat.hidden = true;
    el.canvas.hidden = false;
    selectLayer(activeLayer);
  }

  async function selectLayer(key) {
    const request = ++layerRequest;
    ++paintRequest;
    el.stage.dataset.loadingLayer = key;
    renderSelection();
    el.legendDesc.textContent = t('globe.loadingLayer', { layer: layerInfo(key).title });
    try {
      if (key === 'dust') {
        if (!(await paintDust(false))) return;
      } else if (flat) {
        const images = { viking: assetBase + meta.viking.full, mola: 'data/world/relief.jpg',
          slope: 'data/world/slope.png', geology: 'data/world/geology.png' };
        flatMap.setImage(images[key]);
      } else if (!(await globe?.setLayer(key))) {
        return;
      }
      if (request !== layerRequest) return;
      activeLayer = key;
      if (flat) flatMap.setDetailLayer(key);
      layerError = null;
    } catch (err) {
      if (request !== layerRequest) return;
      console.error(err);
      layerError = key;
    } finally {
      if (request === layerRequest) {
        delete el.stage.dataset.loadingLayer;
        renderSelection();
        el.layerInputs.forEach((input) => { input.checked = input.value === activeLayer; });
        renderLegend();
        if (flat) onFlatMove();
        else if (globe) onFrame(globe.camera);
      }
    }
  }

  function distanceLabel(m) {
    const km = m >= 1000;
    return (km ? m / 1000 : m).toLocaleString(i18n.lang, { maximumFractionDigits: 1 }) + (km ? ' km' : ' m');
  }
  function updateScale(screenM, visual) {
    if (!(screenM > 0 && Number.isFinite(screenM))) return;
    const nominal = screenM * 100, order = 10 ** Math.floor(Math.log10(nominal));
    const length = Math.max(...[1, 2, 5].filter(n => n * order <= nominal)) * order;
    // In the geographic 2D view the scale bar measures east-west at its centre.
    el.scaleText.value = distanceLabel(length);
    el.scaleBar.style.width = (length / screenM).toFixed(1) + 'px';
    const optical = activeLayer === 'viking';
    const gridWidth = { mola: flat ? 1920 : meta.mola.width, slope: 1920, geology: meta.geology.width,
      dust: dustProduct === 'frequency' ? 180 : 120, viking: visual.width ?? meta.viking.fullSize[0] }[activeLayer];
    const pitch = visual.demPitch || optical && visual.ctxPitch || (2 * Math.PI * 3396190 / gridWidth);
    const credit = optical && visual.ctxPitch;
    const info = layerInfo(activeLayer);
    el.source.textContent = visual.demPitch ? 'MOLA / HRSC · USGS' : credit ? 'CTX · NASA/JPL/MSSS/Caltech' : info.title;
    el.source.href = visual.demPitch ? 'https://astro.arcgis.com/arcgis/rest/services/OnMars/MDEM200M/ImageServer' : credit ? 'https://murray-lab.caltech.edu/CTX/' : info.src;
    el.credit.textContent = visual.demPitch ? 'NASA / ESA · Esri' : credit ? 'MRO · Murray Lab / Esri' : info.credit;
    el.resolution.textContent = t('explore.resolution', { screen: distanceLabel(screenM), grid: distanceLabel(pitch) }) +
      (visual.tileState ? ' · ' + t(`explore.tile.${visual.tileState}`) : '');
    el.resolution.title = t('explore.resolutionHelp');
  }

  function onFlatMove() {
    if (!flat || !flatMap) return;
    const { lat, lon } = flatMap.center();
    const metrics = flatMap.metrics();
    updateScale(metrics.screenM * Math.max(0.0001, Math.cos(lat * Math.PI / 180)), metrics);
    el.zoomIn.disabled = metrics.zoom >= 16;
    el.zoomOut.disabled = metrics.zoom <= -1;
    el.coords.value = coordinate(lat, 'dir.N', 'dir.S') + ' · ' + coordinate(((lon + 180) % 360 + 360) % 360 - 180, 'dir.E', 'dir.W');
    el.detail.hidden = activeLayer !== 'dust';
    if (!el.detail.hidden) updateDustReadout(lat, lon);
  }

  function coordinate(value, pos, neg) { const decimals = (flat ? flatMap?.metrics().zoom >= 9 : globe?.camera.distance < 1.015) ? 4 : 1; return `${Math.abs(value).toFixed(decimals).padStart(4, '0')}° ${value < 0 ? t(neg) : t(pos)}`; }

  function updateDustReadout(lat, lon) {
    const dust = dustMaps.readout(dustProduct, dustBin, lat, lon);
    if (!dust || dust.kind === 'missing') el.detail.value = t('globe.dustMissing');
    else if (dust.kind === 'frequency') el.detail.value = t('globe.dustReadoutFreq', { value: dust.value });
    else {
      const clipped = dust.clipped ? '≥' : '';
      el.detail.value = t('globe.dustReadoutCdod', { ir: clipped + dust.ir.toFixed(2), vis: clipped + dust.vis.toFixed(2) });
    }
  }

  function onFrame(camera) {
    if (flat) return;
    renderCoverage();
    el.coords.value = `${coordinate(camera.lat, 'dir.N', 'dir.S')} · ${coordinate(camera.lon, 'dir.E', 'dir.W')}`;
    const side = Math.min(el.canvas.clientWidth, el.canvas.clientHeight);
    if (side) {
      const kmPerPx = (2 * globe.perspective * (camera.distance - 1) * globe.marsRadiusKm) / side;
      updateScale(kmPerPx * 1000, globe.visualDetail);
    }
    el.zoomIn.disabled = camera.distance <= globe.range.min;
    el.zoomOut.disabled = camera.distance >= globe.range.max;
    const sample = globe.sampleCenter();
    el.detail.hidden = activeLayer !== 'mola' && activeLayer !== 'dust';
    if ('elevationKm' in sample) el.detail.value = t('globe.elevationKm', { km: sample.elevationKm.toLocaleString(i18n.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
    if (activeLayer === 'dust') updateDustReadout(camera.lat, camera.lon);
    if ('unitIndex' in sample && el.unitNow && sample.unitIndex !== lastUnit) {
      lastUnit = sample.unitIndex;
      const u = meta.geology.units[sample.unitIndex - 1];
      clear(el.unitNow).append(...(u ? [h('span', { class: 'g-swatch', style: `background:${u.color}`, 'aria-hidden': 'true' }), `${u.code} · ${u[i18n.lang] ?? u.en}`] : [t('globe.noUnit')]));
      el.legendBody.querySelectorAll('[data-unit]').forEach((li) => li.toggleAttribute('aria-current', Number(li.dataset.unit) === sample.unitIndex));
    }
  }

  setTexts();
  el.status.textContent = t('globe.loading');
  [el.placesToggle, el.reset, el.zoomIn, el.zoomOut, el.layersToggle].forEach((b) => { b.disabled = true; });
  if (preferFlat) useFlat();

  return {
    canvas: el.canvas,
    /** Connects the renderer once it started. */
    attach(g) {
      globe = g;
      globe.onFrame(onFrame);
      globe.onSelect(selectPoint);
      el.status.hidden = true;
      [el.placesToggle, el.reset, el.zoomIn, el.zoomOut, el.layersToggle].forEach((b) => { b.disabled = false; });
      setTexts();
      onFrame(globe.camera);
    },
    useFlat,
    setSurveySites(sites, mayPlan = true) {
      surveySites = sites;
      siteButtons.length = 0;
      clear(el.siteMarks);
      clear(el.coverageShape);
      for (const { key, center, bounds: [[south, west], [north, east]] } of sites) {
        const polygon = s('polygon');
        const button = h('button', { type: 'button', class: 'g-coverage', onclick: () => goToPlace(key), hidden: true },
          h('span', { class: 'g-coverage-dot', 'aria-hidden': 'true' }), h('span', { class: 'g-coverage-name' }));
        el.coverageShape.append(polygon);
        el.siteMarks.append(button);
        siteButtons.push({ key, center, corners: [{ lat: north, lon: west }, { lat: north, lon: east },
          { lat: south, lon: east }, { lat: south, lon: west }], button, polygon });
      }
      surveyReady = mayPlan;
      if (selection && mayPlan) selectPoint(selection.point, selection.key);
      el.surveyAvailability.hidden = mayPlan;
      setTexts();
    },
    get mapBase() { return MAP_BASES[activeLayer]; },
    refresh() { if (flat) flatMap?.invalidate(); },
    showDustLayer() {
      const input = el.layerInputs.find((item) => item.value === 'dust');
      if (input) input.checked = true;
      return selectLayer('dust');
    },
    setTexts,
    focus() { (flat ? el.flat : el.canvas).focus({ preventScroll: true }); },
  };
}
