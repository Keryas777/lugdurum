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
  return { prepare: (sql) => prepared(sql) };
}

async function signedToken(role) {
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

async function fixture({ role = 'admin', environment = 'development', schema = true } = {}) {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(goalsSql);
  if (schema) database.exec(wixSql);
  database.prepare(`INSERT INTO utilisateurs
    (user_id, role, actif, _source_row_number, _source_values_json, _source_import_id, _revision)
    VALUES (?, ?, 'TRUE', 0, '{}', 'synthetic-fixture', 1)`)
    .run(`SYNTH_${role.toUpperCase()}`, role);
  if (schema) {
    database.prepare(`INSERT INTO wix_sync_state
      (sync_name,cursor,updated_since,last_success_at,last_attempt_at,last_error_code,pages_completed,orders_seen)
      VALUES ('orders','OPAQUE_PRIVATE_CURSOR','2026-12-01T00:00:00Z','2026-12-12T10:00:00Z',
        '2026-12-12T10:01:00Z','wix_sync_unavailable',3,41)`).run();
    database.prepare(`INSERT INTO wix_webhook_inbox
      (event_id,event_type,wix_order_id,payload_digest,received_at,state,attempt_count,last_error_code)
      VALUES ('PRIVATE_EVENT_778','wix.ecom.v1.order_updated','PRIVATE_ORDER_994','PRIVATE_DIGEST',
        '2026-12-12T10:02:00Z','retry',2,'wix_sync_unavailable')`).run();
    database.prepare(`INSERT INTO wix_import_batches
      (import_id,source_file,source_fingerprint,row_count,batch_count,created_at,state)
      VALUES ('WIXCSV_SYNTH','private-file.csv','PRIVATE_FINGERPRINT',12,2,
        '2026-12-12T10:03:00Z','pending')`).run();
    database.prepare(`INSERT INTO wix_import_batch_receipts
      (import_id,batch_index,payload_fingerprint,order_count,created_at)
      VALUES ('WIXCSV_SYNTH',0,'PRIVATE_BATCH_FINGERPRINT',6,'2026-12-12T10:04:00Z')`).run();
    database.prepare(`INSERT INTO wix_orders
      (wix_order_id,created_at,updated_at,source_origin,payload_fingerprint,synced_at,customer_first_name)
      VALUES ('PRIVATE_ORDER_994','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z','csv',
        'PRIVATE_ORDER_FINGERPRINT','2026-12-01T00:00:00Z','Nom privé')`).run();
  }
  const token = await signedToken(role);
  const env = { DB: d1For(database), AUTH_SECRET: secret, ENVIRONMENT: environment };
  const get = () => handleRequest(new Request('https://worker.example/api/v3/admin/wix/sync-status', {
    headers: { authorization: `Bearer ${token}` }
  }), env);
  return { database, get };
}

test('diagnostic Wix admin restitue des agrégats sans curseur, commandes ni données personnelles', async () => {
  const f = await fixture();
  const response = await f.get();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body, {
    ok: true, environment: 'development', schema_ready: true,
    gates: { sync: false, csv_import: false, webhook: false, webhook_process: false },
    sync: {
      last_success_at: '2026-12-12T10:00:00Z', last_attempt_at: '2026-12-12T10:01:00Z',
      updated_since: '2026-12-01T00:00:00Z', cursor_present: true,
      last_error_code: 'wix_sync_unavailable', pages_completed: 3, orders_seen: 41
    },
    webhook_inbox: { pending: 0, processing: 0, processed: 0, retry: 1, rejected: 0,
      attempts: 2, next_due_at: '2026-12-12T10:02:00Z' },
    imports: { state: 'pending', source_row_count: 12, batch_count: 2, received_batches: 1,
      created_at: '2026-12-12T10:03:00Z', completed_at: null },
    orders: { order_count: 1, lines_to_review: 0 }
  });
  const rendered = JSON.stringify(body);
  for (const privateValue of ['PRIVATE_EVENT_778', 'PRIVATE_ORDER_994', 'PRIVATE_DIGEST',
    'PRIVATE_FINGERPRINT', 'OPAQUE_PRIVATE_CURSOR', 'Nom privé', 'private-file.csv']) {
    assert.equal(rendered.includes(privateValue), false, `diagnostic must not expose ${privateValue}`);
  }
  f.database.close();
});

test('diagnostic Wix refuse les vendeurs, échoue fermé hors development et signale le schéma absent', async () => {
  const seller = await fixture({ role: 'vendeur' });
  assert.equal((await seller.get()).status, 403);
  seller.database.close();

  const production = await fixture({ environment: 'production' });
  assert.equal((await production.get()).status, 503);
  production.database.close();

  const missing = await fixture({ schema: false });
  const response = await missing.get();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.schema_ready, false);
  assert.equal(body.sync, null);
  missing.database.close();
});
