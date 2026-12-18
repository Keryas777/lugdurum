const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const migration = fs.readFileSync(
  path.join(__dirname, '..', 'db', 'migrations', '0008_sumup_attempt_schema_alignment.sql'),
  'utf8'
);

function fixture({ canonicalColumns = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE schema_versions (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL,
      checksum TEXT NOT NULL
    );
    CREATE TABLE utilisateurs (user_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE missions_vente (mission_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE journees_vente (journee_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE missions_stock (mission_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE sumup_payment_cancellations (cancellation_id TEXT PRIMARY KEY NOT NULL);
  `);
  const verificationColumns = canonicalColumns
    ? 'sumup_status TEXT NOT NULL DEFAULT \'\', transaction_code TEXT NOT NULL DEFAULT \'\', verify_count INTEGER NOT NULL DEFAULT 0, last_checked_at TEXT,'
    : 'checked_at TEXT, check_count INTEGER NOT NULL DEFAULT 0,';
  const stockReference = canonicalColumns
    ? 'REFERENCES missions_stock(mission_id)'
    : 'REFERENCES missions_stock(stock_mission_id)';
  db.exec(`
    CREATE TABLE sumup_payment_attempts (
      attempt_id TEXT PRIMARY KEY NOT NULL,
      transaction_id TEXT NOT NULL UNIQUE,
      consumed_operation_id TEXT UNIQUE,
      foreign_tx_id TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      journee_id TEXT NOT NULL,
      stock_mission_id TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL,
      state TEXT NOT NULL,
      ${verificationColumns}
      verified_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'CB',
      partial_cash_cents INTEGER NOT NULL DEFAULT 0,
      partial_cheque_cents INTEGER NOT NULL DEFAULT 0,
      sale_total_cents INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (stock_mission_id) ${stockReference}
    );
    CREATE INDEX idx_sumup_attempts_user_state
      ON sumup_payment_attempts(user_id, state, created_at);
    CREATE INDEX idx_sumup_attempts_context
      ON sumup_payment_attempts(journee_id, stock_mission_id, mission_id);
  `);
  return db;
}

for (const canonicalColumns of [false, true]) {
  test(`0008 normalizes the empty SumUp table (canonical columns: ${canonicalColumns})`, () => {
    const db = fixture({ canonicalColumns });
    db.exec(migration);

    const columns = db.prepare("PRAGMA table_info('sumup_payment_attempts')").all().map(row => row.name);
    assert.ok(columns.includes('sumup_status'));
    assert.ok(columns.includes('transaction_code'));
    assert.ok(columns.includes('verify_count'));
    assert.ok(columns.includes('last_checked_at'));
    assert.ok(!columns.includes('check_count'));
    assert.ok(!columns.includes('checked_at'));
    assert.equal(db.prepare('SELECT count(*) AS n FROM sumup_payment_attempts').get().n, 0);
    assert.equal(db.prepare('SELECT version FROM schema_versions').get().version, '0008');

    const stockForeignKey = db.prepare("PRAGMA foreign_key_list('sumup_payment_attempts')")
      .all()
      .find(row => row.table === 'missions_stock');
    assert.deepEqual(
      stockForeignKey && { table: stockForeignKey.table, from: stockForeignKey.from, to: stockForeignKey.to },
      { table: 'missions_stock', from: 'stock_mission_id', to: 'mission_id' }
    );
    db.close();
  });
}

test('0008 refuses to rebuild when payment history exists', () => {
  const db = fixture();
  db.exec('PRAGMA foreign_keys = OFF');
  db.prepare(`
    INSERT INTO sumup_payment_attempts (
      attempt_id, transaction_id, foreign_tx_id, user_id, mission_id,
      journee_id, stock_mission_id, amount_cents, currency, state,
      expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('a1', 't1', 'f1', 'u1', 'm1', 'd1', 's1', 100, 'EUR', 'pending',
    '2026-12-08T01:00:00.000Z', '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z');
  db.exec('BEGIN');
  assert.throws(() => db.exec(migration));
  db.exec('ROLLBACK');

  assert.equal(db.prepare('SELECT count(*) AS n FROM sumup_payment_attempts').get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='sumup_payment_attempts_v0008'").get().n, 0);
  db.close();
});
