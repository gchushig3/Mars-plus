import { MISSIONS } from '../../application/scenarios.js';
import { clear, h } from '../../shared/dom.js';
import { fmtLocalHour } from '../../shared/format.js';
import { reasonText } from './common.js';

export function createFreeMissionPanel(el, { i18n, data, actions, surveySites, isDetailed, fitsAlternate, scienceTargets, geologyAt }) {
  let modeButtons, editor, pointRows, targetSelect, task, detail, output, findOutput, calculate, find, coverage, advanced;
  let previous, heading, survey, pending, confirm, areaName, baseNote, baseKey, surveyPlaces, science;
  const positions = ['landing', 'shelter', 'target'];
  const format = (value, maximumFractionDigits = 0) => value.toLocaleString(i18n.lang, { maximumFractionDigits });

  function build() {
    const { t } = i18n;
    previous = null;
    clear(el);
    modeButtons = ['free', 'example'].map((mode) => h('button', { class: 'btn', type: 'button',
      onclick: () => actions.setMode(mode) }, t(`free.mode.${mode}`)));
    targetSelect = h('select', { onchange: (e) => { if (e.target.value) actions.chooseScienceTarget(e.target.value); } },
      h('option', { value: '' }, t('free.chooseTarget')),
      scienceTargets.map(({ id, name }) => h('option', { value: id }, name)));
    task = h('select', { onchange: (e) => actions.setFreeTask(e.target.value) },
      h('option', { value: 'photo' }, t('free.photo')),
      h('option', { value: 'sample' }, t('free.sample')));
    baseNote = h('p', { class: 'note world-base-note' });
    baseKey = h('a', { href: 'https://pubs.usgs.gov/sim/3292/', target: '_blank', rel: 'noopener' }, t('world.geologyKey'));
    surveyPlaces = surveySites.map(({ key }) => h('button', { class: 'btn', type: 'button',
      'data-site': key, onclick: () => actions.chooseSurvey(key) }, t(`place.${key}`)));
    pending = h('p', { class: 'note survey-choice', role: 'status' });
    confirm = h('button', { class: 'btn btn-primary', type: 'button', onclick: actions.confirmSurvey }, t('survey.confirm'));
    survey = h('div', { class: 'survey-map-panel' },
      h('p', { class: 'lead' }, t('survey.mapGuide')),
      h('div', { class: 'survey-sites-list' }, surveyPlaces), pending, confirm);
    areaName = h('strong', {});
    pointRows = Object.fromEntries(positions.map((kind) => {
      const button = h('button', { class: 'btn', type: 'button', onclick: () => actions.pickFree(kind) }, t('world.mark'));
      const value = h('span', { class: 'free-point-value' });
      const coordinate = (id) => h('input', { type: 'text', inputmode: 'decimal', required: true,
        placeholder: id === 'lat' ? '18.4446' : '77.4509' });
      const lat = coordinate('lat'), lon = coordinate('lon');
      const error = h('p', { class: 'note', role: 'status' });
      const coordinates = h('details', { class: 'free-coordinates' }, h('summary', {}, t('world.enterCoordinates')),
        h('form', { onsubmit: (event) => {
          event.preventDefault();
          const parse = (input) => /^[+-]?(?:[0-9]+(?:[.,][0-9]*)?|[.,][0-9]+)$/.test(input.value.trim())
            ? Number(input.value.trim().replace(',', '.')) : NaN;
          const p = { lat: parse(lat), lon: parse(lon) };
          if (!Number.isFinite(p.lat) || Math.abs(p.lat) > 90 || !Number.isFinite(p.lon) || Math.abs(p.lon) > 180) {
            error.textContent = t('world.badCoordinates'); return;
          }
          error.textContent = '';
          actions.setFreePoint(kind, p);
          actions.focusPoint(p);
          coordinates.open = false;
        } },
        h('div', { class: 'free-inputs' }, h('label', {}, t('world.latitude'), lat), h('label', {}, t('world.longitude'), lon)),
        h('button', { class: 'btn', type: 'submit' }, t('world.applyPoint')), error));
      const row = h('div', { class: 'free-point free-point-' + kind },
        h('div', { class: 'free-point-main' }, h('strong', {}, t(`world.point.${kind}`)), value), button, coordinates);
      return [kind, { button, value, row }];
    }));
    const siteSelect = h('select', { onchange: (e) => actions.selectMission(e.target.value, 'free') },
      Object.entries(MISSIONS).map(([id, name]) => h('option', { value: id, selected: data.site.id === id }, name)));
    detail = h('div', { class: 'free-science' });
    calculate = h('button', { class: 'btn btn-primary', type: 'button', onclick: actions.runFree }, t('world.calculate'));
    find = h('button', { class: 'btn', type: 'button', onclick: actions.findScience }, t('free.find'));
    output = h('div', { class: 'free-result', role: 'status', 'aria-live': 'polite' });
    coverage = h('p', { class: 'note free-coverage' });
    findOutput = h('div', { role: 'status' });
    advanced = h('div', {}, pointRows.landing.row,
      h('label', { class: 'field' }, t('free.activity'), task), detail, find, findOutput,
      h('p', { class: 'note' }, t('free.coverageNote')));
    science = h('label', { class: 'field' }, t('free.targetList'), targetSelect);
    const planningOptions = h('details', { class: 'planner-options' },
      h('summary', {}, t('world.localOptions')),
      h('label', { class: 'field' }, t('free.coverage'), siteSelect), advanced);
    editor = h('div', { class: 'free-editor' },
      h('div', { class: 'planner-area' }, areaName,
        h('button', { class: 'btn', type: 'button', onclick: actions.reviewSurvey }, t('survey.change'))),
      h('p', { class: 'lead' }, t('survey.routeGuide')),
      science,
      h('div', { class: 'free-points' }, pointRows.shelter.row, pointRows.target.row),
      coverage,
      h('div', { class: 'free-actions' }, calculate,
        h('button', { class: 'btn', type: 'button', onclick: actions.clearFree }, t('world.clear'))),
      output,
      h('button', { class: 'btn planner-demo', type: 'button', onclick: actions.loadDemo }, t('world.demo')),
      planningOptions);
    heading = h('h2', {});
    el.append(heading, h('div', { class: 'seg', role: 'group', 'aria-label': t('world.title') }, modeButtons), baseNote, survey, editor);
  }

  function renderDetail(draft) {
    const { t } = i18n;
    clear(detail);
    if (!draft.target) return;
    const record = scienceTargets.find(({ id }) => id === draft.targetId);
    const geo = geologyAt(draft.target);
    const copy = record?.localized?.[i18n.lang];
    if (geo) detail.append(h('p', { class: 'note' }, t('free.mapUnit', { unit: t(`geo.${geo.class}`) })));
    else detail.append(h('p', { class: 'note' }, t('free.noUnit')));
    if (geo?.bedrock || geo?.surface) detail.append(h('p', { class: 'note' },
      [geo.bedrock, geo.surface].filter(Boolean).join(' · ')));
    const message = copy?.evidence ?? (record?.evidence ? t(record.evidence) : null);
    if (message) detail.append(h('p', {}, message));
    detail.append(h('p', { class: 'note' }, t(record?.sampleDocumented ? 'free.sampleRecord' : 'free.photoEvidence')));
    const links = record?.sources ?? record?.localized?.sources ?? [];
    if (links.length) detail.append(h('ul', { class: 'list' }, links.map((source) =>
      h('li', {}, h('a', { href: source.url, target: '_blank', rel: 'noopener' }, source[i18n.lang] ?? source.en)))));
  }

  function renderResult(state) {
    const { t } = i18n;
    clear(output);
    const { freeRoute: route, orbitalRoute, freeStatus: status, freeEvaluation } = state;
    if (orbitalRoute) {
      const { method, distanceM, overviewM, sourceId, source } = orbitalRoute;
      const label = method === 'terrain' ? 'world.terrainLine' : 'world.referenceLine';
      const [x, y] = overviewM;
      const pitch = sourceId === 'mola' || sourceId === 'blend'
        ? t('world.gridEquator', { m: format(y) })
        : t('world.gridRegional', { x: format(x, 1), y: format(y, 1) });
      output.append(h('div', { class: 'planner-orbital-result' },
        h('h3', {}, t(label)), h('strong', { class: 'planner-distance' },
          distanceM >= 1000 ? format(distanceM / 1000, 2) + ' km' : format(distanceM, 1) + ' m'),
        h('p', {}, t(`world.method.${method}`)),
        h('p', { class: 'note' }, pitch + ' · ', h('a', { href: source, target: '_blank', rel: 'noopener' },
          t(sourceId === 'mola' ? 'world.sourceMola' : sourceId === 'blend' ? 'world.sourceBlend' : 'world.sourceHiRISE'))),
        h('button', { class: 'btn', type: 'button', onclick: actions.fitFreeResult }, t('world.viewRoute'))));
      return;
    }
    if (!route) {
      if (status !== 'idle') output.textContent = t(`free.status.${status}`);
      return;
    }
    const ev = freeEvaluation.evaluation;
    const rec = ev.recommended;
    const dataGap = ev.closest?.status === 'insufficient';
    const pace = state.planOptions.paceFactor;
    const result = t('free.routeResult', {
      out: format(route.out.distanceM), back: format(route.back.distanceM),
      walk: format((route.out.timeMin + route.back.timeMin) * pace, 1),
    });
    output.append(h('p', { class: 'callout ' + (rec ? 'ok' : 'warn') },
      rec ? t('free.viable', { hour: fmtLocalHour(rec.departure), finish: fmtLocalHour(rec.returnHour),
        total: format(rec.totalMin), dose: format(rec.doseUGy) })
        : t(dataGap ? 'explain.unknown' : 'explain.noGo') + ' · ' + reasonText(i18n, ev.closest?.reason)),
      h('p', {}, result),
      h('p', { class: 'note' }, t('free.workspace', { m: format(route.workspace.criteria.distanceToTargetM, 1) })),
      h('button', { class: 'btn', type: 'button', onclick: actions.fitFreeResult }, t('world.viewRoute')));
    if (route.transfer) output.append(h('p', { class: 'note' }, route.transfer.ok ?
      t('free.transfer', { m: format(route.transfer.stats.distanceM) }) : t('free.transferUnavailable')));
    const max = route.margins[route.plan.id];
    const factor = state.planOptions.paceFactor;
    output.append(h('p', { class: 'note' }, t('free.returnMargin', {
      fast: max.fast.worst ? format(max.fast.worst.timeMin * factor, 1) : '—',
      dust: max.dust.worst ? format(max.dust.worst.timeMin * factor, 1) : '—',
    })), h('a', { href: '#panel-emergency' }, t('free.returnLink')));
    if (max.dust.unreachable || max.fast.unreachable) output.append(h('p', { class: 'note' }, t('free.returnCoverageNote')));
  }

  function renderSearch(search) {
    const { t } = i18n;
    clear(findOutput);
    if (!search) return;
    if (search.status !== 'ready') {
      findOutput.textContent = t(`free.status.${search.status}`);
      return;
    }
    findOutput.append(h('h3', {}, t('free.options')),
      h('ul', { class: 'list' }, search.rows.map((row) => h('li', {},
        h('button', { class: 'btn', type: 'button', onclick: () => actions.chooseScienceTarget(row.id) }, row.name),
        h('span', { class: 'note' }, ' · ' + (row.outcome?.status === 'viable' ?
          t('free.optionViable', { min: format(row.outcome.totalMin) }) :
          (row.code ? t(`free.status.${row.code}`) : reasonText(i18n, row.outcome?.reason))))))));
  }

  function update(state) {
    const { t } = i18n;
    const showPlan = state.mode === 'free' && Boolean(state.surveyArea);
    editor.hidden = !showPlan;
    survey.hidden = state.mode !== 'free' || showPlan;
    modeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(state.mode === (i ? 'example' : 'free'))));
    heading.textContent = t(state.mode === 'example' ? 'free.mode.example' : showPlan ? 'survey.routeTitle' : 'survey.title');
    const describe = (area) => area.key || area.labelKey ? t(`place.${area.key ?? area.labelKey}`) :
      format(area.point.lat, 2) + '°, ' + format(area.point.lon, 2) + '°';
    const note = (area) => t(area.key ? `survey.note.${area.key}` : 'survey.orbital');
    if (state.mode === 'free') {
      if (state.surveyArea) areaName.textContent = describe(state.surveyArea);
      else {
        confirm.disabled = !state.surveyChoice;
        pending.textContent = state.surveyChoice ? describe(state.surveyChoice) + ' · ' + note(state.surveyChoice) : t('survey.none');
        surveyPlaces.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.site === state.surveyChoice?.key)));
      }
    }
    baseNote.hidden = state.worldBase === 'image';
    if (previous?.worldBase !== state.worldBase) {
      if (state.worldBase === 'relief') baseNote.replaceChildren(t('world.reliefKey'));
      if (state.worldBase === 'geology') baseNote.replaceChildren(baseKey);
      if (state.worldBase === 'slope') baseNote.replaceChildren(t('globe.slopeDesc'));
    }
    if (editor.hidden) return;
    science.hidden = state.surveyArea.key !== 'jezero';
    const { draft } = state;
    if (previous?.draft !== draft || previous?.pick !== state.pick) {
      for (const kind of positions) {
        const { button, value } = pointRows[kind];
        const point = draft[kind];
        const active = state.pick === 'free:' + kind || (!state.pick &&
          ((!draft.shelter && kind === 'shelter') || (draft.shelter && !draft.target && kind === 'target')));
        button.setAttribute('aria-pressed', String(Boolean(active)));
        button.textContent = t(point ? 'world.change' : 'world.mark');
        const location = (number, axis) => format(Math.abs(number), 6) + '° ' + t(`world.direction.${axis}${number < 0 ? 'Negative' : 'Positive'}`);
        value.textContent = point ? location(point.lat, 'lat') + ' · ' + location(point.lon, 'lon') :
          t(active ? 'world.tapMap' : 'free.empty');
      }
      targetSelect.value = draft.targetId ?? '';
      task.options[1].disabled = !scienceTargets.some(({ id, sampleDocumented }) => id === draft.targetId && sampleDocumented);
      task.value = draft.task;
      renderDetail(draft);
    }
    const hasPair = Boolean(draft.shelter && draft.target);
    const local = hasPair && ((isDetailed(draft.shelter) && isDetailed(draft.target)) || fitsAlternate(draft.shelter, draft.target));
    coverage.textContent = t(hasPair ? (local ? 'world.coverageEva' : 'world.coverageOrbital') : 'world.coverageWait');
    advanced.hidden = Boolean(draft.shelter && !isDetailed(draft.shelter));
    calculate.disabled = !hasPair || state.freeStatus === 'running';
    find.disabled = state.routingReady !== true || !draft.shelter || state.freeSearch?.status === 'running';
    if (previous?.freeEvaluation !== state.freeEvaluation || previous?.freeStatus !== state.freeStatus ||
        previous?.orbitalRoute !== state.orbitalRoute) renderResult(state);
    if (previous?.freeSearch !== state.freeSearch) renderSearch(state.freeSearch);
    previous = state;
  }

  return { build, update };
}
