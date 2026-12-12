const INVALID_STATUSES =
  "'annule','annulee','annulé','annulée','refuse','refusee','refusé','refusée','rembourse','remboursee','remboursé','remboursée'";

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }
  });
}

export function centsSql(expression) {
  return "ROUND(CAST(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(" + expression +
    ", ''), '0')), ' ', ''), ',', '.') AS REAL) * 100)";
}

export function notCancelledSql(expression) {
  return "lower(trim(COALESCE(" + expression + ", ''))) NOT IN (" + INVALID_STATUSES + ")";
}

export function paidTransactionSql(alias) {
  const status = "lower(trim(COALESCE(" + alias + ".statut, '')))";
  const payment = "lower(trim(COALESCE(" + alias + ".paiement_statut, '')))";
  const excluded = "'paiement_en_attente','sumup_lance','partiellement_paye','en_attente','attente'," +
    "'annule','annulee','annulé','annulée','refuse','refusee','refusé','refusée'," +
    "'rembourse','remboursee','remboursé','remboursée'";
  const valid = "'validee','valide','validée','validé','cloture','cloturee','clôture','clôturée'";
  const paid = "'paye','payee','payé','payée'";
  const splitCents = "(" + centsSql(alias + ".montant_esp") + " + " +
    centsSql(alias + ".montant_cb") + " + " + centsSql(alias + ".montant_chq") + ")";
  const totalCents = centsSql("COALESCE(NULLIF(" + alias + ".total_encaisse_ttc, ''), " +
    "NULLIF(" + alias + ".total_catalogue_ttc, ''), '0')");
  return status + " NOT IN (" + excluded + ") AND " +
    payment + " NOT IN (" + excluded + ") AND (" +
    status + " IN (" + valid + ") OR " + payment + " IN (" + paid + ")) AND NOT (" +
    "upper(trim(COALESCE(" + alias + ".mode_paiement, ''))) = 'MIXTE' AND " +
    splitCents + " > 0 AND " + splitCents + " < " + totalCents + ")";
}

export function validLineSql(alias) {
  return notCancelledSql("COALESCE(NULLIF(" + alias + ".statut, ''), 'validee')");
}

const PRO_PAID_STATUSES = "'paye','payee','payé','payée','paid','completed','complete'";
const WIX_PAID_STATUSES = "'paid','partially refunded','partially_refunded','partiellement rembourse','paye','payé','payee','payée','completed','complete'";
const WIX_CANCELLED_STATUSES = "'canceled','cancelled','annule','annulee','annulé','annulée','rejected','refused','refuse','refusé'";

function professionalBusinessDate(alias) {
  return "COALESCE(NULLIF(substr(" + alias + ".date_livraison_prevue, 1, 10), ''), " +
    "NULLIF(substr(" + alias + ".date_commande, 1, 10), ''), " +
    "NULLIF(substr(" + alias + ".created_at, 1, 10), ''))";
}

function paidProfessionalOrderSql(alias) {
  const status = "lower(trim(COALESCE(NULLIF(" + alias + ".paiement_statut, ''), " +
    "NULLIF(" + alias + ".statut, ''), '')))";
  const orderStatus = "lower(trim(COALESCE(" + alias + ".statut, '')))";
  return status + " IN (" + PRO_PAID_STATUSES + ") AND " + orderStatus +
    " NOT IN ('annule','annulee','annulé','annulée','refuse','refusee','refusé','refusée')";
}

function paidWixOrderSql(alias) {
  const payment = "lower(trim(COALESCE(" + alias + ".payment_status, '')))";
  const orderStatus = "lower(trim(COALESCE(" + alias + ".order_status, '')))";
  return alias + ".currency = 'EUR' AND " + alias + ".paid_cents > " + alias + ".refunded_cents AND " +
    orderStatus + " NOT IN (" + WIX_CANCELLED_STATUSES + ") AND " +
    "(" + payment + " IN (" + WIX_PAID_STATUSES + ") OR (trim(COALESCE(" + alias +
    ".payment_status, '')) = '' AND " + alias + ".paid_cents > 0))";
}

async function hasWixSchema(db) {
  try {
    const result = await db.prepare(
      "SELECT COUNT(*) AS table_count FROM sqlite_master WHERE type = 'table' AND name = 'wix_orders'"
    ).first();
    return Number(result?.table_count) === 1;
  } catch {
    return false;
  }
}

