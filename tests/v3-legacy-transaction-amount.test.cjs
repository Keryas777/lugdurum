const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { legacyTransactionAmountSql } = require('../worker/transaction-amount-sql.mjs');

test('les montants historiques suivent la priorité V2 et ignorent les métadonnées invalides', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE transactions (total_encaisse_ttc TEXT, total_catalogue_ttc TEXT, _source_values_json TEXT)');
  const insert = db.prepare('INSERT INTO transactions VALUES (?, ?, ?)');
  const source = JSON.stringify({ headers: ['autre', 'total_catalogue', 'total_encaisse'], values: ['x', '18,50', '12,25'] });
  insert.run('10', '20', source);
  insert.run(null, '20', source);
  insert.run(null, null, JSON.stringify({ headers: ['total_catalogue'], values: ['18,50'] }));
  insert.run('', '', 'not json');
  const sql = legacyTransactionAmountSql('t');
  assert.deepEqual(db.prepare('SELECT ' + sql + ' AS amount FROM transactions t').all().map(row => row.amount),
    ['10', '12,25', '18,50', '0']);
  const collected = legacyTransactionAmountSql('t', { collectedOnly: true, missing: "''" });
  assert.deepEqual(db.prepare('SELECT ' + collected + ' AS amount FROM transactions t').all().map(row => row.amount),
    ['10', '12,25', '', '']);
  assert.throws(() => legacyTransactionAmountSql('t; DROP TABLE transactions'), /invalid_sql_alias/);
  db.close();
});
