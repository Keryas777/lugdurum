const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const apiSource = fs.readFileSync(path.join(__dirname, '../docs/lugdurum-api.js'), 'utf8');

function createApi({ config = {}, token = 'synthetic-access-token', fetchImpl, storageApi, syncApi, storageLog = [], initialStorage = {}, hostname = '127.0.0.1', search = '', role = 'admin', offline = false } = {}) {
  const values = new Map();
  for (const [key, value] of Object.entries(initialStorage)) values.set(key, String(value));
  let timerId = 0;
  const localStorage = {
    get length() { return values.size; },
    getItem(key) { storageLog.push(['get', String(key)]); return values.has(String(key)) ? values.get(String(key)) : null; },
    setItem(key, value) { storageLog.push(['set', String(key)]); values.set(String(key), String(value)); },
    removeItem(key) { storageLog.push(['remove', String(key)]); values.delete(String(key)); },
    key(index) { return [...values.keys()][index] || null; }
  };
  const window = {
    LugdurumV3Config: config,
    LugdurumV3Auth: { getAccessToken: async () => token, getSession: () => ({ user: { role }, offline }), isAuthenticated: () => Boolean(token) },
    LugdurumStorageV3: storageApi,
    LugdurumSyncV3: syncApi,
    location: { hostname, search },
    addEventListener() {},
    dispatchEvent() {},
    setTimeout() { timerId += 1; return timerId; },
    clearTimeout() {}
  };
  const document = {
    body: null,
    head: null,
    visibilityState: 'hidden',
    addEventListener() {},
    getElementById() { return null; }
  };
  const context = {
    window, document, localStorage, navigator: { onLine: true },
    URL, URLSearchParams, AbortController, Response, Headers, TextEncoder,
    CustomEvent: class CustomEvent { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } },
    fetch: fetchImpl || (async () => new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { 'content-type': 'application/json' }
    })),
    console, Date, Math, JSON, Promise, Set, Map, Array, Object, String, Number, Boolean, Error, TypeError,
    setTimeout() { timerId += 1; return timerId; },
    clearTimeout() {}
  };
  vm.runInNewContext(apiSource, context, { filename: 'docs/lugdurum-api.js' });
  return window.LugdurumAPI;
}

test('normalise les adresses d’évènements sans doublons partiels ni perte de lieu', () => {
  const api = createApi();
  const cases = [
    [{ adresse: 'Square du souvenir - Mairie Arnas, 69400 Arnas', ville: 'Arnas', lieu: 'Square du souvenir - Mairie Arnas' }, ['Square du souvenir - Mairie Arnas, 69400 Arnas']],
    [{ adresse: 'Place de la Mairie, 69360 Communay', ville: 'Communay', lieu: 'place de la mairie' }, ['Place de la Mairie, 69360 Communay']],
    [{ adresse: '2 route de Pont de Chéruy, 69124 Colombier-Saugnieu', ville: 'Colombier-Saugnieu', lieu: 'Salle Dauphinoise' }, ['2 route de Pont de Chéruy, 69124 Colombier-Saugnieu', 'Salle Dauphinoise']],
    [{ adresse: '12 rue de Paris', ville: 'Lyon', lieu: 'Salle des fêtes' }, ['12 rue de Paris', 'Lyon', 'Salle des fêtes']],
    [{ adresse: '1 rue de Varnasse', ville: 'Arnas' }, ['1 rue de Varnasse', 'Arnas']],
    [{ ville: 'Genas', lieu: 'Mairie de Genas' }, ['Mairie de Genas']],
    [{ adresse: '2 rue de l’Église, 69000 Lyon', lieu: 'Rue de l’Eglise', ville: 'LYON' }, ['2 rue de l’Église, 69000 Lyon']]
  ];
  for (const [item, expected] of cases) {
    assert.deepEqual(Array.from(api.buildAddressParts(item)), expected);
    const query = new URL(api.buildWazeUrl(item)).searchParams.get('q');
    assert.equal(query, expected.join(' '));
  }
  assert.deepEqual(Array.from(api.buildAddressParts({ adresse: ' ', ville: '', lieu: null })), []);
  assert.equal(api.buildWazeUrl({ adresse: ' ', ville: '', lieu: null }), '');
});

test('la capacité Mixte explicite prévaut sur la version et les versions historiques auditées restent compatibles', () => {
  const api = createApi();
  for (const version of ['V18_MIXED_PAYMENT_CAPABILITY', 'V19_WIX_SITE_SALES', 'V20_WIX_SITE_SALES_SETTLEMENTS']) {
    assert.equal(api.supportsMixedPayment({ version }), true);
    assert.equal(api.supportsMixedPayment({ version, capabilities: { mixed_payment: false } }), false);
  }
  assert.equal(api.supportsMixedPayment({ version: 'V99_FUTURE', capabilities: { mixed_payment: true } }), true);
  assert.equal(api.supportsMixedPayment({ version: 'V99_FUTURE' }), false);
  assert.equal(api.supportsMixedPayment({ version: 'V17_HOME_EVENT_SELECTOR_FIX_NAMES' }), false);
  assert.equal(api.supportsMixedPayment({ capabilities: { mixed_payment: 'true' } }), false);
  assert.equal(api.supportsMixedPayment(null), false);
});