async function readWixAnnualSummary(db, year) {
  if (!await hasWixSchema(db)) return { available: false, status: "schema_missing", revenue_cents: 0, order_count: 0 };
  try {
    const row = await db.prepare(
      "SELECT COUNT(*) AS order_count, COALESCE(SUM(w.paid_cents - w.refunded_cents), 0) AS revenue_cents " +
      "FROM wix_orders AS w WHERE substr(w.created_at, 1, 4) = ? AND " + paidWixOrderSql("w")
    ).bind(year).first();
    return {
      available: true,
      status: "ready",
      revenue_cents: Number(row?.revenue_cents) || 0,
      order_count: Number(row?.order_count) || 0
    };
  } catch {
    return { available: false, status: "unavailable", revenue_cents: 0, order_count: 0 };
  }
}

async function readWixMonthlySummary(db, year) {
  if (!await hasWixSchema(db)) return { available: false, status: "schema_missing", months: [] };
  try {
    const result = await db.prepare(
      "SELECT CAST(substr(w.created_at, 6, 2) AS INTEGER) AS month, COUNT(*) AS order_count, " +
      "COALESCE(SUM(w.paid_cents - w.refunded_cents), 0) AS revenue_cents FROM wix_orders AS w " +
      "WHERE substr(w.created_at, 1, 4) = ? AND " + paidWixOrderSql("w") +
      " GROUP BY CAST(substr(w.created_at, 6, 2) AS INTEGER)"
    ).bind(year).all();
    return { available: true, status: "ready", months: result.results || [] };
  } catch {
    return { available: false, status: "unavailable", months: [] };
  }
}

function currentParisYear() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric"
  }).format(new Date());
}

