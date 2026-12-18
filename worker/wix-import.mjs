const MAX_BODY_BYTES = 256 * 1024;
const MAX_ORDERS = 25;
const MAX_LINES_PER_ORDER = 100;
const MAX_BATCH_COUNT = 200;
const IMPORT_ID = /^WIXCSV_[a-f0-9]{64}$/;
const FINGERPRINT = /^[a-f0-9]{64}$/;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store' }
});
const clean = (value, max) => String(value ?? '').trim().slice(0, max);
const intOrNull = (value) => value == null ? null : Number.isSafeInteger(value) && value >= 0 ? value : NaN;
const validTimestamp = (value) => typeof value === 'string' && value.length <= 40 &&
  Number.isFinite(Date.parse(value)) && /^\d{4}-\d{2}-\d{2}T/.test(value);
const normalizeName = (value) => clean(value, 200).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]/g, '');

function allowedKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key));
}

function validateOrder(order) {
  const keys = [
    'wix_order_id', 'numero_commande', 'created_at', 'updated_at', 'order_status', 'payment_status',
    'fulfillment_status', 'currency', 'total_cents', 'products_cents', 'customer_shipping_cents',
    'boxtal_shipping_cost_cents', 'discount_cents', 'tax_cents', 'paid_cents', 'refunded_cents',
    'payment_method', 'customer_first_name', 'customer_last_name', 'shipping_address_line1',
    'shipping_address_line2', 'shipping_postal_code', 'shipping_city', 'shipping_country', 'lines'
  ];
  if (!allowedKeys(order, keys)) return 'wix_csv_import_order_invalid';
  if (!/^[A-Za-z0-9._:-]{1,100}$/.test(String(order.wix_order_id || '')) ||
      !validTimestamp(order.created_at) || !validTimestamp(order.updated_at)) return 'wix_csv_import_order_invalid';
  if (!/^[A-Z]{3}$/.test(String(order.currency || '')) || !Array.isArray(order.lines) || order.lines.length > MAX_LINES_PER_ORDER) {
    return 'wix_csv_import_order_invalid';
  }
  for (const key of ['numero_commande', 'order_status', 'payment_status', 'fulfillment_status', 'payment_method',
    'customer_first_name', 'customer_last_name', 'shipping_address_line1', 'shipping_address_line2',
    'shipping_postal_code', 'shipping_city', 'shipping_country']) {
    if (typeof order[key] !== 'string' || order[key].length > ({
      numero_commande: 100, order_status: 50, payment_status: 50, fulfillment_status: 50,
      payment_method: 150, customer_first_name: 100, customer_last_name: 100,
      shipping_address_line1: 200, shipping_address_line2: 200, shipping_postal_code: 40,
      shipping_city: 120, shipping_country: 100
    })[key]) return 'wix_csv_import_order_invalid';
  }
  for (const key of ['total_cents', 'discount_cents', 'tax_cents', 'paid_cents', 'refunded_cents']) {
    if (!Number.isSafeInteger(order[key]) || order[key] < 0) return 'wix_csv_import_order_invalid';
  }
  for (const key of ['products_cents', 'customer_shipping_cents', 'boxtal_shipping_cost_cents']) {
    if (intOrNull(order[key]) !== null && !Number.isSafeInteger(intOrNull(order[key]))) return 'wix_csv_import_order_invalid';
  }
  if (order.refunded_cents > order.paid_cents && order.paid_cents !== 0) return 'wix_csv_import_order_invalid';
  const seen = new Set();
  for (const line of order.lines) {
    if (!allowedKeys(line, ['line_key', 'wix_line_item_id', 'sku', 'wix_sku', 'product_name', 'product_options', 'quantity', 'line_total_cents', 'mapping_status'])) {
      return 'wix_csv_import_line_invalid';
    }
    const lineKey = String(line.line_key || '');
    if (!/^[A-Za-z0-9._:-]{1,160}$/.test(lineKey) || seen.has(lineKey) ||
        (line.wix_line_item_id != null && (typeof line.wix_line_item_id !== 'string' || line.wix_line_item_id.length > 120)) ||
        !Number.isFinite(line.quantity) || line.quantity <= 0 || line.quantity > 100000 ||
        (line.line_total_cents != null && intOrNull(line.line_total_cents) === null)) return 'wix_csv_import_line_invalid';
    seen.add(lineKey);
    for (const [key, max] of [['sku', 150], ['wix_sku', 150], ['product_name', 200], ['product_options', 1000]]) {
      if (typeof line[key] !== 'string' || line[key].length > max) return 'wix_csv_import_line_invalid';
    }
  }
  return '';
}

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function catalogMapping(rows) {
  const bySku = new Map();
  const byName = new Map();
  for (const row of rows || []) {
    const sku = clean(row.sku_id, 150);
    const name = normalizeName(row.parfum_nom);
    const valid = Boolean(sku && clean(row.parfum_code, 100) && Number(String(row.format_cl || '').replace(',', '.')) > 0);
    if (valid) bySku.set(sku, row);
    if (valid && name) {
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(row);
    }
  }
  return { bySku, byName };
}

