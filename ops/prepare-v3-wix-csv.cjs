const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_CSV_ROWS = 5000;
const MAX_COLUMNS = 200;
const MAX_ORDERS_PER_BATCH = 25;
const MAX_REQUEST_BYTES = 220 * 1024;
const DEV_IMPORT_URL = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/api/v3/admin/wix/import';
const DEV_IMPORT_STATUS_URL = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/api/v3/admin/wix/import-status';
const FIELD_ALIASES = Object.freeze({
  orderId: ['order id', 'id commande', 'identifiant commande', 'id de commande'],
  orderNumber: ['order number', 'order no', 'numero commande', 'n commande', 'commande'],
  date: ['date created', 'created date', 'order date', 'date commande', 'date de commande', 'date'],
  paymentStatus: ['payment status', 'statut paiement', 'statut de paiement', 'etat paiement'],
  orderStatus: ['order status', 'statut commande', 'statut de commande'],
  fulfillmentStatus: ['fulfillment status', 'statut livraison', 'statut de livraison'],
  currency: ['currency', 'devise'],
  orderTotal: ['order total', 'total', 'total commande', 'montant total', 'total ttc', 'order amount'],
  productsTotal: ['subtotal', 'product total', 'products total', 'montant produits', 'total produits'],
  shippingCharged: ['shipping', 'shipping total', 'frais port client', 'port client', 'livraison'],
  boxtalCost: ['boxtal shipping cost', 'boxtal cost', 'cout boxtal', 'cout expedition boxtal'],
  discount: ['discount', 'discount total', 'remise', 'remise totale'],
  tax: ['tax', 'tax total', 'tva', 'montant tva'],
  paid: ['amount paid', 'paid amount', 'montant regle', 'montant payé', 'montant paye'],
  refunded: ['refunded amount', 'amount refunded', 'montant rembourse', 'montant remboursé'],
  paymentMethod: ['payment method', 'mode de paiement', 'mode reglement', 'moyen de paiement'],
  firstName: ['shipping first name', 'recipient first name', 'prenom client', 'client prenom', 'prenom'],
  lastName: ['shipping last name', 'recipient last name', 'nom client', 'client nom', 'nom'],
  address1: ['shipping address line 1', 'address line 1', 'adresse livraison ligne1', 'adresse ligne1'],
  address2: ['shipping address line 2', 'address line 2', 'adresse livraison ligne2', 'adresse ligne2'],
  postalCode: ['shipping postal code', 'postal code', 'code postal livraison', 'code postal'],
  city: ['shipping city', 'city', 'ville livraison', 'ville'],
  country: ['shipping country', 'country', 'pays livraison', 'pays'],
  lineId: ['line item id', 'item id', 'product line id', 'identifiant ligne'],
  sku: ['sku', 'product sku', 'reference'],
  product: ['product name', 'item name', 'product', 'produit', 'nom du produit'],
  options: ['product options', 'options', 'options produit wix'],
  quantity: ['quantity', 'qty', 'quantite'],
  lineTotal: ['line total', 'item total', 'line amount', 'montant ligne', 'total ligne']
});
const REQUIRED_FIELDS = ['orderId', 'date', 'paymentStatus', 'orderTotal'];
const AMOUNT_FIELDS = new Set(['orderTotal', 'productsTotal', 'shippingCharged', 'boxtalCost', 'discount', 'tax', 'paid', 'refunded', 'lineTotal']);
const ORDER_FIELDS = ['orderNumber', 'date', 'paymentStatus', 'orderStatus', 'fulfillmentStatus', 'currency', 'orderTotal', 'productsTotal', 'shippingCharged', 'boxtalCost', 'discount', 'tax', 'paid', 'refunded', 'paymentMethod', 'firstName', 'lastName', 'address1', 'address2', 'postalCode', 'city', 'country'];

