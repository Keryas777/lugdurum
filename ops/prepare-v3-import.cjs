const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseInventory } = require('./generate-v3-schema.cjs');

const root = path.resolve(__dirname, '..');
const inventoryPath = path.join(root, 'docs/architecture/lugdurum-v3-sheets-inventory.md');
const PREFLIGHT_CHUNK_SIZE = 250;
const IMPORT_RELATIONS = [
  ['inscriptions_evenements', 'responsable_user_id', 'utilisateurs', 'user_id'],
  ['missions_vente', 'inscription_id', 'inscriptions_evenements', 'inscription_id'],
  ['missions_vente', 'responsable_user_id', 'utilisateurs', 'user_id'],
  ['missions_stock', 'responsable_user_id', 'utilisateurs', 'user_id'],
  ['journees_vente', 'mission_id', 'missions_vente', 'mission_id'],
  ['journees_vente', 'stock_mission_id', 'missions_stock', 'mission_id'],
  ['transactions', 'mission_id', 'missions_vente', 'mission_id'],
  ['transactions', 'stock_mission_id', 'missions_stock', 'mission_id'],
  ['transactions', 'journee_id', 'journees_vente', 'journee_id'],
  ['transactions', 'user_id', 'utilisateurs', 'user_id'],
  ['ventes_lignes', 'transaction_id', 'transactions', 'transaction_id'],
  ['ventes_lignes', 'mission_id', 'missions_vente', 'mission_id'],
  ['ventes_lignes', 'stock_mission_id', 'missions_stock', 'mission_id'],
  ['ventes_lignes', 'journee_id', 'journees_vente', 'journee_id'],
  ['ventes_lignes', 'sku_id', 'catalogue', 'sku_id'],
  ['frais', 'mission_id', 'missions_vente', 'mission_id'],
  ['frais', 'stock_mission_id', 'missions_stock', 'mission_id'],
  ['frais', 'journee_id', 'journees_vente', 'journee_id'],
  ['frais', 'user_id', 'utilisateurs', 'user_id'],
  ['clotures_journees', 'stock_mission_id', 'missions_stock', 'mission_id'],
  ['clotures_journees', 'journee_id', 'journees_vente', 'journee_id'],
  ['clotures_journees', 'mission_id', 'missions_vente', 'mission_id'],
  ['mouvements_stock', 'stock_mission_id', 'missions_stock', 'mission_id'],
  ['mouvements_stock', 'journee_id', 'journees_vente', 'journee_id'],
  ['mouvements_stock', 'transaction_id', 'transactions', 'transaction_id'],
  ['mouvements_stock', 'ligne_id', 'ventes_lignes', 'ligne_id'],
  ['mouvements_stock', 'sku_id', 'catalogue', 'sku_id'],
  ['mouvements_stock', 'user_id', 'utilisateurs', 'user_id'],
  ['mouvements_stock', 'from_journee_id', 'journees_vente', 'journee_id'],
  ['mouvements_stock', 'to_journee_id', 'journees_vente', 'journee_id'],
  ['commandes_pro', 'client_id', 'clients', 'client_id'],
  ['commandes_pro_lignes', 'commande_id', 'commandes_pro', 'commande_id'],
  ['commandes_pro_lignes', 'sku_id', 'catalogue', 'sku_id'],
  ['documents', 'client_id', 'clients', 'client_id'],
  ['documents', 'commande_id', 'commandes_pro', 'commande_id'],
  ['recettes', 'recette_source_id', 'recettes', 'recette_id'],
  ['recettes_ingredients', 'recette_id', 'recettes', 'recette_id'],
  ['recettes_ingredients', 'ingredient_id', 'ingredients', 'ingredient_id'],
  ['cuvees', 'recette_id', 'recettes', 'recette_id'],
  ['cuvees', 'recette_source_id', 'recettes', 'recette_id'],
  ['cuvees_ingredients_reels', 'cuvee_id', 'cuvees', 'cuvee_id'],
  ['cuvees_ingredients_reels', 'ingredient_id', 'ingredients', 'ingredient_id'],
  ['matieres_lots', 'matiere_id', 'matieres_premieres', 'matiere_id'],
  ['cuvees_matieres_consommees', 'cuvee_id', 'cuvees', 'cuvee_id'],
  ['cuvees_matieres_consommees', 'lot_id', 'matieres_lots', 'lot_id'],
  ['cuvees_matieres_consommees', 'matiere_id', 'matieres_premieres', 'matiere_id'],
  ['mouvements_matieres', 'lot_id', 'matieres_lots', 'lot_id'],
  ['mouvements_matieres', 'matiere_id', 'matieres_premieres', 'matiere_id']
];

