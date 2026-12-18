const test = require('node:test');
const assert = require('node:assert/strict');
const { IDBFactory } = require('fake-indexeddb');
const storageApi = require('../docs/lugdurum-storage-v3.js');

let nextDatabase = 0;

function makeStorage(localStorage = createLocalStorage()) {
  return storageApi.create({
    name: `lugdurum-v3-node-${++nextDatabase}`,
    indexedDB: new IDBFactory(),
    localStorage
  });
}

function createLocalStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key)
  };
}

function saleBundle(suffix = '001') {
  const transactionId = `TEST_TX_${suffix}`;
  const stockMissionId = `TEST_STOCK_${suffix}`;
  return {
    transaction: {
      transaction_id: transactionId,
      journee_id: `TEST_DAY_${suffix}`,
      stock_mission_id: stockMissionId,
      user_id: `TEST_VENDOR_${suffix}`,
      total_encaisse_ttc: 18
    },
    lines: [{
      ligne_id: `TEST_LINE_${suffix}`,
      transaction_id: transactionId,
      sku_id: `TEST_SKU_${suffix}`,
      quantite: 1,
      total_catalogue_ligne_ttc: 18
    }],
    movements: [{
      mouvement_stock_id: `TEST_MOVE_${suffix}`,
      transaction_id: transactionId,
      stock_mission_id: stockMissionId,
      journee_id: `TEST_DAY_${suffix}`,
      sku_id: `TEST_SKU_${suffix}`,
      quantite: -1
    }],
    operation: {
      operation_id: `TEST_OP_${suffix}`,
      type: 'sale.create',
      user_id: `TEST_VENDOR_${suffix}`
    }
  };
}

function paymentAttempt(overrides = {}) {
  const attempt = {
    attempt_id: 'SUMUP_ATTEMPT_STORAGE_001',
    transaction_id: 'TEST_TX_SUMUP_STORAGE_001',
    foreign_tx_id: 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000',
    user_id: 'TEST_VENDOR_001',
    mission_id: 'TEST_EVENT_001',
    journee_id: 'TEST_DAY_001',
    stock_mission_id: 'TEST_STOCK_001',
    amount_cents: 1899,
    payment_mode: 'CB',
    sale_total_cents: 1899,
    cash_cents: 0,
    cheque_cents: 0,
    currency: 'EUR',
    state: 'pending',
    created_at: '2026-12-06T10:00:00.000Z',
    updated_at: '2026-12-06T10:00:00.000Z',
    ...overrides
  };
  if (!Object.hasOwn(overrides, 'sale_total_cents') && attempt.payment_mode === 'CB') {
    attempt.sale_total_cents = attempt.amount_cents;
  }
  return attempt;
}

function clientConflictFixture() {
  const serverClient = {
    client_id: 'CLI_CONFLICT_STORAGE_001',
    type_client: 'caviste',
    nom_commercial: 'Version initiale',
    raison_sociale: 'SAS Version initiale',
    statut: 'client_actif',
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    _server_revision: 3
  };
  const localClient = { ...serverClient, nom_commercial: 'Version locale', _server_revision: 3 };
  const operation = {
    operation_id: 'client:CLI_CONFLICT_STORAGE_001:original',
    type: 'client.upsert',
    payload: { client: localClient, expected_revision: 3 },
    user_id: 'TEST_ADMIN',
    state: 'pending',
    created_at: '2026-12-08T10:00:00.000Z',
    next_attempt_at: '2026-12-08T10:00:00.000Z'
  };
  return { serverClient, localClient, operation };
}

async function persistConflictedClient(storage, operationOverrides = {}) {
  const { serverClient, localClient, operation } = clientConflictFixture();
  await storage.putEntity('clients', serverClient);
  await storage.persistEntityOperation('clients', localClient, operation);
  await storage.updateOperation(operation.operation_id, {
    state: 'conflict',
    last_error: 'client_revision_conflict',
    ...operationOverrides
  });
  return { serverClient, localClient, operation };
}

test('arbitre atomiquement un conflit client en faveur de la version D1', async () => {
  const storage = makeStorage();
  const { operation } = await persistConflictedClient(storage);
  const remoteClient = {
    ...clientConflictFixture().serverClient,
    nom_commercial: 'Version D1',
    _server_revision: 4
  };

  const result = await storage.resolveClientConflict(operation.operation_id, 'use_remote', remoteClient);
  const client = await storage.get('clients', remoteClient.client_id);
  const storedOperation = await storage.get('pending_operations', operation.operation_id);

  assert.equal(result.resolved, true);
  assert.equal(result.remote_revision, 4);
  assert.equal(client.nom_commercial, 'Version D1');
  assert.equal(client._server_revision, 4);
  assert.equal(client._v3_sync_state, 'synced');
  assert.equal(storedOperation.state, 'resolved');
  assert.equal(storedOperation.resolution, 'use_remote');
});

test('réapplique une version client avec une nouvelle clé et la révision D1 courante', async () => {
  const storage = makeStorage();
  const { localClient, operation } = await persistConflictedClient(storage);
  const remoteClient = {
    ...clientConflictFixture().serverClient,
    nom_commercial: 'Version D1',
    _server_revision: 4
  };
  const oldFingerprint = (await storage.get('pending_operations', operation.operation_id)).payload_fingerprint;

  const result = await storage.resolveClientConflict(operation.operation_id, 'reapply_local', remoteClient, {
    operation_id: 'client:CLI_CONFLICT_STORAGE_001:replacement',
    user_id: 'TEST_ADMIN',
    created_at: '2026-12-08T10:01:00.000Z'
  });
  const client = await storage.get('clients', localClient.client_id);
  const [oldOperation, nextOperation] = await Promise.all([
    storage.get('pending_operations', operation.operation_id),
    storage.get('pending_operations', result.operation_id)
  ]);

  assert.notEqual(result.operation_id, operation.operation_id);
  assert.equal(oldOperation.state, 'superseded');
  assert.equal(oldOperation.superseded_by, result.operation_id);
  assert.equal(nextOperation.state, 'pending');
  assert.equal(nextOperation.payload.expected_revision, 4);
  assert.equal(nextOperation.payload.client.nom_commercial, 'Version locale');
  assert.notEqual(nextOperation.payload_fingerprint, oldFingerprint);
  assert.equal(client.nom_commercial, 'Version locale');
  assert.equal(client._server_revision, 4);
  assert.equal(client._v3_sync_state, 'pending');
});

test('refuse d’arbitrer un conflit client qui n’est pas une erreur de révision', async () => {
  const storage = makeStorage();
  const { operation } = await persistConflictedClient(storage, { last_error: 'idempotency_conflict' });
  await assert.rejects(
    storage.resolveClientConflict(operation.operation_id, 'use_remote', clientConflictFixture().serverClient),
    /n’est plus disponible/
  );
  const stored = await storage.get('pending_operations', operation.operation_id);
  assert.equal(stored.state, 'conflict');
});

