const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const acorn = require('acorn');

function setup({ fail = false, blocked = false, accepted = true, canCreate = false } = {}) {
  const source = fs.readFileSync('docs/inscriptions-evenements.js', 'utf8');
  const ast = acorn.parse(source, { ecmaVersion: 'latest' });
  const outer = ast.body[0].expression.callee.body.body;
  const names = ['reserveCalendarWindow', 'openCalendarUrl', 'addToCalendar'];
  const declarations = outer.filter(n => n.type === 'VariableDeclaration' &&
    n.declarations.some(d => names.includes(d.id.name))).map(n => source.slice(n.start, n.end)).join('\n');
  const events = [], target = { closed: false, location: { replace: url => events.push(['navigate', url]) },
    close() { this.closed = true; events.push(['close']); } };
  const window = { location: {}, open(url) { events.push(['open', url]); return blocked ? null : target; } };
  const context = vm.createContext({ window, Date,
    getInscriptions: () => [{ inscription_id: 'I1' }], isAcceptedInscription: () => accepted,
    buildCalendarPayload: () => ({ title: 'Test' }), buildGoogleCalendarUrl: () => 'https://calendar.google.com/test',
    hasApi: () => true, api: () => canCreate ? { createCalendarEvent: async () => ({ id: 'C1' }) } : {},
    saveInscriptionOnly: async row => { events.push(['save', row.calendar_statut]); if (fail) throw Error('offline'); },
    setStatus: (message, type) => events.push(['status', type]), renderAll: () => {} });
  vm.runInContext(declarations + '\nthis.run = addToCalendar;', context);
  return { run: context.run, events, window };
}

test('réserve un onglet avant la sauvegarde asynchrone puis ouvre le calendrier', async () => {
  const { run, events } = setup();
  await run('I1');
  assert.deepEqual(events.map(x => x[0]), ['open', 'save', 'status', 'navigate']);
  assert.equal(events[1][1], 'a_synchroniser');
});
test('ferme l’onglet en cas d’échec et signale l’erreur', async () => {
  const { run, events } = setup({ fail: true });
  await run('I1');
  assert.deepEqual(events.map(x => x[0]), ['open', 'save', 'close', 'status']);
});
test('utilise la page courante lorsque les fenêtres sont bloquées', async () => {
  const { run, window } = setup({ blocked: true });
  await run('I1');
  assert.equal(window.location.href, 'https://calendar.google.com/test');
});
test('aucune ouverture pour une inscription non acceptée ou un ajout API', async () => {
  const denied = setup({ accepted: false });
  await denied.run('I1');
  assert.deepEqual(denied.events.map(x => x[0]), ['status']);
  const api = setup({ canCreate: true });
  await api.run('I1');
  assert.deepEqual(api.events.map(x => x[0]), ['save', 'status']);
});
