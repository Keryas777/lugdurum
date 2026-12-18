(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LugdurumWixCsvCore = api;
})(typeof globalThis === "object" ? globalThis : this, function (root) {
  "use strict";
  const webCrypto = root.crypto || (typeof require === "function" ? require("node:crypto").webcrypto : null);
  const sha256Hex = async (value) => {
    if (!webCrypto?.subtle || typeof TextEncoder !== "function") throw new Error("csv_crypto_unavailable");
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
    const digest = await webCrypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  };
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_CSV_ROWS = 5000;
const MAX_COLUMNS = 200;
const MAX_ORDERS_PER_BATCH = 25;
const MAX_REQUEST_BYTES = 220 * 1024;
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
  skuWix: ['sku wix', 'wix sku', 'sku source', 'reference wix'],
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

function suggestMapping(headers, override = {}) {
  const normalized = headers.map(normalizeHeader);
  const output = {};
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    if (Object.hasOwn(override, field)) {
      const selected = override[field];
      if (Number.isInteger(selected)) {
        output[field] = selected;
        if (selected < -1 || selected >= headers.length) throw new Error('mapping_header_missing_' + field);
      } else {
        const selectedHeader = String(selected ?? '').trim();
        output[field] = selectedHeader ? headers.indexOf(selectedHeader) : -1;
        if (selectedHeader && output[field] < 0) throw new Error('mapping_header_missing_' + field);
      }
    } else {
      output[field] = normalized.findIndex((header) => aliases.map(normalizeHeader).includes(header));
    }
  }
  return output;
}

function autoMapping(headers, override = {}) {
  const output = suggestMapping(headers, override);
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
  if (AMOUNT_FIELDS.has(field)) {
    const cents = parseCents(raw, field === 'orderTotal');
    if (cents != null && !['paid', 'refunded'].includes(field) && cents < 0) throw new Error('amount_negative');
    return cents;
  }
  if (field === 'date') return parseDate(raw);
  if (field === 'currency') return raw.toUpperCase();
  return raw;
}

const FULL_REFUND_STATUSES = new Set([
  'refunded', 'fully refunded', 'full refund', 'rembourse', 'remboursee',
  'entierement rembourse', 'rembourse integralement', 'totalement rembourse'
]);

function isPartialRefund(value) {
  const status = normalizeHeader(value);
  return /(?:partial|partiellement).*(?:refund|rembourse)|(?:refund|rembourse).*(?:partial|partiellement)/.test(status);
}

function statusIsPaid(value) {
  const status = normalizeHeader(value);
  return ['paid', 'paye', 'payee', 'completed', 'complete', 'paid in full'].includes(status) ||
    isPartialRefund(status) || FULL_REFUND_STATUSES.has(status);
}

async function canonicalizeCsv({ text, sourceBytes = null, fileName = 'wix-export.csv', mappingOverride = {}, now = new Date().toISOString() }) {
  const parsed = parseCsv(text);
  const mapping = autoMapping(parsed.headers, mappingOverride);
  const groups = new Map();
  const lineOccurrences = new Map();
  const invalidRows = [];
  for (let index = 0; index < parsed.rows.length; index += 1) {
    const row = parsed.rows[index];
    const orderId = rowValue(row, mapping, 'orderId');
    try {
      if (!/^[A-Za-z0-9._:-]{1,100}$/.test(orderId)) throw new Error('order_id_invalid');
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
      const skuWix = rowValue(row, mapping, 'skuWix');
      const product = rowValue(row, mapping, 'product');
      const lineTotalRaw = rowValue(row, mapping, 'lineTotal');
      const quantityRaw = rowValue(row, mapping, 'quantity');
      const externalLineId = rowValue(row, mapping, 'lineId');
      const options = rowValue(row, mapping, 'options');
      if (sku || skuWix || product || quantityRaw || lineTotalRaw || externalLineId) {
        if (externalLineId && !/^[A-Za-z0-9._:-]{1,120}$/.test(externalLineId)) throw new Error('line_id_invalid');
        const quantity = parseQuantity(quantityRaw) ?? 1;
        const lineTotal = lineTotalRaw ? parseCents(lineTotalRaw, true) : null;
        const keyBasis = externalLineId || [sku, skuWix, product, String(quantity), String(lineTotal ?? '')].join('|');
        const occurrenceKey = orderId + '|' + keyBasis;
        const occurrence = (lineOccurrences.get(occurrenceKey) || 0) + 1;
        lineOccurrences.set(occurrenceKey, occurrence);
        const lineKey = externalLineId || 'csv-' + (await sha256Hex(keyBasis + '|' + occurrence)).slice(0, 32);
        if (order.lines.some((line) => line.line_key === lineKey)) throw new Error('line_id_duplicate');
        order.lines.push({
          line_key: lineKey,
          wix_line_item_id: externalLineId || null,
          sku: sku.slice(0, 150),
          wix_sku: (skuWix || sku).slice(0, 150),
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
  if ([...groups.values()].some((order) => order.lines.length > 100)) throw new Error('order_line_limit');
  const orders = [...groups.values()].map((order) => {
    const raw = order._raw;
    const total = raw.orderTotal;
    if (!Number.isSafeInteger(total) || total < 0) throw new Error('order_total_invalid');
    const paymentStatus = String(raw.paymentStatus || '');
    if (isPartialRefund(paymentStatus) && raw.refunded == null) throw new Error('refund_amount_required');
    const paid = Number.isSafeInteger(raw.paid) ? Math.abs(raw.paid) : (statusIsPaid(paymentStatus) ? total : 0);
    const refunded = Number.isSafeInteger(raw.refunded) ? Math.abs(raw.refunded) :
      (FULL_REFUND_STATUSES.has(normalizeHeader(paymentStatus)) ? paid : 0);
    if (isPartialRefund(paymentStatus) && refunded <= 0) throw new Error('refund_amount_invalid');
    if (paid < 0 || refunded < 0 || refunded > paid) throw new Error('payment_amounts_invalid');
    const currency = String(raw.currency || 'EUR').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('currency_invalid');
    return {
      wix_order_id: order.wix_order_id,
      numero_commande: String(raw.orderNumber || order.wix_order_id).slice(0, 100),
      created_at: order.created_at,
      updated_at: order.created_at,
      order_status: String(raw.orderStatus || '').slice(0, 50).toLowerCase(),
      payment_status: paymentStatus.slice(0, 50).toLowerCase(),
      fulfillment_status: String(raw.fulfillmentStatus || '').slice(0, 50).toLowerCase(),
      currency,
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
  const bytes = sourceBytes == null ? new TextEncoder().encode(String(text ?? '')) : new Uint8Array(sourceBytes);
  const sourceFingerprint = await sha256Hex(bytes);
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
      refunds_without_explicit_amount: 0,
      gross_cents: orders.reduce((sum, order) => sum + order.total_cents, 0),
      paid_cents: orders.reduce((sum, order) => sum + order.paid_cents, 0),
      refunded_cents: orders.reduce((sum, order) => sum + order.refunded_cents, 0),
      net_paid_cents: orders.reduce((sum, order) => sum + order.paid_cents - order.refunded_cents, 0)
    }
  };
}

function splitBatches(orders) {
  const batches = [];
  let current = [];
  for (const order of orders) {
    const next = [...current, order];
    if (current.length && (next.length > MAX_ORDERS_PER_BATCH || new TextEncoder().encode(JSON.stringify(next)).byteLength > MAX_REQUEST_BYTES)) {
      batches.push(current); current = [order];
    } else current = next;
    if (new TextEncoder().encode(JSON.stringify(current)).byteLength > MAX_REQUEST_BYTES) throw new Error('order_batch_too_large');
  }
  if (current.length) batches.push(current);
  return batches;
}
  return Object.freeze({ MAX_FILE_BYTES, MAX_CSV_ROWS, FIELD_ALIASES, REQUIRED_FIELDS, parseCsv, parseCents, parseDate, suggestMapping, autoMapping, canonicalizeCsv, splitBatches, sha256Hex });
});
