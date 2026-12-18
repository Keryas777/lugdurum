const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { prepareImport } = require('../ops/prepare-v3-import.cjs');
const { createBatchFingerprint } = require('../ops/apply-v3-import.cjs');
const { handleRequest } = require('../worker/index.mjs');

const root = path.resolve(__dirname, '..');
const schemaSql = fs.readFileSync(path.join(root, 'db/migrations/0001_v3_schema.sql'), 'utf8');
const collectiveGoalsSql = fs.readFileSync(path.join(root, 'db/migrations/0002_collective_goals.sql'), 'utf8');
const authCredentialsSql = fs.readFileSync(path.join(root, 'db/migrations/0003_auth_credentials.sql'), 'utf8');
const sumupPaymentAttemptsSql = fs.readFileSync(path.join(root, 'db/migrations/0004_sumup_payment_attempts.sql'), 'utf8');
const sumupPaymentCancellationsSql = fs.readFileSync(path.join(root, 'db/migrations/0005_sumup_partial_cancellations.sql'), 'utf8');
const importBatchSql = fs.readFileSync(path.join(root, 'db/migrations/0006_v3_import_batch_receipts.sql'), 'utf8');
const importRollbackSql = fs.readFileSync(path.join(root, 'db/migrations/0007_v3_import_rollback_receipts.sql'), 'utf8');
const wixOrdersSql = fs.readFileSync(path.join(root, 'db/migrations/0009_wix_orders_and_current_goal.sql'), 'utf8');
const adminDataSql = fs.readFileSync(path.join(root, 'db/migrations/0010_admin_data_audit.sql'), 'utf8');

function d1For(database) {
  const prepared = (sql, args = []) => ({
    sql,
    args,
    bind(...values) { this.args = values; return this; },
    first() { return database.prepare(this.sql).get(...this.args) || null; },
    all() { return { results: database.prepare(this.sql).all(...this.args) }; },
    run() {
      const result = database.prepare(this.sql).run(...this.args);
      return { meta: { changes: Number(result.changes || 0), last_row_id: Number(result.lastInsertRowid || 0) } };
    }
  });
  const adapter = {
    prepare: (sql) => prepared(sql),
    async batch(statements) {
      database.exec('BEGIN');
      try {
        const results = statements.map((statement) => statement.run());
        database.exec('COMMIT');
        return results;
      } catch (error) {
        adapter.lastBatchError = String(error?.message || error);
        adapter.lastBatchSql = statements.map((statement) => statement.sql);
        database.exec('ROLLBACK');
        throw error;
      }
    }
  };
  return adapter;
}

function encodeBase64Url(value) {
  return Buffer.from(value).toString('base64url');
}

async function signedToken(secret, claims) {
  const header = encodeBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = encodeBase64Url(JSON.stringify(claims));
  const message = `${header}.${payload}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return `${message}.${Buffer.from(signature).toString('base64url')}`;
}

async function saleHarness({ enabled = true, businessWritesEnabled = false, clientsWriteEnabled = false, proOrdersWriteEnabled = false, productionWriteEnabled = false, paymentAttemptsEnabled = false,
  paymentCancellationsEnabled = false, sumupVerificationEnabled = false, sumupConfigured = false, sumupFetch } = {}) {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(collectiveGoalsSql);
  database.exec(adminDataSql);
  database.exec(authCredentialsSql);
  database.exec(sumupPaymentAttemptsSql);
  database.exec(sumupPaymentCancellationsSql);
  const fixture = JSON.parse(require('node:child_process').execFileSync(process.execPath,
    [path.join(__dirname, 'fixtures/lugdurum-v3-synthetic-export.cjs')], { encoding: 'utf8' }));
  const plan = prepareImport({ input: fixture, importId: 'fixture:worker-test' });
  for (const statement of plan.batches.flat()) database.exec(statement);
  const secret = 'worker-test-secret';
  const token = await signedToken(secret, {
    aud: 'lugdurum-v3', sub: 'TEST_USER_JEROME', role: 'vendeur',
    exp: Math.floor(Date.now() / 1000) + 3600
  });
  const DB = d1For(database);
  const env = { DB, AUTH_SECRET: secret, ENVIRONMENT: 'development', SALES_WRITE_ENABLED: enabled ? 'true' : 'false',
    BUSINESS_WRITE_ENABLED: businessWritesEnabled ? 'true' : 'false',
    CLIENTS_WRITE_ENABLED: clientsWriteEnabled ? 'true' : 'false',
    PRO_ORDERS_WRITE_ENABLED: proOrdersWriteEnabled ? 'true' : 'false',
    PRODUCTION_WRITE_ENABLED: productionWriteEnabled ? 'true' : 'false',
    PAYMENT_ATTEMPTS_WRITE_ENABLED: paymentAttemptsEnabled ? 'true' : 'false',
    PAYMENT_CANCELLATIONS_WRITE_ENABLED: paymentCancellationsEnabled ? 'true' : 'false',
    SUMUP_VERIFICATION_ENABLED: sumupVerificationEnabled ? 'true' : 'false',
    ...(sumupConfigured ? { SUMUP_API_KEY: 'sumup-test-api-key', SUMUP_MERCHANT_CODE: 'TESTMERCHANT' } : {}),
    ...(sumupFetch ? { SUMUP_FETCH: sumupFetch } : {}) };
  const transaction = {
    transaction_id: 'TEST_TX_V3_002', date_heure: '2026-12-05T11:00:00+01:00',
    mission_id: 'TEST_EVENT_20261205', stock_mission_id: 'TEST_STOCK_20261205',
    journee_id: 'TEST_DAY_20261205', user_id: 'TEST_USER_JEROME',
    mode_paiement: 'ESP', paiement_provider: '', paiement_statut: 'PAYE',
    total_catalogue_ttc: 18, total_catalogue_ht: 18, total_tva: 0,
    total_encaisse_ttc: 18, remise_totale: 0, statut: 'validee', source: 'WEBAPP_ESPECES'
  };
  const lines = [{
    ligne_id: 'TEST_TX_V3_002_L01', transaction_id: transaction.transaction_id,
    mission_id: transaction.mission_id, stock_mission_id: transaction.stock_mission_id,
    journee_id: transaction.journee_id, sku_id: 'TEST_SKU_OC_50', quantite: 1,
    prix_unitaire_ttc: 18, prix_unitaire_ht: 18, total_catalogue_ligne_ttc: 18,
    total_catalogue_ligne_ht: 18, parfum_code: 'TEST_OC', parfum_nom: 'Orange cannelle — fixture',
    format_cl: 50, statut: 'valide', source: 'WEBAPP_ESPECES', note: 'Ligne test fixture'
  }];
  const request = (body, pathname = '/api/v3/sync/sales') => new Request(`https://dev.example${pathname}`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const post = (body, pathname = '/api/v3/sync/sales') => handleRequest(request(body, pathname), env);
  const body = (suffix = '002', dayId = 'TEST_DAY_20261205') => {
    const transactionId = `TEST_TX_V3_${suffix}`;
    const row = structuredClone(transaction);
    row.transaction_id = transactionId;
    row.journee_id = dayId;
    const saleLines = structuredClone(lines).map((line, index) => ({
      ...line, ligne_id: `${transactionId}_L${String(index + 1).padStart(2, '0')}`,
      transaction_id: transactionId, journee_id: dayId
    }));
    return {
      operation_id: suffix === '002' ? 'op:worker-sale-0002' : `op:worker-sale-${suffix}`,
      transaction: row,
      lines: saleLines
    };
  };
  return { database, env, token, post, request, body };
}

function seedCollectiveGoalSales(database) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  const dayId = `GOAL_DAY_${today.replaceAll('-', '')}`;
  const dateAtOffset = (offset) => new Date(Date.parse(`${today}T00:00:00.000Z`) + offset * 86400000).toISOString().slice(0, 10);
  const lateDate = dateAtOffset(1);
  const outsideDate = dateAtOffset(2);
  const lateDayId = `GOAL_DAY_LATE_${lateDate.replaceAll('-', '')}`;
  const cancelledDayId = `GOAL_DAY_CANCELLED_${lateDate.replaceAll('-', '')}`;
  const outsideDayId = `GOAL_DAY_OUTSIDE_${outsideDate.replaceAll('-', '')}`;
  const otherTypeDayId = `GOAL_DAY_OTHER_TYPE_${lateDate.replaceAll('-', '')}`;

  // Migration 0009 is applied only to this in-memory fixture in this test.
  database.exec(wixOrdersSql);
  database.prepare(`UPDATE objectifs_collectifs
    SET starts_on=?, ends_on=?, targets_json=?, journee_ids_json=?, seller_ids_json=?, updated_at=?
    WHERE goal_id=?`)
    .run(dateAtOffset(-1), lateDate, JSON.stringify([10, 20, 40]), JSON.stringify([dayId]),
      JSON.stringify(['U_ANTHONY', 'U_JEROME', 'U_WILL']), new Date().toISOString(), 'noel-2026');

  const insertMission = database.prepare(`INSERT INTO missions_vente
    (mission_id, type_evenement, statut, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, 'confirmee', 0, '{}', 'worker-goal-test')`);
  insertMission.run('GOAL_EVENT', 'MARCHE_DE_NOEL');
  insertMission.run('GOAL_OTHER_EVENT', 'SALON');

  const insertDay = database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, 'GOAL_STOCK', ?, ?, '[]', 0, '{}', 'worker-goal-test')`);
  insertDay.run(dayId, 'GOAL_EVENT', today, 'EN_COURS');
  insertDay.run(lateDayId, 'GOAL_EVENT', lateDate, 'EN_COURS');
  insertDay.run(cancelledDayId, 'GOAL_EVENT', lateDate, 'ANNULEE');
  insertDay.run(outsideDayId, 'GOAL_EVENT', outsideDate, 'EN_COURS');
  insertDay.run(otherTypeDayId, 'GOAL_OTHER_EVENT', lateDate, 'EN_COURS');

  const insert = database.prepare(`INSERT INTO transactions
    (transaction_id, mission_id, stock_mission_id, journee_id, user_id, mode_paiement,
     paiement_statut, total_encaisse_ttc, montant_esp, montant_cb, montant_chq,
     statut, detail_ticket, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, 'GOAL_STOCK', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{}', 'worker-goal-test')`);
  insert.run('GOAL_TX_JEROME', 'GOAL_EVENT', dayId, 'U_JEROME', 'MIXTE', 'PAYE', '15.67', '5.67', '10.00', '0.00', 'validee',
    JSON.stringify([
      { parfum_code: 'TEST_OC', parfum_nom: 'Orange test', format_cl: 50, quantite: 1 },
      { type: 'box', format_cl: 20, composition: [
        { parfum_code: 'TEST_OC', parfum_nom: 'Orange test' },
        { parfum_code: 'TEST_AT', parfum_nom: 'Abricot test' }
      ] }
    ]));
  insert.run('GOAL_TX_ANTHONY', 'GOAL_EVENT', dayId, 'U_ANTHONY', 'ESP', 'PAYE', '12.00', '', '', '', 'validee',
    JSON.stringify([{ parfum_code: 'TEST_OC', format_cl: 50, quantite: 2 }]));
  insert.run('GOAL_TX_CANCELLED', 'GOAL_EVENT', dayId, 'U_WILL', 'ESP', 'PAYE', '99.00', '', '', '', 'vente_annulée', '[]');
  insert.run('GOAL_TX_LATE', 'GOAL_EVENT', lateDayId, 'U_WILL', 'ESP', 'PAYE', '8.00', '', '', '', 'validee',
    JSON.stringify([{ parfum_code: 'TEST_AT', parfum_nom: 'Abricot test', format_cl: 20, quantite: 1 }]));
  insert.run('GOAL_TX_CANCELLED_DAY', 'GOAL_EVENT', cancelledDayId, 'U_WILL', 'ESP', 'PAYE', '50.00', '', '', '', 'validee', '[]');
  insert.run('GOAL_TX_OUTSIDE_PERIOD', 'GOAL_EVENT', outsideDayId, 'U_WILL', 'ESP', 'PAYE', '70.00', '', '', '', 'validee', '[]');
  insert.run('GOAL_TX_OTHER_TYPE', 'GOAL_OTHER_EVENT', otherTypeDayId, 'U_WILL', 'ESP', 'PAYE', '90.00', '', '', '', 'validee', '[]');
  return { today, dayId, lateDayId };
}

test('collective-goal migration 0002 is idempotent and preserves later goal edits', () => {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(collectiveGoalsSql);
  database.prepare('UPDATE objectifs_collectifs SET title=? WHERE goal_id=?').run('Fixture éditée', 'noel-2026');
  database.exec(collectiveGoalsSql);
  assert.equal(database.prepare('SELECT count(*) AS n FROM objectifs_collectifs').get().n, 1);
  assert.equal(database.prepare('SELECT title FROM objectifs_collectifs WHERE goal_id=?').get('noel-2026').title, 'Fixture éditée');
  assert.equal(database.prepare("SELECT count(*) AS n FROM schema_versions WHERE version='0002'").get().n, 1);
  database.close();
});

test('migration 0009 applies the current goal defaults and event scope without replacing custom targets', () => {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(collectiveGoalsSql);
  database.prepare("UPDATE objectifs_collectifs SET targets_json='[15000,16000,17500]' WHERE goal_id='noel-2026'").run();
  database.prepare(`INSERT INTO objectifs_collectifs
    (goal_id, title, starts_on, ends_on, targets_json, journee_ids_json, seller_ids_json, actif, created_at, updated_at)
    VALUES ('synthetic-custom', 'Objectif synthétique', '2026-01-01', '2026-01-31', '[100,250,500]',
      '["SYNTH_DAY"]', '["U_JEROME"]', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`).run();
  database.exec(wixOrdersSql);
  const columns = new Set(database.prepare('PRAGMA table_info(objectifs_collectifs)').all().map(row => row.name));
  assert.ok(database.prepare("SELECT mission_type FROM objectifs_collectifs_scope WHERE goal_id='noel-2026'")
    .all().some(row => row.mission_type === 'MARCHE_DE_NOEL'));
  assert.equal(database.prepare("SELECT targets_json FROM objectifs_collectifs WHERE goal_id='noel-2026'").get().targets_json,
    '[15000,17500,20000]');
  assert.equal(database.prepare("SELECT targets_json FROM objectifs_collectifs WHERE goal_id='synthetic-custom'").get().targets_json,
    '[100,250,500]');
  assert.equal(database.prepare("SELECT count(*) AS n FROM schema_versions WHERE version='0009'").get().n, 1);
  database.exec(wixOrdersSql);
  assert.equal(database.prepare("SELECT count(*) AS n FROM objectifs_collectifs_scope WHERE goal_id='noel-2026'").get().n, 1);
  database.close();
});

test('health reports the isolated D1 schema without exposing business data', async () => {
  const queries = [];
  const DB = {
    prepare(sql) {
      queries.push(sql);
      return { first: async () => sql.includes('schema_versions')
      ? { version: '0002', applied_at: '2026-12-05T00:00:00.000Z' }
        : { ready: 1 } };
    }
  };
  const response = await handleRequest(new Request('https://dev.example/api/v3/health'), {
    DB, ENVIRONMENT: 'development'
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.environment, 'development');
  assert.equal(body.api_version, 'lugdurum-api-v3-dev.63');
  assert.equal(body.schema_version, '0002');
  assert.equal(queries.length, 1);
});

test('SumUp payment-attempt migration is idempotent and enforces unique references', () => {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(sumupPaymentAttemptsSql);
  database.exec(sumupPaymentAttemptsSql);
  assert.equal(database.prepare("SELECT count(*) AS n FROM schema_versions WHERE version='0004'").get().n, 1);
  assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sumup_payment_attempts'").get());
  database.close();
});

test('mixed SumUp migration extends attempts and creates an append-only cancellation journal', () => {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(sumupPaymentAttemptsSql);
  database.exec(sumupPaymentCancellationsSql);
  assert.equal(database.prepare("SELECT count(*) AS n FROM schema_versions WHERE version='0005'").get().n, 1);
  assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sumup_payment_cancellations'").get());
  const columns = new Set(database.prepare("PRAGMA table_info(sumup_payment_attempts)").all().map(row => row.name));
  for (const column of ['payment_mode', 'partial_cash_cents', 'partial_cheque_cents', 'sale_total_cents']) {
    assert.ok(columns.has(column));
  }
  database.close();
});

function sumupAttemptBody(overrides = {}) {
  return {
    attempt_id: 'SUMUP_ATTEMPT_TEST_001',
    transaction_id: 'TEST_SUMUP_TX_001',
    foreign_tx_id: 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000',
    mission_id: 'TEST_EVENT_20261205',
    journee_id: 'TEST_DAY_20261205',
    stock_mission_id: 'TEST_STOCK_20261205',
    amount_cents: 1800,
    currency: 'EUR',
    ...overrides
  };
}

test('a failed mixed SumUp attempt records one server-side refund cancellation without a sale', async () => {
  const foreignTxId = 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000';
  const h = await saleHarness({
    paymentAttemptsEnabled: true, paymentCancellationsEnabled: true,
    sumupVerificationEnabled: true, sumupConfigured: true,
    sumupFetch: async () => new Response(JSON.stringify({
      foreign_transaction_id: foreignTxId, merchant_code: 'TESTMERCHANT',
      amount: 22.99, currency: 'EUR', status: 'FAILED'
    }), { status: 200 })
  });
  const attempt = sumupAttemptBody({
    attempt_id: 'SUMUP_MIXED_FAIL_001', transaction_id: 'TEST_SUMUP_MIXED_FAIL_001',
    amount_cents: 2299, payment_mode: 'MIXTE', sale_total_cents: 3299,
    cash_cents: 1000, cheque_cents: 0
  });
  const created = await h.post(attempt, '/api/v3/payments/attempts');
  assert.equal(created.status, 201, await created.clone().text());
  const verification = await h.post({ attempt_id: attempt.attempt_id }, '/api/v3/payments/verify');
  const verifiedBody = await verification.json();
  assert.equal(verification.status, 200);
  assert.equal(verifiedBody.status, 'FAILED');
  assert.equal(verifiedBody.state, 'rejected');

  const cancellation = {
    cancellation_id: 'CAN_SUMUP_MIXED_FAIL_001',
    operation_id: 'OP_CAN_SUMUP_MIXED_FAIL_001',
    attempt_id: attempt.attempt_id,
    refund_confirmed: true
  };
  const unconfirmed = await h.post({ ...cancellation, refund_confirmed: false }, '/api/v3/payments/cancellations');
  assert.equal(unconfirmed.status, 400);
  assert.equal((await unconfirmed.json()).error, 'refund_confirmation_required');

  const response = await h.post(cancellation, '/api/v3/payments/cancellations');
  assert.equal(response.status, 201, await response.clone().text());
  const receipt = await response.json();
  assert.equal(receipt.status, 'confirmed');
  assert.equal(receipt.refunded_cash_cents, 1000);
  assert.equal(receipt.refunded_cheque_cents, 0);
  const replay = await h.post(cancellation, '/api/v3/payments/cancellations');
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM sumup_payment_cancellations').get().n, 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?')
    .get(attempt.transaction_id).n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM mouvements_stock WHERE transaction_id=?').get(attempt.transaction_id).n, 0);
});

test('creates an authenticated, context-bound SumUp attempt idempotently and verifies it server-side', async () => {
  let fetchCalls = 0;
  const h = await saleHarness({ paymentAttemptsEnabled: true, sumupVerificationEnabled: true,
    sumupConfigured: true, sumupFetch: async (url, init) => {
      fetchCalls++;
      assert.match(url, /^https:\/\/api\.sumup\.com\/v2\.1\/merchants\/TESTMERCHANT\/transactions\?/);
      assert.match(url, /foreign_transaction_id=LUG_/);
      assert.equal(init.method, 'GET');
      assert.equal(init.headers.authorization, 'Bearer sumup-test-api-key');
      return new Response(JSON.stringify({
        foreign_transaction_id: 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000',
        merchant_code: 'TESTMERCHANT', amount: 18, currency: 'EUR', status: 'SUCCESSFUL',
        transaction_code: 'TST123ABC'
      }), { status: 200 });
    } });

  const payload = sumupAttemptBody();
  const created = await h.post(payload, '/api/v3/payments/attempts');
  assert.equal(created.status, 201);
  assert.equal((await created.json()).status, 'pending');
  const replay = await h.post(payload, '/api/v3/payments/attempts');
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);

  const verified = await h.post({ attempt_id: payload.attempt_id }, '/api/v3/payments/verify');
  const body = await verified.json();
  assert.equal(verified.status, 200);
  assert.equal(body.verified, true);
  assert.equal(body.status, 'SUCCESSFUL');
  assert.equal(body.transaction_code, 'TST123ABC');
  assert.equal(fetchCalls, 1);
  const replayAfterVerification = await h.post(payload, '/api/v3/payments/attempts');
  assert.equal((await replayAfterVerification.json()).status, 'verified');
  const stored = h.database.prepare('SELECT state, sumup_status, transaction_code, verify_count FROM sumup_payment_attempts WHERE attempt_id=?')
    .get(payload.attempt_id);
  assert.deepEqual({ ...stored }, { state: 'verified', sumup_status: 'SUCCESSFUL', transaction_code: 'TST123ABC', verify_count: 1 });
});

test('SumUp attempt rejects a mismatched response and prevents another verification', async () => {
  const h = await saleHarness({ paymentAttemptsEnabled: true, sumupVerificationEnabled: true,
    sumupConfigured: true, sumupFetch: async () => new Response(JSON.stringify({
      foreign_transaction_id: 'LUG_1764928800000_00000000-0000-0000-0000-000000000000',
      merchant_code: 'TESTMERCHANT', amount: 18, currency: 'EUR', status: 'SUCCESSFUL'
    }), { status: 200 }) });
  const payload = sumupAttemptBody();
  assert.equal((await h.post(payload, '/api/v3/payments/attempts')).status, 201);
  const response = await h.post({ attempt_id: payload.attempt_id }, '/api/v3/payments/verify');
  assert.deepEqual(await response.json(), {
    ok: true, verified: false, status: 'MISMATCH', attempt_id: payload.attempt_id, state: 'rejected'
  });
  const retry = await h.post({ attempt_id: payload.attempt_id }, '/api/v3/payments/verify');
  assert.equal(retry.status, 409);
  assert.equal((await retry.json()).error, 'payment_attempt_rejected');
});

test('missing SumUp credentials are reported without a network call or consuming a retry', async () => {
  let fetchCalls = 0;
  const h = await saleHarness({ paymentAttemptsEnabled: true, sumupVerificationEnabled: true,
    sumupFetch: async () => { fetchCalls++; throw new Error('must not fetch'); } });
  const payload = sumupAttemptBody();
  assert.equal((await h.post(payload, '/api/v3/payments/attempts')).status, 201);
  const response = await h.post({ attempt_id: payload.attempt_id }, '/api/v3/payments/verify');
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'NOT_CONFIGURED');
  assert.equal(fetchCalls, 0);
  assert.equal(h.database.prepare('SELECT verify_count FROM sumup_payment_attempts WHERE attempt_id=?').get(payload.attempt_id).verify_count, 0);
});

