const fs = require('node:fs');
const path = require('node:path');
const wixCsv = require('../docs/lugdurum-wix-csv-core.js');
const { canonicalizeCsv, parseCsv, parseCents, parseDate, splitBatches, sha256Hex, MAX_FILE_BYTES } = wixCsv;

const DEV_IMPORT_URL = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/api/v3/admin/wix/import';
const DEV_IMPORT_STATUS_URL = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/api/v3/admin/wix/import-status';

async function applyPlan(plan, token) {
  const batches = splitBatches(plan.orders);
  const statusUrl = new URL(DEV_IMPORT_STATUS_URL);
  statusUrl.searchParams.set('import_id', plan.import_id);
  const statusResponse = await fetch(statusUrl, {
    method: 'GET', redirect: 'error', cache: 'no-store',
    headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
    signal: AbortSignal.timeout(20000)
  });
  let savedStatus;
  try { savedStatus = await statusResponse.json(); } catch { savedStatus = null; }
  if (statusResponse.status !== 404 && (!statusResponse.ok || savedStatus?.ok !== true)) {
    const allowed = new Set(['wix_csv_import_status_unavailable', 'admin_required', 'invalid_token']);
    const code = allowed.has(savedStatus?.error) ? savedStatus.error : 'wix_csv_import_status_failed';
    throw new Error(code + '_http_' + statusResponse.status);
  }
  const priorImport = statusResponse.status === 404 ? null : savedStatus.import;
  if (priorImport && (priorImport.import_id !== plan.import_id ||
      priorImport.source_fingerprint !== plan.source_fingerprint ||
      Number(priorImport.row_count) !== plan.source_row_count || Number(priorImport.batch_count) !== batches.length)) {
    throw new Error('wix_csv_import_conflict');
  }
  const priorReceipts = new Map((priorImport?.receipts || []).map((receipt) => [Number(receipt.batch_index), receipt]));
  let resumedBatches = 0;
  for (let index = 0; index < batches.length; index += 1) {
    const payload = {
      import_id: plan.import_id,
      source_fingerprint: plan.source_fingerprint,
      source_file: plan.source_file,
      source_row_count: plan.source_row_count,
      batch_index: index,
      batch_count: batches.length,
      orders: batches[index]
    };
    const priorReceipt = priorReceipts.get(index);
    if (priorReceipt) {
      const expectedFingerprint = await sha256Hex(JSON.stringify(payload.orders));
      if (priorReceipt.payload_fingerprint !== expectedFingerprint || Number(priorReceipt.order_count) !== payload.orders.length) {
        throw new Error('wix_csv_import_conflict');
      }
      resumedBatches += 1;
      continue;
    }
    const response = await fetch(DEV_IMPORT_URL, {
      method: 'POST', redirect: 'error', cache: 'no-store',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(20000)
    });
    let result;
    try { result = await response.json(); } catch { result = null; }
    if (!response.ok || result?.ok !== true) {
      const allowed = new Set(['wix_csv_import_disabled', 'wix_csv_import_schema_unavailable', 'wix_csv_import_conflict', 'wix_csv_import_batch_invalid', 'admin_required', 'invalid_token']);
      const code = allowed.has(result?.error) ? result.error : 'wix_csv_import_failed';
      throw new Error('batch_' + (index + 1) + '_of_' + batches.length + '_' + code + '_http_' + response.status);
    }
  }
  return { batch_count: batches.length, resumed_batches: resumedBatches };
}

async function main(argv = process.argv.slice(2)) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) throw new Error('argument_invalid');
    const key = argv[i].slice(2);
    if (['apply'].includes(key)) flags.set(key, true);
    else { if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('argument_value_missing'); flags.set(key, argv[++i]); }
  }
  const inputPath = flags.get('file');
  if (!inputPath) throw new Error('usage: node ops/prepare-v3-wix-csv.cjs --file <csv> [--mapping <json>] [--apply --confirm-fingerprint <sha256>]');
  const data = fs.readFileSync(inputPath);
  if (!data.length || data.byteLength > MAX_FILE_BYTES) throw new Error('csv_file_size_invalid');
  let mappingOverride = {};
  if (flags.has('mapping')) {
    mappingOverride = JSON.parse(fs.readFileSync(flags.get('mapping'), 'utf8'));
    if (!mappingOverride || Array.isArray(mappingOverride) || typeof mappingOverride !== 'object') throw new Error('mapping_file_invalid');
  }
  const csvText = new TextDecoder('utf-8', { fatal: true }).decode(data);
  const plan = await canonicalizeCsv({ text: csvText, sourceBytes: data, fileName: path.basename(inputPath), mappingOverride });
  if (!flags.has('apply')) {
    process.stdout.write(JSON.stringify({ ok: true, dry_run: true, import_id: plan.import_id, source_fingerprint: plan.source_fingerprint, source_file: plan.source_file, source_row_count: plan.source_row_count, summary: plan.summary }) + '\n');
    return;
  }
  const confirmation = String(flags.get('confirm-fingerprint') || '');
  if (confirmation !== plan.source_fingerprint) throw new Error('confirmation_fingerprint_mismatch');
  const token = process.env.LUGDURUM_V3_ADMIN_TOKEN;
  if (!token) throw new Error('admin_token_missing');
  const result = await applyPlan(plan, token);
  process.stdout.write(JSON.stringify({ ok: true, dry_run: false, import_id: plan.import_id, source_row_count: plan.source_row_count, summary: plan.summary, ...result }) + '\n');
}

module.exports = { canonicalizeCsv, parseCsv, parseCents, parseDate, suggestMapping: wixCsv.suggestMapping, splitBatches, applyPlan };
if (require.main === module) main().catch((error) => {
  const safe = String(error?.message || '').replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 200);
  process.stderr.write('Import Wix CSV arrêté : ' + safe + '\n');
  process.exitCode = 1;
});
