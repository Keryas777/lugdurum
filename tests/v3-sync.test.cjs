const test = require('node:test');
const assert = require('node:assert/strict');
const { IDBFactory } = require('fake-indexeddb');
const storageApi = require('../docs/lugdurum-storage-v3.js');
const syncApi = require('../docs/lugdurum-sync-v3.js');
const productionMath = require('../docs/production-v3.js');

let nextDatabase = 0;
const FIXED_NOW = new Date('2026-12-05T22:00:00.000Z');

function makeStorage() {
  return storageApi.create({ name: `lugdurum-v3-sync-${++nextDatabase}`, indexedDB: new IDBFactory() });
}

function saleBundle(suffix = '001') {
  const transactionId = `TEST_SYNC_TX_${suffix}`;
  return {
    transaction: {
      transaction_id: transactionId,
      user_id: 'TEST_SYNC_USER',
      mission_id: 'TEST_SYNC_EVENT',
      journee_id: 'TEST_SYNC_DAY',
      stock_mission_id: 'TEST_SYNC_STOCK',
      total_catalogue_ttc: 18,
      total_encaisse_ttc: 18,
      mode_paiement: 'ESP',
      paiement_statut: 'PAYE',
      statut: 'validee',
      source: 'WEBAPP_ESPECES'
    },
    lines: [{
      ligne_id: `TEST_SYNC_LINE_${suffix}`,
      transaction_id: transactionId,
      sku_id: 'TEST_SYNC_SKU',
      quantite: 1,
      total_catalogue_ligne_ttc: 18
    }],
    movements: [{
      mouvement_stock_id: `MVT_TEST_SYNC_LINE_${suffix}_VENTE`,
      transaction_id: transactionId,
      journee_id: 'TEST_SYNC_DAY',
      stock_mission_id: 'TEST_SYNC_STOCK',
      sku_id: 'TEST_SYNC_SKU',
      quantite: -1
    }],
    operation: {
      operation_id: `TEST_SYNC_OP_${suffix}`,
      type: 'sale.create',
      user_id: 'TEST_SYNC_USER',
      created_at: FIXED_NOW.toISOString(),
      next_attempt_at: FIXED_NOW.toISOString()
    }
  };
}

async function queueSale(storage, suffix) {
  const bundle = saleBundle(suffix);
  await storage.persistSaleBundle(bundle);
  return bundle;
}

function createSync(storage, fetch, getAccessToken = async () => 'synthetic.jwt.token') {
  return syncApi.create({
    baseUrl: 'https://v3-dev.example',
    storage,
    fetch,
    getAccessToken,
    now: () => FIXED_NOW
  });
}

test('sync sends a durable mixed-payment cancellation once and confirms its local journal', async () => {
  const storage = makeStorage();
  const attempt = {
    attempt_id: 'SUMUP_ATTEMPT_SYNC_MIXED_001',
    transaction_id: 'TEST_TX_SYNC_MIXED_001',
    foreign_tx_id: 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000',
    user_id: 'TEST_SYNC_USER', mission_id: 'TEST_SYNC_EVENT',
    journee_id: 'TEST_SYNC_DAY', stock_mission_id: 'TEST_SYNC_STOCK',
    amount_cents: 2299, payment_mode: 'MIXTE', sale_total_cents: 3299,
    cash_cents: 1000, cheque_cents: 0, currency: 'EUR',
    state: 'rejected', server_registered: true, sumup_status: 'FAILED',
    created_at: FIXED_NOW.toISOString(), updated_at: FIXED_NOW.toISOString()
  };
  await storage.persistPaymentAttempt(attempt);
  const cancellation = {
    cancellation_id: 'CAN_SUMUP_SYNC_MIXED_001',
    operation_id: 'OP_CAN_SUMUP_SYNC_MIXED_001',
    attempt_id: attempt.attempt_id, user_id: attempt.user_id,
    refund_confirmed: true, created_at: FIXED_NOW.toISOString()
  };
  await storage.persistPaymentCancellation(cancellation);
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      ok: true, status: 'confirmed', idempotent: false,
      cancellation_id: cancellation.cancellation_id,
      attempt_id: attempt.attempt_id, refunded_cash_cents: 1000, refunded_cheque_cents: 0
    }), { status: 201, headers: { 'content-type': 'application/json' } });
  });

  const result = await sync.syncOnce({ operationTypes: ['payment.cancel'] });
  assert.equal(result.processed, 1);
  assert.equal(request.url, 'https://v3-dev.example/api/v3/payments/cancellations');
  assert.equal(request.options.credentials, 'omit');
  assert.deepEqual(JSON.parse(request.options.body), {
    operation_id: cancellation.operation_id,
    cancellation_id: cancellation.cancellation_id,
    attempt_id: attempt.attempt_id,
    refund_confirmed: true
  });
  assert.equal((await storage.get('payment_cancellations', cancellation.cancellation_id)).state, 'confirmed');
  assert.equal((await storage.get('pending_operations', cancellation.operation_id)).state, 'confirmed');
  assert.equal((await storage.get('payment_attempts', attempt.attempt_id)).cancellation_state, 'confirmed');
  assert.equal((await storage.getAll('transactions')).length, 0);
});