function createFeeStorage() {
  const rows = { missions_stock: [], journees_vente: [], frais: [] };
  return {
    create: () => ({
      async putEntities(entities) {
        for (const [store, items] of Object.entries(entities)) {
          const key = store === 'missions_stock' ? 'mission_id' : store === 'journees_vente' ? 'journee_id' : 'frais_id';
          const byId = new Map((rows[store] || []).map((row) => [row[key], row]));
          for (const item of items) byId.set(item[key], item);
          rows[store] = [...byId.values()];
        }
        return { written: Object.values(entities).reduce((count, items) => count + items.length, 0), skipped: 0 };
      },
      async getAll(store) { return rows[store] || []; }
    })
  };
}

test('V3 quick-sale facade sends only context identifiers to the isolated Worker', async () => {
  let call;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async (url, options) => {
      call = { url: new URL(url), options };
      return new Response(JSON.stringify({ ok: true, api_mode: 'getVenteRapideData', catalogue: [] }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });

  const result = await api.getVenteRapideData({
    stock_mission_id: 'STOCK TEST/01', journee_id: 'DAY-01', transactions_cursor: 'TX-0001',
    user_id: 'UNTRUSTED_USER', backend: 'v2'
  }, { backend: 'v3', timeoutMs: 4000 });

  assert.equal(result.api_mode, 'getVenteRapideData');
  assert.equal(call.url.pathname, '/api/v3/vente-rapide-data');
  assert.equal(call.url.searchParams.get('stock_mission_id'), 'STOCK TEST/01');
  assert.equal(call.url.searchParams.get('journee_id'), 'DAY-01');
  assert.equal(call.url.searchParams.get('transactions_cursor'), 'TX-0001');
  assert.equal(call.url.searchParams.has('user_id'), false);
  assert.equal(call.options.credentials, 'omit');
  assert.equal(call.options.cache, 'no-store');
  assert.equal(call.options.headers.Authorization, 'Bearer synthetic-access-token');
});

test('V3 home facade sends selection hints but never a client identity', async () => {
  let call;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async (url, options) => {
      call = { url: new URL(url), options };
      return new Response(JSON.stringify({ ok: true, api_mode: 'getHomeData' }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });

  const result = await api.getHomeData({
    work_context: true, selected_day_id: 'DAY-01', manual_day_selection: true,
    preferred_day_selection: false, user_id: 'UNTRUSTED_USER'
  }, { backend: 'v3' });
  assert.equal(result.api_mode, 'getHomeData');
  assert.equal(call.url.pathname, '/api/v3/home-data');
  assert.equal(call.url.searchParams.get('work_context'), 'true');
  assert.equal(call.url.searchParams.get('selected_day_id'), 'DAY-01');
  assert.equal(call.url.searchParams.get('manual_day_selection'), 'true');
  assert.equal(call.url.searchParams.has('user_id'), false);
  assert.equal(call.options.credentials, 'omit');
  assert.equal(call.options.cache, 'no-store');
  assert.equal(call.options.headers.Authorization, 'Bearer synthetic-access-token');
});

test('aperçu local V3 ne lit ni ne rejoue la file Apps Script V2', async () => {
  const storageLog = [];
  const v2Queue = JSON.stringify([{ action: 'saveVenteRapideBundle', payload: { transaction: { transaction_id: 'PENDING_V2_TEST' } } }]);
  const requestUrls = [];
  const api = createApi({
    config: {
      environment: 'development',
      apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev',
      modules: { home: 'v3' }
    },
    initialStorage: { lugdurum_pending_writes: v2Queue, lugdurum_last_sync_state: '{"status":"pending"}' },
    storageLog,
    search: '?backend=v3',
    fetchImpl: async (url) => {
      requestUrls.push(String(url));
      return new Response(JSON.stringify({ ok: true, api_mode: 'getHomeData' }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });
  assert.deepEqual(storageLog, []);
  assert.equal(api.getPendingWritesCount(), 0);
  assert.deepEqual({ ...(await api.flushPendingWrites()) }, {
    ok: false, blocked: 'legacy_v2_queue_disabled_in_v3_preview', pending_count: 0
  });
  await api.getHomeData({}, { backend: 'v3' });
  await assert.rejects(api.getHomeData(), /Lecture V2 désactivée/);
  await assert.rejects(api.saveFrais({ frais_id: 'TEST_FEE_V2_BLOCKED' }), /Écriture V2 désactivée/);

  assert.deepEqual(storageLog, []);
  assert.deepEqual(requestUrls.map((url) => new URL(url).pathname), ['/api/v3/home-data']);
  assert.equal(requestUrls.some((url) => url.includes('script.google.com/macros/')), false);
});

test('V3 event-plan reader paginates all three tables with server revisions and caches them atomically', async () => {
  const calls = [];
  const cached = { inscriptions_evenements: [], missions_vente: [], journees_vente: [] };
  const storage = {
    async putEntities(rows, options) {
      calls.push({ cache: rows, cacheOptions: options });
      for (const [store, items] of Object.entries(rows)) cached[store] = [...cached[store], ...items];
      return { written: Object.values(rows).reduce((n, rowsForStore) => n + rowsForStore.length, 0), skipped: 0 };
    },
    async getAll(store) { return cached[store]; }
  };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage },
    fetchImpl: async (url, options) => {
      const requestUrl = new URL(url);
      calls.push({ url: requestUrl, options });
      const table = requestUrl.searchParams.get('tables');
      const cursor = requestUrl.searchParams.get('cursor');
      let payload;
      if (table === 'inscriptions' && !cursor) payload = {
        inscriptions: [{ inscription_id: 'TEST_INS_001', _server_revision: 1 }],
        pagination: { inscriptions: { has_more: true, next_cursor: 'TEST_INS_001' } }
      };
      else if (table === 'inscriptions') payload = {
        inscriptions: [{ inscription_id: 'TEST_INS_002', _server_revision: 2 }],
        pagination: { inscriptions: { has_more: false, next_cursor: null } }
      };
      else if (table === 'missions') payload = {
        missions: [{ mission_id: 'TEST_EVT_001', _server_revision: 3 }],
        pagination: { missions: { has_more: false, next_cursor: null } }
      };
      else payload = {
        journees: [{ journee_id: 'TEST_DAY_001', mission_id: 'TEST_EVT_001', _server_revision: 4 }],
        pagination: { journees: { has_more: false, next_cursor: null } }
      };
      return new Response(JSON.stringify({ ok: true, ...payload }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });

  const result = await api.getEventPlanDataV3({ storage, limit: 1 });
  const requestCalls = calls.filter((entry) => entry.url);
  assert.equal(result.api_mode, 'getEventPlanDataV3');
  assert.deepEqual(result.inscriptions.map((row) => row.inscription_id), ['TEST_INS_001', 'TEST_INS_002']);
  assert.equal(result.inscriptions[1]._server_revision, 2);
  assert.equal(result.missions[0]._server_revision, 3);
  assert.equal(result.journees[0]._server_revision, 4);
  assert.equal(calls.find((entry) => entry.cache)?.cacheOptions.preservePending, true);
  assert.equal(requestCalls.length, 4);
  assert.ok(requestCalls.every(({ url, options }) => url.searchParams.get('include_revisions') === '1' &&
    options.credentials === 'omit' && options.headers.Authorization === 'Bearer synthetic-access-token'));
});

test('V3 expense reader caches the selected stock mission in IndexedDB and keeps a pending local fee', async () => {
  let call;
  const cached = {
    missions_stock: [],
    journees_vente: [],
    frais: [{ frais_id: 'TEST_FEE_PENDING', stock_mission_id: 'TEST_STOCK_01', montant: 4.5, _v3_sync_state: 'pending' }]
  };
  const storage = {
    async putEntities(rows, options) {
      assert.equal(options.preservePending, true);
      for (const [store, items] of Object.entries(rows)) {
        const byId = new Map((cached[store] || []).map((row) => [row.frais_id || row.mission_id || row.journee_id, row]));
        for (const row of items) {
          const id = row.frais_id || row.mission_id || row.journee_id;
          if (store === 'frais' && byId.get(id)?._v3_sync_state === 'pending') continue;
          byId.set(id, { ...row, _v3_sync_state: row._v3_sync_state || 'synced' });
        }
        cached[store] = [...byId.values()];
      }
      return { written: 3, skipped: 1 };
    },
    async getAll(store) { return cached[store] || []; }
  };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage },
    fetchImpl: async (url, options) => {
      call = { url: new URL(url), options };
      return new Response(JSON.stringify({ ok: true, api_mode: 'getFraisData', stock_mission_id: 'TEST_STOCK_01',
        stockMission: { mission_id: 'TEST_STOCK_01', nom: 'Stock test' },
        journees: [{ journee_id: 'TEST_DAY_01', stock_mission_id: 'TEST_STOCK_01' }],
        frais: [{ frais_id: 'TEST_FEE_REMOTE', stock_mission_id: 'TEST_STOCK_01', montant: 2.25, _server_revision: 1 }] }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });

  const result = await api.getFraisData({ stock_mission_id: 'TEST_STOCK_01' }, { backend: 'v3' });
  assert.equal(call.url.pathname, '/api/v3/frais-data');
  assert.equal(call.url.searchParams.get('stock_mission_id'), 'TEST_STOCK_01');
  assert.equal(call.options.credentials, 'omit');
  assert.equal(call.options.cache, 'no-store');
  assert.equal(call.options.headers.Authorization, 'Bearer synthetic-access-token');
  assert.equal(result.stockMission.mission_id, 'TEST_STOCK_01');
  assert.equal(result.journees[0].journee_id, 'TEST_DAY_01');
  assert.deepEqual(Array.from(result.frais, (row) => row.frais_id).sort(), ['TEST_FEE_PENDING', 'TEST_FEE_REMOTE']);
  assert.equal(result.frais.find((row) => row.frais_id === 'TEST_FEE_PENDING').montant, 4.5);
  assert.equal(result.frais.find((row) => row.frais_id === 'TEST_FEE_REMOTE')._server_revision, 1);
});

test('V3 expense reader uses IndexedDB only for a network failure and never hides an authorization failure', async () => {
  const cached = {
    missions_stock: [{ mission_id: 'TEST_STOCK_02' }],
    journees_vente: [{ journee_id: 'TEST_DAY_02', stock_mission_id: 'TEST_STOCK_02' }],
    frais: [{ frais_id: 'TEST_FEE_CACHE', stock_mission_id: 'TEST_STOCK_02', montant: 3 }]
  };
  const storage = { async putEntities() { throw new Error('must not write when offline'); }, async getAll(store) { return cached[store] || []; } };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage },
    fetchImpl: async () => { throw new TypeError('Failed to fetch'); }
  });
  const offline = await api.getFraisData({ stock_mission_id: 'TEST_STOCK_02' }, { backend: 'v3' });
  assert.equal(offline.offline, true);
  assert.equal(offline.api_mode, 'getFraisDataV3-cache');
  assert.equal(offline.frais[0].frais_id, 'TEST_FEE_CACHE');

  const unauthorizedApi = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage },
    fetchImpl: async () => new Response(JSON.stringify({ ok: false, error: 'invalid_token' }), {
      status: 401, headers: { 'content-type': 'application/json' }
    })
  });
  await assert.rejects(unauthorizedApi.getFraisData({ stock_mission_id: 'TEST_STOCK_02' }, { backend: 'v3' }), (error) => {
    assert.equal(error.status, 401);
    assert.equal(error.message, 'invalid_token');
    return true;
  });
});

