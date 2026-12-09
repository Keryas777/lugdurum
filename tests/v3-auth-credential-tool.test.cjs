const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const tool = path.join(root, 'ops/create-v3-credential.cjs');

test('V3 credential tool creates a one-time random key and SQL containing only its hash', () => {
  const output = execFileSync(process.execPath, [tool, 'TEST_SELLER_01', 'iPhone préprod'], { encoding: 'utf8' });
  const record = JSON.parse(output);
  assert.equal(record.user_id, 'TEST_SELLER_01');
  assert.match(record.access_key, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(record.access_key, 'base64url').length, 32);
  const digest = createHash('sha256').update(record.access_key, 'utf8').digest('hex');
  assert.equal(record.secret_hash, digest);
  assert.match(record.sql, new RegExp(record.secret_hash));
  assert.equal(record.sql.includes(record.access_key), false);
  assert.match(record.sql, /INSERT INTO auth_credentials/);
});

test('V3 credential tool rejects invalid users and past expirations', () => {
  const invalidUser = spawnSync(process.execPath, [tool, 'bad user'], { encoding: 'utf8' });
  assert.equal(invalidUser.status, 2);
  const expired = spawnSync(process.execPath, [tool, 'TEST_USER', 'device', '2020-01-01T00:00:00.000Z'], { encoding: 'utf8' });
  assert.equal(expired.status, 2);
});
