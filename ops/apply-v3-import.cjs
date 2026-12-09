#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_API_URL = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const STATUS_PATH = '/api/v3/admin/import/status';
const BATCH_PATH = '/api/v3/admin/import/batches';
const ROLLBACK_PATH = '/api/v3/admin/import/rollback';

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--plan') args.planPath = argv[++index];
    else if (value === '--apply') args.apply = true;
    else if (value === '--rollback') args.rollback = true;
    else if (value === '--import-id') args.importId = argv[++index];
    else if (value === '--reason') args.reason = argv[++index];
    else if (value === '--confirm-import') args.confirmImport = argv[++index];
    else if (value === '--help') args.help = true;
    else throw new Error(`Option inconnue : ${value}`);
  }
  return args;
}

function readPlan(planPath) {
  const plan = JSON.parse(fs.readFileSync(path.resolve(planPath), 'utf8'));
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new TypeError('Plan JSON invalide.');
  if (plan.dry_run !== true || plan.can_apply !== true || !Array.isArray(plan.errors) || plan.errors.length) {
    throw new Error('Le plan doit être issu d’un préflight structurel sans erreur.');
  }
  if (!plan.preflight_report || plan.preflight_report.ok !== true) {
    throw new Error('Rapport de préflight D1 manquant ou en conflit.');
  }
  if (!Array.isArray(plan.record_batches) || plan.record_batches.length < 1 ||
      plan.total_record_batches !== plan.record_batches.length) {
    throw new Error('Le plan ne contient aucun lot typé cohérent.');
  }
  return plan;
}

function resolveApiUrl() {
  const value = process.env.LUGDURUM_V3_API_URL || DEFAULT_API_URL;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev' ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('L’URL doit viser uniquement le Worker de préproduction Lugdurum V3.');
  }
  return url.origin;
}

async function requestJson(apiBase, token, pathname, body) {
  const response = await fetch(apiBase + pathname, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30000)
  });
  let payload;
  try { payload = await response.json(); }
  catch { payload = null; }
  if (!response.ok || !payload?.ok) {
    const code = String(payload?.error || `http_${response.status}`).replace(/[^A-Za-z0-9_-]/g, '');
    throw new Error(`Worker V3 : ${code || 'request_failed'}.`);
  }
  return payload;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
}

function createBatchFingerprint(plan, batch) {
  const payload = {
    import_id: plan.import_id,
    source_name: plan.source_name,
    source_revision: plan.source_revision,
    table: batch.table,
    batch_id: batch.table + ':' + batch.batch_index,
    batch_index: batch.batch_index,
    total_batches: plan.total_record_batches,
    records: batch.records
  };
  return crypto.createHash('sha256')
    .update(JSON.stringify(canonicalize(payload)))
    .digest('hex');
}

function verifyCounts(plan, status) {
  if (!status.import || status.import.status !== 'complete') {
    throw new Error('L’import n’est pas marqué complet dans D1.');
  }
  if (String(status.import.import_id || '') !== String(plan.import_id || '') ||
      String(status.import.source_name || '') !== String(plan.source_name || '') ||
      (status.import.source_revision ?? null) !== (plan.source_revision ?? null)) {
    throw new Error('L’identité de l’import dans D1 ne correspond pas au plan.');
  }
  const batches = plan.record_batches || [];
  if (!Array.isArray(status.batches) || status.batches.length !== plan.total_record_batches ||
      batches.length !== plan.total_record_batches) {
    throw new Error('Le nombre de reçus de lots ne correspond pas au plan.');
  }
  const receipts = new Map();
  for (const item of status.batches) {
    const key = String(item.table_name || '') + ':' + Number(item.batch_index);
    if (receipts.has(key)) throw new Error('Un reçu de lot est dupliqué dans le statut D1.');
    receipts.set(key, item);
  }
  for (const batch of batches) {
    const batchId = batch.table + ':' + batch.batch_index;
    const receipt = receipts.get(batchId);
    if (!receipt || Number(receipt.row_count) !== batch.records.length ||
        Number(receipt.expected_batch_count) !== plan.total_record_batches ||
        receipt.payload_fingerprint !== createBatchFingerprint(plan, batch)) {
      throw new Error('Vérification D1 des empreintes de lots en échec.');
    }
  }
  if (!Array.isArray(status.tables)) throw new Error('La vérification D1 ne contient pas les nombres par table.');
  const actual = new Map();
  for (const item of status.tables) {
    const table = String(item.table_name || '');
    const count = Number(item.row_count);
    if (!table || actual.has(table) || !Number.isSafeInteger(count) || count < 0) {
      throw new Error('Les nombres par table dans D1 sont invalides.');
    }
    actual.set(table, count);
  }
  const mismatches = (plan.table_reports || []).filter((item) => {
    const expected = Number(item.prepared_rows);
    return !actual.has(item.table) || !Number.isSafeInteger(expected) || expected < 0 ||
      actual.get(item.table) !== expected;
  });
  if (mismatches.length) {
    throw new Error(`Vérification D1 en échec pour : ${mismatches.map((item) => item.table).join(', ')}.`);
  }
  const written = plan.table_reports.reduce((sum, item) => sum + Number(item.prepared_rows || 0), 0);
  return { batches: status.batches.length, rows: written };
}