test('a verified SumUp card attempt is consumed once with the atomic sale bundle', async () => {
  const foreignTxId = 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000';
  const h = await saleHarness({ paymentAttemptsEnabled: true, sumupVerificationEnabled: true,
    sumupConfigured: true, sumupFetch: async () => new Response(JSON.stringify({
      foreign_transaction_id: foreignTxId, merchant_code: 'TESTMERCHANT', amount: 18,
      currency: 'EUR', status: 'SUCCESSFUL', transaction_code: 'TSTSALE001'
    }), { status: 200 }) });
  const attempt = sumupAttemptBody({
    attempt_id: 'SUMUP_ATTEMPT_SALE_CB_001', transaction_id: 'TEST_TX_V3_SUMUP_CB', amount_cents: 1800
  });
  assert.equal((await h.post(attempt, '/api/v3/payments/attempts')).status, 201);
  assert.equal((await h.post({ attempt_id: attempt.attempt_id }, '/api/v3/payments/verify')).status, 200);

  const sale = h.body('SUMUP_CB');
  sale.payment_attempt_id = attempt.attempt_id;
  sale.transaction.mode_paiement = 'CB';
  sale.transaction.paiement_provider = 'SUMUP';
  sale.transaction.sumup_foreign_tx_id = foreignTxId;
  sale.transaction.source = 'SUMUP';
  const saved = await h.post(sale);
  assert.equal(saved.status, 201);
  assert.equal((await saved.json()).status, 'confirmed');
  const consumed = h.database.prepare(`SELECT state, consumed_operation_id FROM sumup_payment_attempts WHERE attempt_id=?`)
    .get(attempt.attempt_id);
  assert.deepEqual({ ...consumed }, { state: 'consumed', consumed_operation_id: sale.operation_id });
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?')
    .get(sale.transaction.transaction_id).n, 1);

  const replay = await h.post(sale);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  const reuse = await h.post({ ...sale, operation_id: 'op:worker-sale-sumup-cb-reuse' });
  assert.equal(reuse.status, 409);
  assert.equal((await reuse.json()).error, 'payment_attempt_consumed');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?')
    .get(sale.transaction.transaction_id).n, 1);
});

test('verified SumUp mixed payment consumes exactly the CB portion', async () => {
  const foreignTxId = 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000';
  const h = await saleHarness({ paymentAttemptsEnabled: true, sumupVerificationEnabled: true,
    sumupConfigured: true, sumupFetch: async () => new Response(JSON.stringify({
      foreign_transaction_id: foreignTxId, merchant_code: 'TESTMERCHANT', amount: 10,
      currency: 'EUR', status: 'SUCCESSFUL', transaction_code: 'TSTMIX001'
    }), { status: 200 }) });
  const attempt = sumupAttemptBody({
    attempt_id: 'SUMUP_ATTEMPT_SALE_MIX_001', transaction_id: 'TEST_TX_V3_SUMUP_MIX',
    amount_cents: 1000, payment_mode: 'MIXTE', cash_cents: 500,
    cheque_cents: 300, sale_total_cents: 1800
  });
  assert.equal((await h.post(attempt, '/api/v3/payments/attempts')).status, 201);
  assert.equal((await h.post({ attempt_id: attempt.attempt_id }, '/api/v3/payments/verify')).status, 200);

  const sale = h.body('SUMUP_MIX');
  sale.payment_attempt_id = attempt.attempt_id;
  sale.transaction.mode_paiement = 'MIXTE';
  sale.transaction.paiement_provider = 'SUMUP';
  sale.transaction.sumup_foreign_tx_id = foreignTxId;
  sale.transaction.source = 'WEBAPP_MIXTE';
  sale.transaction.montant_esp = 5;
  sale.transaction.montant_cb = 10;
  sale.transaction.montant_chq = 3;
  const saved = await h.post(sale);
  assert.equal(saved.status, 201);
  assert.equal(h.database.prepare('SELECT state, amount_cents FROM sumup_payment_attempts WHERE attempt_id=?')
    .get(attempt.attempt_id).state, 'consumed');
});

test('a SumUp sale with a different attempt amount writes nothing and leaves proof reusable', async () => {
  const foreignTxId = 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000';
  const h = await saleHarness({ paymentAttemptsEnabled: true, sumupVerificationEnabled: true,
    sumupConfigured: true, sumupFetch: async () => new Response(JSON.stringify({
      foreign_transaction_id: foreignTxId, merchant_code: 'TESTMERCHANT', amount: 19,
      currency: 'EUR', status: 'SUCCESSFUL'
    }), { status: 200 }) });
  const attempt = sumupAttemptBody({
    attempt_id: 'SUMUP_ATTEMPT_SALE_MISMATCH', transaction_id: 'TEST_TX_V3_SUMUP_MISMATCH', amount_cents: 1900
  });
  assert.equal((await h.post(attempt, '/api/v3/payments/attempts')).status, 201);
  assert.equal((await h.post({ attempt_id: attempt.attempt_id }, '/api/v3/payments/verify')).status, 200);
  const sale = h.body('SUMUP_MISMATCH');
  sale.payment_attempt_id = attempt.attempt_id;
  sale.transaction.mode_paiement = 'CB';
  sale.transaction.paiement_provider = 'SUMUP';
  sale.transaction.sumup_foreign_tx_id = foreignTxId;
  sale.transaction.source = 'SUMUP';
  const response = await h.post(sale);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'payment_attempt_mismatch');
  assert.equal(h.database.prepare('SELECT state FROM sumup_payment_attempts WHERE attempt_id=?').get(attempt.attempt_id).state, 'verified');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?').get(sale.transaction.transaction_id).n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM sync_operations WHERE operation_id=?').get(sale.operation_id).n, 0);
});

test('SumUp proof remains verified if the atomic sale batch fails', async () => {
  const foreignTxId = 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000';
  const h = await saleHarness({ paymentAttemptsEnabled: true, sumupVerificationEnabled: true,
    sumupConfigured: true, sumupFetch: async () => new Response(JSON.stringify({
      foreign_transaction_id: foreignTxId, merchant_code: 'TESTMERCHANT', amount: 18,
      currency: 'EUR', status: 'SUCCESSFUL'
    }), { status: 200 }) });
  const attempt = sumupAttemptBody({
    attempt_id: 'SUMUP_ATTEMPT_SALE_ROLLBACK', transaction_id: 'TEST_TX_V3_SUMUP_ROLLBACK'
  });
  assert.equal((await h.post(attempt, '/api/v3/payments/attempts')).status, 201);
  assert.equal((await h.post({ attempt_id: attempt.attempt_id }, '/api/v3/payments/verify')).status, 200);
  const sale = h.body('SUMUP_ROLLBACK');
  sale.payment_attempt_id = attempt.attempt_id;
  sale.transaction.mode_paiement = 'CB';
  sale.transaction.paiement_provider = 'SUMUP';
  sale.transaction.sumup_foreign_tx_id = foreignTxId;
  sale.transaction.source = 'SUMUP';
  h.database.exec(`CREATE TRIGGER fail_sumup_sale_change BEFORE INSERT ON change_log
    WHEN NEW.operation_id='${sale.operation_id}' BEGIN SELECT RAISE(FAIL, 'synthetic change-log failure'); END`);

  const response = await h.post(sale);
  assert.equal(response.status, 503);
  assert.equal(h.database.prepare('SELECT state FROM sumup_payment_attempts WHERE attempt_id=?').get(attempt.attempt_id).state, 'verified');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?').get(sale.transaction.transaction_id).n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM sync_operations WHERE operation_id=?').get(sale.operation_id).n, 0);
});

test('health fails closed when D1 is missing or not migrated', async () => {
  const noBinding = await handleRequest(new Request('https://dev.example/api/v3/health'), {});
  assert.equal(noBinding.status, 503);
  assert.equal((await noBinding.json()).error, 'd1_binding_missing');

  const brokenBinding = await handleRequest(new Request('https://dev.example/api/v3/health'), {
    DB: { prepare: () => ({ first: async () => { throw new Error('no schema'); } }) }
  });
  assert.equal(brokenBinding.status, 503);
  assert.equal((await brokenBinding.json()).error, 'd1_not_ready');
});

test('business endpoints reject unauthenticated callers', async () => {
  const response = await handleRequest(new Request('https://dev.example/api/v3/bootstrap'), {
    ENVIRONMENT: 'development', AUTH_SECRET: 'test-secret'
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, 'authentication_required');
});

test('business endpoints fail closed until server authentication is configured', async () => {
  const response = await handleRequest(new Request('https://dev.example/api/v3/bootstrap'), {
    ENVIRONMENT: 'development'
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'auth_not_configured');
});

test('login exchanges a high-entropy user credential for a short-lived server-signed session', async () => {
  const h = await saleHarness();
  h.database.exec(authCredentialsSql);
  const accessKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(accessKey)));
  const secretHash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  h.database.prepare(`INSERT INTO auth_credentials
    (credential_id, user_id, secret_hash, label, created_at)
    VALUES (?, ?, ?, ?, ?)`)
    .run('TEST_CREDENTIAL_001', 'TEST_USER_JEROME', secretHash, 'synthetic worker test', new Date().toISOString());

  const login = await handleRequest(new Request('https://dev.example/api/v3/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user_id: 'TEST_USER_JEROME', access_key: accessKey })
  }), h.env);
  assert.equal(login.status, 200);
  const session = await login.json();
  assert.equal(session.ok, true);
  assert.equal(session.token_type, 'Bearer');
  assert.equal(session.authenticated_user.user_id, 'TEST_USER_JEROME');
  assert.ok(Date.parse(session.expires_at) > Date.now());
  assert.equal(h.database.prepare('SELECT last_used_at FROM auth_credentials WHERE credential_id=?')
    .get('TEST_CREDENTIAL_001').last_used_at !== null, true);

  const bootstrap = await handleRequest(new Request('https://dev.example/api/v3/bootstrap', {
    headers: { authorization: `Bearer ${session.access_token}` }
  }), h.env);
  assert.equal(bootstrap.status, 200);
  assert.equal((await bootstrap.json()).authenticated_user.user_id, 'TEST_USER_JEROME');

  const invalid = await handleRequest(new Request('https://dev.example/api/v3/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user_id: 'TEST_USER_JEROME', access_key: 'A'.repeat(43) })
  }), h.env);
  assert.equal(invalid.status, 401);
  assert.equal((await invalid.json()).error, 'invalid_credentials');
});

test('login fails closed when token signing is not configured', async () => {
  const response = await handleRequest(new Request('https://dev.example/api/v3/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user_id: 'TEST_USER_JEROME', access_key: 'A'.repeat(43) })
  }), { DB: {}, ENVIRONMENT: 'development' });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'auth_not_configured');
});

test('home read returns seller-scoped context without downloading a complete transaction index', async () => {
  const h = await saleHarness();
  const url = 'https://dev.example/api/v3/home-data?work_context=true&selected_day_id=TEST_DAY_20261205&manual_day_selection=true';
  const response = await handleRequest(new Request(url, {
    headers: { authorization: `Bearer ${h.token}` }
  }), h.env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.api_mode, 'getHomeData');
  assert.equal(data.active.journee.journee_id, 'TEST_DAY_20261205');
  assert.equal(data.active.work_context.user_id, 'TEST_USER_JEROME');
  assert.equal(data.transaction_ids_complete, false);
  assert.deepEqual(data.transaction_ids, []);
  assert.ok(data.tables.journees.every((row) => JSON.parse(row.vendeurs_autorises || '[]')
    .some((vendor) => vendor.user_id === 'TEST_USER_JEROME')));
  assert.equal(data.watchItems.some((item) => item.includes('Brut Sheets')), false);
});

test('home read does not activate a day outside the authenticated seller assignment', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-home-test')`)
    .run('TEST_DAY_OTHER', 'TEST_EVENT_OTHER', 'TEST_STOCK_OTHER', '2026-12-07', 'EN_COURS',
      JSON.stringify([{ user_id: 'TEST_USER_OTHER' }]));
  const url = 'https://dev.example/api/v3/home-data?work_context=true&selected_day_id=TEST_DAY_OTHER&manual_day_selection=true';
  const response = await handleRequest(new Request(url, {
    headers: { authorization: `Bearer ${h.token}` }
  }), h.env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.active.journee, null);
  assert.equal(data.tables.journees.some((row) => row.journee_id === 'TEST_DAY_OTHER'), false);
});

test('cloture read is scoped to the authorized day and shared stock mission', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-cloture-test')`)
    .run('TEST_DAY_20261206', 'TEST_EVENT_20261206', 'TEST_STOCK_20261205', '2026-12-06', 'EN_COURS',
      JSON.stringify([{ user_id: 'TEST_USER_OTHER' }]));
  h.database.prepare(`INSERT INTO missions_vente
    (mission_id, nom, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, 0, '{}', 'worker-cloture-test')`)
    .run('TEST_EVENT_20261206', 'Autre évènement de la même mission de stock');
  h.database.prepare(`INSERT INTO transactions
    (transaction_id, mission_id, stock_mission_id, journee_id, statut, paiement_statut,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-cloture-test')`)
    .run('TEST_TX_PENDING_NO_DETAIL', 'TEST_EVENT_20261205', 'TEST_STOCK_20261205', 'TEST_DAY_20261205', 'en_attente', 'EN_ATTENTE');
  h.database.prepare(`INSERT INTO transactions
    (transaction_id, mission_id, stock_mission_id, journee_id,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, 0, '{}', 'worker-cloture-test')`)
    .run('TEST_TX_OTHER_DAY', 'TEST_EVENT_20261206', 'TEST_STOCK_20261205', 'TEST_DAY_20261206');
  h.database.prepare(`INSERT INTO mouvements_stock
    (mouvement_stock_id, mission_id, stock_mission_id, journee_id, type_mouvement, sens, sku_id, quantite,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, '', ?, ?, ?, ?, ?, 0, '{}', 'worker-cloture-test')`)
    .run('TEST_LEGACY_STOCK_MOVE', 'TEST_STOCK_20261205', 'TEST_DAY_20261205', 'PREPARATION', 'ENTREE', 'TEST_SKU_OC_50', '4');
  h.database.prepare(`INSERT INTO frais
    (frais_id, mission_id, stock_mission_id, journee_id, montant_ttc, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, 0, '{}', 'worker-cloture-test')`)
    .run('TEST_FEE_DAY', 'TEST_EVENT_20261205', 'TEST_STOCK_20261205', 'TEST_DAY_20261205', '3.50');
  h.database.prepare(`INSERT INTO frais
    (frais_id, mission_id, montant_ttc, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, 0, '{}', 'worker-cloture-test')`)
    .run('TEST_FEE_EVENT_LEGACY', 'TEST_EVENT_20261205', '2.00');
  h.database.prepare(`INSERT INTO frais
    (frais_id, mission_id, stock_mission_id, journee_id, montant_ttc, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, 0, '{}', 'worker-cloture-test')`)
    .run('TEST_FEE_OTHER_DAY', 'TEST_EVENT_20261206', 'TEST_STOCK_20261205', 'TEST_DAY_20261206', '99.00');
  h.database.prepare(`INSERT INTO clotures_journees
    (salon_id, cloture_id, journee_id, stock_mission_id, statut, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, 0, '{}', 'worker-cloture-test')`)
    .run('TEST_DAY_20261205', 'TEST_CLOSURE', 'TEST_DAY_20261205', 'TEST_STOCK_20261205', 'brouillon');

  const url = 'https://dev.example/api/v3/cloture-data?journee_id=TEST_DAY_20261205&stock_mission_id=TEST_STOCK_20261205';
  const response = await handleRequest(new Request(url, { headers: { authorization: `Bearer ${h.token}` } }), h.env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.api_mode, 'getClotureData');
  assert.equal(data.journee_id, 'TEST_DAY_20261205');
  assert.equal(data.stock_mission_id, 'TEST_STOCK_20261205');
  assert.deepEqual(data.missions.map((row) => row.mission_id).sort(), ['TEST_EVENT_20261205', 'TEST_EVENT_20261206']);
  assert.deepEqual(data.journees.map((row) => row.journee_id).sort(), ['TEST_DAY_20261205', 'TEST_DAY_20261206']);
  assert.deepEqual(data.transactions.map((row) => row.transaction_id).sort(), ['TEST_TX_20261205_001', 'TEST_TX_PENDING_NO_DETAIL']);
  assert.deepEqual(data.ventesLignes.map((row) => row.transaction_id), ['TEST_TX_20261205_001']);
  assert.ok(data.mouvementsStock.some((row) => row.mouvement_stock_id === 'TEST_LEGACY_STOCK_MOVE'));
  assert.deepEqual(data.frais.map((row) => row.frais_id).sort(), ['TEST_FEE_DAY', 'TEST_FEE_EVENT_LEGACY']);
  assert.equal(data.frais.find((row) => row.frais_id === 'TEST_FEE_DAY').montant, 3.5);
  assert.equal(data.frais.find((row) => row.frais_id === 'TEST_FEE_DAY')._server_revision, 1);
  assert.deepEqual(data.clotures.map((row) => row.cloture_id), ['TEST_CLOSURE']);

  h.database.prepare(`INSERT INTO utilisateurs
    (user_id, role, actif, _source_row_number, _source_values_json, _source_import_id)
    VALUES ('TEST_USER_OTHER', 'vendeur', 'true', 0, '{}', 'worker-cloture-test')`).run();
  const otherToken = await signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub: 'TEST_USER_OTHER', role: 'vendeur', exp: Math.floor(Date.now() / 1000) + 3600
  });
  const forbidden = await handleRequest(new Request(url, { headers: { authorization: `Bearer ${otherToken}` } }), h.env);
  assert.equal(forbidden.status, 404);
  assert.equal((await forbidden.json()).error, 'closure_context_not_found');
});

test('expense read returns only one authorized stock mission and preserves legacy stock fees', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-expense-test')`)
    .run('TEST_DAY_20261206', 'TEST_EVENT_20261206', 'TEST_STOCK_20261205', '2026-12-06', 'EN_COURS',
      JSON.stringify([{ user_id: 'TEST_USER_OTHER' }]));
  const addFee = h.database.prepare(`INSERT INTO frais
    (frais_id, mission_id, stock_mission_id, montant_ttc, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, 0, '{}', 'worker-expense-test')`);
  addFee.run('TEST_FEE_STOCK', 'TEST_EVENT_20261205', 'TEST_STOCK_20261205', '5.00');
  addFee.run('TEST_FEE_LEGACY_STOCK', 'TEST_STOCK_20261205', '', '2.50');
  addFee.run('TEST_FEE_OTHER_EVENT', 'TEST_EVENT_FOREIGN', 'OTHER_STOCK', '99.00');

  const url = 'https://dev.example/api/v3/frais-data?stock_mission_id=TEST_STOCK_20261205';
  const response = await handleRequest(new Request(url, {
    headers: { authorization: `Bearer ${h.token}` }
  }), h.env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.api_mode, 'getFraisData');
  assert.equal(data.stockMission.mission_id, 'TEST_STOCK_20261205');
  assert.deepEqual(data.journees.map((row) => row.journee_id), ['TEST_DAY_20261205', 'TEST_DAY_20261206']);
  assert.deepEqual(data.frais.map((row) => row.frais_id).sort(), ['TEST_FEE_LEGACY_STOCK', 'TEST_FEE_STOCK']);
  assert.ok(data.frais.every((row) => row._server_revision === 1));
  assert.equal(data.frais.find((row) => row.frais_id === 'TEST_FEE_STOCK').montant, 5);

  h.database.prepare(`INSERT INTO utilisateurs
    (user_id, role, actif, _source_row_number, _source_values_json, _source_import_id)
    VALUES ('TEST_USER_OUTSIDER', 'vendeur', 'true', 0, '{}', 'worker-expense-test')`).run();
  const otherToken = await signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub: 'TEST_USER_OUTSIDER', role: 'vendeur', exp: Math.floor(Date.now() / 1000) + 3600
  });
  const forbidden = await handleRequest(new Request(url, {
    headers: { authorization: `Bearer ${otherToken}` }
  }), h.env);
  assert.equal(forbidden.status, 404);
  assert.equal((await forbidden.json()).error, 'expense_context_not_found');
});

test('fee writes stay disabled unless the isolated business-write gate is explicitly enabled', async () => {
  const h = await saleHarness();
  const response = await handleRequest(h.request({ operation_id: 'op:worker-fee-disabled', frais: {
    frais_id: 'TEST_FEE_DISABLED', journee_id: 'TEST_DAY_20261205', montant_ttc: '3.50'
  } }, '/api/v3/sync/fees'), h.env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'business_write_disabled');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM frais WHERE frais_id=?').get('TEST_FEE_DISABLED').n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='fee.upsert'").get().n, 0);
});

function productionRecipeBundle(suffix = '001') {
  const recipeId = 'TEST_RECIPE_V3_' + suffix;
  const timestamp = '2026-12-07T10:00:00.000Z';
  return {
    operation_id: 'op:production-recipe-' + suffix,
    bundle_type: 'recipe',
    rows: [
      { table: 'recettes', expected_revision: 0, row: {
        recette_id: recipeId, nom: 'Orange cannelle fixture', parfum_code: 'TEST_OC',
        parfum_nom: 'Orange cannelle', version: 'V1', annee_reference: '2026',
        statut: 'brouillon', type_recette: 'arrangement', description: 'Fixture synthétique',
        volume_reference_l: '1', sucre_cible_g_l: '0', dilution_cible_pct: '0',
        volume_final_cible_l: '1', temps_maceration_jours: '30',
        created_at: timestamp, updated_at: timestamp
      } },
      { table: 'recettes_ingredients', expected_revision: 0, row: {
        recette_ingredient_id: 'TEST_RECIPE_ING_V3_' + suffix, recette_id: recipeId,
        ingredient_id: 'TEST_ING_V3_' + suffix, nom_ingredient: 'Vanille fixture',
        categorie: 'epice', quantite_par_litre_rhum: '10', unite: 'g',
        ordre_affichage: '1', obligatoire: 'true', note: '',
        created_at: timestamp, updated_at: timestamp
      } }
    ]
  };
}

test('production writes stay disabled by default without changing D1', async () => {
  const h = await saleHarness();
  const body = productionRecipeBundle('GATE');
  const response = await adminRequest(h, body, '/api/v3/sync/production');
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'production_write_disabled');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM recettes').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM recettes_ingredients').get().n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='production.save'").get().n, 0);
});

test('recipe bundles are atomic, revision checked and idempotent in isolated D1', async () => {
  const h = await saleHarness({ productionWriteEnabled: true });
  const body = productionRecipeBundle('OK');
  const response = await adminRequest(h, body, '/api/v3/sync/production');
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.status, 'confirmed');
  assert.equal(result.bundle_type, 'recipe');
  assert.ok(Number.isFinite(Date.parse(result.updated_at)));
  assert.equal(Object.keys(result.revisions).length, 2);
  assert.equal(h.database.prepare('SELECT _revision FROM recettes WHERE recette_id=?')
    .get('TEST_RECIPE_V3_OK')._revision, 1);
  assert.equal(h.database.prepare('SELECT _revision FROM recettes_ingredients WHERE recette_ingredient_id=?')
    .get('TEST_RECIPE_ING_V3_OK')._revision, 1);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM change_log WHERE operation_id=?")
    .get(body.operation_id).n, 2);
  const replay = await adminRequest(h, body, '/api/v3/sync/production');
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  const stale = productionRecipeBundle('STALE');
  stale.operation_id = 'op:production-recipe-stale';
  stale.rows[0].row.recette_id = 'TEST_RECIPE_V3_OK';
  stale.rows[1].row.recette_id = 'TEST_RECIPE_V3_OK';
  const conflict = await adminRequest(h, stale, '/api/v3/sync/production');
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, 'production_revision_conflict');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM recettes').get().n, 1);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='production.save'").get().n, 1);
});