test('sync posts one sale, then atomically marks its local record confirmed', async () => {
  const storage = makeStorage();
  const bundle = await queueSale(storage, 'OK');
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ ok: true, status: 'confirmed', idempotent: false, server_cursor: 64 }), {
      status: 201, headers: { 'content-type': 'application/json' }
    });
  });

  const result = await sync.syncOnce();
  assert.equal(result.processed, 1);
  assert.equal(request.url, 'https://v3-dev.example/api/v3/sync/sales');
  assert.equal(request.options.credentials, 'omit');
  assert.match(request.options.headers.authorization, /^Bearer /);
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.operation_id, bundle.operation.operation_id);
  assert.equal(payload.transaction.transaction_id, bundle.transaction.transaction_id);
  assert.equal(payload.lines.length, 1);
  assert.equal(payload.movements, undefined);

  const operation = await storage.get('pending_operations', bundle.operation.operation_id);
  const transaction = await storage.get('transactions', bundle.transaction.transaction_id);
  assert.equal(operation.state, 'confirmed');
  assert.equal(transaction.sync_status, 'confirmed');
  assert.equal(transaction.server_cursor, 64);
});

test('sync can target only selected sale operations without flushing other users or business queues', async () => {
  const storage = makeStorage();
  const ignoredSale = await queueSale(storage, 'FILTER_IGNORED');
  const selectedSale = await queueSale(storage, 'FILTER_SELECTED');
  const fee = {
    frais_id: 'TEST_SYNC_FILTER_FEE_001', mission_id: 'TEST_SYNC_EVENT',
    stock_mission_id: 'TEST_SYNC_STOCK', journee_id: 'TEST_SYNC_DAY',
    date: '2026-12-05', montant_ttc: '4.25', _server_revision: 0,
    user_id: 'TEST_SYNC_USER'
  };
  const feeOperation = {
    operation_id: 'TEST_SYNC_FILTER_FEE_OP_001', type: 'fee.upsert',
    payload: { frais: fee, expected_revision: 0 },
    user_id: 'TEST_SYNC_USER', created_at: FIXED_NOW.toISOString(),
    next_attempt_at: FIXED_NOW.toISOString()
  };
  await storage.persistEntityOperation('frais', fee, feeOperation);
  const requests = [];
  const sync = createSync(storage, async (url, options) => {
    requests.push({ url, options });
    return new Response(JSON.stringify({ ok: true, status: 'confirmed', idempotent: false, server_cursor: 93 }), {
      status: 201, headers: { 'content-type': 'application/json' }
    });
  });

  const result = await sync.syncOnce({
    limit: 25,
    operationIds: [selectedSale.operation.operation_id],
    operationTypes: ['sale.create']
  });
  assert.equal(result.processed, 1);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://v3-dev.example/api/v3/sync/sales');
  assert.equal(JSON.parse(requests[0].options.body).operation_id, selectedSale.operation.operation_id);
  assert.equal((await storage.get('pending_operations', selectedSale.operation.operation_id)).state, 'confirmed');
  assert.equal((await storage.get('pending_operations', ignoredSale.operation.operation_id)).state, 'pending');
  assert.equal((await storage.get('pending_operations', feeOperation.operation_id)).state, 'pending');
});

test('sync carries the verified SumUp attempt ID with the sale bundle', async () => {
  const storage = makeStorage();
  const bundle = saleBundle('SUMUP');
  const attemptId = 'TEST_SYNC_SUMUP_ATTEMPT_001';
  const eventId = 'TEST_SYNC_EVENT_SUMUP';
  const foreignTxId = 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000';
  Object.assign(bundle.transaction, {
    mission_id: eventId,
    mode_paiement: 'CB', paiement_provider: 'SUMUP', paiement_statut: 'PAYE',
    source: 'SUMUP', sumup_foreign_tx_id: foreignTxId
  });
  const attempt = {
    attempt_id: attemptId, transaction_id: bundle.transaction.transaction_id, foreign_tx_id: foreignTxId,
    user_id: bundle.transaction.user_id, mission_id: eventId,
    journee_id: bundle.transaction.journee_id, stock_mission_id: bundle.transaction.stock_mission_id,
    amount_cents: 1800, currency: 'EUR', state: 'verified', created_at: FIXED_NOW.toISOString()
  };
  await storage.persistPaymentAttempt(attempt);
  await storage.persistSaleBundle({ ...bundle, payment_attempt_id: attemptId });
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ ok: true, status: 'confirmed', idempotent: false, server_cursor: 65 }), {
      status: 201, headers: { 'content-type': 'application/json' }
    });
  });

  const result = await sync.syncOnce();
  const payload = JSON.parse(request.options.body);
  assert.equal(result.processed, 1);
  assert.equal(payload.payment_attempt_id, attemptId);
  assert.equal(payload.transaction.sumup_foreign_tx_id, foreignTxId);
  assert.equal((await storage.get('payment_attempts', attemptId)).state, 'consumed');
  assert.equal((await storage.get('pending_operations', bundle.operation.operation_id)).state, 'confirmed');
});

