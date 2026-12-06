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