test('stores and deletes user-scoped V3 cache metadata in IndexedDB', async () => {
  const storage = makeStorage();
  await storage.open();
  await storage.putMeta('quick-sale:v1:TEST_USER:TEST_DAY', {
    user_id: 'TEST_USER',
    journee_id: 'TEST_DAY',
    catalogue: [{ sku_id: 'TEST_SKU' }]
  });

  const cached = await storage.get('sync_meta', 'quick-sale:v1:TEST_USER:TEST_DAY');
  assert.equal(cached.value.user_id, 'TEST_USER');
  assert.equal(cached.value.catalogue[0].sku_id, 'TEST_SKU');
  await storage.deleteMeta('quick-sale:v1:TEST_USER:TEST_DAY');
  assert.equal(await storage.get('sync_meta', 'quick-sale:v1:TEST_USER:TEST_DAY'), undefined);
  await assert.rejects(storage.putMeta('', {}), /Clé meta IndexedDB invalide/);
});

test('creates all métier stores and atomically persists an idempotent sale bundle', async () => {
  const storage = makeStorage();
  const db = await storage.open();
  const expectedStores = [
    'transactions', 'ventes_lignes', 'mouvements_stock', 'pending_operations',
    'payment_attempts', 'payment_cancellations', 'legacy_imports', 'migration_state'
  ];
  const bundle = saleBundle();
  const first = await storage.persistSaleBundle(bundle);
  const replay = await storage.persistSaleBundle(bundle);
  const counts = Object.fromEntries(await Promise.all(
    ['transactions', 'ventes_lignes', 'mouvements_stock', 'pending_operations']
      .map(async (store) => [store, (await storage.getAll(store)).length])
  ));

  assert.equal(db.version, 3);
  assert.ok(expectedStores.every((store) => db.objectStoreNames.contains(store)));
  assert.equal(first.saved, true);
  assert.equal(replay.idempotent, true);
  assert.deepEqual(counts, { transactions: 1, ventes_lignes: 1, mouvements_stock: 1, pending_operations: 1 });
});

test('persists a mixed payment refund cancellation and confirms it atomically without a sale', async () => {
  const storage = makeStorage();
  const attempt = paymentAttempt({
    attempt_id: 'SUMUP_ATTEMPT_MIXED_STORAGE_001',
    transaction_id: 'TEST_TX_MIXED_STORAGE_001',
    amount_cents: 2299, payment_mode: 'MIXTE', sale_total_cents: 3299,
    cash_cents: 1000, cheque_cents: 0, state: 'rejected',
    server_registered: true, server_state: 'rejected', sumup_status: 'FAILED'
  });
  await storage.persistPaymentAttempt(attempt);
  await assert.rejects(storage.persistPaymentCancellation({
    cancellation_id: 'CAN_SUMUP_MIXED_STORAGE_001',
    operation_id: 'OP_CAN_SUMUP_MIXED_STORAGE_001',
    attempt_id: attempt.attempt_id, user_id: attempt.user_id,
    refund_confirmed: false
  }), /confirmé explicitement/);

  const journal = {
    cancellation_id: 'CAN_SUMUP_MIXED_STORAGE_001',
    operation_id: 'OP_CAN_SUMUP_MIXED_STORAGE_001',
    attempt_id: attempt.attempt_id, user_id: attempt.user_id,
    refund_confirmed: true, created_at: '2026-12-07T10:00:00.000Z'
  };
  const first = await storage.persistPaymentCancellation(journal);
  const replay = await storage.persistPaymentCancellation(journal);
  assert.equal(first.saved, true);
  assert.equal(replay.idempotent, true);
  const stored = await storage.get('payment_cancellations', journal.cancellation_id);
  assert.deepEqual({
    refunded_cash_cents: stored.refunded_cash_cents,
    refunded_cheque_cents: stored.refunded_cheque_cents,
    status: stored.status,
    state: stored.state
  }, {
    refunded_cash_cents: 1000, refunded_cheque_cents: 0,
    status: 'ANNULATION_APRES_ENCAISSEMENT', state: 'pending'
  });
  const operation = await storage.get('pending_operations', journal.operation_id);
  assert.equal(operation.type, 'payment.cancel');

  const confirmed = await storage.confirmPaymentCancellation(journal.operation_id, {
    status: 'confirmed', cancellation_id: journal.cancellation_id,
    refunded_cash_cents: 1000, refunded_cheque_cents: 0
  });
  assert.equal(confirmed.confirmed, true);
  assert.equal((await storage.get('payment_cancellations', journal.cancellation_id)).state, 'confirmed');
  assert.equal((await storage.get('payment_attempts', attempt.attempt_id)).cancellation_state, 'confirmed');
  assert.equal((await storage.get('pending_operations', journal.operation_id)).state, 'confirmed');
  assert.equal((await storage.confirmPaymentCancellation(journal.operation_id, {
    status: 'confirmed', cancellation_id: journal.cancellation_id
  })).idempotent, true);
});

test('persists payment attempts durably, idempotently and with one-way verified state transitions', async () => {
  const storage = makeStorage();
  const attempt = paymentAttempt();
  const created = await storage.persistPaymentAttempt(attempt);
  const replay = await storage.persistPaymentAttempt(attempt);
  assert.equal(created.saved, true);
  assert.equal(replay.idempotent, true);
  assert.deepEqual(await storage.get('payment_attempts', attempt.attempt_id), attempt);

  await assert.rejects(storage.persistPaymentAttempt({ ...attempt, amount_cents: 1999, sale_total_cents: 1999 }), { name: 'ConflictError' });
  await assert.rejects(storage.persistPaymentAttempt({ ...attempt, attempt_id: 'SUMUP_ATTEMPT_STORAGE_002' }), { name: 'ConflictError' });
  await assert.rejects(storage.updatePaymentAttempt(attempt.attempt_id, { amount_cents: 1 }), /identité.*immuables/i);

  const verified = await storage.updatePaymentAttempt(attempt.attempt_id, {
    state: 'verified', transaction_code: 'TEST123', verified_at: '2026-12-06T10:01:00.000Z'
  });
  assert.equal(verified.state, 'verified');
  assert.equal((await storage.persistPaymentAttempt(attempt)).idempotent, true);
  assert.equal((await storage.get('payment_attempts', attempt.attempt_id)).state, 'verified');
  const rejected = await storage.updatePaymentAttempt(attempt.attempt_id, { state: 'rejected', sumup_status: 'REFUNDED' });
  assert.equal(rejected.state, 'rejected');
  await assert.rejects(storage.updatePaymentAttempt(attempt.attempt_id, { state: 'verified' }), /Transition de tentative interdite/);
});