test('sync posts a fee upsert and confirms its server revision locally', async () => {
  const storage = makeStorage();
  const fee = {
    frais_id: 'TEST_SYNC_FEE_001', mission_id: 'TEST_SYNC_EVENT', stock_mission_id: 'TEST_SYNC_STOCK',
    journee_id: 'TEST_SYNC_DAY', date: '2026-12-05', montant_ttc: '4.25', _server_revision: 0
  };
  const operation = {
    operation_id: 'TEST_SYNC_FEE_OP_001', type: 'fee.upsert',
    payload: { frais: fee, expected_revision: 0 }, created_at: FIXED_NOW.toISOString(),
    next_attempt_at: FIXED_NOW.toISOString()
  };
  await storage.persistEntityOperation('frais', fee, operation);
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ ok: true, status: 'confirmed', idempotent: false,
      frais_id: fee.frais_id, revision: 1, server_cursor: 92,
      created_at: '2026-12-05T10:00:00.000Z', updated_at: '2026-12-05T10:01:00.000Z' }), {
      status: 200, headers: { 'content-type': 'application/json' }
    });
  });
  const result = await sync.syncOnce();
  assert.equal(result.processed, 1);
  assert.equal(request.url, 'https://v3-dev.example/api/v3/sync/fees');
  assert.equal(request.options.credentials, 'omit');
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.operation_id, operation.operation_id);
  assert.equal(payload.expected_revision, 0);
  assert.equal(payload.frais.frais_id, fee.frais_id);
  const storedOperation = await storage.get('pending_operations', operation.operation_id);
  const storedFee = await storage.get('frais', fee.frais_id);
  assert.equal(storedOperation.state, 'confirmed');
  assert.equal(storedOperation.server_cursor, 92);
  assert.equal(storedFee._server_revision, 1);
  assert.equal(storedFee._v3_sync_state, 'synced');
  assert.equal(storedFee.updated_at, '2026-12-05T10:01:00.000Z');
});

test('sync posts one closure bundle and confirms all local revisions atomically', async () => {
  const storage = makeStorage();
  const bundle = {
    cloture: { salon_id: 'TEST_SYNC_DAY_CLOSURE', cloture_id: 'TEST_SYNC_CLOSURE',
      journee_id: 'TEST_SYNC_DAY_CLOSURE', stock_mission_id: 'TEST_SYNC_STOCK',
      mission_id: 'TEST_SYNC_EVENT', statut: 'cloturee', _server_revision: 0 },
    movements: [{ mouvement_stock_id: 'TEST_SYNC_CLOSURE_MOVE', type_mouvement: 'CLOTURE_COMPTE',
      source_type: 'CLOTURE', source_id: 'TEST_SYNC_CLOSURE', journee_id: 'TEST_SYNC_DAY_CLOSURE',
      stock_mission_id: 'TEST_SYNC_STOCK', mission_id: 'TEST_SYNC_EVENT', quantite: 1, _server_revision: 0 }],
    journee: { journee_id: 'TEST_SYNC_DAY_CLOSURE', mission_id: 'TEST_SYNC_EVENT', stock_mission_id: 'TEST_SYNC_STOCK',
      statut: 'cloture', cloture_id: 'TEST_SYNC_CLOSURE', _server_revision: 1 },
    mission_stock: { mission_id: 'TEST_SYNC_STOCK', statut: 'cloture', _server_revision: 1 },
    expected_revisions: { closure: 0, journee: 1, mission_stock: 1,
      movements: { TEST_SYNC_CLOSURE_MOVE: 0 } }
  };
  const operation = { operation_id: 'TEST_SYNC_CLOSURE_OP_001', type: 'closure.save', payload: bundle,
    created_at: FIXED_NOW.toISOString(), next_attempt_at: FIXED_NOW.toISOString() };
  await storage.persistClosureBundle(bundle, operation);
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ ok: true, status: 'confirmed', idempotent: false,
      server_cursor: 104, updated_at: '2026-12-05T22:00:00.000Z',
      revision: {
        'clotures_journees:TEST_SYNC_DAY_CLOSURE': 1,
        'mouvements_stock:TEST_SYNC_CLOSURE_MOVE': 1,
        'journees_vente:TEST_SYNC_DAY_CLOSURE': 2,
        'missions_stock:TEST_SYNC_STOCK': 2
      } }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const result = await sync.syncOnce();
  assert.equal(result.processed, 1);
  assert.equal(request.url, 'https://v3-dev.example/api/v3/sync/closures');
  assert.equal(request.options.credentials, 'omit');
  const sent = JSON.parse(request.options.body);
  assert.equal(sent.operation_id, operation.operation_id);
  assert.equal(sent.cloture.cloture_id, 'TEST_SYNC_CLOSURE');
  assert.equal(sent.movements.length, 1);
  assert.equal(sent.journee.journee_id, 'TEST_SYNC_DAY_CLOSURE');
  assert.equal(sent.mission_stock.mission_id, 'TEST_SYNC_STOCK');
  assert.equal(sent.expected_revisions.journee, 1);
  assert.equal((await storage.get('pending_operations', operation.operation_id)).state, 'confirmed');
  assert.equal((await storage.get('clotures_journees', 'TEST_SYNC_DAY_CLOSURE'))._server_revision, 1);
  assert.equal((await storage.get('mouvements_stock', 'TEST_SYNC_CLOSURE_MOVE'))._server_revision, 1);
  assert.equal((await storage.get('journees_vente', 'TEST_SYNC_DAY_CLOSURE'))._server_revision, 2);
  assert.equal((await storage.get('missions_stock', 'TEST_SYNC_STOCK'))._v3_sync_state, 'synced');
});

