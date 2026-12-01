const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/services/transferMatch.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: exportsObject, DOMException });
const { findTransferMatch } = exportsObject;
const source = { id: 'bodega:1', reference: 'REF-1', name: 'Producto', total: 12, price: 100 };
const target = { ...source, id: 'villa:9', total: 3, price: 120 };
const signal = () => new AbortController().signal;
(async () => {
  const pages = [];
  const result = await findTransferMatch(source, async (query, field, page) => {
    assert.equal(query, 'REF-1'); assert.equal(field, 'product_id'); pages.push(page);
    return page === 1 ? { rows: [{ ...target, reference: 'REF-10' }], has_more: true } : { rows: [target], has_more: false };
  }, signal());
  assert.equal(result.status, 'found'); assert.equal(result.product.id, 'villa:9');
  assert.equal(result.product.total, 3); assert.equal(result.product.price, 120);
  assert.deepEqual(pages, [1, 2]);
  const ambiguous = await findTransferMatch(source, async (_, __, page) => ({ rows: [{ ...target, id: `villa:${page}` }], has_more: page === 1 }), signal());
  assert.equal(ambiguous.status, 'ambiguous');
  const wrongReference = await findTransferMatch(source, async () => ({ rows: [{ ...target, reference: 'OTHER' }], has_more: false }), signal());
  assert.equal(wrongReference.status, 'not_found');
  const byName = await findTransferMatch({ ...source, reference: '' }, async (_, field) => {
    assert.equal(field, 'name'); return { rows: [{ ...target, name: ' producto ' }], has_more: false };
  }, signal());
  assert.equal(byName.status, 'found');
  const controller = new AbortController();
  await assert.rejects(findTransferMatch(source, async () => {
    controller.abort(); return { rows: [target], has_more: false };
  }, controller.signal), error => error.name === 'AbortError');
  console.log('PASS: automatic destination matching, pagination, exact identity, ambiguity, name fallback and cancellation.');
})().catch(error => { console.error(error); process.exitCode = 1; });
