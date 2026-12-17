import { legacyTransactionAmountSql } from "./transaction-amount-sql.mjs";
import { centsSql, notCancelledSql, paidTransactionSql, validLineSql } from "./dashboard-summary.mjs";

const CHANNELS = new Set(["ALL", "MARCHES", "CAVISTES", "WIX"]);
const FORMATS = new Set(["ALL", "50", "20"]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }
  });
}

function numberSql(expression) {
  return "CAST(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(" + expression + ", ''), '0')), ' ', ''), ',', '.') AS REAL)";
}

function dateValid(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function readFilters(url) {
  const rawYear = String(url.searchParams.get("year") || "ALL").trim();
  const from = String(url.searchParams.get("from") || "").trim();
  const to = String(url.searchParams.get("to") || "").trim();
  const channel = String(url.searchParams.get("channel") || "ALL").trim().toUpperCase();
  const format = String(url.searchParams.get("format") || "ALL").trim();
  const search = String(url.searchParams.get("search") || "").trim().slice(0, 80);
  if (!CHANNELS.has(channel)) return { error: "invalid_channel" };
  if (!FORMATS.has(format)) return { error: "invalid_format" };
  if (rawYear !== "ALL" && (!/^\d{4}$/.test(rawYear) || Number(rawYear) < 2000 || Number(rawYear) > 2100)) {
    return { error: "invalid_year" };
  }
  if (rawYear !== "ALL" && (from || to)) return { error: "period_parameters_conflict" };
  if ((from && !dateValid(from)) || (to && !dateValid(to))) return { error: "invalid_date" };
  if (from && to && from > to) return { error: "invalid_period" };
  return {
    year: rawYear === "ALL" ? null : Number(rawYear),
    from: rawYear === "ALL" ? (from || null) : `${rawYear}-01-01`,
    to: rawYear === "ALL" ? (to || null) : `${rawYear}-12-31`,
    channel,
    format,
    search
  };
}

async function hasWixSchema(db) {
  try {
    const result = await db.prepare(
      "SELECT COUNT(*) AS table_count FROM sqlite_master WHERE type = 'table' AND name IN ('wix_orders','wix_order_lines')"
    ).first();
    return Number(result?.table_count) === 2;
  } catch {
    return false;
  }
}

function sourceRowsSql(includeWix) {
  const quantityLine = numberSql("l.quantite");
  const marketDate = "COALESCE(NULLIF(substr(d.date, 1, 10), ''), NULLIF(substr(t.date_heure, 1, 10), ''), NULLIF(substr(t.created_at, 1, 10), ''))";
  const marketEventId = "COALESCE(NULLIF(trim(d.mission_id), ''), NULLIF(trim(l.mission_id), ''), NULLIF(trim(t.mission_id), ''))";
  const ticketEventId = "COALESCE(NULLIF(trim(d.mission_id), ''), NULLIF(trim(t.mission_id), ''))";
  const marketSku = "COALESCE(NULLIF(trim(l.sku_id), ''), CASE WHEN trim(COALESCE(l.parfum_code, '')) <> '' AND trim(COALESCE(l.format_cl, '')) <> '' THEN trim(l.parfum_code) || '_' || trim(l.format_cl) ELSE '' END)";
  const ticketQty = numberSql("COALESCE(CAST(json_extract(tr.item_json, '$.quantite') AS TEXT), CAST(json_extract(tr.item_json, '$.qty') AS TEXT), CAST(json_extract(tr.item_json, '$.quantity') AS TEXT), '0')");
  const ticketSku = "trim(COALESCE(json_extract(tr.item_json, '$.sku_id'), json_extract(tr.item_json, '$.sku'), ''))";
  const ticketCode = "trim(COALESCE(json_extract(tr.item_json, '$.parfum_code'), json_extract(tr.item_json, '$.code'), ''))";
  const ticketName = "trim(COALESCE(json_extract(tr.item_json, '$.parfum_nom'), json_extract(tr.item_json, '$.nom'), json_extract(tr.item_json, '$.name'), ''))";
  const ticketFormat = "COALESCE(NULLIF(CAST(json_extract(tr.item_json, '$.format_cl') AS TEXT), ''), '20')";
  const ticketUnit = numberSql("COALESCE(CAST(json_extract(tr.item_json, '$.prix_unitaire_ttc') AS TEXT), CAST(json_extract(tr.item_json, '$.unit_price') AS TEXT), CAST(json_extract(tr.item_json, '$.prix') AS TEXT), '0')");
  const ticketTotal = centsSql("COALESCE(NULLIF(CAST(json_extract(tr.item_json, '$.total_catalogue_ligne_ttc') AS TEXT), ''), NULLIF(CAST(json_extract(tr.item_json, '$.total_ligne_ttc') AS TEXT), ''), NULLIF(CAST(json_extract(tr.item_json, '$.total_ttc') AS TEXT), ''), NULLIF(CAST(json_extract(tr.item_json, '$.ca') AS TEXT), ''), CAST((" + ticketQty + ") * (" + ticketUnit + ") AS TEXT))");
  const boxQty = numberSql("COALESCE(CAST(json_extract(tr.item_json, '$.quantite') AS TEXT), CAST(json_extract(tr.item_json, '$.qty') AS TEXT), CAST(json_extract(tr.item_json, '$.quantity') AS TEXT), '1')");
  const boxTotal = centsSql("COALESCE(NULLIF(CAST(json_extract(tr.item_json, '$.prix_ttc') AS TEXT), ''), NULLIF(CAST(json_extract(tr.item_json, '$.total_ttc') AS TEXT), ''), CAST(" + numberSql("COALESCE(NULLIF(tr.transaction_total, ''), '0')") + " AS TEXT))");

  const ticketHeader =
    "SELECT t.transaction_id, item.value AS item_json, lower(trim(COALESCE(json_extract(item.value, '$.type'), ''))) AS item_type, " +
    marketDate + " AS business_date, " + ticketEventId + " AS event_id, COALESCE(NULLIF(trim(e.nom), ''), '') AS event_name, " +
    legacyTransactionAmountSql("t") + " AS transaction_total " +
    "FROM transactions AS t LEFT JOIN journees_vente AS d ON d.journee_id = t.journee_id " +
    "LEFT JOIN missions_vente AS e ON e.mission_id = " + ticketEventId + " " +
    "CROSS JOIN json_each(CASE WHEN json_valid(t.detail_ticket) AND json_type(t.detail_ticket) = 'array' THEN t.detail_ticket ELSE '[]' END) AS item " +
    "WHERE item.type = 'object' AND " + paidTransactionSql("t") +
    " AND NOT EXISTS (SELECT 1 FROM ventes_lignes AS existing_line WHERE existing_line.transaction_id = t.transaction_id AND " + validLineSql("existing_line") + ")";

  const ticketRows =
    "ticket_items AS (" + ticketHeader + "), " +
    "ticket_simple AS (SELECT " + ticketSku + " AS sku_id, COALESCE(NULLIF(" + ticketCode + ", ''), c.parfum_code, '') AS parfum_code, " +
    "COALESCE(NULLIF(" + ticketName + ", ''), c.parfum_nom, " + ticketSku + ") AS parfum_nom, " +
    "COALESCE(NULLIF(" + ticketFormat + ", ''), c.format_cl, '20') AS format_cl, " + ticketQty + " AS quantity, " + ticketTotal + " AS revenue_cents, tr.business_date, " +
    "'MARCHES' AS channel, tr.event_id, tr.event_name FROM ticket_items AS tr LEFT JOIN catalogue AS c ON c.sku_id = " + ticketSku +
    " WHERE tr.item_type <> 'box' AND " + ticketSku + " <> '' AND " + ticketQty + " > 0), " +
    "ticket_box_parts AS (SELECT trim(COALESCE(json_extract(part.value, '$.sku_id'), json_extract(part.value, '$.sku'), '')) AS sku_id, " +
    "COALESCE(NULLIF(trim(COALESCE(json_extract(part.value, '$.parfum_code'), json_extract(part.value, '$.code'), '')), ''), c.parfum_code, '') AS parfum_code, " +
    "COALESCE(NULLIF(trim(COALESCE(json_extract(part.value, '$.parfum_nom'), json_extract(part.value, '$.nom'), json_extract(part.value, '$.name'), '')), ''), c.parfum_nom, '') AS parfum_nom, " +
    "COALESCE(NULLIF(CAST(json_extract(part.value, '$.format_cl') AS TEXT), ''), c.format_cl, '20') AS format_cl, " +
    "(" + boxQty + ") * " + numberSql("COALESCE(CAST(json_extract(part.value, '$.quantite') AS TEXT), '1')") + " AS quantity, " +
    "CAST(ROUND(" + boxTotal + " / MAX(json_array_length(tr.item_json, '$.composition'), 1)) AS INTEGER) AS revenue_cents, " +
    "tr.business_date, 'MARCHES' AS channel, tr.event_id, tr.event_name " +
    "FROM ticket_items AS tr CROSS JOIN json_each(CASE WHEN json_type(tr.item_json, '$.composition') = 'array' THEN json_extract(tr.item_json, '$.composition') ELSE '[]' END) AS part " +
    "LEFT JOIN catalogue AS c ON c.sku_id = trim(COALESCE(json_extract(part.value, '$.sku_id'), json_extract(part.value, '$.sku'), '')) " +
    "WHERE tr.item_type = 'box' AND trim(COALESCE(json_extract(part.value, '$.sku_id'), json_extract(part.value, '$.sku'), '')) <> ''), ";

  const marketLines =
    "market_lines AS (SELECT " + marketSku + " AS sku_id, COALESCE(NULLIF(trim(l.parfum_code), ''), NULLIF(trim(c.parfum_code), ''), '') AS parfum_code, " +
    "COALESCE(NULLIF(trim(l.parfum_nom), ''), NULLIF(trim(c.parfum_nom), ''), NULLIF(trim(l.parfum_code), ''), " + marketSku + ") AS parfum_nom, " +
    "COALESCE(NULLIF(trim(l.format_cl), ''), NULLIF(trim(c.format_cl), ''), '') AS format_cl, " + quantityLine + " AS quantity, " +
    centsSql("COALESCE(NULLIF(l.total_catalogue_ligne_ttc, ''), CAST((" + quantityLine + ") * (" + numberSql("l.prix_unitaire_ttc") + ") AS TEXT), '0')") + " AS revenue_cents, " +
    marketDate + " AS business_date, 'MARCHES' AS channel, " + marketEventId + " AS event_id, COALESCE(NULLIF(trim(e.nom), ''), '') AS event_name " +
    "FROM ventes_lignes AS l JOIN transactions AS t ON t.transaction_id = l.transaction_id " +
    "LEFT JOIN journees_vente AS d ON d.journee_id = COALESCE(NULLIF(l.journee_id, ''), t.journee_id) " +
    "LEFT JOIN missions_vente AS e ON e.mission_id = " + marketEventId + " LEFT JOIN catalogue AS c ON c.sku_id = l.sku_id " +
    "WHERE " + validLineSql("l") + " AND " + paidTransactionSql("t") + " AND " + quantityLine + " > 0 AND " + marketSku + " <> ''), ";

  const professionalLines =
    "professional_lines AS (SELECT trim(l.sku_id) AS sku_id, COALESCE(c.parfum_code, '') AS parfum_code, COALESCE(c.parfum_nom, l.sku_id) AS parfum_nom, " +
    "COALESCE(c.format_cl, '') AS format_cl, " + numberSql("l.quantite") + " AS quantity, " +
    centsSql("COALESCE(NULLIF(l.total_ligne_ttc, ''), CAST((" + numberSql("l.quantite") + ") * (" + numberSql("l.prix_unitaire_ttc") + ") AS TEXT), '0')") + " AS revenue_cents, " +
    "COALESCE(NULLIF(substr(p.date_livraison_prevue, 1, 10), ''), NULLIF(substr(p.date_commande, 1, 10), ''), NULLIF(substr(p.created_at, 1, 10), '')) AS business_date, " +
    "'CAVISTES' AS channel, '' AS event_id, 'Commandes professionnelles' AS event_name " +
    "FROM commandes_pro_lignes AS l JOIN commandes_pro AS p ON p.commande_id = l.commande_id " +
    "LEFT JOIN catalogue AS c ON c.sku_id = l.sku_id WHERE trim(COALESCE(l.sku_id, '')) <> '' AND " + numberSql("l.quantite") + " > 0 AND " +
    notCancelledSql("COALESCE(NULLIF(l.statut, ''), 'validee')") + " AND " + notCancelledSql("COALESCE(NULLIF(p.statut, ''), NULLIF(p.paiement_statut, ''), 'validee')") + "), ";

  const wixLines = includeWix
    ? "wix_lines AS (SELECT l.sku_id AS sku_id, COALESCE(c.parfum_code, '') AS parfum_code, COALESCE(c.parfum_nom, NULLIF(l.product_name, ''), l.sku, '') AS parfum_nom, " +
      "COALESCE(c.format_cl, '') AS format_cl, l.quantity AS quantity, l.line_total_cents AS revenue_cents, substr(w.created_at, 1, 10) AS business_date, " +
      "'WIX' AS channel, '' AS event_id, 'Ventes internet' AS event_name FROM wix_order_lines AS l JOIN wix_orders AS w ON w.wix_order_id = l.wix_order_id " +
      "LEFT JOIN catalogue AS c ON c.sku_id = l.sku_id WHERE l.mapping_status = 'mapped' AND l.sku_id IS NOT NULL AND l.quantity > 0 " +
      "AND w.currency = 'EUR' AND w.paid_cents > w.refunded_cents AND " +
      "lower(trim(COALESCE(w.order_status, ''))) NOT IN ('canceled','cancelled','annule','annulee','annulé','annulée') AND " +
      "lower(trim(COALESCE(w.payment_status, ''))) NOT IN ('refunded','fully refunded','fully_refunded','rembourse','remboursee','remboursé','remboursée') AND " +
      "(lower(trim(COALESCE(w.payment_status, ''))) IN ('paid','partially refunded','partially_refunded','partiellement rembourse','paye','payé','payee','payée') OR (trim(COALESCE(w.payment_status, '')) = '' AND w.paid_cents > 0))), "
    : "";

  return "WITH " + marketLines + ticketRows + professionalLines + wixLines +
    "product_rows AS (SELECT * FROM market_lines UNION ALL SELECT * FROM ticket_simple UNION ALL SELECT * FROM ticket_box_parts " +
    "UNION ALL SELECT * FROM professional_lines " + (includeWix ? "UNION ALL SELECT * FROM wix_lines " : "") + ") ";
}

function filterSql(filters, { exactSku = null, exactFormat = null, detail = false } = {}) {
  const clauses = ["trim(COALESCE(sku_id, '')) <> ''", "quantity > 0"];
  const bindings = [];
  if (filters.year) { clauses.push("substr(COALESCE(business_date, ''), 1, 4) = ?"); bindings.push(String(filters.year)); }
  if (filters.from) { clauses.push("COALESCE(business_date, '') >= ?"); bindings.push(filters.from); }
  if (filters.to) { clauses.push("COALESCE(business_date, '') <= ?"); bindings.push(filters.to); }
  if (filters.channel !== "ALL") { clauses.push("channel = ?"); bindings.push(filters.channel); }
  if (filters.format !== "ALL") { clauses.push("CAST(REPLACE(COALESCE(format_cl, '0'), ',', '.') AS REAL) = ?"); bindings.push(Number(filters.format)); }
  if (filters.search && !detail) {
    clauses.push("(parfum_code COLLATE NOCASE LIKE ? ESCAPE char(92) OR parfum_nom COLLATE NOCASE LIKE ? ESCAPE char(92) OR sku_id COLLATE NOCASE LIKE ? ESCAPE char(92))");
    const escaped = filters.search.replace(/[\\%_]/g, "\\$&");
    bindings.push(`%${escaped}%`, `%${escaped}%`, `%${escaped}%`);
  }
  if (exactSku !== null) { clauses.push("sku_id = ?"); bindings.push(exactSku); }
  if (exactFormat !== null) { clauses.push("CAST(REPLACE(COALESCE(format_cl, '0'), ',', '.') AS REAL) = ?"); bindings.push(exactFormat); }
  return { sql: clauses.join(" AND "), bindings };
}

function isAdmin(user) { return user?.role === "admin"; }

export async function readProductStats(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (!isAdmin(authUser)) return json({ ok: false, error: "admin_required" }, 403);
  const filters = readFilters(url);
  if (filters.error) return json({ ok: false, error: filters.error }, 400);
  const includeWix = await hasWixSchema(env.DB);
  const source = sourceRowsSql(includeWix);
  const filtered = filterSql(filters);
  const yearsFilter = { ...filters, year: null, from: null, to: null, channel: "ALL", format: "ALL", search: "" };
  const years = filterSql(yearsFilter);
  try {
    const [products, rollup, yearsResult] = await Promise.all([
      env.DB.prepare(source +
        "SELECT sku_id, COALESCE(parfum_code, '') AS parfum_code, COALESCE(parfum_nom, sku_id) AS parfum_nom, " +
        "COALESCE(format_cl, '') AS format_cl, SUM(quantity) AS quantite, SUM(revenue_cents) AS ca_cents " +
        "FROM product_rows WHERE " + filtered.sql + " GROUP BY sku_id, parfum_code, parfum_nom, format_cl " +
        "ORDER BY quantite DESC, ca_cents DESC, parfum_nom COLLATE NOCASE, sku_id COLLATE NOCASE LIMIT 500"
      ).bind(...filtered.bindings).all(),
      env.DB.prepare(source + "SELECT COALESCE(format_cl, '') AS format_cl, COUNT(DISTINCT sku_id) AS reference_count, " +
        "SUM(quantity) AS quantite, SUM(revenue_cents) AS ca_cents FROM product_rows WHERE " + filtered.sql +
        " GROUP BY COALESCE(format_cl, '') ORDER BY CAST(REPLACE(COALESCE(format_cl, '0'), ',', '.') AS REAL) DESC")
        .bind(...filtered.bindings).all(),
      env.DB.prepare(source + "SELECT DISTINCT substr(business_date, 1, 4) AS year FROM product_rows WHERE " + years.sql +
        " AND length(substr(COALESCE(business_date, ''), 1, 4)) = 4 ORDER BY year DESC LIMIT 50").bind(...years.bindings).all()
    ]);
    const rows = (products.results || []).map((row) => ({
      sku_id: row.sku_id,
      parfum_code: row.parfum_code,
      parfum_nom: row.parfum_nom,
      format_cl: row.format_cl,
      quantite: Number(row.quantite) || 0,
      ca_cents: Number(row.ca_cents) || 0
    }));
    const formatRows = (rollup.results || []).map((row) => ({
      format_cl: String(row.format_cl || ""),
      quantite: Number(row.quantite) || 0,
      ca_cents: Number(row.ca_cents) || 0,
      reference_count: Number(row.reference_count) || 0
    }));
    const referenceCount = formatRows.reduce((sum, row) => sum + row.reference_count, 0);
    return json({
      ok: true,
      source: "d1_aggregate",
      period: { from: filters.from, to: filters.to, year: filters.year },
      filters: { channel: filters.channel, format: filters.format, search: filters.search },
      wix_available: includeWix,
      summary: {
        quantite: formatRows.reduce((sum, row) => sum + row.quantite, 0),
        ca_cents: formatRows.reduce((sum, row) => sum + row.ca_cents, 0),
        reference_count: referenceCount,
        products_truncated: rows.length === 500,
        formats: formatRows
      },
      years: (yearsResult.results || []).map((row) => String(row.year || "")).filter((year) => /^\d{4}$/.test(year)),
      products: rows
    });
  } catch {
    return json({ ok: false, error: "product_stats_unavailable" }, 503);
  }
}

export async function readProductStatsDetails(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (!isAdmin(authUser)) return json({ ok: false, error: "admin_required" }, 403);
  const filters = readFilters(url);
  if (filters.error) return json({ ok: false, error: filters.error }, 400);
  const sku = String(url.searchParams.get("sku") || "").trim();
  const rawFormat = String(url.searchParams.get("sku_format") || "").trim();
  const format = Number(rawFormat.replace(",", "."));
  if (!sku || sku.length > 150 || !rawFormat || !Number.isFinite(format) || format < 0 || format > 1000) {
    return json({ ok: false, error: "invalid_product" }, 400);
  }
  const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, Math.min(10000, Number(url.searchParams.get("offset")) || 0));
  const includeWix = await hasWixSchema(env.DB);
  const source = sourceRowsSql(includeWix);
  const filtered = filterSql(filters, { exactSku: sku, exactFormat: format, detail: true });
  try {
    const [summary, rows] = await Promise.all([
      env.DB.prepare(source + "SELECT COUNT(*) AS group_count, COALESCE(SUM(quantity), 0) AS quantity, COALESCE(SUM(revenue_cents), 0) AS revenue_cents FROM (" +
        "SELECT business_date, channel, event_id, SUM(quantity) AS quantity, SUM(revenue_cents) AS revenue_cents FROM product_rows WHERE " + filtered.sql +
        " GROUP BY business_date, channel, event_id)").bind(...filtered.bindings).first(),
      env.DB.prepare(source + "SELECT business_date AS date, channel, event_id, COALESCE(NULLIF(event_name, ''), '') AS event_name, " +
        "SUM(quantity) AS quantite, SUM(revenue_cents) AS ca_cents FROM product_rows WHERE " + filtered.sql +
        " GROUP BY business_date, channel, event_id, event_name ORDER BY business_date DESC, channel, event_name COLLATE NOCASE LIMIT ? OFFSET ?")
        .bind(...filtered.bindings, limit + 1, offset).all()
    ]);
    const resultRows = rows.results || [];
    const hasMore = resultRows.length > limit;
    return json({
      ok: true,
      source: "d1_aggregate",
      product: { sku_id: sku, format_cl: rawFormat },
      period: { from: filters.from, to: filters.to, year: filters.year },
      filters: { channel: filters.channel, format: filters.format },
      summary: {
        groupes: Number(summary?.group_count) || 0,
        quantite: Number(summary?.quantity) || 0,
        ca_cents: Number(summary?.revenue_cents) || 0
      },
      rows: resultRows.slice(0, limit).map((row) => ({
        date: row.date || "",
        channel: row.channel,
        event_id: row.event_id || "",
        event_name: row.event_name || "",
        quantite: Number(row.quantite) || 0,
        ca_cents: Number(row.ca_cents) || 0
      })),
      page: { limit, offset, has_more: hasMore, next_offset: hasMore ? offset + limit : null },
      wix_available: includeWix
    });
  } catch {
    return json({ ok: false, error: "product_stats_details_unavailable" }, 503);
  }
}
