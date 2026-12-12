const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { prepareImport } = require('../ops/prepare-v3-import.cjs');
const { createBatchFingerprint } = require('../ops/apply-v3-import.cjs');
const { reconcileFiles } = require('../ops/reconcile-v3-import.cjs');

const root = path.resolve(__dirname, '..');

function readInputFixture() {
  return JSON.parse(execFileSync(process.execPath, [
    path.join(__dirname, 'fixtures/lugdurum-v3-synthetic-export.cjs')
  ], { encoding: 'utf8' }));
}

function sqlText(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function makeDump(importId, trailingSql = '') {
  const source = readInputFixture();
  const plan = prepareImport({ input: source, importId, batchSize: 50 });
  if (!plan.can_apply) throw new Error('Synthetic import fixture should be applicable.');
  const migrationSql = fs.readdirSync(path.join(root, 'db/migrations'))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort()
    .map((name) => fs.readFileSync(path.join(root, 'db/migrations', name), 'utf8'));
  const statements = plan.batches.flat();
  for (const batch of plan.record_batches) {
    const fingerprint = createBatchFingerprint(plan, batch);
    statements.push(
      'INSERT INTO import_batch_receipts ' +
      '(import_id,batch_id,table_name,batch_index,payload_fingerprint,row_count,expected_batch_count,created_at) VALUES (' +
      [importId, batch.table + ':' + batch.batch_index, batch.table, batch.batch_index,
        fingerprint, batch.records.length, plan.total_record_batches, '2026-12-09T14:00:00.000Z']
        .map((value) => typeof value === 'number' ? String(value) : sqlText(value)).join(', ') + ');'
    );
  }
  return { source, plan, sql: [...migrationSql, ...statements, trailingSql].filter(Boolean).join('\n') };
}

function writeInputs(source, sql) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lugdurum-v3-reconcile-'));
  const sourcePath = path.join(directory, 'synthetic-source.json');
  const dumpPath = path.join(directory, 'synthetic-d1.sql');
  fs.writeFileSync(sourcePath, JSON.stringify(source), { mode: 0o600 });
  fs.writeFileSync(dumpPath, sql, { mode: 0o600 });
  return { directory, sourcePath, dumpPath };
}

test('réconcilie en mémoire la source synthétique, les lignes D1 et les reçus de tous les lots', () => {
  const importId = 'fixture:reconcile-exact';
  const fixture = makeDump(importId);
  const files = writeInputs(fixture.source, fixture.sql);
  try {
    const report = reconcileFiles({ sourcePath: files.sourcePath, dumpPath: files.dumpPath, importId });
    assert.equal(report.ok, true, JSON.stringify(report));
    assert.equal(report.schema_version, '0009');
    assert.equal(report.source_rows, 9);
    assert.equal(report.imported_rows, 9);
    assert.equal(report.table_count, 8);
    assert.ok(report.tables.every((table) => table.ok && table.missing_count === 0 && table.extra_count === 0));
    assert.equal(JSON.stringify(report).includes('TEST_TX_20261205_001'), false);
    assert.equal(JSON.stringify(report).includes('Cognac'), false);
  } finally { fs.rmSync(files.directory, { recursive: true, force: true }); }
});

test('signale un champ métier modifié sans révéler sa valeur ni la ligne source', () => {
  const importId = 'fixture:reconcile-modified';
  const fixture = makeDump(importId);
  const catalogue = fixture.plan.record_batches.find((batch) => batch.table === 'catalogue').records[0].record;
  const changedSql = `UPDATE catalogue SET parfum_nom='Synthetic changed value' WHERE sku_id=${sqlText(catalogue.sku_id)};`;
  const files = writeInputs(fixture.source, fixture.sql + '\n' + changedSql);
  try {
    const report = reconcileFiles({ sourcePath: files.sourcePath, dumpPath: files.dumpPath, importId });
    assert.equal(report.ok, false);
    const catalogueResult = report.tables.find((table) => table.table === 'catalogue');
    assert.equal(catalogueResult.changed_row_count, 1);
    assert.equal(catalogueResult.field_mismatch_counts.parfum_nom, 1);
    assert.equal(JSON.stringify(report).includes('Synthetic changed value'), false);
    assert.equal(JSON.stringify(report).includes(catalogue.sku_id), false);
  } finally { fs.rmSync(files.directory, { recursive: true, force: true }); }
});

test('refuse de déclarer réconcilié un import marqué par un tombstone de rollback', () => {
  const importId = 'fixture:reconcile-rolled-back';
  const fixture = makeDump(importId);
  const rollbackSql = 'INSERT INTO import_rollback_receipts ' +
    '(import_id,source_name,source_revision,rolled_back_at,reason,row_counts_json) VALUES (' +
    [importId, fixture.plan.source_name, fixture.plan.source_revision, '2026-12-09T14:10:00.000Z',
      'synthetic reconciliation test', '{}'].map(sqlText).join(', ') + ');';
  const files = writeInputs(fixture.source, fixture.sql + '\n' + rollbackSql);
  try {
    const report = reconcileFiles({ sourcePath: files.sourcePath, dumpPath: files.dumpPath, importId });
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((error) => error.code === 'import_rolled_back'));
    assert.equal(JSON.stringify(report).includes(importId), false);
  } finally { fs.rmSync(files.directory, { recursive: true, force: true }); }
});

test('refuse un reçu dont l’empreinte de lot ne correspond pas à la source synthétique', () => {
  const importId = 'fixture:reconcile-receipt-mismatch';
  const fixture = makeDump(importId);
  const badReceipt = `UPDATE import_batch_receipts SET payload_fingerprint=${sqlText('f'.repeat(64))} ` +
    `WHERE import_id=${sqlText(importId)} AND batch_id='catalogue:0';`;
  const files = writeInputs(fixture.source, fixture.sql + '\n' + badReceipt);
  try {
    const report = reconcileFiles({ sourcePath: files.sourcePath, dumpPath: files.dumpPath, importId });
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((error) => error.code === 'import_receipt_mismatch'));
    assert.equal(JSON.stringify(report).includes(importId), false);
  } finally { fs.rmSync(files.directory, { recursive: true, force: true }); }
});
