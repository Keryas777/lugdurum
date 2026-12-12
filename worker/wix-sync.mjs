const WIX_API_BASE = "https://www.wixapis.com/ecom/v1";
const PAGE_SIZE = 100;
const OVERLAP_MS = 10 * 60 * 1000;
const MAX_CURSOR_LENGTH = 16000;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }
});

const text = (value, max = 500) => String(value ?? "").trim().slice(0, max);

function wixOrderId(order) {
  return text(order?.id || order?._id, 100);
}

function wixOrderCreatedAt(order) {
  return text(order?.createdDate || order?._createdDate, 40);
}

function wixOrderUpdatedAt(order) {
  return text(order?.updatedDate || order?._updatedDate || wixOrderCreatedAt(order), 40);
}

function cents(price) {
  const raw = typeof price === "object" && price !== null ? price.amount : price;
  const value = String(raw ?? "").trim();
  const match = value.match(/^(\d{1,12})(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const amount = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : null;
}

function minorOrZero(price) {
  const value = cents(price);
  return value == null ? 0 : value;
}

function normalizedName(value) {
  return text(value, 200).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

function lineOptions(item) {
  const options = item?.catalogReference?.options;
  const values = [];
  const visit = (value, depth = 0) => {
    if (depth > 4 || value == null) return;
    if (typeof value === "string" || typeof value === "number") {
      const clean = text(value, 100);
      if (clean) values.push(clean);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => visit(entry, depth + 1));
      return;
    }
    if (typeof value === "object") {
      Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
        .forEach(([key, entry]) => {
          if (!/^(variantid|catalogitemid|appid|id)$/i.test(key)) visit(entry, depth + 1);
        });
    }
  };
  visit(options);
  return values;
}

function catalogIndex(rows) {
  const bySku = new Map();
  const byTwentyClName = new Map();
  for (const row of rows || []) {
    const sku = text(row.sku_id, 150);
    if (sku) bySku.set(sku, row);
    if (Number(String(row.format_cl || "").replace(",", ".")) === 20) {
      const name = normalizedName(row.parfum_nom);
      if (!name) continue;
      if (!byTwentyClName.has(name)) byTwentyClName.set(name, []);
      byTwentyClName.get(name).push(row);
    }
  }
  return { bySku, byTwentyClName };
}

function splitCents(amount, count) {
  const base = Math.floor(amount / count);
  const remainder = amount - base * count;
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

function normalizeLines(order, index) {
  const items = Array.isArray(order?.lineItems) ? order.lineItems : [];
  if (!items.length || items.length > 300) throw new Error("wix_order_lines_invalid");
  const lines = [];
  items.forEach((item, itemIndex) => {
    const itemId = text(item?.id || item?._id, 120);
    const lineKey = itemId || `item-${itemIndex + 1}`;
    const name = text(item?.productName?.original || item?.productName?.translated || item?.name, 200);
    const sku = text(item?.physicalProperties?.sku || item?.sku || "", 150);
    const quantity = Number(item?.quantity);
    const itemCents = cents(item?.totalPriceAfterTax) ?? cents(item?.lineItemPrice) ??
      minorOrZero(item?.price) * (Number.isFinite(quantity) && quantity > 0 ? quantity : 1);
    const options = lineOptions(item);
    const serializedOptions = options.join(" | ").slice(0, 1000);
    const isGiftBox = sku.toUpperCase() === "COFFRE3X20";

    if (isGiftBox && options.length > 0 && Number.isFinite(quantity) && quantity > 0) {
      const matches = options.map((option) => {
        const key = normalizedName(option);
        if (key.startsWith("clementinecorse")) {
          const candidates = index.byTwentyClName.get(key.replace("clementinecorse", "clementine")) || [];
          return candidates.length === 1 ? candidates[0] : null;
        }
        const candidates = index.byTwentyClName.get(key) || [];
        return candidates.length === 1 ? candidates[0] : null;
      });
        const distinctKeys = options.map((option, optionIndex) => `${lineKey}:${optionIndex}:${normalizedName(option)}`);
      if (matches.every(Boolean)) {
        const shares = splitCents(itemCents, matches.length);
        matches.forEach((product, optionIndex) => lines.push({
          line_key: distinctKeys[optionIndex], wix_line_item_id: itemId,
          sku_id: text(product.sku_id, 150), sku: text(product.sku_id, 150), wix_sku: sku,
          product_name: text(product.parfum_nom || options[optionIndex], 200),
          product_options: serializedOptions, quantity, line_total_cents: shares[optionIndex],
          mapping_status: "mapped"
        }));
        return;
      }
    }

    const exact = index.bySku.get(sku);
    const validQuantity = Number.isFinite(quantity) && quantity > 0 && quantity <= 100000;
    const format = exact ? Number(String(exact.format_cl || "").replace(",", ".")) : 0;
    const mapped = Boolean(exact && validQuantity && format > 0 && text(exact.parfum_code, 100));
    lines.push({
      line_key: lineKey,
      wix_line_item_id: itemId || null,
      sku_id: mapped ? text(exact.sku_id, 150) : null,
      sku: mapped ? text(exact.sku_id, 150) : sku,
      wix_sku: sku,
      product_name: name,
      product_options: serializedOptions,
      quantity: validQuantity ? quantity : 1,
      line_total_cents: itemCents,
      mapping_status: mapped ? "mapped" : "review"
    });
  });
  return lines;
}

function addressParts(order) {
  // Wix documents recipientInfo as the final recipient; shippingDestination can be a pickup point.
  const destination = order?.recipientInfo || order?.shippingInfo?.logistics?.shippingDestination || {};
  const address = destination.address || {};
  const contact = destination.contactDetails || {};
  const street = address.streetAddress || {};
  const line1 = address.addressLine || [street.number, street.name].filter(Boolean).join(" ");
  return {
    first: text(contact.firstName || order?.recipientInfo?.contactDetails?.firstName, 100),
    last: text(contact.lastName || order?.recipientInfo?.contactDetails?.lastName, 100),
    line1: text(line1, 200),
    line2: text(address.addressLine2, 200),
    postal: text(address.postalCode, 40),
    city: text(address.city, 120),
    country: text(address.country, 100)
  };
}

function normalizePaymentMethod(orderTransactions) {
  const names = [];
  for (const transaction of orderTransactions || []) {
    for (const payment of transaction?.payments || []) {
      const details = payment?.regularPaymentDetails;
      const custom = details?.paymentMethodName?.userDefinedName;
      const name = typeof custom === "string" ? custom :
        text(custom?.custom || custom?.predefined || details?.paymentMethodName?.siteLanguageName ||
          details?.paymentMethodName?.buyerLanguageName, 100);
      if (name && !names.includes(name)) names.push(name);
    }
  }
  return names.join(", ").slice(0, 150);
}

function transactionFor(transactions, orderId) {
  return (transactions || []).find((entry) => String(entry?.orderId || "") === orderId) || null;
}

async function digestOrder(order) {
  const source = `${wixOrderId(order)}:${wixOrderUpdatedAt(order)}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizedOrder(order, tx, lines, syncedAt) {
  const id = wixOrderId(order);
  const createdAt = wixOrderCreatedAt(order);
  const updatedAt = wixOrderUpdatedAt(order);
  if (!id || !createdAt || !Number.isFinite(Date.parse(createdAt)) || !Number.isFinite(Date.parse(updatedAt))) {
    throw new Error("wix_order_identity_invalid");
  }
  const address = addressParts(order);
  const paymentSummary = order?.balanceSummary || {};
  const price = order?.priceSummary || {};
  const shipping = cents(order?.shippingInfo?.cost?.totalPriceAfterTax) ?? cents(price.shipping);
  const total = cents(price.total) ?? cents(order?.total);
  const paid = cents(paymentSummary.paid) ?? 0;
  const refunded = cents(paymentSummary.refunded) ?? 0;
  const refundCount = (tx?.refunds || []).reduce((sum, refund) => {
    for (const transaction of refund?.transactions || []) {
      const status = String(transaction?.refundStatus || "").toUpperCase();
      if (status === "SUCCEEDED") sum += cents(transaction?.amount) ?? 0;
    }
    return sum;
  }, 0);
  const refundCents = Math.max(refunded, refundCount);
  const validCurrency = text(order?.currency || "EUR", 3).toUpperCase();
  const lineSum = lines.reduce((sum, line) => sum + line.line_total_cents, 0);
  const subtotal = cents(price.subtotal);
  const discount = cents(price.discount);
  const tax = cents(price.tax) ?? cents(order?.taxInfo?.totalTax);
  return {
    wix_order_id: id,
    numero_commande: text(order?.number || id, 100),
    created_at: createdAt,
    updated_at: updatedAt,
    order_status: text(order?.status, 50).toLowerCase(),
    payment_status: text(order?.paymentStatus, 50).toLowerCase(),
    fulfillment_status: text(order?.fulfillmentStatus, 50).toLowerCase(),
    currency: validCurrency,
    total_cents: total ?? 0,
    products_cents: lineSum || subtotal || 0,
    customer_shipping_cents: shipping,
    discount_cents: discount ?? 0,
    tax_cents: tax ?? 0,
    paid_cents: paid,
    refunded_cents: Math.min(refundCents, paid),
    payment_method: normalizePaymentMethod(tx ? [tx] : []),
    ...Object.fromEntries([
      ["customer_first_name", address.first], ["customer_last_name", address.last],
      ["shipping_address_line1", address.line1], ["shipping_address_line2", address.line2],
      ["shipping_postal_code", address.postal], ["shipping_city", address.city],
      ["shipping_country", address.country]
    ]),
    payload_fingerprint: "",
    api_updated_at: updatedAt,
    synced_at: syncedAt
  };
}

async function wixRequest(env, pathname, payload, method = "POST") {
  const fetcher = typeof env.WIX_FETCH === "function" ? env.WIX_FETCH : fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const init = {
      method,
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        authorization: env.WIX_API_KEY,
        "wix-site-id": env.WIX_SITE_ID,
        "content-type": "application/json"
      }
    };
    if (method !== "GET") init.body = JSON.stringify(payload);
    const response = await fetcher(`${WIX_API_BASE}${pathname}`, init);
    if (!response.ok) {
      if (method === "GET" && response.status === 404 && pathname.startsWith("/orders/")) {
        throw new Error("wix_order_not_found");
      }
      throw new Error("wix_api_unavailable");
    }
    const result = await response.json();
    if (!result || typeof result !== "object") throw new Error("wix_api_invalid_response");
    return result;
  } finally {
    clearTimeout(timeout);
  }
}

function overlapStart(value) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return new Date(Math.max(0, timestamp - OVERLAP_MS)).toISOString();
}

function orderUpsert(order) {
  return `INSERT INTO wix_orders (
    wix_order_id, numero_commande, created_at, updated_at, order_status, payment_status,
    fulfillment_status, currency, total_cents, products_cents, customer_shipping_cents,
    discount_cents, tax_cents, paid_cents, refunded_cents, payment_method,
    customer_first_name, customer_last_name, shipping_address_line1, shipping_address_line2,
    shipping_postal_code, shipping_city, shipping_country, source_origin, source_import_id,
    payload_fingerprint, api_updated_at, synced_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'api', NULL, ?, ?, ?)
  ON CONFLICT(wix_order_id) DO UPDATE SET
    numero_commande=excluded.numero_commande, created_at=excluded.created_at,
    updated_at=excluded.updated_at, order_status=excluded.order_status,
    payment_status=excluded.payment_status, fulfillment_status=excluded.fulfillment_status,
    currency=excluded.currency, total_cents=excluded.total_cents,
    products_cents=excluded.products_cents,
    customer_shipping_cents=excluded.customer_shipping_cents,
    boxtal_shipping_cost_cents=COALESCE(wix_orders.boxtal_shipping_cost_cents, excluded.boxtal_shipping_cost_cents),
    discount_cents=excluded.discount_cents, tax_cents=excluded.tax_cents,
    paid_cents=excluded.paid_cents, refunded_cents=excluded.refunded_cents,
    payment_method=excluded.payment_method,
    customer_first_name=excluded.customer_first_name, customer_last_name=excluded.customer_last_name,
    shipping_address_line1=excluded.shipping_address_line1,
    shipping_address_line2=excluded.shipping_address_line2,
    shipping_postal_code=excluded.shipping_postal_code,
    shipping_city=excluded.shipping_city, shipping_country=excluded.shipping_country,
    source_origin='api', payload_fingerprint=excluded.payload_fingerprint,
    api_updated_at=excluded.api_updated_at, synced_at=excluded.synced_at`;
}

function orderBindings(order) {
  return [
    order.wix_order_id, order.numero_commande, order.created_at, order.updated_at,
    order.order_status, order.payment_status, order.fulfillment_status, order.currency,
    order.total_cents, order.products_cents, order.customer_shipping_cents,
    order.discount_cents, order.tax_cents, order.paid_cents, order.refunded_cents,
    order.payment_method, order.customer_first_name, order.customer_last_name,
    order.shipping_address_line1, order.shipping_address_line2, order.shipping_postal_code,
    order.shipping_city, order.shipping_country, order.payload_fingerprint,
    order.api_updated_at, order.synced_at
  ];
}

function lineUpsert(orderId, line, syncedAt) {
  return {
    sql: `INSERT INTO wix_order_lines (
      line_id, wix_order_id, line_key, wix_line_item_id, sku_id, sku, wix_sku,
      product_name, product_options, quantity, line_total_cents, mapping_status, source_origin, synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'api', ?)
    ON CONFLICT(wix_order_id, line_key) DO UPDATE SET
      line_id=excluded.line_id, wix_line_item_id=excluded.wix_line_item_id, sku_id=excluded.sku_id,
      sku=excluded.sku, wix_sku=excluded.wix_sku, product_name=excluded.product_name,
      product_options=excluded.product_options, quantity=excluded.quantity,
      line_total_cents=excluded.line_total_cents, mapping_status=excluded.mapping_status,
      source_origin='api', synced_at=excluded.synced_at`,
    values: [
      `${orderId}:${line.line_key}`, orderId, line.line_key, line.wix_line_item_id,
      line.sku_id, line.sku, line.wix_sku, line.product_name, line.product_options,
      line.quantity, line.line_total_cents, line.mapping_status, syncedAt
    ]
  };
}

async function saveOrder(env, order, transactions, index, syncedAt) {
  const lines = normalizeLines(order, index);
  const transaction = transactionFor(transactions, wixOrderId(order));
  const normalized = normalizedOrder(order, transaction, lines, syncedAt);
  normalized.payload_fingerprint = await digestOrder(order);
  const statements = [
    env.DB.prepare(orderUpsert(normalized)).bind(...orderBindings(normalized)),
    env.DB.prepare("DELETE FROM wix_order_lines WHERE wix_order_id = ?").bind(normalized.wix_order_id),
    ...lines.map((line) => {
      const statement = lineUpsert(normalized.wix_order_id, line, syncedAt);
      return env.DB.prepare(statement.sql).bind(...statement.values);
    })
  ];
  await env.DB.batch(statements);
  return lines.filter((line) => line.mapping_status !== "mapped").length;
}

export async function syncWixOrderById(env, wixOrderIdValue) {
  if (env.ENVIRONMENT !== "development") throw new Error("wix_sync_disabled");
  if (!env.DB) throw new Error("d1_binding_missing");
  if (!env.WIX_API_KEY || !env.WIX_SITE_ID) throw new Error("wix_credentials_not_configured");
  const orderId = text(wixOrderIdValue, 100);
  if (!/^[A-Za-z0-9._:-]{1,100}$/.test(orderId)) throw new Error("wix_order_identity_invalid");
  const [response, catalog] = await Promise.all([
    wixRequest(env, "/orders/" + encodeURIComponent(orderId), undefined, "GET"),
    env.DB.prepare("SELECT sku_id, parfum_code, parfum_nom, format_cl FROM catalogue").all()
  ]);
  const order = response?.order;
  if (!order || wixOrderId(order) !== orderId) throw new Error("wix_order_identity_invalid");
  const paymentResponse = await wixRequest(env, "/payments/list-by-ids", { orderIds: [orderId] });
  const transactions = Array.isArray(paymentResponse.orderTransactions) ? paymentResponse.orderTransactions : [];
  const unmappedLineCount = await saveOrder(env, order, transactions, catalogIndex(catalog.results || []), new Date().toISOString());
  return { unmappedLineCount };
}

async function updateSyncState(env, state, syncedAt, { cursor = "", watermark = "", success = false, errorCode = "", pageCount = 0, orderCount = 0 } = {}) {
  const priorWatermark = Date.parse(state?.updated_since || "");
  const nextWatermark = Date.parse(watermark || "");
  const durableWatermark = Number.isFinite(nextWatermark) && (!Number.isFinite(priorWatermark) || nextWatermark > priorWatermark)
    ? new Date(nextWatermark).toISOString()
    : state?.updated_since || "";
  await env.DB.prepare(`INSERT INTO wix_sync_state (
    sync_name, cursor, updated_since, last_success_at, last_attempt_at, last_error_code, pages_completed, orders_seen
  ) VALUES ('orders', ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(sync_name) DO UPDATE SET
    cursor=excluded.cursor, updated_since=excluded.updated_since,
    last_success_at=COALESCE(excluded.last_success_at, wix_sync_state.last_success_at),
    last_attempt_at=excluded.last_attempt_at, last_error_code=excluded.last_error_code,
    pages_completed=wix_sync_state.pages_completed + excluded.pages_completed,
    orders_seen=wix_sync_state.orders_seen + excluded.orders_seen`)
    .bind(cursor, durableWatermark, success ? syncedAt : null, syncedAt, errorCode, pageCount, orderCount).run();
  return durableWatermark;
}

export async function syncWixOrdersPage(request, env, authUser) {
  if (authUser?.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (env.ENVIRONMENT !== "development" || env.WIX_SYNC_ENABLED !== "true") {
    return json({ ok: false, error: "wix_sync_disabled" }, 503);
  }
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (!env.WIX_API_KEY || !env.WIX_SITE_ID) {
    return json({ ok: false, error: "wix_credentials_not_configured" }, 503);
  }
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 1024) return json({ ok: false, error: "request_too_large" }, 413);

  const syncedAt = new Date().toISOString();
  let state;
  try {
    state = await env.DB.prepare("SELECT * FROM wix_sync_state WHERE sync_name = 'orders' LIMIT 1").first();
    if (!state) state = { cursor: "", updated_since: "", pages_completed: 0, orders_seen: 0 };
    const requestCursor = String(state.cursor || "").trim();
    if (requestCursor.length > MAX_CURSOR_LENGTH) throw new Error("wix_cursor_invalid");
    const search = { cursorPaging: { limit: PAGE_SIZE } };
    if (requestCursor) search.cursorPaging.cursor = requestCursor;
    else {
      const since = overlapStart(state.updated_since);
      if (since) search.filter = { updatedDate: { $gte: since } };
    }
    const [page, catalog] = await Promise.all([
      wixRequest(env, "/orders/search", { search }),
      env.DB.prepare("SELECT sku_id, parfum_code, parfum_nom, format_cl FROM catalogue").all()
    ]);
    const orders = Array.isArray(page.orders) ? page.orders : [];
    if (orders.length > PAGE_SIZE) throw new Error("wix_page_size_invalid");
    const orderIds = orders.map(wixOrderId).filter(Boolean);
    const transactionResponse = orderIds.length
      ? await wixRequest(env, "/payments/list-by-ids", { orderIds })
      : { orderTransactions: [] };
    const transactions = Array.isArray(transactionResponse.orderTransactions) ? transactionResponse.orderTransactions : [];
    const index = catalogIndex(catalog.results || []);
    let unmappedLineCount = 0;
    let maxUpdated = state.updated_since || "";
    for (const order of orders) {
      const count = await saveOrder(env, order, transactions, index, syncedAt);
      unmappedLineCount += count;
      const updatedAt = wixOrderUpdatedAt(order);
      const currentUpdated = Date.parse(updatedAt);
      const storedUpdated = Date.parse(maxUpdated || "");
      if (Number.isFinite(currentUpdated) && (!Number.isFinite(storedUpdated) || currentUpdated > storedUpdated)) {
        maxUpdated = updatedAt;
      }
    }
    const nextCursor = String(page?.metadata?.cursors?.next || "").trim();
    if (nextCursor.length > MAX_CURSOR_LENGTH) throw new Error("wix_cursor_invalid");
    const hasMore = Boolean(nextCursor);
    const durableWatermark = await updateSyncState(env, state, syncedAt, {
      cursor: nextCursor,
      watermark: maxUpdated,
      success: !hasMore,
      pageCount: 1,
      orderCount: orders.length
    });
    return json({ ok: true, processed_orders: orders.length, unmapped_lines: unmappedLineCount,
      has_more: hasMore, resume_required: hasMore, watermark: durableWatermark,
      sync_completed_at: hasMore ? null : syncedAt });
  } catch (error) {
    const safeCode = ["wix_order_lines_invalid", "wix_order_identity_invalid", "wix_page_size_invalid", "wix_cursor_invalid"].includes(error?.message)
      ? error.message : "wix_sync_unavailable";
    try { await updateSyncState(env, state || { cursor: "", updated_since: "" }, syncedAt, {
      cursor: state?.cursor || "", watermark: state?.updated_since || "", errorCode: safeCode
    }); }
    catch { /* The external error and Wix response body are intentionally never returned. */ }
    return json({ ok: false, error: safeCode }, 503);
  }
}
