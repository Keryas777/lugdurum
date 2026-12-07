const INVALID_STATUSES =
  "'annule','annulee','annulé','annulée','refuse','refusee','refusé','refusée','rembourse','remboursee','remboursé','remboursée'";

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }
  });
}

function centsSql(expression) {
  return "ROUND(CAST(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(" + expression +
    ", ''), '0')), ' ', ''), ',', '.') AS REAL) * 100)";
}

function notCancelledSql(expression) {
  return "lower(trim(COALESCE(" + expression + ", ''))) NOT IN (" + INVALID_STATUSES + ")";
}

function paidTransactionSql(alias) {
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

function validLineSql(alias) {
  return notCancelledSql("COALESCE(NULLIF(" + alias + ".statut, ''), 'validee')");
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

  try {
    const [sales, fees, missions, preparations, closedDays, products] = await Promise.all([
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
        " WHERE NOT EXISTS (SELECT 1 FROM ventes_lignes AS l WHERE l.transaction_id = t.transaction_id " +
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
      ).bind(year, year).first()
    ]);

    const revenueCents = Number(sales?.revenue_cents) || 0;
    const expensesCents = Number(fees?.expenses_cents) || 0;
    return json({
      ok: true,
      source: "d1_aggregate",
      year: Number(year),
      summary: {
        ca_total_ttc: revenueCents / 100,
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
