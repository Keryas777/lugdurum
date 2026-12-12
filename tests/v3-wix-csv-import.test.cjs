const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const vm = require('node:vm');
const { createHash, webcrypto } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { canonicalizeCsv, parseCents, parseCsv, suggestMapping, splitBatches, applyPlan } = require('../ops/prepare-v3-wix-csv.cjs');
const { handleRequest } = require('../worker/index.mjs');

const root = path.resolve(__dirname, '..');
const browserCoreSource = fs.readFileSync(path.join(root, 'docs/lugdurum-wix-csv-core.js'), 'utf8');
const schemaSql = fs.readFileSync(path.join(root, 'db/migrations/0001_v3_schema.sql'), 'utf8');
const goalSql = fs.readFileSync(path.join(root, 'db/migrations/0002_collective_goals.sql'), 'utf8');
const wixSql = fs.readFileSync(path.join(root, 'db/migrations/0009_wix_orders_and_current_goal.sql'), 'utf8');
const authSecret = 'synthetic-csv-import-secret';
const sourceCsv = [
  'Order ID;Order Number;Date Created;Order Status;Payment Status;Currency;Order Total;Amount Paid;Refunded Amount;Products Total;Shipping Total;Boxtal Cost;Discount;Tax;Payment Method;Customer First Name;Customer Last Name;Shipping Address Line 1;Shipping Address Line 2;Shipping Postal Code;Shipping City;Shipping Country;Line Item ID;SKU;Product Name;Product Options;Quantity;Line Total',
  'SYNTH_ORDER_A;A-100;2026-12-01;APPROVED;PAID;EUR;120,00;120,00;0,00;110,00;10,00;8,50;0,00;0,00;Carte;CLIENTE FICTIVE;DEMO;1 rue synthétique;Bâtiment A;69000;Lyon;FR;SYNTH_LINE_1;VA_20;Vanille 20 cL;vanille;1;40,00',
  'SYNTH_ORDER_A;A-100;2026-12-01;APPROVED;PAID;EUR;120,00;120,00;0,00;110,00;10,00;8,50;0,00;0,00;Carte;CLIENTE FICTIVE;DEMO;1 rue synthétique;Bâtiment A;69000;Lyon;FR;SYNTH_LINE_2;OC_50;Orange cannelle 50 cL;;2;70,00'
].join('\n');

async function signedToken(role = 'admin') {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const claims = encode({ aud: 'lugdurum-v3', sub: 'SYNTH_' + role.toUpperCase(), role,
    exp: Math.floor(Date.now() / 1000) + 3600 });
  const content = header + '.' + claims;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(authSecret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(content));
  return content + '.' + Buffer.from(signature).toString('base64url');
}

async function harness({ enabled = true, role = 'admin', environment = 'development', beforeFirstBatch = null } = {}) {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql); database.exec(goalSql); database.exec(wixSql);
  database.prepare(`INSERT INTO utilisateurs
    (user_id,role,actif,_source_row_number,_source_values_json,_source_import_id,_revision)
    VALUES (?,?,'TRUE',0,'{}','fixture',1)`).run('SYNTH_' + role.toUpperCase(), role);
  database.prepare(`INSERT INTO catalogue
    (sku_id,parfum_code,parfum_nom,format_cl,_source_row_number,_source_values_json,_source_import_id)
    VALUES ('VA_20','VA','Vanille','20',0,'{}','fixture'),
      ('OC_50','OC','Orange cannelle','50',0,'{}','fixture')`).run();
  let queryCount = 0;
  const prepared = (sql, args = []) => ({
    sql, args, bind(...values) { this.args = values; return this; },
    first() { queryCount += 1; return database.prepare(this.sql).get(...this.args) || null; },
    all() { queryCount += 1; return { results: database.prepare(this.sql).all(...this.args) }; },
    run() { queryCount += 1; return database.prepare(this.sql).run(...this.args); }
  });
  let firstBatch = true;
  const DB = {
    prepare: (sql) => prepared(sql),
    async batch(statements) {
      queryCount += 1;
      if (firstBatch && beforeFirstBatch) { firstBatch = false; beforeFirstBatch(database); }
      database.exec('BEGIN');
      try {
        // D1 submits a batch as one Worker invocation query. Executing the
        // prepared statements in this SQLite harness must not count them as
        // separate calls to the D1 binding.
        const result = statements.map((statement) => database.prepare(statement.sql).run(...statement.args));
        database.exec('COMMIT'); return result;
      } catch (error) { database.exec('ROLLBACK'); throw error; }
    }
  };
  const env = { DB, AUTH_SECRET: authSecret, ENVIRONMENT: environment,
    WIX_CSV_IMPORT_ENABLED: enabled ? 'true' : 'false' };
  const token = await signedToken(role);
  const post = (payload) => handleRequest(new Request('https://worker.example/api/v3/admin/wix/import', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  }), env);
  const get = (url) => handleRequest(new Request(url, { headers: { authorization: 'Bearer ' + token } }), env);
  return { database, env, post, get, resetQueryCount: () => { queryCount = 0; }, getQueryCount: () => queryCount };
}

