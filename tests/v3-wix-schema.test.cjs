const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '..');
const initialGoalsSql = fs.readFileSync(path.join(root, 'db/migrations/0002_collective_goals.sql'), 'utf8');
const migrationSql = fs.readFileSync(path.join(root, 'db/migrations/0009_wix_orders_and_current_goal.sql'), 'utf8');

function databaseWithTargets(targets = '[15000,16000,17500]') {
  const database = new DatabaseSync(':memory:');
  database.exec(`CREATE TABLE schema_versions (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL, checksum TEXT NOT NULL);
    CREATE TABLE objectifs_collectifs (
      goal_id TEXT PRIMARY KEY, title TEXT NOT NULL, starts_on TEXT NOT NULL, ends_on TEXT NOT NULL,
      targets_json TEXT NOT NULL, journee_ids_json TEXT NOT NULL, seller_ids_json TEXT NOT NULL,
      actif INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );`);
  if (targets === 'fresh') {
    database.exec(initialGoalsSql);
  } else {
    database.prepare(`INSERT INTO objectifs_collectifs VALUES (?, ?, ?, ?, ?, '[]', '[]', 1, 'created', 'edited')`)
      .run('noel-2026', 'Objectif Noël 2026', '2026-11-28', '2026-12-13', targets);
  }
  return database;
}

test('fresh collective-goal configuration uses the three approved Christmas targets', () => {
  const database = databaseWithTargets('fresh');
  assert.deepEqual(JSON.parse(database.prepare('SELECT targets_json FROM objectifs_collectifs WHERE goal_id=?').get('noel-2026').targets_json),
    [15000, 17500, 20000]);
  database.close();
});

test('0009 upgrades only the obsolete default and preserves operator-edited targets', () => {
  for (const [input, expected] of [
    ['[15000,16000,17500]', [15000, 17500, 20000]],
    ['[14000,18000,21000]', [14000, 18000, 21000]]
  ]) {
    const database = databaseWithTargets(input);
    database.exec(migrationSql);
    database.exec(migrationSql);
    const row = database.prepare('SELECT targets_json, updated_at FROM objectifs_collectifs WHERE goal_id=?').get('noel-2026');
    assert.deepEqual(JSON.parse(row.targets_json), expected);
    assert.equal(row.updated_at === 'edited', input !== '[15000,16000,17500]');
    assert.equal(database.prepare("SELECT count(*) AS n FROM schema_versions WHERE version='0009'").get().n, 1);
    database.close();
  }
});

test('Wix storage keys one canonical order and one line per order key across CSV and API sources', () => {
  const database = databaseWithTargets();
  database.exec(`CREATE TABLE catalogue (sku_id TEXT PRIMARY KEY NOT NULL);
    INSERT INTO catalogue (sku_id) VALUES ('VB_20');`);
  database.exec(migrationSql);
  const insertOrder = database.prepare(`INSERT INTO wix_orders
    (wix_order_id, created_at, updated_at, source_origin, payload_fingerprint, synced_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(wix_order_id) DO UPDATE SET
      updated_at=excluded.updated_at, source_origin=excluded.source_origin,
      payload_fingerprint=excluded.payload_fingerprint, synced_at=excluded.synced_at`);
  insertOrder.run('order-1', '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z', 'csv', 'csv-digest', 't1');
  insertOrder.run('order-1', '2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z', 'api', 'api-digest', 't2');
  const insertLine = database.prepare(`INSERT INTO wix_order_lines
    (line_id, wix_order_id, line_key, wix_line_item_id, sku_id, quantity, line_total_cents, source_origin, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(wix_order_id, line_key) DO UPDATE SET
      quantity=excluded.quantity, line_total_cents=excluded.line_total_cents,
      source_origin=excluded.source_origin, synced_at=excluded.synced_at`);
  insertLine.run('l1-csv', 'order-1', 'item-1', 'item-1', 'VB_20', 1, 2000, 'csv', 't1');
  insertLine.run('l1-api', 'order-1', 'item-1', 'item-1', 'VB_20', 2, 4000, 'api', 't2');
  assert.equal(database.prepare('SELECT count(*) AS n FROM wix_orders').get().n, 1);
  assert.equal(database.prepare('SELECT count(*) AS n FROM wix_order_lines').get().n, 1);
  assert.equal(database.prepare('SELECT quantity FROM wix_order_lines').get().quantity, 2);
  assert.equal(database.prepare("SELECT source_origin FROM wix_orders WHERE wix_order_id='order-1'").get().source_origin, 'api');
  database.close();
});

test('webhook inbox and CSV batch receipts deduplicate retries without storing payloads', () => {
  const database = databaseWithTargets();
  database.exec(migrationSql);
  database.prepare(`INSERT OR IGNORE INTO wix_import_batches
    (import_id, source_fingerprint, row_count, created_at, state) VALUES (?, ?, ?, ?, ?)`)
    .run('batch-1', 'sha256-fixture', 3, 't1', 'completed');
  database.prepare(`INSERT OR IGNORE INTO wix_import_batches
    (import_id, source_fingerprint, row_count, created_at, state) VALUES (?, ?, ?, ?, ?)`)
    .run('batch-1', 'sha256-fixture', 3, 't2', 'completed');
  database.prepare(`INSERT OR IGNORE INTO wix_webhook_inbox
    (event_id, event_type, wix_order_id, payload_digest, received_at) VALUES (?, ?, ?, ?, ?)`)
    .run('event-1', 'order.updated', 'order-1', 'sha256-event-fixture', 't1');
  database.prepare(`INSERT OR IGNORE INTO wix_webhook_inbox
    (event_id, event_type, wix_order_id, payload_digest, received_at) VALUES (?, ?, ?, ?, ?)`)
    .run('event-1', 'order.updated', 'order-1', 'sha256-event-fixture', 't2');
  assert.equal(database.prepare('SELECT count(*) AS n FROM wix_import_batches').get().n, 1);
  assert.equal(database.prepare('SELECT count(*) AS n FROM wix_webhook_inbox').get().n, 1);
  assert.equal(database.prepare('SELECT count(*) AS n FROM wix_webhook_inbox WHERE payload_digest=?').get('sha256-event-fixture').n, 1);
  assert.deepEqual(database.prepare('PRAGMA table_info(wix_webhook_inbox)').all().map(row => row.name).includes('payload_json'), false);
  database.close();
});
