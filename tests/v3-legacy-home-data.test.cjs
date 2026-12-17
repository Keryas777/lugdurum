const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const acorn = require('acorn');

function functions(file) {
  const ast = acorn.parse(fs.readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
  return new Map(ast.body.map(n => n.type === 'ExportNamedDeclaration' ? n.declaration : n)
    .filter(n => n?.type === 'FunctionDeclaration').map(n => [n.id.name, n]));
}
function shape(node) {
  return JSON.stringify(node, (key, value) => ['start', 'end', 'loc', 'raw'].includes(key) ? undefined : value);
}
test('les fonctions de projection inchangées restent identiques à leur source', () => {
  const source = functions('apps-script/04_home_data.js');
  const port = functions('worker/home-data.mjs');
  const adapted = new Set(['getHomeData_', 'loadHomeTablesHomeData_', 'readOptionalHomeTableHomeData_',
    'buildHomeWatchItemsHomeData_', 'formatDisplayDateHomeData_', 'getTodayIsoHomeData_', 'getTimezoneHomeData_']);
  assert.equal(source.size, 58);
  for (const [name, node] of source) {
    if (!adapted.has(name)) assert.equal(shape(port.get(name)), shape(node), name);
  }
  assert.equal(source.size - adapted.size, 51);
});

test('la projection accueil reproduit les parcours synthétiques historiques', async () => {
  const { buildHomeDataResponse_ } = await import('../worker/home-data.mjs');
  const today = '2026-12-17';
  const tables = {
    inscriptions: [{ inscription_id: 'INS_1', nom: 'Marché proposé', date_debut: today, statut: 'en_attente' }],
    events: [{ mission_id: 'EVT_1', nom: 'Marché test', date_debut: today, date_fin: today, statut: 'confirme' }],
    stockMissions: [{ mission_id: 'MST_1', evenement_id: 'EVT_1', nom: 'Stock test', statut: 'prepare' }],
    journees: [{ journee_id: 'J1', mission_id: 'EVT_1', stock_mission_id: 'MST_1', date: today,
      statut: 'en_cours', vendeurs_autorises: '[{"user_id":"U1"}]' }],
    transactions: [{ transaction_id: 'T1', journee_id: 'J1', total_encaisse_ttc: 42, statut: 'paye' }],
    mouvementsStock: [{ mouvement_id: 'M1', stock_mission_id: 'MST_1', journee_id: 'J1', type_mouvement: 'initial' }]
  };
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [today + 'T12:00:00Z'])); }
    static now() { return Date.parse(today + 'T12:00:00Z'); }
  }
  const formatDate = (date, zone, pattern) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('fr-CA', { timeZone: zone, year: 'numeric',
      month: '2-digit', day: '2-digit' }).formatToParts(date).map(x => [x.type, x.value]));
    return pattern === 'dd/MM/yyyy' ? [parts.day, parts.month, parts.year].join('/') :
      [parts.year, parts.month, parts.day].join('-');
  };
  const lookup = { inscriptions: 'inscriptions', missions: 'events', missionsStock: 'stockMissions',
    journees: 'journees', transactions: 'transactions', mouvementsStock: 'mouvementsStock' };
  const context = vm.createContext({ Date: FixedDate, Utilities: { formatDate },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSpreadsheetTimeZone: () => 'Europe/Paris' }) },
    readSheetRows_: key => tables[lookup[key]] });
  vm.runInContext(fs.readFileSync('apps-script/04_home_data.js', 'utf8'), context);
  const plain = value => JSON.parse(JSON.stringify(value));
  for (const params of [{}, { selected_type: 'mission', selected_id: 'EVT_1' },
    { work_context: true, user_id: 'U1' }, { work_context: true, current_user_id: 'U1',
      selected_day_id: 'J1', manual_day_selection: true }, { work_context: true, user_id: 'U2' }]) {
    const expected = plain(context.getHomeData_({ ...params, today }));
    const actual = plain(buildHomeDataResponse_({ ...params, today }, tables));
    // D1 uses bounded reads, so the complete historical transaction index is deliberately unavailable.
    for (const key of ['generated_at', 'duration_ms', 'transactionIds', 'transaction_ids',
      'transaction_ids_complete', 'remote_transaction_index_complete', 'watchItems']) {
      delete expected[key]; delete actual[key];
    }
    assert.deepEqual(actual, expected, JSON.stringify(params));
  }
});