test('V3 fee facade persists locally before starting the opt-in Worker sync', async () => {
  const order = [];
  let persisted;
  let syncOptions;
  const storage = {
    async persistEntityOperation(storeName, fee, operation) {
      order.push('persist');
      persisted = { storeName, fee, operation };
      return { saved: true, local: true, operation_id: operation.operation_id };
    }
  };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage },
    syncApi: { create(options) {
      syncOptions = options;
      return { async syncOnce(optionsForRun) { order.push('sync'); return { ok: true, processed: 1, ...optionsForRun }; } };
    } }
  });
  const fee = { frais_id: 'TEST_FEE_API_001', montant: '2,75', journee_id: 'DAY-01', _server_revision: 0 };
  const result = await api.saveFrais(fee, { backend: 'v3', operation_id: 'op:api-fee-0001' });
  assert.deepEqual(order, ['persist', 'sync']);
  assert.equal(result.local, true);
  assert.equal(result.sync.processed, 1);
  assert.equal(persisted.storeName, 'frais');
  assert.equal(persisted.operation.type, 'fee.upsert');
  assert.equal(persisted.operation.payload.expected_revision, 0);
  assert.equal(persisted.operation.payload.frais.frais_id, fee.frais_id);
  assert.equal(persisted.operation.payload.frais.montant_ttc, '2,75');
  assert.equal(persisted.operation.payload.frais.montant, '2,75');
  assert.ok(persisted.operation.payload.frais.created_at);
  assert.ok(persisted.operation.payload.frais.updated_at);
  assert.equal(syncOptions.baseUrl, 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev');
  assert.equal(typeof syncOptions.getAccessToken, 'function');
});