test('recipe bundles reject ingredients that point at another recipe before any write', async () => {
  const h = await saleHarness({ productionWriteEnabled: true });
  const body = productionRecipeBundle('BAD');
  body.rows[1].row.recette_id = 'TEST_RECIPE_V3_OTHER';
  const response = await adminRequest(h, body, '/api/v3/sync/production');
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'production_recipe_ingredient_mismatch');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM recettes').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM recettes_ingredients').get().n, 0);
});

test('client sync remains disabled by default without changing D1', async () => {
  const h = await saleHarness();
  const body = { operation_id: 'op:client-disabled', expected_revision: 0,
    client: { client_id: 'TEST_CLIENT_DISABLED', nom_commercial: 'Client synthétique' } };
  const response = await adminRequest(h, body, '/api/v3/sync/clients');
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'client_write_disabled');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM clients WHERE client_id=?').get('TEST_CLIENT_DISABLED').n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='client.upsert'").get().n, 0);
});

test('client sync requires an administrator even when its development gate is enabled', async () => {
  const h = await saleHarness({ clientsWriteEnabled: true });
  const body = { operation_id: 'op:client-seller', expected_revision: 0,
    client: { client_id: 'TEST_CLIENT_SELLER', nom_commercial: 'Client synthétique' } };
  const response = await handleRequest(h.request(body, '/api/v3/sync/clients'), h.env);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'admin_required');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM clients WHERE client_id=?').get('TEST_CLIENT_SELLER').n, 0);
});


function proOrderBody(suffix = '001') {
  const commandeId = 'TEST_CP_V3_' + suffix;
  const clientId = 'TEST_CLIENT_PRO_' + suffix;
  const timestamp = '2026-12-06T10:00:00.000Z';
  return {
    operation_id: 'op:pro-order-' + suffix,
    expected_revisions: { client: 1 },
    commande: {
      commande_id: commandeId, client_id: clientId, type_operation: 'commande_ferme',
      date_commande: '2026-12-06', date_livraison_prevue: '2026-12-06', statut: 'facturee',
      montant_total_ttc: '40.00', montant_total_ht: '40.00', taux_tva: '0', montant_tva: '0',
      mode_paiement: 'VIR', paiement_statut: 'paye', note: 'SAISIE_HISTORIQUE_PRO',
      created_at: timestamp, updated_at: timestamp
    },
    lignes: [
      { commande_ligne_id: commandeId + '_SKU_A', commande_id: commandeId, sku_id: 'SKU_A',
        quantite: 1, quantite_deposee: '', quantite_vendue: '', quantite_reprise: '',
        quantite_facturee: 1, prix_unitaire_ttc: '25.00', prix_unitaire_ht: '25.00',
        taux_tva: '0', total_ligne_ttc: '25.00', total_ligne_ht: '25.00',
        note: 'Ligne A', created_at: timestamp, updated_at: timestamp },
      { commande_ligne_id: commandeId + '_SKU_B', commande_id: commandeId, sku_id: 'SKU_B',
        quantite: 1, quantite_deposee: '', quantite_vendue: '', quantite_reprise: '',
        quantite_facturee: 1, prix_unitaire_ttc: '15.00', prix_unitaire_ht: '15.00',
        taux_tva: '0', total_ligne_ttc: '15.00', total_ligne_ht: '15.00',
        note: 'Ligne B', created_at: timestamp, updated_at: timestamp }
    ],
    document: {
      document_id: 'DOC_' + commandeId, type_document: 'facture', client_id: clientId,
      commande_id: commandeId, numero_document: 'F-TEST-' + suffix, date_document: '2026-12-06',
      date_echeance: '2026-12-06', statut: 'payee', prestataire: 'historique',
      prestataire_document_id: '', pdf_url: '', montant_ttc: '40.00', montant_ht: '40.00',
      taux_tva: '0', montant_tva: '0', email_envoye_at: '',
      prestataire_payload_json: '{"source":"SAISIE_HISTORIQUE_PRO","saisie":"revenus-v3.html"}',
      note: 'Facture historique existante', created_at: timestamp, updated_at: timestamp
    }
  };
}

function seedProOrderClient(database, clientId, revision = 1) {
  database.prepare('INSERT INTO clients (client_id, nom_commercial, statut, _source_row_number, _source_values_json, _source_import_id, _revision) VALUES (?, ?, ?, 0, ?, ?, ?)')
    .run(clientId, 'Client professionnel synthétique', 'client_actif', '{}', 'test-pro-order', revision);
}


function proOrderActivityBody(suffix, values = {}) {
  const commandeId = 'TEST_CP_ACTIVITY_' + suffix;
  const clientId = values.clientId || 'TEST_CLIENT_ACTIVITY';
  const skuId = values.skuId || 'TEST_SKU_ACTIVITY';
  const timestamp = '2026-12-07T10:00:00.000Z';
  const deposit = Number(values.deposit || 0);
  const sold = Number(values.sold || 0);
  const returned = Number(values.returned || 0);
  const unitCents = Number(values.unitCents || 1800);
  const amountCents = sold > 0 ? Number(values.amountCents ?? sold * unitCents) : 0;
  const money = (cents) => (cents / 100).toFixed(2);
  const line = {
    commande_ligne_id: commandeId + '_L001', commande_id: commandeId, sku_id: skuId,
    quantite: deposit + sold + returned, quantite_deposee: deposit,
    quantite_vendue: sold, quantite_reprise: returned, quantite_facturee: sold,
    prix_unitaire_ttc: sold ? money(unitCents) : '0.00',
    prix_unitaire_ht: sold ? money(unitCents) : '0.00', taux_tva: '0',
    total_ligne_ttc: money(amountCents), total_ligne_ht: money(amountCents),
    note: 'Fixture dépôt-vente', created_at: timestamp, updated_at: timestamp
  };
  const commande = {
    commande_id: commandeId, client_id: clientId, type_operation: values.type || 'depot_vente_complet',
    date_commande: '2026-12-07', date_livraison_prevue: '2026-12-08',
    statut: sold > 0 ? 'a_facturer' : 'stock_mis_a_jour',
    montant_total_ttc: money(amountCents), montant_total_ht: money(amountCents),
    taux_tva: '0', montant_tva: '0', mode_paiement: 'VIR',
    paiement_statut: values.paymentStatus || 'a_regler', note: 'Fixture dépôt-vente',
    created_at: timestamp, updated_at: timestamp
  };
  const document = sold > 0 ? {
    document_id: 'DOC_' + commandeId, type_document: 'facture', client_id: clientId,
    commande_id: commandeId, numero_document: '', date_document: '2026-12-07',
    date_echeance: '2026-12-08', statut: 'facture_a_creer', prestataire: '',
    prestataire_document_id: '', pdf_url: '', montant_ttc: money(amountCents),
    montant_ht: money(amountCents), taux_tva: '0', montant_tva: '0',
    email_envoye_at: '', prestataire_payload_json: '{"source":"DEPOT_VENTE_REAPPRO"}',
    note: 'À créer ultérieurement; aucune facture émise.', created_at: timestamp, updated_at: timestamp
  } : null;
  return { operation_id: 'op:pro-order-activity:' + suffix,
    expected_revisions: { client: 1 }, commande, lignes: [line], document };
}

function seedProOrderActivitySku(database, skuId = 'TEST_SKU_ACTIVITY') {
  database.prepare('INSERT INTO catalogue ' +
    '(sku_id, parfum_code, parfum_nom, format_cl, gamme_tarif, actif, ' +
    '_source_row_number, _source_values_json, _source_import_id, _revision) ' +
    "VALUES (?, 'TEST', 'Fixture dépôt', '50', 'standard', 'true', 0, '{}', 'test-pro-order-activity', 1)")
    .run(skuId);
}

test('professional order activity sync stays closed by default without writing business rows', async () => {
  const h = await saleHarness();
  const body = proOrderActivityBody('GATE', { deposit: 5 });
  seedProOrderClient(h.database, body.commande.client_id);
  seedProOrderActivitySku(h.database);
  const response = await adminRequest(h, body, '/api/v3/sync/pro-order-activities');
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'pro_order_activity_write_disabled');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro_lignes').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM documents').get().n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='pro-order.activity'").get().n, 0);
});

test('professional order activities preserve V2 stock arithmetic, placeholders and idempotency', async () => {
  const h = await saleHarness({ proOrdersWriteEnabled: true });
  const clientId = 'TEST_CLIENT_ACTIVITY_FLOW';
  seedProOrderClient(h.database, clientId);
  seedProOrderActivitySku(h.database);
  const deposit = proOrderActivityBody('DEPOSIT', { clientId, deposit: 5 });
  const first = await adminRequest(h, deposit, '/api/v3/sync/pro-order-activities');
  assert.equal(first.status, 200, await first.clone().text());
  assert.equal((await first.json()).document_id, undefined);
  const replay = await adminRequest(h, deposit, '/api/v3/sync/pro-order-activities');
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  const saleAndReturn = proOrderActivityBody('SETTLE', { clientId, sold: 2, returned: 1, deposit: 2, amountCents: 3600 });
  const second = await adminRequest(h, saleAndReturn, '/api/v3/sync/pro-order-activities');
  assert.equal(second.status, 200, await second.clone().text());
  const receipt = await second.json();
  assert.equal(receipt.status, 'confirmed');
  assert.equal(receipt.document_id, saleAndReturn.document.document_id);
  assert.equal(h.database.prepare('SELECT statut FROM commandes_pro WHERE commande_id=?').get(saleAndReturn.commande.commande_id).statut, 'a_facturer');
  const doc = h.database.prepare('SELECT statut, numero_document, prestataire FROM documents WHERE document_id=?')
    .get(saleAndReturn.document.document_id);
  assert.equal(doc.statut, 'facture_a_creer');
  assert.equal(doc.numero_document, '');
  assert.equal(doc.prestataire, '');
  const net = h.database.prepare('SELECT sum(cast(quantite_deposee AS REAL) - cast(quantite_vendue AS REAL) - ' +
      'cast(quantite_reprise AS REAL)) AS quantity FROM commandes_pro c ' +
      'JOIN commandes_pro_lignes l ON l.commande_id=c.commande_id WHERE c.client_id=? AND l.sku_id=?')
    .get(clientId, 'TEST_SKU_ACTIVITY').quantity;
  assert.equal(net, 4);
  const tooMuch = proOrderActivityBody('OVERSELL', { clientId, sold: 5, amountCents: 9000 });
  const rejected = await adminRequest(h, tooMuch, '/api/v3/sync/pro-order-activities');
  assert.equal(rejected.status, 409);
  assert.equal((await rejected.json()).error, 'pro_order_insufficient_stock');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro').get().n, 2);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro_lignes').get().n, 2);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM documents').get().n, 1);
});

test('professional order activity rejects mismatched billed totals before writing', async () => {
  const h = await saleHarness({ proOrdersWriteEnabled: true });
  const body = proOrderActivityBody('BAD_TOTAL', { sold: 2, amountCents: 3500 });
  body.lignes[0].total_ligne_ttc = '36.00';
  body.lignes[0].total_ligne_ht = '36.00';
  seedProOrderClient(h.database, body.commande.client_id);
  seedProOrderActivitySku(h.database);
  const response = await adminRequest(h, body, '/api/v3/sync/pro-order-activities');
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'pro_order_line_total_mismatch');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro_lignes').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM documents').get().n, 0);
});

test('professional order sync stays closed by default and writes nothing', async () => {
  const h = await saleHarness();
  const body = proOrderBody('GATE');
  seedProOrderClient(h.database, body.commande.client_id);
  const response = await adminRequest(h, body, '/api/v3/sync/pro-orders');
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'pro_order_write_disabled');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro_lignes').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM documents').get().n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='pro-order.save'").get().n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM change_log WHERE entity_type IN ('commandes_pro','commandes_pro_lignes','documents')").get().n, 0);
});

test('professional order sync writes command, lines and historical document atomically with idempotent replay', async () => {
  const h = await saleHarness({ proOrdersWriteEnabled: true });
  const body = proOrderBody('OK');
  seedProOrderClient(h.database, body.commande.client_id);
  const response = await adminRequest(h, body, '/api/v3/sync/pro-orders');
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.status, 'confirmed');
  assert.equal(result.commande_id, body.commande.commande_id);
  assert.equal(result.document_id, body.document.document_id);
  assert.deepEqual(result.revisions.lignes, Object.fromEntries(body.lignes.map((line) => [line.commande_ligne_id, 1])));
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro WHERE commande_id=?').get(body.commande.commande_id).n, 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro_lignes WHERE commande_id=?').get(body.commande.commande_id).n, 2);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM documents WHERE document_id=?').get(body.document.document_id).n, 1);
  assert.equal(h.database.prepare('SELECT sum(_total_ligne_ttc_centimes) AS cents FROM commandes_pro_lignes WHERE commande_id=?').get(body.commande.commande_id).cents, 4000);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?').get(body.operation_id).n, 4);
  const replay = await adminRequest(h, body, '/api/v3/sync/pro-orders');
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  const duplicate = await adminRequest(h, { ...body, operation_id: 'op:pro-order-duplicate' }, '/api/v3/sync/pro-orders');
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error, 'pro_order_duplicate');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro WHERE commande_id=?').get(body.commande.commande_id).n, 1);
});


test('professional order sync rejects an existing invoice number before writing the bundle', async () => {
  const h = await saleHarness({ proOrdersWriteEnabled: true });
  const body = proOrderBody('DUPLICATE_NUMBER');
  seedProOrderClient(h.database, body.commande.client_id);
  h.database.prepare('INSERT INTO documents (document_id, numero_document, _source_row_number, _source_values_json, _source_import_id, _revision) VALUES (?, ?, 0, ?, ?, 1)')
    .run('TEST_DOC_EXISTING', 'F-EXISTANT-2026-001', '{}', 'fixture');
  body.document.numero_document = 'F-EXISTANT-2026-001';
  const response = await adminRequest(h, body, '/api/v3/sync/pro-orders');
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'pro_order_duplicate');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro_lignes').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM documents').get().n, 1);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='pro-order.save'").get().n, 0);
});

test('professional order sync rejects amount mismatches before writing any row', async () => {
  const h = await saleHarness({ proOrdersWriteEnabled: true });
  const body = proOrderBody('BAD');
  seedProOrderClient(h.database, body.commande.client_id);
  body.document.montant_ttc = '39.99';
  const response = await adminRequest(h, body, '/api/v3/sync/pro-orders');
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'pro_order_document_mismatch');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM commandes_pro_lignes').get().n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM documents').get().n, 0);
});

test('client sync creates and updates atomically with revision checks and idempotent replay', async () => {
  const h = await saleHarness({ clientsWriteEnabled: true });
  const base = {
    type_client: 'professionnel',
    nom_commercial: 'Café de test',
    raison_sociale: 'SAS Café de test',
    siren: '123456789',
    siret: '12345678901234',
    email: 'pro@example.test',
    telephone: '0102030405',
    adresse: '1 rue du Test',
    code_postal: '69000',
    ville: 'Lyon',
    contact_nom: 'Contact test',
    statut: 'actif',
    conditions_paiement: 'comptant',
    remise_habituelle: '0',
    source_contact: 'TEST',
    note: 'Fixture synthétique'
  };
  const post = (body) => adminRequest(h, body, '/api/v3/sync/clients');
  const createBody = { operation_id: 'op:client-create-001', expected_revision: 0,
    client: { client_id: 'TEST_CLIENT_V3_001', ...base } };
  const created = await post(createBody);
  assert.equal(created.status, 200, await created.clone().text());
  const first = await created.json();
  assert.equal(first.idempotent, false);
  assert.equal(first.client_id, 'TEST_CLIENT_V3_001');
  assert.equal(first.revision, 1);
  const stored = h.database.prepare('SELECT nom_commercial, raison_sociale, created_at, _revision, _source_row_number, _source_import_id, _source_values_json FROM clients WHERE client_id=?')
    .get('TEST_CLIENT_V3_001');
  assert.equal(stored.nom_commercial, 'Café de test');
  assert.equal(stored.raison_sociale, 'SAS Café de test');
  assert.equal(stored._revision, 1);
  assert.equal(stored._source_row_number, 0);
  assert.equal(stored._source_import_id, 'api-v3');
  assert.equal(JSON.parse(stored._source_values_json).client_id, 'TEST_CLIENT_V3_001');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?').get(createBody.operation_id).n, 1);

  const replay = await post(createBody);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  assert.equal(h.database.prepare('SELECT _revision FROM clients WHERE client_id=?').get('TEST_CLIENT_V3_001')._revision, 1);

  const updateBody = { operation_id: 'op:client-update-001', expected_revision: 1,
    client: { client_id: 'TEST_CLIENT_V3_001', ...base, raison_sociale: 'SAS Café modifié', created_at: stored.created_at } };
  const updated = await post(updateBody);
  assert.equal(updated.status, 200, await updated.clone().text());
  assert.equal((await updated.json()).revision, 2);
  const afterUpdate = h.database.prepare('SELECT raison_sociale, created_at, _revision FROM clients WHERE client_id=?')
    .get('TEST_CLIENT_V3_001');
  assert.equal(afterUpdate.raison_sociale, 'SAS Café modifié');
  assert.equal(afterUpdate.created_at, stored.created_at);
  assert.equal(afterUpdate._revision, 2);

  const conflict = await post({ operation_id: 'op:client-stale-001', expected_revision: 1,
    client: { client_id: 'TEST_CLIENT_V3_001', ...base, raison_sociale: 'Écrasement interdit', created_at: stored.created_at } });
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, 'client_revision_conflict');
  assert.equal(h.database.prepare('SELECT raison_sociale, _revision FROM clients WHERE client_id=?')
    .get('TEST_CLIENT_V3_001').raison_sociale, 'SAS Café modifié');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE record_id=?').get('TEST_CLIENT_V3_001').n, 2);
});

test('fee upsert is atomic, revision-checked and idempotent across retries', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  const body = {
    operation_id: 'op:worker-fee-0001', expected_revision: 0,
    frais: {
      frais_id: 'TEST_FEE_V3_001', date: '2026-12-05', mission_id: 'TEST_EVENT_20261205',
      stock_mission_id: 'TEST_STOCK_20261205', journee_id: 'TEST_DAY_20261205',
      categorie: 'transport', libelle: 'Parking test', montant: '3,50', mode_paiement: 'CB'
    }
  };
  const post = (payload) => handleRequest(h.request(payload, '/api/v3/sync/fees'), h.env);
  const created = await post(body);
  assert.equal(created.status, 200, await created.clone().text());
  const first = await created.json();
  assert.equal(first.ok, true);
  assert.equal(first.idempotent, false);
  assert.equal(first.revision, 1);
  assert.ok(first.created_at);
  assert.ok(first.updated_at);
  assert.equal(h.database.prepare('SELECT montant_ttc, user_id, _revision FROM frais WHERE frais_id=?')
    .get('TEST_FEE_V3_001').montant_ttc, '3.50');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?')
    .get('op:worker-fee-0001').n, 1);

  const replay = await post(body);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  assert.equal(h.database.prepare('SELECT _revision FROM frais WHERE frais_id=?').get('TEST_FEE_V3_001')._revision, 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE record_id=?').get('TEST_FEE_V3_001').n, 1);

  const updated = await post({
    operation_id: 'op:worker-fee-0002', expected_revision: 1,
    frais: { ...body.frais, montant: '4,50', created_at: h.database.prepare('SELECT created_at FROM frais WHERE frais_id=?')
      .get('TEST_FEE_V3_001').created_at }
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).revision, 2);
  assert.equal(h.database.prepare('SELECT montant_ttc FROM frais WHERE frais_id=?').get('TEST_FEE_V3_001').montant_ttc, '4.50');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE record_id=?').get('TEST_FEE_V3_001').n, 2);

  const legacyStockFee = await post({
    operation_id: 'op:worker-fee-legacy-stock', expected_revision: 0,
    frais: { frais_id: 'TEST_FEE_LEGACY_STOCK_WRITE', mission_id: 'TEST_STOCK_20261205',
      stock_mission_id: 'TEST_STOCK_20261205', montant: '1.25' }
  });
  assert.equal(legacyStockFee.status, 200);
  assert.equal(h.database.prepare('SELECT mission_id, montant_ttc FROM frais WHERE frais_id=?')
    .get('TEST_FEE_LEGACY_STOCK_WRITE').mission_id, 'TEST_STOCK_20261205');
  assert.equal(h.database.prepare('SELECT montant_ttc FROM frais WHERE frais_id=?')
    .get('TEST_FEE_LEGACY_STOCK_WRITE').montant_ttc, '1.25');

  const stale = await post({
    operation_id: 'op:worker-fee-0003', expected_revision: 1,
    frais: { ...body.frais, montant: '5.00' }
  });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, 'fee_revision_conflict');
  assert.equal(h.database.prepare('SELECT montant_ttc, _revision FROM frais WHERE frais_id=?')
    .get('TEST_FEE_V3_001').montant_ttc, '4.50');
});

