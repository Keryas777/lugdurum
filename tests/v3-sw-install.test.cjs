const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function installFixture(failures) {
  const handlers = {}, calls = new Map();
  let active = 0, peak = 0;
  const self = { registration: { scope: 'https://example.test/docs/' }, location: { origin: 'https://example.test' },
    skipWaiting() {}, addEventListener(type, handler) { handlers[type] = handler; } };
  const caches = { async open(name) { return {
    async addAll() {
      const n = (calls.get(name) || 0) + 1; calls.set(name, n);
      active++; peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      if (name.includes('closure') && n <= failures) throw Error('network');
    },
    async put() {}
  }; } };
  const context = vm.createContext({ self, caches, URL, Request,
    fetch: async () => ({ ok: true }), setTimeout: resolve => resolve() });
  vm.runInContext(fs.readFileSync('docs/sw.js', 'utf8'), context);
  let pending;
  handlers.install({ waitUntil(promise) { pending = promise; } });
  return { pending, calls, peak: () => peak };
}
test('installation PWA limite les groupes et reprend une erreur transitoire', async () => {
  const fixture = installFixture(1);
  await fixture.pending;
  assert.equal(fixture.calls.size, 10);
  assert.equal([...fixture.calls.entries()].find(([name]) => name.includes('closure'))[1], 2);
  assert.ok(fixture.peak() <= 2);
});
test('une erreur persistante empêche l’activation du nouveau cache', async () => {
  const fixture = installFixture(5);
  await assert.rejects(fixture.pending, /network/);
  assert.equal([...fixture.calls.entries()].find(([name]) => name.includes('closure'))[1], 3);
});