function mappedLine(orderId, line, index, catalog) {
  const sku = clean(line.sku, 150);
  let item = catalog.bySku.get(sku) || null;
  if (!item && !sku) {
    const matches = catalog.byName.get(normalizeName(line.product_name)) || [];
    if (matches.length === 1) item = matches[0];
  }
  const mapped = Boolean(item);
  const key = clean(line.line_key, 160);
  return {
    sql: `INSERT INTO wix_order_lines (
      line_id,wix_order_id,line_key,wix_line_item_id,sku_id,sku,wix_sku,product_name,product_options,
      quantity,line_total_cents,mapping_status,source_origin,synced_at
    ) SELECT ?,?,?,?,?,?,?,?,?,?,?,?, 'csv',? WHERE EXISTS (
      SELECT 1 FROM wix_orders WHERE wix_order_id=? AND source_origin <> 'api'
    ) ON CONFLICT(wix_order_id,line_key) DO UPDATE SET
      line_id=excluded.line_id,wix_line_item_id=excluded.wix_line_item_id,sku_id=excluded.sku_id,
      sku=excluded.sku,wix_sku=excluded.wix_sku,product_name=excluded.product_name,
      product_options=excluded.product_options,quantity=excluded.quantity,
      line_total_cents=excluded.line_total_cents,mapping_status=excluded.mapping_status,
      source_origin='csv',synced_at=excluded.synced_at`,
    values: [
      orderId + ':' + key, orderId, key, line.wix_line_item_id, mapped ? item.sku_id : null,
      mapped ? item.sku_id : sku, clean(line.wix_sku, 150), clean(line.product_name, 200),
      clean(line.product_options, 1000), line.quantity, line.line_total_cents ?? 0,
      mapped && line.line_total_cents != null ? 'mapped' : 'review', new Date().toISOString(), orderId
    ]
  };
}

