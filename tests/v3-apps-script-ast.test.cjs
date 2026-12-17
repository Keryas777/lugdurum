const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { audit } = require('../ops/audit-v3-apps-script-ast.cjs');

test('l’AST couvre chaque emplacement de l’inventaire Apps Script', () => {
  const report = audit();
  assert.equal(report.ast_count, 817);
  assert.equal(report.csv_count, 817);
  assert.deepEqual(report.ast_missing_from_csv, []);
  assert.deepEqual(report.csv_missing_from_ast, []);
  assert.equal(report.duplicate_csv_locations, 0);
  assert.deepEqual(report.duplicate_globals.map(x => x.name), ['withDocumentLock_']);
});

test('les deux déclarations historiques de verrou diffèrent sur le délai et la libération', () => {
  const sources = ['02_sheets_core.js', '09_utils.js'].map(name =>
    fs.readFileSync('apps-script/' + name, 'utf8'));
  const acorn = require('acorn');
  const functions = sources.map(source => {
    const ast = acorn.parse(source, { ecmaVersion: 'latest' });
    const node = ast.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === 'withDocumentLock_');
    return source.slice(node.start, node.end);
  });
  const calls = [];
  const lock = { waitLock: ms => calls.push(ms), releaseLock: () => { calls.push('release'); throw Error('release'); } };
  const ctx = vm.createContext({ LockService: { getDocumentLock: () => lock },
    withDocumentLock: (callback, timeout) => { calls.push(timeout); return callback(); } });
  vm.runInContext(functions[0], ctx);
  assert.equal(ctx.withDocumentLock_(() => 42, 123), 42);
  assert.deepEqual(calls, [30000, 'release']);
  calls.length = 0;
  vm.runInContext(functions[1], ctx);
  assert.equal(ctx.withDocumentLock_(() => 42, 123), 42);
  assert.deepEqual(calls, [123]);
  const utils = sources[1];
  const ast = acorn.parse(utils, { ecmaVersion: 'latest' });
  const node = ast.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === 'withDocumentLock');
  vm.runInContext(utils.slice(node.start, node.end), ctx);
  assert.throws(() => ctx.withDocumentLock_(() => 42, 123), /release/);
});