test('fee write refuses another seller day and malformed amounts without creating operations', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  h.database.prepare(`INSERT INTO utilisateurs
    (user_id, role, actif, _source_row_number, _source_values_json, _source_import_id)
    VALUES ('TEST_USER_OTHER', 'vendeur', 'true', 0, '{}', 'worker-fee-test')`).run();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES ('TEST_DAY_OTHER', 'TEST_EVENT_20261205', 'TEST_STOCK_20261205', '2026-12-06', 'EN_COURS', ?, 0, '{}', 'worker-fee-test')`)
    .run(JSON.stringify([{ user_id: 'TEST_USER_OTHER' }]));
  const foreignFee = {
    operation_id: 'op:worker-fee-foreign', expected_revision: 0,
    frais: { frais_id: 'TEST_FEE_FOREIGN', journee_id: 'TEST_DAY_OTHER', mission_id: 'TEST_EVENT_20261205',
      stock_mission_id: 'TEST_STOCK_20261205', montant_ttc: '1.00' }
  };
  const denied = await handleRequest(h.request(foreignFee, '/api/v3/sync/fees'), h.env);
  assert.equal(denied.status, 404);
  assert.equal((await denied.json()).error, 'fee_context_not_found');

  const malformed = await handleRequest(h.request({
    operation_id: 'op:worker-fee-invalid', expected_revision: 0,
    frais: { frais_id: 'TEST_FEE_INVALID', journee_id: 'TEST_DAY_20261205', montant: '1.234' }
  }, '/api/v3/sync/fees'), h.env);
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error, 'invalid_money');
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='fee.upsert'").get().n, 0);

  const inconsistent = await handleRequest(h.request({
    operation_id: 'op:worker-fee-mismatch', expected_revision: 0,
    frais: { frais_id: 'TEST_FEE_MISMATCH', journee_id: 'TEST_DAY_20261205', montant: '1.00', montant_ttc: '2.00' }
  }, '/api/v3/sync/fees'), h.env);
  assert.equal(inconsistent.status, 400);
  assert.equal((await inconsistent.json()).error, 'fee_amount_mismatch');
});

test('fee bundle rolls back the fee and idempotency row when its change log fails', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  h.database.exec(`CREATE TRIGGER fail_fee_change_log BEFORE INSERT ON change_log
    WHEN NEW.entity_type = 'frais' BEGIN SELECT RAISE(ABORT, 'simulated log failure'); END`);
  const response = await handleRequest(h.request({
    operation_id: 'op:worker-fee-atomic', expected_revision: 0,
    frais: { frais_id: 'TEST_FEE_ATOMIC', journee_id: 'TEST_DAY_20261205',
      mission_id: 'TEST_EVENT_20261205', stock_mission_id: 'TEST_STOCK_20261205', montant_ttc: '2.00' }
  }, '/api/v3/sync/fees'), h.env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'fee_write_failed');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM frais WHERE frais_id=?').get('TEST_FEE_ATOMIC').n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_id='op:worker-fee-atomic'").get().n, 0);
});

function closureBundle(h, operationId = 'op:worker-closure-0001') {
  return {
    operation_id: operationId,
    expected_revisions: { closure: 0, journee: 1, mission_stock: 1,
      movements: { TEST_CLOSURE_MOVE_001: 0 } },
    cloture: {
      salon_id: 'TEST_DAY_20261205', cloture_id: 'TEST_CLOSURE_20261205',
      journee_id: 'TEST_DAY_20261205', mission_id: 'TEST_EVENT_20261205',
      stock_mission_id: 'TEST_STOCK_20261205', date: '2026-12-05',
      date_cloture: '2026-12-05T20:00:00.000Z', statut: 'cloturee',
      especes_comptees: '18.00', cb_sumup: '0.00', autre_paiement: '0.00',
      total_reel: '18.00', total_tickets_calcule: '18.00', ecart: '0.00',
      ca_total_ttc: '18.00', total_frais_ttc: '0.00', note: 'Clôture synthétique',
      created_at: '2026-12-05T20:00:00.000Z'
    },
    movements: [{
      mouvement_stock_id: 'TEST_CLOSURE_MOVE_001', type_mouvement: 'CLOTURE_COMPTE',
      mission_id: 'TEST_EVENT_20261205', stock_mission_id: 'TEST_STOCK_20261205',
      journee_id: 'TEST_DAY_20261205', source_id: 'TEST_CLOSURE_20261205', source_type: 'CLOTURE',
      sku_id: 'TEST_SKU_OC_50', parfum_code: 'TEST_OC', format_cl: 50,
      quantite: 19, quantite_theorique: 19, ecart: 0, statut: 'valide',
      created_at: '2026-12-05T20:00:00.000Z'
    }],
    journee: {
      journee_id: 'TEST_DAY_20261205', mission_id: 'TEST_EVENT_20261205',
      stock_mission_id: 'TEST_STOCK_20261205', date: '2026-12-05', statut: 'cloture',
      cloture_id: 'TEST_CLOSURE_20261205', closed_at: '2026-12-05T20:00:00.000Z',
      vendeurs_autorises: JSON.stringify([{ user_id: 'TEST_USER_JEROME' }])
    },
    mission_stock: {
      mission_id: 'TEST_STOCK_20261205', statut: 'cloture', stock_prepare: true,
      ca_total_ttc: '18.00', total_frais_ttc: '0.00', closed_at: '2026-12-05T20:00:00.000Z'
    }
  };
}

test('closure bundle stays disabled until the isolated business-write gate is explicitly enabled', async () => {
  const h = await saleHarness();
  const response = await handleRequest(h.request(closureBundle(h), '/api/v3/sync/closures'), h.env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'business_write_disabled');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM clotures_journees WHERE cloture_id=?')
    .get('TEST_CLOSURE_20261205').n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='closure.save'").get().n, 0);
});

test('closure bundle atomically writes snapshot, stock counts, day and mission with idempotent revisions', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  const payload = closureBundle(h);
  const post = (body) => handleRequest(h.request(body, '/api/v3/sync/closures'), h.env);
  const created = await post(payload);
  assert.equal(created.status, 200, await created.clone().text());
  const first = await created.json();
  assert.equal(first.status, 'confirmed');
  assert.equal(first.idempotent, false);
  assert.equal(first.cloture_id, 'TEST_CLOSURE_20261205');
  assert.equal(first.movement_count, 1);
  assert.deepEqual(first.revision, {
    'clotures_journees:TEST_DAY_20261205': 1,
    'mouvements_stock:TEST_CLOSURE_MOVE_001': 1,
    'journees_vente:TEST_DAY_20261205': 2,
    'missions_stock:TEST_STOCK_20261205': 2
  });
  assert.equal(h.database.prepare('SELECT statut, total_reel, _revision FROM clotures_journees WHERE salon_id=?')
    .get('TEST_DAY_20261205').total_reel, '18.00');
  assert.equal(h.database.prepare('SELECT statut, cloture_id, _revision FROM journees_vente WHERE journee_id=?')
    .get('TEST_DAY_20261205').statut, 'cloture');
  assert.equal(h.database.prepare('SELECT type_mouvement, quantite, _revision FROM mouvements_stock WHERE mouvement_stock_id=?')
    .get('TEST_CLOSURE_MOVE_001').quantite, '19');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?')
    .get(payload.operation_id).n, 4);

  const replay = await post(payload);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  assert.equal(h.database.prepare('SELECT _revision FROM clotures_journees WHERE salon_id=?')
    .get('TEST_DAY_20261205')._revision, 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?')
    .get(payload.operation_id).n, 4);

  const secondOperation = structuredClone(payload);
  secondOperation.operation_id = 'op:worker-closure-after-close';
  secondOperation.expected_revisions = { closure: 1, journee: 2, mission_stock: 2,
    movements: { TEST_CLOSURE_MOVE_001: 1 } };
  const blocked = await post(secondOperation);
  assert.equal(blocked.status, 404);
  assert.equal((await blocked.json()).error, 'closure_context_not_found');
  assert.equal(h.database.prepare('SELECT _revision FROM clotures_journees WHERE salon_id=?')
    .get('TEST_DAY_20261205')._revision, 1);
});

test('closure bundle rejects unauthorized context, stale day revision and inconsistent cash totals', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  const valid = closureBundle(h);
  const invalidAmounts = structuredClone(valid);
  invalidAmounts.operation_id = 'op:worker-closure-money';
  invalidAmounts.cloture.total_reel = '17.99';
  const amountResponse = await handleRequest(h.request(invalidAmounts, '/api/v3/sync/closures'), h.env);
  assert.equal(amountResponse.status, 400);
  assert.equal((await amountResponse.json()).error, 'closure_amount_mismatch');

  const stale = structuredClone(valid);
  stale.operation_id = 'op:worker-closure-stale';
  stale.expected_revisions.journee = 99;
  const staleResponse = await handleRequest(h.request(stale, '/api/v3/sync/closures'), h.env);
  assert.equal(staleResponse.status, 409);
  assert.equal((await staleResponse.json()).error, 'closure_revision_conflict');

  h.database.prepare(`INSERT INTO utilisateurs
    (user_id, role, actif, _source_row_number, _source_values_json, _source_import_id)
    VALUES ('TEST_USER_OTHER', 'vendeur', 'true', 0, '{}', 'worker-closure-test')`).run();
  h.database.prepare(`UPDATE journees_vente SET vendeurs_autorises='[]' WHERE journee_id='TEST_DAY_20261205'`).run();
  const denied = await handleRequest(h.request({ ...valid, operation_id: 'op:worker-closure-denied' }, '/api/v3/sync/closures'), h.env);
  assert.equal(denied.status, 404);
  assert.equal((await denied.json()).error, 'closure_context_not_found');
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='closure.save'").get().n, 0);
});

test('closure batch rolls back every record if any change-log write fails', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  h.database.exec(`CREATE TRIGGER fail_closure_change_log BEFORE INSERT ON change_log
    WHEN NEW.entity_type = 'clotures_journees' BEGIN SELECT RAISE(ABORT, 'simulated closure log failure'); END`);
  const payload = closureBundle(h);
  const response = await handleRequest(h.request(payload, '/api/v3/sync/closures'), h.env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'closure_write_failed');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM clotures_journees WHERE salon_id=?')
    .get('TEST_DAY_20261205').n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM mouvements_stock WHERE mouvement_stock_id=?')
    .get('TEST_CLOSURE_MOVE_001').n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='closure.save'").get().n, 0);
});

function stockPreparationBundle(h, suffix = '001') {
  const stockId = 'TEST_STOCK_20261205';
  const dayId = 'TEST_DAY_20261205';
  const missionRevision = Number(h.database.prepare('SELECT _revision FROM missions_stock WHERE mission_id=?').get(stockId)._revision);
  const dayRevision = Number(h.database.prepare('SELECT _revision FROM journees_vente WHERE journee_id=?').get(dayId)._revision);
  const movementId = `TEST_PREPARATION_V3_${suffix}`;
  return {
    operation_id: `op:worker-preparation-${suffix}`,
    mission_stock: { mission_id: stockId, statut: 'pret', stock_prepare: true,
      total_bouteilles_preparees: 22, total_50cl_prepare: 11, total_20cl_prepare: 11,
      _server_revision: missionRevision },
    journees: [{ journee_id: dayId, mission_id: 'TEST_EVENT_20261205', stock_mission_id: stockId,
      statut: 'pret', _server_revision: dayRevision }],
    mouvements: [{ mouvement_stock_id: movementId, date_heure: '2026-12-05T09:00:00.000Z',
      mission_id: stockId, stock_mission_id: stockId, journee_id: dayId,
      type_mouvement: 'PREPARATION', sens: 'ENTREE', sku_id: `TEST_SKU_PREPARATION_${suffix}`,
      parfum_code: 'TEST_OC', parfum_nom: 'Orange cannelle — fixture', format_cl: 50,
      quantite: 2, source: 'PREPARATION_STOCK', statut: 'valide', user_id: 'TEST_USER_JEROME',
      _server_revision: 0 }],
    expected_revisions: { mission_stock: missionRevision, days: { [dayId]: dayRevision },
      movements: { [movementId]: 0 } }
  };
}

async function adminRequest(h, body, path = '/api/v3/sync/event-plans') {
  h.database.prepare('UPDATE utilisateurs SET role=? WHERE user_id=?').run('admin', 'TEST_USER_JEROME');
  const token = await signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub: 'TEST_USER_JEROME', role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600
  });
  return handleRequest(new Request(`https://dev.example${path}`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }), h.env);
}

function eventPlanBundle(suffix = '001') {
  const inscriptionId = `TEST_EVENT_PLAN_INS_${suffix}`;
  const eventId = `TEST_EVENT_PLAN_EVT_${suffix}`;
  const dayId = `TEST_EVENT_PLAN_DAY_${suffix}`;
  return {
    operation_id: `op:event-plan-${suffix}`,
    inscription: { inscription_id: inscriptionId, nom: `Évènement fixture ${suffix}`, statut: 'ACCEPTE',
      acceptation: true, evenement_id: eventId, date_debut: '2026-12-20', date_fin: '2026-12-20', source: 'INSCRIPTION' },
    event: { mission_id: eventId, inscription_id: inscriptionId, nom: `Évènement fixture ${suffix}`,
      date_debut: '2026-12-20', date_fin: '2026-12-20', statut: 'prevu', source: 'INSCRIPTION' },
    journees: [{ journee_id: dayId, mission_id: eventId, evenement_id: eventId, stock_mission_id: '',
      date: '2026-12-20', jour_label: 'J1', statut: 'prevu', source: 'INSCRIPTION' }],
    expected_revisions: { inscription: 0, mission: 0, days: { [dayId]: 0 } }
  };
}

test('event plan bundle creates inscription, confirmed event and sale days atomically and replays idempotently', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  const payload = eventPlanBundle();
  const response = await adminRequest(h, payload);
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.status, 'confirmed');
  assert.equal(result.idempotent, false);
  assert.equal(result.inscription_id, payload.inscription.inscription_id);
  assert.equal(result.mission_id, payload.event.mission_id);
  assert.deepEqual(result.revision, {
    [`inscriptions_evenements:${payload.inscription.inscription_id}`]: 1,
    [`missions_vente:${payload.event.mission_id}`]: 1,
    [`journees_vente:${payload.journees[0].journee_id}`]: 1
  });
  assert.equal(h.database.prepare('SELECT evenement_id, _revision FROM inscriptions_evenements WHERE inscription_id=?')
    .get(payload.inscription.inscription_id).evenement_id, payload.event.mission_id);
  const day = h.database.prepare('SELECT mission_id, stock_mission_id, evenement_id, _revision FROM journees_vente WHERE journee_id=?')
    .get(payload.journees[0].journee_id);
  assert.equal(day.mission_id, payload.event.mission_id);
  assert.equal(day.evenement_id, payload.event.mission_id);
  assert.equal(day.stock_mission_id, '');
  assert.equal(Number(day._revision), 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?').get(payload.operation_id).n, 3);

  const replay = await adminRequest(h, payload);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?').get(payload.operation_id).n, 3);

  const collision = structuredClone(payload);
  collision.inscription.nom = 'Contenu différent';
  const conflict = await adminRequest(h, collision);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, 'idempotency_conflict');
});

test('event plan rejects unaccepted events, sellers, stale revisions and modifications to stock-linked days', async () => {
  const sellerHarness = await saleHarness({ businessWritesEnabled: true });
  const unaccepted = eventPlanBundle('UNACCEPTED');
  unaccepted.inscription.statut = 'EN_ATTENTE_REPONSE';
  unaccepted.inscription.acceptation = false;
  const unacceptedResponse = await adminRequest(sellerHarness, unaccepted);
  assert.equal(unacceptedResponse.status, 400);
  assert.equal((await unacceptedResponse.json()).error, 'event_plan_inscription_not_accepted');

  const outsideRange = eventPlanBundle('OUTSIDE_RANGE');
  outsideRange.journees[0].date = '2026-12-21';
  const outsideRangeResponse = await adminRequest(sellerHarness, outsideRange);
  assert.equal(outsideRangeResponse.status, 400);
  assert.equal((await outsideRangeResponse.json()).error, 'event_plan_day_outside_event_dates');

  const deniedHarness = await saleHarness({ businessWritesEnabled: true });
  const denied = await handleRequest(deniedHarness.request(eventPlanBundle('SELLER'), '/api/v3/sync/event-plans'), deniedHarness.env);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error, 'admin_required');

  const h = await saleHarness({ businessWritesEnabled: true });
  const initial = eventPlanBundle('REVISION');
  assert.equal((await adminRequest(h, initial)).status, 200);
  const stale = structuredClone(initial);
  stale.operation_id = 'op:event-plan-stale';
  const staleResponse = await adminRequest(h, stale);
  assert.equal(staleResponse.status, 409);
  assert.equal((await staleResponse.json()).error, 'event_plan_revision_conflict');

  const dayId = initial.journees[0].journee_id;
  h.database.prepare(`UPDATE journees_vente SET stock_mission_id=?, statut=?, _revision=_revision+1 WHERE journee_id=?`)
    .run('TEST_EVENT_PLAN_STOCK', 'pret', dayId);
  const attemptedErase = structuredClone(initial);
  attemptedErase.operation_id = 'op:event-plan-stockday';
  attemptedErase.expected_revisions = { inscription: 1, mission: 1, days: { [dayId]: 2 } };
  attemptedErase.inscription._server_revision = 1;
  attemptedErase.event._server_revision = 1;
  attemptedErase.journees[0]._server_revision = 2;
  const protectedResponse = await adminRequest(h, attemptedErase);
  assert.equal(protectedResponse.status, 409);
  assert.equal((await protectedResponse.json()).error, 'event_plan_revision_conflict');
  assert.equal(h.database.prepare('SELECT stock_mission_id FROM journees_vente WHERE journee_id=?').get(dayId).stock_mission_id,
    'TEST_EVENT_PLAN_STOCK');
});

test('event plan batch rolls back all rows when a change-log insert fails', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  h.database.exec(`CREATE TRIGGER fail_event_plan_change_log BEFORE INSERT ON change_log
    WHEN NEW.entity_type = 'journees_vente' BEGIN SELECT RAISE(ABORT, 'simulated event plan log failure'); END`);
  const payload = eventPlanBundle('ROLLBACK');
  const response = await adminRequest(h, payload);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'event_plan_write_failed');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM inscriptions_evenements WHERE inscription_id=?')
    .get(payload.inscription.inscription_id).n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM missions_vente WHERE mission_id=?')
    .get(payload.event.mission_id).n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM journees_vente WHERE journee_id=?')
    .get(payload.journees[0].journee_id).n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='event-plan.save'").get().n, 0);
});

test('stock preparation saves movements, mission and linked days atomically and replays idempotently', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  const payload = stockPreparationBundle(h);
  const post = (body) => handleRequest(h.request(body, '/api/v3/sync/stock-preparation'), h.env);
  const response = await post(payload);
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.status, 'confirmed');
  assert.equal(result.idempotent, false);
  assert.equal(result.stock_mission_id, 'TEST_STOCK_20261205');
  assert.equal(result.movement_count, 1);
  assert.equal(result.revision['missions_stock:TEST_STOCK_20261205'], 2);
  assert.equal(result.revision['journees_vente:TEST_DAY_20261205'], 2);
  assert.equal(result.revision['mouvements_stock:TEST_PREPARATION_V3_001'], 1);
  assert.equal(h.database.prepare('SELECT statut, total_bouteilles_preparees, _revision FROM missions_stock WHERE mission_id=?')
    .get('TEST_STOCK_20261205').total_bouteilles_preparees, '22');
  assert.equal(h.database.prepare('SELECT statut, _revision FROM journees_vente WHERE journee_id=?')
    .get('TEST_DAY_20261205').statut, 'pret');
  assert.equal(h.database.prepare('SELECT type_mouvement, quantite, user_id, _revision FROM mouvements_stock WHERE mouvement_stock_id=?')
    .get('TEST_PREPARATION_V3_001').user_id, 'TEST_USER_JEROME');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?').get(payload.operation_id).n, 3);

  const replay = await post(payload);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  assert.equal(h.database.prepare('SELECT _revision FROM missions_stock WHERE mission_id=?').get('TEST_STOCK_20261205')._revision, 2);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?').get(payload.operation_id).n, 3);

  const edit = structuredClone(payload);
  edit.operation_id = 'op:worker-preparation-edit';
  edit.expected_revisions = {
    mission_stock: 2,
    days: { TEST_DAY_20261205: 2 },
    movements: { TEST_PREPARATION_V3_001: 1 }
  };
  edit.mission_stock._server_revision = 2;
  edit.journees[0]._server_revision = 2;
  edit.mouvements[0]._server_revision = 1;
  edit.mouvements[0].quantite = 3;
  const edited = await post(edit);
  assert.equal(edited.status, 200, await edited.clone().text());
  assert.equal(h.database.prepare('SELECT quantite, _revision FROM mouvements_stock WHERE mouvement_stock_id=?')
    .get('TEST_PREPARATION_V3_001').quantite, '3');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM mouvements_stock WHERE stock_mission_id=? AND type_mouvement=? AND sku_id=?')
    .get('TEST_STOCK_20261205', 'PREPARATION', 'TEST_SKU_PREPARATION_001').n, 1);
});

test('stock preparation rejects invalid relationships, stale revisions and unauthorized seller assignments', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  const post = (body) => handleRequest(h.request(body, '/api/v3/sync/stock-preparation'), h.env);
  const invalid = stockPreparationBundle(h, 'INVALID');
  invalid.mouvements[0].stock_mission_id = 'TEST_EVENT_20261205';
  const invalidResponse = await post(invalid);
  assert.equal(invalidResponse.status, 400);
  assert.equal((await invalidResponse.json()).error, 'preparation_movement_context_mismatch');

  const stale = stockPreparationBundle(h, 'STALE');
  stale.expected_revisions.mission_stock = 99;
  const staleResponse = await post(stale);
  assert.equal(staleResponse.status, 409);
  assert.equal((await staleResponse.json()).error, 'stock_preparation_revision_conflict');

  const denied = stockPreparationBundle(h, 'DENIED');
  h.database.prepare("UPDATE journees_vente SET vendeurs_autorises='[]' WHERE journee_id='TEST_DAY_20261205'").run();
  const deniedResponse = await post(denied);
  assert.equal(deniedResponse.status, 404);
  assert.equal((await deniedResponse.json()).error, 'stock_preparation_context_not_found');
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='stock-preparation.save'").get().n, 0);
});


test('stock preparation creates a shared mission and attaches days from separate events atomically', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  const stockId = 'TEST_STOCK_NEW_SHARED';
  h.database.prepare("UPDATE journees_vente SET stock_mission_id='' WHERE journee_id='TEST_DAY_20261205'").run();
  h.database.prepare(`INSERT INTO missions_vente
    (mission_id, nom, date_debut, date_fin, statut, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_EVENT_20261206', 'Autre évènement fixture', '2026-12-06', '2026-12-06', 'CONFIRME');
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, '', ?, 'PREVU', '[]', 0, '{}', 'worker-test')`)
    .run('TEST_DAY_20261206', 'TEST_EVENT_20261206', '2026-12-06');

  const dayIds = ['TEST_DAY_20261205', 'TEST_DAY_20261206'];
  const payload = {
    operation_id: 'op:stock-prep-create-shared',
    mission_stock: {
      mission_id: stockId, nom: 'Stock partagé multi-évènements',
      date_debut: '2026-12-05', date_fin: '2026-12-06',
      statut: 'stock_a_preparer', stock_prepare: true,
      total_bouteilles_preparees: 12, responsable_user_id: 'TEST_USER_JEROME',
      source: 'WEBAPP_V3', _server_revision: 0
    },
    journees: dayIds.map((id, index) => ({
      journee_id: id,
      mission_id: index === 0 ? 'TEST_EVENT_20261205' : 'TEST_EVENT_20261206',
      stock_mission_id: stockId,
      date: index === 0 ? '2026-12-05' : '2026-12-06',
      statut: 'PREVU',
      _server_revision: Number(h.database.prepare('SELECT _revision FROM journees_vente WHERE journee_id=?').get(id)._revision)
    })),
    mouvements: [{
      mouvement_stock_id: 'TEST_MOVE_SHARED_PREP',
      mission_id: stockId, stock_mission_id: stockId, journee_id: dayIds[0],
      date_heure: '2026-12-05T09:00:00.000Z', type_mouvement: 'PREPARATION',
      sens: 'ENTREE', sku_id: 'TEST_SKU_OC_50', parfum_code: 'TEST_OC',
      parfum_nom: 'Orange cannelle — fixture', format_cl: 50, quantite: 12,
      source: 'PREPARATION_STOCK', statut: 'valide', user_id: 'TEST_USER_JEROME',
      _server_revision: 0
    }],
    expected_revisions: {
      mission_stock: 0,
      days: Object.fromEntries(dayIds.map((id) => [id, Number(h.database.prepare('SELECT _revision FROM journees_vente WHERE journee_id=?').get(id)._revision)])),
      movements: { TEST_MOVE_SHARED_PREP: 0 }
    }
  };
  const response = await adminRequest(h, payload, '/api/v3/sync/stock-preparation');
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.stock_mission_id, stockId);
  assert.equal(result.day_count, 2);
  assert.equal(result.movement_count, 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM missions_stock WHERE mission_id=?').get(stockId).n, 1);
  assert.equal(h.database.prepare('SELECT stock_mission_id FROM journees_vente WHERE journee_id=?').get(dayIds[1]).stock_mission_id, stockId);
  assert.equal(h.database.prepare('SELECT _revision FROM missions_stock WHERE mission_id=?').get(stockId)._revision, 1);
});

