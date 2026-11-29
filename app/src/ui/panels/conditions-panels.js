// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// Weather (MEDA) and radiation (RAD) panels.
import { h, s, clear } from '../../shared/dom.js';
import { fmt } from '../../shared/format.js';
import { renderWeatherChart } from '../charts/weather-chart.js';
import { renderDoseChart } from '../charts/dose-chart.js';


export function createWeatherPanel(el, { i18n, data }) {
  let svg;
  function build() {
    const { t } = i18n;
    clear(el);
    svg = null;
    if (!data.weather?.hours?.length) {
      el.append(h('h2', {}, t('weather.title')), h('p', { class: 'note' }, t('weather.unavailable')));
      return;
    }
    svg = s('svg', { class: 'chart', role: 'img' });
    el.append(h('h2', {}, t('weather.title')), h('p', { class: 'lead' }, t(data.site.sharedConditionsSite ? 'weather.shared' : 'weather.lead')), svg,
      h('div', { class: 'legend' },
        h('span', {}, h('i', { class: 'ln', style: 'background:#e0a98b' }), t('weather.typical')),
        h('span', {}, h('i', { class: 'ln', style: 'background:repeating-linear-gradient(90deg,#c2a198 0 4px,transparent 4px 7px)' }), t('weather.worst')),
        h('span', {}, h('i', { class: 'sw', style: 'background:#4a3f3a' }), t('weather.wind')),
        h('span', {}, h('i', { class: 'ln', style: 'background:repeating-linear-gradient(90deg,#a2453e 0 3px,transparent 3px 7px)' }), t('weather.threshold'))),
      h('p', { class: 'note' }, t('weather.note')));
  }
  function update(state) {
    if (!svg) return;
    const rec = (state.mode === 'free' ? state.freeEvaluation?.evaluation : state.evaluation)?.recommended;
    renderWeatherChart(svg, data.weather, { band: rec ? [rec.departure, rec.budgetEndHour] : null, minC: state.planOptions.minGroundTempC, title: i18n.t('weather.title') });
  }
  return { build, update };
}

export function createRadiationPanel(el, { i18n, data, radiationReplay }) {
  let svg, evaLine, selectedDay;
  const rad = data.radiation;
  function build() {
    const { t } = i18n;
    clear(el);
    svg = evaLine = null;
    if (!rad?.series?.length || !Number.isFinite(rad.backgroundUGyH) || rad.backgroundUGyH <= 0 || !Number.isFinite(rad.event?.maxUGyH)) {
      el.append(h('h2', {}, t('radiation.title')), h('p', { class: 'note' }, t('reason.noRadiationData')));
      return;
    }
    svg = s('svg', { class: 'chart', role: 'img' });
    selectedDay = undefined;
    evaLine = h('p', { class: 'note', style: 'color:var(--text)' });
    el.append(h('h2', {}, t('radiation.title')), h('p', { class: 'lead' }, t('radiation.lead')), svg,
      h('div', { class: 'legend' },
        h('span', {}, h('i', { class: 'ln', style: 'background:repeating-linear-gradient(90deg,#9e8f88 0 3px,transparent 3px 7px)' }), t('radiation.background', { bg: fmt(rad.backgroundUGyH, 1) })),
        h('span', {}, h('i', { class: 'ln', style: 'background:#ff8a80' }), t('radiation.event', { max: fmt(rad.event.maxUGyH, 1), ratio: fmt(rad.event.maxUGyH / rad.backgroundUGyH, 1) }))),
      evaLine, h('p', { class: 'note' }, t('radiation.note')));
    const headers = ['radiation.dateUtc', 'radiation.count', 'radiation.spacing', 'radiation.mean', 'radiation.max'];
    el.append(h('details', { class: 'mission-details' }, h('summary', {}, t('radiation.replayTitle')),
      h('p', { class: 'note' }, t('radiation.replayNote')),
      h('div', { class: 'comparison-scroll', tabindex: 0, role: 'region', 'aria-label': t('radiation.replayTitle') },
        h('table', { class: 'data' },
          h('thead', {}, h('tr', {}, headers.map((key) => h('th', { scope: 'col' }, t(key))))),
          h('tbody', {}, radiationReplay.map((row) => h('tr', {},
            h('th', { scope: 'row' }, row.day),
            [row.count, fmt(row.medianSpacingMin, 1), fmt(row.meanUGyH, 2), fmt(row.peakUGyH, 2)].map((v) => h('td', {}, v))))))),
      h('ul', { class: 'list' },
        h('li', {}, h('a', { href: 'https://pds-ppi.igpp.ucla.edu/data/MSL-M-RAD-3-RDR-V1.0/DATA/SOL_03193_03289/',
          target: '_blank', rel: 'noopener' }, t('radiation.radProducts'))),
        h('li', {}, h('a', { href: 'https://doi.org/10.1029/2023GL103069',
          target: '_blank', rel: 'noopener' }, t('radiation.eventStudy'))),
        h('li', {}, h('a', { href: 'https://kauai.ccmc.gsfc.nasa.gov/CMEscoreboard/prediction/detail/1391',
          target: '_blank', rel: 'noopener' }, t('radiation.donkiContext'))))));
  }
  function update(state) {
    if (!evaLine || !svg) return;
    if (selectedDay !== state.solarInfo?.day) {
      selectedDay = state.solarInfo?.day;
      renderDoseChart(svg, rad, i18n.t('radiation.title'), { day: selectedDay, lang: i18n.lang });
    }
    const rec = (state.mode === 'free' ? state.freeEvaluation?.evaluation : state.evaluation)?.recommended;
    evaLine.textContent = rec
      ? i18n.t('radiation.eva', { dose: fmt(rec.doseUGy, 0), outsideMin: fmt(rec.outsideMin, 0), share: fmt(rec.outsideShareOfSol * 100, 0) })
      : i18n.t('radiation.noEva');
  }
  return { build, update };
}