test('consumes a verified SumUp attempt atomically with the local sale and queue entry', async () => {
  const storage = makeStorage();
  const bundle = saleBundle('SUMUP_STORAGE_001');
  const eventId = 'TEST_EVENT_SUMUP_STORAGE_001';
  const foreignTxId = 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000';
  Object.assign(bundle.transaction, {
    mission_id: eventId, mode_paiement: 'CB', paiement_provider: 'SUMUP', paiement_statut: 'PAYE',
    source: 'SUMUP', sumup_foreign_tx_id: foreignTxId
  });
  const attempt = paymentAttempt({
    transaction_id: bundle.transaction.transaction_id, foreign_tx_id: foreignTxId,
    user_id: bundle.transaction.user_id, mission_id: eventId,
    journee_id: bundle.transaction.journee_id, stock_mission_id: bundle.transaction.stock_mission_id,
    amount_cents: 1800, state: 'verified'
  });
  await storage.persistPaymentAttempt(attempt);
  const queued = await storage.persistSaleBundle({ ...bundle, payment_attempt_id: attempt.attempt_id });
  const savedAttempt = await storage.get('payment_attempts', attempt.attempt_id);
  const operation = await storage.get('pending_operations', bundle.operation.operation_id);
  const replay = await storage.persistSaleBundle({ ...bundle, payment_attempt_id: attempt.attempt_id });

  assert.equal(queued.saved, true);
  assert.equal(savedAttempt.state, 'consumed');
  assert.equal(savedAttempt.consumed_operation_id, bundle.operation.operation_id);
  assert.equal(operation.payload.payment_attempt_id, attempt.attempt_id);
  assert.equal(replay.idempotent, true);
  assert.equal((await storage.getAll('transactions')).length, 1);
});

test('rejects a mismatched verified SumUp attempt without consuming it or writing the sale', async () => {
  const storage = makeStorage();
  const bundle = saleBundle('SUMUP_STORAGE_MISMATCH');
  const eventId = 'TEST_EVENT_SUMUP_STORAGE_MISMATCH';
  const foreignTxId = 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000';
  Object.assign(bundle.transaction, {
    mission_id: eventId, mode_paiement: 'CB', paiement_provider: 'SUMUP', paiement_statut: 'PAYE',
    source: 'SUMUP', sumup_foreign_tx_id: foreignTxId
  });
  const attempt = paymentAttempt({
    transaction_id: bundle.transaction.transaction_id, foreign_tx_id: foreignTxId,
    user_id: bundle.transaction.user_id, mission_id: eventId,
    journee_id: bundle.transaction.journee_id, stock_mission_id: bundle.transaction.stock_mission_id,
    amount_cents: 1801, state: 'verified'
  });
  await storage.persistPaymentAttempt(attempt);
  await assert.rejects(storage.persistSaleBundle({ ...bundle, payment_attempt_id: attempt.attempt_id }), /ne correspond pas/);
  assert.equal((await storage.get('payment_attempts', attempt.attempt_id)).state, 'verified');
  assert.equal((await storage.getAll('transactions')).length, 0);
  assert.equal((await storage.getAll('pending_operations')).length, 0);
});

test('rejects invalid payment attempt records before writing them', async () => {
  const storage = makeStorage();
  await assert.rejects(storage.persistPaymentAttempt(paymentAttempt({ amount_cents: 0 })), /Montant de tentative invalide/);
  await assert.rejects(storage.persistPaymentAttempt(paymentAttempt({ currency: 'USD' })), /devise.*EUR/i);
  assert.equal((await storage.getAll('payment_attempts')).length, 0);
});

test('rolls back all parts when an IndexedDB constraint rejects a sale line', async () => {
  const storage = makeStorage();
  const bundle = saleBundle('DUP');
  bundle.lines.push({ ...bundle.lines[0] });

  await assert.rejects(storage.persistSaleBundle(bundle));
  assert.equal((await storage.getAll('transactions')).length, 0);
  assert.equal((await storage.getAll('ventes_lignes')).length, 0);
  assert.equal((await storage.getAll('mouvements_stock')).length, 0);
  assert.equal((await storage.getAll('pending_operations')).length, 0);
});

test('rejects malformed bundles before writing any record', async () => {
  const storage = makeStorage();
  await assert.rejects(storage.persistSaleBundle({
    transaction: { transaction_id: 'TEST_TX_BAD' },
    lines: [{ transaction_id: 'OTHER_TX' }],
    movements: [],
    operation: { operation_id: 'TEST_OP_BAD' }
  }), /ligne_id stable/);
  assert.equal((await storage.getAll('transactions')).length, 0);
  assert.equal((await storage.getAll('pending_operations')).length, 0);
});

test('copies legacy localStorage values durably, verifies them, and keeps the source intact', async () => {
  const raw = JSON.stringify({ pending: [{ operation_id: 'TEST_OP_MIGRATE' }], revision: 3 });
  const localStorage = createLocalStorage({ lugdurum_pending_writes: raw });
  const storage = makeStorage(localStorage);
  const first = await storage.migrateLegacyStorage(['lugdurum_pending_writes']);
  const copied = await storage.get('legacy_imports', 'lugdurum_pending_writes');
  const state = await storage.get('migration_state', 'localStorage:lugdurum_pending_writes');
  const retry = await storage.migrateLegacyStorage(['lugdurum_pending_writes']);

  assert.equal(first[0].state, 'verified');
  assert.equal(retry[0].state, 'verified');
  assert.equal(copied.raw_value, raw);
  assert.equal(state.state, 'verified');
  assert.equal(localStorage.getItem('lugdurum_pending_writes'), raw);
});

test('preserves the first legacy snapshot when the localStorage source changes', async () => {
  const firstValue = JSON.stringify({ pending: [{ operation_id: 'TEST_OP_SNAPSHOT_001' }] });
  const changedValue = JSON.stringify({ pending: [{ operation_id: 'TEST_OP_SNAPSHOT_002' }] });
  const localStorage = createLocalStorage({ lugdurum_pending_writes: firstValue });
  const storage = makeStorage(localStorage);

  assert.equal((await storage.migrateLegacyStorage(['lugdurum_pending_writes']))[0].state, 'verified');
  localStorage.setItem('lugdurum_pending_writes', changedValue);

  const conflict = (await storage.migrateLegacyStorage(['lugdurum_pending_writes']))[0];
  const snapshot = await storage.get('legacy_imports', 'lugdurum_pending_writes');
  const state = await storage.get('migration_state', 'localStorage:lugdurum_pending_writes');
  assert.equal(conflict.state, 'source_changed');
  assert.equal(snapshot.raw_value, firstValue);
  assert.equal(localStorage.getItem('lugdurum_pending_writes'), changedValue);
  assert.equal(state.state, 'source_changed');
  assert.equal(state.snapshot_length, firstValue.length);
  assert.equal(state.source_length, changedValue.length);
});

test('preserves the first legacy snapshot when the localStorage source disappears', async () => {
  const raw = JSON.stringify({ pending: [{ operation_id: 'TEST_OP_SNAPSHOT_MISSING' }] });
  const localStorage = createLocalStorage({ lugdurum_pending_writes: raw });
  const storage = makeStorage(localStorage);

  assert.equal((await storage.migrateLegacyStorage(['lugdurum_pending_writes']))[0].state, 'verified');
  localStorage.removeItem('lugdurum_pending_writes');

  const missing = (await storage.migrateLegacyStorage(['lugdurum_pending_writes']))[0];
  const snapshot = await storage.get('legacy_imports', 'lugdurum_pending_writes');
  const interrupted = await storage.get('migration_state', 'localStorage:lugdurum_pending_writes');
  assert.equal(missing.state, 'source_missing');
  assert.equal(missing.snapshot_length, raw.length);
  assert.equal(snapshot.raw_value, raw);
  assert.equal(localStorage.getItem('lugdurum_pending_writes'), null);
  assert.equal(interrupted.state, 'source_missing');
  assert.equal(interrupted.snapshot_length, raw.length);

  localStorage.setItem('lugdurum_pending_writes', raw);
  const resumed = (await storage.migrateLegacyStorage(['lugdurum_pending_writes']))[0];
  assert.equal(resumed.state, 'verified');
  assert.equal((await storage.get('legacy_imports', 'lugdurum_pending_writes')).raw_value, raw);
});

