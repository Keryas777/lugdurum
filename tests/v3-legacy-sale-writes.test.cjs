const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('écritures historiques de vente, comparaison sur des cas synthétiques', async () => {
  const port = await import('../worker/legacy-sale-writes.mjs');
  const math = Object.create(Math);
  math.random = () => 0.123456;
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-12-17T12:00:00Z'])); }
    static now() { return Date.parse('2026-12-17T12:00:00Z'); }
  }
  const ctx = vm.createContext({ Date: FixedDate, Math: math });
  vm.runInContext(fs.readFileSync('apps-script/06_write_bundles_vente.js', 'utf8'), ctx);
  const tx = { transaction_id: 'T1', mission_id: 'E1', stock_mission_id: 'S1', journee_id: 'J1',
    statut: 'validé', paiement_statut: 'PAYE', date_heure: '2026-12-17T09:00:00Z' };
  const line = { ligne_id: 'L1', sku_id: 'SKU1', quantite: 2, statut: 'valide' };
  const cases = {
    writeVenteNormalizeLine_: [[line, tx, 0, '2026-12-17T12:00:00Z'], [{ sku_id: 'X' }, tx, 2]],
    writeVenteExtractLines_: [[{ lignes: [line] }], [{ lines: JSON.stringify([line]) }], [{ lignes: 'texte' }], [null]],
    writeVenteShouldWriteLine_: [[line], [{}], [{ parfum_code: 'V' }], [null]],
    writeVenteBuildStockMovementsFromTransaction_: [[tx, [line, { ...line, statut: 'annulée' }]]],
    writeVenteShouldCreateStockMovementsForTransaction_: [[tx], [{ statut: 'annulée' }],
      [{ statut: 'valide', paiement_statut: 'en attente' }], [{ paiement_statut: 'payée' }], [null]],
    writeVenteShouldCreateStockMovementForLine_: [[line], [{ ...line, quantite: 0 }],
      [{ ...line, statut: 'refusée' }], [{ ...line, sku_id: '', parfum_code: 'V', quantite: '1,5' }]],
    writeVenteNormalizeStockMovement_: [[{ transaction_id: 'T1', ligne_id: 'L1' }], [{}]],
    writeVenteNormalizeRow_: [[{ ' a ': 1, '': 3 }]],
    writeVenteSerializeCellValue_: [[null], [{ a: 2 }], [4], [new FixedDate('2026-01-01Z')]],
    writeVenteClone_: [[{ a: 1 }], [null]],
    writeVenteCloneWithoutKeys_: [[{ a: 1, b: 2 }, '["a"]']],
    writeVenteArray_: [['[1,2]'], ['invalide'], [[]]],
    writeVenteHasOwn_: [[{ a: 1 }, 'a'], [null, 'a']],
    writeVenteNormalizeStatus_: [[' En ATTÉNTE ']],
    writeVenteIsCancelledStatus_: [['annulée'], ['validé']],
    writeVenteToNumber_: [['1,25', 0], ['?', -1]]
  };
  const originalDate = global.Date, originalRandom = Math.random;
  global.Date = FixedDate;
  Math.random = () => 0.123456;
  try {
  const plain = x => JSON.parse(JSON.stringify(x));
  for (const [name, inputs] of Object.entries(cases)) for (const args of inputs) {
    assert.deepEqual(plain(port[name](...args)), plain(ctx[name](...args)), name);
  }
  assert.equal(port.writeVenteNowIso_(), ctx.writeVenteNowIso_());
  assert.equal(port.writeVenteRandomSuffix_(), ctx.writeVenteRandomSuffix_());
  } finally { global.Date = originalDate; Math.random = originalRandom; }
});
