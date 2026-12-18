const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { prepareImport, evaluatePreflight, evaluateVerification } = require('../ops/prepare-v3-import.cjs');
const { parseInventory } = require('../ops/generate-v3-schema.cjs');
const { parseArgs, verifyCounts, createBatchFingerprint } = require('../ops/apply-v3-import.cjs');

const root = path.resolve(__dirname, '..');
const schema = new Map(parseInventory(fs.readFileSync(path.join(root, 'docs/architecture/lugdurum-v3-sheets-inventory.md'), 'utf8'))
  .map((table) => [table.name, table]));

function tableExport(name, rows) {
  return { headers: schema.get(name).columns.map((column) => column.header), rows };
}

function syntheticInput() {
  return {
    source_name: 'test-fixture',
    source_revision: 'fixture-v1',
    tables: {
      transactions: tableExport('transactions', [
        ['TX_TEST_1', 'EVT_TEST', 'STOCK_TEST', 'DAY_TEST', 'USER_TEST', '2026-12-05T10:00:00+01:00', '18.00'],
        []
      ].map((values) => {
        const headers = schema.get('transactions').columns.map((column) => column.header);
        return headers.map((header, index) => {
          if (header === 'transaction_id') return values[0];
          if (header === 'mission_id') return values[1];
          if (header === 'stock_mission_id') return values[2];
          if (header === 'journee_id') return values[3];
          if (header === 'user_id') return values[4];
          if (header === 'date_heure') return values[5];
          if (header === 'total_encaisse_ttc') return values[6];
          return null;
        });
      }))
    }
  };
}

function readInputFixture() {
  return JSON.parse(require('node:child_process').execFileSync(process.execPath, [
    path.join(__dirname, 'fixtures/lugdurum-v3-synthetic-export.cjs')
  ], { encoding: 'utf8' }));
}

test('rollback CLI requires an exact import confirmation and a reason', () => {
  const args = parseArgs([
    '--rollback', '--import-id', 'fixture:rollback-1',
    '--confirm-import', 'fixture:rollback-1', '--reason', 'synthetic check'
  ]);
  assert.deepEqual(args, {
    rollback: true, importId: 'fixture:rollback-1',
    confirmImport: 'fixture:rollback-1', reason: 'synthetic check'
  });
  assert.throws(() => parseArgs(['--rollback', '--unknown']), /Option inconnue/);
});

test('prepares exact headers, stable ids, dry-run report and small resumable batches', () => {
  const plan = prepareImport({ input: readInputFixture(), importId: 'fixture:2026-12-05', batchSize: 4 });
  assert.equal(plan.dry_run, true);
  assert.equal(plan.can_apply, true);
  assert.equal(plan.total_prepared_rows, 9);
  assert.equal(plan.table_reports.length, 8);
  assert.equal(plan.batches.length, 3);
  assert.equal(plan.errors.length, 0);
  assert.ok(plan.batches.flat().every((statement) => statement.includes('INSERT OR IGNORE') || statement.includes('UPDATE import_runs')));
  assert.equal(plan.preflight_queries.length, 8);
  assert.equal(plan.verification_queries.length, 8);
  assert.equal(plan.record_batches.reduce((sum, batch) => sum + batch.records.length, 0), 9);
  assert.equal(plan.total_record_batches, plan.record_batches.length);
  assert.ok(plan.record_batches.every((batch) => batch.records.length <= 4));
  assert.ok(plan.record_batches.every((batch) => batch.records.every((entry) =>
    Number.isInteger(entry.source_row_number) && entry.record._source_row_number === entry.source_row_number &&
    typeof entry.record._source_values_json === 'string')));
});

test('rejects header drift, missing keys and duplicate ids without producing an applicable batch', () => {
  const input = syntheticInput();
  const headerMismatch = prepareImport({ input: { ...input, tables: { transactions: { ...input.tables.transactions, headers: ['wrong'] } } }, importId: 'bad:headers' });
  assert.equal(headerMismatch.can_apply, false);
  assert.deepEqual(headerMismatch.errors.map((error) => error.code), ['header_mismatch']);
  assert.equal(headerMismatch.batches.length, 0);

  const duplicate = syntheticInput();
  duplicate.tables.transactions.rows.push([...duplicate.tables.transactions.rows[0]]);
  const duplicatePlan = prepareImport({ input: duplicate, importId: 'bad:duplicate' });
  assert.equal(duplicatePlan.can_apply, false);
  assert.ok(duplicatePlan.errors.some((error) => error.code === 'duplicate_source_key'));
  assert.equal(duplicatePlan.batches.length, 0);
});

