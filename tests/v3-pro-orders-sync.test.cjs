const test = require('node:test');
const assert = require('node:assert/strict');
const syncApi = require('../docs/lugdurum-sync-v3.js');

function makeOperation() {
  return {
    operation_id: 'op:pro-order:001',
    type: 'pro-order.save',
    state: 'pending',
    attempts: 0,
    next_attempt_at: '2026-12-06T10:00:00.000Z',
    payload: {
      commande: { commande_id: 'CP_HIST_001', client_id: 'TEST_CLIENT_001' },
      lignes: [{ commande_ligne_id: 'CP_HIST_001_SKU', sku_id: 'SKU_1' }],
      document: { document_id: 'DOC_CP_HIST_001' },
      expected_revisions: { client: 1, commande: 0, document: 0, lignes: { CP_HIST_001_SKU: 0 } }
    }
  };
}

function storageFor(operation) {
  return {
    listPendingOperations: async () => [operation],
    claimOperation: async () => ({ claimed: true }),
    updateOperation: async (id, update) => { operation.lastUpdate = update; },
    confirmOperation: async () => { throw new Error('generic confirmation must not run'); },
    confirmProOrderOperation: async (id, receipt) => { operation.confirmed = { id, receipt }; }
  };
}


function makeActivityOperation() {
  return {
    operation_id: 'op:pro-order-activity:001',
    type: 'pro-order.activity',
    state: 'pending',
    attempts: 0,
    next_attempt_at: '2026-12-07T10:00:00.000Z',
    payload: {
      commande: { commande_id: 'CP_ACTIVITY_001', client_id: 'TEST_CLIENT_001', statut: 'stock_mis_a_jour' },
      lignes: [{ commande_ligne_id: 'CP_ACTIVITY_001_SKU', sku_id: 'SKU_1', quantite_deposee: 5 }],
      document: null,
      expected_revisions: { client: 1, commande: 0, lignes: { CP_ACTIVITY_001_SKU: 0 } }
    }
  };
}

function activityStorageFor(operation, client = {
  client_id: 'TEST_CLIENT_001', _server_revision: 4, _v3_sync_state: 'synced'
}) {
  return {
    listPendingOperations: async () => [operation],
    claimOperation: async () => ({ claimed: true }),
    get: async (store, key) => store === 'clients' && key === client.client_id ? client : undefined,
    updateOperation: async (id, update) => { operation.lastUpdate = update; },
    confirmOperation: async () => { throw new Error('generic confirmation must not run'); },
    confirmProOrderOperation: async () => { throw new Error('historical confirmation must not run'); },
    confirmProOrderActivityOperation: async (id, receipt) => { operation.confirmed = { id, receipt }; }
  };
}

test('pro-order activity sync uses its isolated endpoint and confirms a document-free deposit', async () => {
  const operation = makeActivityOperation();
  const storage = activityStorageFor(operation);
  const requests = [];
  const sync = syncApi.create({
    storage, baseUrl: 'https://dev.example',
    getAccessToken: async () => 'synthetic-token',
    now: () => new Date('2026-12-07T10:00:00.000Z'),
    fetch: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, status: 200, json: async () => ({
        ok: true, status: 'confirmed', idempotent: false,
        revisions: { commande: 1, lignes: { CP_ACTIVITY_001_SKU: 1 } },
        server_cursor: 18
      }) };
    }
  });
  const result = await sync.syncOnce({ operationId: operation.operation_id });
  assert.equal(result.results[0].state, 'confirmed');
  assert.equal(requests[0].url, 'https://dev.example/api/v3/sync/pro-order-activities');
  const body = JSON.parse(requests[0].options.body);
  assert.equal(body.operation_id, operation.operation_id);
  assert.equal(body.document, null);
  assert.equal(body.expected_revisions.client, 4);
  assert.equal(operation.confirmed.receipt.revisions.commande, 1);
});

test('pro-order activity waits for its pending client and never posts against revision zero', async () => {
  const operation = makeActivityOperation();
  operation.depends_on_operation_id = 'client:CL_NEW:TEST_OPERATION_001';
  const storage = activityStorageFor(operation, {
    client_id: 'TEST_CLIENT_001', _server_revision: 0, _v3_sync_state: 'pending'
  });
  const requests = [];
  const sync = syncApi.create({
    storage, baseUrl: 'https://dev.example',
    getAccessToken: async () => 'synthetic-token',
    now: () => new Date('2026-12-07T10:00:00.000Z'),
    fetch: async (...args) => { requests.push(args); throw new Error('should not post'); }
  });
  const result = await sync.syncOnce({ operationId: operation.operation_id });
  assert.equal(result.results[0].state, 'needs_intervention');
  assert.equal(operation.lastUpdate.last_error, 'pro_order_client_not_synced');
  assert.equal(requests.length, 0);
});

test('pro-order activity sync records its closed gate as a local intervention', async () => {
  const operation = makeActivityOperation();
  const storage = activityStorageFor(operation);
  const sync = syncApi.create({
    storage, baseUrl: 'https://dev.example',
    getAccessToken: async () => 'synthetic-token',
    now: () => new Date('2026-12-07T10:00:00.000Z'),
    fetch: async () => ({ ok: false, status: 503, json: async () =>
      ({ ok: false, error: 'pro_order_activity_write_disabled' }) })
  });
  const result = await sync.syncOnce({ operationId: operation.operation_id });
  assert.equal(result.results[0].state, 'needs_intervention');
  assert.equal(operation.lastUpdate.last_error, 'pro_order_activity_write_disabled');
});

test('pro-order sync sends the complete atomic bundle and confirms its D1 receipt', async () => {
  const operation = makeOperation();
  const storage = storageFor(operation);
  const requests = [];
  const sync = syncApi.create({
    storage, baseUrl: 'https://dev.example',
    getAccessToken: async () => 'synthetic-token',
    now: () => new Date('2026-12-06T10:00:00.000Z'),
    fetch: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, status: 200, json: async () => ({
        ok: true, status: 'confirmed', idempotent: false,
        revisions: { commande: 1, document: 1, lignes: { CP_HIST_001_SKU: 1 } },
        server_cursor: 15
      }) };
    }
  });
  const result = await sync.syncOnce({ operationId: operation.operation_id });
  assert.equal(result.results[0].state, 'confirmed');
  assert.equal(requests[0].url, 'https://dev.example/api/v3/sync/pro-orders');
  const body = JSON.parse(requests[0].options.body);
  assert.equal(body.operation_id, operation.operation_id);
  assert.equal(body.expected_revisions.client, 1);
  assert.equal(body.lignes.length, 1);
  assert.deepEqual(operation.confirmed.receipt.revisions.lignes, { CP_HIST_001_SKU: 1 });
});

test('pro-order sync records the closed development gate as local intervention', async () => {
  const operation = makeOperation();
  const storage = storageFor(operation);
  const sync = syncApi.create({
    storage, baseUrl: 'https://dev.example',
    getAccessToken: async () => 'synthetic-token',
    now: () => new Date('2026-12-06T10:00:00.000Z'),
    fetch: async () => ({ ok: false, status: 503, json: async () => ({ ok: false, error: 'pro_order_write_disabled' }) })
  });
  const result = await sync.syncOnce({ operationId: operation.operation_id });
  assert.equal(result.results[0].state, 'needs_intervention');
  assert.equal(operation.lastUpdate.last_error, 'pro_order_write_disabled');
});
