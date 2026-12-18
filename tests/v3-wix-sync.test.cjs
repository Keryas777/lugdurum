const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { handleRequest } = require('../worker/index.mjs');

const root = path.resolve(__dirname, '..');
const schemaSql = fs.readFileSync(path.join(root, 'db/migrations/0001_v3_schema.sql'), 'utf8');
const goalsSql = fs.readFileSync(path.join(root, 'db/migrations/0002_collective_goals.sql'), 'utf8');
const wixSql = fs.readFileSync(path.join(root, 'db/migrations/0009_wix_orders_and_current_goal.sql'), 'utf8');
const secret = 'synthetic-only-auth-secret';

function d1For(database) {
  const prepared = (sql, args = []) => ({
    sql, args,
    bind(...values) { this.args = values; return this; },
    first() { return database.prepare(this.sql).get(...this.args) || null; },
    all() { return { results: database.prepare(this.sql).all(...this.args) }; },
    run() { return database.prepare(this.sql).run(...this.args); }
  });
  return {
    prepare: (sql) => prepared(sql),
    async batch(statements) {
      database.exec('BEGIN');
      try {
        const result = statements.map((statement) => statement.run());
        database.exec('COMMIT');
        return result;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

async function signedToken(role = 'admin') {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const claims = encode({ aud: 'lugdurum-v3', sub: `SYNTH_${role.toUpperCase()}`,
    role, exp: Math.floor(Date.now() / 1000) + 3600 });
  const content = `${header}.${claims}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(content));
  return `${content}.${Buffer.from(signature).toString('base64url')}`;
}

async function harness({ role = 'admin', enabled = true, processEnabled = false,
  environment = 'development', wixFetch } = {}) {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(goalsSql);
  database.exec(wixSql);
  database.prepare(`INSERT INTO utilisateurs
    (user_id, role, actif, _source_row_number, _source_values_json, _source_import_id, _revision)
    VALUES (?, ?, 'TRUE', 0, '{}', 'synthetic-fixture', 1)`)
    .run(`SYNTH_${role.toUpperCase()}`, role);
  for (const [sku, code, name, format] of [
    ['VA_20', 'VA', 'Vanille', '20'],
    ['CL_20', 'CL', 'Clémentine', '20'],
    ['OC_50', 'OC', 'Orange cannelle', '50']
  ]) {
    database.prepare(`INSERT INTO catalogue
      (sku_id, parfum_code, parfum_nom, format_cl, _source_row_number, _source_values_json, _source_import_id)
      VALUES (?, ?, ?, ?, 0, '{}', 'synthetic-fixture')`).run(sku, code, name, format);
  }
  const token = await signedToken(role);
  const env = {
    DB: d1For(database), AUTH_SECRET: secret, ENVIRONMENT: environment,
    WIX_SYNC_ENABLED: enabled ? 'true' : 'false', WIX_API_KEY: 'synthetic-api-key-never-log',
    WIX_SITE_ID: 'synthetic-site-id', WIX_FETCH: wixFetch,
    WIX_WEBHOOK_PROCESS_ENABLED: processEnabled ? 'true' : 'false'
  };
  const post = () => handleRequest(new Request('https://worker.example/api/v3/admin/wix/sync', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}'
  }), env);
  const processInbox = (body = {}) => handleRequest(new Request('https://worker.example/api/v3/admin/wix/webhook-process', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  }), env);
  return { database, env, post, processInbox };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const sampleOrder = {
  id: 'SYNTH_WIX_ORDER_001', number: 7301,
  createdDate: '2026-12-01T10:00:00.000Z', updatedDate: '2026-12-10T12:00:00.000Z',
  status: 'APPROVED', paymentStatus: 'PAID', fulfillmentStatus: 'FULFILLED', currency: 'EUR',
  priceSummary: {
    subtotal: { amount: '96.00' }, shipping: { amount: '4.00' }, tax: { amount: '0.00' },
    discount: { amount: '0.00' }, total: { amount: '100.00' }
  },
  balanceSummary: { paid: { amount: '100.00' }, refunded: { amount: '10.00' } },
  recipientInfo: {
    address: { addressLine: '12 rue synthétique', addressLine2: 'Appartement 3', postalCode: '69000', city: 'Lyon', country: 'FR' },
    contactDetails: { firstName: 'Cliente fictive', lastName: 'Démo', email: 'private@example.invalid' }
  },
  shippingInfo: { logistics: { shippingDestination: {
    address: { addressLine: 'Point relais (fixture)', postalCode: '99999', city: 'Non distribué', country: 'FR' }
  } } },
  lineItems: [
    { id: 'SYNTH_LINE_BOX', physicalProperties: { sku: 'COFFRE3X20' },
      productName: { original: 'Coffret 3 × 20 cL' }, quantity: 1,
      totalPriceAfterTax: { amount: '60.00' },
      catalogReference: { options: { options: { Saveur1: 'Vanille', Saveur2: 'Clementine Corse', Saveur3: 'Vanille' } } } },
    { id: 'SYNTH_LINE_BOTTLE', physicalProperties: { sku: 'OC_50' },
      productName: { original: 'Orange cannelle 50 cL' }, quantity: 2,
      totalPriceAfterTax: { amount: '36.00' }, catalogReference: { options: {} } }
  ]
};

test('Wix sync is closed by default, requires an admin, and never opens outside development', async () => {
  let calls = 0;
  const fetcher = async () => { calls += 1; return jsonResponse({}); };
  const closed = await harness({ enabled: false, wixFetch: fetcher });
  const denied = await closed.post();
  assert.equal(denied.status, 503);
  assert.equal((await denied.json()).error, 'wix_sync_disabled');
  assert.equal(calls, 0);

  const seller = await harness({ role: 'vendeur', enabled: true, wixFetch: fetcher });
  assert.equal((await seller.post()).status, 403);
  assert.equal(calls, 0);

  const production = await harness({ environment: 'production', enabled: true, wixFetch: fetcher });
  assert.equal((await production.post()).status, 503);
  assert.equal(calls, 0);
  closed.database.close(); seller.database.close(); production.database.close();
});

test('Wix backfill persists one idempotent API page and exact product mappings only', async () => {
  const requests = [];
  let pageIndex = 0;
  const fixture = await harness({ wixFetch: async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url: String(url), body, headers: init.headers });
    if (String(url).endsWith('/orders/search')) {
      pageIndex += 1;
      if (pageIndex === 1) return jsonResponse({ orders: [sampleOrder], metadata: { cursors: { next: 'SYNTH_CURSOR_2' } } });
      if (pageIndex === 2) return jsonResponse({ orders: [sampleOrder], metadata: { cursors: {} } });
      return jsonResponse({ orders: [], metadata: { cursors: {} } });
    }
    return jsonResponse({ orderTransactions: [{ orderId: 'SYNTH_WIX_ORDER_001', payments: [{
      status: 'APPROVED', amount: { amount: '100.00' },
      regularPaymentDetails: {
        paymentMethodName: { siteLanguageName: 'Carte bancaire' },
        providerTransactionId: 'SHOULD_NOT_BE_STORED',
        creditCardDetails: { lastFourDigits: '4242', brand: 'Visa' }
      }
    }], refunds: [{ transactions: [{ refundStatus: 'SUCCEEDED', amount: { amount: '10.00' } }] }] }] });
  } });

  fixture.database.prepare(`INSERT INTO wix_orders
    (wix_order_id, created_at, updated_at, source_origin, source_import_id,
      payload_fingerprint, boxtal_shipping_cost_cents, synced_at)
    VALUES ('SYNTH_WIX_ORDER_001', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z',
      'csv', 'SYNTH_CSV_BATCH', 'csv-fingerprint', 850, '2026-12-01T10:00:00.000Z')`).run();
  fixture.database.prepare(`INSERT INTO wix_order_lines
    (line_id, wix_order_id, line_key, sku_id, sku, quantity, line_total_cents,
      source_origin, synced_at)
    VALUES ('SYNTH_CSV_LINE', 'SYNTH_WIX_ORDER_001', 'SYNTH_LINE_BOTTLE', 'OC_50',
      'OC_50', 1, 1800, 'csv', '2026-12-01T10:00:00.000Z')`).run();

  const first = await fixture.post();
  const firstBody = await first.json();
  assert.equal(first.status, 200);
  assert.equal(firstBody.processed_orders, 1);
  assert.equal(firstBody.has_more, true);
  assert.equal(requests[0].body.search.cursorPaging.limit, 100);
  assert.equal(requests[0].body.search.filter, undefined);
  assert.equal(requests[1].body.orderIds[0], 'SYNTH_WIX_ORDER_001');
  assert.equal(requests[1].headers.authorization, 'synthetic-api-key-never-log');

  let order = fixture.database.prepare('SELECT * FROM wix_orders').get();
  assert.equal(order.wix_order_id, 'SYNTH_WIX_ORDER_001');
  assert.equal(order.source_origin, 'api');
  assert.equal(order.total_cents, 10000);
  assert.equal(order.products_cents, 9600);
  assert.equal(order.paid_cents, 10000);
  assert.equal(order.refunded_cents, 1000);
  assert.equal(order.boxtal_shipping_cost_cents, 850);
  assert.equal(order.source_import_id, 'SYNTH_CSV_BATCH');
  assert.equal(order.customer_shipping_cents, 400);
  assert.equal(order.payment_method, 'Carte bancaire');
  assert.equal(order.customer_first_name, 'Cliente fictive');
  assert.equal(order.shipping_address_line1, '12 rue synthétique');
  assert.equal(order.shipping_postal_code, '69000');
  assert.equal(Object.hasOwn(order, 'email'), false);
  assert.equal(JSON.stringify(order).includes('SHOULD_NOT_BE_STORED'), false);
  assert.equal(JSON.stringify(order).includes('4242'), false);

  const lines = fixture.database.prepare('SELECT * FROM wix_order_lines ORDER BY line_key').all();
  assert.equal(lines.length, 4);
  assert.deepEqual(lines.filter((line) => line.mapping_status === 'mapped').map((line) => line.sku_id).sort(),
    ['CL_20', 'OC_50', 'VA_20', 'VA_20']);
  assert.equal(lines.filter((line) => line.line_key.startsWith('SYNTH_LINE_BOX:')).reduce((sum, line) => sum + line.line_total_cents, 0), 6000);

  const second = await fixture.post();
  const secondBody = await second.json();
  assert.equal(second.status, 200);
  assert.equal(secondBody.processed_orders, 1);
  assert.equal(secondBody.has_more, false);
  assert.equal(secondBody.sync_completed_at !== null, true);
  assert.equal(requests[2].body.search.cursorPaging.cursor, 'SYNTH_CURSOR_2');
  assert.equal(requests[2].body.search.filter, undefined);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS count FROM wix_orders').get().count, 1);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS count FROM wix_order_lines').get().count, 4);

  const third = await fixture.post();
  assert.equal(third.status, 200);
  const incremental = requests[4].body.search;
  assert.equal(incremental.filter.updatedDate.$gte, '2026-12-10T11:50:00.000Z');
  fixture.database.close();
});

test('Wix API failures are sanitized and do not advance the saved cursor', async () => {
  const fixture = await harness({ wixFetch: async () => {
    throw new Error('synthetic-api-key-never-log leaked in provider error');
  } });
  fixture.database.prepare(`INSERT INTO wix_sync_state
    (sync_name, cursor, updated_since) VALUES ('orders', 'SYNTH_CURSOR_ACTIVE', '2026-12-10T12:00:00.000Z')`).run();
  const response = await fixture.post();
  const body = await response.text();
  assert.equal(response.status, 503);
  assert.equal(body.includes('synthetic-api-key-never-log'), false);
  assert.equal(body.includes('provider error'), false);
  const state = fixture.database.prepare("SELECT * FROM wix_sync_state WHERE sync_name='orders'").get();
  assert.equal(state.cursor, 'SYNTH_CURSOR_ACTIVE');
  assert.equal(state.last_error_code, 'wix_sync_unavailable');
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS count FROM wix_orders').get().count, 0);
  fixture.database.close();
});

test('Wix sync rejects oversized saved cursors before making an external request', async () => {
  let calls = 0;
  const fixture = await harness({ wixFetch: async () => { calls += 1; return jsonResponse({}); } });
  const oversized = 'x'.repeat(16001);
  fixture.database.prepare(`INSERT INTO wix_sync_state
    (sync_name, cursor, updated_since) VALUES ('orders', ?, '2026-12-10T12:00:00.000Z')`).run(oversized);
  const response = await fixture.post();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, error: 'wix_cursor_invalid' });
  assert.equal(calls, 0);
  assert.equal(fixture.database.prepare("SELECT cursor FROM wix_sync_state WHERE sync_name='orders'").get().cursor, oversized);
  fixture.database.close();
});

test('Wix webhook inbox processing stays gated and admin-only', async () => {
  let calls = 0;
  const fetcher = async () => { calls += 1; return jsonResponse({}); };
  const closed = await harness({ wixFetch: fetcher });
  closed.database.prepare(`INSERT INTO wix_webhook_inbox
    (event_id, event_type, wix_order_id, payload_digest, received_at)
    VALUES ('SYNTH_EVENT_CLOSED', 'wix.ecom.v1.order_created', 'SYNTH_WIX_ORDER_001',
      'synthetic-digest', '2026-12-12T00:00:00.000Z')`).run();
  const deniedByGate = await closed.processInbox();
  assert.equal(deniedByGate.status, 503);
  assert.deepEqual(await deniedByGate.json(), { ok: false, error: 'wix_webhook_processing_disabled' });
  assert.equal(calls, 0);
  closed.env.WIX_WEBHOOK_PROCESS_ENABLED = 'true';
  const oversized = await closed.processInbox('x'.repeat(1025));
  assert.equal(oversized.status, 413);
  assert.deepEqual(await oversized.json(), { ok: false, error: 'wix_webhook_process_request_invalid' });

  const seller = await harness({ role: 'vendeur', processEnabled: true, wixFetch: fetcher });
  assert.equal((await seller.processInbox()).status, 403);
  assert.equal(calls, 0);
  closed.database.close(); seller.database.close();
});

test('Wix webhook inbox writes one canonical order and safely replays processed events', async () => {
  const requests = [];
  const fixture = await harness({ processEnabled: true, wixFetch: async (url, init) => {
    requests.push({ url: String(url), method: init.method, body: init.body, headers: init.headers });
    if (init.method === 'GET' && String(url).endsWith('/orders/SYNTH_WIX_ORDER_001')) {
      return jsonResponse({ order: sampleOrder });
    }
    if (String(url).endsWith('/payments/list-by-ids')) {
      return jsonResponse({ orderTransactions: [{ orderId: 'SYNTH_WIX_ORDER_001', payments: [{
        status: 'APPROVED', amount: { amount: '100.00' },
        regularPaymentDetails: { paymentMethodName: { siteLanguageName: 'Carte bancaire' } }
      }], refunds: [{ transactions: [{ refundStatus: 'SUCCEEDED', amount: { amount: '10.00' } }] }] }] });
    }
    throw new Error('unexpected synthetic Wix request');
  } });
  fixture.database.prepare(`INSERT INTO wix_webhook_inbox
    (event_id, event_type, wix_order_id, payload_digest, received_at)
    VALUES ('SYNTH_EVENT_PROCESS', 'wix.ecom.v1.order_updated', 'SYNTH_WIX_ORDER_001',
      'synthetic-digest', '2026-12-12T00:00:00.000Z')`).run();

  const first = await fixture.processInbox({ limit: 3 });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), {
    ok: true, claimed: 1, processed: 1, retried: 0, rejected: 0, remaining: 0
  });
  assert.deepEqual(requests.map(({ method, url }) => ({ method, path: new URL(url).pathname })), [
    { method: 'GET', path: '/ecom/v1/orders/SYNTH_WIX_ORDER_001' },
    { method: 'POST', path: '/ecom/v1/payments/list-by-ids' }
  ]);
  assert.equal(requests[0].body, undefined);
  assert.equal(requests[0].headers.authorization, 'synthetic-api-key-never-log');
  assert.equal(requests[1].body, JSON.stringify({ orderIds: ['SYNTH_WIX_ORDER_001'] }));
  const inbox = fixture.database.prepare('SELECT * FROM wix_webhook_inbox').get();
  assert.equal(inbox.state, 'processed');
  assert.equal(inbox.attempt_count, 1);
  assert.equal(inbox.last_error_code, '');
  const order = fixture.database.prepare('SELECT * FROM wix_orders').get();
  assert.equal(order.wix_order_id, 'SYNTH_WIX_ORDER_001');
  assert.equal(order.total_cents, 10000);
  assert.equal(order.refunded_cents, 1000);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS count FROM wix_order_lines').get().count, 4);
  const responseText = JSON.stringify(await (await fixture.processInbox()).json());
  assert.equal(responseText.includes('synthetic-api-key-never-log'), false);
  assert.equal(responseText.includes('private@example.invalid'), false);
  assert.equal(requests.length, 2);
  fixture.database.close();
});

test('Wix webhook inbox retries failures and resumes an expired processing lease', async () => {
  let succeed = false;
  let calls = 0;
  const fixture = await harness({ processEnabled: true, wixFetch: async (url, init) => {
    calls += 1;
    if (!succeed) throw new Error('synthetic-api-key-never-log leaked in provider error');
    if (init.method === 'GET' && String(url).endsWith('/orders/SYNTH_WIX_ORDER_001')) {
      return jsonResponse({ order: sampleOrder });
    }
    if (String(url).endsWith('/payments/list-by-ids')) return jsonResponse({ orderTransactions: [] });
    throw new Error('unexpected synthetic Wix request');
  } });
  fixture.database.prepare(`INSERT INTO wix_webhook_inbox
    (event_id, event_type, wix_order_id, payload_digest, received_at)
    VALUES ('SYNTH_EVENT_RETRY', 'wix.ecom.v1.order_updated', 'SYNTH_WIX_ORDER_001',
      'synthetic-digest', '2026-12-12T00:00:00.000Z')`).run();

  const failed = await fixture.processInbox();
  const failedBody = await failed.json();
  assert.deepEqual(failedBody, {
    ok: true, claimed: 1, processed: 0, retried: 1, rejected: 0, remaining: 1
  });
  let inbox = fixture.database.prepare('SELECT * FROM wix_webhook_inbox').get();
  assert.equal(inbox.state, 'retry');
  assert.equal(inbox.attempt_count, 1);
  assert.equal(inbox.last_error_code, 'wix_sync_unavailable');
  assert.equal(failed.status, 200);
  const safeFailure = JSON.stringify(failedBody);
  assert.equal(safeFailure.includes('synthetic-api-key-never-log'), false);

  fixture.database.prepare(`UPDATE wix_webhook_inbox SET state='processing', next_attempt_at=?
    WHERE event_id='SYNTH_EVENT_RETRY'`).run('2026-12-12T00:00:00.000Z');
  succeed = true;
  const resumed = await fixture.processInbox();
  assert.deepEqual(await resumed.json(), {
    ok: true, claimed: 1, processed: 1, retried: 0, rejected: 0, remaining: 0
  });
  inbox = fixture.database.prepare('SELECT * FROM wix_webhook_inbox').get();
  assert.equal(inbox.state, 'processed');
  assert.equal(inbox.attempt_count, 2);
  assert.equal(calls, 3);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS count FROM wix_orders').get().count, 1);
  fixture.database.close();
});

test('Wix webhook accepts only signed allowlisted events and stores metadata plus a digest', async () => {
  const fixture = await harness();
  const disabled = await handleRequest(new Request('https://worker.example/api/v3/integrations/wix/webhook', {
    method: 'POST', body: 'synthetic-only'
  }), fixture.env);
  assert.equal(disabled.status, 503);
  assert.equal((await disabled.json()).error, 'wix_webhook_disabled');
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS count FROM wix_webhook_inbox').get().count, 0);
  const keyPair = await crypto.subtle.generateKey({
    name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'
  }, true, ['sign', 'verify']);
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', keyPair.publicKey));
  const base64 = Buffer.from(spki).toString('base64');
  fixture.env.WIX_WEBHOOK_ENABLED = 'true';
  fixture.env.WIX_WEBHOOK_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----\n${base64}\n-----END PUBLIC KEY-----`;
  fixture.env.WIX_WEBHOOK_INSTANCE_ID = 'SYNTH_SITE_INSTANCE';

  const encode = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'RS256', typ: 'JWT' });
  const claims = encode({ iat: now, exp: now + 300, data: {
    eventType: 'wix.ecom.v1.order_created', instanceId: 'SYNTH_SITE_INSTANCE',
    data: JSON.stringify({ id: 'SYNTH_EVENT_001', entityFqdn: 'wix.ecom.v1.order', entityId: 'SYNTH_WIX_ORDER_001' })
  } });
  const signingInput = `${header}.${claims}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey,
    new TextEncoder().encode(signingInput));
  const jwt = `${signingInput}.${Buffer.from(signature).toString('base64url')}`;
  const webhook = (body) => handleRequest(new Request('https://worker.example/api/v3/integrations/wix/webhook', {
    method: 'POST', headers: { 'content-type': 'text/plain' }, body
  }), fixture.env);

  const accepted = await webhook(jwt);
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { ok: true, accepted: true, duplicate: false });
  const saved = fixture.database.prepare('SELECT * FROM wix_webhook_inbox').get();
  assert.equal(saved.event_id, 'SYNTH_EVENT_001');
  assert.equal(saved.event_type, 'wix.ecom.v1.order_created');
  assert.equal(saved.wix_order_id, 'SYNTH_WIX_ORDER_001');
  assert.match(saved.payload_digest, /^[a-f0-9]{64}$/);
  assert.equal(Object.keys(saved).includes('payload_json'), false);

  const duplicate = await webhook(jwt);
  assert.deepEqual(await duplicate.json(), { ok: true, accepted: false, duplicate: true });

  const mismatchedClaims = encode({ iat: now, exp: now + 300, data: {
    eventType: 'wix.ecom.v1.order_created', instanceId: 'SYNTH_SITE_INSTANCE',
    data: JSON.stringify({ id: 'SYNTH_EVENT_WRONG_ENTITY', entityFqdn: 'wix.ecom.v1.order_transactions', entityId: 'SYNTH_WIX_ORDER_001' })
  } });
  const mismatchedInput = `${header}.${mismatchedClaims}`;
  const mismatchedSignature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey,
    new TextEncoder().encode(mismatchedInput));
  const mismatched = await webhook(`${mismatchedInput}.${Buffer.from(mismatchedSignature).toString('base64url')}`);
  assert.equal(mismatched.status, 401);
  assert.deepEqual(await mismatched.json(), { ok: false, error: 'event_data_invalid' });

  const jwtParts = jwt.split('.');
  jwtParts[2] = `${jwtParts[2][0] === 'A' ? 'B' : 'A'}${jwtParts[2].slice(1)}`;
  const invalid = await webhook(jwtParts.join('.'));
  assert.equal(invalid.status, 401);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS count FROM wix_webhook_inbox').get().count, 1);
  fixture.database.close();
});