test('stock carry-forward attaches a new event day without duplicating preparation movements', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  h.database.prepare(`INSERT INTO missions_vente
    (mission_id, nom, date_debut, date_fin, statut, _source_row_number, _source_values_json, _source_import_id)
    VALUES ('TEST_EVENT_CARRY', 'Évènement reprise fixture', '2026-12-06', '2026-12-06', 'CONFIRME', 0, '{}', 'worker-test')`).run();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES ('TEST_DAY_CARRY', 'TEST_EVENT_CARRY', '', '2026-12-06', 'PREVU', '[]', 0, '{}', 'worker-test')`).run();
  const mission = h.database.prepare('SELECT _revision FROM missions_stock WHERE mission_id=?').get('TEST_STOCK_20261205');
  const day = h.database.prepare('SELECT _revision FROM journees_vente WHERE journee_id=?').get('TEST_DAY_CARRY');
  const payload = {
    operation_id: 'op:stock-prep-carry-forward',
    mission_stock: { mission_id: 'TEST_STOCK_20261205', statut: 'en_cours', stock_prepare: true,
      _server_revision: Number(mission._revision) },
    journees: [{ journee_id: 'TEST_DAY_CARRY', mission_id: 'TEST_EVENT_CARRY',
      stock_mission_id: 'TEST_STOCK_20261205', date: '2026-12-06', statut: 'PREVU',
      _server_revision: Number(day._revision) }],
    mouvements: [],
    expected_revisions: { mission_stock: Number(mission._revision), days: { TEST_DAY_CARRY: Number(day._revision) }, movements: {} }
  };
  const before = h.database.prepare('SELECT count(*) AS n FROM mouvements_stock WHERE stock_mission_id=?').get('TEST_STOCK_20261205').n;
  const response = await adminRequest(h, payload, '/api/v3/sync/stock-preparation');
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.movement_count, 0);
  assert.equal(h.database.prepare('SELECT stock_mission_id FROM journees_vente WHERE journee_id=?').get('TEST_DAY_CARRY').stock_mission_id, 'TEST_STOCK_20261205');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM mouvements_stock WHERE stock_mission_id=?').get('TEST_STOCK_20261205').n, before);
});

test('stock reapprovisionnement adds positive inbound movements without reopening preparation', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  const payload = stockPreparationBundle(h, 'RESTOCK');
  payload.mouvements[0].type_mouvement = 'REAPPROVISIONNEMENT';
  const response = await adminRequest(h, payload, '/api/v3/sync/stock-preparation');
  assert.equal(response.status, 200, await response.clone().text());
  const movement = h.database.prepare('SELECT type_mouvement, sens, quantite FROM mouvements_stock WHERE mouvement_stock_id=?')
    .get(payload.mouvements[0].mouvement_stock_id);
  assert.deepEqual({ ...movement }, { type_mouvement: 'REAPPROVISIONNEMENT', sens: 'ENTREE', quantite: '2' });
});

test('stock preparation batch rolls back all rows if a change-log insert fails', async () => {
  const h = await saleHarness({ businessWritesEnabled: true });
  h.database.exec(`CREATE TRIGGER fail_preparation_change_log BEFORE INSERT ON change_log
    WHEN NEW.entity_type = 'mouvements_stock' BEGIN SELECT RAISE(ABORT, 'simulated preparation log failure'); END`);
  const payload = stockPreparationBundle(h, 'ROLLBACK');
  const response = await handleRequest(h.request(payload, '/api/v3/sync/stock-preparation'), h.env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'stock_preparation_write_failed');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM mouvements_stock WHERE mouvement_stock_id=?')
    .get('TEST_PREPARATION_V3_ROLLBACK').n, 0);
  assert.equal(h.database.prepare('SELECT _revision FROM missions_stock WHERE mission_id=?').get('TEST_STOCK_20261205')._revision, 1);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='stock-preparation.save'").get().n, 0);
});

test('seller change feed returns only visible records and advances over hidden changes', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_DAY_FOREIGN', 'TEST_EVENT_FOREIGN', 'TEST_STOCK_FOREIGN', '2026-12-07', 'EN_COURS',
      JSON.stringify([{ user_id: 'TEST_USER_OTHER' }]));
  h.database.prepare(`INSERT INTO transactions
    (transaction_id, mission_id, stock_mission_id, journee_id, user_id,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_TX_FOREIGN', 'TEST_EVENT_FOREIGN', 'TEST_STOCK_FOREIGN', 'TEST_DAY_FOREIGN', 'TEST_USER_JEROME');
  h.database.prepare(`INSERT INTO clients
    (client_id, nom_commercial, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, 0, '{}', 'worker-test')`).run('TEST_CLIENT_PRIVATE', 'Client confidentiel fixture');
  const log = h.database.prepare(`INSERT INTO change_log
    (entity_type, record_id, change_type, revision, changed_at) VALUES (?, ?, 'upsert', 1, ?)`);
  log.run('catalogue', 'TEST_SKU_OC_50', '2026-12-06T00:00:01Z');
  log.run('transactions', 'TEST_TX_20261205_001', '2026-12-06T00:00:02Z');
  log.run('transactions', 'TEST_TX_FOREIGN', '2026-12-06T00:00:03Z');
  log.run('clients', 'TEST_CLIENT_PRIVATE', '2026-12-06T00:00:04Z');

  const getChanges = (token) => handleRequest(new Request('https://dev.example/api/v3/changes?cursor=0&limit=10', {
    headers: { authorization: `Bearer ${token}` }
  }), h.env);
  const sellerResponse = await getChanges(h.token);
  assert.equal(sellerResponse.status, 200);
  const seller = await sellerResponse.json();
  assert.deepEqual(seller.changes.map((change) => change.record_id), ['TEST_SKU_OC_50', 'TEST_TX_20261205_001']);
  assert.equal(seller.scanned_count, 4);
  assert.equal(seller.next_cursor, 4);
  assert.equal(seller.has_more, false);

  h.database.prepare('UPDATE utilisateurs SET role=? WHERE user_id=?').run('admin', 'TEST_USER_JEROME');
  const adminToken = await signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub: 'TEST_USER_JEROME', role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600
  });
  const adminResponse = await getChanges(adminToken);
  assert.equal(adminResponse.status, 200);
  const admin = await adminResponse.json();
  assert.equal(admin.changes.length, 4);
  assert.equal(admin.next_cursor, 4);
});

test('seller core-data reads preserve V2 table keys and use bounded keyset pagination', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO catalogue
    (sku_id, parfum_code, parfum_nom, format_cl, gamme_tarif, actif, ordre_affichage,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_SKU_ZZ_20', 'TEST_ZZ', 'Fixture deuxième produit', '20', 'standard', 'true', '2');

  const get = (search) => handleRequest(new Request(`https://dev.example/api/v3/core-data?${search}`, {
    headers: { authorization: `Bearer ${h.token}` }
  }), h.env);
  const firstResponse = await get(new URLSearchParams({ tables: 'catalogue', limit: '1' }));
  assert.equal(firstResponse.status, 200);
  const first = await firstResponse.json();
  assert.equal(first.api_mode, 'getCoreData');
  assert.equal(first.catalogue.length, 1);
  assert.equal(first.catalogue[0].sku_id, 'TEST_SKU_OC_50');
  assert.equal(first.catalogue[0].format_cl, 50);
  assert.equal(first.catalogue[0].actif, true);
  assert.equal(first.catalogue[0]._source_values_json, undefined);
  assert.equal(first.pagination.catalogue.has_more, true);

  const nextCursor = JSON.stringify({ catalogue: first.pagination.catalogue.next_cursor });
  const secondResponse = await get(new URLSearchParams({ tables: 'catalogue', limit: '1', cursor: nextCursor }));
  const second = await secondResponse.json();
  assert.equal(second.catalogue[0].sku_id, 'TEST_SKU_ZZ_20');
  assert.equal(second.pagination.catalogue.has_more, false);
});

test('seller core-data is restricted to their authorized days and blocks private tables', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_DAY_OTHER', 'TEST_EVENT_OTHER', 'TEST_STOCK_OTHER', '2026-12-06', 'EN_COURS', '[]');
  const get = (search) => handleRequest(new Request(`https://dev.example/api/v3/core-data?${search}`, {
    headers: { authorization: `Bearer ${h.token}` }
  }), h.env);

  const days = await get(new URLSearchParams({ tables: 'journees' }));
  assert.equal(days.status, 200);
  assert.deepEqual((await days.json()).journees.map((day) => day.journee_id), ['TEST_DAY_20261205']);

  const clients = await get(new URLSearchParams({ tables: 'clients' }));
  assert.equal(clients.status, 403);
  assert.equal((await clients.json()).error, 'table_not_authorized');
});

test('core-data exposes server revisions only to administrators when explicitly requested', async () => {
  const h = await saleHarness();
  const sellerResponse = await handleRequest(new Request('https://dev.example/api/v3/core-data?tables=catalogue&include_revisions=1', {
    headers: { authorization: `Bearer ${h.token}` }
  }), h.env);
  assert.equal(sellerResponse.status, 403);
  assert.equal((await sellerResponse.json()).error, 'revisions_admin_only');

  h.database.prepare('UPDATE utilisateurs SET role=? WHERE user_id=?').run('admin', 'TEST_USER_JEROME');
  const adminToken = await signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub: 'TEST_USER_JEROME', role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600
  });
  const adminResponse = await handleRequest(new Request('https://dev.example/api/v3/core-data?tables=missions&include_revisions=true', {
    headers: { authorization: `Bearer ${adminToken}` }
  }), h.env);
  assert.equal(adminResponse.status, 200);
  const result = await adminResponse.json();
  assert.ok(result.missions.length > 0);
  const expected = Number(h.database.prepare('SELECT _revision FROM missions_vente LIMIT 1').get()._revision);
  assert.equal(result.missions[0]._server_revision, expected);

  const defaultResponse = await handleRequest(new Request('https://dev.example/api/v3/core-data?tables=missions', {
    headers: { authorization: `Bearer ${adminToken}` }
  }), h.env);
  const defaultResult = await defaultResponse.json();
  assert.equal(defaultResult.missions[0]._server_revision, undefined);
});

test('quick-sale read returns catalog, selected shared-stock context and paid day totals without stock history', async () => {
  const h = await saleHarness();
  h.database.prepare(`UPDATE transactions SET statut=?, paiement_statut=?, mode_paiement=?,
    montant_esp=?, montant_cb=?, montant_chq=? WHERE transaction_id=?`)
    .run('validee', 'PAYE', 'MIXTE', '10.00', '5.00', '3.00', 'TEST_TX_20261205_001');
  h.database.prepare(`INSERT INTO transactions
    (transaction_id, mission_id, stock_mission_id, journee_id, user_id, statut, paiement_statut,
     total_encaisse_ttc, mode_paiement, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_TX_PENDING', 'TEST_EVENT_20261205', 'TEST_STOCK_20261205', 'TEST_DAY_20261205',
      'TEST_USER_JEROME', 'paiement_en_attente', 'en_attente', '27.00', 'CB');

  const response = await handleRequest(new Request(
    'https://dev.example/api/v3/vente-rapide-data?stock_mission_id=TEST_STOCK_20261205&journee_id=TEST_DAY_20261205',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.api_mode, 'getVenteRapideData');
  assert.equal(result.context_missing, false);
  assert.equal(result.stock_mission_id, 'TEST_STOCK_20261205');
  assert.equal(result.journee_id, 'TEST_DAY_20261205');
  assert.equal(result.stockMission.mission_id, 'TEST_STOCK_20261205');
  assert.equal(result.catalogue[0].format_cl, 50);
  assert.equal(result.catalogue[0].actif, true);
  assert.equal(result.stock_preview_available, true);
  assert.deepEqual(result.stock_by_sku, { TEST_SKU_OC_50: 19 });
  assert.equal(result.offresVente.length, 0);
  assert.deepEqual(result.transactions.map((transaction) => transaction.transaction_id), ['TEST_TX_20261205_001']);
  assert.equal(result.resume.ca_jour_ttc, 18);
  assert.deepEqual(result.resume.by_payment, { ESP: 10, CB: 5, CHQ: 3 });
  assert.equal(result.tables.mouvementsStock.length, 0);
  assert.equal(result.mouvements_stock_loaded, false);
});

test('quick-sale stock preview applies active same-day movements and excludes cancelled rows', async () => {
  const h = await saleHarness();
  const insert = h.database.prepare(`INSERT INTO mouvements_stock
    (mouvement_stock_id, mission_id, stock_mission_id, journee_id, sku_id, type_mouvement,
     sens, quantite, statut, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{}', 'worker-stock-preview-test')`);
  insert.run('TEST_PREVIEW_REAPPRO', 'TEST_EVENT_20261205', 'TEST_STOCK_20261205',
    'TEST_DAY_20261205', 'TEST_SKU_OC_50', 'REAPPRO', 'ENTREE', 2, 'valide');
  insert.run('TEST_PREVIEW_CANCELLED', 'TEST_EVENT_20261205', 'TEST_STOCK_20261205',
    'TEST_DAY_20261205', 'TEST_SKU_OC_50', 'PERTE', 'SORTIE', 50, 'annulee');

  const response = await handleRequest(new Request(
    'https://dev.example/api/v3/vente-rapide-data?stock_mission_id=TEST_STOCK_20261205&journee_id=TEST_DAY_20261205',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.stock_by_sku.TEST_SKU_OC_50, 21);
  assert.equal(result.tables.mouvementsStock.length, 0);
  assert.equal(result.mouvements_stock_loaded, false);
});

test('quick-sale read does not reveal or select a day outside the seller assignment', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO missions_stock
    (mission_id, nom, statut, stock_prepare, closed_at, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, '', 0, '{}', 'worker-test')`)
    .run('TEST_STOCK_PRIVATE', 'Private fixture mission', 'EN_COURS', 'true');
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_DAY_PRIVATE', 'TEST_EVENT_PRIVATE', 'TEST_STOCK_PRIVATE', '2026-12-05', 'EN_COURS', '[]');

  const response = await handleRequest(new Request(
    'https://dev.example/api/v3/vente-rapide-data?stock_mission_id=TEST_STOCK_PRIVATE&journee_id=TEST_DAY_PRIVATE',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.context_missing, true);
  assert.equal(result.stockMission, null);
  assert.deepEqual(result.stock_by_sku, {});
  assert.equal(result.stock_preview_available, false);
  assert.equal(result.journee, null);
  assert.equal(result.transactions.length, 0);
  assert.equal(result.catalogue.length, 1);
});

test('quick-sale totals stay complete when the transaction preview is capped at 500 rows', async () => {
  const h = await saleHarness();
  const insert = h.database.prepare(`INSERT INTO transactions
    (transaction_id, mission_id, stock_mission_id, journee_id, user_id, statut, paiement_statut,
     total_encaisse_ttc, mode_paiement, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, 'validee', 'PAYE', '1.00', 'ESP', 0, '{}', 'worker-test')`);
  for (let index = 0; index < 500; index += 1) {
    insert.run(`TEST_TX_VOLUME_${String(index).padStart(3, '0')}`, 'TEST_EVENT_20261205',
      'TEST_STOCK_20261205', 'TEST_DAY_20261205', 'TEST_USER_JEROME');
  }
  h.database.prepare(`UPDATE transactions SET statut='validee', paiement_statut='PAYE'
    WHERE transaction_id='TEST_TX_20261205_001'`).run();

  const response = await handleRequest(new Request(
    'https://dev.example/api/v3/vente-rapide-data?journee_id=TEST_DAY_20261205',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.transactions.length, 500);
  assert.equal(result.transactions_count, 501);
  assert.equal(result.transactions_truncated, true);
  assert.equal(result.resume.nb_transactions, 501);
  assert.equal(result.resume.ca_jour_ttc, 518);
  assert.equal(result.resume.by_payment.ESP, 500);
  assert.equal(result.resume.by_payment.ESPECES, 18);
  assert.equal(result.transactions_pagination.has_more, true);
  assert.ok(result.transactions_pagination.next_cursor);

  const nextResponse = await handleRequest(new Request(
    `https://dev.example/api/v3/vente-rapide-data?journee_id=TEST_DAY_20261205&transactions_cursor=${encodeURIComponent(result.transactions_pagination.next_cursor)}`,
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  const next = await nextResponse.json();
  assert.equal(next.transactions.length, 1);
  assert.equal(next.transactions_pagination.has_more, false);
  assert.equal(next.transactions_pagination.next_cursor, null);
  assert.equal(next.resume.nb_transactions, 501);
});

test('collective-goal scope matches V2 for cancelled, late and configured days', async () => {
  const h = await saleHarness();
  const { today } = seedCollectiveGoalSales(h.database);
  const response = await handleRequest(new Request(
    'https://dev.example/api/v3/collective-goal?goal_id=noel-2026',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.available, true);
  assert.equal(result.goal_id, 'noel-2026');
  assert.equal(result.amount, 85.67);
  assert.equal(result.target_index, 3);
  assert.equal(result.target, 40);
  assert.equal(result.percent, 214);
  assert.equal(result.remaining, 0);
  assert.equal(result.complete, true);
  assert.equal(result.transaction_count, 4);
  assert.equal(result.eligible_day_count, 3);
  assert.equal(result.daily_date, today);
  assert.deepEqual(result.contributions, { U_ANTHONY: 12, U_JEROME: 15.67, U_WILL: 58 });
  assert.deepEqual(result.daily_contributions, { U_ANTHONY: 12, U_JEROME: 15.67, U_WILL: 0 });
});

test('collective-goal seller detail preserves mixed-payment legacy totals and counts box contents', async () => {
  const h = await saleHarness();
  seedCollectiveGoalSales(h.database);
  const response = await handleRequest(new Request(
    'https://dev.example/api/v3/collective-goal/seller-details?goal_id=noel-2026&seller_id=U_JEROME',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.available, true);
  assert.equal(result.seller_id, 'U_JEROME');
  assert.equal(result.periods.total.revenue, 15.67);
  assert.equal(result.periods.total.cash, 5.67);
  assert.equal(result.periods.total.card, 10);
  assert.equal(result.periods.total.other, 0);
  assert.deepEqual(result.periods.total.bottles, { '20': 2, '50': 1 });
  assert.equal(result.periods.total.products.length, 3);
  assert.equal(result.periods.daily.revenue, 15.67);

  const willResponse = await handleRequest(new Request(
    'https://dev.example/api/v3/collective-goal/seller-details?goal_id=noel-2026&seller_id=U_WILL',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(willResponse.status, 200);
  const will = await willResponse.json();
  assert.equal(will.periods.total.revenue, 58);
  assert.equal(will.periods.daily.revenue, 0);
  assert.deepEqual(will.periods.total.bottles, { '20': 1, '50': 0 });

  const denied = await handleRequest(new Request(
    'https://dev.example/api/v3/collective-goal/seller-details?goal_id=noel-2026&seller_id=U_OTHER',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(denied.status, 400);
  assert.equal((await denied.json()).error, 'seller_not_available');
});

test('collective-goal summary preserves all legacy transaction amount fallbacks', async () => {
  const h = await saleHarness();
  seedCollectiveGoalSales(h.database);
  h.database.prepare(`UPDATE transactions
    SET total_encaisse_ttc='', total_catalogue_ttc='', _source_values_json=?
    WHERE transaction_id=?`).run(JSON.stringify({
      headers: ['total_encaisse', 'total_catalogue'], values: ['12,34', '30,00']
    }), 'GOAL_TX_ANTHONY');

  const summary = await handleRequest(new Request(
    'https://dev.example/api/v3/collective-goal?goal_id=noel-2026',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(summary.status, 200);
  const result = await summary.json();
  assert.equal(result.amount, 86.01);
  assert.equal(result.contributions.U_ANTHONY, 12.34);

  const detail = await handleRequest(new Request(
    'https://dev.example/api/v3/collective-goal/seller-details?goal_id=noel-2026&seller_id=U_ANTHONY',
    { headers: { authorization: `Bearer ${h.token}` } }
  ), h.env);
  assert.equal(detail.status, 200);
  assert.equal((await detail.json()).periods.total.revenue, 12.34);
});

test('collective-goal filter normalizes precomposed and decomposed French status accents', async () => {
  const h = await saleHarness();
  seedCollectiveGoalSales(h.database);
  h.database.prepare('UPDATE transactions SET statut=?, paiement_statut=? WHERE transaction_id=?')
    .run('clo\u0302ture\u0301e', '', 'GOAL_TX_ANTHONY');
  const response = await handleRequest(new Request(
    'https://dev.example/api/v3/collective-goal?goal_id=noel-2026',
    { headers: { authorization: 'Bearer ' + h.token } }
  ), h.env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).amount, 85.67);
  h.database.prepare('UPDATE transactions SET statut=?, paiement_statut=? WHERE transaction_id=?')
    .run('CLÔTURÉE', '', 'GOAL_TX_ANTHONY');
  const uppercase = await handleRequest(new Request(
    'https://dev.example/api/v3/collective-goal?goal_id=noel-2026',
    { headers: { authorization: 'Bearer ' + h.token } }
  ), h.env);
  assert.equal(uppercase.status, 200);
  assert.equal((await uppercase.json()).amount, 85.67);
});

test('seller user listing omits email and exposes active profiles only', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO utilisateurs
    (user_id, nom, email, role, actif, note, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_USER_INACTIVE', 'Vendeur inactif', 'private@example.invalid', 'vendeur', 'false', 'fixture');
  const response = await handleRequest(new Request('https://dev.example/api/v3/core-data?tables=utilisateurs', {
    headers: { authorization: `Bearer ${h.token}` }
  }), h.env);
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(result.utilisateurs, [{
    user_id: 'TEST_USER_JEROME', nom: 'Vendeur synthétique', role: 'vendeur', actif: true
  }]);
});

test('core-data requires an active D1 user whose role matches the signed identity', async () => {
  const h = await saleHarness();
  h.database.prepare('UPDATE utilisateurs SET actif = ? WHERE user_id = ?').run('false', 'TEST_USER_JEROME');
  const response = await handleRequest(new Request('https://dev.example/api/v3/core-data?tables=catalogue', {
    headers: { authorization: `Bearer ${h.token}` }
  }), h.env);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'user_not_authorized');
});

test('CORS reflects only exact origins and one-label Pages preview subdomains', async () => {
  const env = {
    DB: { prepare: (sql) => ({ first: async () => sql.includes('schema_versions')
      ? { version: '0001' } : { ready: 1 } }) },
    CORS_ORIGINS: [
      'https://lugdurum-test.example',
      'https://lugdurum-v3-preprod.pages.dev',
      'https://*.lugdurum-v3-preprod.pages.dev'
    ].join(',')
  };

  const accepted = await handleRequest(new Request('https://dev.example/api/v3/health', {
    headers: { Origin: 'https://lugdurum-test.example' }
  }), env);
  assert.equal(accepted.headers.get('access-control-allow-origin'), 'https://lugdurum-test.example');

  for (const origin of [
    'https://lugdurum-v3-preprod.pages.dev',
    'https://v3-preprod.lugdurum-v3-preprod.pages.dev',
    'https://a1b2c3d4.lugdurum-v3-preprod.pages.dev'
  ]) {
    const preflight = await handleRequest(new Request('https://dev.example/api/v3/health', {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' }
    }), env);
    assert.equal(preflight.status, 204, origin);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  }

  for (const origin of [
    'https://lugdurum-v3-preprod.pages.dev.evil.example',
    'https://nested.a1b2c3d4.lugdurum-v3-preprod.pages.dev',
    'http://a1b2c3d4.lugdurum-v3-preprod.pages.dev'
  ]) {
    const rejected = await handleRequest(new Request('https://dev.example/api/v3/health', {
      headers: { Origin: origin }
    }), env);
    assert.equal(rejected.status, 403, origin);
    assert.equal((await rejected.json()).error, 'origin_not_allowed');
  }
});

test('sale write route stays disabled unless the isolated development gate is enabled', async () => {
  const h = await saleHarness({ enabled: false });
  const response = await h.post(h.body());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'sale_write_disabled');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?').get('TEST_TX_V3_002').n, 0);
});

test('sale context accepts an exact legacy scalar seller assignment only', async () => {
  const authorized = await saleHarness();
  authorized.database.prepare('UPDATE journees_vente SET vendeurs_autorises=? WHERE journee_id=?')
    .run('TEST_USER_JEROME', 'TEST_DAY_20261205');
  const accepted = await authorized.post(authorized.body());
  assert.equal(accepted.status, 201, authorized.env.DB.lastBatchError || 'exact legacy seller was rejected');

  const denied = await saleHarness();
  denied.database.prepare('UPDATE journees_vente SET vendeurs_autorises=? WHERE journee_id=?')
    .run('ANOTHER_SYNTHETIC_USER', 'TEST_DAY_20261205');
  const rejected = await denied.post(denied.body());
  assert.equal(rejected.status, 409);
  assert.equal((await rejected.json()).error, 'sale_context_not_valid');
  assert.equal(denied.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?')
    .get('TEST_TX_V3_002').n, 0);
});

test('sale bundle writes transaction, lines, movements, idempotency and change cursor atomically', async () => {
  const h = await saleHarness();
  const first = await h.post(h.body());
  assert.equal(first.status, 201, h.env.DB.lastBatchError || 'batch did not return a diagnostic');
  const created = await first.json();
  assert.equal(created.status, 'confirmed');
  assert.equal(created.idempotent, false);
  assert.equal(created.line_count, 1);
  assert.equal(created.movement_count, 1);
  assert.ok(created.server_cursor > 0);

  const duplicate = await h.post(h.body());
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).idempotent, true);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?').get('TEST_TX_V3_002').n, 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM ventes_lignes WHERE transaction_id=?').get('TEST_TX_V3_002').n, 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM mouvements_stock WHERE transaction_id=?').get('TEST_TX_V3_002').n, 1);
  assert.equal(h.database.prepare('SELECT note FROM mouvements_stock WHERE transaction_id=?').get('TEST_TX_V3_002').note, 'Ligne test fixture');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?').get('op:worker-sale-0002').n, 3);
  assert.equal(h.database.prepare('SELECT server_cursor FROM sync_operations WHERE operation_id=?').get('op:worker-sale-0002').server_cursor, created.server_cursor);
});

test('sale route refuses a quantity above the remaining SKU stock without partial writes', async () => {
  const h = await saleHarness();
  h.database.prepare('UPDATE mouvements_stock SET quantite=? WHERE mouvement_stock_id=?')
    .run('1', 'TEST_PREPARATION_20261205_001');
  const response = await h.post(h.body());
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'stock_conflict');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM sync_operations WHERE operation_id=?')
    .get('op:worker-sale-0002').n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?')
    .get('TEST_TX_V3_002').n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM ventes_lignes WHERE transaction_id=?')
    .get('TEST_TX_V3_002').n, 0);
});

test('two simultaneous sellers cannot consume the same last bottle', async () => {
  const h = await saleHarness();
  h.database.prepare('UPDATE mouvements_stock SET quantite=? WHERE mouvement_stock_id=?')
    .run('2', 'TEST_PREPARATION_20261205_001');

  const responses = await Promise.all([h.post(h.body('A1')), h.post(h.body('B1'))]);
  const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
  assert.deepEqual(statuses, [201, 409]);
  const rejected = responses.find((response) => response.status === 409);
  assert.equal((await rejected.json()).error, 'stock_conflict');
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM transactions WHERE transaction_id LIKE 'TEST_TX_V3_%'").get().n, 1);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM mouvements_stock WHERE type_mouvement='vente' AND transaction_id LIKE 'TEST_TX_V3_%'").get().n, 1);
});