export async function readDashboardSummary(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (authUser?.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);

  const rawYear = String(url.searchParams.get("year") || currentParisYear()).trim();
  if (!/^\d{4}$/.test(rawYear) || Number(rawYear) < 2000 || Number(rawYear) > 2100) {
    return json({ ok: false, error: "invalid_year" }, 400);
  }

  const year = rawYear;
  const txYear = "COALESCE(NULLIF(substr(d.date, 1, 4), ''), NULLIF(substr(t.date_heure, 1, 4), ''))";
  const feeYear = "COALESCE(NULLIF(substr(d.date, 1, 4), ''), NULLIF(substr(f.date, 1, 4), ''))";
  const movementYear = "COALESCE(NULLIF(substr(d.date, 1, 4), ''), NULLIF(substr(m.date_heure, 1, 4), ''))";
  const salesAmount = centsSql("COALESCE(NULLIF(t.total_encaisse_ttc, ''), NULLIF(t.total_catalogue_ttc, ''), '0')");
  const feeAmount = centsSql("f.montant_ttc");
  const proDate = professionalBusinessDate("p");
  const proAmount = centsSql("p.montant_total_ttc");

  try {
    const [sales, fees, missions, preparations, closedDays, products, professionalSales] = await Promise.all([
      env.DB.prepare(
        "SELECT COUNT(*) AS transaction_count, COALESCE(SUM(" + salesAmount + "), 0) AS revenue_cents " +
        "FROM transactions AS t LEFT JOIN journees_vente AS d ON d.journee_id = t.journee_id " +
        "WHERE " + txYear + " = ? AND " + paidTransactionSql("t")
      ).bind(year).first(),
      env.DB.prepare(
        "SELECT COUNT(*) AS fee_count, COALESCE(SUM(" + feeAmount + "), 0) AS expenses_cents " +
        "FROM frais AS f LEFT JOIN journees_vente AS d ON d.journee_id = f.journee_id " +
        "WHERE " + feeYear + " = ? AND " +
        notCancelledSql("COALESCE(NULLIF(f.statut, ''), 'validee')")
      ).bind(year).first(),
      env.DB.prepare(
        "SELECT COUNT(*) AS mission_count FROM missions_stock AS s WHERE " +
        notCancelledSql("COALESCE(NULLIF(s.statut, ''), 'validee')") +
        " AND ((NULLIF(s.date_debut, '') IS NOT NULL AND NULLIF(s.date_fin, '') IS NOT NULL " +
        "AND CAST(substr(s.date_debut, 1, 4) AS INTEGER) <= ? AND " +
        "CAST(substr(s.date_fin, 1, 4) AS INTEGER) >= ?) " +
        "OR (NULLIF(s.date_debut, '') IS NOT NULL AND NULLIF(s.date_fin, '') IS NULL " +
        "AND CAST(substr(s.date_debut, 1, 4) AS INTEGER) = ?) " +
        "OR (NULLIF(s.date_debut, '') IS NULL AND NULLIF(s.date_fin, '') IS NOT NULL " +
        "AND CAST(substr(s.date_fin, 1, 4) AS INTEGER) = ?))"
      ).bind(Number(year), Number(year), Number(year), Number(year)).first(),
      env.DB.prepare(
        "SELECT COALESCE(SUM(CAST(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(m.quantite, ''), '0')), ' ', ''), ',', '.') AS REAL)), 0) " +
        "AS stock_prepared_quantity FROM mouvements_stock AS m " +
        "LEFT JOIN journees_vente AS d ON d.journee_id = m.journee_id " +
        "WHERE " + movementYear + " = ? AND " +
        notCancelledSql("COALESCE(NULLIF(m.statut, ''), 'validee')") +
        " AND (lower(trim(COALESCE(m.type_mouvement, ''))) IN " +
        "('preparation','preparation_initiale','stock_initial','preparation_stock') " +
        "OR lower(trim(COALESCE(m.type_mouvement, ''))) LIKE '%preparation%')"
      ).bind(year).first(),
      env.DB.prepare(
        "SELECT COUNT(*) AS closed_days_count FROM journees_vente AS d " +
        "WHERE substr(COALESCE(d.date, ''), 1, 4) = ? AND " +
        "lower(trim(COALESCE(d.statut, ''))) IN " +
        "('cloture','cloturee','clôture','clôturée','cloturé','cloturee','clôturé','clôturée'," +
        "'termine','terminee','terminé','terminée')"
      ).bind(year).first(),
      env.DB.prepare(
        "WITH transaction_years AS (" +
        " SELECT t.transaction_id, " + txYear + " AS business_year " +
        " FROM transactions AS t LEFT JOIN journees_vente AS d ON d.journee_id = t.journee_id " +
        " WHERE " + txYear + " = ? AND " + paidTransactionSql("t") +
        "), line_refs AS (" +
        " SELECT DISTINCT COALESCE(NULLIF(trim(l.sku_id), ''), " +
        " CASE WHEN trim(COALESCE(l.parfum_code, '')) <> '' AND " +
        " trim(COALESCE(l.format_cl, '')) <> '' THEN trim(l.parfum_code) || '_' || " +
        " trim(l.format_cl) ELSE '' END) AS sku " +
        " FROM ventes_lignes AS l " +
        " LEFT JOIN journees_vente AS ld ON ld.journee_id = l.journee_id " +
        " LEFT JOIN transaction_years AS ty ON ty.transaction_id = l.transaction_id " +
        " WHERE COALESCE(NULLIF(substr(ld.date, 1, 4), ''), ty.business_year) = ? " +
        " AND " + validLineSql("l") +
        " AND CAST(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(l.quantite, ''), '0')), ' ', ''), ',', '.') AS REAL) > 0" +
        "), ticket_rows AS (" +
        " SELECT t.transaction_id, item.value AS item_json, " +
        " json_extract(item.value, '$.type') AS item_type, json_extract(item.value, '$.sku_id') AS sku " +
        " FROM transaction_years AS ty JOIN transactions AS t ON t.transaction_id = ty.transaction_id " +
        " CROSS JOIN json_each(CASE WHEN json_valid(t.detail_ticket) AND " +
        " json_type(t.detail_ticket) = 'array' THEN t.detail_ticket ELSE '[]' END) AS item " +
        " WHERE item.type = 'object' AND NOT EXISTS (SELECT 1 FROM ventes_lignes AS l WHERE l.transaction_id = t.transaction_id " +
        " AND " + validLineSql("l") + ")" +
        "), ticket_refs AS (" +
        " SELECT sku FROM ticket_rows WHERE item_type = 'bottle' AND trim(COALESCE(sku, '')) <> '' " +
        " UNION SELECT json_extract(composition.value, '$.sku_id') AS sku FROM ticket_rows AS tr " +
        " CROSS JOIN json_each(CASE WHEN json_valid(tr.item_json) AND " +
        " json_type(tr.item_json, '$.composition') = 'array' " +
        " THEN json_extract(tr.item_json, '$.composition') ELSE '[]' END) AS composition " +
        " WHERE tr.item_type = 'box' AND trim(COALESCE(json_extract(composition.value, '$.sku_id'), '')) <> '' " +
        " UNION SELECT sku FROM ticket_rows WHERE (item_type IS NULL OR item_type NOT IN ('bottle','box')) " +
        " AND trim(COALESCE(sku, '')) <> ''" +
        ") SELECT COUNT(DISTINCT sku) AS product_reference_count FROM (" +
        " SELECT sku FROM line_refs WHERE trim(COALESCE(sku, '')) <> '' " +
        " UNION SELECT sku FROM ticket_refs WHERE trim(COALESCE(sku, '')) <> ''" +
        ")"
      ).bind(year, year).first(),
      env.DB.prepare(
        "SELECT COUNT(*) AS order_count, COALESCE(SUM(" + proAmount + "), 0) AS revenue_cents " +
        "FROM commandes_pro AS p WHERE substr(" + proDate + ", 1, 4) = ? AND " + paidProfessionalOrderSql("p")
      ).bind(year).first()
    ]);

    const marketRevenueCents = Number(sales?.revenue_cents) || 0;
    const professionalRevenueCents = Number(professionalSales?.revenue_cents) || 0;
    const wix = await readWixAnnualSummary(env.DB, year);
    const wixRevenueCents = wix.available ? wix.revenue_cents : 0;
    const revenueCents = marketRevenueCents + professionalRevenueCents + wixRevenueCents;
    const expensesCents = Number(fees?.expenses_cents) || 0;
    return json({
      ok: true,
      source: "d1_aggregate",
      year: Number(year),
      summary: {
        ca_total_ttc: revenueCents / 100,
        ca_par_canal_cents: {
          MARCHES: marketRevenueCents,
          CAVISTES: professionalRevenueCents,
          WIX: wixRevenueCents
        },
        commandes_par_canal: {
          MARCHES: Number(sales?.transaction_count) || 0,
          CAVISTES: Number(professionalSales?.order_count) || 0,
          WIX: wix.available ? wix.order_count : 0
        },
        wix_available: wix.available,
        wix_status: wix.status,
        frais_total_ttc: expensesCents / 100,
        tickets: Number(sales?.transaction_count) || 0,
        frais_count: Number(fees?.fee_count) || 0,
        product_references: Number(products?.product_reference_count) || 0,
        missions_stock_count: Number(missions?.mission_count) || 0,
        stock_prepare: Number(preparations?.stock_prepared_quantity) || 0,
        journees_cloturees: Number(closedDays?.closed_days_count) || 0
      }
    });
  } catch {
    return json({ ok: false, error: "dashboard_summary_unavailable" }, 503);
  }
}