test('reports an absent legacy key as missing before any snapshot exists', async () => {
  const storage = makeStorage();
  const result = await storage.migrateLegacyStorage(['lugdurum_pending_writes']);
  assert.equal(result[0].state, 'missing');
  assert.equal(await storage.get('legacy_imports', 'lugdurum_pending_writes'), undefined);
  assert.equal(await storage.get('migration_state', 'localStorage:lugdurum_pending_writes'), undefined);
});

test('upserts event-plan snapshots atomically, preserves pending rows, and refreshes server revisions', async () => {
  const storage = makeStorage();
  const legacy = { inscription_id: 'TEST_PLAN_CACHE_001', nom: 'Cache local ancien' };
  const imported = await storage.putEntities({ inscriptions_evenements: [legacy] }, {
    preserveExisting: true, syncState: 'legacy'
  });
  assert.deepEqual(imported, { written: 1, skipped: 0 });
  assert.equal((await storage.get('inscriptions_evenements', legacy.inscription_id))._v3_sync_state, 'legacy');

  const server = { ...legacy, nom: 'Donnée serveur', _server_revision: 4 };
  const refreshed = await storage.putEntities({ inscriptions_evenements: [server] }, { preservePending: true });
  assert.deepEqual(refreshed, { written: 1, skipped: 0 });
  assert.equal((await storage.get('inscriptions_evenements', legacy.inscription_id))._server_revision, 4);

  const pending = eventPlanBundle('CACHE_PENDING');
  await storage.persistEventPlanBundle(pending, {
    operation_id: 'TEST_OP_EVENT_CACHE_PENDING', type: 'event-plan.save', payload: pending
  });
  const pendingRow = pending.inscription;
  const protectedRefresh = await storage.putEntities({ inscriptions_evenements: [{
    ...pendingRow, nom: 'Version serveur antérieure', _server_revision: 1
  }] }, { preservePending: true });
  assert.deepEqual(protectedRefresh, { written: 0, skipped: 1 });
  assert.equal((await storage.get('inscriptions_evenements', pendingRow.inscription_id)).nom, pendingRow.nom);
  assert.equal((await storage.get('inscriptions_evenements', pendingRow.inscription_id))._v3_sync_state, 'pending');
});

test('rejects invalid bulk cache rows before any IndexedDB write', async () => {
  const storage = makeStorage();
  await assert.rejects(storage.putEntities({
    inscriptions_evenements: [{ inscription_id: 'TEST_BULK_VALID' }],
    missions_vente: [{ nom: 'Identifiant manquant' }]
  }), /Identifiant mission_id manquant/);
  assert.equal((await storage.getAll('inscriptions_evenements')).length, 0);
  assert.equal((await storage.getAll('missions_vente')).length, 0);
});

test('concurrent retries of one queued operation are idempotent and reject a changed payload', async () => {
  const storage = makeStorage();
  const operation = {
    operation_id: 'TEST_OP_RACE', type: 'sale.create',
    payload: { transaction_id: 'TEST_TX_RACE', total_encaisse_ttc: 18 }
  };
  const [first, second] = await Promise.all([
    storage.enqueueOperation(operation),
    storage.enqueueOperation(operation)
  ]);

  assert.equal([first, second].filter((result) => result.inserted).length, 1);
  assert.equal((await storage.getAll('pending_operations')).length, 1);
  await assert.rejects(
    storage.enqueueOperation({ ...operation, payload: { transaction_id: 'TEST_TX_RACE', total_encaisse_ttc: 19 } }),
    { name: 'ConflictError' }
  );
});

test('persists a fee and its sync operation in one IndexedDB transaction with revision protection', async () => {
  const storage = makeStorage();
  const fee = {
    frais_id: 'TEST_FEE_LOCAL_001', mission_id: 'TEST_EVENT', stock_mission_id: 'TEST_STOCK',
    journee_id: 'TEST_DAY', montant_ttc: '3.50', _server_revision: 0
  };
  const operation = {
    operation_id: 'TEST_OP_FEE_001', type: 'fee.upsert',
    payload: { frais: fee, expected_revision: 0 }
  };
  const result = await storage.persistEntityOperation('frais', fee, operation);
  assert.equal(result.saved, true);
  assert.equal((await storage.get('frais', fee.frais_id))._v3_sync_state, 'pending');
  assert.equal((await storage.get('pending_operations', operation.operation_id)).payload.frais.frais_id, fee.frais_id);

  const replay = await storage.persistEntityOperation('frais', fee, operation);
  assert.equal(replay.idempotent, true);
  await assert.rejects(storage.persistEntityOperation('frais', { ...fee, montant_ttc: '4.50' }, {
    ...operation, payload: { frais: { ...fee, montant_ttc: '4.50' }, expected_revision: 0 }
  }), { name: 'ConflictError' });
  await assert.rejects(storage.persistEntityOperation('frais', { ...fee, montant_ttc: '4.00' }, {
    operation_id: 'TEST_OP_FEE_STALE', type: 'fee.upsert',
    payload: { frais: { ...fee, montant_ttc: '4.00' }, expected_revision: 1 }
  }), { name: 'ConflictError' });
  assert.equal((await storage.get('pending_operations', operation.operation_id)).state, 'pending');
});

test('confirms a fee revision and queue state atomically in IndexedDB', async () => {
  const storage = makeStorage();
  const fee = { frais_id: 'TEST_FEE_ACK', montant_ttc: '3.50', _server_revision: 0 };
  await storage.persistEntityOperation('frais', fee, {
    operation_id: 'TEST_OP_FEE_ACK', type: 'fee.upsert',
    payload: { frais: fee, expected_revision: 0 }
  });
  const confirmation = await storage.confirmFeeOperation('TEST_OP_FEE_ACK', {
    status: 'confirmed', idempotent: false, revision: 1, server_cursor: 91,
    created_at: '2026-12-05T10:00:00.000Z', updated_at: '2026-12-05T10:01:00.000Z'
  });
  const operation = await storage.get('pending_operations', 'TEST_OP_FEE_ACK');
  const savedFee = await storage.get('frais', 'TEST_FEE_ACK');
  const replay = await storage.confirmFeeOperation('TEST_OP_FEE_ACK', { revision: 1, server_cursor: 91 });
  assert.equal(confirmation.confirmed, true);
  assert.equal(confirmation.revision, 1);
  assert.equal(operation.state, 'confirmed');
  assert.equal(operation.server_cursor, 91);
  assert.equal(savedFee._server_revision, 1);
  assert.equal(savedFee._v3_sync_state, 'synced');
  assert.equal(savedFee.updated_at, '2026-12-05T10:01:00.000Z');
  assert.equal(replay.idempotent, true);
});