function orderUpsert(order, importId, fingerprint, now) {
  return {
    sql: `INSERT INTO wix_orders (
      wix_order_id,numero_commande,created_at,updated_at,order_status,payment_status,fulfillment_status,
      currency,total_cents,products_cents,customer_shipping_cents,boxtal_shipping_cost_cents,discount_cents,
      tax_cents,paid_cents,refunded_cents,payment_method,customer_first_name,customer_last_name,
      shipping_address_line1,shipping_address_line2,shipping_postal_code,shipping_city,shipping_country,
      source_origin,source_import_id,payload_fingerprint,api_updated_at,synced_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'csv',?,?,NULL,?)
    ON CONFLICT(wix_order_id) DO UPDATE SET
      numero_commande=excluded.numero_commande,created_at=excluded.created_at,updated_at=excluded.updated_at,
      order_status=excluded.order_status,payment_status=excluded.payment_status,fulfillment_status=excluded.fulfillment_status,
      currency=excluded.currency,total_cents=excluded.total_cents,products_cents=excluded.products_cents,
      customer_shipping_cents=excluded.customer_shipping_cents,
      boxtal_shipping_cost_cents=COALESCE(excluded.boxtal_shipping_cost_cents,wix_orders.boxtal_shipping_cost_cents),
      discount_cents=excluded.discount_cents,tax_cents=excluded.tax_cents,paid_cents=excluded.paid_cents,
      refunded_cents=excluded.refunded_cents,payment_method=excluded.payment_method,
      customer_first_name=excluded.customer_first_name,customer_last_name=excluded.customer_last_name,
      shipping_address_line1=excluded.shipping_address_line1,shipping_address_line2=excluded.shipping_address_line2,
      shipping_postal_code=excluded.shipping_postal_code,shipping_city=excluded.shipping_city,
      shipping_country=excluded.shipping_country,source_origin='csv',source_import_id=excluded.source_import_id,
      payload_fingerprint=excluded.payload_fingerprint,api_updated_at=NULL,synced_at=excluded.synced_at
    WHERE wix_orders.source_origin <> 'api'`,
    values: [
      order.wix_order_id, order.numero_commande, order.created_at, order.updated_at, order.order_status,
      order.payment_status, order.fulfillment_status, order.currency, order.total_cents,
      order.products_cents ?? 0, order.customer_shipping_cents, order.boxtal_shipping_cost_cents,
      order.discount_cents, order.tax_cents, order.paid_cents, order.refunded_cents, order.payment_method,
      order.customer_first_name, order.customer_last_name, order.shipping_address_line1,
      order.shipping_address_line2, order.shipping_postal_code, order.shipping_city, order.shipping_country,
      importId, fingerprint, now
    ]
  };
}