function chunk(items, size = PREFLIGHT_CHUNK_SIZE) {
  const output = [];
  for (let offset = 0; offset < items.length; offset += size) output.push(items.slice(offset, offset + size));
  return output;
}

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

const DATE_ONLY_HEADERS = new Set([
  'date', 'date_debut', 'date_fin', 'date_commande', 'date_dossier_envoye', 'date_acceptation',
  'date_livraison_prevue', 'date_document', 'date_echeance', 'date_achat',
  'date_lancement', 'date_filtration', 'date_mise_bouteille'
]);
const DATE_TIME_HEADERS = new Set([
  'date_heure', 'date_cloture', 'created_at', 'updated_at', 'started_at',
  'closed_at', 'email_envoye_at'
]);
const DAY_LINKED_TABLES = new Set(['transactions', 'ventes_lignes', 'frais']);
const LEGACY_ORPHAN_RELATIONS = new Set([
  'inscriptions_evenements.responsable_user_id',
  'commandes_pro_lignes.commande_id'
]);

function timeZoneOffsetMinutes(instantMs, timeZone) {
  const label = new Intl.DateTimeFormat('en-GB', {
    timeZone, timeZoneName: 'longOffset'
  }).formatToParts(new Date(instantMs)).find((part) => part.type === 'timeZoneName')?.value || '';
  if (label === 'GMT' || label === 'UTC') return 0;
  const match = label.match(/^GMT([+-])(\d{2}):(\d{2})$/);
  if (!match) throw new TypeError('Fuseau horaire source invalide.');
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === '-' ? -minutes : minutes;
}

function normalizeDateSerial(value, header, timeZone) {
  if (!Number.isFinite(value) || value < -100000 || value > 100000) {
    throw new TypeError('Numéro de série de date invalide.');
  }
  const millisecondsPerDay = 86400000;
  const wholeDays = Math.floor(value);
  const fractionMilliseconds = Math.round((value - wholeDays) * millisecondsPerDay);
  const wallDate = new Date(Date.UTC(1899, 11, 30) + wholeDays * millisecondsPerDay + fractionMilliseconds);
  if (!Number.isFinite(wallDate.getTime())) throw new TypeError('Numéro de série de date invalide.');
  if (DATE_ONLY_HEADERS.has(header)) return wallDate.toISOString().slice(0, 10);
  let offset = timeZoneOffsetMinutes(wallDate.getTime(), timeZone);
  let utcMilliseconds = wallDate.getTime() - offset * 60000;
  const actualOffset = timeZoneOffsetMinutes(utcMilliseconds, timeZone);
  if (actualOffset !== offset) {
    offset = actualOffset;
    utcMilliseconds = wallDate.getTime() - offset * 60000;
    if (timeZoneOffsetMinutes(utcMilliseconds, timeZone) !== offset) {
      throw new TypeError('Heure source ambiguë au changement de fuseau.');
    }
  }
  const sign = offset < 0 ? '-' : '+';
  const absolute = Math.abs(offset);
  const offsetLabel = sign + String(Math.floor(absolute / 60)).padStart(2, '0') + ':' +
    String(absolute % 60).padStart(2, '0');
  return wallDate.toISOString().slice(0, 23) + offsetLabel;
}