test('V3 fee facade rejects a non-development API without calling the V2 backend', async () => {
  let requests = 0;
  let storageOpens = 0;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://production.example' },
    storageApi: { create() { storageOpens += 1; return {}; } },
    fetchImpl: async () => { requests += 1; throw new Error('V2 fallback is forbidden'); }
  });
  await assert.rejects(api.saveFrais({ frais_id: 'TEST_FEE_BAD', montant_ttc: '1.00' }, { backend: 'v3' }), /origine Workers HTTPS de développement/);
  assert.equal(requests, 0);
  assert.equal(storageOpens, 0);
});

test('V3 fee facade keeps a durable local operation when the token provider is not ready', async () => {
  let persisted = 0;
  const storage = { async persistEntityOperation() { persisted += 1; return { saved: true, local: true }; } };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage }
  });
  const result = await api.saveFrais({ frais_id: 'TEST_FEE_NO_AUTH', montant_ttc: '1.00' }, { backend: 'v3' });
  assert.equal(persisted, 1);
  assert.equal(result.local, true);
  assert.equal(result.sync.blocked, 'authentication_required');
});

test('V3 closure facade durably stores the whole closure bundle before synchronizing it', async () => {
  const order = [];
  let persisted;
  let syncOptions;
  const storage = {
    async persistClosureBundle(bundle, operation) {
      order.push('persist');
      persisted = { bundle, operation };
      return { saved: true, local: true, operation_id: operation.operation_id };
    }
  };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage },
    syncApi: { create(options) {
      syncOptions = options;
      return { async syncOnce(optionsForRun) { order.push('sync'); return { ok: true, processed: 1, ...optionsForRun }; } };
    } }
  });
  const bundle = {
    closure: { salon_id: 'DAY-01', cloture_id: 'CLOT-01', journee_id: 'DAY-01',
      stock_mission_id: 'STOCK-01', _server_revision: 0 },
    movements: [{ mouvement_stock_id: 'MOVE-01', _server_revision: 0 }],
    patch: {
      updatedJournee: { journee_id: 'DAY-01', _server_revision: 2 },
      updatedMission: { mission_id: 'STOCK-01', _server_revision: 3 }
    }
  };
  const result = await api.saveCloture(bundle, { backend: 'v3', operation_id: 'op:api-close-001' });
  assert.deepEqual(order, ['persist', 'sync']);
  assert.equal(result.local, true);
  assert.equal(result.sync.processed, 1);
  assert.equal(persisted.operation.type, 'closure.save');
  assert.equal(persisted.operation.payload.cloture.cloture_id, 'CLOT-01');
  assert.equal(persisted.operation.payload.mission_stock.mission_id, 'STOCK-01');
  assert.equal(persisted.operation.payload.expected_revisions.closure, 0);
  assert.equal(persisted.operation.payload.expected_revisions.journee, 2);
  assert.equal(persisted.operation.payload.expected_revisions.mission_stock, 3);
  assert.equal(persisted.operation.payload.expected_revisions.movements['MOVE-01'], 0);
  assert.equal(syncOptions.baseUrl, 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev');
});