test('preserves keyless reference row order with deterministic import keys', () => {
  const table = schema.get('referentiel');
  const values = table.columns.map((column) => column.header === 'client_type' ? 'TEST_CLIENT' : null);
  const input = { tables: { referentiel: tableExport('referentiel', [values]) } };
  const first = prepareImport({ input, importId: 'ref:v1' });
  const second = prepareImport({ input, importId: 'ref:v2' });
  const keyFrom = (plan) => plan.batches.flat().find((statement) => statement.includes('INSERT OR IGNORE INTO "referentiel"'));
  assert.equal(keyFrom(first), keyFrom(second).replace("'ref:v2'", "'ref:v1'"));
});

test('generated import batches run in SQLite and replay without duplicate rows', () => {
  const database = new DatabaseSync(':memory:');
  database.exec(fs.readFileSync(path.join(root, 'db/migrations/0001_v3_schema.sql'), 'utf8'));
  const plan = prepareImport({ input: readInputFixture(), importId: 'fixture:sqlite', batchSize: 100 });
  assert.equal(plan.can_apply, true);
  assert.equal(evaluatePreflight(plan, plan.preflight_queries.map((query) => database.prepare(query.sql).all())).ok, true);
  for (const statement of plan.batches.flat()) database.exec(statement);
  const replay = prepareImport({ input: readInputFixture(), importId: 'fixture:sqlite', batchSize: 100 });
  assert.equal(evaluatePreflight(replay, replay.preflight_queries.map((query) => database.prepare(query.sql).all())).ok, true);
  assert.equal(evaluateVerification(plan, plan.verification_queries.map((query) => database.prepare(query.sql).all())).ok, true);
  for (const statement of replay.batches.flat()) {
    database.exec(statement);
  }
  const expectedRowsByTable = new Map();
  for (const batch of plan.record_batches) {
    expectedRowsByTable.set(batch.table, (expectedRowsByTable.get(batch.table) || 0) + batch.records.length);
  }
  for (const [table, expected] of expectedRowsByTable) {
    const actual = database.prepare(`SELECT count(*) AS n FROM "${table}"`).get().n;
    assert.equal(actual, expected, `imported row count for ${table}`);
  }
  assert.equal(database.prepare('SELECT count(*) AS n FROM transactions').get().n, 1);
  assert.equal(database.prepare('SELECT count(*) AS n FROM mouvements_stock').get().n, 2);
  assert.equal(database.prepare('SELECT status FROM import_runs WHERE import_id=?').get('fixture:sqlite').status, 'complete');
  assert.equal(database.prepare('SELECT transaction_id FROM ventes_lignes').get().transaction_id, 'TEST_TX_20261205_001');

  const changed = readInputFixture();
  const tx = changed.tables.transactions;
  tx.rows[0][tx.headers.indexOf('total_encaisse_ttc')] = '19.00';
  const conflictPlan = prepareImport({ input: changed, importId: 'fixture:conflict' });
  const conflictResults = conflictPlan.preflight_queries.map((query) => database.prepare(query.sql).all());
  const conflictReport = evaluatePreflight(conflictPlan, conflictResults);
  assert.equal(conflictReport.ok, false);
  const expectedConflicts = conflictPlan.table_reports
    .filter((table) => table.prepared_rows > 0)
    .map((table) => ({ table: table.table, count: table.prepared_rows }));
  assert.deepEqual(conflictReport.conflicts, expectedConflicts);
});

test('escapes apostrophes as data, and reports unknown or malformed rows without leaking cell contents', () => {
  const input = readInputFixture();
  const mission = input.tables.missions_vente;
  const nomIndex = mission.headers.indexOf('nom');
  mission.rows[0][nomIndex] = "Marché d'essai'; DROP TABLE transactions;--";
  const plan = prepareImport({ input, selectedTables: ['missions_vente'], importId: 'escape:test' });
  const statement = plan.batches.flat().find((sql) => sql.includes('INSERT OR IGNORE INTO "missions_vente"'));
  assert.match(statement, /Marché d''essai/);
  const database = new DatabaseSync(':memory:');
  database.exec(fs.readFileSync(path.join(root, 'db/migrations/0001_v3_schema.sql'), 'utf8'));
  database.exec(statement);
  assert.equal(database.prepare('SELECT nom FROM missions_vente').get().nom, "Marché d'essai'; DROP TABLE transactions;--");
  assert.equal(database.prepare('SELECT count(*) AS n FROM transactions').get().n, 0);

  const malformed = prepareImport({ input: { tables: { missing: { headers: [], rows: [] } } }, importId: 'bad:table' });
  assert.equal(malformed.can_apply, false);
  assert.equal(malformed.errors[0].code, 'unknown_table');
  assert.equal(JSON.stringify(malformed.errors).includes('Marché'), false);
});


