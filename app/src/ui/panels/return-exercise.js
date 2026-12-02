import { h } from '../../shared/dom.js';

const number = (initial, min, max) => h('input', { type: 'number', value: initial, min, max, step: 1, required: true });

export function createReturnExercise({ i18n, actions }) {
  const { t } = i18n;
  const position = number(0, 0, 0);
  const uncertainty = number(25, 0, 250);
  const remaining = number(55, 1, 480);
  const entry = number(8, 0, 120);
  const reserve = number(10, 0, 120);
  const pace = h('select', {}, [0, 25, 50].map(percent =>
    h('option', { value: percent }, t('exercise.paceValue', { percent }))));
  const condition = h('select', {}, [
    ['normal', 'emergency.compareNormal'], ['dust', 'emergency.dustShort'], ['solar', 'emergency.sepShort'],
  ].map(([value, key]) => h('option', { value }, t(key))));
  const output = h('div', { class: 'exercise-output', role: 'status' });
  const offlineStatus = h('span', { role: 'status' });
  const offlineBtn = h('button', { type: 'button', class: 'btn', onclick: prepareOffline }, t('exercise.save'));
  const run = h('button', { class: 'btn btn-primary', type: 'submit', disabled: true }, t('exercise.run'));
  const field = (key, input) => h('label', { class: 'field' }, t(key), input);
  const form = h('form', { onsubmit: compute, oninput: invalidate },
    h('div', { class: 'exercise-fields' },
      field('exercise.position', position), field('exercise.uncertainty', uncertainty),
      field('exercise.remaining', remaining), field('exercise.entry', entry),
      field('exercise.reserve', reserve), field('exercise.pace', pace), field('exercise.condition', condition)),
    run);
  const root = h('details', { id: 'return-exercise', class: 'return-exercise' },
    h('summary', {}, t('exercise.title')), h('p', { class: 'note' }, t('exercise.description')),
    h('div', { class: 'exercise-offline' }, offlineBtn, offlineStatus), form, output);
  let prepared, sequence = 0, hasMapResult = false, running = false;

  const serviceWorkers = navigator.serviceWorker;
  if (serviceWorkers) {
    if (serviceWorkers.controller) showSaved();
    else serviceWorkers.getRegistration().then(reg => { if (reg?.active) showSaved(); }).catch(() => {});
  } else {
    offlineBtn.hidden = true;
    offlineStatus.textContent = t('exercise.offlineUnavailable');
  }

  function showSaved() {
    offlineBtn.hidden = true;
    offlineStatus.textContent = t('exercise.saved');
  }

  async function prepareOffline() {
    offlineBtn.disabled = true;
    offlineStatus.textContent = t('exercise.downloading');
    let timer;
    try {
      const reg = await serviceWorkers.register('offline-worker.js');
      const worker = reg.installing ?? reg.waiting;
      if (worker) await new Promise((resolve, reject) => {
        const check = () => {
          if (worker.state === 'redundant' || worker.state === 'activated') {
            worker.removeEventListener('statechange', check);
            if (worker.state === 'activated') resolve();
            else reject(new Error('Offline package installation failed'));
          }
        };
        timer = setTimeout(() => { worker.removeEventListener('statechange', check); reject(new Error('Offline activation timed out')); }, 90000);
        worker.addEventListener('statechange', check);
        check();
      });
      if (!reg.active) throw new Error('Offline package inactive');
      showSaved();
    } catch {
      offlineStatus.textContent = t('exercise.saveError');
      offlineBtn.disabled = false;
    } finally { clearTimeout(timer); }
  }

  function invalidate(event) {
    sequence++;
    output.replaceChildren();
    running = false;
    run.disabled = !prepared;
    if (hasMapResult) {
      hasMapResult = false;
      if (event) actions.showExerciseRoute(null);
    }
  }

  function update(next) {
    if (next === prepared) return;
    prepared = next;
    invalidate();
    const max = prepared ? Math.floor(prepared.timeline.distanceM) : 0;
    position.max = String(max);
    position.value = String(prepared ? Math.round(max * 0.3) : 0);
  }

  async function compute(event) {
    event.preventDefault();
    if (!prepared || running) return;
    const id = ++sequence;
    running = true;
    run.disabled = true;
    output.textContent = t('exercise.calculating');
    const input = {
      distanceM: position.valueAsNumber, uncertaintyM: uncertainty.valueAsNumber,
      suitMinutes: remaining.valueAsNumber, entryMinutes: entry.valueAsNumber,
      reserveMinutes: reserve.valueAsNumber, timeFactor: 1 + Number(pace.value) / 100,
    };
    const alerts = { dust: condition.value === 'dust', sep: condition.value === 'solar' };
    try {
      const result = await actions.evaluateReturnExercise(prepared, input, alerts);
      if (id !== sequence) return;
      const format = (value) => value.toLocaleString(i18n.lang, { maximumFractionDigits: 1 });
      const finite = Number.isFinite(result.marginMin);
      // Round the displayed margin toward the less favourable result.
      const margin = finite && Math.floor(result.marginMin * 10) / 10;
      output.replaceChildren(
        h('strong', { class: 'exercise-margin', 'data-status': result.status },
          t(finite && margin === 0 ? 'exercise.margin.zero' : `exercise.margin.${result.status}`, { min: finite ? format(Math.abs(margin)) : '' })),
        h('p', { class: 'note' }, t('exercise.interval', { first: format(result.first), last: format(result.last) })),
        finite && h('p', {}, t('exercise.breakdown', { walk: format(result.walkMin), inside: format(result.insideMin), reserve: format(input.reserveMinutes) })),
        result.route.choice?.coords && h('button', { type: 'button', class: 'btn', onclick: actions.fitExerciseRoute }, t('exercise.showRoute')));
      hasMapResult = true;
      actions.showExerciseRoute(result.route);
    } catch {
      if (id === sequence) output.textContent = t('exercise.error');
    } finally { if (id === sequence) { running = false; run.disabled = false; } }
  }

  return { root, update };
}
