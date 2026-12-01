const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/services/dateRange.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: exportsObject });
const { getDateRange, setDateRange, clearDateRanges, todayRange } = exportsObject;
const plain = value => JSON.parse(JSON.stringify(value));
const cierre = { start_date: '2026-12-01', end_date: '2026-12-01' };
const gastos = { start_date: '2026-11-01', end_date: '2026-11-30' };
setDateRange('/cierre', cierre);
assert.deepEqual(plain(getDateRange('/gastos')), plain(todayRange()));
assert.deepEqual(plain(getDateRange('/registro')), plain(todayRange()));
setDateRange('/gastos', gastos);
assert.deepEqual(plain(getDateRange('/cierre')), cierre);
assert.deepEqual(plain(getDateRange('/gastos')), gastos);
setDateRange('/gastos', {});
assert.deepEqual(plain(getDateRange('/gastos')), {});
assert.deepEqual(plain(getDateRange('/cierre')), cierre);
getDateRange('/cierre').start_date = '1999-01-01';
assert.deepEqual(plain(getDateRange('/cierre')), cierre);
cierre.start_date = '1999-01-01';
assert.equal(getDateRange('/cierre').start_date, '2026-12-01');
clearDateRanges();
assert.deepEqual(plain(getDateRange('/cierre')), plain(todayRange()));
assert.deepEqual(plain(getDateRange('/gastos')), plain(todayRange()));
console.log('PASS: module date isolation, clearing, restoring and immutable request snapshots.');