test('validates in-import and existing D1 references before producing an import plan', () => {
  const input = readInputFixture();
  const days = input.tables.journees_vente;
  days.rows[0][days.headers.indexOf('stock_mission_id')] = 'MISSING_STOCK';
  const invalid = prepareImport({ input, importId: 'refs:broken' });
  assert.equal(invalid.can_apply, false);
  assert.equal(invalid.batches.length, 0);
  assert.ok(invalid.errors.some((error) => error.code === 'missing_source_reference'
    && error.table === 'journees_vente' && error.field === 'stock_mission_id'));
  assert.equal(JSON.stringify(invalid.errors).includes('MISSING_STOCK'), false);

  const external = prepareImport({
    input: readInputFixture(),
    selectedTables: ['transactions'],
    importId: 'refs:external'
  });
  const referenceQueries = external.preflight_queries.filter((query) => query.kind === 'reference');
  assert.equal(referenceQueries.length, 4);
  const preflight = evaluatePreflight(external, external.preflight_queries.map(() => []));
  assert.equal(preflight.ok, false);
  assert.equal(preflight.missing_references.length, 4);
  assert.ok(preflight.missing_references.every((reference) => reference.table === 'transactions'));

  const exactExisting = prepareImport({
    input: readInputFixture(),
    selectedTables: ['transactions'],
    importId: 'refs:existing-source-row'
  });
  const collisionQuery = exactExisting.preflight_queries.find((query) => query.kind === 'conflict');
  assert.match(collisionQuery.sql, /"_source_import_id" AS source_import_id/);
  const resultsFor = (owner) => exactExisting.preflight_queries.map((query) =>
    query.kind === 'conflict'
      ? [{ record_key: 'TEST_TX_20261205_001', source_import_id: owner }]
      : query.expected_values.map((record_key) => ({ record_key })));
  const collisionReport = evaluatePreflight(exactExisting, resultsFor('fixture:older-import'));
  assert.equal(collisionReport.ok, false);
  assert.deepEqual(collisionReport.conflicts, [{ table: 'transactions', count: 1 }]);
  assert.equal(collisionReport.missing_references.length, 0);
  const resumeReport = evaluatePreflight(exactExisting, resultsFor(exactExisting.import_id));
  assert.equal(resumeReport.ok, true);
});

test('normalizes linked event and stock identifiers while preserving raw source cells', () => {
  const makeRow = (tableName, values) => schema.get(tableName).columns.map((column) =>
    Object.prototype.hasOwnProperty.call(values, column.header) ? values[column.header] : null);
  const input = {
    time_zone: 'Europe/Paris',
    tables: {
      journees_vente: tableExport('journees_vente', [makeRow('journees_vente', {
        journee_id: 'DAY_LINK_TEST', mission_id: 'EVENT_LINK_TEST',
        stock_mission_id: 'STOCK_LINK_TEST', date: 46000
      })]),
      commandes_pro: tableExport('commandes_pro', [makeRow('commandes_pro', {
        commande_id: 'ORDER_DATE_TEST', date_commande: 46000
      })]),
      transactions: tableExport('transactions', [makeRow('transactions', {
        transaction_id: 'TX_LINK_TEST', mission_id: 'STOCK_LINK_TEST',
        journee_id: 'DAY_LINK_TEST', date_heure: 46000.5
      })]),
      ventes_lignes: tableExport('ventes_lignes', [makeRow('ventes_lignes', {
        ligne_id: 'LINE_LINK_TEST', transaction_id: 'TX_LINK_TEST',
        mission_id: 'STOCK_LINK_TEST', journee_id: 'DAY_LINK_TEST'
      })]),
      frais: tableExport('frais', [makeRow('frais', {
        frais_id: 'FEE_LINK_TEST', mission_id: 'STOCK_LINK_TEST',
        journee_id: 'DAY_LINK_TEST'
      })])
    }
  };
  const plan = prepareImport({
    input,
    selectedTables: ['transactions', 'ventes_lignes', 'frais', 'journees_vente', 'commandes_pro'],
    importId: 'normalization:linked-day'
  });
  const records = Object.fromEntries(plan.record_batches.flatMap((batch) => {
    const table = schema.get(batch.table);
    const keyField = table.keyField || '_source_record_key';
    return batch.records.map(({ record }) => [`${batch.table}:${record[keyField]}`, record]);
  }));
  assert.equal(records['transactions:TX_LINK_TEST'].mission_id, 'EVENT_LINK_TEST');
  assert.equal(records['transactions:TX_LINK_TEST'].stock_mission_id, 'STOCK_LINK_TEST');
  assert.equal(records['transactions:TX_LINK_TEST'].date_heure, '2025-12-09T12:00:00.000+01:00');
  assert.equal(records['ventes_lignes:LINE_LINK_TEST'].mission_id, 'EVENT_LINK_TEST');
  assert.equal(records['ventes_lignes:LINE_LINK_TEST'].stock_mission_id, 'STOCK_LINK_TEST');
  assert.equal(records['frais:FEE_LINK_TEST'].mission_id, 'EVENT_LINK_TEST');
  assert.equal(records['frais:FEE_LINK_TEST'].stock_mission_id, 'STOCK_LINK_TEST');
  assert.equal(records['journees_vente:DAY_LINK_TEST'].date, '2025-12-09');
  assert.equal(records['commandes_pro:ORDER_DATE_TEST'].date_commande, '2025-12-09');
  const original = JSON.parse(records['transactions:TX_LINK_TEST']._source_values_json);
  assert.equal(original.values[input.tables.transactions.headers.indexOf('mission_id')], 'STOCK_LINK_TEST');
  assert.equal(original.values[input.tables.transactions.headers.indexOf('stock_mission_id')], null);
  assert.equal(original.values[input.tables.transactions.headers.indexOf('date_heure')], 46000.5);
  assert.deepEqual(plan.normalizations.transactions, {
    mission_id_to_event: 1, stock_mission_id_from_day: 1
  });
  assert.deepEqual(plan.normalizations.ventes_lignes, {
    mission_id_to_event: 1, stock_mission_id_from_day: 1
  });
  assert.deepEqual(plan.normalizations.frais, {
    mission_id_to_event: 1, stock_mission_id_from_day: 1
  });
});