function normalizeHeader(value) {
  return String(value ?? '').trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function firstRecordDelimiter(source) {
  let quoted = false;
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (c === '"') {
      if (quoted && source[i + 1] === '"') i += 1;
      else quoted = !quoted;
    } else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && Object.hasOwn(counts, c)) counts[c] += 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function parseCsv(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const delimiter = firstRecordDelimiter(source);
  const records = [];
  let record = [], cell = '', quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (c === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (quoted) quoted = false;
      else if (cell.length === 0) quoted = true;
      else throw new Error('csv_quote_invalid');
    } else if (!quoted && c === delimiter) {
      record.push(cell); cell = '';
    } else if (!quoted && (c === '\n' || c === '\r')) {
      if (c === '\r' && source[i + 1] === '\n') i += 1;
      record.push(cell); cell = '';
      if (record.some((part) => String(part).trim() !== '')) records.push(record);
      record = [];
    } else cell += c;
  }
  if (quoted) throw new Error('csv_quote_unclosed');
  record.push(cell);
  if (record.some((part) => String(part).trim() !== '')) records.push(record);
  if (records.length < 2) throw new Error('csv_rows_missing');
  if (records[0].length > MAX_COLUMNS) throw new Error('csv_column_limit');
  const headers = records[0].map((value, i) => String(value || '').trim() || 'Column ' + (i + 1));
  const rows = records.slice(1).map((row, index) => {
    if (row.length > headers.length) throw new Error('csv_row_width_invalid_' + (index + 2));
    return headers.map((_, column) => String(row[column] ?? '').trim());
  });
  if (rows.length > MAX_CSV_ROWS) throw new Error('csv_row_limit');
  return { headers, rows, delimiter };
}

function parseCents(value, required = false) {
  let raw = String(value ?? '').trim();
  if (!raw) {
    if (required) throw new Error('amount_required');
    return null;
  }
  const negative = /^\(.*\)$/.test(raw);
  raw = raw.replace(/[()]/g, '').replace(/[\s\u00a0\u202f']/g, '').replace(/[€$£]/g, '');
  let sign = negative ? -1 : 1;
  if (/^[+-]/.test(raw)) { if (raw[0] === '-') sign *= -1; raw = raw.slice(1); }
  const comma = raw.lastIndexOf(',');
  const dot = raw.lastIndexOf('.');
  let decimalAt = -1;
  if (comma >= 0 && dot >= 0) decimalAt = Math.max(comma, dot);
  else if (comma >= 0 || dot >= 0) {
    const separator = Math.max(comma, dot);
    const decimals = raw.length - separator - 1;
    if (decimals >= 1 && decimals <= 2) decimalAt = separator;
  }
  let whole, fraction;
  if (decimalAt >= 0) {
    whole = raw.slice(0, decimalAt).replace(/[.,]/g, '');
    fraction = raw.slice(decimalAt + 1);
  } else { whole = raw.replace(/[.,]/g, ''); fraction = ''; }
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || fraction.length > 2) throw new Error('amount_invalid');
  const cents = sign * (Number(whole) * 100 + Number((fraction + '00').slice(0, 2)));
  if (!Number.isSafeInteger(cents)) throw new Error('amount_invalid');
  if (required && cents < 0) throw new Error('amount_negative');
  return cents;
}

function parseQuantity(value) {
  const raw = String(value ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!raw) return null;
  if (!/^(?:\d+)(?:\.\d{1,4})?$/.test(raw)) throw new Error('quantity_invalid');
  const result = Number(raw);
  if (!Number.isFinite(result) || result <= 0 || result > 100000) throw new Error('quantity_invalid');
  return result;
}

function parseDate(value) {
  const raw = String(value ?? '').trim();
  const isoDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const frenchDate = raw.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  if (isoDate || frenchDate) {
    const year = Number((isoDate || frenchDate)[isoDate ? 1 : 3]);
    const month = Number((isoDate || frenchDate)[isoDate ? 2 : 2]);
    const day = Number((isoDate || frenchDate)[isoDate ? 3 : 1]);
    const d = new Date(Date.UTC(year, month - 1, day, 12));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) throw new Error('date_invalid');
    return d.toISOString();
  }
  const parsed = new Date(raw);
  if (!raw || !Number.isFinite(parsed.getTime())) throw new Error('date_invalid');
  return parsed.toISOString();
}

function autoMapping(headers, override = {}) {
  const normalized = headers.map(normalizeHeader);
  const output = {};
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    if (Object.hasOwn(override, field)) {
      const selected = String(override[field] ?? '').trim();
      output[field] = selected ? headers.indexOf(selected) : -1;
      if (selected && output[field] < 0) throw new Error('mapping_header_missing_' + field);
    } else {
      output[field] = normalized.findIndex((header) => aliases.map(normalizeHeader).includes(header));
    }
  }
  const missing = REQUIRED_FIELDS.filter((field) => output[field] < 0);
  if (missing.length) throw new Error('mapping_required_missing_' + missing.join('_'));
  return output;
}

