const test = require('node:test');
const assert = require('node:assert/strict');
const { expectedVersions, pendingMigrations, checkAdditiveSql } = require('../ops/plan-v3-d1-migrations.cjs');

test('le registre existant détermine les migrations sans rejouer les versions appliquées', () => {
  const expected = expectedVersions('db/migrations');
  assert.equal(expected.length, 11);
  const remote = expected.slice(0, 9).map(({ version, checksum }) => ({ version, checksum }));
  assert.deepEqual(pendingMigrations(expected, remote), [
    '0010_admin_data_audit.sql', '0011_hourly_sales_stats_indexes.sql'
  ]);
  assert.throws(() => pendingMigrations(expected, remote.slice(1)), /divergente/);
  remote[2].checksum = 'changed';
  assert.throws(() => pendingMigrations(expected, remote), /divergente/);
});

test('la publication automatique refuse les modifications destructives', () => {
  assert.equal(checkAdditiveSql('ALTER TABLE x ADD COLUMN y TEXT;'), true);
  assert.equal(checkAdditiveSql('UPDATE x SET y=1;'), false);
  assert.equal(checkAdditiveSql('DROP TABLE x;'), false);
});
