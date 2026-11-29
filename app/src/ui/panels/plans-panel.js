// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// EVA plan chain: controls, GO / NO-GO verdict, deterministic explanation and plan x hour grid.
import { h, clear } from '../../shared/dom.js';
import { scenarioId, SCENARIOS } from '../../application/scenarios.js';
import { fmtHour } from '../../shared/format.js';
import { reasonText, planName, filterName, statementText } from './common.js';
import { createDustObservations } from './dust-observations.js';

export function createPlansPanel(el, { i18n, data, actions }) {
  let ctl = {}, exampleResults, sensitivityBlock, verdict, explainList, grid, sensBtn, sensStatus, sensTable, sensNote, dustObservations;
  const params = data.params;

  function build(state) {
    const { t } = i18n;
    clear(el);
    const o = state.planOptions;
    ctl.preset = h('select', { onchange: (e) => actions.selectScenario(e.target.value) },
      Object.keys(SCENARIOS).map((k) => h('option', { value: k }, t(`plans.preset.${k}`))),
      h('option', { value: 'custom', disabled: true }, t('plans.preset.custom')));
    ctl.combined = h('p', { class: 'callout warn', hidden: true }, t('plans.combinedNote'));
    ctl.files = h('p', { class: 'note', role: 'status' });
    const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async (e) => {
      try {
        const file = e.target.files[0];
        if (!file || file.size > 256000) throw new Error('Scenario size');
        actions.importScenario(JSON.parse(await file.text()));
        ctl.files.textContent = t('plans.loadedScenario');
      } catch { ctl.files.textContent = t('plans.invalidScenario'); }
      finally { e.target.value = ''; }
    } });
    const download = () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(actions.exportScenario(), null, 2)], { type: 'application/json' }));
      const link = h('a', { href: url, download: 'marsplus-' + data.site.id + '.json' });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    };
    ctl.scenario = h('select', { onchange: (e) => actions.setOption({ weatherScenario: e.target.value }) },
      ...['typical', 'worst', 'storm'].map((k) => h('option', { value: k, selected: o.weatherScenario === k }, t(`scenario.${k}`))));
    ctl.dust = h('p', { class: 'note', role: 'status' });
    ctl.sol = h('input', {
      type: 'number', min: 0, max: 4000, step: 1, value: o.dustSol ?? '', inputmode: 'numeric',
      'aria-label': t('plans.dustSol'),
      onchange: (e) => { const raw = e.target.value.trim(); actions.setOption({ dustSol: raw === '' ? null : Number(raw) }); },
    });
    dustObservations = createDustObservations({
      i18n, catalog: data.dust, threshold: params.dust.alertTau880,
      onSelect: (sol) => actions.setOption({ dustSol: sol }),
    });
    const days = [...new Set((data.radiation?.series ?? []).map(([utc]) => utc.split(' ')[0]))];
    const dateFormat = new Intl.DateTimeFormat(i18n.lang, { dateStyle: 'medium', timeZone: 'UTC' });
    ctl.solar = h('select', { onchange: (e) => actions.setOption({ radiationDay: e.target.value || null }) },
      h('option', { value: '' }, t('plans.radBackground')),
      days.map((day) => {
        const [year, ordinal] = day.split('-').map(Number);
        return h('option', { value: day, selected: day === o.radiationDay }, dateFormat.format(new Date(Date.UTC(year, 0, ordinal))));
      }));
    ctl.radNote = h('p', { class: 'note', role: 'status' });
    ctl.limit = h('input', { type: 'number', min: 60, max: 480, step: 5, value: o.limitMin, onchange: (e) => { const v = Number(e.target.value); if (Number.isInteger(v) && v >= 60 && v <= 480) actions.setOption({ limitMin: v }); } });
    ctl.pace = h('select', { onchange: (e) => actions.setPace(e.target.value) },
      ...['slow', 'normal', 'fast'].map((k) => h('option', { value: k, selected: state.paceKey === k }, t(`pace.${k}`))));
    ctl.returnPolicy = h('select', { onchange: (e) => actions.setOption({ returnPolicy: e.target.value }) },
      ['advisory', 'fast', 'dust'].map((k) => h('option', { value: k }, t(`plans.returnPolicy.${k}`))));
    ctl.returnLimit = h('input', { type: 'number', min: 1, max: 480, step: 1, onchange: (e) => {
      const value = Number(e.target.value);
      if (Number.isInteger(value) && value >= 1 && value <= 480) actions.setOption({ returnLimitMin: value });
      else e.target.value = actions.returnLimit();
    } });
    verdict = h('div', { class: 'verdict', role: 'status', 'aria-live': 'polite' });
    explainList = h('ul', { class: 'explain' });
    grid = h('table', { class: 'plan-grid' });
    ctl.note = h('p', { class: 'note' });
    el.append(
      h('h2', {}, t('plans.title')),
      h('p', { class: 'lead' }, t('plans.lead')),
      h('label', { class: 'field' }, t('plans.preset'), ctl.preset), ctl.combined,
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn', onclick: download }, t('plans.saveScenario')),
        h('button', { type: 'button', class: 'btn', onclick: () => fileInput.click() }, t('plans.openScenario')),
        fileInput), ctl.files,
      h('label', { class: 'field' }, t('plans.scenario'), ctl.scenario),
      h('label', { class: 'field' }, t('plans.dustSol'), ctl.sol),
      ctl.dust, ctl.note, dustObservations.el,
      h('label', { class: 'field' }, t('plans.radDay'), ctl.solar),
      ctl.radNote,
      (ctl.wayBack = h('a', { class: 'callout way-back', href: '#panel-emergency', hidden: true }, t('plans.wayBack'))),
      h('div', { class: 'field' }, h('label', {}, t('plans.limit'), ' ', ctl.limit), h('label', {}, t('plans.pace'), ' ', ctl.pace)),
      h('label', { class: 'field' }, t('plans.returnPolicy'), ctl.returnPolicy),
      h('label', { class: 'field' }, t('plans.returnLimit'), ctl.returnLimit),
      (exampleResults = h('div', {}, verdict, explainList,
      h('div', { class: 'note' }, t('plans.grid')), grid,
      h('div', { class: 'legend' },
        h('span', {}, h('i', { class: 'sw', style: 'background:var(--ok)' }), t('plans.viable')),
        h('span', {}, h('i', { class: 'sw', style: 'background:var(--warn)' }), t('explain.unknown')),
        ...[1, 2, 3, 4, 5, 6].map((n) => h('span', {}, h('i', { class: 'sw', style: `background:var(--f${n})` }), `${n} ${filterName(i18n, n)}`))))),
    );
    // Sensitivity of the result to the sand assumption
    sensBtn = h('button', { type: 'button', class: 'btn', onclick: actions.runSensitivity }, t('sens.run'));
    sensStatus = h('div', { class: 'status', role: 'status', 'aria-live': 'polite' });
    sensTable = h('table', { class: 'data' });
    sensNote = h('div', { class: 'callout' });
    el.append((sensitivityBlock = h('div', {}, h('h3', { class: 'subhead' }, t('sens.title')), h('p', { class: 'lead' }, t('sens.lead')), h('div', { class: 'btn-row' }, sensBtn), sensStatus, sensTable, sensNote)));
  }

  function updateSensitivity(state) {
    const { t } = i18n;
    const s = state.sensitivity;
    sensBtn.disabled = s.status === 'running';
    sensStatus.textContent = s.status === 'running' ? t('sens.running') : s.status === 'error' ? t('sens.error') : '';
    clear(sensTable);
    sensNote.style.display = 'none';
    const rows = state.sensitivityView;
    if (!rows?.length) return;
    sensTable.append(h('tr', {}, ...['sens.factor', 'sens.out', 'sens.back', 'sens.plan'].map((k) => h('th', { scope: 'col' }, t(k)))));
    for (const r of rows) {
      const plan = r.rec ? `${r.rec.planId} · ${fmtHour(r.rec.departure)}` : t('sens.none');
      sensTable.append(h('tr', {},
        h('td', {}, `×${r.factor}${r.isModel ? ` ${t('sens.model')}` : ''}`),
        h('td', { class: 'mono' }, `${r.outMin.toFixed(1)}′`), h('td', { class: 'mono' }, `${r.backMin.toFixed(1)}′`), h('td', { class: 'mono' }, plan)));
    }
    const plans = new Set(rows.map((r) => (r.rec ? `${r.rec.planId}@${r.rec.departure}` : 'none')));
    sensNote.style.display = '';
    sensNote.className = `callout${plans.size === 1 ? ' ok' : ''}`;
    sensNote.textContent = plans.size === 1 ? t('sens.stable') : t('sens.changes');
  }

  function update(state) {
    const { t } = i18n;
    const { evaluation, explanation } = state;
    if (ctl.dust) {
      const o = state.planOptions;
      ctl.preset.value = scenarioId(o);
      ctl.combined.hidden = !(o.dustStormAlert && o.solarEventAlert);
      ctl.scenario.value = o.weatherScenario;
      ctl.solar.value = o.radiationDay ?? '';
      ctl.limit.value = o.limitMin;
      ctl.pace.value = state.paceKey;
      ctl.returnPolicy.value = state.planOptions.returnPolicy;
      ctl.returnLimit.value = state.planOptions.returnLimitMin;
      ctl.sol.value = state.planOptions.dustSol ?? '';
      dustObservations.select(state.planOptions.dustSol);
      ctl.dust.textContent = t(state.dustInfo?.tau == null ? 'plans.dustStatusUnknown' : state.planOptions.dustStormAlert ? 'plans.dustStatusActive' : 'plans.dustStatusBelow');
      ctl.note.textContent = dustText(i18n, state.dustInfo, data.params);
      const solar = state.solarInfo;
      const rate = Number.isFinite(solar?.peakUGyH) ? solar.peakUGyH.toLocaleString(i18n.lang, { maximumFractionDigits: 2 }) : '';
      const radUnavailable = !Number.isFinite(data.radiation?.backgroundUGyH) ||
        data.radiation.backgroundUGyH < 0 || state.planOptions.radiationDataMissing;
      ctl.radNote.textContent = t(solar?.event ? 'plans.radActive' : radUnavailable ? 'reason.noRadiationData' : rate ? 'plans.radOutside' : 'plans.radReference', { rate });
      if (solar?.count) ctl.radNote.append(' ', t('plans.radCoverage', { count: solar.count, first: solar.firstUtc, last: solar.lastUtc }));
      ctl.wayBack.hidden = !(state.planOptions.dustStormAlert || state.planOptions.solarEventAlert);
    }
    exampleResults.hidden = sensitivityBlock.hidden = state.mode === 'free';
    if (state.mode === 'free') return;
    updateSensitivity(state);
    if (!evaluation) return;
    const rec = evaluation.recommended;
    const insufficient = !rec && evaluation.closest?.status === 'insufficient';
    clear(verdict);
    verdict.className = `verdict ${rec ? 'ok' : insufficient ? 'warn' : 'bad'}`;
    const head = explanation.find((s) => ['recommended', 'postpone', 'insufficient'].includes(s.code));
    verdict.append(h('strong', {}, rec ? t('explain.go') : insufficient ? t('explain.unknown') : t('explain.noGo')),
      h('span', {}, head ? statementText(i18n, head) : ''));
    clear(explainList);
    if (rec) explainList.append(h('li', {}, t('plans.timeBreakdown', {
      walk: Math.round(rec.travelMin), work: Math.round(rec.workMin), airlock: rec.airlockMin,
      reserve: rec.reserveMin, budget: Math.round(rec.totalMin), outside: Math.round(rec.outsideMin),
    })));
    const margin = rec?.returnMargin;
    if (margin) {
      const reason = margin.unreachable ? 'returnUnreachable' : margin.incomplete ? 'returnUnknown'
        : margin.overLimit ? 'returnOverLimit' : 'returnWithin';
      explainList.append(h('li', {}, reasonText(i18n, { code: reason, values: margin }) + '.'));
    }
    for (const st of explanation) if (st !== head) explainList.append(h('li', {}, statementText(i18n, st)));

    clear(grid);
    const hours = evaluation.options.departureHours;
    grid.append(h('tr', {}, h('th', { class: 'row', scope: 'col' }, ''), ...hours.map((x) => h('th', { scope: 'col' }, String(x)))));
    for (const p of params.plans) {
      const row = h('tr', {}, h('th', { class: 'row', scope: 'row', title: planName(i18n, p.id) }, `${p.id} · ${planName(i18n, p.id)}`));
      for (const hr of hours) {
        const r = evaluation.results.find((x) => x.planId === p.id && x.departure === hr);
        const isBest = rec && rec.planId === p.id && rec.departure === hr;
        const label = r.status === 'viable' ? `${fmtHour(hr)} · ${Math.round(r.totalMin)} min`
          : `${fmtHour(hr)} · ${r.status === 'insufficient' ? t('explain.unknown') : filterName(i18n, r.filter)} · ${reasonText(i18n, r.reason)}`;
        const style = r.status === 'rejected' ? `f${r.filter}` : r.status;
        const cell = r.status === 'viable' ? '✓' : r.status === 'insufficient' ? '—' : String(r.filter);
        row.append(h('td', { class: `${style}${isBest ? ' best' : ''}`, title: label, 'aria-label': label }, cell));
      }
      grid.append(row);
    }
  }

  return { build, update };
}

function dustText(i18n, dust, params) {
  const { t, lang } = i18n;
  const threshold = params.dust.alertTau880.toLocaleString(lang);
  if (!dust || dust.tau == null) {
    if (dust?.basis === 'sol-missing') return t('plans.dustMissing', { sol: dust.sol, threshold });
    return t('plans.dustUnavailable', { threshold });
  }
  const tau = dust.tau.toLocaleString(lang, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  if (dust.basis === 'sol') return t('plans.dustSolValue', { tau, sol: dust.sol, ls: dust.ls, n: dust.n, threshold });
  if (dust.basis === 'storm-sols') return t('plans.dustStormValue', { tau, from: params.dust.stormSols[0], to: params.dust.stormSols[1], threshold });
  return t('plans.dustBackgroundValue', { tau, from: params.dust.backgroundSols[0], to: params.dust.backgroundSols[1], threshold });
}