test('sync posts the stock preparation as one operation and confirms mission, days and movements', async () => {
  const storage = makeStorage();
  const missionStock = { mission_id: 'TEST_SYNC_PREP_STOCK', statut: 'pret', _server_revision: 3 };
  const day = { journee_id: 'TEST_SYNC_PREP_DAY', mission_id: 'TEST_SYNC_EVENT',
    stock_mission_id: missionStock.mission_id, statut: 'pret', _server_revision: 4 };
  const movement = { mouvement_stock_id: 'TEST_SYNC_PREP_MOVE', mission_id: missionStock.mission_id,
    stock_mission_id: missionStock.mission_id, journee_id: day.journee_id, type_mouvement: 'PREPARATION',
    sens: 'ENTREE', sku_id: 'TEST_SYNC_SKU', quantite: 2, statut: 'valide', _server_revision: 0 };
  await storage.putEntity('missions_stock', missionStock);
  await storage.putEntity('journees_vente', day);
  const payload = { mission_stock: missionStock, journees: [day], mouvements: [movement],
    expected_revisions: { mission_stock: 3, days: { [day.journee_id]: 4 }, movements: { [movement.mouvement_stock_id]: 0 } } };
  const operation = { operation_id: 'TEST_SYNC_PREP_OP', type: 'stock-preparation.save', payload,
    created_at: FIXED_NOW.toISOString(), next_attempt_at: FIXED_NOW.toISOString() };
  await storage.persistStockPreparationBundle(payload, operation);
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ ok: true, status: 'confirmed', idempotent: false, server_cursor: 201,
      revision: { 'missions_stock:TEST_SYNC_PREP_STOCK': 4, 'journees_vente:TEST_SYNC_PREP_DAY': 5,
        'mouvements_stock:TEST_SYNC_PREP_MOVE': 1 } }), {
      status: 200, headers: { 'content-type': 'application/json' }
    });
  });
  const result = await sync.syncOnce();
  const sent = JSON.parse(request.options.body);
  assert.equal(result.processed, 1);
  assert.equal(request.url, 'https://v3-dev.example/api/v3/sync/stock-preparation');
  assert.equal(sent.operation_id, operation.operation_id);
  assert.equal(sent.mission_stock.mission_id, missionStock.mission_id);
  assert.equal(sent.journees.length, 1);
  assert.equal(sent.mouvements.length, 1);
  assert.equal((await storage.get('pending_operations', operation.operation_id)).state, 'confirmed');
  assert.equal((await storage.get('missions_stock', missionStock.mission_id))._server_revision, 4);
  assert.equal((await storage.get('journees_vente', day.journee_id))._server_revision, 5);
  assert.equal((await storage.get('mouvements_stock', movement.mouvement_stock_id))._v3_sync_state, 'synced');
});

test('sync posts an accepted event plan as one operation and confirms its local revisions', async () => {
  const storage = makeStorage();
  const inscription = { inscription_id: 'TEST_SYNC_EVENT_PLAN_INS', evenement_id: 'TEST_SYNC_EVENT_PLAN_EVT',
    statut: 'ACCEPTE', acceptation: true, _server_revision: 0 };
  const event = { mission_id: 'TEST_SYNC_EVENT_PLAN_EVT', inscription_id: inscription.inscription_id,
    date_debut: '2026-12-20', date_fin: '2026-12-20', statut: 'prevu', _server_revision: 0 };
  const day = { journee_id: 'TEST_SYNC_EVENT_PLAN_DAY', mission_id: event.mission_id,
    evenement_id: event.mission_id, stock_mission_id: '', date: '2026-12-20', statut: 'prevu', _server_revision: 0 };
  const payload = { inscription, event, journees: [day], expected_revisions: {
    inscription: 0, mission: 0, days: { [day.journee_id]: 0 }
  } };
  const operation = { operation_id: 'TEST_SYNC_EVENT_PLAN_OP', type: 'event-plan.save', payload,
    created_at: FIXED_NOW.toISOString(), next_attempt_at: FIXED_NOW.toISOString() };
  await storage.persistEventPlanBundle(payload, operation);
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ ok: true, status: 'confirmed', idempotent: false, server_cursor: 260,
      updated_at: '2026-12-05T22:01:00.000Z', revision: {
        [`inscriptions_evenements:${inscription.inscription_id}`]: 1,
        [`missions_vente:${event.mission_id}`]: 1,
        [`journees_vente:${day.journee_id}`]: 1
      } }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const result = await sync.syncOnce();
  assert.equal(result.processed, 1);
  assert.equal(request.url, 'https://v3-dev.example/api/v3/sync/event-plans');
  assert.equal(request.options.credentials, 'omit');
  const sent = JSON.parse(request.options.body);
  assert.equal(sent.operation_id, operation.operation_id);
  assert.equal(sent.inscription.inscription_id, inscription.inscription_id);
  assert.equal(sent.event.mission_id, event.mission_id);
  assert.equal(sent.journees[0].mission_id, event.mission_id);
  assert.equal(sent.journees[0].stock_mission_id, '');
  assert.equal((await storage.get('pending_operations', operation.operation_id)).state, 'confirmed');
  assert.equal((await storage.get('inscriptions_evenements', inscription.inscription_id))._server_revision, 1);
  assert.equal((await storage.get('missions_vente', event.mission_id))._v3_sync_state, 'synced');
  assert.equal((await storage.get('journees_vente', day.journee_id))._v3_sync_state, 'synced');
});