function rowValue(row, mapping, field) {
  const index = mapping[field];
  return index == null || index < 0 ? '' : String(row[index] ?? '').trim();
}

function parseOrderValue(row, mapping, field) {
  const raw = rowValue(row, mapping, field);
  if (!raw) return null;
  if (AMOUNT_FIELDS.has(field)) return parseCents(raw, field === 'orderTotal');
  if (field === 'date') return parseDate(raw);
  if (field === 'currency') return raw.toUpperCase();
  return raw;
}

function statusIsPaid(value) {
  return ['paid', 'paye', 'payee', 'completed', 'complete', 'paid in full'].includes(normalizeHeader(value));
}

function canonicalizeCsv({ text, fileName = 'wix-export.csv', mappingOverride = {}, now = new Date().toISOString() }) {
  const parsed = parseCsv(text);
  const mapping = autoMapping(parsed.headers, mappingOverride);
  const groups = new Map();
  const lineOccurrences = new Map();
  const invalidRows = [];
  for (let index = 0; index < parsed.rows.length; index += 1) {
    const row = parsed.rows[index];
    const orderId = rowValue(row, mapping, 'orderId');
    try {
      if (!orderId || orderId.length > 100) throw new Error('order_id_invalid');
      let order = groups.get(orderId);
      if (!order) {
        order = { wix_order_id: orderId, created_at: parseDate(rowValue(row, mapping, 'date')), _raw: {}, lines: [] };
        for (const field of ORDER_FIELDS) {
          const value = parseOrderValue(row, mapping, field);
          if (value != null && value !== '') order._raw[field] = value;
        }
        groups.set(orderId, order);
      } else {
        for (const field of ORDER_FIELDS) {
          const value = parseOrderValue(row, mapping, field);
          if (value == null || value === '') continue;
          const prior = order._raw[field];
          if (prior != null && String(prior) !== String(value)) throw new Error('order_fields_conflict');
          order._raw[field] = value;
        }
      }
      const sku = rowValue(row, mapping, 'sku');
      const product = rowValue(row, mapping, 'product');
      const lineTotalRaw = rowValue(row, mapping, 'lineTotal');
      const quantityRaw = rowValue(row, mapping, 'quantity');
      const externalLineId = rowValue(row, mapping, 'lineId');
      const options = rowValue(row, mapping, 'options');
      if (sku || product || quantityRaw || lineTotalRaw || externalLineId) {
        const quantity = parseQuantity(quantityRaw) ?? 1;
        const lineTotal = lineTotalRaw ? parseCents(lineTotalRaw, true) : null;
        const keyBasis = externalLineId || [sku, product, String(quantity), String(lineTotal ?? '')].join('|');
        const occurrenceKey = orderId + '|' + keyBasis;
        const occurrence = (lineOccurrences.get(occurrenceKey) || 0) + 1;
        lineOccurrences.set(occurrenceKey, occurrence);
        const lineKey = externalLineId || 'csv-' + crypto.createHash('sha256').update(keyBasis + '|' + occurrence).digest('hex').slice(0, 32);
        order.lines.push({
          line_key: lineKey,
          wix_line_item_id: externalLineId || null,
          sku: sku.slice(0, 150),
          wix_sku: sku.slice(0, 150),
          product_name: product.slice(0, 200),
          product_options: options.slice(0, 1000),
          quantity,
          line_total_cents: lineTotal,
          mapping_status: 'review'
        });
      }
    } catch (error) {
      invalidRows.push({ row: index + 2, code: /^[a-z0-9_]+$/.test(error.message) ? error.message : 'row_invalid' });
    }
  }
  if (invalidRows.length) throw Object.assign(new Error('csv_rows_invalid'), { invalidRows: invalidRows.slice(0, 50) });
  const orders = [...groups.values()].map((order) => {
    const raw = order._raw;
    const total = raw.orderTotal;
    if (!Number.isSafeInteger(total) || total < 0) throw new Error('order_total_invalid');
    const paymentStatus = String(raw.paymentStatus || '');
    const paid = Number.isSafeInteger(raw.paid) ? raw.paid : (statusIsPaid(paymentStatus) ? total : 0);
    const refunded = Number.isSafeInteger(raw.refunded) ? raw.refunded :
      (['refunded', 'fully refunded'].includes(normalizeHeader(paymentStatus)) ? paid : 0);
    if (paid < 0 || refunded < 0 || refunded > paid) throw new Error('payment_amounts_invalid');
    return {
      wix_order_id: order.wix_order_id,
      numero_commande: String(raw.orderNumber || order.wix_order_id).slice(0, 100),
      created_at: order.created_at,
      updated_at: order.created_at,
      order_status: String(raw.orderStatus || '').slice(0, 50).toLowerCase(),
      payment_status: paymentStatus.slice(0, 50).toLowerCase(),
      fulfillment_status: String(raw.fulfillmentStatus || '').slice(0, 50).toLowerCase(),
      currency: String(raw.currency || 'EUR').slice(0, 3).toUpperCase(),
      total_cents: total,
      products_cents: Number.isSafeInteger(raw.productsTotal) ? raw.productsTotal :
        (order.lines.length && order.lines.every((line) => Number.isSafeInteger(line.line_total_cents))
          ? order.lines.reduce((sum, line) => sum + line.line_total_cents, 0) : null),
      customer_shipping_cents: raw.shippingCharged ?? null,
      boxtal_shipping_cost_cents: raw.boxtalCost ?? null,
      discount_cents: raw.discount ?? 0,
      tax_cents: raw.tax ?? 0,
      paid_cents: paid,
      refunded_cents: refunded,
      payment_method: String(raw.paymentMethod || '').slice(0, 150),
      customer_first_name: String(raw.firstName || '').slice(0, 100),
      customer_last_name: String(raw.lastName || '').slice(0, 100),
      shipping_address_line1: String(raw.address1 || '').slice(0, 200),
      shipping_address_line2: String(raw.address2 || '').slice(0, 200),
      shipping_postal_code: String(raw.postalCode || '').slice(0, 40),
      shipping_city: String(raw.city || '').slice(0, 120),
      shipping_country: String(raw.country || '').slice(0, 100),
      lines: order.lines
    };
  });
  const bytes = Buffer.from(text, 'utf8');
  const sourceFingerprint = crypto.createHash('sha256').update(bytes).digest('hex');
  const safeName = 'wix-export-' + sourceFingerprint.slice(0, 12) + '.csv';
  return {
    import_id: 'WIXCSV_' + sourceFingerprint,
    source_fingerprint: sourceFingerprint,
    source_file: safeName,
    source_row_count: parsed.rows.length,
    orders,
    summary: {
      order_count: orders.length,
      line_count: orders.reduce((sum, order) => sum + order.lines.length, 0),
      orders_with_lines_missing_amount: orders.filter((order) => order.lines.some((line) => line.line_total_cents == null)).length,
      refunds_without_explicit_amount: orders.filter((order) => /partial|partiellement/.test(normalizeHeader(order.payment_status)) && order.refunded_cents === 0).length
    }
  };
}

function splitBatches(orders) {
  const batches = [];
  let current = [];
  for (const order of orders) {
    const next = [...current, order];
    if (current.length && (next.length > MAX_ORDERS_PER_BATCH || Buffer.byteLength(JSON.stringify(next), 'utf8') > MAX_REQUEST_BYTES)) {
      batches.push(current); current = [order];
    } else current = next;
    if (Buffer.byteLength(JSON.stringify(current), 'utf8') > MAX_REQUEST_BYTES) throw new Error('order_batch_too_large');
  }
  if (current.length) batches.push(current);
  return batches;
}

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
      const expectedFingerprint = crypto.createHash('sha256').update(JSON.stringify(payload.orders)).digest('hex');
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
  const plan = canonicalizeCsv({ text: csvText, fileName: path.basename(inputPath), mappingOverride });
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

module.exports = { canonicalizeCsv, parseCsv, parseCents, parseDate, splitBatches, applyPlan };
if (require.main === module) main().catch((error) => {
  const safe = String(error?.message || '').replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 200);
  process.stderr.write('Import Wix CSV arrêté : ' + safe + '\n');
  process.exitCode = 1;
});