test('V3 closure facade rejects a production origin before writing IndexedDB or calling the legacy API', async () => {
  let requests = 0;
  let storageOpens = 0;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://production.example' },
    storageApi: { create() { storageOpens += 1; return {}; } },
    fetchImpl: async () => { requests += 1; throw new Error('V2 fallback is forbidden'); }
  });
  await assert.rejects(api.saveClotureBundleV3({
    closure: { salon_id: 'DAY-01', cloture_id: 'CLOT-01', journee_id: 'DAY-01', stock_mission_id: 'STOCK-01' },
    movements: []
  }), /origine Workers HTTPS de développement/);
  assert.equal(requests, 0);
  assert.equal(storageOpens, 0);
});

test('V3 stock preparation facade persists the whole mission/day/movement batch before sync', async () => {
  const order = [];
  let persisted;
  let syncOptions;
  const storage = {
    async persistStockPreparationBundle(bundle, operation) {
      order.push('persist');
      persisted = { bundle, operation };
      return { saved: true, local: true, operation_id: operation.operation_id };
    }
  };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage },
    syncApi: { create(options) {
      syncOptions = options;
      return { async syncOnce(runOptions) { order.push('sync'); return { ok: true, processed: 1, ...runOptions }; } };
    } }
  });
  const bundle = {
    mission_stock: { mission_id: 'STOCK-01', _server_revision: 3 },
    journees: [{ journee_id: 'DAY-01', mission_id: 'EVENT-01', stock_mission_id: 'STOCK-01', _server_revision: 4 }],
    mouvements: [{ mouvement_stock_id: 'MOVE-01', journee_id: 'DAY-01', stock_mission_id: 'STOCK-01', _server_revision: 0 }]
  };
  const result = await api.saveStockPreparationBundleV3(bundle, { operation_id: 'op:api-stockprep-001' });
  assert.deepEqual(order, ['persist', 'sync']);
  assert.equal(result.local, true);
  assert.equal(result.sync.processed, 1);
  assert.equal(persisted.operation.type, 'stock-preparation.save');
  assert.equal(persisted.bundle.expected_revisions.mission_stock, 3);
  assert.equal(persisted.bundle.expected_revisions.days['DAY-01'], 4);
  assert.equal(persisted.bundle.expected_revisions.movements['MOVE-01'], 0);
  assert.equal(persisted.operation.payload.mission_stock.mission_id, 'STOCK-01');
  assert.equal(persisted.operation.payload.journees.length, 1);
  assert.equal(persisted.operation.payload.mouvements.length, 1);
  assert.equal(syncOptions.baseUrl, 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev');
});