function closureBundle(suffix = '001') {
  const dayId = `TEST_DAY_CLOSURE_${suffix}`;
  const stockId = `TEST_STOCK_CLOSURE_${suffix}`;
  const closureId = `TEST_CLOSURE_${suffix}`;
  const movementId = `TEST_CLOSURE_MOVE_${suffix}`;
  return {
    cloture: { salon_id: dayId, cloture_id: closureId, journee_id: dayId,
      mission_id: `TEST_EVENT_${suffix}`, stock_mission_id: stockId, statut: 'cloturee',
      total_reel: '18.00', _server_revision: 0 },
    movements: [{ mouvement_stock_id: movementId, type_mouvement: 'CLOTURE_COMPTE',
      mission_id: `TEST_EVENT_${suffix}`, stock_mission_id: stockId, journee_id: dayId,
      source_type: 'CLOTURE', source_id: closureId, quantite: 1, _server_revision: 0 }],
    journee: { journee_id: dayId, mission_id: `TEST_EVENT_${suffix}`, stock_mission_id: stockId,
      statut: 'cloture', cloture_id: closureId, closed_at: '2026-12-05T20:00:00.000Z', _server_revision: 1 },
    mission_stock: { mission_id: stockId, statut: 'cloture', _server_revision: 1 },
    expected_revisions: { closure: 0, journee: 1, mission_stock: 1,
      movements: { [movementId]: 0 } }
  };
}

function stockPreparationBundle(suffix = '001') {
  const stockId = `TEST_STOCK_PREP_${suffix}`;
  const dayId = `TEST_DAY_PREP_${suffix}`;
  const movementId = `TEST_MOVE_PREP_${suffix}`;
  return {
    mission_stock: { mission_id: stockId, statut: 'pret', total_bouteilles_preparees: 22, _server_revision: 3 },
    journees: [{ journee_id: dayId, mission_id: `TEST_EVENT_${suffix}`, stock_mission_id: stockId,
      statut: 'pret', _server_revision: 4 }],
    mouvements: [{ mouvement_stock_id: movementId, mission_id: stockId, stock_mission_id: stockId,
      journee_id: dayId, type_mouvement: 'PREPARATION', sens: 'ENTREE', sku_id: 'TEST_SKU',
      quantite: 2, statut: 'valide', _server_revision: 0 }],
    expected_revisions: { mission_stock: 3, days: { [dayId]: 4 }, movements: { [movementId]: 0 } }
  };
}

async function seedStockPreparationContext(storage, bundle) {
  await storage.putEntity('missions_stock', bundle.mission_stock);
  for (const day of bundle.journees) await storage.putEntity('journees_vente', day);
}

test('persists stock preparation movement rows, mission, days and queue atomically', async () => {
  const storage = makeStorage();
  const bundle = stockPreparationBundle();
  await seedStockPreparationContext(storage, bundle);
  const operation = { operation_id: 'TEST_OP_STOCK_PREP_001', type: 'stock-preparation.save', payload: bundle };
  const saved = await storage.persistStockPreparationBundle(bundle, operation);
  const replay = await storage.persistStockPreparationBundle(bundle, operation);
  assert.equal(saved.saved, true);
  assert.equal(replay.idempotent, true);
  assert.equal((await storage.get('missions_stock', bundle.mission_stock.mission_id))._v3_sync_state, 'pending');
  assert.equal((await storage.get('journees_vente', bundle.journees[0].journee_id))._v3_sync_state, 'pending');
  assert.equal((await storage.get('mouvements_stock', bundle.mouvements[0].mouvement_stock_id))._v3_sync_state, 'pending');
  assert.equal((await storage.getAll('pending_operations')).length, 1);

  const editedBundle = structuredClone(bundle);
  editedBundle.mouvements[0].quantite = 5;
  const coalesced = await storage.persistStockPreparationBundle(editedBundle, {
    ...operation, payload: editedBundle
  });
  assert.equal(coalesced.saved, true);
  assert.equal(coalesced.coalesced, true);
  assert.equal((await storage.getAll('pending_operations')).length, 1);
  assert.equal((await storage.get('pending_operations', operation.operation_id)).payload.mouvements[0].quantite, 5);
  assert.equal((await storage.get('mouvements_stock', bundle.mouvements[0].mouvement_stock_id)).quantite, 5);

  await assert.rejects(storage.persistStockPreparationBundle(editedBundle, {
    operation_id: 'TEST_OP_STOCK_PREP_STALE', type: 'stock-preparation.save', payload: editedBundle
  }), { name: 'ConflictError' });
  assert.equal((await storage.getAll('pending_operations')).length, 1);
});


test('creates a stock mission and links an unassigned day atomically in IndexedDB', async () => {
  const storage = makeStorage();
  const bundle = stockPreparationBundle('CREATE');
  bundle.mission_stock._server_revision = 0;
  bundle.expected_revisions.mission_stock = 0;
  const sourceDay = { ...bundle.journees[0], stock_mission_id: '' };
  bundle.journees[0] = { ...sourceDay, stock_mission_id: bundle.mission_stock.mission_id };
  await storage.putEntity('journees_vente', sourceDay);
  const operationId = 'TEST_OP_STOCK_PREP_CREATE';
  const result = await storage.persistStockPreparationBundle(bundle, {
    operation_id: operationId, type: 'stock-preparation.save', payload: bundle
  });
  assert.equal(result.saved, true);
  assert.equal((await storage.get('missions_stock', bundle.mission_stock.mission_id))._v3_sync_state, 'pending');
  assert.equal((await storage.get('journees_vente', sourceDay.journee_id)).stock_mission_id, bundle.mission_stock.mission_id);
  assert.equal((await storage.get('pending_operations', operationId)).state, 'pending');
});

test('keeps shared stock for a new day without creating a preparation movement', async () => {
  const storage = makeStorage();
  const bundle = stockPreparationBundle('CARRY');
  const originalDay = bundle.journees[0];
  const sourceDay = { ...originalDay, journee_id: 'TEST_DAY_CARRY', mission_id: 'TEST_EVENT_CARRY',
    stock_mission_id: '', date: '2026-12-06', statut: 'prevu', _server_revision: 1 };
  bundle.journees = [{ ...sourceDay, stock_mission_id: bundle.mission_stock.mission_id }];
  bundle.mouvements = [];
  bundle.expected_revisions.days = { [sourceDay.journee_id]: 1 };
  bundle.expected_revisions.movements = {};
  await storage.putEntity('missions_stock', bundle.mission_stock);
  await storage.putEntity('journees_vente', sourceDay);
  const result = await storage.persistStockPreparationBundle(bundle, {
    operation_id: 'TEST_OP_STOCK_PREP_CARRY', type: 'stock-preparation.save', payload: bundle
  });
  assert.equal(result.saved, true);
  assert.equal((await storage.get('journees_vente', sourceDay.journee_id)).stock_mission_id, bundle.mission_stock.mission_id);
  assert.equal((await storage.getAll('mouvements_stock')).length, 0);
});

