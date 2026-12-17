import { legacyTransactionAmountSql } from "./transaction-amount-sql.mjs";
import { centsSql } from "./dashboard-summary.mjs";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }
  });
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function businessDateSql() {
  const value = "trim(COALESCE(d.date, ''))";
  const numeric = "(" + value + " NOT GLOB '*[^0-9.]*' AND " +
    "(length(" + value + ") - length(replace(" + value + ", '.', ''))) <= 1)";
  return "CASE " +
    "WHEN " + value + " GLOB '????-??-??*' THEN substr(" + value + ", 1, 10) " +
    "WHEN " + value + " GLOB '[0-9][0-9]/[0-9][0-9]/[0-9][0-9][0-9][0-9]' " +
      "THEN substr(" + value + ", 7, 4) || '-' || substr(" + value + ", 4, 2) || '-' || substr(" + value + ", 1, 2) " +
    "WHEN " + numeric + " AND CAST(" + value + " AS REAL) BETWEEN 1 AND 2958465 " +
      "THEN date('1899-12-30', '+' || CAST(round(CAST(" + value + " AS REAL)) AS TEXT) || ' days') " +
    "ELSE '' END";
}

function utcTimestampSql() {
  const value = "trim(COALESCE(t.date_heure, ''))";
  const shortOffset = "substr(" + value + ", -5, 1) IN ('+', '-') AND " +
    "substr(" + value + ", -4, 4) GLOB '[0-9][0-9][0-9][0-9]'";
  // SQLite accepts ISO offsets with a colon; V2 also accepted legacy ISO offsets such as +0100.
  const normalized = "CASE WHEN " + shortOffset + " THEN " +
    "substr(" + value + ", 1, length(" + value + ") - 2) || ':' || substr(" + value + ", -2) " +
    "ELSE " + value + " END";
  const hasZone = "(" + value + " GLOB '????-??-??T??:??*Z' OR " +
    "(" + value + " GLOB '????-??-??T??:??*' AND " +
      "substr(" + value + ", -6, 1) IN ('+', '-') AND " +
      "substr(" + value + ", -5, 5) GLOB '[0-9][0-9]:[0-9][0-9]') OR " +
    "(" + value + " GLOB '????-??-??T??:??*' AND " + shortOffset + "))";
  return { normalized, hasZone };
}

function lastSundaySql(year, month) {
  const end = "(" + year + " || '-" + month + "-31')";
  return "(CASE WHEN strftime('%w', " + end + ") = '0' THEN date(" + end + ") " +
    "ELSE date(" + end + ", 'weekday 0', '-7 days') END)";
}