function payload(plan, batchIndex = 0, batchCount = 1, orders = plan.orders) {
  return { import_id: plan.import_id, source_fingerprint: plan.source_fingerprint,
    source_file: plan.source_file, source_row_count: plan.source_row_count,
    batch_index: batchIndex, batch_count: batchCount, orders };
}

test('CSV reader handles BOM, quoted delimiters, escaped quotes, and rejects malformed rows', () => {
  const parsed = parseCsv('\uFEFFOrder ID;Product Name\r\nSYNTH;"Rhum; \"\"démo\"\""');
  assert.deepEqual(parsed.headers, ['Order ID', 'Product Name']);
  assert.deepEqual(parsed.rows, [['SYNTH', 'Rhum; "démo"']]);
  assert.throws(() => parseCsv('Order ID;Product\nSYNTH;"unfinished'), /csv_quote_unclosed/);
  assert.throws(() => parseCsv('Order ID;Product\nSYNTH;one;extra'), /csv_row_width_invalid/);
});

test('CSV amounts use integer cents for French and international separators', () => {
  assert.equal(parseCents('1 234,50 €', true), 123450);
  assert.equal(parseCents('1,234.56', true), 123456);
  assert.equal(parseCents('(12.34)', false), -1234);
  assert.equal(parseCents('', false), null);
});

test('CSV core browser/Node builds produce the same privacy-safe plan and hash', async () => {
  const browserContext = { crypto: webcrypto, TextEncoder };
  vm.runInNewContext(browserCoreSource, browserContext, { filename: 'docs/lugdurum-wix-csv-core.js' });
  const browserCore = browserContext.LugdurumWixCsvCore;
  assert.ok(browserCore);
  const nodePlan = await canonicalizeCsv({ text: sourceCsv });
  const bytes = new TextEncoder().encode(sourceCsv);
  const browserPlan = await browserCore.canonicalizeCsv({ text: sourceCsv, sourceBytes: bytes });
  assert.equal(browserPlan.source_fingerprint, nodePlan.source_fingerprint);
  assert.deepEqual(JSON.parse(JSON.stringify(browserPlan)), JSON.parse(JSON.stringify(nodePlan)));
  assert.equal(await browserCore.sha256Hex(JSON.stringify(browserPlan.orders)),
    createHash('sha256').update(JSON.stringify(nodePlan.orders)).digest('hex'));
  assert.doesNotMatch(JSON.stringify(browserPlan.summary), /CLIENTE FICTIVE|1 rue synthétique/);
});