test('confirms stock preparation revisions and its queue in one IndexedDB transaction', async () => {
  const storage = makeStorage();
  const bundle = stockPreparationBundle('ACK');
  await seedStockPreparationContext(storage, bundle);
  const operationId = 'TEST_OP_STOCK_PREP_ACK';
  await storage.persistStockPreparationBundle(bundle, { operation_id: operationId, type: 'stock-preparation.save', payload: bundle });
  const receipt = { status: 'confirmed', idempotent: false, server_cursor: 200,
    revision: {
      [`missions_stock:${bundle.mission_stock.mission_id}`]: 4,
      [`journees_vente:${bundle.journees[0].journee_id}`]: 5,
      [`mouvements_stock:${bundle.mouvements[0].mouvement_stock_id}`]: 1
    }};
  const confirmed = await storage.confirmStockPreparationOperation(operationId, receipt);
  const replay = await storage.confirmStockPreparationOperation(operationId, receipt);
  assert.equal(confirmed.confirmed, true);
  assert.equal(confirmed.server_cursor, 200);
  assert.equal(replay.idempotent, true);
  assert.equal((await storage.get('pending_operations', operationId)).state, 'confirmed');
  assert.equal((await storage.get('missions_stock', bundle.mission_stock.mission_id))._server_revision, 4);
  assert.equal((await storage.get('journees_vente', bundle.journees[0].journee_id))._server_revision, 5);
  assert.equal((await storage.get('mouvements_stock', bundle.mouvements[0].mouvement_stock_id))._server_revision, 1);
  assert.equal((await storage.get('mouvements_stock', bundle.mouvements[0].mouvement_stock_id))._v3_sync_state, 'synced');
});

function eventPlanBundle(suffix = '001') {
  const inscriptionId = `TEST_EVENT_PLAN_INS_${suffix}`;
  const eventId = `TEST_EVENT_PLAN_EVT_${suffix}`;
  const dayId = `TEST_EVENT_PLAN_DAY_${suffix}`;
  return {
    inscription: { inscription_id: inscriptionId, evenement_id: eventId, statut: 'ACCEPTE', _server_revision: 0 },
    event: { mission_id: eventId, inscription_id: inscriptionId, date_debut: '2026-12-20', date_fin: '2026-12-20',
      statut: 'prevu', _server_revision: 0 },
    journees: [{ journee_id: dayId, mission_id: eventId, evenement_id: eventId, stock_mission_id: '',
      date: '2026-12-20', statut: 'prevu', _server_revision: 0 }],
    expected_revisions: { inscription: 0, mission: 0, days: { [dayId]: 0 } }
  };
}

test('persists inscription, event, sale days and their queue atomically with revision protection', async () => {
  const storage = makeStorage();
  const bundle = eventPlanBundle();
  const operation = { operation_id: 'TEST_OP_EVENT_PLAN_001', type: 'event-plan.save', payload: bundle };
  const saved = await storage.persistEventPlanBundle(bundle, operation);
  const replay = await storage.persistEventPlanBundle(bundle, operation);
  assert.equal(saved.saved, true);
  assert.equal(replay.idempotent, true);
  assert.equal((await storage.get('inscriptions_evenements', bundle.inscription.inscription_id))._v3_sync_state, 'pending');
  assert.equal((await storage.get('missions_vente', bundle.event.mission_id))._v3_sync_state, 'pending');
  assert.equal((await storage.get('journees_vente', bundle.journees[0].journee_id))._v3_sync_state, 'pending');
  assert.equal((await storage.getAll('pending_operations')).length, 1);

  const differentPayload = structuredClone(bundle);
  differentPayload.inscription.nom = 'Autre contenu';
  await assert.rejects(storage.persistEventPlanBundle(differentPayload, operation), { name: 'ConflictError' });
  await assert.rejects(storage.persistEventPlanBundle(bundle, {
    operation_id: 'TEST_OP_EVENT_PLAN_STALE', type: 'event-plan.save', payload: bundle
  }), { name: 'ConflictError' });
  assert.equal((await storage.getAll('pending_operations')).length, 1);
});

test('confirms all event plan revisions and queue state atomically in IndexedDB', async () => {
  const storage = makeStorage();
  const bundle = eventPlanBundle('ACK');
  const operationId = 'TEST_OP_EVENT_PLAN_ACK';
  await storage.persistEventPlanBundle(bundle, { operation_id: operationId, type: 'event-plan.save', payload: bundle });
  const receipt = { status: 'confirmed', idempotent: false, server_cursor: 250,
    updated_at: '2026-12-06T10:00:00.000Z', revision: {
      [`inscriptions_evenements:${bundle.inscription.inscription_id}`]: 1,
      [`missions_vente:${bundle.event.mission_id}`]: 1,
      [`journees_vente:${bundle.journees[0].journee_id}`]: 1
    } };
  const confirmed = await storage.confirmEventPlanOperation(operationId, receipt);
  const replay = await storage.confirmEventPlanOperation(operationId, receipt);
  assert.equal(confirmed.confirmed, true);
  assert.equal(confirmed.server_cursor, 250);
  assert.equal(replay.idempotent, true);
  assert.equal((await storage.get('pending_operations', operationId)).state, 'confirmed');
  for (const [store, key] of [
    ['inscriptions_evenements', bundle.inscription.inscription_id],
    ['missions_vente', bundle.event.mission_id],
    ['journees_vente', bundle.journees[0].journee_id]
  ]) {
    const row = await storage.get(store, key);
    assert.equal(row._server_revision, 1);
    assert.equal(row._v3_sync_state, 'synced');
    assert.equal(row.updated_at, receipt.updated_at);
  }
});

test('rejects event plans that reassign a day already used by stock preparation', async () => {
  const storage = makeStorage();
  const bundle = eventPlanBundle('USED');
  const day = { ...bundle.journees[0], stock_mission_id: 'TEST_USED_STOCK', _server_revision: 3 };
  await storage.putEntity('inscriptions_evenements', { ...bundle.inscription, _server_revision: 2 });
  await storage.putEntity('missions_vente', { ...bundle.event, _server_revision: 4 });
  await storage.putEntity('journees_vente', day);
  const attempted = { ...bundle, inscription: { ...bundle.inscription, _server_revision: 2 },
    event: { ...bundle.event, _server_revision: 4 }, journees: [day],
    expected_revisions: { inscription: 2, mission: 4, days: { [day.journee_id]: 3 } } };
  await assert.rejects(storage.persistEventPlanBundle(attempted, {
    operation_id: 'TEST_OP_EVENT_PLAN_USED', type: 'event-plan.save', payload: attempted
  }), /Journée invalide/);
  assert.equal((await storage.getAll('pending_operations')).length, 0);
});

