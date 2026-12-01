import { h } from '../../shared/dom.js';

const MOLA = 'https://pds-geosciences.wustl.edu/missions/mgs/megdr.html';
const GEOLOGY = 'https://pubs.usgs.gov/sim/3292/';

export function surveyEvidence(i18n, site) {
  const { t } = i18n;
  const level = site?.key === 'jezero' ? 'eva' : site ? 'regional' : 'orbital';
  const resolution = site?.overviewM?.map((n) => n.toLocaleString(i18n.lang)).join(' × ');
  const credit = site?.credit ?? 'NASA PDS · MOLA';
  return h('div', { class: 'survey-evidence' },
    h('strong', {}, t(`review.level.${level}`)),
    h('span', {}, t(`review.coverage.${level}`, { resolution })),
    h('span', {}, t(`review.use.${level}`)),
    h('div', { class: 'survey-evidence-links' },
      h('a', { href: site?.catalog ?? MOLA, rel: 'noopener', target: '_blank' }, credit),
      site?.key === 'jezero' ? null : h('a', { href: GEOLOGY, rel: 'noopener', target: '_blank' }, t('review.globalGeology'))));
}

export function surveyComparison(i18n, sites) {
  const { t } = i18n;
  const list = h('details', { class: 'survey-compare' }, h('summary', {}, t('review.compareAreas')));
  for (const site of sites) {
    list.append(h('section', {}, h('h3', {}, t(`place.${site.key}`)),
      h('p', {}, t(`survey.note.${site.key}`)), surveyEvidence(i18n, site)));
  }
  return list;
}