test('CSV mapping proposes known headers and accepts a local manual column selection', async () => {
  const headers = parseCsv(sourceCsv).headers;
  const suggested = suggestMapping(headers);
  assert.equal(headers[suggested.orderId], 'Order ID');
  assert.equal(headers[suggested.boxtalCost], 'Boxtal Cost');

  const renamed = sourceCsv.replace('Order ID;', 'External Wix key;');
  const unknownHeaders = parseCsv(renamed).headers;
  assert.equal(suggestMapping(unknownHeaders).orderId, -1);
  const plan = await canonicalizeCsv({ text: renamed, mappingOverride: { orderId: 0 } });
  assert.equal(plan.orders[0].wix_order_id, 'SYNTH_ORDER_A');
  assert.equal(plan.summary.line_count, 2);
  assert.throws(() => suggestMapping(headers, { orderId: -2 }), /mapping_header_missing_orderId/);
});

test('CSV preserves an independent Wix SKU and normalizes signed partial-refund amounts', async () => {
  const text = [
    'Order ID;Date Created;Payment Status;Order Total;Amount Paid;Refunded Amount;SKU;SKU Wix;Product Name;Quantity;Line Total',
    'SYNTH_WIX_SKU;2026-12-10;Partially refunded;120,00;-120,00;-20,00;VA_20;WIX-VA-20;Vanille;1;100,00'
  ].join('\n');
  const plan = await canonicalizeCsv({ text });
  const order = plan.orders[0];
  assert.equal(order.paid_cents, 12000);
  assert.equal(order.refunded_cents, 2000);
  assert.equal(plan.summary.net_paid_cents, 10000);
  assert.equal(order.lines[0].sku, 'VA_20');
  assert.equal(order.lines[0].wix_sku, 'WIX-VA-20');
});

test('CSV derives full refunds and blocks partial refunds without an explicit amount', async () => {
  const heading = 'Order ID;Date Created;Payment Status;Order Total;SKU;Product Name;Quantity;Line Total';
  const full = await canonicalizeCsv({ text: [
    heading,
    'SYNTH_FULL_REFUND;2026-12-10;Refunded;42,00;VA_20;Vanille;1;42,00'
  ].join('\n') });
  assert.equal(full.orders[0].paid_cents, 4200);
  assert.equal(full.orders[0].refunded_cents, 4200);
  assert.equal(full.summary.net_paid_cents, 0);

  await assert.rejects(() => canonicalizeCsv({ text: [
    'Order ID;Date Created;Payment Status;Order Total;SKU;Product Name;Quantity;Line Total',
    'SYNTH_PARTIAL_REFUND;2026-12-10;Partially refunded;42,00;VA_20;Vanille;1;42,00'
  ].join('\n') }), /refund_amount_required/);
});

test('CSV preflight refuses data the Worker would reject before any upload', async () => {
  await assert.rejects(() => canonicalizeCsv({ text: sourceCsv.replace('SYNTH_LINE_1', 'line id invalide') }), (error) => {
    assert.equal(error.message, 'csv_rows_invalid');
    assert.ok(error.invalidRows.some((row) => row.code === 'line_id_invalid'));
    return true;
  });
  await assert.rejects(() => canonicalizeCsv({ text: sourceCsv.replace('SYNTH_LINE_1', 'L'.repeat(121)) }), (error) => {
    assert.equal(error.message, 'csv_rows_invalid');
    assert.ok(error.invalidRows.some((row) => row.code === 'line_id_invalid'));
    return true;
  });
  const heading = sourceCsv.split('\n')[0];
  const template = sourceCsv.split('\n')[1];
  const tooManyLines = [heading, ...Array.from({ length: 101 }, (_, index) =>
    template.replaceAll('SYNTH_ORDER_A', 'SYNTH_TOO_MANY_LINES').replace('SYNTH_LINE_1', `LINE_${index}`))].join('\n');
  await assert.rejects(() => canonicalizeCsv({ text: tooManyLines }), /order_line_limit/);
  await assert.rejects(() => canonicalizeCsv({ text: sourceCsv.replaceAll(';EUR;', ';EURO;') }), /currency_invalid/);
  await assert.rejects(() => canonicalizeCsv({ text: sourceCsv.replaceAll(';8,50;', ';-8,50;') }), (error) => {
    assert.equal(error.message, 'csv_rows_invalid');
    assert.ok(error.invalidRows.some((row) => row.code === 'amount_negative'));
    return true;
  });
  await assert.rejects(() => canonicalizeCsv({ text: sourceCsv.replace('SYNTH_LINE_2', 'SYNTH_LINE_1') }), (error) => {
    assert.equal(error.message, 'csv_rows_invalid');
    assert.ok(error.invalidRows.some((row) => row.code === 'line_id_duplicate'));
    return true;
  });
});