test('persists closure snapshot, stock counts, day, mission and queue atomically in IndexedDB', async () => {
  const storage = makeStorage();
  const bundle = closureBundle();
  const operation = { operation_id: 'TEST_OP_CLOSURE_001', type: 'closure.save', payload: bundle };
  const first = await storage.persistClosureBundle(bundle, operation);
  const replay = await storage.persistClosureBundle(bundle, operation);
  assert.equal(first.saved, true);
  assert.equal(replay.idempotent, true);
  assert.equal((await storage.get('clotures_journees', bundle.cloture.salon_id))._v3_sync_state, 'pending');
  assert.equal((await storage.get('mouvements_stock', bundle.movements[0].mouvement_stock_id))._v3_sync_state, 'pending');
  assert.equal((await storage.get('journees_vente', bundle.journee.journee_id)).statut, 'cloture');
  assert.equal((await storage.get('missions_stock', bundle.mission_stock.mission_id))._v3_sync_state, 'pending');
  assert.equal((await storage.getAll('pending_operations')).length, 1);

  await assert.rejects(storage.persistClosureBundle(bundle, {
    operation_id: 'TEST_OP_CLOSURE_STALE', type: 'closure.save', payload: bundle
  }), { name: 'ConflictError' });
  assert.equal((await storage.getAll('pending_operations')).length, 1);
});

test('confirms all parts of a closure and its durable queue in one IndexedDB transaction', async () => {
  const storage = makeStorage();
  const bundle = closureBundle('ACK');
  const operationId = 'TEST_OP_CLOSURE_ACK';
  await storage.persistClosureBundle(bundle, { operation_id: operationId, type: 'closure.save', payload: bundle });
  const receipt = {
    status: 'confirmed', idempotent: false, server_cursor: 143, updated_at: '2026-12-06T10:00:00.000Z',
    revision: {
      [`clotures_journees:${bundle.cloture.salon_id}`]: 1,
      [`mouvements_stock:${bundle.movements[0].mouvement_stock_id}`]: 1,
      [`journees_vente:${bundle.journee.journee_id}`]: 2,
      [`missions_stock:${bundle.mission_stock.mission_id}`]: 2
    }
  };
  const confirmation = await storage.confirmClosureOperation(operationId, receipt);
  const replay = await storage.confirmClosureOperation(operationId, receipt);
  assert.equal(confirmation.confirmed, true);
  assert.equal(confirmation.server_cursor, 143);
  assert.equal(replay.idempotent, true);
  assert.equal((await storage.get('pending_operations', operationId)).state, 'confirmed');
  assert.equal((await storage.get('clotures_journees', bundle.cloture.salon_id))._server_revision, 1);
  assert.equal((await storage.get('mouvements_stock', bundle.movements[0].mouvement_stock_id))._server_revision, 1);
  assert.equal((await storage.get('journees_vente', bundle.journee.journee_id))._server_revision, 2);
  assert.equal((await storage.get('missions_stock', bundle.mission_stock.mission_id))._v3_sync_state, 'synced');
});

test('confirms the server receipt and local transaction atomically in IndexedDB', async () => {
  const storage = makeStorage();
  await storage.persistSaleBundle(saleBundle('ACK'));

  const confirmation = await storage.confirmOperation('TEST_OP_ACK', {
    status: 'confirmed', idempotent: false, server_cursor: 42
  });
  const operation = await storage.get('pending_operations', 'TEST_OP_ACK');
  const transaction = await storage.get('transactions', 'TEST_TX_ACK');
  const repeated = await storage.confirmOperation('TEST_OP_ACK', { server_cursor: 42 });

  assert.equal(confirmation.confirmed, true);
  assert.equal(confirmation.server_cursor, 42);
  assert.equal(operation.state, 'confirmed');
  assert.equal(operation.server_cursor, 42);
  assert.equal(transaction.sync_status, 'confirmed');
  assert.equal(transaction.server_cursor, 42);
  assert.equal(repeated.idempotent, true);
});

test('does not confirm a queued operation if its local transaction is missing', async () => {
  const storage = makeStorage();
  await storage.persistSaleBundle(saleBundle('ACK_MISSING'));
  await storage.deleteEntity('transactions', 'TEST_TX_ACK_MISSING');

  await assert.rejects(storage.confirmOperation('TEST_OP_ACK_MISSING'));
  const operation = await storage.get('pending_operations', 'TEST_OP_ACK_MISSING');
  assert.equal(operation.state, 'pending');
});

test('claims a sync operation atomically and allows recovery after its lease expires', async () => {
  const storage = makeStorage();
  const createdAt = new Date();
  const start = new Date(createdAt.getTime() + 1000);
  const bundle = saleBundle('LEASE');
  bundle.operation.created_at = createdAt.toISOString();
  bundle.operation.next_attempt_at = createdAt.toISOString();
  await storage.persistSaleBundle(bundle);

  const claims = await Promise.all([
    storage.claimOperation(bundle.operation.operation_id, 'tab-a', { now: start }),
    storage.claimOperation(bundle.operation.operation_id, 'tab-b', { now: start })
  ]);
  assert.equal(claims.filter((result) => result.claimed).length, 1);
  assert.equal(claims.filter((result) => result.reason === 'lease_active').length, 1);
  assert.equal((await storage.listPendingOperations(10, new Date(start.getTime() + 30_000).toISOString())).length, 0);

  const recoveredAt = new Date(start.getTime() + 61_000);
  const recoveredQueue = await storage.listPendingOperations(10, recoveredAt.toISOString());
  assert.equal(recoveredQueue.length, 1);
  const recovery = await storage.claimOperation(bundle.operation.operation_id, 'tab-c', { now: recoveredAt });
  assert.equal(recovery.claimed, true);
  assert.equal(recovery.operation.claimed_by, 'tab-c');
});

test('filters pending operations by IDs and types before applying the batch limit', async () => {
  const storage = makeStorage();
  const firstSale = saleBundle('FILTER_FIRST');
  const selectedSale = saleBundle('FILTER_SELECTED');
  await storage.persistSaleBundle(firstSale);
  await storage.persistSaleBundle(selectedSale);
  const fee = {
    frais_id: 'TEST_FILTER_FEE_001', user_id: 'TEST_VENDOR_FILTER_SELECTED',
    journee_id: 'TEST_DAY_FILTER_SELECTED', stock_mission_id: 'TEST_STOCK_FILTER_SELECTED',
    montant_ttc: 4.25
  };
  await storage.persistEntityOperation('frais', fee, {
    operation_id: 'TEST_FILTER_FEE_OP_001',
    type: 'fee.upsert',
    payload: { frais: fee, expected_revision: 0 },
    user_id: fee.user_id
  });

  const now = new Date().toISOString();
  const salesOnly = await storage.listPendingOperations(10, now, { operationTypes: ['sale.create'] });
  assert.deepEqual(salesOnly.map((operation) => operation.operation_id).sort(),
    [firstSale.operation.operation_id, selectedSale.operation.operation_id].sort());
  const selectedOnly = await storage.listPendingOperations(1, now, {
    operationIds: [selectedSale.operation.operation_id],
    operationTypes: ['sale.create']
  });
  assert.deepEqual(selectedOnly.map((operation) => operation.operation_id), [selectedSale.operation.operation_id]);
});

