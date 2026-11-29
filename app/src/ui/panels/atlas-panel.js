import { clear, h } from '../../shared/dom.js';

export function createAtlasPanel(el, { i18n, actions, regions }) {
  let current;
  function build() { current = null; }
  function update(state) {
    const key = state.atlasRegion;
    el.hidden = !key;
    if (!key || [key, state.atlasLayer, state.atlasGeology, state.atlasProbe].every((value, i) => value === current?.[i])) return;
    current = [key, state.atlasLayer, state.atlasGeology, state.atlasProbe];
    const { t } = i18n, entry = regions[key];
    const focusId = el.contains(document.activeElement) ? document.activeElement.id : '';
    const name = (id) => t(id === 'gale' ? 'atlas.gale' : 'atlas.arcadia');
    clear(el);
    const sources = h('div', { class: 'atlas-sources' },
      h('p', { class: 'note' }, entry.credit),
      h('p', {}, h('a', { href: entry.catalog, target: '_blank', rel: 'noopener' }, t('atlas.source'))),
      h('p', { class: 'note' }, entry.products.join(' · ')));
    if (key === 'arcadia') sources.append(h('p', {}, h('a', {
      href: 'https://www.jpl.nasa.gov/images/pia26045-swim-map-shows-subsurface-water-ice-on-mars/',
      target: '_blank', rel: 'noopener' }, t('atlas.ice'))));
    const bases = ['relief','slope','ortho'].map((layer) => h('button', { class: 'btn', type: 'button',
      id: 'atlas-show-' + layer, 'aria-pressed': String(state.atlasLayer === layer), onclick: () => actions.setAtlasLayer(layer) }, t(`atlas.layer.${layer}`)));
    const legends = h('div', { class: 'atlas-legend' });
    if (state.atlasLayer === 'relief') legends.append(
      h('div', { class: 'atlas-gradient', 'aria-hidden': 'true' }),
      h('div', { class: 'atlas-range' }, h('span', {}, entry.elevationM[0] + ' m'), h('span', {}, entry.elevationM[1] + ' m')));
    if (state.atlasLayer === 'slope') legends.append(h('ul', { class: 'list' },
      [['#79d5a1','< 5°'], ['#efc864','5–<10°'], ['#f29654','10–<20°'], ['#b14941','≥ 20°']].map(([color, label]) =>
        h('li', {}, h('i', { style: 'background:' + color }), label))));
    if (state.atlasGeology) legends.append(
      h('h3', {}, t('atlas.geology')), h('p', { class: 'note' }, t('atlas.geologyScale')),
      h('ul', { class: 'list' }, entry.geologyUnits.map((unit) => h('li', {},
        h('i', { style: 'background:' + unit.color }), unit[i18n.lang]))),
      h('a', { href: 'https://pubs.usgs.gov/sim/3292/', target: '_blank', rel: 'noopener' }, 'Tanaka et al. · USGS SIM 3292'));
    const probe = state.atlasProbe;
    const value = probe?.value;
    const probeText = !probe ? t('atlas.pick') : probe.status === 'loading' ? t('atlas.loadingSample')
      : probe.status === 'error' ? t('atlas.sampleError') : value ? t('atlas.sampleValue', {
        z: Math.round(value.elevationM), slope: value.slopeDeg ?? '—', unit: value.unit?.[i18n.lang] ?? '—',
      }) : t('atlas.sampleOutside');
    el.append(h('h2', {}, t('atlas.title')),
      h('label', { class: 'field' }, t('atlas.region'), h('select', { id: 'atlas-region-select', onchange: (e) => actions.showAtlas(e.target.value) },
        Object.keys(regions).map((id) => h('option', { value: id, selected: id === key }, name(id))))),
      h('h3', {}, name(key)), h('p', { class: 'lead' }, t(key === 'gale' ? 'atlas.galeLead' : 'atlas.arcadiaLead')),
      h('p', { class: 'note' }, t('atlas.resolution', { native: entry.nativeM.toFixed(2), x: entry.overviewM[0], y: entry.overviewM[1] })),
      h('div', { class: 'seg', role: 'group', 'aria-label': t('atlas.layer.label') }, bases),
      h('label', { class: 'field' }, h('input', { type: 'checkbox', id: 'atlas-geology-toggle', checked: state.atlasGeology, onchange: (e) => actions.setAtlasGeology(e.target.checked) }), t('atlas.geology')),
      legends, h('p', { role: 'status', class: 'note' }, probeText), h('p', { class: 'callout' }, t('atlas.context')), sources,
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => actions.planInAtlas(key) }, t('world.planHere')));
    if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  }
  return { build, update };
}
