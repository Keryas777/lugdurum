const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const verifier = path.join(root, 'ops/verify-v3-d1-backup.cjs');

function makeTempDump(sql) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lugdurum-v3-backup-'));
  const file = path.join(directory, 'synthetic-export.sql');
  fs.writeFileSync(file, sql, { mode: 0o600 });
  return { directory, file };
}

test('restaure un export SQL synthétique en mémoire et ne révèle aucune ligne', () => {
  const migrations = fs.readdirSync(path.join(root, 'db/migrations'))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort()
    .map((name) => fs.readFileSync(path.join(root, 'db/migrations', name), 'utf8'));
  const syntheticRecord = "INSERT INTO catalogue (sku_id, parfum_code, parfum_nom, _source_row_number, _source_values_json, _source_import_id, _revision) VALUES ('TEST_BACKUP_SKU_SECRET', 'TEST', 'Fixture', 2, '{}', 'TEST_BACKUP_IMPORT', 1);";
  const temp = makeTempDump([...migrations, syntheticRecord].join('\n'));
  try {
    const result = spawnSync(process.execPath, [verifier, temp.file], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok, true);
    assert.equal(report.schema_version, '0009');
    assert.equal(report.integrity_check, 'ok');
    assert.equal(report.foreign_key_violations, 0);
    assert.ok(report.table_count > 0);
    assert.equal(result.stdout.includes('TEST_BACKUP_SKU_SECRET'), false);
    assert.equal(result.stdout.includes('Fixture'), false);
  } finally {
    fs.rmSync(temp.directory, { recursive: true, force: true });
  }
});

test('refuse un dump valide mais dont le schéma est en retard', () => {
  const schema = fs.readFileSync(path.join(root, 'db/migrations/0001_v3_schema.sql'), 'utf8');
  const temp = makeTempDump(schema);
  try {
    const result = spawnSync(process.execPath, [verifier, temp.file], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /version de schéma/);
    assert.equal(result.stderr.includes('CREATE TABLE'), false);
  } finally {
    fs.rmSync(temp.directory, { recursive: true, force: true });
  }
});

test('refuse une instruction SQL qui pourrait écrire hors de la base mémoire', () => {
  const secretLikeValue = 'TEST_BACKUP_SQL_PAYLOAD_NOT_LOGGED';
  const sidecar = path.join(os.tmpdir(), `lugdurum-v3-unexpected-${process.pid}.sqlite`);
  const temp = makeTempDump(`ATTACH DATABASE '${sidecar}' AS external_db; CREATE TABLE external_db.${secretLikeValue}(id);`);
  try {
    const result = spawnSync(process.execPath, [verifier, temp.file], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /incompatible avec la restitution isolée en mémoire/);
    assert.equal(result.stderr.includes(secretLikeValue), false);
    assert.equal(fs.existsSync(sidecar), false);
  } finally {
    fs.rmSync(sidecar, { force: true });
    fs.rmSync(temp.directory, { recursive: true, force: true });
  }
});