test('a not-yet-due retry does not crowd a ready sale out of the sync batch', async () => {
  const storage = makeStorage();
  const now = new Date('2026-12-05T22:00:00.000Z');
  const deferred = saleBundle('STARVED');
  deferred.operation.created_at = now.toISOString();
  deferred.operation.next_attempt_at = new Date(now.getTime() + 60_000).toISOString();
  await storage.persistSaleBundle(deferred);

  const ready = saleBundle('READY');
  ready.operation.created_at = new Date(now.getTime() + 1000).toISOString();
  ready.operation.next_attempt_at = now.toISOString();
  await storage.persistSaleBundle(ready);

  const batch = await storage.listPendingOperations(1, now.toISOString());
  assert.equal(batch.length, 1);
  assert.equal(batch[0].operation_id, ready.operation.operation_id);
});


test('production bundle is persisted atomically and confirmed with every server revision', async () => {
  const storage = makeStorage();
  const recipeId = 'TEST_RECIPE_STORAGE_001';
  const ingredientId = 'TEST_ING_STORAGE_001';
  const bundle = {
    bundle_type: 'recipe',
    rows: [
      { table: 'recettes', expected_revision: 0, row: { recette_id: recipeId, nom: 'Recette test', updated_at: '2026-12-06T14:00:00.000Z' } },
      { table: 'ingredients', expected_revision: 0, row: { ingredient_id: ingredientId, nom: 'Sucre test' } },
      { table: 'recettes_ingredients', expected_revision: 0, row: {
        recette_ingredient_id: 'TEST_RECIPE_ING_STORAGE_001', recette_id: recipeId,
        ingredient_id: ingredientId, quantite_par_litre_rhum: 12, unite: 'g'
      } }
    ]
  };
  const operation = { operation_id: 'TEST_PROD_STORAGE_OP_001', type: 'production.save', user_id: 'TEST_ADMIN' };
  const saved = await storage.persistProductionBundle(bundle, operation);
  assert.equal(saved.saved, true);
  const queued = await storage.get('pending_operations', operation.operation_id);
  assert.equal(queued.state, 'pending');
  assert.equal(queued.payload.bundle_type, 'recipe');
  assert.equal(queued.payload.rows.length, 3);
  assert.equal(queued.payload.rows[0].row._v3_sync_state, undefined);
  assert.equal((await storage.get('recettes', recipeId))._v3_sync_state, 'pending');
  assert.equal((await storage.get('ingredients', ingredientId))._server_revision, 0);
  assert.equal((await storage.persistProductionBundle(bundle, operation)).idempotent, true);
  const keys = { recettes: 'recette_id', ingredients: 'ingredient_id', recettes_ingredients: 'recette_ingredient_id' };
  const revisions = Object.fromEntries(queued.payload.rows.map((item) =>
    [item.table + ':' + item.row[keys[item.table]], 1]));
  const confirmed = await storage.confirmProductionOperation(operation.operation_id, {
    status: 'confirmed', idempotent: false, revisions, server_cursor: 405, updated_at: '2026-12-06T14:05:00.000Z'
  });
  assert.equal(confirmed.confirmed, true);
  assert.equal((await storage.get('recettes', recipeId))._server_revision, 1);
  assert.equal((await storage.get('recettes', recipeId)).updated_at, '2026-12-06T14:05:00.000Z');
  assert.equal((await storage.get('recettes_ingredients', 'TEST_RECIPE_ING_STORAGE_001'))._v3_sync_state, 'synced');
  assert.equal((await storage.get('pending_operations', operation.operation_id)).state, 'confirmed');
});

test('production bundle rejects cross-recipe rows before writing IndexedDB', async () => {
  const storage = makeStorage();
  const bundle = {
    bundle_type: 'recipe',
    rows: [
      { table: 'recettes', expected_revision: 0, row: { recette_id: 'TEST_RECIPE_STORAGE_002', nom: 'Recette test' } },
      { table: 'recettes_ingredients', expected_revision: 0, row: {
        recette_ingredient_id: 'TEST_RECIPE_ING_STORAGE_002', recette_id: 'TEST_RECIPE_OTHER',
        ingredient_id: 'TEST_ING_STORAGE_002', quantite_par_litre_rhum: 2, unite: 'g'
      } }
    ]
  };
  await assert.rejects(storage.persistProductionBundle(bundle, {
    operation_id: 'TEST_PROD_STORAGE_OP_002', type: 'production.save'
  }), /autre recette/);
  assert.equal(await storage.get('recettes', 'TEST_RECIPE_STORAGE_002'), undefined);
  assert.equal(await storage.get('pending_operations', 'TEST_PROD_STORAGE_OP_002'), undefined);
});

test('production bundle rejects stale local revisions and unsupported tables', async () => {
  const storage = makeStorage();
  await storage.putEntity('recettes', { recette_id: 'TEST_RECIPE_STORAGE_003', nom: 'Existante',
    _server_revision: 2, _v3_sync_state: 'synced' });
  await assert.rejects(storage.persistProductionBundle({ bundle_type: 'recipe', rows: [
    { table: 'recettes', expected_revision: 1, row: { recette_id: 'TEST_RECIPE_STORAGE_003', nom: 'Obsolète' } }
  ] }, { operation_id: 'TEST_PROD_STORAGE_OP_003', type: 'production.save' }), /révision locale/);
  await assert.rejects(storage.persistProductionBundle({ bundle_type: 'recipe', rows: [
    { table: 'transactions', expected_revision: 0, row: { transaction_id: 'TEST_TX_FORBIDDEN' } }
  ] }, { operation_id: 'TEST_PROD_STORAGE_OP_004', type: 'production.save' }), /non autorisée/);
  assert.equal((await storage.get('recettes', 'TEST_RECIPE_STORAGE_003')).nom, 'Existante');
});

test('une journée historique conserve toutes ses lignes et confirme les révisions ensemble', async () => {
  const storage = makeStorage();
  const common = { source: 'SAISIE_HISTORIQUE' };
  const rows = [
    { table: 'missions_vente', row: { ...common, mission_id: 'H_EVT' }, expected_revision: 0 },
    { table: 'missions_stock', row: { ...common, mission_id: 'H_STOCK', evenement_id: 'H_EVT' }, expected_revision: 0 },
    { table: 'journees_vente', row: { ...common, journee_id: 'H_DAY', mission_id: 'H_EVT', stock_mission_id: 'H_STOCK' }, expected_revision: 0 }
  ];
  const operation = { operation_id: 'historical:local-test', type: 'historical-day.save', user_id: 'TEST_ADMIN' };
  const bundle = { bundle_type: 'historical', rows };
  assert.equal((await storage.persistProductionBundle(bundle, operation)).saved, true);
  assert.equal((await storage.persistProductionBundle(bundle, operation)).idempotent, true);
  assert.equal((await storage.get('journees_vente', 'H_DAY'))._v3_sync_state, 'pending');
  await storage.confirmProductionOperation(operation.operation_id, { status: 'confirmed', revisions: {
    'missions_vente:H_EVT': 1, 'missions_stock:H_STOCK': 1, 'journees_vente:H_DAY': 1
  } });
  assert.equal((await storage.get('journees_vente', 'H_DAY'))._server_revision, 1);
  assert.equal((await storage.get('pending_operations', operation.operation_id)).state, 'confirmed');
  await assert.rejects(() => storage.persistProductionBundle(bundle, { ...operation, type: 'production.save' }), /type/);
});
