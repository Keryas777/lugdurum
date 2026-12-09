#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseInventory } = require('./generate-v3-schema.cjs');
const { prepareImport } = require('./prepare-v3-import.cjs');
const { createBatchFingerprint } = require('./apply-v3-import.cjs');
const { latestSchemaVersion, openBackupInMemory } = require('./verify-v3-d1-backup.cjs');

const ROOT = path.resolve(__dirname, '..');
const INVENTORY_PATH = path.join(ROOT, 'docs/architecture/lugdurum-v3-sheets-inventory.md');
const MAX_SOURCE_BYTES = 128 * 1024 * 1024;

function parseArgs(argv) {
  const args = { tables: [], expectedVersion: latestSchemaVersion() };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--help') args.help = true;
    else if (value === '--source') args.sourcePath = argv[++index];
    else if (value === '--dump') args.dumpPath = argv[++index];
    else if (value === '--import-id') args.importId = argv[++index];
    else if (value === '--table') args.tables.push(argv[++index]);
    else if (value === '--expected-version') args.expectedVersion = argv[++index];
    else throw new Error('Option inconnue.');
  }
  if (!args.help && (!args.sourcePath || !args.dumpPath || !args.importId)) {
    throw new Error('Indique --source, --dump et --import-id.');
  }
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(String(args.importId || ''))) {
    if (!args.help) throw new Error('Identifiant d’import invalide.');
  }
  if (!/^\d{4}$/.test(String(args.expectedVersion || ''))) throw new Error('Version de schéma invalide.');
  if (args.tables.some((table) => typeof table !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(table))) {
    throw new Error('Nom de table invalide.');
  }
  return args;
}

function quoteIdentifier(value) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(value || ''))) throw new Error('Identifiant SQL invalide.');
  return `"${value}"`;
}

function sameValue(left, right) {
  if (left === null || left === undefined || right === null || right === undefined) {
    return (left === null || left === undefined) && (right === null || right === undefined);
  }
  return String(left) === String(right);
}

function sourcePlan(source, importId, selectedTables = []) {
  const plan = prepareImport({ input: source, importId, selectedTables });
  if (!plan.can_apply || plan.errors.length) {
    const codes = [...new Set(plan.errors.map((error) => String(error.code || 'invalid_source')))].sort();
    throw new Error(`Préflight source invalide (${codes.join(', ')}).`);
  }
  if (plan.total_prepared_rows < 1 || plan.total_record_batches < 1) {
    throw new Error('Aucune ligne source à réconcilier.');
  }
  return plan;
}