test('V3 stock preparation remains durable locally while authentication is unavailable', async () => {
  let persisted = 0;
  const storage = { async persistStockPreparationBundle() { persisted += 1; return { saved: true, local: true }; } };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage }
  });
  const result = await api.saveStockPreparationBundleV3({
    mission_stock: { mission_id: 'STOCK-NO-AUTH', _server_revision: 1 }, journees: [], mouvements: []
  });
  assert.equal(persisted, 1);
  assert.equal(result.local, true);
  assert.equal(result.sync.blocked, 'authentication_required');
});

test('V3 event plan facade persists inscription, event and days before the opt-in sync', async () => {
  const order = [];
  let persisted;
  let syncOptions;
  const storage = {
    async persistEventPlanBundle(bundle, operation) {
      order.push('persist');
      persisted = { bundle, operation };
      return { saved: true, local: true, operation_id: operation.operation_id };
    }
  };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage },
    syncApi: { create(options) {
      syncOptions = options;
      return { async syncOnce(runOptions) { order.push('sync'); return { ok: true, processed: 1, ...runOptions }; } };
    } }
  });
  const bundle = {
    inscription: { inscription_id: 'INS-01', evenement_id: 'EVENT-01', _server_revision: 2 },
    event: { mission_id: 'EVENT-01', inscription_id: 'INS-01', _server_revision: 3 },
    journees: [{ journee_id: 'DAY-01', mission_id: 'EVENT-01', evenement_id: 'EVENT-01',
      stock_mission_id: '', statut: 'prevu', _server_revision: 4 }]
  };
  const result = await api.saveInscriptionEventBundle(bundle, { backend: 'v3', operation_id: 'op:api-eventplan-001' });
  assert.deepEqual(order, ['persist', 'sync']);
  assert.equal(result.local, true);
  assert.equal(result.sync.processed, 1);
  assert.equal(persisted.operation.type, 'event-plan.save');
  assert.equal(persisted.operation.operation_id, 'op:api-eventplan-001');
  assert.equal(persisted.bundle.expected_revisions.inscription, 2);
  assert.equal(persisted.bundle.expected_revisions.mission, 3);
  assert.equal(persisted.bundle.expected_revisions.days['DAY-01'], 4);
  assert.equal(persisted.operation.payload.journees[0].mission_id, 'EVENT-01');
  assert.equal(syncOptions.baseUrl, 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev');
});

test('V3 event plan facade keeps a local operation when authentication is unavailable', async () => {
  let persisted = 0;
  const storage = { async persistEventPlanBundle() { persisted += 1; return { saved: true, local: true }; } };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: { create: () => storage },
    token: '',
    syncApi: { create() { return { async syncOnce() { return { ok: false, blocked: 'authentication_required' }; } }; } }
  });
  const result = await api.saveInscriptionEventBundle({
    inscription: { inscription_id: 'INS-NO-AUTH' }, event: null, journees: []
  }, { backend: 'v3' });
  assert.equal(persisted, 1);
  assert.equal(result.local, true);
  assert.equal(result.sync.blocked, 'authentication_required');
});

test('V3 home facade reports Worker errors without falling back to Apps Script', async () => {
  let requests = 0;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async () => {
      requests += 1;
      return new Response(JSON.stringify({ ok: false, error: 'home_data_unavailable' }), {
        status: 503, headers: { 'content-type': 'application/json' }
      });
    }
  });
  await assert.rejects(api.getHomeData({}, { backend: 'v3' }), (error) => {
    assert.equal(error.message, 'home_data_unavailable');
    assert.equal(error.action, 'getHomeData');
    return true;
  });
  assert.equal(requests, 1);
});

test('V3 quick-sale facade rejects non-development origins before fetching', async () => {
  let requests = 0;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://api.production.example' },
    fetchImpl: async () => { requests += 1; throw new Error('must not fetch'); }
  });

  await assert.rejects(api.getVenteRapideData({}, { backend: 'v3' }), /origine Workers HTTPS de développement/);
  assert.equal(requests, 0);
});

test('V3 quick-sale facade reports Worker errors without falling back to Apps Script', async () => {
  let requests = 0;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async () => {
      requests += 1;
      return new Response(JSON.stringify({ ok: false, error: 'auth_not_configured' }), {
        status: 503, headers: { 'content-type': 'application/json' }
      });
    }
  });

  await assert.rejects(api.getVenteRapideData({}, { backend: 'v3' }), (error) => {
    assert.equal(error.message, 'auth_not_configured');
    assert.equal(error.status, 503);
    assert.equal(error.action, 'getVenteRapideData');
    return true;
  });
  assert.equal(requests, 1);
});

