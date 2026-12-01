const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
let store = new Map();
const exportsObject = {};
// A fresh state initializer simulates the report remount performed by a date change.
const react = {
  createContext: () => ({}), useContext: () => store,
  useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/contexts/ModuleSelectionContext.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, { exports: exportsObject, require: name => name === 'react' ? react : {} });
const { useModuleSelection } = exportsObject;
for (const key of ['point', 'origin', 'destination']) {
  const [, select] = useModuleSelection(key, 'all');
  select('villa');
  assert.equal(useModuleSelection(key, 'all')[0], 'villa', 'Changing dates must retain the selected site');
}
const [, selectTab] = useModuleSelection('pointIndex', 0);
selectTab(3);
selectTab(previous => previous + 1);
assert.equal(useModuleSelection('pointIndex', 0)[0], 4);
store = new Map();
assert.equal(useModuleSelection('point', 'all')[0], 'all', 'Another module/session must not inherit the selection');
console.log('PASS: date remount retains site, index and transfer selections; module isolation.');
