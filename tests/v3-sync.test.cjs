const test = require('node:test');
const assert = require('node:assert/strict');
const { IDBFactory } = require('fake-indexeddb');
const storageApi = require('../docs/lugdurum-storage-v3.js');
const syncApi = require('../docs/lugdurum-sync-v3.js');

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

test('business conflicts are not replayed automatically', async () => {
  const storage = makeStorage();
  const bundle = await queueSale(storage, 'CONFLICT');
  const sync = createSync(storage, async () => new Response(JSON.stringify({ ok: false, error: 'sale_context_not_valid' }), {
    status: 409, headers: { 'content-type': 'application/json' }
  }));

  const result = await sync.syncOnce();
  const operation = await storage.get('pending_operations', bundle.operation.operation_id);
  assert.equal(result.conflicts, 1);
  assert.equal(operation.state, 'conflict');
  assert.equal(operation.last_error, 'sale_context_not_valid');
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
