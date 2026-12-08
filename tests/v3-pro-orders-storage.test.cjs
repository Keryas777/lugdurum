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


function activityBundle(suffix, values = {}) {
  const commandeId = 'CP_ACTIVITY_' + suffix;
  const clientId = values.clientId || 'TEST_CLIENT_ACTIVITY';
  const skuId = values.skuId || 'SKU_ACTIVITY';
  const deposit = Number(values.deposit || 0), sold = Number(values.sold || 0);
  const returned = Number(values.returned || 0);
  const amountCents = Number(values.amountCents ?? sold * 1800);
  const money = (cents) => (cents / 100).toFixed(2);
  const timestamp = '2026-12-07T10:00:00.000Z';
  const commande = {
    commande_id: commandeId, client_id: clientId, type_operation: 'depot_vente_complet',
    date_commande: '2026-12-07', date_livraison_prevue: '2026-12-08',
    statut: sold ? 'a_facturer' : 'stock_mis_a_jour',
    montant_total_ttc: money(amountCents), montant_total_ht: money(amountCents),
    taux_tva: '0', montant_tva: '0', mode_paiement: 'VIR',
    paiement_statut: 'a_regler', note: 'DEPOT_VENTE_REAPPRO',
    created_at: timestamp, updated_at: timestamp
  };
  const ligne = {
    commande_ligne_id: commandeId + '_LINE', commande_id: commandeId, sku_id: skuId,
    quantite: deposit + sold + returned, quantite_deposee: deposit, quantite_vendue: sold,
    quantite_reprise: returned, quantite_facturee: sold,
    prix_unitaire_ttc: sold ? '18.00' : '0.00', prix_unitaire_ht: sold ? '18.00' : '0.00',
    taux_tva: '0', total_ligne_ttc: money(amountCents), total_ligne_ht: money(amountCents),
    note: '', created_at: timestamp, updated_at: timestamp
  };
  const document = sold ? {
    document_id: 'DOC_' + commandeId, type_document: 'facture', client_id: clientId,
    commande_id: commandeId, numero_document: '', date_document: '2026-12-07',
    date_echeance: '2026-12-08', statut: 'facture_a_creer', prestataire: '',
    prestataire_document_id: '', pdf_url: '', montant_ttc: money(amountCents),
    montant_ht: money(amountCents), taux_tva: '0', montant_tva: '0',
    email_envoye_at: '', prestataire_payload_json: '{"source":"DEPOT_VENTE_REAPPRO"}',
    note: 'À créer ultérieurement.', created_at: timestamp, updated_at: timestamp
  } : null;
  return { expected_revisions: { client: 1 }, commande, lignes: [ligne], document };
}

const activityOperation = (suffix) => ({
  operation_id: 'op:pro-order-activity:' + suffix, type: 'pro-order.activity',
  user_id: 'TEST_ADMIN', created_at: '2026-12-07T10:00:00.000Z'
});

test('pro-order activity persists a deposit and sales bundle atomically in IndexedDB and confirms optional invoice placeholder', async () => {
  const storage = makeStorage();
  const clientId = 'TEST_CLIENT_ACTIVITY';
  await storage.putEntities({
    clients: [{ client_id: clientId, _server_revision: 1, _v3_sync_state: 'synced' }],
    commandes_pro: [{ commande_id: 'CP_ACTIVITY_PRIOR', client_id: clientId,
      statut: 'stock_mis_a_jour', _server_revision: 1, _v3_sync_state: 'synced' }],
    commandes_pro_lignes: [{ commande_ligne_id: 'CP_ACTIVITY_PRIOR_LINE',
      commande_id: 'CP_ACTIVITY_PRIOR', sku_id: 'SKU_ACTIVITY',
      quantite: 5, quantite_deposee: 5, quantite_vendue: 0, quantite_reprise: 0,
      quantite_facturee: 0, total_ligne_ttc: 0, total_ligne_ht: 0,
      prix_unitaire_ttc: 0, prix_unitaire_ht: 0, taux_tva: 0 }]
  });
  const bundle = activityBundle('SALE', { clientId, deposit: 2, sold: 2, returned: 1, amountCents: 3600 });
  const op = activityOperation('SALE');
  const saved = await storage.persistProOrderActivityBundle(bundle, op);
  assert.equal(saved.saved, true);
  assert.equal((await storage.getAll('commandes_pro')).length, 2);
  assert.equal((await storage.getAll('commandes_pro_lignes')).length, 2);
  assert.equal((await storage.getAll('documents')).length, 1);
  assert.equal((await storage.getAll('pending_operations')).find((row) => row.type === 'pro-order.activity').state, 'pending');
  const receipt = { status: 'confirmed', revisions: { commande: 1, document: 1,
    lignes: { CP_ACTIVITY_SALE_LINE: 1 } }, server_cursor: 21, updated_at: '2026-12-07T11:00:00.000Z' };
  const confirmed = await storage.confirmProOrderActivityOperation(op.operation_id, receipt);
  assert.equal(confirmed.confirmed, true);
  assert.equal((await storage.getAll('commandes_pro')).find((row) => row.commande_id === 'CP_ACTIVITY_SALE')._v3_sync_state, 'synced');
  assert.equal((await storage.getAll('documents'))[0].statut, 'facture_a_creer');
  assert.equal((await storage.getAll('pending_operations')).find((row) => row.operation_id === op.operation_id).state, 'confirmed');
});