function normalizeCell(value, header, timeZone = 'Europe/Paris') {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Valeur numérique non finie.');
    if (DATE_ONLY_HEADERS.has(header) || DATE_TIME_HEADERS.has(header)) {
      return normalizeDateSerial(value, header, timeZone);
    }
  }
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
  const inventoryOrder = new Map(schema.map((table, index) => [table.name, index]));
  selected.sort((left, right) =>
    (inventoryOrder.get(left) ?? Number.MAX_SAFE_INTEGER) -
    (inventoryOrder.get(right) ?? Number.MAX_SAFE_INTEGER));
  const errors = [];
  const tableReports = [];
  const statements = [];
  const conflictChecks = new Map();
  const verificationChecks = new Map();
  const sourceRecordsByTable = new Map();
  const dayById = new Map();
  const warnings = [];
  const normalizationSummary = {};
  const sourceTimeZone = String(input.time_zone || input.source_time_zone || 'Europe/Paris');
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
    const extraHeaders = source.headers.slice(expectedHeaders.length);
    const allowedLegacyHeaders = tableName === 'transactions' &&
      extraHeaders.every(header => ['total_encaisse', 'total_catalogue'].includes(header)) &&
      new Set(extraHeaders).size === extraHeaders.length;
    if (JSON.stringify(source.headers.slice(0, expectedHeaders.length)) !== JSON.stringify(expectedHeaders) ||
        (extraHeaders.length && !allowedLegacyHeaders)) {
      errors.push({ table: tableName, row: null, code: 'header_mismatch' });
      continue;
    }

    const seenKeys = new Set();
    sourceRecordsByTable.set(tableName, []);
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
      if (values.length > source.headers.length) {
        errors.push({ table: tableName, row: sourceRowNumber, code: 'row_has_extra_cells' });
        continue;
      }
      const padded = [...values, ...Array(Math.max(0, source.headers.length - values.length)).fill(null)];
      if (padded.every((value) => value === null || value === undefined || value === '')) {
        blankRows += 1;
        continue;
      }

      let normalized;
      try {
        normalized = padded.map((value, index) =>
          normalizeCell(value, source.headers[index], sourceTimeZone));
      } catch {
        errors.push({ table: tableName, row: sourceRowNumber, code: 'invalid_cell_value' });
        continue;
      }
      const record = {};
      for (let columnIndex = 0; columnIndex < table.columns.length; columnIndex += 1) {
        const column = table.columns[columnIndex];
        record[column.target] = normalized[columnIndex];
      }
      if (DAY_LINKED_TABLES.has(tableName) && record.journee_id) {
        const linkedDay = dayById.get(String(record.journee_id));
        if (linkedDay) {
          const eventId = String(linkedDay.mission_id || '');
          const stockId = String(linkedDay.stock_mission_id || '');
          const currentMissionId = String(record.mission_id || '');
          const stats = normalizationSummary[tableName] || {
            mission_id_to_event: 0, stock_mission_id_from_day: 0
          };
          if (eventId && stockId && currentMissionId === stockId && currentMissionId !== eventId) {
            record.mission_id = eventId;
            stats.mission_id_to_event += 1;
          }
          if (stockId && !String(record.stock_mission_id || '').trim()) {
            record.stock_mission_id = stockId;
            stats.stock_mission_id_from_day += 1;
          }
          if (stats.mission_id_to_event || stats.stock_mission_id_from_day) {
            normalizationSummary[tableName] = stats;
          }
        }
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
      sourceRecordsByTable.get(tableName).push({ row: sourceRowNumber, record });
      if (!table.keyField) record._source_record_key = duplicateKey;
      record._source_row_number = sourceRowNumber;
      record._source_values_json = JSON.stringify({ headers: source.headers, values: padded });
      statements.push(buildInsert(table, record, safeImportId));
      const keyColumn = table.keyField || '_source_record_key';
      if (!conflictChecks.has(tableName)) conflictChecks.set(tableName, []);
      if (!verificationChecks.has(tableName)) verificationChecks.set(tableName, []);
      conflictChecks.get(tableName).push({ key: duplicateKey });
      verificationChecks.get(tableName).push(quoteValue(duplicateKey));
      preparedRows += 1;
    }
    if (tableName === 'journees_vente') {
      for (const { record } of sourceRecordsByTable.get(tableName) || []) {
        const id = String(record.journee_id || '');
        if (id) dayById.set(id, {
          mission_id: String(record.mission_id || ''),
          stock_mission_id: String(record.stock_mission_id || '')
        });
      }
    }
    tableReports.push({
      table: tableName, source_rows: source.rows.length, prepared_rows: preparedRows, blank_rows: blankRows,
      ...(normalizationSummary[tableName] || {})
    });
  }

  const selectedSet = new Set(selected);
  const externalReferences = new Map();
  for (const [childTable, childField, parentTable, parentField] of IMPORT_RELATIONS) {
    if (!selectedSet.has(childTable)) continue;
    const childSchema = byName.get(childTable);
    const parentSchema = byName.get(parentTable);
    if (!childSchema || !childSchema.columns.some((column) => column.target === childField)
      || !parentSchema || parentSchema.keyField !== parentField) {
      errors.push({ table: childTable, row: null, code: 'import_relation_schema_mismatch' });
      continue;
    }
    const childRows = sourceRecordsByTable.get(childTable) || [];
    if (!childRows.length) continue;
    if (selectedSet.has(parentTable)) {
      const parentRows = sourceRecordsByTable.get(parentTable);
      if (!parentRows) continue;
      const parentKeys = new Set(parentRows.map(({ record }) => record[parentField]).filter(Boolean));
      for (const { row, record } of childRows) {
        const value = record[childField];
        if (value && !parentKeys.has(value)) {
          const isLegacyOrphan = LEGACY_ORPHAN_RELATIONS.has(`${childTable}.${childField}`);
          const issue = {
            table: childTable, row,
            code: isLegacyOrphan
              ? 'legacy_orphan_source_reference' : 'missing_source_reference',
            field: childField, referenced_table: parentTable
          };
          (isLegacyOrphan ? warnings : errors).push(issue);
        }
      }
      continue;
    }
    const values = new Map();
    for (const { row, record } of childRows) {
      const value = record[childField];
      if (!value) continue;
      if (!values.has(value)) values.set(value, []);
      values.get(value).push(row);
    }
    if (!values.size) continue;
    const relationKey = [childTable, childField, parentTable, parentField].join('.');
    externalReferences.set(relationKey, {
      table: childTable,
      field: childField,
      referenced_table: parentTable,
      referenced_field: parentField,
      optional: LEGACY_ORPHAN_RELATIONS.has(`${childTable}.${childField}`),
      rows_by_value: values
    });
  }

  const importSummary = {
    source_name: sourceName, source_revision: sourceRevision, source_time_zone: sourceTimeZone,
    tables: tableReports, normalizations: normalizationSummary, warnings, errors
  };
  const reportJson = JSON.stringify(importSummary);
  const now = new Date().toISOString();
  const start = `INSERT OR IGNORE INTO import_runs (import_id, source_name, source_revision, status, started_at, report_json) VALUES (${quoteValue(safeImportId)}, ${quoteValue(sourceName)}, ${quoteValue(sourceRevision)}, 'running', ${quoteValue(now)}, ${quoteValue(reportJson)});`;
  const finish = `UPDATE import_runs SET status='complete', completed_at=${quoteValue(now)}, report_json=${quoteValue(reportJson)} WHERE import_id=${quoteValue(safeImportId)};`;
  const allStatements = errors.length ? [] : [start, ...statements, finish];
  const preflightQueries = [];
  if (!errors.length) {
    for (const [tableName, predicates] of conflictChecks.entries()) {
      const keyColumn = byName.get(tableName).keyField || '_source_record_key';
      for (const keyChunk of chunk(predicates)) {
        preflightQueries.push({
          kind: 'conflict',
          table: tableName,
          import_id: safeImportId,
          expected: keyChunk.length,
          sql: `SELECT ${quoteIdentifier(keyColumn)} AS record_key, "_source_import_id" AS source_import_id FROM ${quoteIdentifier(tableName)} WHERE ${quoteIdentifier(keyColumn)} IN (${keyChunk.map(({ key }) => quoteValue(key)).join(', ')});`
        });
      }
    }
    for (const relation of externalReferences.values()) {
      const keys = [...relation.rows_by_value.keys()];
      for (const keyChunk of chunk(keys)) {
        preflightQueries.push({
          kind: 'reference',
          table: relation.table,
          field: relation.field,
          referenced_table: relation.referenced_table,
          optional: relation.optional,
          expected_values: keyChunk,
          rows_by_value: Object.fromEntries(keyChunk.map((value) => [value, relation.rows_by_value.get(value)])),
          sql: 'SELECT ' + quoteIdentifier(relation.referenced_field) + ' AS record_key FROM '
            + quoteIdentifier(relation.referenced_table) + ' WHERE '
            + quoteIdentifier(relation.referenced_field) + ' IN (' + keyChunk.map(quoteValue).join(', ') + ');'
        });
      }
    }
  }
  const verificationQueries = [];
  if (!errors.length) {
    for (const [tableName, keys] of verificationChecks.entries()) {
      const keyColumn = byName.get(tableName).keyField || '_source_record_key';
      for (const keyChunk of chunk(keys)) {
        verificationQueries.push({
          table: tableName,
          expected: keyChunk.length,
          sql: `SELECT count(*) AS found FROM ${quoteIdentifier(tableName)} WHERE ${quoteIdentifier(keyColumn)} IN (${keyChunk.join(', ')});`
        });
      }
    }
  }
  const batches = [];
  for (let offset = 0; offset < allStatements.length; offset += size) {
    batches.push(allStatements.slice(offset, offset + size));
  }
  const record_batches = [];
  const recordBatchSize = Math.min(size, 50);
  for (const report of tableReports) {
    const records = sourceRecordsByTable.get(report.table) || [];
    for (let offset = 0; offset < records.length; offset += recordBatchSize) {
      const batchIndex = Math.floor(offset / recordBatchSize);
      record_batches.push({
        table: report.table,
        batch_index: batchIndex,
        records: records.slice(offset, offset + recordBatchSize).map(({ row, record }) => ({
          source_row_number: row,
          record
        }))
      });
    }
  }
  const counts = tableReports.reduce((sum, table) => sum + table.prepared_rows, 0);
  return {
    import_id: safeImportId,
    source_name: sourceName,
    source_revision: sourceRevision,
    source_time_zone: sourceTimeZone,
    dry_run: true,
    can_apply: errors.length === 0,
    total_prepared_rows: counts,
    table_reports: tableReports,
    normalizations: normalizationSummary,
    warnings,
    errors,
    batches,
    record_batches,
    total_record_batches: record_batches.length,
    preflight_queries: preflightQueries,
    verification_queries: verificationQueries
  };
}