test('business writes disabled by the Worker are held for intervention without retry loops', async () => {
  const storage = makeStorage();
  const fee = { frais_id: 'TEST_SYNC_FEE_DISABLED', montant_ttc: '2.00', _server_revision: 0 };
  const operation = { operation_id: 'TEST_SYNC_FEE_DISABLED_OP', type: 'fee.upsert',
    payload: { frais: fee, expected_revision: 0 }, created_at: FIXED_NOW.toISOString(),
    next_attempt_at: FIXED_NOW.toISOString() };
  await storage.persistEntityOperation('frais', fee, operation);
  const sync = createSync(storage, async () => new Response(JSON.stringify({ ok: false,
    error: 'business_write_disabled' }), { status: 503, headers: { 'content-type': 'application/json' } }));
  const result = await sync.syncOnce();
  const queued = await storage.get('pending_operations', operation.operation_id);
  assert.equal(result.needs_intervention, 1);
  assert.equal(queued.state, 'needs_intervention');
  assert.equal(queued.last_error, 'business_write_disabled');
  assert.equal((await storage.get('frais', fee.frais_id))._v3_sync_state, 'pending');
});

test('missing authentication leaves the queue untouched and makes no request', async () => {
  const storage = makeStorage();
  const bundle = await queueSale(storage, 'NO_TOKEN');
  let requests = 0;
  const sync = createSync(storage, async () => { requests += 1; }, async () => '');

  const result = await sync.syncOnce();
  assert.equal(result.blocked, 'authentication_required');
  assert.equal(requests, 0);
  assert.equal((await storage.get('pending_operations', bundle.operation.operation_id)).state, 'pending');
});

test('network loss keeps a replayable operation with progressive retry time', async () => {
  const storage = makeStorage();
  const bundle = await queueSale(storage, 'NETWORK');
  const sync = createSync(storage, async () => { throw new Error('socket details are private'); });

  const result = await sync.syncOnce();
  const operation = await storage.get('pending_operations', bundle.operation.operation_id);
  assert.equal(result.retried, 1);
  assert.equal(operation.state, 'retry');
  assert.equal(operation.attempts, 1);
  assert.equal(operation.last_error, 'network_unavailable');
  assert.equal(operation.next_attempt_at, '2026-12-05T22:00:01.000Z');
  assert.equal(operation.payload.transaction.transaction_id, bundle.transaction.transaction_id);
});

test('auth configuration failures are held for intervention instead of retrying forever', async () => {
  const storage = makeStorage();
  const bundle = await queueSale(storage, 'AUTH_CONFIG');
  const sync = createSync(storage, async () => new Response(JSON.stringify({ ok: false, error: 'auth_not_configured' }), {
    status: 503, headers: { 'content-type': 'application/json' }
  }));

  const result = await sync.syncOnce();
  const operation = await storage.get('pending_operations', bundle.operation.operation_id);
  assert.equal(result.needs_intervention, 1);
  assert.equal(operation.state, 'needs_intervention');
  assert.equal(operation.attempts, 0);
  assert.equal(operation.last_error, 'auth_not_configured');
});

test('business conflicts are not replayed automatically and keep safe revision details', async () => {
  const storage = makeStorage();
  const bundle = await queueSale(storage, 'CONFLICT');
  const sync = createSync(storage, async () => new Response(JSON.stringify({
    ok: false, error: 'sale_context_not_valid', current_revision: 4
  }), {
    status: 409, headers: { 'content-type': 'application/json' }
  }));

  const result = await sync.syncOnce();
  const operation = await storage.get('pending_operations', bundle.operation.operation_id);
  assert.equal(result.conflicts, 1);
  assert.equal(operation.state, 'conflict');
  assert.equal(operation.last_error, 'sale_context_not_valid');
  assert.deepEqual(operation.conflict_details, { current_revision: 4 });
  assert.equal(result.results[0].current_revision, 4);
  assert.equal((await storage.get('transactions', bundle.transaction.transaction_id)).sync_status, undefined);
});

test('future retry time defers the operation without network traffic', async () => {
  const storage = makeStorage();
  const bundle = await queueSale(storage, 'DEFERRED');
  await storage.updateOperation(bundle.operation.operation_id, {
    state: 'retry', next_attempt_at: '2026-12-05T22:00:10.000Z'
  });
  let requests = 0;
  const sync = createSync(storage, async () => { requests += 1; });

  const result = await sync.syncOnce();
  assert.equal(result.processed, 0);
  assert.equal(requests, 0);
  assert.equal((await storage.get('pending_operations', bundle.operation.operation_id)).state, 'retry');
});