test('day two stock comes only from its closure report, never from day one preparation', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_DAY_20261206', 'TEST_EVENT_20261205', 'TEST_STOCK_20261205', '2026-12-06', 'EN_COURS',
      JSON.stringify([{ user_id: 'TEST_USER_JEROME' }]));
  h.database.prepare(`INSERT INTO mouvements_stock
    (mouvement_stock_id, stock_mission_id, journee_id, to_journee_id, type_mouvement,
     sku_id, quantite, statut, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_REPORT_DAY_2', 'TEST_STOCK_20261205', 'TEST_DAY_20261206', 'TEST_DAY_20261206',
      'REPORT_CLOTURE', 'TEST_SKU_OC_50', '1', 'valide');

  const response = await h.post(h.body('DAY2', 'TEST_DAY_20261206'));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).status, 'confirmed');
});

test('day two sale is held for reconciliation when the closure report is missing', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id, mission_id, stock_mission_id, date, statut, vendeurs_autorises,
     _source_row_number, _source_values_json, _source_import_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, '{}', 'worker-test')`)
    .run('TEST_DAY_20261206', 'TEST_EVENT_20261205', 'TEST_STOCK_20261205', '2026-12-06', 'EN_COURS',
      JSON.stringify([{ user_id: 'TEST_USER_JEROME' }]));
  const response = await h.post(h.body('DAY2_NO_REPORT', 'TEST_DAY_20261206'));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'stock_conflict');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?')
    .get('TEST_TX_V3_DAY2_NO_REPORT').n, 0);
});

test('sale writes reject unverified SumUp returns and invalid mixed-payment splits', async () => {
  const h = await saleHarness();
  const sumup = h.body();
  sumup.transaction.mode_paiement = 'CB';
  sumup.transaction.paiement_provider = 'SUMUP';
  sumup.transaction.sumup_foreign_tx_id = 'SUMUP_UNVERIFIED';
  const sumupResponse = await h.post(sumup);
  assert.equal(sumupResponse.status, 409);
  assert.equal((await sumupResponse.json()).error, 'payment_verification_required');

  const mixed = h.body();
  mixed.transaction.mode_paiement = 'MIXTE';
  mixed.transaction.source = 'WEBAPP_MIXTE';
  mixed.transaction.montant_esp = 10;
  mixed.transaction.montant_cb = 5;
  mixed.transaction.montant_chq = 0;
  const mixedResponse = await h.post(mixed);
  assert.equal(mixedResponse.status, 400);
  assert.equal((await mixedResponse.json()).error, 'invalid_mixed_payment');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?').get('TEST_TX_V3_002').n, 0);
});

test('sale route accepts explicit external CB and a fully matched mixed payment', async () => {
  const cardHarness = await saleHarness();
  const card = cardHarness.body();
  card.transaction.mode_paiement = 'CB';
  card.transaction.paiement_provider = 'EXTERNE';
  card.transaction.source = 'WEBAPP_CB_MANUEL';
  card.transaction.note = 'CB encaissée sur un autre appareil, confirmée manuellement.';
  const cardResponse = await cardHarness.post(card);
  assert.equal(cardResponse.status, 201);

  const mixedHarness = await saleHarness();
  const mixed = mixedHarness.body();
  mixed.transaction.mode_paiement = 'MIXTE';
  mixed.transaction.paiement_provider = 'EXTERNE';
  mixed.transaction.source = 'WEBAPP_MIXTE';
  mixed.transaction.note = 'Part CB encaissée sur un autre appareil.';
  mixed.transaction.montant_esp = 10;
  mixed.transaction.montant_cb = 8;
  mixed.transaction.montant_chq = 0;
  const mixedResponse = await mixedHarness.post(mixed);
  assert.equal(mixedResponse.status, 201);
});

test('sale context guard blocks a non-authorized seller and leaves no partial writes', async () => {
  const h = await saleHarness();
  h.database.prepare('UPDATE journees_vente SET vendeurs_autorises=? WHERE journee_id=?')
    .run(JSON.stringify([{ user_id: 'OTHER_USER' }]), 'TEST_DAY_20261205');
  const response = await h.post(h.body());
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'sale_context_not_valid');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM sync_operations WHERE operation_id=?').get('op:worker-sale-0002').n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?').get('TEST_TX_V3_002').n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM ventes_lignes WHERE transaction_id=?').get('TEST_TX_V3_002').n, 0);
});