function reconcileDatabase({ source, database, importId, selectedTables = [], expectedVersion = latestSchemaVersion() }) {
  const plan = sourcePlan(source, importId, selectedTables);
  const errors = [];
  const schemaVersion = String(database.prepare('SELECT MAX(version) AS version FROM schema_versions').get()?.version || '');
  if (schemaVersion !== String(expectedVersion)) errors.push({ code: 'schema_version_mismatch' });

  const rollback = database.prepare(
    'SELECT import_id FROM import_rollback_receipts WHERE import_id = ? LIMIT 1'
  ).get(importId);
  if (rollback) errors.push({ code: 'import_rolled_back' });

  const run = database.prepare(
    'SELECT source_name, source_revision, status FROM import_runs WHERE import_id = ? LIMIT 1'
  ).get(importId);
  if (!run) errors.push({ code: 'import_missing' });
  else {
    if (String(run.status || '') !== 'complete') errors.push({ code: 'import_not_complete' });
    if (String(run.source_name || '') !== String(plan.source_name || '') ||
        (run.source_revision == null ? null : String(run.source_revision)) !==
        (plan.source_revision == null ? null : String(plan.source_revision))) {
      errors.push({ code: 'import_source_mismatch' });
    }
  }

  const expectedBatches = new Map(plan.record_batches.map((batch) => [
    `${batch.table}:${batch.batch_index}`,
    { batch, fingerprint: createBatchFingerprint(plan, batch) }
  ]));
  const receipts = database.prepare(
    'SELECT batch_id, table_name, batch_index, payload_fingerprint, row_count, expected_batch_count ' +
    'FROM import_batch_receipts WHERE import_id = ?'
  ).all(importId);
  if (receipts.length !== expectedBatches.size) errors.push({ code: 'import_receipt_count_mismatch' });
  const receiptKeys = new Set();
  for (const receipt of receipts) {
    const key = String(receipt.batch_id || '');
    const expected = expectedBatches.get(key);
    if (!expected || receiptKeys.has(key)) {
      errors.push({ code: 'import_receipt_mismatch' });
      continue;
    }
    receiptKeys.add(key);
    if (String(receipt.table_name || '') !== expected.batch.table ||
        Number(receipt.batch_index) !== expected.batch.batch_index ||
        String(receipt.payload_fingerprint || '') !== expected.fingerprint ||
        Number(receipt.row_count) !== expected.batch.records.length ||
        Number(receipt.expected_batch_count) !== plan.total_record_batches) {
      errors.push({ code: 'import_receipt_mismatch', table: expected.batch.table });
    }
  }

  const schema = new Map(parseInventory(fs.readFileSync(INVENTORY_PATH, 'utf8'))
    .map((table) => [table.name, table]));
  const reports = [];
  for (const tableName of new Set(plan.record_batches.map((batch) => batch.table))) {
    const table = schema.get(tableName);
    if (!table) throw new Error('Schéma source invalide.');
    const keyField = table.keyField || '_source_record_key';
    const quotedTable = quoteIdentifier(tableName);
    const quotedKey = quoteIdentifier(keyField);
    const expectedRows = plan.record_batches.filter((batch) => batch.table === tableName)
      .flatMap((batch) => batch.records.map((item) => item.record));
    const expectedByKey = new Map(expectedRows.map((row) => [String(row[keyField] || ''), row]));
    const actualImported = database.prepare(
      `SELECT ${quotedKey} AS entity_key FROM ${quotedTable} WHERE "_source_import_id" = ?`
    ).all(importId);
    const actualKeys = new Set(actualImported.map((row) => String(row.entity_key || '')));
    const extraCount = [...actualKeys].filter((key) => !expectedByKey.has(key)).length;
    const fieldMismatchCounts = new Map();
    let missingCount = 0;
    let ownershipMismatchCount = 0;
    let changedRowCount = 0;

    const fields = [
      ...table.columns.map((column) => column.target),
      ...(table.keyField ? [] : ['_source_record_key']),
      '_source_row_number', '_source_values_json', '_source_import_id', '_revision'
    ];
    const selectedFields = [...new Set([keyField, ...fields])].map(quoteIdentifier).join(', ');
    const lookup = database.prepare(`SELECT ${selectedFields} FROM ${quotedTable} WHERE ${quotedKey} = ? LIMIT 1`);
    for (const [key, expectedRow] of expectedByKey) {
      const actual = lookup.get(key);
      if (!actual) { missingCount += 1; continue; }
      const rowMismatches = [];
      for (const field of fields) {
        if (sameValue(actual[field], expectedRow[field] ?? (field === '_source_import_id' ? importId :
          field === '_revision' ? 1 : null))) continue;
        rowMismatches.push(field);
        fieldMismatchCounts.set(field, (fieldMismatchCounts.get(field) || 0) + 1);
      }
      if (!sameValue(actual._source_import_id, importId)) ownershipMismatchCount += 1;
      if (rowMismatches.length) changedRowCount += 1;
    }
    const expectedCount = expectedRows.length;
    const actualImportCount = actualImported.length;
    const ok = expectedCount === actualImportCount && missingCount === 0 && extraCount === 0 &&
      ownershipMismatchCount === 0 && changedRowCount === 0;
    reports.push({
      table: tableName,
      expected_count: expectedCount,
      actual_import_count: actualImportCount,
      missing_count: missingCount,
      extra_count: extraCount,
      ownership_mismatch_count: ownershipMismatchCount,
      changed_row_count: changedRowCount,
      field_mismatch_counts: Object.fromEntries([...fieldMismatchCounts.entries()].sort()),
      ok
    });
  }
  const sourceRows = reports.reduce((sum, item) => sum + item.expected_count, 0);
  const importedRows = reports.reduce((sum, item) => sum + item.actual_import_count, 0);
  const rowMismatches = reports.some((item) => !item.ok);
  return {
    ok: errors.length === 0 && !rowMismatches,
    schema_version: schemaVersion,
    source_rows: sourceRows,
    imported_rows: importedRows,
    table_count: reports.length,
    tables: reports,
    errors: [...new Map(errors.map((item) => [`${item.code}:${item.table || ''}`, item])).values()]
  };
}

function reconcileFiles({ sourcePath, dumpPath, importId, selectedTables = [], expectedVersion = latestSchemaVersion() }) {
  const sourceInfo = fs.statSync(path.resolve(sourcePath));
  if (!sourceInfo.isFile() || sourceInfo.size === 0 || sourceInfo.size > MAX_SOURCE_BYTES) {
    throw new Error('Taille de source invalide ou supérieure à 128 Mio.');
  }
  let source;
  try { source = JSON.parse(fs.readFileSync(path.resolve(sourcePath), 'utf8')); }
  catch { throw new Error('La source JSON est invalide.'); }
  const restored = openBackupInMemory(dumpPath, expectedVersion);
  try {
    const report = reconcileDatabase({ source, database: restored.database, importId, selectedTables, expectedVersion });
    return { ...report, dump: restored.metadata };
  } finally { restored.database.close(); }
}

function run(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write('Usage: node ops/reconcile-v3-import.cjs --source <export.json> --dump <d1-export.sql> --import-id <id> [--table <name>] [--expected-version 0008]\n');
    process.stdout.write('Compare en SQLite mémoire les colonnes importées et les reçus; le rapport ne contient que des compteurs et noms de champs. Aucun réseau ni fichier de base n’est utilisé.\n');
    return;
  }
  const report = reconcileFiles(args);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!report.ok) process.exitCode = 2;
}

if (require.main === module) {
  try { run(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { parseArgs, reconcileDatabase, reconcileFiles };