test('two sync runs from separate tabs claim and send the same sale only once', async () => {
  const storage = makeStorage();
  const bundle = await queueSale(storage, 'TWO_TABS');
  let requests = 0;
  const fetch = async () => {
    requests += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return new Response(JSON.stringify({ ok: true, status: 'confirmed', idempotent: false, server_cursor: 75 }), {
      status: 201, headers: { 'content-type': 'application/json' }
    });
  };
  const syncA = createSync(storage, fetch);
  const syncB = createSync(storage, fetch);

  const results = await Promise.all([syncA.syncOnce(), syncB.syncOnce()]);
  assert.equal(requests, 1);
  assert.equal(results.reduce((sum, result) => sum + result.processed, 0), 1);
  assert.equal((await storage.get('pending_operations', bundle.operation.operation_id)).state, 'confirmed');
});


test('sync posts a production bundle and atomically confirms all local revisions', async () => {
  const storage = makeStorage();
  const recipeId = 'TEST_RECIPE_SYNC_001';
  const ingredientId = 'TEST_ING_SYNC_001';
  const bundle = {
    bundle_type: 'recipe',
    rows: [
      { table: 'recettes', expected_revision: 0, row: { recette_id: recipeId, nom: 'Recette test', updated_at: FIXED_NOW.toISOString() } },
      { table: 'ingredients', expected_revision: 0, row: { ingredient_id: ingredientId, nom: 'Sucre test' } },
      { table: 'recettes_ingredients', expected_revision: 0, row: {
        recette_ingredient_id: 'TEST_RECIPE_ING_SYNC_001', recette_id: recipeId,
        ingredient_id: ingredientId, quantite_par_litre_rhum: 10, unite: 'g'
      } }
    ]
  };
  const operation = { operation_id: 'TEST_PROD_SYNC_OP_001', type: 'production.save',
    user_id: 'TEST_SYNC_ADMIN', created_at: FIXED_NOW.toISOString(), next_attempt_at: FIXED_NOW.toISOString() };
  await storage.persistProductionBundle(bundle, operation);
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      ok: true, status: 'confirmed', idempotent: false, bundle_type: 'recipe', server_cursor: 406,
      updated_at: '2026-12-06T14:05:00.000Z',
      revisions: {
        ['recettes:' + recipeId]: 1, ['ingredients:' + ingredientId]: 1,
        'recettes_ingredients:TEST_RECIPE_ING_SYNC_001': 1
      }
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const result = await sync.syncOnce({ operationType: 'production.save' });
  assert.equal(result.processed, 1);
  assert.equal(request.url, 'https://v3-dev.example/api/v3/sync/production');
  assert.equal(request.options.credentials, 'omit');
  const sent = JSON.parse(request.options.body);
  assert.equal(sent.operation_id, operation.operation_id);
  assert.equal(sent.bundle_type, 'recipe');
  assert.equal(sent.rows.length, 3);
  assert.equal(sent.rows[0].row._v3_sync_state, undefined);
  assert.equal((await storage.get('recettes', recipeId))._server_revision, 1);
  assert.equal((await storage.get('recettes', recipeId)).updated_at, '2026-12-06T14:05:00.000Z');
  assert.equal((await storage.get('recettes', recipeId))._v3_sync_state, 'synced');
  assert.equal((await storage.get('pending_operations', operation.operation_id)).state, 'confirmed');
});

test('sync sends a cuvee archive as a revision-checked single-row update without replaying stock movements', async () => {
  const storage = makeStorage();
  const cuveeId = 'TEST_CUVEE_ARCHIVE_SYNC_001';
  const timestamp = '2026-12-09T14:00:00.000Z';
  await storage.putEntity('cuvees', {
    cuvee_id: cuveeId,
    nom: 'Cuvée synthétique à archiver',
    statut: 'en_cours',
    date_lancement: '2026-12-01',
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-08T10:00:00.000Z',
    closed_at: '',
    _server_revision: 1,
    _v3_sync_state: 'synced'
  });
  const operation = {
    operation_id: 'TEST_PROD_SYNC_ARCHIVE_001',
    type: 'production.save',
    user_id: 'TEST_SYNC_ADMIN',
    created_at: FIXED_NOW.toISOString(),
    next_attempt_at: FIXED_NOW.toISOString()
  };
  await storage.persistProductionBundle({
    bundle_type: 'cuvee',
    rows: [{
      table: 'cuvees',
      expected_revision: 1,
      row: {
        cuvee_id: cuveeId,
        nom: 'Cuvée synthétique à archiver',
        statut: 'archivee',
        date_lancement: '2026-12-01',
        created_at: '2026-12-01T10:00:00.000Z',
        updated_at: timestamp,
        closed_at: timestamp
      }
    }]
  }, operation);

  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      ok: true,
      status: 'confirmed',
      idempotent: false,
      bundle_type: 'cuvee',
      server_cursor: 407,
      updated_at: timestamp,
      revisions: { ['cuvees:' + cuveeId]: 2 }
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });

  const result = await sync.syncOnce({ operationType: 'production.save' });
  assert.equal(result.processed, 1);
  assert.equal(request.url, 'https://v3-dev.example/api/v3/sync/production');
  const sent = JSON.parse(request.options.body);
  assert.equal(sent.operation_id, operation.operation_id);
  assert.equal(sent.bundle_type, 'cuvee');
  assert.equal(sent.rows.length, 1);
  assert.equal(sent.rows[0].table, 'cuvees');
  assert.equal(sent.rows[0].expected_revision, 1);
  assert.equal(sent.rows[0].row.statut, 'archivee');
  assert.equal(Object.hasOwn(sent.rows[0].row, '_server_revision'), false);
  assert.equal(sent.rows.some((item) => item.table === 'mouvements_matieres'), false);
  const archived = await storage.get('cuvees', cuveeId);
  assert.equal(archived._server_revision, 2);
  assert.equal(archived._v3_sync_state, 'synced');
  assert.equal(archived.closed_at, timestamp);
  assert.equal((await storage.get('pending_operations', operation.operation_id)).state, 'confirmed');
});