test('keeps historical orphan references with a warning and redacts their values', () => {
  const makeRow = (tableName, values) => schema.get(tableName).columns.map((column) =>
    Object.prototype.hasOwnProperty.call(values, column.header) ? values[column.header] : null);
  const input = {
    tables: {
      inscriptions_evenements: tableExport('inscriptions_evenements', [makeRow('inscriptions_evenements', {
        inscription_id: 'INS_ORPHAN_TEST', responsable_user_id: 'USER_REMOVED_TEST'
      })]),
      commandes_pro: tableExport('commandes_pro', []),
      commandes_pro_lignes: tableExport('commandes_pro_lignes', [makeRow('commandes_pro_lignes', {
        commande_ligne_id: 'ORDER_LINE_ORPHAN_TEST', commande_id: 'ORDER_REMOVED_TEST', sku_id: 'SKU_ORPHAN_TEST'
      })]),
      catalogue: tableExport('catalogue', [makeRow('catalogue', { sku_id: 'SKU_ORPHAN_TEST' })])
    }
  };
  const plan = prepareImport({ input, importId: 'normalization:legacy-orphans' });
  assert.equal(plan.can_apply, true);
  assert.equal(plan.errors.length, 0);
  assert.equal(plan.warnings.length, 1);
  assert.ok(plan.warnings.every((warning) => warning.code === 'legacy_orphan_source_reference'));
  const sourceWarningJson = JSON.stringify(plan.warnings);
  assert.equal(sourceWarningJson.includes('USER_REMOVED_TEST'), false);
  assert.equal(sourceWarningJson.includes('ORDER_REMOVED_TEST'), false);
  const sourceOrphanPreflight = evaluatePreflight(plan, plan.preflight_queries.map(() => []));
  assert.equal(sourceOrphanPreflight.ok, true);
  assert.equal(sourceOrphanPreflight.missing_references.length, 0);
  assert.equal(sourceOrphanPreflight.warnings.length, 1);
  assert.equal(JSON.stringify(sourceOrphanPreflight.warnings).includes('USER_REMOVED_TEST'), false);

  const external = prepareImport({
    input: {
      tables: {
        commandes_pro_lignes: tableExport('commandes_pro_lignes', [makeRow('commandes_pro_lignes', {
          commande_ligne_id: 'ORDER_LINE_EXTERNAL_TEST', commande_id: 'ORDER_REMOVED_TEST'
        })])
      }
    },
    selectedTables: ['commandes_pro_lignes'],
    importId: 'normalization:external-orphan'
  });
  const results = external.preflight_queries.map(() => []);
  const preflight = evaluatePreflight(external, results);
  assert.equal(preflight.ok, true);
  assert.equal(preflight.missing_references.length, 0);
  assert.equal(preflight.warnings.length, 1);
  assert.equal(JSON.stringify(preflight.warnings).includes('ORDER_REMOVED_TEST'), false);
});

