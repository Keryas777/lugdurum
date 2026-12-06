const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseInventory } = require('./generate-v3-schema.cjs');

const root = path.resolve(__dirname, '..');
const inventoryPath = path.join(root, 'docs/architecture/lugdurum-v3-sheets-inventory.md');

function quoteIdentifier(value) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error(`Identifiant SQL invalide : ${value}`);
  return `"${value}"`;
}

function quoteValue(value) {
  if (value === null || value === undefined || value === '') return 'NULL';
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('Valeur numérique non finie.');
  if (typeof value === 'object') throw new TypeError('Les cellules doivent être des valeurs JSON simples.');
  return `'${String(value).replace(/'/g, "''")}'`;
}

function normalizeCell(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('Valeur numérique non finie.');
  if (typeof value === 'object') throw new TypeError('Les cellules doivent être des valeurs JSON simples.');
  return String(value);
}

function stableRecordKey(sheetName, sourceRowNumber, values) {
  const digest = crypto.createHash('sha256')
    .update(JSON.stringify([sheetName, sourceRowNumber, values]))
    .digest('hex');
  return `${sheetName}:${digest}`;
}

function buildInsert(table, record, importId) {
  const metadataFields = new Set(['_source_row_number', '_source_values_json', '_source_import_id', '_revision']);
  const fields = Object.keys(record).filter((field) => !metadataFields.has(field));
  fields.push('_source_row_number', '_source_values_json', '_source_import_id', '_revision');
  const values = fields.map((field) => {
    if (field === '_source_row_number') return String(record._source_row_number);
    if (field === '_source_values_json') return record._source_values_json;
    if (field === '_source_import_id') return importId;
    if (field === '_revision') return '1';
    return record[field];
  });
  const names = fields.map(quoteIdentifier).join(', ');
  const encoded = values.map(quoteValue).join(', ');
  return `INSERT OR IGNORE INTO ${quoteIdentifier(table.name)} (${names}) VALUES (${encoded});`;
}

function prepareImport({ input, selectedTables = [], importId, batchSize = 50 }) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !input.tables || typeof input.tables !== 'object') {
    throw new TypeError('L’export doit être un objet contenant un dictionnaire tables.');
  }
  const safeImportId = String(importId || '').trim();
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(safeImportId)) {
    throw new TypeError('--import-id est obligatoire et limité aux lettres, chiffres, point, tiret, underscore et deux-points.');
  }
  const size = Math.max(1, Math.min(100, Number(batchSize) || 50));
  const schema = parseInventory(fs.readFileSync(inventoryPath, 'utf8'));
  const byName = new Map(schema.map((table) => [table.name, table]));
  const selected = selectedTables.length ? [...new Set(selectedTables)] : Object.keys(input.tables);
  const errors = [];
  const tableReports = [];
  const statements = [];
  const conflictChecks = new Map();
  const verificationChecks = new Map();
  const sourceName = String(input.source_name || 'google-sheets-export').slice(0, 100);
  const sourceRevision = input.source_revision == null ? null : String(input.source_revision).slice(0, 200);

  for (const tableName of selected) {
    const table = byName.get(tableName);
    const source = input.tables[tableName];
    if (!table || !source) {
      errors.push({ table: tableName, row: null, code: !table ? 'unknown_table' : 'missing_table_export' });
      continue;
    }
    if (!Array.isArray(source.headers) || !Array.isArray(source.rows)) {
      errors.push({ table: tableName, row: null, code: 'invalid_table_export' });
      continue;
    }
    const expectedHeaders = table.columns.map((column) => column.header);
    if (JSON.stringify(source.headers) !== JSON.stringify(expectedHeaders)) {
      errors.push({ table: tableName, row: null, code: 'header_mismatch' });
      continue;
    }

    const seenKeys = new Set();
    let blankRows = 0;
    let preparedRows = 0;
    const firstSourceRow = Number(source.first_source_row) || 2;
    for (let index = 0; index < source.rows.length; index += 1) {
      const sourceRowNumber = firstSourceRow + index;
      const values = source.rows[index];
      if (!Array.isArray(values)) {
        errors.push({ table: tableName, row: sourceRowNumber, code: 'row_not_array' });
        continue;
      }
      if (values.length > expectedHeaders.length) {
        errors.push({ table: tableName, row: sourceRowNumber, code: 'row_has_extra_cells' });
        continue;
      }
      const padded = [...values, ...Array(Math.max(0, expectedHeaders.length - values.length)).fill(null)];
      if (padded.every((value) => value === null || value === undefined || value === '')) {
        blankRows += 1;
        continue;
      }

      let normalized;
      try { normalized = padded.map(normalizeCell); }
      catch {
        errors.push({ table: tableName, row: sourceRowNumber, code: 'invalid_cell_value' });
        continue;
      }
      const record = {};
      for (let columnIndex = 0; columnIndex < table.columns.length; columnIndex += 1) {
        const column = table.columns[columnIndex];
        record[column.target] = normalized[columnIndex];
      }
      const keyValue = table.keyField ? record[table.keyField] : stableRecordKey(tableName, sourceRowNumber, padded);
      if (!String(keyValue || '').trim()) {
        errors.push({ table: tableName, row: sourceRowNumber, code: 'missing_primary_key' });
        continue;
      }
      const duplicateKey = String(keyValue);
      if (seenKeys.has(duplicateKey)) {
        errors.push({ table: tableName, row: sourceRowNumber, code: 'duplicate_source_key' });
        continue;
      }
      seenKeys.add(duplicateKey);
      if (!table.keyField) record._source_record_key = duplicateKey;
      record._source_row_number = sourceRowNumber;
      record._source_values_json = JSON.stringify({ headers: expectedHeaders, values: padded });
      statements.push(buildInsert(table, record, safeImportId));
      const keyColumn = table.keyField || '_source_record_key';
      if (!conflictChecks.has(tableName)) conflictChecks.set(tableName, []);
      if (!verificationChecks.has(tableName)) verificationChecks.set(tableName, []);
      conflictChecks.get(tableName).push(
        `(${quoteIdentifier(keyColumn)}=${quoteValue(duplicateKey)} AND "_source_values_json" != ${quoteValue(record._source_values_json)})`
      );
      verificationChecks.get(tableName).push(quoteValue(duplicateKey));
      preparedRows += 1;
    }
    tableReports.push({ table: tableName, source_rows: source.rows.length, prepared_rows: preparedRows, blank_rows: blankRows });
  }

  const importSummary = { source_name: sourceName, source_revision: sourceRevision, tables: tableReports, errors };
  const reportJson = JSON.stringify(importSummary);
  const now = new Date().toISOString();
  const start = `INSERT OR IGNORE INTO import_runs (import_id, source_name, source_revision, status, started_at, report_json) VALUES (${quoteValue(safeImportId)}, ${quoteValue(sourceName)}, ${quoteValue(sourceRevision)}, 'running', ${quoteValue(now)}, ${quoteValue(reportJson)});`;
  const finish = `UPDATE import_runs SET status='complete', completed_at=${quoteValue(now)}, report_json=${quoteValue(reportJson)} WHERE import_id=${quoteValue(safeImportId)};`;
  const allStatements = errors.length ? [] : [start, ...statements, finish];
  const preflightQueries = errors.length ? [] : [...conflictChecks.entries()].map(([tableName, predicates]) => {
    const table = byName.get(tableName);
    const keyColumn = table.keyField || '_source_record_key';
    return { table: tableName, sql: `SELECT ${quoteIdentifier(keyColumn)} AS record_key FROM ${quoteIdentifier(tableName)} WHERE ${predicates.join(' OR ')};` };
  });
  const verificationQueries = errors.length ? [] : [...verificationChecks.entries()].map(([tableName, keys]) => {
    const table = byName.get(tableName);
    const keyColumn = table.keyField || '_source_record_key';
    return { table: tableName, expected: keys.length, sql: `SELECT count(*) AS found FROM ${quoteIdentifier(tableName)} WHERE ${quoteIdentifier(keyColumn)} IN (${keys.join(', ')});` };
  });
  const batches = [];
  for (let offset = 0; offset < allStatements.length; offset += size) {
    batches.push(allStatements.slice(offset, offset + size));
  }
  const counts = tableReports.reduce((sum, table) => sum + table.prepared_rows, 0);
  return {
    import_id: safeImportId,
    source_name: sourceName,
    source_revision: sourceRevision,
    dry_run: true,
    can_apply: errors.length === 0,
    total_prepared_rows: counts,
    table_reports: tableReports,
    errors,
    batches,
    preflight_queries: preflightQueries,
    verification_queries: verificationQueries
  };
}

