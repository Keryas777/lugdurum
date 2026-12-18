const PAID_STATUSES = "'paid','partially refunded','partially_refunded','partiellement rembourse','paye','payé','payee','payée','completed','complete'";
const CANCELLED_STATUSES = "'canceled','cancelled','annule','annulee','annulé','annulée','rejected','refused','refuse','refusé'";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }
  });
}

function readPeriod(url) {
  const rawYear = String(url.searchParams.get("year") || "").trim();
  const from = String(url.searchParams.get("from") || "").trim();
  const to = String(url.searchParams.get("to") || "").trim();
  if (rawYear && (from || to)) return { error: "period_parameters_conflict" };
  if (rawYear && (!/^\d{4}$/.test(rawYear) || Number(rawYear) < 2000 || Number(rawYear) > 2100)) {
    return { error: "invalid_year" };
  }
  if (rawYear) return { from: `${rawYear}-01-01`, to: `${rawYear}-12-31`, year: Number(rawYear) };
  const validDate = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if ((from && !validDate(from)) || (to && !validDate(to))) return { error: "invalid_date" };
  if (from && to && from > to) return { error: "invalid_period" };
  return { from: from || null, to: to || null, year: null };
}

function periodWhere(period, alias = "w") {
  const clauses = [
    `${alias}.currency = 'EUR'`,
    `${alias}.paid_cents > ${alias}.refunded_cents`,
    `lower(trim(COALESCE(${alias}.order_status, ''))) NOT IN (${CANCELLED_STATUSES})`,
    `(lower(trim(COALESCE(${alias}.payment_status, ''))) IN (${PAID_STATUSES}) OR (trim(COALESCE(${alias}.payment_status, '')) = '' AND ${alias}.paid_cents > 0))`
  ];
  const bindings = [];
  if (period.from) { clauses.push(`substr(${alias}.created_at, 1, 10) >= ?`); bindings.push(period.from); }
  if (period.to) { clauses.push(`substr(${alias}.created_at, 1, 10) <= ?`); bindings.push(period.to); }
  return { sql: clauses.join(" AND "), bindings };
}

function isAdmin(authUser) {
  return authUser?.role === "admin";
}