test('canonicalization groups line rows into one Wix order and preserves only authorized fields', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv, fileName: '../../synthetic-wix.csv' });
  assert.equal(plan.summary.order_count, 1);
  assert.equal(plan.summary.line_count, 2);
  assert.equal(plan.orders[0].wix_order_id, 'SYNTH_ORDER_A');
  assert.equal(plan.orders[0].total_cents, 12000);
  assert.equal(plan.orders[0].paid_cents, 12000);
  assert.equal(plan.orders[0].customer_shipping_cents, 1000);
  assert.equal(plan.orders[0].boxtal_shipping_cost_cents, 850);
  assert.equal(plan.orders[0].products_cents, 11000);
  assert.equal(plan.orders[0].lines[0].line_key, 'SYNTH_LINE_1');
  assert.match(plan.source_file, /^wix-export-[a-f0-9]{12}\.csv$/);
  assert.doesNotMatch(JSON.stringify(plan), /email|telephone|CLIENTE FICTIVE/);
  assert.equal(splitBatches(plan.orders).length, 1);
});

test('CSV preflight prints an aggregate only and never echoes customer information', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lugdurum-wix-csv-'));
  const file = path.join(temp, 'fixture.csv');
  fs.writeFileSync(file, sourceCsv);
  try {
    const child = spawnSync(process.execPath, [path.join(root, 'ops/prepare-v3-wix-csv.cjs'), '--file', file], { encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stdout, /"dry_run":true/);
    assert.match(child.stdout, /"order_count":1/);
    assert.doesNotMatch(child.stdout, /CLIENTE FICTIVE|1 rue synthétique|SYNTH_LINE_1/);
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

test('Wix CSV D1 route stays closed by default and before migration 0009', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv });
  const closed = await harness({ enabled: false });
  const denied = await closed.post(payload(plan));
  assert.equal(denied.status, 503);
  assert.deepEqual(await denied.json(), { ok: false, error: 'wix_csv_import_disabled' });
  assert.equal(closed.database.prepare('SELECT COUNT(*) AS n FROM wix_orders').get().n, 0);
  closed.database.close();

  const production = await harness({ enabled: true, environment: 'production' });
  assert.equal((await production.post(payload(plan))).status, 503);
  production.database.close();

  const seller = await harness({ enabled: true, role: 'vendeur' });
  assert.equal((await seller.post(payload(plan))).status, 403);
  assert.equal((await seller.get('https://worker.example/api/v3/admin/wix/import-status?import_id=' + plan.import_id)).status, 403);
  assert.equal(seller.database.prepare('SELECT COUNT(*) AS n FROM wix_orders').get().n, 0);
  seller.database.close();
});

test('CSV import accepts only a privacy-safe filename derived from the source fingerprint', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv });
  const fixture = await harness();
  const invalid = payload(plan);
  invalid.source_file = 'customer-export.csv';
  const response = await fixture.post(invalid);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { ok: false, error: 'wix_csv_import_batch_invalid' });
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_import_batches').get().n, 0);
  fixture.database.close();
});