test('V3 collective-goal facade requests configured goal and seller aggregates only from the dev Worker', async () => {
  const calls = [];
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(url), options });
      return new Response(JSON.stringify({ ok: true, available: true }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });

  await api.getCollectiveGoal({ goal_id: 'noel-2026', user_id: 'UNTRUSTED' }, { backend: 'v3' });
  await api.getCollectiveGoalSellerDetails({ goalId: 'future-goal', sellerId: 'U_JEROME' }, { backend: 'v3' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.pathname, '/api/v3/collective-goal');
  assert.equal(calls[0].url.searchParams.get('goal_id'), 'noel-2026');
  assert.equal(calls[0].url.searchParams.has('user_id'), false);
  assert.equal(calls[1].url.pathname, '/api/v3/collective-goal/seller-details');
  assert.equal(calls[1].url.searchParams.get('goal_id'), 'future-goal');
  assert.equal(calls[1].url.searchParams.get('seller_id'), 'U_JEROME');
  for (const call of calls) {
    assert.equal(call.options.credentials, 'omit');
    assert.equal(call.options.cache, 'no-store');
    assert.equal(call.options.headers.Authorization, 'Bearer synthetic-access-token');
  }
});

test('V3 Wix facade sends only bounded period/product filters to the private Worker', async () => {
  const calls = [];
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(url), options });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });

  await api.getWixSalesSummary({ year: '2026', user_id: 'UNTRUSTED', backend: 'v2' });
  await api.getWixSalesOrders({ from: '2026-12-01', to: '2026-12-31', limit: 50, offset: 25 });
  await api.getWixProductDetails({ sku: 'VB_20', year: '2026', limit: 100, offset: 0 });
  assert.deepEqual(calls.map(({ url }) => url.pathname), [
    '/api/v3/wix-sales/summary', '/api/v3/wix-sales/orders', '/api/v3/wix-sales/product-details'
  ]);
  assert.equal(calls[0].url.searchParams.get('year'), '2026');
  assert.equal(calls[0].url.searchParams.has('user_id'), false);
  assert.equal(calls[1].url.searchParams.get('from'), '2026-12-01');
  assert.equal(calls[1].url.searchParams.get('to'), '2026-12-31');
  assert.equal(calls[1].url.searchParams.get('offset'), '25');
  assert.equal(calls[2].url.searchParams.get('sku'), 'VB_20');
  assert.equal(calls[2].url.searchParams.get('limit'), '100');
  for (const call of calls) {
    assert.equal(call.options.credentials, 'omit');
    assert.equal(call.options.cache, 'no-store');
    assert.equal(call.options.headers.Authorization, 'Bearer synthetic-access-token');
  }
});

test('V3 cloture facade sends only day and stock context and does not fall back', async () => {
  let call;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async (url, options) => {
      call = { url: new URL(url), options };
      return new Response(JSON.stringify({ ok: true, api_mode: 'getClotureData' }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });

  const result = await api.getClotureData({
    journee_id: 'DAY-01', stock_mission_id: 'STOCK-01', user_id: 'UNTRUSTED_USER'
  }, { backend: 'v3', timeoutMs: 45000 });
  assert.equal(result.api_mode, 'getClotureData');
  assert.equal(call.url.pathname, '/api/v3/cloture-data');
  assert.equal(call.url.searchParams.get('journee_id'), 'DAY-01');
  assert.equal(call.url.searchParams.get('stock_mission_id'), 'STOCK-01');
  assert.equal(call.url.searchParams.has('user_id'), false);
  assert.equal(call.options.credentials, 'omit');
  assert.equal(call.options.cache, 'no-store');
  assert.equal(call.options.headers.Authorization, 'Bearer synthetic-access-token');
});

test('V3 cloture facade reports API failures without retrying Apps Script', async () => {
  let requests = 0;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async () => {
      requests += 1;
      return new Response(JSON.stringify({ ok: false, error: 'closure_context_not_found' }), {
        status: 404, headers: { 'content-type': 'application/json' }
      });
    }
  });

  await assert.rejects(api.getClotureData({ journee_id: 'DAY-01', stock_mission_id: 'STOCK-01' }, { backend: 'v3' }), (error) => {
    assert.equal(error.message, 'closure_context_not_found');
    assert.equal(error.status, 404);
    assert.equal(error.action, 'getClotureData');
    return true;
  });
  assert.equal(requests, 1);
});

test('V3 frais facade sends only the stock mission context to the development Worker', async () => {
  let call;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: createFeeStorage(),
    fetchImpl: async (url, options) => {
      call = { url: new URL(url), options };
      return new Response(JSON.stringify({ ok: true, api_mode: 'getFraisData',
        stockMission: { mission_id: 'STOCK-01' }, journees: [], frais: [] }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });

  const result = await api.getFraisData({
    stock_mission_id: 'STOCK-01', user_id: 'UNTRUSTED_USER', journee_id: 'UNTRUSTED_DAY'
  }, { backend: 'v3' });
  assert.equal(result.api_mode, 'getFraisData');
  assert.equal(call.url.pathname, '/api/v3/frais-data');
  assert.equal(call.url.searchParams.get('stock_mission_id'), 'STOCK-01');
  assert.equal(call.url.searchParams.has('user_id'), false);
  assert.equal(call.url.searchParams.has('journee_id'), false);
  assert.equal(call.options.credentials, 'omit');
  assert.equal(call.options.cache, 'no-store');
  assert.equal(call.options.headers.Authorization, 'Bearer synthetic-access-token');
});

test('V3 frais facade does not fall back to Apps Script after Worker errors', async () => {
  let requests = 0;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    storageApi: createFeeStorage(),
    fetchImpl: async () => {
      requests += 1;
      return new Response(JSON.stringify({ ok: false, error: 'expense_context_not_found' }), {
        status: 404, headers: { 'content-type': 'application/json' }
      });
    }
  });

  await assert.rejects(api.getFraisData({ stock_mission_id: 'STOCK-01' }, { backend: 'v3' }), (error) => {
    assert.equal(error.message, 'expense_context_not_found');
    assert.equal(error.status, 404);
    assert.equal(error.action, 'getFraisData');
    return true;
  });
  assert.equal(requests, 1);
});