test('a cuvee archive revision conflict is retained for explicit intervention without retry', async () => {
  const storage = makeStorage();
  const cuveeId = 'TEST_CUVEE_ARCHIVE_CONFLICT_001';
  await storage.putEntity('cuvees', {
    cuvee_id: cuveeId,
    nom: 'Cuvée synthétique en conflit',
    statut: 'en_cours',
    _server_revision: 2,
    _v3_sync_state: 'synced'
  });
  const operation = {
    operation_id: 'TEST_PROD_SYNC_ARCHIVE_CONFLICT',
    type: 'production.save',
    user_id: 'TEST_SYNC_ADMIN',
    created_at: FIXED_NOW.toISOString(),
    next_attempt_at: FIXED_NOW.toISOString()
  };
  await storage.persistProductionBundle({
    bundle_type: 'cuvee',
    rows: [{ table: 'cuvees', expected_revision: 2, row: {
      cuvee_id: cuveeId, nom: 'Cuvée synthétique en conflit', statut: 'archivee',
      updated_at: '2026-12-09T14:00:00.000Z', closed_at: '2026-12-09T14:00:00.000Z'
    } }]
  }, operation);
  let requests = 0;
  const sync = createSync(storage, async () => {
    requests += 1;
    return new Response(JSON.stringify({
      ok: false, error: 'production_revision_conflict', current_revision: 3
    }), {
      status: 409, headers: { 'content-type': 'application/json' }
    });
  });

  const result = await sync.syncOnce({ operationType: 'production.save' });
  assert.equal(result.conflicts, 1);
  assert.equal(requests, 1);
  const queued = await storage.get('pending_operations', operation.operation_id);
  assert.equal(queued.state, 'conflict');
  assert.equal(queued.last_error, 'production_revision_conflict');
  assert.deepEqual(queued.conflict_details, { current_revision: 3 });
  const archived = await storage.get('cuvees', cuveeId);
  assert.equal(archived.statut, 'archivee');
  assert.equal(archived._server_revision, 2);
  assert.equal(archived._v3_sync_state, 'pending');

  const replay = await sync.syncOnce({ operationType: 'production.save' });
  assert.equal(replay.processed, 0);
  assert.equal(replay.conflicts, 0);
  assert.equal(requests, 1);
});

test('sync sends a depleted material-lot archive with its expected revision and no new movement', async () => {
  const storage = makeStorage();
  const lotId = 'TEST_LOT_ARCHIVE_SYNC_001';
  const timestamp = '2026-12-09T14:00:00.000Z';
  const lot = {
    lot_id: lotId, matiere_id: 'TEST_MATERIAL_ARCHIVE_SYNC_001', nom_lot: 'Lot synthétique épuisé',
    categorie: 'rhum', fournisseur: 'Fournisseur synthétique', date_achat: '2026-12-01',
    quantite_initiale: '10', quantite_restante: '0', unite: 'L', cout_total: '100', cout_unitaire: '10',
    statut: 'epuise', facture_reference: '', note: '', created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-08T10:00:00.000Z', _server_revision: 2, _v3_sync_state: 'synced'
  };
  await storage.putEntity('matieres_lots', lot);
  const archiveRow = productionMath.buildMaterialLotArchiveUpdate(lot, timestamp);
  const operation = { operation_id: 'TEST_PROD_SYNC_LOT_ARCHIVE_001', type: 'production.save',
    user_id: 'TEST_SYNC_ADMIN', created_at: FIXED_NOW.toISOString(), next_attempt_at: FIXED_NOW.toISOString() };
  await storage.persistProductionBundle({ bundle_type: 'materials', rows: [archiveRow] }, operation);
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      ok: true, status: 'confirmed', idempotent: false, bundle_type: 'materials', server_cursor: 408,
      updated_at: timestamp, revisions: { ['matieres_lots:' + lotId]: 3 }
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const result = await sync.syncOnce({ operationType: 'production.save' });
  assert.equal(result.processed, 1);
  assert.equal(request.url, 'https://v3-dev.example/api/v3/sync/production');
  const sent = JSON.parse(request.options.body);
  assert.equal(sent.bundle_type, 'materials');
  assert.deepEqual(sent.rows.map((item) => [item.table, item.expected_revision]), [['matieres_lots', 2]]);
  assert.equal(sent.rows[0].row.statut, 'archivee');
  assert.equal(sent.rows[0].row.quantite_restante, '0');
  assert.equal(Object.hasOwn(sent.rows[0].row, '_server_revision'), false);
  assert.equal(sent.rows.some((item) => item.table === 'mouvements_matieres'), false);
  const archived = await storage.get('matieres_lots', lotId);
  assert.equal(archived._server_revision, 3);
  assert.equal(archived._v3_sync_state, 'synced');
  assert.equal(archived.statut, 'archivee');
  assert.equal(archived.quantite_restante, '0');
  assert.equal((await storage.get('pending_operations', operation.operation_id)).state, 'confirmed');
});