test('pro-order activity refuses sales exceeding cached customer stock before writing', async () => {
  const storage = makeStorage();
  const clientId = 'TEST_CLIENT_NO_STOCK';
  await storage.putEntities({ clients: [{ client_id: clientId, _server_revision: 1, _v3_sync_state: 'synced' }] });
  const bundle = activityBundle('NO_STOCK', { clientId, sold: 1, amountCents: 1800 });
  await assert.rejects(storage.persistProOrderActivityBundle(bundle, activityOperation('NO_STOCK')), /stock client insuffisant/i);
  assert.equal((await storage.getAll('commandes_pro')).length, 0);
  assert.equal((await storage.getAll('commandes_pro_lignes')).length, 0);
  assert.equal((await storage.getAll('documents')).length, 0);
  assert.equal((await storage.getAll('pending_operations')).length, 0);
});

test('new-client deposit activity is atomically linked to its pending client upsert', async () => {
  const storage = makeStorage();
  const clientId = 'CL_TEST_NEW_ACTIVITY';
  const clientOperationId = 'client:' + clientId + ':TEST_OPERATION_001';
  const client = {
    client_id: clientId, type_client: 'caviste', nom_commercial: 'Cave nouvelle',
    raison_sociale: '', siren: '', siret: '', email: '', telephone: '', adresse: '',
    code_postal: '', ville: '', contact_nom: '', statut: 'client_actif',
    conditions_paiement: '', remise_habituelle: '', source_contact: 'DEPOT_VENTE_REAPPRO',
    note: '', created_at: '2026-12-07T10:00:00.000Z', updated_at: '2026-12-07T10:00:00.000Z'
  };
  const clientOperation = {
    operation_id: clientOperationId, type: 'client.upsert',
    payload: { client, expected_revision: 0 }, user_id: 'TEST_ADMIN', state: 'pending',
    created_at: '2026-12-07T10:00:00.000Z'
  };
  await storage.persistEntityOperation('clients', client, clientOperation);
  const bundle = activityBundle('NEW_CLIENT', { clientId, deposit: 2, amountCents: 0 });
  bundle.expected_revisions.client = 0;
  await assert.rejects(storage.persistProOrderActivityBundle(bundle, activityOperation('UNLINKED')),
    /opération client préalable/i);
  const operation = { ...activityOperation('NEW_CLIENT'), depends_on_operation_id: clientOperationId };
  const saved = await storage.persistProOrderActivityBundle(bundle, operation);
  assert.equal(saved.saved, true);
  const [orders, lines, pending] = await Promise.all([
    storage.getAll('commandes_pro'), storage.getAll('commandes_pro_lignes'),
    storage.getAll('pending_operations')
  ]);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].client_id, clientId);
  assert.equal(lines[0].quantite_deposee, 2);
  const activity = pending.find((row) => row.type === 'pro-order.activity');
  assert.equal(activity.depends_on_operation_id, clientOperationId);
  assert.equal(activity.payload.expected_revisions.client, 0);
});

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

test('pro-order revision conflict requeues atomically with the fresh D1 revision and a new idempotency key', async () => {
  const storage = makeStorage();
  const bundle = orderBundle('REBASE');
  const clientId = 'TEST_CLIENT_PRO_REBASE';
  const originalOperationId = 'op:pro-order:REBASE';
  await storage.putEntities({ clients: [{ client_id: clientId, _server_revision: 1, _v3_sync_state: 'synced' }] });
  await storage.persistProOrderBundle(bundle, operation('REBASE'));
  await storage.updateOperation(originalOperationId, {
    state: 'conflict',
    last_error: 'pro_order_client_revision_conflict',
    conflict_details: { current_revision: 2 }
  });

  const result = await storage.resolveProOrderClientConflict(originalOperationId, {
    client_id: clientId, nom_commercial: 'Cave actualisée', _server_revision: 2
  }, {
    operation_id: 'op:pro-order:REBASE:retry1', user_id: 'TEST_ADMIN',
    created_at: '2026-12-08T10:00:00.000Z'
  });

  assert.deepEqual(result, {
    resolved: true, remote_revision: 2, operation_id: 'op:pro-order:REBASE:retry1',
    superseded_operation_id: originalOperationId
  });
  const [operations, clients, orders, lines, documents] = await Promise.all([
    storage.getAll('pending_operations'), storage.getAll('clients'),
    storage.getAll('commandes_pro'), storage.getAll('commandes_pro_lignes'), storage.getAll('documents')
  ]);
  const previous = operations.find((row) => row.operation_id === originalOperationId);
  const next = operations.find((row) => row.operation_id === result.operation_id);
  assert.equal(previous.state, 'superseded');
  assert.equal(previous.superseded_by, result.operation_id);
  assert.equal(previous.payload.expected_revisions.client, 1);
  assert.equal(next.state, 'pending');
  assert.equal(next.payload.expected_revisions.client, 2);
  assert.notEqual(next.payload_fingerprint, previous.payload_fingerprint);
  assert.equal(next.payload.commande.commande_id, previous.payload.commande.commande_id);
  assert.equal(orders.length, 1);
  assert.equal(lines.length, 2);
  assert.equal(documents.length, 1);
  assert.equal(clients[0].nom_commercial, 'Cave actualisée');
  assert.equal(clients[0]._server_revision, 2);
  assert.equal(clients[0]._v3_sync_state, 'synced');
});

