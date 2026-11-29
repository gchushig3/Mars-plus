import { MISSIONS } from '../../application/scenarios.js';
import { clear, h } from '../../shared/dom.js';
import { fmtLocalHour } from '../../shared/format.js';
import { reasonText } from './common.js';

export function createFreeMissionPanel(el, { i18n, data, actions, scienceTargets, geologyAt }) {
  let modeButtons, editor, pointRows, targetSelect, task, detail, output, findOutput, calculate, find;
  let previous;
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
    pointRows = Object.fromEntries(positions.map((kind) => {
      const button = h('button', { class: 'btn', type: 'button', onclick: () => actions.pickFree(kind) }, t(`free.pick.${kind}`));
      const value = h('span');
      return [kind, { button, value, row: h('div', { class: 'free-point' }, button, value) }];
    }));
    const siteSelect = h('select', { onchange: (e) => actions.selectMission(e.target.value, 'free') },
      Object.entries(MISSIONS).map(([id, name]) => h('option', { value: id, selected: data.site.id === id }, name)));
    detail = h('div', { class: 'free-science' });
    calculate = h('button', { class: 'btn btn-primary', type: 'button', onclick: actions.runFree }, t('free.calculate'));
    find = h('button', { class: 'btn', type: 'button', onclick: actions.findScience }, t('free.find'));
    output = h('div', { role: 'status' });
    findOutput = h('div', { role: 'status' });
    editor = h('div', {},
      h('p', { class: 'lead' }, t('free.lead')),
      h('label', { class: 'field' }, t('free.coverage'), siteSelect),
      h('p', { class: 'note' }, t('free.coverageNote')),
      h('div', { class: 'free-points' }, positions.map((kind) => pointRows[kind].row)),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', type: 'button',
        onclick: () => actions.setFreePoint('shelter', data.site.points.landing) }, t('free.reference')),
        h('button', { class: 'btn', type: 'button', onclick: actions.clearFree }, t('free.clear'))),
      h('label', { class: 'field' }, t('free.targetList'), targetSelect),
      h('label', { class: 'field' }, t('free.activity'), task), detail,
      h('div', { class: 'btn-row' }, calculate, find), output, findOutput);
    el.append(h('h2', {}, t('free.title')), h('div', { class: 'seg', role: 'group', 'aria-label': t('free.title') }, modeButtons), editor);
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
    const { freeRoute: route, freeStatus: status, freeEvaluation } = state;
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
      h('p', { class: 'note' }, t('free.workspace', { m: format(route.workspace.criteria.distanceToTargetM, 1) })));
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
    editor.hidden = state.mode !== 'free';
    modeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(state.mode === (i ? 'example' : 'free'))));
    if (editor.hidden) return;
    const { draft } = state;
    if (previous?.draft !== draft || previous?.pick !== state.pick) {
      for (const kind of positions) {
        const { button, value } = pointRows[kind];
        const point = draft[kind];
        button.setAttribute('aria-pressed', String(state.pick === 'free:' + kind));
        value.textContent = point ? format(point.lat, 6) + '°, ' + format(point.lon, 6) + '° E' :
          t(state.pick === 'free:' + kind ? 'free.pickHint' : 'free.empty');
      }
      targetSelect.value = draft.targetId ?? '';
      task.options[1].disabled = !scienceTargets.some(({ id, sampleDocumented }) => id === draft.targetId && sampleDocumented);
      task.value = draft.task;
      renderDetail(draft);
    }
    calculate.disabled = state.routingReady !== true || !draft.shelter || !draft.target || state.freeStatus === 'running';
    find.disabled = state.routingReady !== true || !draft.shelter || state.freeSearch?.status === 'running';
    if (previous?.freeEvaluation !== state.freeEvaluation || previous?.freeStatus !== state.freeStatus) renderResult(state);
    if (previous?.freeSearch !== state.freeSearch) renderSearch(state.freeSearch);
    previous = state;
  }

  return { build, update };
}