test('sale batch rolls back all rows if any movement id collides', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO mouvements_stock
    (mouvement_stock_id, _source_row_number, _source_values_json, _source_import_id)
    VALUES (?,0,'{}','test')`).run('MVT_TEST_TX_V3_002_L01_VENTE');
  const response = await h.post(h.body());
  assert.equal(response.status, 503);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM sync_operations WHERE operation_id=?').get('op:worker-sale-0002').n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM transactions WHERE transaction_id=?').get('TEST_TX_V3_002').n, 0);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM ventes_lignes WHERE transaction_id=?').get('TEST_TX_V3_002').n, 0);
});


test('dashboard summary is admin-only and aggregates current business-year metrics without raw history', async () => {
  const harness = await saleHarness({ enabled: false });
  const url = 'https://dev.example/api/v3/dashboard-summary?year=2026';
  const sellerResponse = await handleRequest(new Request(url, {
    headers: { authorization: 'Bearer ' + harness.token }
  }), harness.env);
  assert.equal(sellerResponse.status, 403);
  assert.equal((await sellerResponse.json()).error, 'admin_required');
  const sellerDetailsResponse = await handleRequest(new Request(
    'https://dev.example/api/v3/dashboard-details?year=2026',
    { headers: { authorization: 'Bearer ' + harness.token } }
  ), harness.env);
  assert.equal(sellerDetailsResponse.status, 403);
  assert.equal((await sellerDetailsResponse.json()).error, 'admin_required');

  harness.database.prepare("UPDATE utilisateurs SET role='admin' WHERE user_id=?")
    .run('TEST_USER_JEROME');
  const adminToken = await signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub: 'TEST_USER_JEROME', role: 'admin',
    exp: Math.floor(Date.now() / 1000) + 3600
  });
  const request = () => handleRequest(new Request(url, {
    headers: { authorization: 'Bearer ' + adminToken }
  }), harness.env);
  const invalidYear = await handleRequest(new Request(
    'https://dev.example/api/v3/dashboard-summary?year=20x6',
    { headers: { authorization: 'Bearer ' + adminToken } }
  ), harness.env);
  assert.equal(invalidYear.status, 400);
  assert.equal((await invalidYear.json()).error, 'invalid_year');
  const invalidDetailsYear = await handleRequest(new Request(
    'https://dev.example/api/v3/dashboard-details?year=20x6',
    { headers: { authorization: 'Bearer ' + adminToken } }
  ), harness.env);
  assert.equal(invalidDetailsYear.status, 400);

  harness.database.prepare(
    "INSERT INTO transactions (transaction_id, date_heure, user_id, mode_paiement, paiement_statut, " +
    "total_catalogue_ttc, total_encaisse_ttc, statut, detail_ticket, _source_row_number, _source_values_json, _source_import_id) " +
    "VALUES ('TEST_DASH_TX_STRING', '2026-12-06T09:00:00+01:00', 'TEST_USER_JEROME', 'ESP', 'PAYE', " +
    "'1.00', '1.00', 'validee', ?, 0, '{}', 'dashboard-details-test')"
  ).run(JSON.stringify(['legacy text item']));

  const baselineResponse = await request();
  assert.equal(baselineResponse.status, 200);
  const baseline = (await baselineResponse.json()).summary;
  const baselineDetailsResponse = await handleRequest(new Request(
    'https://dev.example/api/v3/dashboard-details?year=2026',
    { headers: { authorization: 'Bearer ' + adminToken } }
  ), harness.env);
  assert.equal(baselineDetailsResponse.status, 200);
  const baselineDetails = (await baselineDetailsResponse.json()).details;
  assert.equal(baseline.wix_available, false);
  assert.equal(baseline.wix_status, 'schema_missing');
  assert.equal(baselineDetails.wix_available, false);
  assert.equal(baselineDetails.wix_status, 'schema_missing');

  harness.database.prepare(
    "INSERT INTO commandes_pro (commande_id, date_commande, date_livraison_prevue, statut, montant_total_ttc, " +
    "paiement_statut, _source_row_number, _source_values_json, _source_import_id) " +
    "VALUES ('TEST_DASH_PRO_PAID', '2026-12-01', '2026-12-07', 'livree', '30.00', 'PAYE', 0, '{}', 'dashboard-summary-test'), " +
    "('TEST_DASH_PRO_PENDING', '2026-12-02', '2026-12-08', 'en_preparation', '900.00', 'EN_ATTENTE', 0, '{}', 'dashboard-summary-test')"
  ).run();

  // Migration 0009 is applied only to this in-memory fixture in this test.
  harness.database.exec(wixOrdersSql);
  const addWixOrder = ({ id, status = 'FULFILLED', payment = 'PAID', currency = 'EUR', paid, refunded = 0 }) => {
    harness.database.prepare(
      "INSERT INTO wix_orders (wix_order_id, numero_commande, created_at, updated_at, order_status, payment_status, " +
      "currency, total_cents, products_cents, discount_cents, tax_cents, paid_cents, refunded_cents, source_origin, " +
      "payload_fingerprint, synced_at) VALUES (?, ?, '2026-12-08T10:00:00Z', '2026-12-08T10:00:00Z', ?, ?, ?, ?, ?, 0, 0, ?, ?, 'api', ?, '2026-12-08T10:01:00Z')"
    ).run(id, 'synthetic-' + id, status, payment, currency, paid, paid, paid, refunded, 'fingerprint-' + id);
  };
  addWixOrder({ id: 'TEST_DASH_WIX_PARTIAL_REFUND', payment: 'partially_refunded', paid: 6000, refunded: 1000 });
  addWixOrder({ id: 'TEST_DASH_WIX_FULL_REFUND', payment: 'refunded', paid: 7000, refunded: 7000 });
  addWixOrder({ id: 'TEST_DASH_WIX_CANCELLED', status: 'CANCELLED', paid: 9000 });
  addWixOrder({ id: 'TEST_DASH_WIX_USD', currency: 'USD', paid: 10000 });
  addWixOrder({ id: 'TEST_DASH_WIX_PENDING', payment: 'PENDING', paid: 11000 });

  const addTransaction = ({ id, date, total, mode = 'ESP', paymentStatus = 'PAYE',
    status = 'validee', cash = '', card = '', cheque = '', ticket = '[]', dayId = '' }) => {
    harness.database.prepare(
      "INSERT INTO transactions (transaction_id, date_heure, journee_id, user_id, mode_paiement, " +
      "paiement_statut, total_catalogue_ttc, total_encaisse_ttc, statut, detail_ticket, " +
      "montant_esp, montant_cb, montant_chq, _source_row_number, _source_values_json, _source_import_id) " +
      "VALUES (?, ?, ?, 'TEST_USER_JEROME', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{}', 'dashboard-summary-test')"
    ).run(id, date, dayId, mode, paymentStatus, total, total, status, ticket, cash, card, cheque);
  };

  harness.database.prepare(
    "INSERT INTO missions_vente (mission_id, nom, _source_row_number, _source_values_json, _source_import_id) " +
    "VALUES ('TEST_DASH_EVENT', 'Évènement synthétique', 0, '{}', 'dashboard-details-test')"
  ).run();
  harness.database.prepare(
    "INSERT INTO journees_vente (journee_id, mission_id, stock_mission_id, date, jour_label, statut, " +
    "_source_row_number, _source_values_json, _source_import_id) " +
    "VALUES ('TEST_DASH_DAY_1', 'TEST_DASH_EVENT', 'TEST_DASH_STOCK', '2026-12-05', 'J1', 'En cours', 0, '{}', 'dashboard-details-test'), " +
    "('TEST_DASH_DAY_2', 'TEST_DASH_EVENT', 'TEST_DASH_STOCK', '2026-12-06', 'J2', 'En cours', 0, '{}', 'dashboard-details-test')"
  ).run();

  addTransaction({
    id: 'TEST_DASH_TX_LINKED', date: '2025-12-05T10:00:00+01:00', total: '25.50',
    dayId: 'TEST_DASH_DAY_1'
  });
  addTransaction({
    id: 'TEST_DASH_TX_TICKET', date: '2026-12-06T10:00:00+01:00', total: '11.75', dayId: 'TEST_DASH_DAY_2',
    ticket: JSON.stringify([
      { type: 'bottle', sku_id: 'TEST_DASH_TICKET_SKU', parfum_code: 'TEST_DASH_TICKET', parfum_nom: 'Produit ancien', format_cl: 20, quantity: 2 },
      { type: 'box', quantity: 1, composition: [
        { sku_id: 'TEST_DASH_BOX_SKU', parfum_code: 'TEST_DASH_BOX', parfum_nom: 'Produit coffret', format_cl: 20, quantity: 1 }
      ] }
    ])
  });
  addTransaction({
    id: 'TEST_DASH_TX_PARTIAL', date: '2026-12-06T11:00:00+01:00', total: '100.00',
    mode: 'MIXTE', cash: '40.00'
  });
  addTransaction({
    id: 'TEST_DASH_TX_CANCELLED', date: '2026-12-06T12:00:00+01:00', total: '999.00',
    status: 'annulée'
  });
  harness.database.prepare(
    "INSERT INTO ventes_lignes (ligne_id, transaction_id, journee_id, sku_id, parfum_code, parfum_nom, format_cl, quantite, statut, " +
    "_source_row_number, _source_values_json, _source_import_id) " +
    "VALUES ('TEST_DASH_LINE', 'TEST_DASH_TX_LINKED', 'TEST_DASH_DAY_1', " +
    "'TEST_DASH_LINE_SKU', 'TEST_DASH_LINE', 'Produit ligne', '20', '1', 'valide', 0, '{}', 'dashboard-summary-test')"
  ).run();
  harness.database.prepare(
    "INSERT INTO frais (frais_id, date, journee_id, montant_ttc, statut, _source_row_number, " +
    "_source_values_json, _source_import_id) VALUES ('TEST_DASH_FEE', '2025-01-01', " +
    "'TEST_DASH_DAY_1', '2.50', 'validee', 0, '{}', 'dashboard-summary-test')"
  ).run();
  harness.database.prepare(
    "INSERT INTO missions_stock (mission_id, date_debut, date_fin, statut, _source_row_number, " +
    "_source_values_json, _source_import_id) VALUES ('TEST_DASH_STOCK', '2026-01-01', " +
    "'2026-12-31', 'actif', 0, '{}', 'dashboard-summary-test')"
  ).run();
  harness.database.prepare(
    "INSERT INTO mouvements_stock (mouvement_stock_id, date_heure, journee_id, type_mouvement, " +
    "quantite, statut, _source_row_number, _source_values_json, _source_import_id) " +
    "VALUES ('TEST_DASH_MOVE', '2025-01-01', 'TEST_DAY_20261205', 'PREPARATION', " +
    "'4', 'valide', 0, '{}', 'dashboard-summary-test')"
  ).run();
  harness.database.prepare(
    "INSERT INTO journees_vente (journee_id, mission_id, stock_mission_id, date, statut, " +
    "vendeurs_autorises, _source_row_number, _source_values_json, _source_import_id) " +
    "VALUES ('TEST_DASH_CLOSED_DAY', 'TEST_DASH_EVENT', 'TEST_DASH_STOCK', '2026-09-01', " +
    "'Clôturée', '[]', 0, '{}', 'dashboard-summary-test')"
  ).run();

  const response = await request();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.equal(result.source, 'd1_aggregate');
  assert.equal(result.year, 2026);
  assert.equal(result.summary.tickets, baseline.tickets + 2);
  assert.ok(Math.abs(result.summary.ca_total_ttc - baseline.ca_total_ttc - 117.25) < 0.001);
  assert.equal(result.summary.ca_par_canal_cents.MARCHES - baseline.ca_par_canal_cents.MARCHES, 3725);
  assert.equal(result.summary.ca_par_canal_cents.CAVISTES - baseline.ca_par_canal_cents.CAVISTES, 3000);
  assert.equal(result.summary.ca_par_canal_cents.WIX, 5000);
  assert.equal(result.summary.commandes_par_canal.CAVISTES - baseline.commandes_par_canal.CAVISTES, 1);
  assert.equal(result.summary.commandes_par_canal.WIX, 1);
  assert.equal(result.summary.wix_available, true);
  assert.equal(result.summary.wix_status, 'ready');
  assert.equal(result.summary.frais_count, baseline.frais_count + 1);
  assert.ok(Math.abs(result.summary.frais_total_ttc - baseline.frais_total_ttc - 2.5) < 0.001);
  assert.equal(result.summary.product_references, baseline.product_references + 3);
  assert.equal(result.summary.missions_stock_count, baseline.missions_stock_count + 1);
  assert.equal(result.summary.stock_prepare, baseline.stock_prepare + 4);
  assert.equal(result.summary.journees_cloturees, baseline.journees_cloturees + 1);
  assert.equal(Object.hasOwn(result, 'transactions'), false);
  const detailsResponse = await handleRequest(new Request(
    'https://dev.example/api/v3/dashboard-details?year=2026',
    { headers: { authorization: 'Bearer ' + adminToken } }
  ), harness.env);
  assert.equal(detailsResponse.status, 200);
  const detailPayload = await detailsResponse.json();
  assert.equal(detailPayload.ok, true);
  assert.equal(detailPayload.source, 'd1_aggregate');
  assert.equal(detailPayload.year, 2026);
  assert.equal(detailPayload.details.monthly.length, 12);
  const december = detailPayload.details.monthly.find((month) => month.month === 12);
  const baselineDecember = baselineDetails.monthly.find((month) => month.month === 12);
  assert.equal(december.ticket_count - baselineDecember.ticket_count, 2);
  assert.equal(december.revenue_cents - baselineDecember.revenue_cents, 3725);
  assert.equal(december.cavistes_revenue_cents, 3000);
  assert.equal(december.wix_revenue_cents, 5000);
  assert.equal(december.total_revenue_cents - baselineDecember.total_revenue_cents, 11725);
  assert.equal(december.cavistes_order_count, 1);
  assert.equal(december.wix_order_count, 1);
  assert.equal(december.fee_count - baselineDecember.fee_count, 1);
  assert.equal(december.expenses_cents - baselineDecember.expenses_cents, 250);
  const dayOne = detailPayload.details.days.find((day) => day.journee_id === 'TEST_DASH_DAY_1');
  const dayTwo = detailPayload.details.days.find((day) => day.journee_id === 'TEST_DASH_DAY_2');
  assert.equal(dayOne.event_name, 'Évènement synthétique');
  assert.equal(dayOne.revenue_cents, 2550);
  assert.equal(dayOne.ticket_count, 1);
  assert.equal(dayOne.expenses_cents, 250);
  assert.equal(dayTwo.revenue_cents, 1175);
  assert.equal(dayTwo.ticket_count, 1);
  const lineProduct = detailPayload.details.products.find((item) => item.sku_id === 'TEST_DASH_LINE_SKU');
  const legacyProduct = detailPayload.details.products.find((item) => item.sku_id === 'TEST_DASH_TICKET_SKU');
  const baselineLineProduct = baselineDetails.products.find((item) => item.sku_id === 'TEST_DASH_LINE_SKU');
  const baselineLegacyProduct = baselineDetails.products.find((item) => item.sku_id === 'TEST_DASH_TICKET_SKU');
  const boxProduct = detailPayload.details.products.find((item) => item.sku_id === 'TEST_DASH_BOX_SKU');
  const baselineBoxProduct = baselineDetails.products.find((item) => item.sku_id === 'TEST_DASH_BOX_SKU');
  assert.ok(lineProduct);
  assert.ok(legacyProduct);
  assert.ok(boxProduct);
  assert.equal(lineProduct.quantite - (baselineLineProduct?.quantite || 0), 1);
  assert.equal(legacyProduct.quantite - (baselineLegacyProduct?.quantite || 0), 2);
  assert.equal(boxProduct.quantite - (baselineBoxProduct?.quantite || 0), 1);
  assert.equal(Object.hasOwn(detailPayload, 'transactions'), false);
  assert.equal(JSON.stringify(result).includes('TEST_DASH_WIX_PARTIAL_REFUND'), false);
  assert.equal(JSON.stringify(detailPayload).includes('TEST_DASH_WIX_PARTIAL_REFUND'), false);
  assert.equal(JSON.stringify(detailPayload).includes('synthetic-TEST_DASH_WIX_PARTIAL_REFUND'), false);
});

test('annual dashboard remains available when the Wix schema exists but its query is incomplete', async () => {
  const harness = await saleHarness({ enabled: false });
  harness.database.prepare("UPDATE utilisateurs SET role='admin' WHERE user_id=?").run('TEST_USER_JEROME');
  const adminToken = await signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub: 'TEST_USER_JEROME', role: 'admin',
    exp: Math.floor(Date.now() / 1000) + 3600
  });
  harness.database.exec('CREATE TABLE wix_orders (wix_order_id TEXT PRIMARY KEY)');
  const summaryResponse = await handleRequest(new Request(
    'https://dev.example/api/v3/dashboard-summary?year=2026',
    { headers: { authorization: 'Bearer ' + adminToken } }
  ), harness.env);
  assert.equal(summaryResponse.status, 200);
  const summary = await summaryResponse.json();
  assert.equal(summary.summary.wix_available, false);
  assert.equal(summary.summary.wix_status, 'unavailable');
  assert.equal(summary.summary.ca_par_canal_cents.WIX, 0);
  assert.equal(typeof summary.summary.ca_par_canal_cents.MARCHES, 'number');
  const detailsResponse = await handleRequest(new Request(
    'https://dev.example/api/v3/dashboard-details?year=2026',
    { headers: { authorization: 'Bearer ' + adminToken } }
  ), harness.env);
  assert.equal(detailsResponse.status, 200);
  const details = await detailsResponse.json();
  assert.equal(details.details.wix_available, false);
  assert.equal(details.details.wix_status, 'unavailable');
  assert.equal(details.details.monthly.length, 12);
});

function productionMaterialsBundle(suffix = "001") {
  const timestamp = "2026-12-07T12:00:00.000Z";
  const materialId = "TEST_MAT_V3_" + suffix;
  const lotId = "TEST_LOT_V3_" + suffix;
  const movementId = "TEST_MAT_MOVE_V3_" + suffix;
  const material = {
    matiere_id: materialId, nom: "Alcool fixture", categorie: "rhum", unite_stock: "L",
    actif: true, note: "", created_at: timestamp, updated_at: timestamp
  };
  const lot = {
    lot_id: lotId, matiere_id: materialId, nom_lot: "Lot alcool fixture", categorie: "rhum",
    fournisseur: "Fournisseur fixture", date_achat: "2026-12-07",
    quantite_initiale: "10", quantite_restante: "10", unite: "L",
    cout_total: "100", cout_unitaire: "10", statut: "actif",
    facture_reference: "", note: "", created_at: timestamp, updated_at: timestamp
  };
  const movement = {
    mouvement_matiere_id: movementId, lot_id: lotId, matiere_id: materialId,
    type_mouvement: "achat", source_type: "achat_lot", source_id: lotId,
    quantite: "10", unite: "L", cout_unitaire_snapshot: "10",
    note: "Entrée synthétique", created_at: timestamp, updated_at: timestamp
  };
  return {
    operation_id: "op:production-materials-" + suffix,
    bundle_type: "materials",
    rows: [
      { table: "matieres_premieres", row: material, expected_revision: 0 },
      { table: "matieres_lots", row: lot, expected_revision: 0 },
      { table: "mouvements_matieres", row: movement, expected_revision: 0 }
    ]
  };
}

function productionCuveeBundle(suffix, lot, { lotRevision = 1, quantity = 2, remaining = 8 } = {}) {
  const timestamp = "2026-12-07T12:30:00.000Z";
  const cuveeId = "TEST_CUVEE_V3_" + suffix;
  const cuvee = {
    cuvee_id: cuveeId, recette_id: "TEST_RECIPE_V3_SOURCE", nom: "Cuvée fixture",
    parfum_code: "TEST_OC", parfum_nom: "Orange fixture", version: "V1",
    annee_production: "2026", type_cuvee: "nouvelle", statut: "brouillon",
    date_lancement: "2026-12-07", volume_rhum_l: "2", volume_final_estime_l: "2",
    volume_final_reel_l: "2", nombre_bouteilles_50: "4", nombre_bouteilles_20: "0",
    nombre_bouteilles_total: "4", cout_total: "20", created_at: timestamp, updated_at: timestamp
  };
  const actualIngredient = {
    cuvee_ingredient_id: "TEST_CUVEE_ING_V3_" + suffix, cuvee_id: cuveeId,
    ingredient_id: "TEST_ING_V3_CINNAMON", nom_ingredient: "Cannelle fixture",
    categorie: "epice", quantite_prevue: "4", quantite_reelle: "4",
    unite: "g", cout_total_reel: "0", created_at: timestamp, updated_at: timestamp
  };
  const consumption = {
    conso_id: "TEST_CUVEE_CONSO_V3_" + suffix, cuvee_id: cuveeId,
    lot_id: lot.lot_id, matiere_id: lot.matiere_id, nom_matiere: lot.nom_lot,
    categorie: lot.categorie, quantite_consommee: String(quantity), unite: lot.unite,
    cout_unitaire_snapshot: lot.cout_unitaire, cout_total_impute: String(quantity * Number(lot.cout_unitaire)),
    created_at: timestamp, updated_at: timestamp
  };
  const movement = {
    mouvement_matiere_id: "TEST_CUVEE_MOVE_V3_" + suffix,
    lot_id: lot.lot_id, matiere_id: lot.matiere_id,
    type_mouvement: "consommation_cuvee", source_type: "cuvee", source_id: cuveeId,
    quantite: String(-quantity), unite: lot.unite, cout_unitaire_snapshot: lot.cout_unitaire,
    created_at: timestamp, updated_at: timestamp
  };
  const updatedLot = {
    ...lot, quantite_restante: String(remaining), statut: remaining <= 0 ? "epuise" : "actif",
    updated_at: timestamp
  };
  return {
    operation_id: "op:production-cuvee-" + suffix,
    bundle_type: "cuvee",
    rows: [
      { table: "cuvees", row: cuvee, expected_revision: 0 },
      { table: "cuvees_ingredients_reels", row: actualIngredient, expected_revision: 0 },
      { table: "cuvees_matieres_consommees", row: consumption, expected_revision: 0 },
      { table: "mouvements_matieres", row: movement, expected_revision: 0 },
      { table: "matieres_lots", row: updatedLot, expected_revision: lotRevision }
    ]
  };
}

function productionMaterialArchiveBundle(suffix, lot, expectedRevision = 2) {
  const timestamp = "2026-12-09T12:00:00.000Z";
  const row = {
    ...lot,
    statut: "archivee",
    updated_at: timestamp
  };
  return {
    operation_id: "op:production-material-archive-" + suffix,
    bundle_type: "materials",
    rows: [{ table: "matieres_lots", row, expected_revision: expectedRevision }]
  };
}

test("materials bundles atomically create a purchase lot and reject stale revisions", async () => {
  const h = await saleHarness({ productionWriteEnabled: true });
  const body = productionMaterialsBundle("ATOMIC");
  const response = await adminRequest(h, body, "/api/v3/sync/production");
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.bundle_type, "materials");
  assert.equal(result.revisions["matieres_premieres:TEST_MAT_V3_ATOMIC"], 1);
  assert.equal(result.revisions["matieres_lots:TEST_LOT_V3_ATOMIC"], 1);
  assert.equal(result.revisions["mouvements_matieres:TEST_MAT_MOVE_V3_ATOMIC"], 1);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM matieres_premieres").get().n, 1);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM matieres_lots").get().n, 1);
  assert.equal(h.database.prepare("SELECT quantite, source_id, _revision FROM mouvements_matieres WHERE mouvement_matiere_id=?")
    .get("TEST_MAT_MOVE_V3_ATOMIC").quantite, "10");
  const replay = await adminRequest(h, body, "/api/v3/sync/production");
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  const stale = structuredClone(body);
  stale.operation_id = "op:production-materials-stale";
  stale.rows[1].row.quantite_restante = "9";
  const conflict = await adminRequest(h, stale, "/api/v3/sync/production");
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, "production_revision_conflict");
  assert.equal(h.database.prepare("SELECT quantite_restante FROM matieres_lots WHERE lot_id=?")
    .get("TEST_LOT_V3_ATOMIC").quantite_restante, "10");
});

test("materials archive accepts only an empty confirmed lot and preserves its movement ledger", async () => {
  const h = await saleHarness({ productionWriteEnabled: true });
  const seed = productionMaterialsBundle("ARCHIVE");
  const seedResponse = await adminRequest(h, seed, "/api/v3/sync/production");
  assert.equal(seedResponse.status, 200, await seedResponse.clone().text());
  const sourceLot = structuredClone(seed.rows.find((item) => item.table === "matieres_lots").row);
  const consume = productionCuveeBundle("ARCHIVE", sourceLot, { lotRevision: 1, quantity: 10, remaining: 0 });
  const consumed = await adminRequest(h, consume, "/api/v3/sync/production");
  assert.equal(consumed.status, 200, await consumed.clone().text());
  const emptyLot = { ...sourceLot, quantite_restante: "0", statut: "epuise" };
  const movementCount = h.database.prepare("SELECT count(*) AS n FROM mouvements_matieres").get().n;
  const archive = productionMaterialArchiveBundle("ARCHIVE", emptyLot, 2);

  const tampered = structuredClone(archive);
  tampered.operation_id = "op:production-material-archive-tampered";
  tampered.rows[0].row.cout_total = "1";
  const tamperedResponse = await adminRequest(h, tampered, "/api/v3/sync/production");
  assert.equal(tamperedResponse.status, 409);
  assert.equal((await tamperedResponse.json()).error, "production_revision_conflict");

  const response = await adminRequest(h, archive, "/api/v3/sync/production");
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await response.json()).revisions["matieres_lots:TEST_LOT_V3_ARCHIVE"], 3);
  const stored = h.database.prepare("SELECT statut, quantite_restante, _revision FROM matieres_lots WHERE lot_id=?")
    .get("TEST_LOT_V3_ARCHIVE");
  assert.deepEqual({ ...stored }, { statut: "archivee", quantite_restante: "0", _revision: 3 });
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM mouvements_matieres").get().n, movementCount);
  const replay = await adminRequest(h, archive, "/api/v3/sync/production");
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM mouvements_matieres").get().n, movementCount);
  const stale = productionMaterialArchiveBundle("ARCHIVE-STALE", emptyLot, 2);
  const conflict = await adminRequest(h, stale, "/api/v3/sync/production");
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, "production_revision_conflict");
});

test("materials bundles reject archiving a lot that still has stock", async () => {
  const h = await saleHarness({ productionWriteEnabled: true });
  const seed = productionMaterialsBundle("ARCHIVE-NONEMPTY");
  const created = await adminRequest(h, seed, "/api/v3/sync/production");
  assert.equal(created.status, 200, await created.clone().text());
  const lot = structuredClone(seed.rows.find((item) => item.table === "matieres_lots").row);
  const archive = productionMaterialArchiveBundle("NONEMPTY", { ...lot, statut: "archivee" }, 1);
  const response = await adminRequest(h, archive, "/api/v3/sync/production");
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "production_material_archive_requires_empty_lot");
  assert.equal(h.database.prepare("SELECT statut, quantite_restante FROM matieres_lots WHERE lot_id=?")
    .get("TEST_LOT_V3_ARCHIVE-NONEMPTY").statut, "actif");
});

test("cuvee bundles atomically consume a confirmed lot, increment revisions and replay once", async () => {
  const h = await saleHarness({ productionWriteEnabled: true });
  const seed = productionMaterialsBundle("CUVEE");
  const seedResponse = await adminRequest(h, seed, "/api/v3/sync/production");
  assert.equal(seedResponse.status, 200, await seedResponse.clone().text());
  const lot = structuredClone(seed.rows.find((item) => item.table === "matieres_lots").row);
  const body = productionCuveeBundle("VALID", lot);
  const response = await adminRequest(h, body, "/api/v3/sync/production");
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.bundle_type, "cuvee");
  assert.equal(result.revisions["cuvees:TEST_CUVEE_V3_VALID"], 1);
  assert.equal(result.revisions["matieres_lots:TEST_LOT_V3_CUVEE"], 2);
  assert.equal(h.database.prepare("SELECT quantite_restante, _revision FROM matieres_lots WHERE lot_id=?")
    .get("TEST_LOT_V3_CUVEE").quantite_restante, "8");
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM cuvees_matieres_consommees WHERE cuvee_id=?")
    .get("TEST_CUVEE_V3_VALID").n, 1);
  assert.equal(h.database.prepare("SELECT quantite, source_id FROM mouvements_matieres WHERE mouvement_matiere_id=?")
    .get("TEST_CUVEE_MOVE_V3_VALID").quantite, "-2");
  const replay = await adminRequest(h, body, "/api/v3/sync/production");
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  assert.equal(h.database.prepare("SELECT quantite_restante FROM matieres_lots WHERE lot_id=?")
    .get("TEST_LOT_V3_CUVEE").quantite_restante, "8");
  const stale = productionCuveeBundle("STALE", { ...lot, quantite_restante: "8" },
    { lotRevision: 1, quantity: 1, remaining: 7 });
  const conflict = await adminRequest(h, stale, "/api/v3/sync/production");
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, "production_revision_conflict");
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM cuvees").get().n, 1);
  assert.equal(h.database.prepare("SELECT quantite_restante FROM matieres_lots WHERE lot_id=?")
    .get("TEST_LOT_V3_CUVEE").quantite_restante, "8");
});

test("archivage de cuvée utilise la révision attendue, rejoue sans mouvement et refuse une révision périmée", async () => {
  const h = await saleHarness({ productionWriteEnabled: true });
  const cuveeId = "TEST_CUVEE_ARCHIVE_ONLY";
  const timestamp = "2026-12-09T12:00:00.000Z";
  const create = {
    operation_id: "op:production-cuvee-archive-create",
    bundle_type: "cuvee",
    rows: [{ table: "cuvees", expected_revision: 0, row: {
      cuvee_id: cuveeId, nom: "Cuvée synthétique à archiver", statut: "en_cours",
      date_lancement: "2026-12-01", created_at: timestamp, updated_at: timestamp, closed_at: ""
    } }]
  };
  const created = await adminRequest(h, create, "/api/v3/sync/production");
  assert.equal(created.status, 200, await created.clone().text());
  const archive = {
    operation_id: "op:production-cuvee-archive-update",
    bundle_type: "cuvee",
    rows: [{ table: "cuvees", expected_revision: 1, row: {
      cuvee_id: cuveeId, nom: "Cuvée synthétique à archiver", statut: "archivee",
      date_lancement: "2026-12-01", created_at: timestamp, updated_at: timestamp,
      closed_at: "2026-12-09T12:00:00.000Z"
    } }]
  };
  const response = await adminRequest(h, archive, "/api/v3/sync/production");
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await response.json()).revisions["cuvees:" + cuveeId], 2);
  const saved = h.database.prepare("SELECT statut, closed_at, _revision FROM cuvees WHERE cuvee_id=?").get(cuveeId);
  assert.equal(saved.statut, "archivee");
  assert.equal(saved.closed_at, "2026-12-09T12:00:00.000Z");
  assert.equal(saved._revision, 2);
  const replay = await adminRequest(h, archive, "/api/v3/sync/production");
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).idempotent, true);
  const stale = structuredClone(archive);
  stale.operation_id = "op:production-cuvee-archive-stale";
  stale.rows[0].row.closed_at = "2026-12-09T12:01:00.000Z";
  const conflict = await adminRequest(h, stale, "/api/v3/sync/production");
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, "production_revision_conflict");
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM cuvees_matieres_consommees WHERE cuvee_id=?").get(cuveeId).n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM mouvements_matieres WHERE source_id=?").get(cuveeId).n, 0);
  assert.equal(h.database.prepare("SELECT _revision FROM cuvees WHERE cuvee_id=?").get(cuveeId)._revision, 2);
});

test("production bundles reject mismatched material, lot and cuvee movement relations before writes", async () => {
  const h = await saleHarness({ productionWriteEnabled: true });
  const materials = productionMaterialsBundle("BAD");
  materials.rows[1].row.matiere_id = "TEST_MAT_V3_OTHER";
  const badMaterials = await adminRequest(h, materials, "/api/v3/sync/production");
  assert.equal(badMaterials.status, 400);
  assert.equal((await badMaterials.json()).error, "production_material_relation_mismatch");
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM matieres_lots").get().n, 0);

  const lot = productionMaterialsBundle("REL").rows[1].row;
  const cuvee = productionCuveeBundle("BADREL", lot);
  cuvee.rows.find((item) => item.table === "mouvements_matieres").row.lot_id = "TEST_LOT_V3_OTHER";
  const badCuvee = await adminRequest(h, cuvee, "/api/v3/sync/production");
  assert.equal(badCuvee.status, 400);
  assert.equal((await badCuvee.json()).error, "production_cuvee_movement_mismatch");
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM cuvees").get().n, 0);
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_type='production.save'").get().n, 0);
});


function syntheticImportBatch(importId = 'fixture:import-route-test') {
  const fixture = JSON.parse(require('node:child_process').execFileSync(process.execPath,
    [path.join(__dirname, 'fixtures/lugdurum-v3-synthetic-export.cjs')], { encoding: 'utf8' }));
  const source = fixture.tables.catalogue;
  if (!source || !Array.isArray(source.rows) || !source.rows.length) throw new Error('catalogue fixture row missing');
  const input = {
    source_name: 'worker-import-fixture',
    source_revision: 'fixture-v1',
    tables: { catalogue: { headers: source.headers, rows: [source.rows[0]] } }
  };
  const plan = prepareImport({ input, selectedTables: ['catalogue'], importId, batchSize: 50 });
  const batch = plan.record_batches[0];
  if (!batch || plan.record_batches.length !== 1) throw new Error('expected a single catalogue batch');
  return {
    plan,
    payload: {
      import_id: plan.import_id,
      confirm_import_id: plan.import_id,
      source_name: plan.source_name,
      source_revision: plan.source_revision,
      table: batch.table,
      batch_id: batch.table + ':' + batch.batch_index,
      batch_index: batch.batch_index,
      total_batches: plan.total_record_batches,
      records: batch.records
    }
  };
}

async function importHarness({ enabled = false, role = 'admin', environment = 'development' } = {}) {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(collectiveGoalsSql);
  database.exec(authCredentialsSql);
  database.exec(sumupPaymentAttemptsSql);
  database.exec(sumupPaymentCancellationsSql);
  database.exec(importBatchSql);
  database.exec(importRollbackSql);
  const secret = 'worker-import-test-secret';
  for (const userRole of ['admin', 'vendeur']) {
    database.prepare(`INSERT INTO utilisateurs
      (user_id, role, actif, _source_row_number, _source_values_json, _source_import_id, _revision)
      VALUES (?, ?, 'TRUE', 0, '{}', 'worker-import-test', 1)`)
      .run(userRole === 'admin' ? 'IMPORT_ADMIN' : 'IMPORT_SELLER', userRole);
  }
  const userId = role === 'admin' ? 'IMPORT_ADMIN' : 'IMPORT_SELLER';
  const token = await signedToken(secret, {
    aud: 'lugdurum-v3', sub: userId, role,
    exp: Math.floor(Date.now() / 1000) + 3600
  });
  const DB = d1For(database);
  const env = { DB, AUTH_SECRET: secret, ENVIRONMENT: environment, IMPORT_WRITE_ENABLED: enabled ? 'true' : 'false' };
  const request = (body, pathname = '/api/v3/admin/import/batches') => new Request(`https://dev.example${pathname}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const post = (body) => handleRequest(request(body), env);
  const rollback = (body) => handleRequest(request(body, '/api/v3/admin/import/rollback'), env);
  const status = (importId) => handleRequest(
    new Request(`https://dev.example/api/v3/admin/import/status?import_id=${encodeURIComponent(importId)}`,
      { headers: { authorization: `Bearer ${token}` } }), env
  );
  return { database, env, post, rollback, status };
}


test('import batch migration is idempotent and enforces deterministic keys for keyless source tabs', () => {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(importBatchSql);
  database.exec(importBatchSql);
  assert.equal(database.prepare("SELECT count(*) AS n FROM schema_versions WHERE version='0006'").get().n, 1);
  assert.equal(database.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='import_batch_receipts'").get().n, 1);
  assert.equal(database.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='index' AND name IN ('idx_listes_v3_source_record_key','idx_referentiel_v3_source_record_key')").get().n, 2);
  database.close();
});

test('import batches stay closed by default and require an administrator in development', async () => {
  const closed = await importHarness({ enabled: false });
  const { payload } = syntheticImportBatch();
  const closedResponse = await closed.post(payload);
  assert.equal(closedResponse.status, 503);
  assert.equal(closed.database.prepare('SELECT count(*) AS n FROM catalogue').get().n, 0);

  const seller = await importHarness({ enabled: true, role: 'vendeur' });
  const sellerResponse = await seller.post(payload);
  assert.equal(sellerResponse.status, 403);
  assert.equal(seller.database.prepare('SELECT count(*) AS n FROM catalogue').get().n, 0);

  const rollbackBody = {
    import_id: payload.import_id, confirm_import_id: payload.import_id, reason: 'gate check'
  };
  assert.equal((await closed.rollback(rollbackBody)).status, 503);
  assert.equal((await seller.rollback(rollbackBody)).status, 403);

  const production = await importHarness({ enabled: true, environment: 'production' });
  const productionResponse = await production.post(payload);
  assert.equal(productionResponse.status, 503);
  assert.equal((await production.rollback(rollbackBody)).status, 503);
  assert.equal(production.database.prepare('SELECT count(*) AS n FROM catalogue').get().n, 0);
});

test('import batches require the exact explicit import confirmation', async () => {
  const harness = await importHarness({ enabled: true });
  const { payload } = syntheticImportBatch('fixture:import-confirmation-test');
  const altered = { ...payload, confirm_import_id: 'fixture:wrong-import' };
  const response = await harness.post(altered);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'import_confirmation_mismatch');
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM catalogue').get().n, 0);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM import_runs').get().n, 0);
});