export async function readDashboardDetails(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (authUser?.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);

  const rawYear = String(url.searchParams.get("year") || currentParisYear()).trim();
  if (!/^\d{4}$/.test(rawYear) || Number(rawYear) < 2000 || Number(rawYear) > 2100) {
    return json({ ok: false, error: "invalid_year" }, 400);
  }

  const year = rawYear;
  const txYear = "COALESCE(NULLIF(substr(d.date, 1, 4), ''), NULLIF(substr(t.date_heure, 1, 4), ''))";
  const txDate = "COALESCE(NULLIF(d.date, ''), NULLIF(t.date_heure, ''))";
  const feeYear = "COALESCE(NULLIF(substr(d.date, 1, 4), ''), NULLIF(substr(f.date, 1, 4), ''))";
  const feeDate = "COALESCE(NULLIF(d.date, ''), NULLIF(f.date, ''))";
  const revenue = centsSql("COALESCE(NULLIF(t.total_encaisse_ttc, ''), NULLIF(t.total_catalogue_ttc, ''), '0')");
  const fee = centsSql("f.montant_ttc");
  const proDate = professionalBusinessDate("p");
  const proRevenue = centsSql("p.montant_total_ttc");
  const quantity = "CAST(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(l.quantite, ''), '0')), ' ', ''), ',', '.') AS REAL)";
  const itemQuantity = "CAST(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(CAST(json_extract(item.value, '$.quantity') AS TEXT), ''), NULLIF(CAST(json_extract(item.value, '$.quantite') AS TEXT), ''), '1')), ' ', ''), ',', '.') AS REAL)";
  const legacyItemQuantity = itemQuantity.replaceAll("item.value", "item.item_json");
  const partQuantity = "CAST(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(CAST(json_extract(part.value, '$.quantity') AS TEXT), ''), NULLIF(CAST(json_extract(part.value, '$.quantite') AS TEXT), ''), '1')), ' ', ''), ',', '.') AS REAL)";

  const monthlySalesSql =
    "SELECT CAST(substr(" + txDate + ", 6, 2) AS INTEGER) AS month, COUNT(*) AS ticket_count, " +
    "COALESCE(SUM(" + revenue + "), 0) AS revenue_cents " +
    "FROM transactions AS t LEFT JOIN journees_vente AS d ON d.journee_id = t.journee_id " +
    "WHERE " + txYear + " = ? AND " + paidTransactionSql("t") +
    " GROUP BY CAST(substr(" + txDate + ", 6, 2) AS INTEGER)";
  const monthlyFeesSql =
    "SELECT CAST(substr(" + feeDate + ", 6, 2) AS INTEGER) AS month, COUNT(*) AS fee_count, " +
    "COALESCE(SUM(" + fee + "), 0) AS expenses_cents " +
    "FROM frais AS f LEFT JOIN journees_vente AS d ON d.journee_id = f.journee_id " +
    "WHERE " + feeYear + " = ? AND " +
    notCancelledSql("COALESCE(NULLIF(f.statut, ''), 'validee')") +
    " GROUP BY CAST(substr(" + feeDate + ", 6, 2) AS INTEGER)";
  const monthlyProfessionalSql =
    "SELECT CAST(substr(" + proDate + ", 6, 2) AS INTEGER) AS month, COUNT(*) AS order_count, " +
    "COALESCE(SUM(" + proRevenue + "), 0) AS revenue_cents FROM commandes_pro AS p " +
    "WHERE substr(" + proDate + ", 1, 4) = ? AND " + paidProfessionalOrderSql("p") +
    " GROUP BY CAST(substr(" + proDate + ", 6, 2) AS INTEGER)";
  const daySql =
    "WITH day_sales AS (" +
    " SELECT t.journee_id, COUNT(*) AS ticket_count, COALESCE(SUM(" + revenue + "), 0) AS revenue_cents " +
    " FROM transactions AS t LEFT JOIN journees_vente AS d ON d.journee_id = t.journee_id " +
    " WHERE " + txYear + " = ? AND " + paidTransactionSql("t") +
    " GROUP BY t.journee_id" +
    "), day_fees AS (" +
    " SELECT f.journee_id, COUNT(*) AS fee_count, COALESCE(SUM(" + fee + "), 0) AS expenses_cents " +
    " FROM frais AS f LEFT JOIN journees_vente AS d ON d.journee_id = f.journee_id " +
    " WHERE " + feeYear + " = ? AND " +
    notCancelledSql("COALESCE(NULLIF(f.statut, ''), 'validee')") +
    " GROUP BY f.journee_id" +
    ") SELECT d.journee_id, COALESCE(d.date, '') AS date, COALESCE(d.jour_label, '') AS jour_label, " +
    "COALESCE(d.mission_id, '') AS mission_id, COALESCE(NULLIF(e.nom, ''), NULLIF(d.mission_id, ''), 'Sans évènement') AS event_name, " +
    "COALESCE(s.ticket_count, 0) AS ticket_count, COALESCE(s.revenue_cents, 0) AS revenue_cents, " +
    "COALESCE(f.fee_count, 0) AS fee_count, COALESCE(f.expenses_cents, 0) AS expenses_cents " +
    "FROM journees_vente AS d LEFT JOIN missions_vente AS e ON e.mission_id = d.mission_id " +
    "LEFT JOIN day_sales AS s ON s.journee_id = d.journee_id " +
    "LEFT JOIN day_fees AS f ON f.journee_id = d.journee_id " +
    "WHERE substr(COALESCE(d.date, ''), 1, 4) = ? " +
    "ORDER BY d.date DESC, d.jour_label COLLATE NOCASE LIMIT 400";

  const productSql =
    "WITH transaction_years AS (" +
    " SELECT t.transaction_id, " + txYear + " AS business_year " +
    " FROM transactions AS t LEFT JOIN journees_vente AS d ON d.journee_id = t.journee_id " +
    " WHERE " + txYear + " = ? AND " + paidTransactionSql("t") +
    "), line_products AS (" +
    " SELECT COALESCE(NULLIF(trim(l.sku_id), ''), CASE WHEN trim(COALESCE(l.parfum_code, '')) <> '' " +
    " AND trim(COALESCE(l.format_cl, '')) <> '' THEN trim(l.parfum_code) || '_' || trim(l.format_cl) ELSE '' END) AS sku_id, " +
    " COALESCE(NULLIF(trim(l.parfum_nom), ''), NULLIF(trim(l.parfum_code), ''), trim(l.sku_id), '') AS parfum_nom, " +
    " COALESCE(trim(l.format_cl), '') AS format_cl, " + quantity + " AS quantite " +
    " FROM transaction_years AS ty JOIN ventes_lignes AS l ON l.transaction_id = ty.transaction_id " +
    " LEFT JOIN journees_vente AS ld ON ld.journee_id = l.journee_id " +
    " WHERE COALESCE(NULLIF(substr(ld.date, 1, 4), ''), ty.business_year) = ? AND " +
    validLineSql("l") + " AND " + quantity + " > 0" +
    "), legacy_transactions AS (" +
    " SELECT t.transaction_id, t.detail_ticket FROM transaction_years AS ty " +
    " JOIN transactions AS t ON t.transaction_id = ty.transaction_id " +
    " WHERE NOT EXISTS (SELECT 1 FROM ventes_lignes AS l WHERE l.transaction_id = t.transaction_id " +
    " AND " + validLineSql("l") + ")" +
    "), legacy_items AS (" +
    " SELECT item.value AS item_json, json_extract(item.value, '$.type') AS item_type " +
    " FROM legacy_transactions AS t CROSS JOIN json_each(CASE " +
    " WHEN json_valid(t.detail_ticket) = 0 THEN '[]' " +
    " WHEN json_type(t.detail_ticket) = 'array' THEN t.detail_ticket " +
    " WHEN json_type(t.detail_ticket, '$.items') = 'array' THEN json_extract(t.detail_ticket, '$.items') " +
    " ELSE '[]' END) AS item WHERE item.type = 'object'" +
    "), legacy_bottles AS (" +
    " SELECT COALESCE(NULLIF(trim(json_extract(item_json, '$.sku_id')), ''), " +
    " NULLIF(trim(json_extract(item_json, '$.parfum_code')), '')) AS sku_id, " +
    " COALESCE(NULLIF(trim(json_extract(item_json, '$.parfum_nom')), ''), " +
    " NULLIF(trim(json_extract(item_json, '$.label')), ''), " +
    " NULLIF(trim(json_extract(item_json, '$.parfum_code')), ''), " +
    " NULLIF(trim(json_extract(item_json, '$.sku_id')), '')) AS parfum_nom, " +
    " CAST(json_extract(item_json, '$.format_cl') AS INTEGER) AS format_cl, " + legacyItemQuantity + " AS quantite " +
    " FROM legacy_items AS item WHERE item_type = 'bottle' OR " +
    " (item_type IS NULL AND COALESCE(NULLIF(trim(json_extract(item_json, '$.sku_id')), ''), " +
    " NULLIF(trim(json_extract(item_json, '$.parfum_code')), '')) IS NOT NULL)" +
    "), legacy_box_parts AS (" +
    " SELECT COALESCE(NULLIF(trim(json_extract(part.value, '$.sku_id')), ''), " +
    " NULLIF(trim(json_extract(part.value, '$.parfum_code')), '')) AS sku_id, " +
    " COALESCE(NULLIF(trim(json_extract(part.value, '$.parfum_nom')), ''), " +
    " NULLIF(trim(json_extract(part.value, '$.label')), ''), " +
    " NULLIF(trim(json_extract(part.value, '$.parfum_code')), ''), " +
    " NULLIF(trim(json_extract(part.value, '$.sku_id')), '')) AS parfum_nom, " +
    " CAST(json_extract(part.value, '$.format_cl') AS INTEGER) AS format_cl, " +
    legacyItemQuantity + " * " + partQuantity + " AS quantite " +
    " FROM legacy_items AS item CROSS JOIN json_each(CASE " +
    " WHEN json_type(item.item_json, '$.composition') = 'array' THEN json_extract(item.item_json, '$.composition') " +
    " ELSE '[]' END) AS part WHERE item.item_type = 'box'" +
    "), all_products AS (" +
    " SELECT * FROM line_products UNION ALL SELECT * FROM legacy_bottles UNION ALL SELECT * FROM legacy_box_parts" +
    ") SELECT sku_id, COALESCE(MAX(parfum_nom), sku_id) AS parfum_nom, COALESCE(MAX(format_cl), '') AS format_cl, " +
    "COALESCE(SUM(quantite), 0) AS quantite FROM all_products " +
    "WHERE trim(COALESCE(sku_id, '')) <> '' AND CAST(COALESCE(NULLIF(format_cl, ''), '0') AS INTEGER) IN (20, 50) " +
    "GROUP BY sku_id, format_cl ORDER BY quantite DESC, parfum_nom COLLATE NOCASE LIMIT 100";

  try {
    const [salesRows, feeRows, dayRows, productRows, professionalRows] = await Promise.all([
      env.DB.prepare(monthlySalesSql).bind(year).all(),
      env.DB.prepare(monthlyFeesSql).bind(year).all(),
      env.DB.prepare(daySql).bind(year, year, year).all(),
      env.DB.prepare(productSql).bind(year, year).all(),
      env.DB.prepare(monthlyProfessionalSql).bind(year).all()
    ]);
    const wix = await readWixMonthlySummary(env.DB, year);
    const salesByMonth = new Map((salesRows.results || []).map((row) => [Number(row.month), row]));
    const feesByMonth = new Map((feeRows.results || []).map((row) => [Number(row.month), row]));
    const professionalByMonth = new Map((professionalRows.results || []).map((row) => [Number(row.month), row]));
    const wixByMonth = new Map((wix.months || []).map((row) => [Number(row.month), row]));
    const monthly = Array.from({ length: 12 }, (_, index) => {
      const month = index + 1;
      const sale = salesByMonth.get(month) || {};
      const expense = feesByMonth.get(month) || {};
      const professional = professionalByMonth.get(month) || {};
      const internet = wixByMonth.get(month) || {};
      const marketRevenue = Number(sale.revenue_cents) || 0;
      const professionalRevenue = Number(professional.revenue_cents) || 0;
      const internetRevenue = wix.available ? Number(internet.revenue_cents) || 0 : 0;
      return {
        month,
        revenue_cents: marketRevenue,
        cavistes_revenue_cents: professionalRevenue,
        wix_revenue_cents: internetRevenue,
        total_revenue_cents: marketRevenue + professionalRevenue + internetRevenue,
        ticket_count: Number(sale.ticket_count) || 0,
        cavistes_order_count: Number(professional.order_count) || 0,
        wix_order_count: wix.available ? Number(internet.order_count) || 0 : 0,
        expenses_cents: Number(expense.expenses_cents) || 0,
        fee_count: Number(expense.fee_count) || 0
      };
    });
    const days = (dayRows.results || []).map((row) => ({
      journee_id: String(row.journee_id || ""),
      date: String(row.date || ""),
      jour_label: String(row.jour_label || ""),
      mission_id: String(row.mission_id || ""),
      event_name: String(row.event_name || "Sans évènement"),
      revenue_cents: Number(row.revenue_cents) || 0,
      ticket_count: Number(row.ticket_count) || 0,
      expenses_cents: Number(row.expenses_cents) || 0,
      fee_count: Number(row.fee_count) || 0
    }));
    const products = (productRows.results || []).map((row) => ({
      sku_id: String(row.sku_id || ""),
      parfum_nom: String(row.parfum_nom || row.sku_id || ""),
      format_cl: Number(row.format_cl) || 0,
      quantite: Number(row.quantite) || 0
    }));
    return json({
      ok: true,
      source: "d1_aggregate",
      year: Number(year),
      details: { monthly, days, products, wix_available: wix.available, wix_status: wix.status }
    });
  } catch {
    return json({ ok: false, error: "dashboard_details_unavailable" }, 503);
  }
}