function evaluatePreflight(plan, queryResults) {
  const conflicts = [];
  for (let index = 0; index < plan.preflight_queries.length; index += 1) {
    const query = plan.preflight_queries[index];
    const result = queryResults[index];
    const rows = Array.isArray(result) ? result : result?.results || [];
    for (const row of rows) conflicts.push({ table: query.table, record_key: row.record_key });
  }
  return { ok: conflicts.length === 0, conflicts };
}

function evaluateVerification(plan, queryResults) {
  const mismatches = [];
  for (let index = 0; index < plan.verification_queries.length; index += 1) {
    const query = plan.verification_queries[index];
    const result = queryResults[index];
    const rows = Array.isArray(result) ? result : result?.results || [];
    const found = Number(rows[0]?.found) || 0;
    if (found !== query.expected) mismatches.push({ table: query.table, expected: query.expected, found });
  }
  return { ok: mismatches.length === 0, mismatches };
}

function parseArgs(argv) {
  const args = { tables: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--table') args.tables.push(argv[++index]);
    else if (value === '--input') args.inputPath = argv[++index];
    else if (value === '--import-id') args.importId = argv[++index];
    else if (value === '--batch-size') args.batchSize = argv[++index];
    else if (value === '--write-plan') args.outputPath = argv[++index];
    else if (value === '--help') args.help = true;
    else throw new Error(`Option inconnue : ${value}`);
  }
  return args;
}

if (require.main === module) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      process.stdout.write('Usage: npm run prepare:v3:import -- --input export.json --import-id v3-2026-12-05 [--table nom] [--batch-size 50] [--write-plan /tmp/plan.json]\n');
      process.exit(0);
    }
    if (!args.inputPath) throw new Error('--input est obligatoire.');
    const input = JSON.parse(fs.readFileSync(path.resolve(args.inputPath), 'utf8'));
    const plan = prepareImport({ input, selectedTables: args.tables, importId: args.importId, batchSize: args.batchSize });
    if (args.outputPath) {
      const outputPath = path.resolve(args.outputPath);
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, `${JSON.stringify(plan, null, 2)}\n`, { mode: 0o600 });
      fs.chmodSync(outputPath, 0o600);
    }
    const { batches: _batches, preflight_queries: _preflight, verification_queries: _verification, ...safeSummary } = plan;
    process.stdout.write(`${JSON.stringify({ ...safeSummary, batches: plan.batches.length, preflight_queries: plan.preflight_queries.length, verification_queries: plan.verification_queries.length, plan_path: args.outputPath ? path.resolve(args.outputPath) : null }, null, 2)}\n`);
    if (!plan.can_apply) process.exitCode = 2;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { prepareImport, evaluatePreflight, evaluateVerification };