test('admin import batches write atomically, complete their run and replay idempotently', async () => {
  const harness = await importHarness({ enabled: true });
  const { payload } = syntheticImportBatch();
  const response = await harness.post(payload);
  assert.equal(response.status, 200);
  const firstBody = await response.json();
  assert.equal(firstBody.ok, true);
  assert.equal(firstBody.replayed, false);
  assert.equal(firstBody.status, 'complete');
  assert.equal(firstBody.applied_rows, 1);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM catalogue').get().n, 1);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM import_runs').get().n, 1);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM import_batch_receipts').get().n, 1);

  const replay = await harness.post(payload);
  assert.equal(replay.status, 200);
  const replayBody = await replay.json();
  assert.equal(replayBody.replayed, true);
  assert.equal(replayBody.status, 'complete');
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM catalogue').get().n, 1);

  const statusResponse = await harness.status(payload.import_id);
  assert.equal(statusResponse.status, 200);
  const statusBody = await statusResponse.json();
  assert.equal(statusBody.import.status, 'complete');
  assert.equal(statusBody.batches.length, 1);
  assert.equal(statusBody.tables.length, 27);
  assert.equal(statusBody.tables.find((table) => table.table_name === 'catalogue').row_count, 1);
  assert.equal(statusBody.tables.find((table) => table.table_name === 'ingredients').row_count, 0);
  assert.equal(statusBody.batches[0].payload_fingerprint, createBatchFingerprint({
    import_id: payload.import_id,
    source_name: payload.source_name,
    source_revision: payload.source_revision,
    total_record_batches: payload.total_batches
  }, {
    table: payload.table,
    batch_index: payload.batch_index,
    records: payload.records
  }));
});

test('import rollback migration is idempotent and stores audit tombstones', () => {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(importRollbackSql);
  database.exec(importRollbackSql);
  assert.equal(database.prepare("SELECT count(*) AS n FROM schema_versions WHERE version='0007'").get().n, 1);
  assert.equal(database.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='import_rollback_receipts'").get().n, 1);
  database.close();
});

test('admin import rollback removes only tagged rows, records a tombstone and blocks reapplication', async () => {
  const harness = await importHarness({ enabled: true });
  const { payload } = syntheticImportBatch('fixture:import-rollback-test');
  const applied = await harness.post(payload);
  assert.equal(applied.status, 200);
  const record = payload.records[0].record;
  harness.database.prepare(
    'INSERT INTO catalogue (sku_id, _source_import_id, _source_row_number, _source_values_json, _revision) VALUES (?, ?, ?, ?, ?)'
  ).run('KEEP_SYNTHETIC_ROLLBACK', 'fixture:unrelated-import', 2, '{}', 1);

  const mismatch = await harness.rollback({
    import_id: payload.import_id, confirm_import_id: 'fixture:wrong-import', reason: 'test mismatch'
  });
  assert.equal(mismatch.status, 400);

  const rollbackBody = {
    import_id: payload.import_id, confirm_import_id: payload.import_id, reason: 'synthetic rollback test'
  };
  const response = await harness.rollback(rollbackBody);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.equal(result.replayed, false);
  assert.equal(result.rollback.row_counts.catalogue, 1);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM catalogue WHERE sku_id=?').get(record.sku_id).n, 0);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM catalogue WHERE sku_id=?').get('KEEP_SYNTHETIC_ROLLBACK').n, 1);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM import_runs WHERE import_id=?').get(payload.import_id).n, 0);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM import_batch_receipts WHERE import_id=?').get(payload.import_id).n, 0);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM import_rollback_receipts WHERE import_id=?').get(payload.import_id).n, 1);

  const status = await harness.status(payload.import_id);
  const statusBody = await status.json();
  assert.equal(statusBody.import, null);
  assert.equal(statusBody.rollback.import_id, payload.import_id);
  const replay = await harness.rollback(rollbackBody);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).replayed, true);
  const reapply = await harness.post(payload);
  assert.equal(reapply.status, 409);
  assert.equal((await reapply.json()).error, 'import_rolled_back');
});

test('admin import rollback returns only a sanitized diagnostic for development D1 failures', async () => {
  const harness = await importHarness({ enabled: true });
  const { payload } = syntheticImportBatch('fixture:import-rollback-diagnostic');
  assert.equal((await harness.post(payload)).status, 200);
  harness.env.DB.batch = async () => { throw new Error('too many terms in compound SELECT'); };

  const response = await harness.rollback({
    import_id: payload.import_id,
    confirm_import_id: payload.import_id,
    reason: 'synthetic diagnostic test'
  });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error, 'import_rollback_unavailable');
  assert.equal(body.diagnostic, 'rollback_atomic_batch:sqlite_compound_select_limit');
  assert.equal(JSON.stringify(body).includes('too many terms'), false);
});

test('synthetic rollback statement probe finds no failing statement and commits no changes', async () => {
  const harness = await importHarness({ enabled: true });
  const { payload } = syntheticImportBatch('TEST_V3_IMPORT_20261207');
  assert.equal((await harness.post(payload)).status, 200);

  const response = await harness.rollback({
    import_id: payload.import_id,
    confirm_import_id: payload.import_id,
    reason: 'synthetic rollback statement probe',
    diagnostic_probe: true
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.diagnostic_probe.first_failing_statement, null);
  assert.equal(body.diagnostic_probe.successful_prefix_count, body.diagnostic_probe.statement_count);
  assert.deepEqual(body.diagnostic_probe.sumup_payment_foreign_keys, []);
  assert.deepEqual(body.diagnostic_probe.missions_stock_primary_key, [{ column: 'mission_id', position: 1 }]);
  assert.equal(harness.database.prepare('SELECT status FROM import_runs WHERE import_id=?').get(payload.import_id).status, 'complete');
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM import_rollback_receipts WHERE import_id=?').get(payload.import_id).n, 0);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM catalogue').get().n, 1);
});

test('admin import rejects key collisions and altered batch replays without overwriting rows', async () => {
  const harness = await importHarness({ enabled: true });
  const { payload } = syntheticImportBatch('fixture:import-collision-test');
  const record = payload.records[0].record;
  const sourceColumns = Object.keys(record).filter((column) => !column.startsWith('_'));
  const insertColumns = [...sourceColumns, '_source_row_number', '_source_values_json', '_source_import_id', '_revision'];
  const insertValues = [
    ...sourceColumns.map((column) => record[column] ?? null),
    record._source_row_number, JSON.stringify({ headers: ['preexisting'], values: ['kept'] }), 'existing-import', 1
  ];
  harness.database.prepare(
    'INSERT INTO catalogue (' + insertColumns.map((column) => `"${column}"`).join(', ') +
    ') VALUES (' + insertColumns.map(() => '?').join(', ') + ')'
  ).run(...insertValues);
  const before = harness.database.prepare('SELECT _source_values_json FROM catalogue WHERE sku_id=?')
    .get(record.sku_id)._source_values_json;

  const collisionResponse = await harness.post(payload);
  assert.equal(collisionResponse.status, 409);
  assert.equal((await collisionResponse.json()).error, 'import_key_conflict');
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM import_runs').get().n, 0);
  assert.equal(harness.database.prepare('SELECT count(*) AS n FROM catalogue').get().n, 1);
  assert.equal(harness.database.prepare('SELECT _source_values_json FROM catalogue WHERE sku_id=?')
    .get(record.sku_id)._source_values_json, before);

  const successHarness = await importHarness({ enabled: true });
  const initial = await successHarness.post(payload);
  assert.equal(initial.status, 200);
  const altered = structuredClone(payload);
  altered.records[0].record.parfum_nom = 'Modified after preflight';
  const replay = await successHarness.post(altered);
  assert.equal(replay.status, 409);
  assert.equal((await replay.json()).error, 'import_batch_replay_conflict');
  assert.equal(successHarness.database.prepare('SELECT count(*) AS n FROM catalogue').get().n, 1);
});


test('administration des données impose le rôle admin, pagine, journalise et contrôle les révisions', async () => {
  const h = await saleHarness();
  const vendorDenied = await handleRequest(new Request('https://dev.example/api/v3/admin/data/tables', {
    headers: { authorization: 'Bearer ' + h.token }
  }), h.env);
  assert.equal(vendorDenied.status, 403);

  h.database.prepare("UPDATE utilisateurs SET role='admin' WHERE user_id=?").run('TEST_USER_JEROME');
  const adminToken = await signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub: 'TEST_USER_JEROME', role: 'admin',
    exp: Math.floor(Date.now() / 1000) + 3600
  });
  const call = (path, method = 'GET', body) => handleRequest(new Request('https://dev.example' + path, {
    method,
    headers: { authorization: 'Bearer ' + adminToken, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  }), h.env);

  const tablesResponse = await call('/api/v3/admin/data/tables');
  assert.equal(tablesResponse.status, 200);
  const tables = await tablesResponse.json();
  assert.ok(tables.tables.some((table) => table.name === 'catalogue' && table.available));
  assert.ok(tables.tables.some((table) => table.name === 'admin_data_audit' && table.available));

  const pageResponse = await call('/api/v3/admin/data/records?table=catalogue&limit=5&q=TEST_SKU_OC_50');
  assert.equal(pageResponse.status, 200);
  const page = await pageResponse.json();
  assert.ok(page.total >= 1);
  assert.ok(page.rows.length <= 5);

  const detailResponse = await call('/api/v3/admin/data/record?table=catalogue&id=TEST_SKU_OC_50');
  assert.equal(detailResponse.status, 200);
  const detail = await detailResponse.json();
  assert.equal(detail.revision, 1);
  const updateResponse = await call('/api/v3/admin/data/record', 'POST', {
    table: 'catalogue', record_id: 'TEST_SKU_OC_50', base_revision: detail.revision,
    changes: { note: '=1+1' }, reason: 'Correction de libellé', confirmed: true
  });
  assert.equal(updateResponse.status, 200, JSON.stringify({ response: await updateResponse.clone().json(), batchError: h.env.DB.lastBatchError, batchSql: h.env.DB.lastBatchSql }));
  const updated = await updateResponse.json();
  assert.equal(updated.revision, 2);
  assert.equal(updated.operation, 'update');

  const staleResponse = await call('/api/v3/admin/data/record', 'POST', {
    table: 'catalogue', record_id: 'TEST_SKU_OC_50', base_revision: 1,
    changes: { note: 'Écrasement concurrent' }, reason: 'Tentative de conflit', confirmed: true
  });
  assert.equal(staleResponse.status, 409);
  assert.equal((await staleResponse.json()).error, 'revision_conflict');

  const protectedResponse = await call('/api/v3/admin/data/record', 'POST', {
    table: 'transactions', record_id: 'TEST_TX_20261205_001', base_revision: 1,
    changes: { total_encaisse_ttc: '1.00' }, reason: 'Interdit', confirmed: true
  });
  assert.equal(protectedResponse.status, 403);
  assert.equal((await protectedResponse.json()).error, 'protected_table_requires_business_correction');

  const auditResponse = await call('/api/v3/admin/data/audit?limit=10');
  assert.equal(auditResponse.status, 200);
  const audit = await auditResponse.json();
  assert.equal(audit.total, 1);
  assert.equal(audit.rows[0].table_name, 'catalogue');
  assert.equal(audit.rows[0].user_id, 'TEST_USER_JEROME');
  assert.equal(audit.rows[0].reason, 'Correction de libellé');
  assert.equal(h.database.prepare("SELECT count(*) AS n FROM change_log WHERE entity_type='catalogue' AND change_type='admin_update'").get().n, 1);

  const exportResponse = await call('/api/v3/admin/data/export?table=catalogue&q=TEST_SKU_OC_50&limit=10');
  assert.equal(exportResponse.status, 200);
  assert.match(exportResponse.headers.get('content-type'), /text\/csv/);
  const csv = await exportResponse.text();
  assert.match(csv, /TEST_SKU_OC_50/);
  assert.ok(csv.includes("\"'=1+1\""), "CSV must neutralize a cell that starts with a spreadsheet formula");
});

test('la migration 0010 rend les objectifs éditables sous contrôle de révision et journalise les corrections', () => {
  const database = new DatabaseSync(':memory:');
  database.exec(schemaSql);
  database.exec(collectiveGoalsSql);
  database.exec(adminDataSql);
  const columns = new Set(database.prepare("PRAGMA table_info('objectifs_collectifs')").all().map((row) => row.name));
  assert.ok(columns.has('_revision'));
  assert.equal(database.prepare("SELECT count(*) AS n FROM admin_data_audit").get().n, 0);
  assert.equal(database.prepare("SELECT count(*) AS n FROM schema_versions WHERE version='0010'").get().n, 1);
  database.close();
});


test('administrateur peut créer un référentiel client avec identifiant généré et audit atomique', async () => {
  const h = await saleHarness();
  h.database.prepare("UPDATE utilisateurs SET role='admin' WHERE user_id=?").run('TEST_USER_JEROME');
  const adminToken = await signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub: 'TEST_USER_JEROME', role: 'admin',
    exp: Math.floor(Date.now() / 1000) + 3600
  });
  const response = await handleRequest(new Request('https://dev.example/api/v3/admin/data/record', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + adminToken, 'content-type': 'application/json' },
    body: JSON.stringify({
      operation: 'create', table: 'clients',
      changes: { nom_commercial: 'Client synthétique admin', statut: 'prospect' },
      reason: 'Création de fixture', confirmed: true
    })
  }), h.env);
  assert.equal(response.status, 200, JSON.stringify({ response: await response.clone().json(), batchError: h.env.DB.lastBatchError }));
  const created = await response.json();
  assert.equal(created.operation, 'create');
  assert.match(created.id, /^ADM_CLIENTS_/);
  const row = h.database.prepare('SELECT nom_commercial, statut, _revision FROM clients WHERE client_id=?').get(created.id);
  assert.equal(row.nom_commercial, 'Client synthétique admin');
  assert.equal(row.statut, 'prospect');
  assert.equal(row._revision, 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM admin_data_audit WHERE table_name=? AND operation=?').get('clients', 'create').n, 1);
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE entity_type=? AND record_id=? AND change_type=?').get('clients', created.id, 'admin_create').n, 1);
});

test('les totaux de vente rapide retrouvent les anciens montants sans exposer la ligne source', async () => {
  const h = await saleHarness();
  const source = JSON.stringify({ headers: ['total_encaisse', 'total_catalogue', 'note'], values: ['12,25', '19', 'privé'] });
  h.database.prepare(`UPDATE transactions SET statut='validee', paiement_statut='paye', mode_paiement='CB', total_encaisse_ttc=NULL, total_catalogue_ttc=NULL, _source_values_json=? WHERE transaction_id=?`)
    .run(source, 'TEST_TX_20261205_001');
  const response = await handleRequest(new Request(
    'https://dev.example/api/v3/vente-rapide-data?stock_mission_id=TEST_STOCK_20261205&journee_id=TEST_DAY_20261205',
    { headers: { authorization: `Bearer ${h.token}` } }), h.env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.resume.ca_jour_ttc, 12.25);
  assert.equal(body.transactions[0].total_encaisse, '12,25');
  assert.equal(body.transactions[0]._source_values_json, undefined);
});

test('correction administrative de stock : autorisation, audit, concurrence et rejeu', async () => {
  const h = await saleHarness();
  const path = '/api/v3/admin/data/stock-adjustments';
  const base = { operation_id: 'admin-stock:test-001', reference_movement_id: 'TEST_PREPARATION_20261205_001',
    expected_revision: 1, direction: 'entree', quantity: 2, reason: 'Correction synthétique', confirmed: true };
  const call = (token, body = base) => handleRequest(new Request('https://dev.example' + path, {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }), h.env);
  assert.equal((await call(h.token)).status, 403);
  h.database.prepare("UPDATE utilisateurs SET role='admin' WHERE user_id=?").run('TEST_USER_JEROME');
  const token = await signedToken('worker-test-secret', { aud: 'lugdurum-v3', sub: 'TEST_USER_JEROME',
    role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600 });
  assert.equal((await call(token)).status, 503);
  h.env.ADMIN_STOCK_ADJUSTMENTS_ENABLED = 'true';
  assert.equal((await call(token, { ...base, confirmed: false })).status, 400);
  assert.equal((await call(token, { ...base, expected_revision: 99 })).status, 409);
  assert.equal((await call(token, { ...base, direction: 'sortie', quantity: 999 })).status, 409);
  const responses = await Promise.all([call(token), call(token)]);
  const bodies = await Promise.all(responses.map(r => r.json()));
  assert.deepEqual(responses.map(r => r.status), [200, 200], JSON.stringify({ bodies, error: h.env.DB.lastBatchError }));
  assert.equal(bodies[0].mouvement_stock_id, bodies[1].mouvement_stock_id);
  assert.ok(bodies.some(b => b.idempotent));
  assert.equal((await call(token, { ...base, quantity: 3 })).status, 409);
  const movement = h.database.prepare('SELECT * FROM mouvements_stock WHERE mouvement_stock_id=?').get(bodies[0].mouvement_stock_id);
  assert.equal(movement.type_mouvement, 'entree_stock');
  assert.equal(movement.quantite, '2');
  const audit = h.database.prepare('SELECT * FROM admin_data_audit WHERE change_id=?').get(bodies[0].audit_id);
  assert.equal(audit.reason, base.reason);
  assert.equal(audit.user_id, 'TEST_USER_JEROME');
  assert.equal(h.database.prepare('SELECT count(*) AS n FROM change_log WHERE operation_id=?').get(base.operation_id).n, 1);
  h.env.ENVIRONMENT = 'production';
  assert.equal((await call(token, { ...base, operation_id: 'admin-stock:test-002' })).status, 503);
});

function historicalBundle() {
  const common = { source: 'SAISIE_HISTORIQUE', created_at: '2026-12-17T10:00:00Z' };
  const date = '2026-12-10', event = 'HIST_EVT_TEST', stock = 'HIST_STOCK_TEST', day = 'HIST_DAY_TEST';
  return { operation_id: 'historical:test-001', bundle_type: 'historical', rows: [
    { table: 'missions_vente', expected_revision: 0, row: { ...common, mission_id: event, date_debut: date, date_fin: date, statut: 'cloture' } },
    { table: 'missions_stock', expected_revision: 0, row: { ...common, mission_id: stock, evenement_id: event, statut: 'cloture', ca_total_ttc: 18, total_frais_ttc: 2 } },
    { table: 'journees_vente', expected_revision: 0, row: { ...common, journee_id: day, mission_id: event, stock_mission_id: stock, date, statut: 'cloture', ca_total_ttc: 18, total_frais_ttc: 2 } },
    { table: 'transactions', expected_revision: 0, row: { ...common, transaction_id: 'HIST_TX_TEST', mission_id: stock, stock_mission_id: stock, journee_id: day, statut: 'validee', total_encaisse_ttc: 18 } },
    { table: 'ventes_lignes', expected_revision: 0, row: { ...common, ligne_id: 'HIST_LINE_TEST', transaction_id: 'HIST_TX_TEST', stock_mission_id: stock, evenement_id: event, journee_id: day, sku_id: 'TEST_SKU', quantite: 1, statut: 'valide' } },
    { table: 'frais', expected_revision: 0, row: { ...common, frais_id: 'HIST_FEE_TEST', stock_mission_id: stock, journee_id: day, montant_ttc: 2, statut: 'valide' } }
  ] };
}

test('la saisie historique est verrouillée par défaut et séparée des autres routes', async () => {
  const h = await saleHarness({ productionWriteEnabled: true });
  const result = await adminRequest(h, historicalBundle(), '/api/v3/sync/historical-days');
  assert.equal(result.status, 503);
  assert.equal((await result.json()).error, 'historical_write_disabled');
  assert.equal(h.database.prepare("SELECT count(*) n FROM sync_operations WHERE operation_type='historical-day.save'").get().n, 0);
});

test('la saisie historique valide les liens et les montants avant écriture', async () => {
  const h = await saleHarness();
  h.env.HISTORICAL_WRITE_ENABLED = 'true';
  const invalid = historicalBundle();
  invalid.rows[2].row.stock_mission_id = 'OTHER';
  const relation = await adminRequest(h, invalid, '/api/v3/sync/historical-days');
  assert.equal(relation.status, 400);
  assert.equal((await relation.json()).error, 'historical_context_mismatch');
  const amounts = historicalBundle();
  amounts.rows[3].row.total_encaisse_ttc = 19;
  const rejected = await adminRequest(h, amounts, '/api/v3/sync/historical-days');
  assert.equal((await rejected.json()).error, 'historical_amount_mismatch');
  assert.equal(h.database.prepare("SELECT count(*) n FROM missions_vente WHERE mission_id='HIST_EVT_TEST'").get().n, 0);
  const wrongRoute = await saleHarness({ productionWriteEnabled: true });
  assert.equal((await adminRequest(wrongRoute, historicalBundle(), '/api/v3/sync/production')).status, 400);
});

test('la saisie historique est atomique, rejouable et refuse une révision périmée', async () => {
  const h = await saleHarness();
  h.env.HISTORICAL_WRITE_ENABLED = 'true';
  const body = historicalBundle();
  const response = await adminRequest(h, body, '/api/v3/sync/historical-days');
  assert.equal(response.status, 200, await response.clone().text());
  const receipt = await response.json();
  assert.equal(Object.keys(receipt.revisions).length, 6);
  assert.equal(h.database.prepare("SELECT count(*) n FROM change_log WHERE operation_id=?").get(body.operation_id).n, 6);
  const replay = await adminRequest(h, body, '/api/v3/sync/historical-days');
  assert.equal((await replay.json()).idempotent, true);
  const stale = historicalBundle();
  stale.operation_id = 'historical:stale-001';
  assert.equal((await adminRequest(h, stale, '/api/v3/sync/historical-days')).status, 409);
  assert.equal(h.database.prepare("SELECT count(*) n FROM sync_operations WHERE operation_type='historical-day.save'").get().n, 1);
});

test('une saisie historique ne peut remplacer une journée terrain existante', async () => {
  const h = await saleHarness();
  h.env.HISTORICAL_WRITE_ENABLED = 'true';
  const body = historicalBundle();
  assert.equal((await adminRequest(h, body, '/api/v3/sync/historical-days')).status, 200);
  h.database.prepare("UPDATE journees_vente SET source='WEBAPP' WHERE journee_id='HIST_DAY_TEST'").run();
  const update = historicalBundle();
  update.operation_id = 'historical:update-001';
  update.rows.forEach(item => { item.expected_revision = 1; });
  assert.equal((await adminRequest(h, update, '/api/v3/sync/historical-days')).status, 409);
  assert.equal(h.database.prepare("SELECT source FROM journees_vente WHERE journee_id='HIST_DAY_TEST'").get().source, 'WEBAPP');
});

test('une correction historique conserve la provenance brute importée', async () => {
  const h = await saleHarness();
  h.env.HISTORICAL_WRITE_ENABLED = 'true';
  const original = historicalBundle();
  assert.equal((await adminRequest(h, original, '/api/v3/sync/historical-days')).status, 200);
  const snapshot = '{"legacy_extra":"original"}';
  h.database.prepare("UPDATE journees_vente SET _source_values_json=?, _source_import_id=? WHERE journee_id=?")
    .run(snapshot, 'TEST_IMPORT', 'HIST_DAY_TEST');
  const update = historicalBundle();
  update.operation_id = 'historical:update-preserve';
  update.rows.forEach(item => { item.expected_revision = 1; });
  const result = await adminRequest(h, update, '/api/v3/sync/historical-days');
  assert.equal(result.status, 200, await result.clone().text());
  const saved = h.database.prepare("SELECT _source_values_json, _source_import_id, _revision FROM journees_vente WHERE journee_id=?")
    .get('HIST_DAY_TEST');
  assert.equal(saved._source_values_json, snapshot);
  assert.equal(saved._source_import_id, 'TEST_IMPORT');
  assert.equal(saved._revision, 2);
});