test('la façade V3 lit le diagnostic Wix avec la session admin et sans repli V2', async () => {
  let request;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return new Response(JSON.stringify({ ok: true, schema_ready: true }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });
  const result = await api.getWixSyncDiagnostics();
  assert.equal(result.schema_ready, true);
  assert.equal(request.url.pathname, '/api/v3/admin/wix/sync-status');
  assert.equal(request.options.method, 'GET');
  assert.equal(request.options.credentials, 'omit');
  assert.equal(request.options.headers.Authorization, 'Bearer synthetic-access-token');
});

test('la façade CSV Wix ne lit le statut que pour un admin en ligne et traite le 404 comme une première importation', async () => {
  let request;
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return new Response(JSON.stringify({ ok: false, error: 'wix_csv_import_not_found' }), {
        status: 404, headers: { 'content-type': 'application/json' }
      });
    }
  });
  const id = 'WIXCSV_' + 'a'.repeat(64);
  const result = await api.getWixCsvImportStatus(id);
  assert.deepEqual({ ...result }, { ok: false, not_found: true, status: 404 });
  assert.equal(request.url.pathname, '/api/v3/admin/wix/import-status');
  assert.equal(request.url.searchParams.get('import_id'), id);
  assert.equal(request.options.method, 'GET');
  assert.equal(request.options.credentials, 'omit');
  assert.equal(request.options.headers.Authorization, 'Bearer synthetic-access-token');
  const seller = createApi({ role: 'vendeur' });
  await assert.rejects(() => seller.getWixCsvImportStatus(id), /Session administrateur/);
  const offline = createApi({ offline: true });
  await assert.rejects(() => offline.getWixCsvImportStatus(id), /Session administrateur/);
  await assert.rejects(() => api.getWixCsvImportStatus('WIXCSV_bad'), /identifiant d’import invalide/);
});

test('la façade CSV Wix poste uniquement au Worker V3 de développement avec une session admin', async () => {
  let request;
  const payload = { import_id: 'WIXCSV_' + 'b'.repeat(64), batch_index: 0, batch_count: 1, orders: [{ wix_order_id: 'SYNTH_ONLY' }] };
  const api = createApi({
    config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' },
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return new Response(JSON.stringify({ ok: true, duplicate: false }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });
  const result = await api.importWixCsvBatch(payload);
  assert.equal(result.duplicate, false);
  assert.equal(request.url.origin, 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev');
  assert.equal(request.url.pathname, '/api/v3/admin/wix/import');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.credentials, 'omit');
  assert.equal(request.options.cache, 'no-store');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.headers.Authorization, 'Bearer synthetic-access-token');
  assert.deepEqual(JSON.parse(request.options.body), payload);

  const production = createApi({ config: { environment: 'production', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' } });
  await assert.rejects(() => production.importWixCsvBatch(payload), /limité au Worker de développement/);
  const seller = createApi({ role: 'vendeur', config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' } });
  await assert.rejects(() => seller.importWixCsvBatch(payload), /session administrateur en ligne/);
  const offline = createApi({ offline: true, config: { environment: 'development', apiBaseUrl: 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' } });
  await assert.rejects(() => offline.importWixCsvBatch(payload), /session administrateur en ligne/);
});

test('une page historique Pages ne peut contacter Apps Script, même sans configuration V3', async () => {
  for (const hostname of ['lugdurum-v3-preprod.pages.dev', 'v3-preprod.lugdurum-v3-preprod.pages.dev']) {
    let calls = 0;
    const api = createApi({ hostname, fetchImpl: async () => { calls++; throw Error('appel interdit'); } });
    await assert.rejects(async () => api.getJournees(), /V2 désactivée/);
    await assert.rejects(async () => api.saveJourneeHistoriqueBundle({}), /V2 désactivée/);
    assert.equal(calls, 0);
  }
});

test('les hôtes ressemblants ne désactivent pas la V2 de production', async () => {
  let calls = 0;
  const api = createApi({ hostname: 'lugdurum.github.io', fetchImpl: async () => {
    calls++;
    return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
  } });
  await api.saveJourneeHistoriqueBundle({});
  assert.equal(calls, 1);
});
