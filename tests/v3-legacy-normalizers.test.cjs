const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('les normaliseurs V3 reproduisent les fonctions historiques sur des lignes synthétiques', async () => {
  const port = await import('../worker/legacy-normalizers.mjs');
  const formatDate = date => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric',
      month: '2-digit', day: '2-digit' }).formatToParts(date).map(x => [x.type, x.value]));
    return p.year + '-' + p.month + '-' + p.day;
  };
  const ctx = vm.createContext({ Date, Utilities: { formatDate }, Session: { getScriptTimeZone: () => 'Europe/Paris' } });
  vm.runInContext(fs.readFileSync('apps-script/08_normalizers.js', 'utf8'), ctx);
  const row = { mission_id: 'M1', stock_mission_id: 'S1', journee_id: 'J1', sku_id: 'SKU1',
    parfum_code: 'vt', format_cl: '50', quantite: '2', prix_ttc: '12,5', actif: 'oui',
    date: '2026-12-17', created_at: new Date('2026-12-17T23:30:00Z'), vendeurs_prevus: '["U1"]',
    paiement_statut: 'PAYE', detail_ticket: '[{"sku":"SKU1"}]', nom: ' Test ' };
  const tables = ['inscriptions', 'missions', 'missionsStock', 'journees', 'catalogue', 'offres_vente',
    'transactions', 'ventes_lignes', 'mouvements_stock', 'frais', 'stock_preparations',
    'stock_preparation_lines', 'clients', 'commandes_pro', 'commandes_pro_lignes', 'documents',
    'referentiel', 'recettes', 'recettes_lignes', 'inconnu'];
  const plain = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  for (const table of tables) {
    for (const value of [row, {}, { actif: 'annulée', montant: '1 234,50', date: new Date('2026-06-01T22:30:00Z') }]) {
      assert.deepEqual(plain(port.normalizeSheetRow(table, value, 2)), plain(ctx.normalizeSheetRow(table, value, 2)), table);
      assert.deepEqual(plain(port.normalizeSheetRows(table, [value])), plain(ctx.normalizeSheetRows(table, [value])), table);
    }
  }
  const args = {
    normalizeRowsForTable: ['catalogue', [row]], normalizeRowsForSheetKey: ['catalogue', [row]],
    normalizeSheetRows: ['catalogue', [row]], normalizeSheetRows_: ['catalogue', [row]],
    normalizeSheetRow: ['catalogue', row, 2], normalizeSheetRow_: ['catalogue', row, 2],
    normalizeCoreDataPayload: [{ catalogue: [row] }], normalizeCoreDataPayload_: [{ catalogue: [row] }],
    normalizersHasOwn_: [row, 'nom'], normalizersCleanObject_: [row]
  };
  for (const [name, fn] of Object.entries(port)) {
    if (typeof fn !== 'function') continue;
    const values = args[name] || (/Row$/.test(name) ? [row, 2] : [name.includes('IsoDate') ? row.created_at : '  validée  ', false]);
    assert.deepEqual(plain(fn(...values)), plain(ctx[name](...values)), name);
  }
  assert.equal(port.normalizeIsoDate(new Date('2026-12-17T23:30:00Z')), '2026-12-18');
});