export async function readWixSalesSummary(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (!isAdmin(authUser)) return json({ ok: false, error: "admin_required" }, 403);
  const period = readPeriod(url);
  if (period.error) return json({ ok: false, error: period.error }, 400);
  const where = periodWhere(period);

  try {
    const [summary, products, months, unmapped] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS order_count,
          COALESCE(SUM(w.paid_cents - w.refunded_cents), 0) AS net_paid_cents,
          COALESCE(SUM(w.total_cents), 0) AS total_cents,
          COALESCE(SUM(w.products_cents), 0) AS products_cents,
          COALESCE(SUM(COALESCE(w.customer_shipping_cents, 0)), 0) AS customer_shipping_cents,
          SUM(CASE WHEN w.customer_shipping_cents IS NOT NULL THEN 1 ELSE 0 END) AS customer_shipping_orders,
          COALESCE(SUM(COALESCE(w.boxtal_shipping_cost_cents, 0)), 0) AS boxtal_shipping_cost_cents,
          SUM(CASE WHEN w.boxtal_shipping_cost_cents IS NOT NULL THEN 1 ELSE 0 END) AS boxtal_shipping_orders,
          COALESCE((SELECT SUM(l.quantity) FROM wix_order_lines AS l
            JOIN wix_orders AS paid_order ON paid_order.wix_order_id = l.wix_order_id
            WHERE ${periodWhere(period, "paid_order").sql}), 0) AS item_quantity
         FROM wix_orders AS w WHERE ${where.sql}`
      ).bind(...where.bindings, ...where.bindings).first(),
      env.DB.prepare(
        `SELECT l.sku_id, COALESCE(c.parfum_code, '') AS parfum_code,
          COALESCE(c.parfum_nom, NULLIF(l.product_name, ''), l.sku, '') AS product_name,
          COALESCE(c.format_cl, '') AS format_cl,
          SUM(l.quantity) AS quantity, SUM(l.line_total_cents) AS revenue_cents,
          COUNT(DISTINCT w.wix_order_id) AS order_count
         FROM wix_order_lines AS l
         JOIN wix_orders AS w ON w.wix_order_id = l.wix_order_id
         LEFT JOIN catalogue AS c ON c.sku_id = l.sku_id
         WHERE ${where.sql} AND l.mapping_status = 'mapped' AND l.sku_id IS NOT NULL
         GROUP BY l.sku_id, c.parfum_code, c.parfum_nom, c.format_cl
         ORDER BY quantity DESC, revenue_cents DESC, l.sku_id COLLATE NOCASE
         LIMIT 500`
      ).bind(...where.bindings).all(),
      env.DB.prepare(
        `SELECT substr(w.created_at, 1, 7) AS month,
          COUNT(*) AS order_count, SUM(w.paid_cents - w.refunded_cents) AS net_paid_cents
         FROM wix_orders AS w WHERE ${where.sql}
         GROUP BY substr(w.created_at, 1, 7) ORDER BY month`
      ).bind(...where.bindings).all(),
      env.DB.prepare(
        `SELECT COUNT(*) AS unmapped_line_count
         FROM wix_order_lines AS l JOIN wix_orders AS w ON w.wix_order_id = l.wix_order_id
         WHERE ${where.sql} AND l.mapping_status <> 'mapped'`
      ).bind(...where.bindings).first()
    ]);
    return json({
      ok: true,
      channel: "WIX",
      period: { from: period.from, to: period.to, year: period.year },
      summary: {
        order_count: Number(summary?.order_count) || 0,
        net_paid_cents: Number(summary?.net_paid_cents) || 0,
        total_cents: Number(summary?.total_cents) || 0,
        products_cents: Number(summary?.products_cents) || 0,
        item_quantity: Number(summary?.item_quantity) || 0,
        customer_shipping_cents: Number(summary?.customer_shipping_cents) || 0,
        customer_shipping_orders: Number(summary?.customer_shipping_orders) || 0,
        boxtal_shipping_cost_cents: Number(summary?.boxtal_shipping_cost_cents) || 0,
        boxtal_shipping_orders: Number(summary?.boxtal_shipping_orders) || 0,
        unmapped_line_count: Number(unmapped?.unmapped_line_count) || 0
      },
      products: (products.results || []).map((row) => ({
        sku_id: row.sku_id,
        parfum_code: row.parfum_code,
        parfum_nom: row.product_name,
        format_cl: row.format_cl,
        quantite: Number(row.quantity) || 0,
        ca_cents: Number(row.revenue_cents) || 0,
        commandes: Number(row.order_count) || 0
      })),
      months: (months.results || []).map((row) => ({
        month: row.month,
        commandes: Number(row.order_count) || 0,
        ca_net_cents: Number(row.net_paid_cents) || 0
      }))
    });
  } catch {
    return json({ ok: false, error: "wix_sales_data_unavailable" }, 503);
  }
}

export async function readWixSalesOrders(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (!isAdmin(authUser)) return json({ ok: false, error: "admin_required" }, 403);
  const period = readPeriod(url);
  if (period.error) return json({ ok: false, error: period.error }, 400);
  const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, Math.min(10000, Number(url.searchParams.get("offset")) || 0));
  const where = periodWhere(period);
  try {
    const orders = await env.DB.prepare(
      `SELECT w.wix_order_id, w.numero_commande, w.created_at, w.order_status, w.payment_status,
        w.fulfillment_status, w.currency, w.total_cents, w.products_cents, w.customer_shipping_cents,
        w.boxtal_shipping_cost_cents, w.discount_cents, w.tax_cents, w.paid_cents, w.refunded_cents,
        w.payment_method, w.customer_first_name, w.customer_last_name, w.shipping_address_line1,
        w.shipping_address_line2, w.shipping_postal_code, w.shipping_city, w.shipping_country
       FROM wix_orders AS w WHERE ${where.sql}
       ORDER BY w.created_at DESC, w.wix_order_id DESC LIMIT ? OFFSET ?`
    ).bind(...where.bindings, limit + 1, offset).all();
    const resultOrders = orders.results || [];
    const hasMore = resultOrders.length > limit;
    const pageOrders = resultOrders.slice(0, limit);
    const ids = pageOrders.map((row) => String(row.wix_order_id));
    const linesByOrder = new Map(ids.map((id) => [id, []]));
    if (ids.length) {
      const placeholders = ids.map(() => "?").join(", ");
      const lines = await env.DB.prepare(
        `SELECT wix_order_id, line_key, sku_id, sku, wix_sku, product_name, product_options,
          quantity, line_total_cents, mapping_status
         FROM wix_order_lines WHERE wix_order_id IN (${placeholders})
         ORDER BY wix_order_id, line_key`
      ).bind(...ids).all();
      for (const line of lines.results || []) linesByOrder.get(String(line.wix_order_id))?.push({
        sku_id: line.sku_id,
        sku: line.sku,
        wix_sku: line.wix_sku,
        product_name: line.product_name,
        product_options: line.product_options,
        quantity: Number(line.quantity) || 0,
        line_total_cents: Number(line.line_total_cents) || 0,
        mapping_status: line.mapping_status
      });
    }
    return json({
      ok: true,
      period: { from: period.from, to: period.to, year: period.year },
      orders: pageOrders.map((row) => ({
        wix_order_id: row.wix_order_id,
        numero_commande: row.numero_commande,
        date_commande: row.created_at,
        statut_commande: row.order_status,
        statut_paiement: row.payment_status,
        statut_livraison: row.fulfillment_status,
        devise: row.currency,
        montant_total_cents: Number(row.total_cents) || 0,
        montant_produits_cents: Number(row.products_cents) || 0,
        port_client_cents: row.customer_shipping_cents == null ? null : Number(row.customer_shipping_cents) || 0,
        cout_boxtal_cents: row.boxtal_shipping_cost_cents == null ? null : Number(row.boxtal_shipping_cost_cents) || 0,
        remise_cents: Number(row.discount_cents) || 0,
        tva_cents: Number(row.tax_cents) || 0,
        montant_regle_cents: Number(row.paid_cents) || 0,
        montant_rembourse_cents: Number(row.refunded_cents) || 0,
        montant_net_cents: Math.max(0, (Number(row.paid_cents) || 0) - (Number(row.refunded_cents) || 0)),
        moyen_reglement: row.payment_method,
        client: {
          prenom: row.customer_first_name,
          nom: row.customer_last_name,
          adresse_ligne1: row.shipping_address_line1,
          adresse_ligne2: row.shipping_address_line2,
          code_postal: row.shipping_postal_code,
          ville: row.shipping_city,
          pays: row.shipping_country
        },
        lignes: linesByOrder.get(String(row.wix_order_id)) || []
      })),
      page: { limit, offset, has_more: hasMore, next_offset: hasMore ? offset + limit : null }
    });
  } catch {
    return json({ ok: false, error: "wix_sales_orders_unavailable" }, 503);
  }
}

export async function readWixProductDetails(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (!isAdmin(authUser)) return json({ ok: false, error: "admin_required" }, 403);
  const period = readPeriod(url);
  if (period.error) return json({ ok: false, error: period.error }, 400);
  const skuId = String(url.searchParams.get("sku") || "").trim();
  if (!skuId || skuId.length > 100) return json({ ok: false, error: "invalid_sku" }, 400);
  const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, Math.min(10000, Number(url.searchParams.get("offset")) || 0));
  const where = periodWhere(period);
  try {
    const [product, summary, rows] = await Promise.all([
      env.DB.prepare(
        `SELECT l.sku_id, COALESCE(c.parfum_code, '') AS parfum_code,
          COALESCE(c.parfum_nom, NULLIF(l.product_name, ''), l.sku, '') AS product_name,
          COALESCE(c.format_cl, '') AS format_cl
         FROM wix_order_lines AS l JOIN wix_orders AS w ON w.wix_order_id = l.wix_order_id
         LEFT JOIN catalogue AS c ON c.sku_id = l.sku_id
         WHERE ${where.sql} AND l.sku_id = ? AND l.mapping_status = 'mapped'
         GROUP BY l.sku_id, c.parfum_code, c.parfum_nom, c.format_cl, l.product_name, l.sku LIMIT 1`
      ).bind(...where.bindings, skuId).first(),
      env.DB.prepare(
        `SELECT COALESCE(SUM(l.quantity), 0) AS quantity,
          COALESCE(SUM(l.line_total_cents), 0) AS revenue_cents,
          COUNT(DISTINCT w.wix_order_id) AS order_count
         FROM wix_order_lines AS l JOIN wix_orders AS w ON w.wix_order_id = l.wix_order_id
         WHERE ${where.sql} AND l.sku_id = ? AND l.mapping_status = 'mapped'`
      ).bind(...where.bindings, skuId).first(),
      env.DB.prepare(
        `SELECT w.wix_order_id, w.numero_commande, w.created_at, w.order_status, w.payment_status,
          l.quantity, l.line_total_cents
         FROM wix_order_lines AS l JOIN wix_orders AS w ON w.wix_order_id = l.wix_order_id
         WHERE ${where.sql} AND l.sku_id = ? AND l.mapping_status = 'mapped'
         ORDER BY w.created_at DESC, w.wix_order_id DESC, l.line_key LIMIT ? OFFSET ?`
      ).bind(...where.bindings, skuId, limit + 1, offset).all()
    ]);
    const resultRows = rows.results || [];
    const hasMore = resultRows.length > limit;
    return json({
      ok: true,
      channel: "WIX",
      period: { from: period.from, to: period.to, year: period.year },
      product: product ? {
        sku_id: product.sku_id,
        parfum_code: product.parfum_code,
        parfum_nom: product.product_name,
        format_cl: product.format_cl
      } : null,
      summary: {
        quantite: Number(summary?.quantity) || 0,
        ca_cents: Number(summary?.revenue_cents) || 0,
        commandes: Number(summary?.order_count) || 0
      },
      rows: resultRows.slice(0, limit).map((row) => ({
        wix_order_id: row.wix_order_id,
        numero_commande: row.numero_commande,
        date_commande: row.created_at,
        statut_commande: row.order_status,
        statut_paiement: row.payment_status,
        quantite: Number(row.quantity) || 0,
        montant_ligne_cents: Number(row.line_total_cents) || 0
      })),
      page: { limit, offset, has_more: hasMore, next_offset: hasMore ? offset + limit : null }
    });
  } catch {
    return json({ ok: false, error: "wix_product_details_unavailable" }, 503);
  }
}