export async function importWixCsvBatch(request, env, authUser) {
  if (env.ENVIRONMENT !== 'development' || env.WIX_CSV_IMPORT_ENABLED !== 'true') {
    return json({ ok: false, error: 'wix_csv_import_disabled' }, 503);
  }
  if (authUser?.role !== 'admin') return json({ ok: false, error: 'admin_required' }, 403);
  if (!env.DB) return json({ ok: false, error: 'd1_binding_missing' }, 503);
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) return json({ ok: false, error: 'wix_csv_import_batch_invalid' }, 413);
  let body;
  try {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.byteLength > MAX_BODY_BYTES) return json({ ok: false, error: 'wix_csv_import_batch_invalid' }, 413);
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { return json({ ok: false, error: 'wix_csv_import_batch_invalid' }, 400); }
  const keys = ['import_id', 'source_fingerprint', 'source_file', 'source_row_count', 'batch_index', 'batch_count', 'orders'];
  if (!allowedKeys(body, keys) || !IMPORT_ID.test(String(body.import_id || '')) ||
      !FINGERPRINT.test(String(body.source_fingerprint || '')) || body.import_id !== 'WIXCSV_' + body.source_fingerprint ||
      body.source_file !== 'wix-export-' + String(body.source_fingerprint || '').slice(0, 12) + '.csv' ||
      !Number.isInteger(body.source_row_count) || body.source_row_count < 1 || body.source_row_count > 5000 ||
      !Number.isInteger(body.batch_count) || body.batch_count < 1 || body.batch_count > MAX_BATCH_COUNT ||
      !Number.isInteger(body.batch_index) || body.batch_index < 0 || body.batch_index >= body.batch_count ||
      !Array.isArray(body.orders) || body.orders.length < 1 || body.orders.length > MAX_ORDERS) {
    return json({ ok: false, error: 'wix_csv_import_batch_invalid' }, 400);
  }
  const seenOrderIds = new Set();
  for (const order of body.orders) {
    const error = validateOrder(order);
    if (error) return json({ ok: false, error }, 400);
    if (seenOrderIds.has(order.wix_order_id)) return json({ ok: false, error: 'wix_csv_import_batch_invalid' }, 400);
    seenOrderIds.add(order.wix_order_id);
  }
  let catalog;
  try {
    const applied = await env.DB.prepare("SELECT version FROM schema_versions WHERE version='0009' LIMIT 1").first();
    if (!applied) return json({ ok: false, error: 'wix_csv_import_schema_unavailable' }, 503);
    const rows = await env.DB.prepare('SELECT sku_id,parfum_code,parfum_nom,format_cl FROM catalogue LIMIT 2000').all();
    catalog = catalogMapping(rows.results || []);
  } catch { return json({ ok: false, error: 'wix_csv_import_schema_unavailable' }, 503); }
  const now = new Date().toISOString();
  const payloadFingerprint = await sha256(JSON.stringify(body.orders));
  try {
    await env.DB.prepare(`INSERT OR IGNORE INTO wix_import_batches
      (import_id,source_file,source_fingerprint,row_count,batch_count,created_at,state)
      VALUES (?,?,?,?,?,?,'pending')`).bind(body.import_id, body.source_file, body.source_fingerprint,
      body.source_row_count, body.batch_count, now).run();
    const savedBatch = await env.DB.prepare('SELECT * FROM wix_import_batches WHERE import_id=? LIMIT 1')
      .bind(body.import_id).first();
    if (!savedBatch || savedBatch.source_fingerprint !== body.source_fingerprint ||
        savedBatch.source_file !== body.source_file || Number(savedBatch.row_count) !== body.source_row_count ||
        Number(savedBatch.batch_count) !== body.batch_count) {
      return json({ ok: false, error: 'wix_csv_import_conflict' }, 409);
    }
    const prior = await env.DB.prepare('SELECT payload_fingerprint FROM wix_import_batch_receipts WHERE import_id=? AND batch_index=? LIMIT 1')
      .bind(body.import_id, body.batch_index).first();
    if (prior && prior.payload_fingerprint !== payloadFingerprint) return json({ ok: false, error: 'wix_csv_import_conflict' }, 409);
    let duplicate = Boolean(prior);
    let preservedApiOrders = 0;
    let mappedLines = 0;
    if (!prior) {
      const ids = body.orders.map((order) => order.wix_order_id);
      const placeholders = ids.map(() => '?').join(',');
      const existingOrders = await env.DB.prepare(
        `SELECT wix_order_id,source_origin,boxtal_shipping_cost_cents FROM wix_orders WHERE wix_order_id IN (${placeholders})`
      ).bind(...ids).all();
      const existingById = new Map((existingOrders.results || []).map((row) => [String(row.wix_order_id), row]));
      const apiBoxtalUpdates = [];
      for (const order of body.orders) {
        const old = existingById.get(order.wix_order_id);
        if (old?.source_origin === 'api') {
          preservedApiOrders += 1;
          if (old.boxtal_shipping_cost_cents == null && order.boxtal_shipping_cost_cents != null) {
            apiBoxtalUpdates.push([order.wix_order_id, order.boxtal_shipping_cost_cents]);
          }
          continue;
        }
        const fingerprint = await sha256(JSON.stringify(order));
        const upsert = orderUpsert(order, body.import_id, fingerprint, now);
        const statements = [
          env.DB.prepare(upsert.sql).bind(...upsert.values),
          env.DB.prepare(`DELETE FROM wix_order_lines WHERE wix_order_id=? AND EXISTS (
            SELECT 1 FROM wix_orders WHERE wix_order_id=? AND source_origin <> 'api'
          )`).bind(order.wix_order_id, order.wix_order_id)
        ];
        for (const [index, line] of order.lines.entries()) {
          const mapped = mappedLine(order.wix_order_id, line, index, catalog);
          if (mapped.values[4]) mappedLines += 1;
          statements.push(env.DB.prepare(mapped.sql).bind(...mapped.values));
        }
        await env.DB.batch(statements);
      }
      if (apiBoxtalUpdates.length) {
        const when = apiBoxtalUpdates.map(() => 'WHEN ? THEN ?').join(' ');
        const apiIds = apiBoxtalUpdates.map(([id]) => id);
        const inList = apiIds.map(() => '?').join(',');
        const bindings = apiBoxtalUpdates.flatMap(([id, cents]) => [id, cents]).concat(apiIds);
        await env.DB.prepare(`UPDATE wix_orders SET boxtal_shipping_cost_cents=CASE wix_order_id ${when}
          ELSE boxtal_shipping_cost_cents END WHERE wix_order_id IN (${inList})
          AND source_origin='api' AND boxtal_shipping_cost_cents IS NULL`).bind(...bindings).run();
      }
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO wix_import_batch_receipts
          (import_id,batch_index,payload_fingerprint,order_count,created_at)
          VALUES (?,?,?,?,?)`).bind(body.import_id, body.batch_index, payloadFingerprint, body.orders.length, now),
        env.DB.prepare(`UPDATE wix_import_batches SET
          completed_at=CASE WHEN (SELECT COUNT(*) FROM wix_import_batch_receipts WHERE import_id=?) >= batch_count THEN ? ELSE NULL END,
          state=CASE WHEN (SELECT COUNT(*) FROM wix_import_batch_receipts WHERE import_id=?) >= batch_count THEN 'completed' ELSE 'pending' END
          WHERE import_id=?`).bind(body.import_id, now, body.import_id, body.import_id)
      ]);
      duplicate = false;
    }
    const receiptCount = await env.DB.prepare('SELECT COUNT(*) AS n FROM wix_import_batch_receipts WHERE import_id=?').bind(body.import_id).first();
    const completed = Number(receiptCount?.n || 0) >= body.batch_count;
    if (prior) {
      await env.DB.prepare(`UPDATE wix_import_batches SET
        completed_at=CASE WHEN ?=1 THEN COALESCE(completed_at,?) ELSE NULL END,
        state=CASE WHEN ?=1 THEN 'completed' ELSE 'pending' END WHERE import_id=?`)
        .bind(completed ? 1 : 0, now, completed ? 1 : 0, body.import_id).run();
    }
    return json({ ok: true, duplicate, import_id: body.import_id, batch_index: body.batch_index,
      received_batches: Number(receiptCount?.n || 0), batch_count: body.batch_count, completed,
      processed_orders: duplicate ? 0 : body.orders.length - preservedApiOrders,
      preserved_api_orders: duplicate ? 0 : preservedApiOrders, mapped_lines: duplicate ? 0 : mappedLines });
  } catch {
    return json({ ok: false, error: 'wix_csv_import_unavailable' }, 503);
  }
}

export async function readWixCsvImportStatus(url, env, authUser) {
  if (env.ENVIRONMENT !== 'development') return json({ ok: false, error: 'wix_csv_import_status_unavailable' }, 503);
  if (authUser?.role !== 'admin') return json({ ok: false, error: 'admin_required' }, 403);
  if (!env.DB) return json({ ok: false, error: 'd1_binding_missing' }, 503);
  const importId = String(url.searchParams.get('import_id') || '').trim();
  if (!IMPORT_ID.test(importId)) return json({ ok: false, error: 'wix_csv_import_id_invalid' }, 400);
  try {
    const batch = await env.DB.prepare(`SELECT import_id,source_file,source_fingerprint,row_count,batch_count,
      created_at,completed_at,state FROM wix_import_batches WHERE import_id=? LIMIT 1`).bind(importId).first();
    if (!batch) return json({ ok: false, error: 'wix_csv_import_not_found' }, 404);
    const receiptResult = await env.DB.prepare(`SELECT batch_index,payload_fingerprint,order_count,created_at
      FROM wix_import_batch_receipts WHERE import_id=? ORDER BY batch_index`).bind(importId).all();
    const receipts = (receiptResult.results || []).map((row) => ({
      batch_index: Number(row.batch_index),
      payload_fingerprint: String(row.payload_fingerprint || ''),
      order_count: Number(row.order_count) || 0,
      created_at: String(row.created_at || '')
    }));
    return json({ ok: true, import: {
      import_id: String(batch.import_id), source_file: String(batch.source_file || ''),
      source_fingerprint: String(batch.source_fingerprint || ''), row_count: Number(batch.row_count) || 0,
      batch_count: Number(batch.batch_count) || 0, created_at: String(batch.created_at || ''),
      completed_at: batch.completed_at ? String(batch.completed_at) : null,
      state: String(batch.state || 'pending'), received_batches: receipts.length, receipts
    } });
  } catch {
    return json({ ok: false, error: 'wix_csv_import_status_unavailable' }, 503);
  }
}
