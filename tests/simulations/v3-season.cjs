const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { prepareImport } = require('../../ops/prepare-v3-import.cjs');
const { createBatchFingerprint } = require('../../ops/apply-v3-import.cjs');
const { handleRequest } = require('../../worker/index.mjs');

const root = path.resolve(__dirname, '../..');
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
    [path.join(root, 'tests/fixtures/lugdurum-v3-synthetic-export.cjs')], { encoding: 'utf8' }));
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

test('saison synthétique à trois vendeurs, interruptions et rejeu', { timeout: 600_000 }, async () => {
  const count = Number(process.env.LUGDURUM_SIM_SALES || 3000);
  assert.ok(Number.isSafeInteger(count) && count >= 3 && count <= 10000);
  const h = await saleHarness();
  const users = ['TEST_USER_JEROME', 'TEST_USER_ANTHONY', 'TEST_USER_WILLIAM'];
  const insertUser = h.database.prepare(`INSERT INTO utilisateurs
    (user_id,nom,role,actif,_source_row_number,_source_values_json,_source_import_id)
    VALUES (?,?,'vendeur','true',0,'{}','synthetic-season')`);
  for (const user of users.slice(1)) insertUser.run(user, user);
  h.database.prepare('UPDATE journees_vente SET vendeurs_autorises=? WHERE journee_id=?')
    .run(JSON.stringify(users.map(user_id => ({ user_id }))), 'TEST_DAY_20261205');
  h.database.prepare("UPDATE mouvements_stock SET quantite=? WHERE type_mouvement='PREPARATION'")
    .run(String(count + 50));
  const tokens = await Promise.all(users.map(sub => signedToken('worker-test-secret', {
    aud: 'lugdurum-v3', sub, role: 'vendeur', exp: Math.floor(Date.now() / 1000) + 3600
  })));
  const post = (body, seller) => handleRequest(new Request('https://dev.example/api/v3/sync/sales', {
    method: 'POST', headers: { authorization: `Bearer ${tokens[seller]}`, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }), h.env);
  const payload = index => {
    const body = h.body('SIM_' + String(index).padStart(6, '0'));
    body.transaction.user_id = users[index % users.length];
    if (index % 2) Object.assign(body.transaction, { mode_paiement: 'CB', source: 'WEBAPP_CB_MANUEL',
      paiement_provider: 'EXTERNE', note: 'Confirmation synthétique' });
    return body;
  };
  const started = Date.now();
  // Three concurrent clients share the same synthetic D1 adapter.
  for (let base = 0; base < count; base += 3) {
    await Promise.all(Array.from({ length: Math.min(3, count - base) }, async (_, offset) => {
      const index = base + offset, seller = index % 3, body = payload(index);
      const response = await post(body, seller);
      assert.equal(response.status, 201, `sale ${index}: ${await response.text()}`);
      if (index % 97 === 0) {
        // The first acknowledgement is discarded as if the connection had dropped.
        const replay = await post(body, seller);
        assert.equal(replay.status, 200, `replay ${index}: ${await replay.text()}`);
        const changed = structuredClone(body);
        changed.transaction.note = 'rejeu modifié';
        const conflict = await post(changed, seller);
        assert.equal(conflict.status, 409);
      }
    }));
  }
  const total = h.database.prepare("SELECT count(*) AS n FROM transactions WHERE transaction_id LIKE 'TEST_TX_V3_SIM_%'").get().n;
  const lines = h.database.prepare("SELECT count(*) AS n FROM ventes_lignes WHERE transaction_id LIKE 'TEST_TX_V3_SIM_%'").get().n;
  const movements = h.database.prepare("SELECT count(*) AS n FROM mouvements_stock WHERE transaction_id LIKE 'TEST_TX_V3_SIM_%'").get().n;
  const receipts = h.database.prepare("SELECT count(*) AS n FROM sync_operations WHERE operation_id LIKE 'op:worker-sale-SIM_%'").get().n;
  assert.deepEqual([total, lines, movements, receipts], [count, count, count, count]);
  const amount = h.database.prepare("SELECT sum(CAST(total_encaisse_ttc AS REAL)) AS n FROM transactions WHERE transaction_id LIKE 'TEST_TX_V3_SIM_%'").get().n;
  assert.equal(amount, count * 18);
  console.log(`Saison synthétique ${count} ventes, 3 vendeurs, ${Date.now() - started} ms`);
  h.database.close();
});

test('trois encaissements concurrents sur la dernière bouteille', async () => {
  const h = await saleHarness();
  h.database.prepare("UPDATE mouvements_stock SET quantite='2' WHERE type_mouvement='PREPARATION'").run();
  const results = await Promise.all(['LAST_A', 'LAST_B', 'LAST_C'].map(id => h.post(h.body(id))));
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409, 409]);
  const count = h.database.prepare("SELECT count(*) AS n FROM transactions WHERE transaction_id LIKE 'TEST_TX_V3_LAST_%'").get().n;
  assert.equal(count, 1);
  h.database.close();
});

test('stock partagé entre deux évènements avec report et réapprovisionnement', async () => {
  const h = await saleHarness();
  h.database.prepare(`INSERT INTO missions_vente
    (mission_id,nom,statut,_source_row_number,_source_values_json,_source_import_id)
    VALUES ('TEST_EVENT_SECOND','Second évènement','confirmee',0,'{}','synthetic-season')`).run();
  h.database.prepare(`INSERT INTO journees_vente
    (journee_id,mission_id,stock_mission_id,date,statut,vendeurs_autorises,_source_row_number,_source_values_json,_source_import_id)
    VALUES ('TEST_DAY_SECOND','TEST_EVENT_SECOND','TEST_STOCK_20261205','2026-12-06','EN_COURS',?,0,'{}','synthetic-season')`)
    .run(JSON.stringify([{ user_id: 'TEST_USER_JEROME' }]));
  const movement = h.database.prepare(`INSERT INTO mouvements_stock
    (mouvement_stock_id,mission_id,stock_mission_id,journee_id,sku_id,type_mouvement,sens,quantite,statut,
      _source_row_number,_source_values_json,_source_import_id)
    VALUES (?,'TEST_EVENT_SECOND','TEST_STOCK_20261205','TEST_DAY_SECOND','TEST_SKU_OC_50',?, 'ENTREE',?,'valide',0,'{}','synthetic-season')`);
  movement.run('TEST_REPORT_SECOND', 'report_cloture', '10');
  movement.run('TEST_RESTOCK_SECOND', 'reappro', '5');
  const body = index => {
    const sale = h.body('SECOND_' + String(index).padStart(3, '0'), 'TEST_DAY_SECOND');
    sale.transaction.mission_id = 'TEST_EVENT_SECOND';
    sale.transaction.date_heure = '2026-12-06T11:00:00+01:00';
    for (const line of sale.lines) line.mission_id = 'TEST_EVENT_SECOND';
    return sale;
  };
  for (let index = 0; index < 15; index++) assert.equal((await h.post(body(index))).status, 201);
  assert.equal((await h.post(body(15))).status, 409);
  h.database.close();
});