async function run(args) {
  if (args.help) {
    process.stdout.write('Usage: node ops/apply-v3-import.cjs --plan /chemin/plan.json [--apply --confirm-import <import_id>]\n');
    process.stdout.write('Rollback: node ops/apply-v3-import.cjs --rollback --import-id <import_id> --confirm-import <import_id> --reason <motif>\n');
    process.stdout.write('Toute écriture exige LUGDURUM_V3_TOKEN et reste limitée au Worker de développement Lugdurum.\n');
    return;
  }
  if (args.rollback) {
    if (args.planPath || args.apply) throw new Error('--rollback ne se combine pas avec --plan ou --apply.');
    if (!args.importId || args.confirmImport !== args.importId) {
      throw new Error('--import-id et --confirm-import doivent désigner exactement le même import.');
    }
    const token = String(process.env.LUGDURUM_V3_TOKEN || '').trim();
    if (!token) throw new Error('LUGDURUM_V3_TOKEN est obligatoire pour annuler un import.');
    const reason = String(args.reason || '').trim();
    if (!reason || reason.length > 200) throw new Error('--reason est obligatoire (1–200 caractères).');
    const result = await requestJson(resolveApiUrl(), token, ROLLBACK_PATH, {
      import_id: args.importId, confirm_import_id: args.confirmImport, reason
    });
    process.stdout.write(JSON.stringify({
      rolled_back: true, replayed: result.replayed === true,
      import_id: result.rollback.import_id, rolled_back_at: result.rollback.rolled_back_at,
      rows_deleted: result.rollback.row_counts
    }, null, 2) + '\n');
    return;
  }
  if (!args.planPath) throw new Error('--plan est obligatoire.');
  const plan = readPlan(args.planPath);
  if (!args.apply) {
    process.stdout.write(JSON.stringify({
      dry_run: true,
      import_id: plan.import_id,
      total_prepared_rows: plan.total_prepared_rows,
      record_batches: plan.total_record_batches,
      source_name: plan.source_name,
      source_revision: plan.source_revision
    }, null, 2) + '\n');
    return;
  }
  if (args.confirmImport !== plan.import_id) throw new Error('--confirm-import doit reprendre exactement l’identifiant du plan.');
  const token = String(process.env.LUGDURUM_V3_TOKEN || '').trim();
  if (!token) throw new Error('LUGDURUM_V3_TOKEN est obligatoire pour appliquer le plan.');
  const apiBase = resolveApiUrl();
  const statusPath = STATUS_PATH + '?import_id=' + encodeURIComponent(plan.import_id);
  const initial = await requestJson(apiBase, token, statusPath);
  if (initial.import) {
    if (initial.import.source_name !== plan.source_name ||
        initial.import.source_revision !== plan.source_revision ||
        initial.import.status === 'rolled_back') {
      throw new Error('L’identifiant d’import est déjà utilisé par une exécution incompatible.');
    }
  }

  for (let index = 0; index < plan.record_batches.length; index += 1) {
    const batch = plan.record_batches[index];
    if (!batch || typeof batch.table !== 'string' || !Number.isSafeInteger(batch.batch_index) ||
        !Array.isArray(batch.records) || batch.records.length < 1) {
      throw new Error(`Lot ${index + 1} invalide dans le plan.`);
    }
    const body = {
      import_id: plan.import_id,
      confirm_import_id: args.confirmImport,
      source_name: plan.source_name,
      source_revision: plan.source_revision,
      table: batch.table,
      batch_id: batch.table + ':' + batch.batch_index,
      batch_index: batch.batch_index,
      total_batches: plan.total_record_batches,
      records: batch.records
    };
    const result = await requestJson(apiBase, token, BATCH_PATH, body);
    process.stdout.write(JSON.stringify({
      completed_batches: index + 1,
      expected_batches: plan.total_record_batches,
      table: batch.table,
      batch_index: batch.batch_index,
      replayed: result.replayed === true
    }) + '\n');
  }

  const finalStatus = await requestJson(apiBase, token, statusPath);
  const verified = verifyCounts(plan, finalStatus);
  process.stdout.write(JSON.stringify({
    complete: true,
    import_id: plan.import_id,
    batches: verified.batches,
    verified_rows: verified.rows
  }, null, 2) + '\n');
}

if (require.main === module) {
  run(parseArgs(process.argv.slice(2))).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { parseArgs, readPlan, verifyCounts, createBatchFingerprint };