export async function readHourlySalesStats(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (authUser?.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  const from = String(url.searchParams.get("from") || "").trim();
  const to = String(url.searchParams.get("to") || "").trim();
  const type = String(url.searchParams.get("type") || "").trim().toUpperCase();
  if ((from && !validDate(from)) || (to && !validDate(to))) return json({ ok: false, error: "invalid_date" }, 400);
  if (from && to && from > to) return json({ ok: false, error: "invalid_period" }, 400);
  if (type.length > 80 || /[^A-Z0-9_ -]/.test(type)) return json({ ok: false, error: "invalid_type" }, 400);

  const dayDate = businessDateSql();
  const timestamp = utcTimestampSql();
  const amountRaw = "trim(" + legacyTransactionAmountSql("t", { collectedOnly: true, missing: "''" }) + ")";
  const amountNumber = "replace(replace(replace(replace(replace(raw_amount, ' ', ''), char(160), ''), char(8239), ''), ',', '.'), '€', '')";
  const amountValid = "(raw_amount <> '' AND amount_number NOT GLOB '*[^0-9.]*' AND " +
    "(length(amount_number) - length(replace(amount_number, '.', ''))) <= 1 AND " +
    substrSafe("amount_number") + " AND CAST(amount_number AS REAL) >= 0)";
  const historyFields = "upper(COALESCE(source, '') || ' ' || COALESCE(payment_provider, '') || ' ' || " +
    "COALESCE(transaction_id, '') || ' ' || COALESCE(journee_id, '') || ' ' || COALESCE(day_source, ''))";
  const historyIds = "upper(COALESCE(transaction_id, '') || ' ' || COALESCE(journee_id, ''))";
  const historical = "(instr(" + historyFields + ", 'HISTOR') > 0 OR " +
    historyIds + " GLOB 'HIST_*' OR " + historyIds + " GLOB '*_HIST_*' OR " + historyIds + " GLOB '*_HIST')";
  const transactionStatus = "upper(trim(COALESCE(t.statut, '')))";
  const paymentStatus = "upper(trim(COALESCE(t.paiement_statut, '')))";
  const splitCents = "(" + centsSql("t.montant_esp") + " + " + centsSql("t.montant_cb") + " + " + centsSql("t.montant_chq") + ")";
  const collectedCents = centsSql(legacyTransactionAmountSql("t"));
  const hourlyEligible = transactionStatus + " IN ('VALIDEE', 'VALIDÉE') AND " +
    paymentStatus + " IN ('PAYE', 'PAYÉ') AND NOT (" +
    "upper(trim(COALESCE(t.mode_paiement, ''))) = 'MIXTE' AND " +
    splitCents + " > 0 AND " + splitCents + " < " + collectedCents + ")";

  const sql =
    "WITH base AS (" +
      "SELECT t.transaction_id, t.date_heure, t.source, t.payment_provider, t.total_encaisse_ttc, t.total_catalogue_ttc, " +
        "t.statut, t.paiement_statut, t.mode_paiement, t.montant_esp, t.montant_cb, t.montant_chq, " +
        amountRaw + " AS raw_amount, d.journee_id, " + dayDate + " AS business_date, " +
        "COALESCE(d.source, '') AS day_source, COALESCE(NULLIF(trim(m.type_evenement), ''), '') AS type_evenement " +
      "FROM transactions t " +
      "INNER JOIN journees_vente d ON d.journee_id = t.journee_id " +
      "LEFT JOIN missions_vente m ON m.mission_id = d.mission_id " +
      "WHERE " + hourlyEligible +
    "), bounded AS (" +
      "SELECT * FROM base WHERE business_date >= ? AND business_date <= ? AND (? = '' OR upper(trim(type_evenement)) = ?)" +
    "), normalized AS (" +
      "SELECT bounded.*, " + timestamp.normalized.replaceAll("t.date_heure", "date_heure") + " AS normalized_timestamp, " +
        "CASE WHEN " + timestamp.hasZone.replaceAll("t.date_heure", "date_heure") + " AND substr(trim(COALESCE(date_heure, '')), 11, 1) = 'T' " +
        "THEN datetime(" + timestamp.normalized.replaceAll("t.date_heure", "date_heure") + ") ELSE NULL END AS utc_at, " +
        amountNumber + " AS amount_number " +
      "FROM bounded" +
    "), season AS (" +
      "SELECT normalized.*, " +
        lastSundaySql("strftime('%Y', utc_at)", "03") + " AS dst_start_day, " +
        lastSundaySql("strftime('%Y', utc_at)", "10") + " AS dst_end_day " +
      "FROM normalized" +
    "), localized AS (" +
      "SELECT season.*, datetime(utc_at, CASE WHEN utc_at >= datetime(dst_start_day || ' 01:00:00') " +
        "AND utc_at < datetime(dst_end_day || ' 01:00:00') THEN '+2 hours' ELSE '+1 hour' END) AS paris_time " +
      "FROM season" +
    "), classified AS (" +
      "SELECT localized.*, " +
        "CASE WHEN utc_at IS NULL OR date(paris_time) <> business_date OR " + historical + " OR " +
          "NOT (" + amountValid + ") THEN 1 ELSE 0 END AS excluded, " +
        "CAST(strftime('%H', paris_time) AS INTEGER) AS paris_hour, " +
        "CAST(round(CAST(amount_number AS REAL) * 100) AS INTEGER) AS amount_cents " +
      "FROM localized" +
    ") " +
    "SELECT CASE WHEN excluded = 0 THEN paris_hour ELSE NULL END AS hour, " +
      "SUM(CASE WHEN excluded = 0 THEN amount_cents ELSE 0 END) AS cents, " +
      "SUM(CASE WHEN excluded = 0 THEN 1 ELSE 0 END) AS count, " +
      "SUM(excluded) AS excluded " +
    "FROM classified GROUP BY CASE WHEN excluded = 0 THEN paris_hour ELSE NULL END ORDER BY hour";

  const bindings = [from || "0001-01-01", to || "9999-12-31", type, type];
  try {
    const [stats, typeRows] = await Promise.all([
      env.DB.prepare(sql).bind(...bindings).all(),
      env.DB.prepare("SELECT DISTINCT trim(type_evenement) AS type_evenement, " +
        "COALESCE(NULLIF(trim(type_evenement_label), ''), trim(type_evenement)) AS label " +
        "FROM missions_vente WHERE trim(COALESCE(type_evenement, '')) <> '' " +
        "ORDER BY label COLLATE NOCASE").all()
    ]);
    const bins = Array.from({ length: 24 }, (_, hour) => ({ hour, cents: 0, count: 0 }));
    let excluded = 0;
    for (const row of stats.results || []) {
      if (row.hour === null || row.hour === undefined) {
        excluded += Number(row.excluded) || 0;
        continue;
      }
      const hour = Number(row.hour);
      if (hour < 0 || hour > 23) continue;
      bins[hour] = { hour, cents: Number(row.cents) || 0, count: Number(row.count) || 0 };
      excluded += Number(row.excluded) || 0;
    }
    const cents = bins.reduce((sum, bin) => sum + bin.cents, 0);
    const count = bins.reduce((sum, bin) => sum + bin.count, 0);
    return json({
      ok: true, source: "d1_aggregate", from: from || null, to: to || null, type: type || null,
      summary: { cents, count, excluded },
      bins,
      types: (typeRows.results || []).map((row) => ({
        type_evenement: String(row.type_evenement || "").trim().toUpperCase(),
        label: String(row.label || row.type_evenement || "").trim()
      }))
    });
  } catch {
    return json({ ok: false, error: "hourly_stats_unavailable" }, 503);
  }
}

function substrSafe(expression) {
  return "(substr(" + expression + ", 1, 1) <> '.' AND " +
    "substr(" + expression + ", -1, 1) <> '.' AND " + expression + " NOT LIKE '%..%')";
}