test('material-lot archive conflict is kept for intervention without automatic retry', async () => {
  const storage = makeStorage();
  const lot = {
    lot_id: 'TEST_LOT_ARCHIVE_CONFLICT_001', matiere_id: 'TEST_MAT_ARCHIVE_CONFLICT_001',
    quantite_initiale: '4', quantite_restante: '0', unite: 'L', statut: 'epuise',
    _server_revision: 2, _v3_sync_state: 'synced'
  };
  await storage.putEntity('matieres_lots', lot);
  const archiveRow = productionMath.buildMaterialLotArchiveUpdate(lot, '2026-12-09T14:00:00.000Z');
  const operation = { operation_id: 'TEST_PROD_SYNC_LOT_ARCHIVE_CONFLICT', type: 'production.save',
    user_id: 'TEST_SYNC_ADMIN', created_at: FIXED_NOW.toISOString(), next_attempt_at: FIXED_NOW.toISOString() };
  await storage.persistProductionBundle({ bundle_type: 'materials', rows: [archiveRow] }, operation);
  let requests = 0;
  const sync = createSync(storage, async () => {
    requests += 1;
    return new Response(JSON.stringify({ ok: false, error: 'production_revision_conflict', current_revision: 3 }), {
      status: 409, headers: { 'content-type': 'application/json' }
    });
  });
  const result = await sync.syncOnce({ operationType: 'production.save' });
  assert.equal(result.conflicts, 1);
  assert.equal(requests, 1);
  const queued = await storage.get('pending_operations', operation.operation_id);
  assert.equal(queued.state, 'conflict');
  assert.equal(queued.last_error, 'production_revision_conflict');
  assert.equal((await storage.get('matieres_lots', lot.lot_id))._v3_sync_state, 'pending');
  const replay = await sync.syncOnce({ operationType: 'production.save' });
  assert.equal(replay.processed, 0);
  assert.equal(replay.conflicts, 0);
  assert.equal(requests, 1);
});

test('disabled production endpoint stops automatic retries and keeps the bundle for intervention', async () => {
  const storage = makeStorage();
  const operation = { operation_id: 'TEST_PROD_SYNC_OP_DISABLED', type: 'production.save',
    created_at: FIXED_NOW.toISOString(), next_attempt_at: FIXED_NOW.toISOString() };
  await storage.persistProductionBundle({
    bundle_type: 'materials',
    rows: [{ table: 'matieres_premieres', expected_revision: 0,
      row: { matiere_id: 'TEST_MATIERE_DISABLED', nom: 'Matière test' } }]
  }, operation);
  const sync = createSync(storage, async () => new Response(JSON.stringify({
    ok: false, error: 'production_write_disabled'
  }), { status: 503, headers: { 'content-type': 'application/json' } }));
  const result = await sync.syncOnce({ operationType: 'production.save' });
  assert.equal(result.needs_intervention, 1);
  const queued = await storage.get('pending_operations', operation.operation_id);
  assert.equal(queued.state, 'needs_intervention');
  assert.equal(queued.last_error, 'production_write_disabled');
  assert.equal((await storage.get('matieres_premieres', 'TEST_MATIERE_DISABLED'))._v3_sync_state, 'pending');
});

test('une journée historique utilise uniquement sa route et conserve un refus de configuration', async () => {
  const storage = makeStorage();
  const source = 'SAISIE_HISTORIQUE';
  const rows = [
    { table: 'missions_vente', row: { source, mission_id: 'H_EVT' }, expected_revision: 0 },
    { table: 'missions_stock', row: { source, mission_id: 'H_STOCK', evenement_id: 'H_EVT' }, expected_revision: 0 },
    { table: 'journees_vente', row: { source, journee_id: 'H_DAY', mission_id: 'H_EVT', stock_mission_id: 'H_STOCK' }, expected_revision: 0 }
  ];
  const operation = { operation_id: 'historical:sync-test', type: 'historical-day.save', user_id: 'TEST_ADMIN',
    created_at: FIXED_NOW.toISOString(), next_attempt_at: FIXED_NOW.toISOString() };
  await storage.persistProductionBundle({ bundle_type: 'historical', rows }, operation);
  let request;
  const sync = createSync(storage, async (url, options) => {
    request = { url, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ ok: false, error: 'historical_write_disabled' }), { status: 503 });
  });
  const result = await sync.syncOnce({ operationId: operation.operation_id });
  assert.equal(request.url, 'https://v3-dev.example/api/v3/sync/historical-days');
  assert.equal(request.body.bundle_type, 'historical');
  assert.equal(result.needs_intervention, 1);
  assert.equal((await storage.get('pending_operations', operation.operation_id)).last_error, 'historical_write_disabled');
  assert.equal((await storage.get('journees_vente', 'H_DAY'))._v3_sync_state, 'pending');
});
