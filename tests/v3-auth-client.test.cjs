const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../docs/lugdurum-v3-auth.js'), 'utf8');
const apiBaseUrl = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';

function boot({ fetchImpl, nowValue = Date.now(), config, online = true } = {}) {
  const events = [];
  let storageAccesses = 0;
  let now = nowValue;
  const Clock = class extends Date { static now() { return now; } };
  const localStorage = {
    getItem() { storageAccesses += 1; throw new Error('auth must not read localStorage'); },
    setItem() { storageAccesses += 1; throw new Error('auth must not write localStorage'); },
    removeItem() { storageAccesses += 1; throw new Error('auth must not write localStorage'); }
  };
  const offlineMeta = new Map();
  const storage = {
    async get(storeName, key) { return storeName === 'sync_meta' ? offlineMeta.get(key) || null : null; },
    async putMeta(key, value) { const entry = { key, value, updated_at: new Date(now).toISOString() }; offlineMeta.set(key, entry); return entry; },
    async deleteMeta(key) { return offlineMeta.delete(key); }
  };
  const window = {
    navigator: { onLine: online },
    LugdurumStorageV3: { create() { return storage; } },
    LugdurumV3Config: config === undefined ? {
      environment: 'development',
      apiBaseUrl,
      modules: { eventTracking: 'v3' }
    } : config,
    location: { hostname: '127.0.0.1', search: '?backend=v3' },
    fetch: fetchImpl || (async () => { throw new Error('unexpected fetch'); }),
    dispatchEvent(event) { events.push(event); return true; },
    addEventListener() {},
    setTimeout() { return 1; },
    clearTimeout() {}
  };
  const document = { readyState: 'complete', getElementById() { return null; } };
  const context = {
    window, document, localStorage, URL, URLSearchParams, Date: Clock, Math, Object, String, Number, Boolean,
    Error, Promise, JSON, Set, CustomEvent: class CustomEvent { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } },
    setTimeout() { return 1; }, clearTimeout() {}
  };
  vm.runInNewContext(source, context, { filename: 'docs/lugdurum-v3-auth.js' });
  return { window, auth: window.LugdurumV3Auth, events, offlineMeta, get storageAccesses() { return storageAccesses; }, setNow(value) { now = value; }, setOnline(value) { window.navigator.onLine = value; } };
}

const successResponse = (payload) => ({
  ok: true,
  status: 200,
  async json() { return payload; }
});

test('V3 login exchanges the one-time key for a memory-only bearer session', async () => {
  const now = Date.parse('2026-12-06T15:00:00.000Z');
  const accessKey = 'A'.repeat(43);
  const accessToken = 'header.payload.signature';
  let request;
  const h = boot({
    nowValue: now,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return successResponse({
        ok: true,
        access_token: accessToken,
        token_type: 'Bearer',
        expires_at: new Date(now + 60 * 60 * 1000).toISOString(),
        authenticated_user: { user_id: 'TEST_SELLER_01', nom: 'Préproduction', role: 'vendeur' }
      });
    }
  });

  const session = await h.auth.login({ userId: 'TEST_SELLER_01', accessKey });
  assert.equal(request.url, `${apiBaseUrl}/api/v3/auth/login`);
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.mode, 'cors');
  assert.equal(request.options.credentials, 'omit');
  assert.equal(request.options.cache, 'no-store');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.referrerPolicy, 'no-referrer');
  assert.equal(request.options.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(request.options.body), { user_id: 'TEST_SELLER_01', access_key: accessKey });
  assert.equal(session.user.user_id, 'TEST_SELLER_01');
  assert.equal(session.user.role, 'vendeur');
  assert.equal(await h.auth.getAccessToken(), accessToken);
  assert.equal(h.auth.isAuthenticated(), true);
  assert.equal(Object.hasOwn(h.events[0].detail.session, 'accessToken'), false);
  assert.equal(h.storageAccesses, 0);
  const profile = h.offlineMeta.get('v3:offline-profile:v1')?.value;
  assert.deepEqual(JSON.parse(JSON.stringify(profile)), { user_id: 'TEST_SELLER_01', nom: 'Préproduction', role: 'vendeur', saved_at: new Date(now).toISOString() });
  assert.equal(JSON.stringify(profile).includes(accessToken), false);
  assert.equal(JSON.stringify(profile).includes(accessKey), false);

  await h.auth.logout();
  assert.equal(await h.auth.getAccessToken(), '');
  assert.equal(h.auth.getSession(), null);
  assert.equal(h.offlineMeta.has('v3:offline-profile:v1'), false);
  assert.equal(h.events.at(-1).detail.reason, 'logout');
  assert.equal(h.storageAccesses, 0);
});