function evaluatePreflight(plan, queryResults) {
  const conflicts = [];
  const missingReferences = [];
  const warnings = [];
  const errors = [];
  const queries = Array.isArray(plan?.preflight_queries) ? plan.preflight_queries : [];
  if (!Array.isArray(queryResults) || queryResults.length !== queries.length) {
    return {
      ok: false, conflicts, missing_references: missingReferences,
      warnings, errors: [{ code: 'preflight_result_count_mismatch' }]
    };
  }
  for (let index = 0; index < queries.length; index += 1) {
    const query = queries[index];
    const result = queryResults[index];
    if (result?.success === false || (Array.isArray(result?.errors) && result.errors.length > 0)) {
      errors.push({ table: query.table, code: 'preflight_query_failed' });
      continue;
    }
    const rows = Array.isArray(result) ? result : Array.isArray(result?.results) ? result.results : null;
    if (!rows) {
      errors.push({ table: query.table, code: 'invalid_preflight_result' });
      continue;
    }
    if (query.kind === 'reference') {
      const found = new Set(rows.map((row) => String(row.record_key)));
      for (const value of query.expected_values) {
        if (found.has(String(value))) continue;
        for (const row of query.rows_by_value[value] || []) {
          (query.optional ? warnings : missingReferences).push({
            table: query.table, row, field: query.field,
            referenced_table: query.referenced_table,
            code: query.optional ? 'legacy_orphan_reference' : 'missing_d1_reference'
          });
        }
      }
      continue;
    }
    const foreignRows = query.kind === 'conflict'
      ? rows.filter((row) => String(row.source_import_id || '') !== String(query.import_id || ''))
      : rows;
    if (foreignRows.length) conflicts.push({ table: query.table, count: foreignRows.length });
  }
  return {
    ok: errors.length === 0 && conflicts.length === 0 && missingReferences.length === 0,
    conflicts, missing_references: missingReferences, warnings, errors
  };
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
    else if (value === '--preflight-results') args.preflightResultsPath = argv[++index];
    else if (value === '--help') args.help = true;
    else throw new Error(`Option inconnue : ${value}`);
  }
  return args;
}