test('chunks large conflict and verification checks below SQLite expression limits', () => {
  const headers = schema.get('transactions').columns.map((column) => column.header);
  const rows = Array.from({ length: 510 }, (_, index) => headers.map((header) => (
    header === 'transaction_id' ? `TX_CHUNK_${index + 1}` : null
  )));
  const plan = prepareImport({
    input: { tables: { transactions: { headers, rows } } },
    selectedTables: ['transactions'],
    importId: 'chunk:510',
    batchSize: 100
  });
  assert.equal(plan.can_apply, true);
  assert.deepEqual(
    plan.preflight_queries.filter((query) => query.kind === 'conflict').map((query) => query.expected),
    [250, 250, 10]
  );
  assert.deepEqual(plan.verification_queries.map((query) => query.expected), [250, 250, 10]);
});

test('import verification matches D1 batch fingerprints, counts and source ownership', () => {
  const batch = {
    table: 'transactions',
    batch_index: 0,
    records: [{
      source_row_number: 2,
      record: {
        transaction_id: 'TX_VERIFY_TEST',
        _source_row_number: 2,
        _source_values_json: JSON.stringify({ headers: ['transaction_id'], values: ['TX_VERIFY_TEST'] })
      }
    }]
  };
  const plan = {
    import_id: 'verify:fingerprint',
    source_name: 'fixture',
    source_revision: 'fixture-v1',
    total_record_batches: 1,
    record_batches: [batch],
    table_reports: [{ table: 'transactions', prepared_rows: 1 }]
  };
  const status = {
    import: {
      import_id: plan.import_id, source_name: plan.source_name,
      source_revision: plan.source_revision, status: 'complete'
    },
    batches: [{
      table_name: batch.table,
      batch_index: batch.batch_index,
      row_count: batch.records.length,
      expected_batch_count: plan.total_record_batches,
      payload_fingerprint: createBatchFingerprint(plan, batch)
    }],
    tables: [{ table_name: 'transactions', row_count: 1 }]
  };
  assert.deepEqual(verifyCounts(plan, status), { batches: 1, rows: 1 });
  assert.throws(() => verifyCounts(plan, {
    ...status,
    batches: status.batches.map((receipt) => ({ ...receipt, payload_fingerprint: '0'.repeat(64) }))
  }), /empreintes/);
  assert.throws(() => verifyCounts(plan, {
    ...status, tables: [{ table_name: 'transactions', row_count: 0 }]
  }), /transactions/);
  assert.throws(() => verifyCounts(plan, {
    ...status, import: { ...status.import, source_revision: 'fixture-v2' }
  }), /identité de l’import/);
  assert.throws(() => verifyCounts(plan, {
    ...status, tables: []
  }), /transactions/);
  assert.throws(() => verifyCounts(plan, {
    ...status, batches: [status.batches[0], status.batches[0]]
  }), /nombre de reçus/);
  assert.throws(() => verifyCounts(plan, {
    ...status, tables: [status.tables[0], status.tables[0]]
  }), /invalides/);
});

test('preflight fails closed when any D1 query result is missing or unsuccessful', () => {
  const plan = prepareImport({ input: readInputFixture(), importId: 'fixture:preflight-fail-closed' });
  assert.ok(plan.preflight_queries.length > 0);
  assert.equal(evaluatePreflight(plan, []).ok, false);
  const failedResults = plan.preflight_queries.map(() => ({ success: false, errors: [{ message: 'synthetic failure' }], results: [] }));
  const report = evaluatePreflight(plan, failedResults);
  assert.equal(report.ok, false);
  assert.equal(report.errors.length, plan.preflight_queries.length);
});

test('les montants historiques supplémentaires des transactions restent dans le JSON source', () => {
  const input = syntheticInput();
  const table = input.tables.transactions;
  table.headers.push('total_encaisse', 'total_catalogue');
  table.rows[0].push('12,34', '15,00');
  const plan = prepareImport({ input, importId: 'test-legacy-amounts' });
  assert.equal(plan.errors.length, 0);
  assert.match(plan.batches.flat().join(' '), /total_encaisse/);
  table.headers.push('unknown_field');
  table.rows[0].push('x');
  const rejected = prepareImport({ input, importId: 'test-legacy-amounts' });
  assert.ok(rejected.errors.some(error => error.code === 'header_mismatch'));
});