test('V3 closure can resume only its local profile offline without restoring a bearer token', async () => {
  let now = Date.parse('2026-12-06T15:00:00.000Z');
  const config = { environment: 'development', apiBaseUrl, modules: { closure: 'v3' } };
  const h = boot({
    nowValue: now,
    config,
    fetchImpl: async () => successResponse({
      ok: true,
      access_token: 'header.payload.signature',
      expires_at: new Date(now + 60 * 60 * 1000).toISOString(),
      authenticated_user: { user_id: 'TEST_SELLER_01', nom: 'Préproduction', role: 'vendeur' }
    })
  });
  await h.auth.login({ userId: 'TEST_SELLER_01', accessKey: 'E'.repeat(43) });
  h.setOnline(false);
  assert.equal(await h.auth.canResumeOffline(), true);
  const session = await h.auth.resumeOffline();
  assert.equal(session.user.user_id, 'TEST_SELLER_01');
  assert.equal(session.offline, true);
  assert.equal(h.auth.isAuthenticated(), true);
  assert.equal(await h.auth.getAccessToken(), '');
  assert.equal(JSON.stringify([...h.offlineMeta.values()]).includes('header.payload.signature'), false);
  assert.equal(JSON.stringify([...h.offlineMeta.values()]).includes('E'.repeat(43)), false);

  const onlineConfig = { environment: 'development', apiBaseUrl, modules: { eventTracking: 'v3' } };
  const other = boot({ config: onlineConfig, online: false });
  assert.equal(await other.auth.canResumeOffline(), false);
  assert.equal(await other.auth.resumeOffline(), null);
});

test('V3 session expires in memory and requests a fresh login', async () => {
  let now = Date.parse('2026-12-06T15:00:00.000Z');
  const h = boot({
    nowValue: now,
    fetchImpl: async () => successResponse({
      ok: true,
      access_token: 'header.payload.signature',
      expires_at: new Date(now + 60 * 60 * 1000).toISOString(),
      authenticated_user: { user_id: 'TEST_SELLER_01', nom: 'Préproduction', role: 'vendeur' }
    })
  });
  await h.auth.login({ userId: 'TEST_SELLER_01', accessKey: 'B'.repeat(43) });
  now += 60 * 60 * 1000 + 1;
  h.setNow(now);
  assert.equal(await h.auth.getAccessToken(), '');
  assert.equal(h.auth.isAuthenticated(), false);
  assert.equal(h.events.at(-1).detail.reason, 'expired');
});

test('V3 login returns a generic invalid-credentials error for a rejected key', async () => {
  const h = boot({
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      async json() { return { ok: false, error: 'invalid_credentials' }; }
    })
  });
  await assert.rejects(h.auth.login({ userId: 'TEST_SELLER_01', accessKey: 'C'.repeat(43) }),
    (error) => error.code === 'invalid_credentials');
  assert.equal(await h.auth.getAccessToken(), '');
  assert.equal(h.storageAccesses, 0);
});

test('V3 auth client is absent from the default non-preview page', () => {
  const h = boot({ config: null });
  assert.equal(h.window.LugdurumV3Auth, undefined);
});

test('V3 auth client also supports another explicitly enabled local module', () => {
  const config = { environment: 'development', apiBaseUrl, modules: { fees: 'v3' } };
  const h = boot({ config });
  assert.equal(typeof h.window.LugdurumV3Auth?.login, 'function');
});

test('V3 auth client refuses an API host outside the development Worker', () => {
  const config = { environment: 'development', apiBaseUrl: 'https://example.com', modules: { eventTracking: 'v3' } };
  assert.throws(() => boot({ config }), (error) => error.code === 'api_origin_not_allowed');
});
