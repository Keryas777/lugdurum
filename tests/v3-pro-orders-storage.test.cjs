const test = require('node:test');
const assert = require('node:assert/strict');
const { IDBFactory } = require('fake-indexeddb');
const storageApi = require('../docs/lugdurum-storage-v3.js');

let nextDatabase = 0;
const makeStorage = () => storageApi.create({
  name: 'lugdurum-v3-pro-order-' + (++nextDatabase),
  indexedDB: new IDBFactory()
});

function orderBundle(suffix = '001') {
  const commandeId = 'CP_HIST_20261206_TEST_' + suffix;
  const clientId = 'TEST_CLIENT_PRO_' + suffix;
  const lines = [
    { commande_ligne_id: commandeId + '_SKU_A', commande_id: commandeId, sku_id: 'SKU_A',
      quantite: 1, quantite_deposee: '', quantite_vendue: '', quantite_reprise: '',
      quantite_facturee: 1, prix_unitaire_ttc: 25, prix_unitaire_ht: 25, taux_tva: 0,
      total_ligne_ttc: 25, total_ligne_ht: 25, note: 'Ligne A' },
    { commande_ligne_id: commandeId + '_SKU_B', commande_id: commandeId, sku_id: 'SKU_B',
      quantite: 1, quantite_deposee: '', quantite_vendue: '', quantite_reprise: '',
      quantite_facturee: 1, prix_unitaire_ttc: 15, prix_unitaire_ht: 15, taux_tva: 0,
      total_ligne_ttc: 15, total_ligne_ht: 15, note: 'Ligne B' }
  ];
  return {
    expected_revisions: { client: 1 },
    commande: { commande_id: commandeId, client_id: clientId, type_operation: 'commande_ferme',
      date_commande: '2026-12-06', date_livraison_prevue: '2026-12-06', statut: 'facturee',
      montant_total_ttc: 40, montant_total_ht: 40, taux_tva: 0, montant_tva: 0,
      mode_paiement: 'VIR', paiement_statut: 'paye', note: 'SAISIE_HISTORIQUE_PRO' },
    lignes: lines,
    document: { document_id: 'DOC_' + commandeId, type_document: 'facture',
      client_id: clientId, commande_id: commandeId, numero_document: 'F-001',
      date_document: '2026-12-06', date_echeance: '2026-12-06', statut: 'payee',
      prestataire: 'historique', prestataire_document_id: '', pdf_url: '',
      montant_ttc: 40, montant_ht: 40, taux_tva: 0, montant_tva: 0,
      email_envoye_at: '', prestataire_payload_json: '{"source":"SAISIE_HISTORIQUE_PRO"}',
      note: 'Facture existante' }
  };
}

const operation = (suffix) => ({ operation_id: 'op:pro-order:' + suffix, type: 'pro-order.save',
  user_id: 'TEST_ADMIN', created_at: '2026-12-06T10:00:00.000Z' });

test('pro-order bundle validates its client revision and persists order, lines and document atomically', async () => {
  const storage = makeStorage();
  const bundle = orderBundle('001');
  await storage.putEntities({ clients: [{ client_id: 'TEST_CLIENT_PRO_001', _server_revision: 1, _v3_sync_state: 'synced' }] });
  const saved = await storage.persistProOrderBundle(bundle, operation('001'));
  assert.equal(saved.saved, true);
  assert.equal((await storage.getAll('commandes_pro')).length, 1);
  assert.equal((await storage.getAll('commandes_pro_lignes')).length, 2);
  assert.equal((await storage.getAll('documents')).length, 1);
  const queued = (await storage.getAll('pending_operations')).find((row) => row.type === 'pro-order.save');
  assert.equal(queued.state, 'pending');
  assert.equal(queued.payload.expected_revisions.client, 1);
  assert.equal((await storage.persistProOrderBundle(bundle, operation('001'))).idempotent, true);
  const invalid = { ...bundle, document: { ...bundle.document, montant_ttc: 39.99 } };
  await assert.rejects(storage.persistProOrderBundle(invalid, operation('002')), /montant|correspond|total/i);
  assert.equal((await storage.getAll('pending_operations')).length, 1);
});

test('pro-order bundle confirmation marks every local record synced with the server revisions', async () => {
  const storage = makeStorage();
  const bundle = orderBundle('002');
  await storage.putEntities({ clients: [{ client_id: 'TEST_CLIENT_PRO_002', _server_revision: 1, _v3_sync_state: 'synced' }] });
  await storage.persistProOrderBundle(bundle, operation('002'));
  const revisions = { commande: 1, document: 1, lignes: Object.fromEntries(bundle.lignes.map((line) => [line.commande_ligne_id, 1])) };
  const receipt = { status: 'confirmed', revisions, server_cursor: 15, updated_at: '2026-12-06T11:00:00.000Z' };
  const confirmed = await storage.confirmProOrderOperation('op:pro-order:002', receipt);
  assert.equal(confirmed.confirmed, true);
  assert.equal((await storage.getAll('commandes_pro'))[0]._v3_sync_state, 'synced');
  assert.equal((await storage.getAll('commandes_pro_lignes')).every((line) => line._server_revision === 1), true);
  assert.equal((await storage.getAll('documents'))[0]._server_revision, 1);
  assert.equal((await storage.getAll('pending_operations'))[0].state, 'confirmed');
});

test('pro-order bundle requires the number of an already issued invoice', async () => {
  const storage = makeStorage();
  const bundle = orderBundle('NO_INVOICE_NUMBER');
  await storage.putEntities({ clients: [{ client_id: 'TEST_CLIENT_PRO_NO_INVOICE_NUMBER', _server_revision: 1, _v3_sync_state: 'synced' }] });
  bundle.document.numero_document = '   ';
  await assert.rejects(storage.persistProOrderBundle(bundle, operation('NO_INVOICE_NUMBER')), /numéro de facture/i);
  assert.equal((await storage.getAll('commandes_pro')).length, 0);
  assert.equal((await storage.getAll('documents')).length, 0);
  assert.equal((await storage.getAll('pending_operations')).length, 0);
});