test('pro-order activity revision conflict requeues the same deposit rows atomically', async () => {
  const storage = makeStorage();
  const clientId = 'TEST_CLIENT_ACTIVITY_REBASE';
  const originalOperationId = 'op:pro-order-activity:REBASE_CONFLICT';
  await storage.putEntities({ clients: [{
    client_id: clientId, nom_commercial: 'Cave avant', _server_revision: 4, _v3_sync_state: 'synced'
  }] });
  const bundle = activityBundle('REBASE_CONFLICT', { clientId, deposit: 1, amountCents: 0 });
  bundle.expected_revisions.client = 4;
  await storage.persistProOrderActivityBundle(bundle, activityOperation('REBASE_CONFLICT'));
  await storage.updateOperation(originalOperationId, {
    state: 'conflict', last_error: 'pro_order_client_revision_conflict',
    conflict_details: { current_revision: 5 }
  });

  const result = await storage.resolveProOrderClientConflict(originalOperationId, {
    client_id: clientId, nom_commercial: 'Cave à jour', _server_revision: 5
  }, {
    operation_id: 'op:pro-order-activity:REBASE_CONFLICT:retry1', user_id: 'TEST_ADMIN',
    created_at: '2026-12-08T11:00:00.000Z'
  });

  assert.equal(result.remote_revision, 5);
  const [operations, clients, orders, lines, documents] = await Promise.all([
    storage.getAll('pending_operations'), storage.getAll('clients'),
    storage.getAll('commandes_pro'), storage.getAll('commandes_pro_lignes'),
    storage.getAll('documents')
  ]);
  const previous = operations.find((row) => row.operation_id === originalOperationId);
  const next = operations.find((row) => row.operation_id === result.operation_id);
  assert.equal(previous.state, 'superseded');
  assert.equal(previous.payload.expected_revisions.client, 4);
  assert.equal(next.type, 'pro-order.activity');
  assert.equal(next.state, 'pending');
  assert.equal(next.payload.expected_revisions.client, 5);
  assert.equal(next.payload.commande.commande_id, previous.payload.commande.commande_id);
  assert.equal(orders.length, 1);
  assert.equal(lines.length, 1);
  assert.equal(documents.length, 0);
  assert.equal(clients[0].nom_commercial, 'Cave à jour');
  assert.equal(clients[0]._server_revision, 5);
});

test('pro-order revision conflict refuses rebase when client changes are pending locally', async () => {
  const storage = makeStorage();
  const bundle = orderBundle('REBASE_PENDING');
  const clientId = 'TEST_CLIENT_PRO_REBASE_PENDING';
  const originalOperationId = 'op:pro-order:REBASE_PENDING';
  await storage.putEntities({ clients: [{ client_id: clientId, _server_revision: 1, _v3_sync_state: 'synced' }] });
  await storage.persistProOrderBundle(bundle, operation('REBASE_PENDING'));
  await storage.updateOperation(originalOperationId, {
    state: 'conflict', last_error: 'pro_order_client_revision_conflict'
  });
  await storage.putEntity('clients', {
    client_id: clientId, nom_commercial: 'Modification locale',
    _server_revision: 1, _v3_sync_state: 'pending'
  });

  await assert.rejects(storage.resolveProOrderClientConflict(originalOperationId, {
    client_id: clientId, nom_commercial: 'Version D1', _server_revision: 2
  }, { operation_id: 'op:pro-order:REBASE_PENDING:retry1', user_id: 'TEST_ADMIN' }),
  /changements locaux en attente/i);
  const [operations, client] = await Promise.all([
    storage.getAll('pending_operations'), storage.get('clients', clientId)
  ]);
  assert.equal(operations.length, 1);
  assert.equal(operations[0].state, 'conflict');
  assert.equal(client.nom_commercial, 'Modification locale');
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
