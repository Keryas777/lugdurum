const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('les fonctions de lecture de vente et clôture reproduisent leurs sources sur des cas synthétiques', () => {
  const port = require('../worker/legacy-sale-reads.mjs');
  const source = vm.createContext({});
  vm.runInContext(fs.readFileSync('apps-script/03_get_data.js', 'utf8'), source);
  const mission = { mission_id: 'MST_1', evenement_id: 'EVT_1' };
  const day = { journee_id: 'J1', mission_id: 'EVT_1', stock_mission_id: 'MST_1', date: '2026-12-17', statut: 'en_cours' };
  const tx = { transaction_id: 'T1', statut: 'validée', paiement_statut: 'payé', mode_paiement: 'MIXTE',
    total_encaisse_ttc: '15,50', montant_esp: '5,50', montant_cb: 10, montant_chq: 0,
    detail_ticket: '[{"type":"box","composition":[{"sku_id":"S1"}]}]' };
  const cases = {
    resolveVenteRapideContextGetData_: [[{ missionsStock: [mission], journees: [day], stockMissionId: 'MST_1' }],
      [{ missionsStock: [mission], journees: [day], journeeId: 'J1' }], [{ missionsStock: [], journees: [] }]],
    findStockMissionForStockOrEventIdGetData_: [['EVT_1', [mission]], ['MST_1', [mission]], ['', []]],
    isValidPaidTransactionForVenteRapideGetData_: [[tx], [{ statut: 'annulée' }], [{ paiement_statut: 'en attente' }]],
    buildVenteRapideResumeGetData_: [[[tx]], [[]], [[{ mode_paiement: 'CB', total_catalogue: '12,25' }]]],
    getStockMissionIdGetData_: [[mission], [null]],
    getStockMissionEventIdGetData_: [[mission], [null]],
    getMissionJourneesGetData_: [[mission, [day, { ...day, statut: 'annulée' }]], [mission, []]],
    getTransactionAmountGetData_: [[tx], [{ total_encaisse: '7,25' }], [{}]],
    isCancelledStatusGetData_: [[{ statut: 'annulée' }], [tx]],
    isClosedStatusGetData_: [[{ statut: 'clôturée' }], [day]],
    isHistoricalSourceGetData_: [[{ source: 'SAISIE_HISTORIQUE' }], [day]],
    isHistoricalDayGetData_: [[{ journee_id: 'J_HIST_1' }], [day]],
    roundAmountGetData_: [['12,345'], [null]], toNumberGetData_: [['1 234,50', 0], ['?', 9]],
    normalizeStatusGetData_: [['Clôturée'], [' en cours ']], normalizeKeyGetData_: [['Été / 20 cL'], [null]],
    isValidClotureTransaction_: [[tx], [{ statut: 'remboursée' }], [{ paiement_statut: 'sumup_lancé' }]],
    hasCompleteClotureTicketDetail_: [[tx], [{ detail_ticket: '{' }], [{ lignes: [{ sku_id: 'S1' }] }]]
  };
  const plain = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  assert.deepEqual(Object.keys(port).sort(), Object.keys(cases).sort());
  for (const [name, values] of Object.entries(cases)) {
    for (const args of values) assert.deepEqual(plain(port[name](...args)), plain(source[name](...args)), name);
  }
});
