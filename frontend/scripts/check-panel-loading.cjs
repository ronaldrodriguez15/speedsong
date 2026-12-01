const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
function compile(file, dependencies, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: name => dependencies[name], AbortController, setTimeout, clearTimeout, ...globals });
  return exports;
}
const summary = compile('src/services/panelSummary.ts', {});
let request;
const dependencies = { './posQueue': compile('src/services/posQueue.ts', {}), './api': { api: { get: (...args) => request(...args) }, apiError: error => error.message }, './panelSummary': summary };
const { loadPanelMetric } = compile('src/services/panelLoader.ts', dependencies);
const sources = [{ id: 'bodega', name: 'Bodega' }, { id: 'villa', name: 'Villa' }];
const sales = { total: 10, sale_count: 1, payments: { cash: 7, contado: 3 } };
const load = (metric = 'sales', points = sources, signal = new AbortController().signal, progress = () => {}) => loadPanelMetric(metric, points, 'today', true, signal, progress);
(async () => {
  const { queuedPosQuery } = dependencies['./posQueue'];
  let active = 0, peak = 0, started = 0;
  const queuedController = new AbortController();
  const tasks = Array.from({ length: 8 }, (_, index) => queuedPosQuery(
    index === 7 ? queuedController.signal : new AbortController().signal,
    async () => {
      started++; peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      if (index === 2) throw new Error('Temporary failure releases its slot');
      return index;
    },
  ));
  const settled = Promise.allSettled(tasks);
  queuedController.abort();
  const outcomes = await settled;
  assert.equal(peak, 2);
  assert.equal(started, 7);
  assert.equal(outcomes[2].status, 'rejected');
  assert.equal(outcomes[7].status, 'rejected');
  assert.equal(outcomes[6].status, 'fulfilled');
  let calls = 0;
  const range = { start_date: '2026-11-01', end_date: '2026-11-30' };
  request = async (_, config) => {
    assert.equal(config.params.start_date, range.start_date);
    assert.equal(config.params.end_date, range.end_date);
    return { data: { data: sales } };
  };
  await loadPanelMetric('sales', sources, 'today', true, new AbortController().signal, () => {}, range);
  request = async () => { calls++; return { data: { data: sales } }; };
  let result = await load();
  assert.equal(result.loading, false); assert.equal(result.data.total, 20); assert.equal(calls, 2);
  assert.equal(result.data.payments.contado, 6);

  calls = 0;
  request = async () => { if (++calls === 1) throw Object.assign(new Error('Temporary'), { response: { status: 503 } }); return { data: { data: sales } }; };
  result = await load('sales', sources.slice(0, 1));
  assert.equal(result.data.total, 10); assert.equal(calls, 2);

  calls = 0;
  request = async () => { calls++; throw Object.assign(new Error('Forbidden'), { response: { status: 403 } }); };
  result = await load('sales', sources.slice(0, 1));
  assert.equal(result.loading, false); assert.equal(calls, 1); assert.match(result.error, /Bodega/);

  request = async () => ({ data: { data: {} } });
  result = await load();
  assert.equal(result.loading, false); assert.equal(result.data, undefined); assert.match(result.error, /incompleta/);

  request = async url => {
    if (url.includes('villa')) throw Object.assign(new Error('Offline'), { response: { status: 501 } });
    return { data: { summary: { amount: 15, customer_count: 1 } } };
  };
  result = await load('receivables');
  assert.equal(result.data.summary.amount, 15); assert.equal(result.loading, false); assert.match(result.note, /parcial.*Villa/);

  const updates = [];
  request = async url => {
    if (url.includes('villa')) {
      await new Promise(resolve => setTimeout(resolve, 10));
      throw Object.assign(new Error('Unavailable'), { response: { status: 501 } });
    }
    return { data: { data: sales } };
  };
  result = await loadPanelMetric('sales', sources, 'today', true, new AbortController().signal,
    (note, partial) => updates.push({ note, partial }));
  assert.equal(updates[0].partial.loading, true);
  assert.equal(updates[0].partial.data.total, 10);
  assert.equal(updates[0].partial.error, undefined, 'Do not show failures while other sources are pending');
  assert.equal(result.data.total, 10, 'Keep the successful sources when another source fails');
  assert.match(result.note, /parcial.*Villa/);
  assert.equal(result.error, undefined);

  result = await load('sales', []);
  assert.equal(result.loading, false); assert.match(result.error, /No hay puntos/);

  const controller = new AbortController();
  let progress = 0;
  request = async (_, config) => new Promise((resolve, reject) => {
    config.signal.addEventListener('abort', () => reject(new Error('Canceled')), { once: true });
  });
  const pending = load('sales', sources, controller.signal, () => progress++);
  await new Promise(resolve => setTimeout(resolve, 0));
  controller.abort();
  await pending;
  assert.equal(progress, 0);

  const bounded = compile('src/services/panelLoader.ts', dependencies, { setTimeout: fn => setTimeout(fn, 5) });
  result = await bounded.loadPanelMetric('sales', sources, 'today', true, new AbortController().signal, () => {});
  assert.equal(result.loading, false); assert.match(result.error, /tiempo de espera/);
  console.log('PASS: successful totals, transient retry, permanent errors, malformed data, partial failures, empty sources, cancellation and deadline.');
})().catch(error => { console.error(error); process.exitCode = 1; });