test('Wix CSV import is idempotent, maps exact SKUs, retains Boxtal, and completes a receipt', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv });
  const fixture = await harness();
  const before = await fixture.get('https://worker.example/api/v3/admin/wix/import-status?import_id=' + plan.import_id);
  assert.equal(before.status, 404);
  const first = await fixture.post(payload(plan));
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), {
    ok: true, duplicate: false, import_id: plan.import_id, batch_index: 0,
    received_batches: 1, batch_count: 1, completed: true,
    processed_orders: 1, preserved_api_orders: 0, mapped_lines: 2
  });
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_orders').get().n, 1);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_order_lines').get().n, 2);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_orders WHERE total_cents=12000 AND paid_cents=12000 AND boxtal_shipping_cost_cents=850 AND source_origin=\'csv\'').get().n, 1);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_order_lines WHERE mapping_status=\'mapped\'').get().n, 2);
  const replay = await fixture.post(payload(plan));
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).duplicate, true);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_orders').get().n, 1);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_import_batch_receipts').get().n, 1);
  const statusResponse = await fixture.get('https://worker.example/api/v3/admin/wix/import-status?import_id=' + plan.import_id);
  assert.equal(statusResponse.status, 200);
  const status = await statusResponse.json();
  assert.equal(status.import.state, 'completed');
  assert.equal(status.import.received_batches, 1);
  assert.equal(status.import.receipts[0].batch_index, 0);
  assert.equal(status.import.receipts[0].payload_fingerprint,
    createHash('sha256').update(JSON.stringify(plan.orders)).digest('hex'));
  assert.doesNotMatch(JSON.stringify(status), /CLIENTE FICTIVE|1 rue synthétique/);
  const summaryResponse = await fixture.get('https://worker.example/api/v3/wix-sales/summary?year=2026');
  assert.equal(summaryResponse.status, 200);
  const summary = await summaryResponse.json();
  assert.equal(summary.summary.order_count, 1);
  assert.equal(summary.summary.net_paid_cents, 12000);
  assert.equal(summary.summary.item_quantity, 3);
  assert.equal(summary.summary.boxtal_shipping_cost_cents, 850);
  assert.equal(summary.products.length, 2);
  fixture.database.close();
});

test('CSV resume checks saved batch fingerprints and skips already completed batches', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv });
  const batches = splitBatches(plan.orders);
  const fingerprint = createHash('sha256').update(JSON.stringify(batches[0])).digest('hex');
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (input, init) => {
    calls.push({ url: String(input), method: init?.method || 'GET' });
    return new Response(JSON.stringify({ ok: true, import: {
      import_id: plan.import_id, source_fingerprint: plan.source_fingerprint,
      row_count: plan.source_row_count, batch_count: 1,
      receipts: [{ batch_index: 0, order_count: batches[0].length, payload_fingerprint: fingerprint }]
    } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const result = await applyPlan(plan, 'synthetic-admin-token');
    assert.deepEqual(result, { batch_count: 1, resumed_batches: 1 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'GET');
  } finally { global.fetch = originalFetch; }
});

test('CSV resume refuses a receipt from a different payload', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv });
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (_input, init) => {
    calls.push(init?.method || 'GET');
    return new Response(JSON.stringify({ ok: true, import: {
      import_id: plan.import_id, source_fingerprint: plan.source_fingerprint,
      row_count: plan.source_row_count, batch_count: 1,
      receipts: [{ batch_index: 0, order_count: 1, payload_fingerprint: '0'.repeat(64) }]
    } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    await assert.rejects(() => applyPlan(plan, 'synthetic-admin-token'), /wix_csv_import_conflict/);
    assert.deepEqual(calls, ['GET']);
  } finally { global.fetch = originalFetch; }
});

test('Wix CSV batches resume idempotently and never overwrite an API-owned order', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv });
  const other = { ...plan.orders[0], wix_order_id: 'SYNTH_ORDER_B', numero_commande: 'B-200' };
  const fixture = await harness();
  const firstBatch = payload(plan, 0, 2, [plan.orders[0]]);
  const secondBatch = payload(plan, 1, 2, [other]);
  assert.equal((await fixture.post(firstBatch)).status, 200);
  const replay = await fixture.post(firstBatch);
  assert.equal((await replay.json()).duplicate, true);
  const second = await fixture.post(secondBatch);
  assert.equal((await second.json()).completed, true);
  assert.equal(fixture.database.prepare('SELECT state FROM wix_import_batches WHERE import_id=?').get(plan.import_id).state, 'completed');
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_orders').get().n, 2);

  fixture.database.prepare("UPDATE wix_orders SET source_origin='api', total_cents=9999, boxtal_shipping_cost_cents=NULL WHERE wix_order_id='SYNTH_ORDER_A'").run();
  fixture.database.prepare("UPDATE wix_order_lines SET source_origin='api' WHERE wix_order_id='SYNTH_ORDER_A'").run();
  const changedText = sourceCsv + '\n';
  const nextPlan = await canonicalizeCsv({ text: changedText });
  const newer = { ...nextPlan.orders[0], total_cents: 13000, boxtal_shipping_cost_cents: 850 };
  const protectedResult = await fixture.post(payload(nextPlan, 0, 1, [newer]));
  assert.equal(protectedResult.status, 200);
  assert.equal((await protectedResult.json()).preserved_api_orders, 1);
  const saved = fixture.database.prepare("SELECT source_origin,total_cents,boxtal_shipping_cost_cents FROM wix_orders WHERE wix_order_id='SYNTH_ORDER_A'").get();
  assert.deepEqual({ ...saved }, { source_origin: 'api', total_cents: 9999, boxtal_shipping_cost_cents: 850 });
  fixture.database.close();
});

