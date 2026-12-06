const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const apiSource = fs.readFileSync(path.join(__dirname, '../docs/lugdurum-api.js'), 'utf8');

function createApi({ config = {}, token = 'synthetic-access-token', fetchImpl } = {}) {
  const values = new Map();
  let timerId = 0;
  const localStorage = {
    get length() { return values.size; },
    getItem(key) { return values.has(String(key)) ? values.get(String(key)) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
    key(index) { return [...values.keys()][index] || null; }
  };
  const window = {
    LugdurumV3Config: config,
    LugdurumV3Auth: { getAccessToken: async () => token },
    location: { search: '' },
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
    URL, URLSearchParams, AbortController, Response, Headers,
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
    fetchImpl: async (url, options) => {
      call = { url: new URL(url), options };
      return new Response(JSON.stringify({ ok: true, api_mode: 'getFraisData' }), {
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
