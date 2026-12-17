const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('les utilitaires purs V3 reproduisent les fonctions Apps Script sur des entrées synthétiques', async () => {
  const port = await import('../worker/legacy-utils.mjs');
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync('apps-script/09_utils.js', 'utf8'), context);
  const items = [{ id: 'a', n: '1,5' }, { id: 'b', n: 2 }, { id: 'a', n: '' }, { n: 4 }];
  const cases = {
    utilsString: [[null], [0], ['  été  ']], utilsNumber: [['1 234,5'], ['invalide', -1], [null]],
    utilsBoolean: [['validée'], ['annulée'], ['inconnu', true], [2]], utilsArray: [[items], [null]],
    utilsObject: [[{}], [items]], hasOwn: [[{ a: 1 }, 'a'], [null, 'x']], isBlank: [[null], ['  '], [0]],
    coalesce: [[null, '', 0, 'a'], [undefined]], parseJson: [['{"a":1}'], ['oops', false], [items]],
    parseJsonArray: [['[1]'], ['{}']], parseJsonObject: [['{"a":1}'], ['[]']],
    stringifyJsonCell: [[null], ['abc'], [items]], normalizeText: [[' ÉTÉ '], [0]],
    normalizeKey: [[' À B-c! ']], slugify: [[' ÉTÉ doux ', 'X', 5], ['', 'fallback']],
    indexBy: [[items, 'id']], groupBy: [[items, 'id'], [items, x => x.n]],
    uniqueBy: [[items, 'id']], mergeByKey: [[items.slice(0, 2), items.slice(2), 'id']],
    chunkArray: [[items, 2], [items, 0]], sumBy: [[items, 'n'], [items, x => x.n]],
    cleanObject: [[{ a: undefined, b: null, c: 0 }]], removeEmptyKeys: [[{ a: '', b: null, c: 0 }]],
    pickKeys: [[{ a: 1, b: 2 }, ['a']]], omitKeys: [[{ a: 1, b: 2 }, ['a']]], shallowClone: [[{ a: 1 }]]
  };
  const aliases = { toArray_: 'utilsArray', toObject_: 'utilsObject', toString_: 'utilsString', toNumber_: 'utilsNumber',
    toBoolean_: 'utilsBoolean', parseJson_: 'parseJson', parseJsonArray_: 'parseJsonArray', parseJsonObject_: 'parseJsonObject',
    normalizeKey_: 'normalizeKey', slugify_: 'slugify', chunkArray_: 'chunkArray', indexBy_: 'indexBy',
    groupBy_: 'groupBy', uniqueBy_: 'uniqueBy', cleanObject_: 'cleanObject', removeEmptyKeys_: 'removeEmptyKeys' };
  const plain = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  for (const [name, samples] of Object.entries(cases)) {
    for (const args of samples) assert.deepEqual(plain(port[name](...args)), plain(context[name](...args)), name);
  }
  for (const [alias, name] of Object.entries(aliases)) {
    for (const args of cases[name]) assert.deepEqual(plain(port[alias](...args)), plain(context[alias](...args)), alias);
  }
  assert.equal(Object.keys(port).length, Object.keys(cases).length + Object.keys(aliases).length);
});
