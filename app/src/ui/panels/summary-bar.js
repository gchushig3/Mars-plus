// AI-assisted (Claude). Reviewed by the MARS+ team.
// Sticky GO / NO-GO bar at the top of the side panel: the answer first, details below.
import { h, clear } from '../../shared/dom.js';
import { fmt, fmtLocalHour } from '../../shared/format.js';
import { planName, reasonText } from './common.js';

export function createSummaryBar(el, { i18n }) {
  return {
    build() {},
    update(state) {
      const { t } = i18n;
      const free = state.mode === 'free';
      const ev = free ? state.freeEvaluation?.evaluation : state.evaluation;
      if (!ev) { clear(el); el.className = ''; return; }
      const rec = ev.recommended;
      const insufficient = !rec && ev.closest?.status === 'insufficient';
      clear(el);
      el.className = `summary ${rec ? 'ok' : insufficient ? 'warn' : 'bad'}`;
      const returns = ev.returnScenarios;
      const returnNote = returns && Object.values(returns).some(({ status }) => status !== 'within');
      el.append(
        h('div', { class: 'summary-heading' },
          h('strong', {}, rec ? t('review.nominal') : insufficient ? t('explain.unknown') : t('explain.noGo')),
          h('span', {}, rec ? (free ? t('free.title') : t('summary.plan', { planId: rec.planId, planName: planName(i18n, rec.planId) }))
            : insufficient ? reasonText(i18n, ev.closest.reason) : t('summary.noGo')),
          h('a', { href: free ? '#panel-free' : '#panel-plans' }, t('summary.why'))));
      if (rec) {
        const metrics = [
          ['departure', fmtLocalHour(rec.departure)],
          ['return', fmtLocalHour(rec.returnHour)],
          ['budget', fmtLocalHour(rec.budgetEndHour)],
          ['dose', `${fmt(rec.doseUGy, 0)} µGy`],
        ];
        el.append(h('dl', { class: 'summary-metrics' }, metrics.map(([key, value]) =>
          h('div', {}, h('dt', {}, t(`summary.${key}`)), h('dd', { class: 'mono' }, value)))));
        if (returnNote) el.append(h('p', { class: 'summary-return' }, t('review.checkReturn')));
      }
    },
  };
}