if (require.main === module) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      process.stdout.write('Usage: npm run prepare:v3:import -- --input export.json --import-id v3-2026-12-05 [--table nom] [--batch-size 50] [--preflight-results results.json] [--write-plan /tmp/plan.json]\n');
      process.exit(0);
    }
    if (!args.inputPath) throw new Error('--input est obligatoire.');
    const input = JSON.parse(fs.readFileSync(path.resolve(args.inputPath), 'utf8'));
    const plan = prepareImport({ input, selectedTables: args.tables, importId: args.importId, batchSize: args.batchSize });
    if (args.preflightResultsPath) {
      const queryResults = JSON.parse(fs.readFileSync(path.resolve(args.preflightResultsPath), 'utf8'));
      if (!Array.isArray(queryResults)) throw new TypeError('--preflight-results doit contenir un tableau de réponses D1.');
      plan.preflight_report = evaluatePreflight(plan, queryResults);
    }
    if (args.outputPath) {
      const outputPath = path.resolve(args.outputPath);
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, `${JSON.stringify(plan, null, 2)}\n`, { mode: 0o600 });
      fs.chmodSync(outputPath, 0o600);
    }
    const {
      batches: _batches, record_batches: _recordBatches,
      preflight_queries: _preflight, verification_queries: _verification,
      ...safeSummary
    } = plan;
    process.stdout.write(`${JSON.stringify({
      ...safeSummary,
      batches: plan.batches.length,
      record_batches: plan.total_record_batches,
      preflight_queries: plan.preflight_queries.length,
      verification_queries: plan.verification_queries.length,
      preflight_report: plan.preflight_report || null,
      plan_path: args.outputPath ? path.resolve(args.outputPath) : null
    }, null, 2)}\\n`);
    if (!plan.can_apply || (plan.preflight_report && !plan.preflight_report.ok)) process.exitCode = 2;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { prepareImport, evaluatePreflight, evaluateVerification };