test('a 25-order import batch stays within the D1 Free per-invocation query allowance', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv });
  const orders = Array.from({ length: 25 }, (_, index) => ({
    ...plan.orders[0], wix_order_id: 'SYNTH_BULK_' + index, numero_commande: 'BULK-' + index,
    lines: plan.orders[0].lines.map((line, lineIndex) => ({ ...line, line_key: 'SYNTH_BULK_LINE_' + index + '_' + lineIndex }))
  }));
  const fixture = await harness();
  fixture.resetQueryCount();
  const result = await fixture.post(payload(plan, 0, 1, orders));
  assert.equal(result.status, 200);
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_orders').get().n, 25);
  assert.ok(fixture.getQueryCount() < 50, 'expected fewer than 50 D1 API calls in the Worker invocation');
  fixture.database.close();
});

test('CSV/API race cannot replace an API order or delete its lines', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv });
  const fixture = await harness({ beforeFirstBatch(database) {
    database.prepare(`INSERT INTO wix_orders
      (wix_order_id,created_at,updated_at,total_cents,paid_cents,source_origin,payload_fingerprint,synced_at)
      VALUES (?, '2026-12-02T10:00:00.000Z','2026-12-02T10:00:00.000Z',9999,9999,'api','api-fingerprint','api-time')`)
      .run('SYNTH_ORDER_A');
    database.prepare(`INSERT INTO wix_order_lines
      (line_id,wix_order_id,line_key,sku_id,sku,quantity,line_total_cents,source_origin,synced_at)
      VALUES ('SYNTH_API_LINE','SYNTH_ORDER_A','SYNTH_API_LINE','OC_50','OC_50',1,9999,'api','api-time')`).run();
  } });
  const response = await fixture.post(payload(plan));
  assert.equal(response.status, 200);
  const order = fixture.database.prepare("SELECT source_origin,total_cents FROM wix_orders WHERE wix_order_id='SYNTH_ORDER_A'").get();
  assert.deepEqual({ ...order }, { source_origin: 'api', total_cents: 9999 });
  const line = fixture.database.prepare("SELECT line_key,source_origin,line_total_cents FROM wix_order_lines WHERE wix_order_id='SYNTH_ORDER_A'").get();
  assert.deepEqual({ ...line }, { line_key: 'SYNTH_API_LINE', source_origin: 'api', line_total_cents: 9999 });
  fixture.database.close();
});

test('same Wix import id with changed batch content is rejected instead of double-counted', async () => {
  const plan = await canonicalizeCsv({ text: sourceCsv });
  const fixture = await harness();
  assert.equal((await fixture.post(payload(plan))).status, 200);
  const altered = JSON.parse(JSON.stringify(payload(plan)));
  altered.orders[0].total_cents += 1;
  const conflict = await fixture.post(altered);
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { ok: false, error: 'wix_csv_import_conflict' });
  assert.equal(fixture.database.prepare('SELECT COUNT(*) AS n FROM wix_orders').get().n, 1);
  fixture.database.close();
});
