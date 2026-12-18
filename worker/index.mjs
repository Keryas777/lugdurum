import { writeVenteShouldCreateStockMovementsForTransaction_, writeVenteShouldCreateStockMovementForLine_ } from "./legacy-sale-writes.mjs";
import { normalizeTableList_ } from "./legacy-sheet-values.mjs";
import { formatDateIso } from "./legacy-http-utils.mjs";
import { isValidPaidTransactionForVenteRapideGetData_, isValidClotureTransaction_ as isValidClosureTransaction, hasCompleteClotureTicketDetail_ as hasCompleteClosureTicketDetail } from "./legacy-sale-reads.mjs";
import { legacyTransactionAmountSql } from "./transaction-amount-sql.mjs";
import { normalizeSheetRows } from "./legacy-normalizers.mjs";
import { handleVosFactures } from "./vosfactures/integration.mjs";
import { readReferenceChanges } from "./reference-changes.mjs";
import { readRecettesData } from "./recettes-data.mjs";
import { MONEY_FIELDS, SOURCE_TABLES } from "./source-schema.generated.mjs";
import { handleAdminDataRequest } from "./admin-data.mjs";
import { buildHomeDataResponse_ } from "./home-data.mjs";
import { loginWithAccessKey } from "./auth.mjs";
import { verifySumupTransaction } from "./sumup.mjs";
import { handleSumupCorrelationDiagnostic } from "./sumup-diagnostic.mjs";
import { readDashboardSummary, readDashboardDetails, notCancelledSql } from "./dashboard-summary.mjs";
import { readWixSalesSummary, readWixSalesOrders, readWixProductDetails } from "./wix-sales.mjs";
import { readProductStats, readProductStatsDetails } from "./product-stats.mjs";
import { readHourlySalesStats } from "./hourly-sales-stats.mjs";
import { syncWixOrdersPage } from "./wix-sync.mjs";
import { processWixWebhookInbox, receiveWixOrderWebhook } from "./wix-webhook.mjs";
import { readWixSyncDiagnostics } from "./wix-diagnostics.mjs";
import { importWixCsvBatch, readWixCsvImportStatus } from "./wix-import.mjs";

const API_VERSION = "lugdurum-api-v3-dev.63";
const MAX_PAGE_SIZE = 500;
const MAX_SALE_BYTES = 256 * 1024;
const MAX_SALE_LINES = 100;
const MAX_FEE_BYTES = 64 * 1024;
const MAX_CLOSURE_WRITE_BYTES = 256 * 1024;
const MAX_CLOSURE_MOVEMENTS = 300;
const MAX_CLOSURE_ROWS = 2000;
const MAX_PREPARATION_BYTES = 256 * 1024;
const MAX_PREPARATION_MOVEMENTS = 300;
const MAX_PREPARATION_DAYS = 100;
const MAX_EVENT_PLAN_BYTES = 256 * 1024;
const MAX_EVENT_PLAN_DAYS = 100;
const MAX_PAYMENT_ATTEMPT_BYTES = 8 * 1024;
const MAX_SUMUP_VERIFICATIONS = 12;
const MAX_IMPORT_BATCH_BYTES = 256 * 1024;
const MAX_IMPORT_ROLLBACK_BYTES = 4 * 1024;
const MAX_IMPORT_BATCH_ROWS = 50;
const TABLE_NAMES = Object.freeze([
  "utilisateurs", "catalogue", "offres_vente", "inscriptions_evenements",
  "missions_vente", "missions_stock", "journees_vente", "mouvements_stock",
  "transactions", "ventes_lignes", "frais", "clotures_journees", "clients",
  "commandes_pro", "commandes_pro_lignes", "documents", "listes", "referentiel",
  "recettes", "recettes_ingredients", "ingredients", "cuvees",
  "cuvees_ingredients_reels", "matieres_premieres", "matieres_lots",
  "cuvees_matieres_consommees", "mouvements_matieres"
]);

const CORE_TABLE_ALIASES = Object.freeze({
  utilisateurs: "utilisateurs",
  catalogue: "catalogue",
  offresVente: "offres_vente", offres_vente: "offres_vente",
  missionsStock: "missions_stock", missions_stock: "missions_stock",
  journees: "journees_vente", journees_vente: "journees_vente",
  missions: "missions_vente", missions_vente: "missions_vente",
  transactions: "transactions",
  ventesLignes: "ventes_lignes", ventes_lignes: "ventes_lignes",
  mouvementsStock: "mouvements_stock", mouvements_stock: "mouvements_stock",
  frais: "frais",
  clotures: "clotures_journees", clotures_journees: "clotures_journees",
  inscriptions: "inscriptions_evenements", inscriptions_evenements: "inscriptions_evenements",
  clients: "clients",
  commandesPro: "commandes_pro", commandes_pro: "commandes_pro",
  commandesLignes: "commandes_pro_lignes", commandes_pro_lignes: "commandes_pro_lignes",
  documents: "documents",
  referentiels: "referentiel", referentiel: "referentiel",
  recettes: "recettes",
  recettesIngredients: "recettes_ingredients", recettes_ingredients: "recettes_ingredients",
  ingredients: "ingredients",
  cuvees: "cuvees",
  cuveesIngredientsReels: "cuvees_ingredients_reels", cuvees_ingredients_reels: "cuvees_ingredients_reels",
  matieresPremieres: "matieres_premieres", matieres_premieres: "matieres_premieres",
  matieresLots: "matieres_lots", matieres_lots: "matieres_lots",
  cuveesMatieresConsommees: "cuvees_matieres_consommees", cuvees_matieres_consommees: "cuvees_matieres_consommees",
  mouvementsMatieres: "mouvements_matieres", mouvements_matieres: "mouvements_matieres",
  listes: "listes"
});

const SELLER_READ_TABLES = new Set([
  "utilisateurs", "listes", "catalogue", "offres_vente", "missions_vente", "missions_stock", "journees_vente",
  "transactions", "ventes_lignes", "mouvements_stock", "frais", "clotures_journees"
]);
const NUMERIC_COLUMNS = new Set([
  "format_cl", "quantite", "quantite_bouteilles", "quantite_deposee", "quantite_vendue",
  "quantite_reprise", "quantite_facturee", "prix_ttc", "prix_ht", "prix_unitaire_ttc",
  "prix_unitaire_ht", "prix_vente_50_ttc", "prix_vente_20_ttc", "cout_revient",
  "cout_unitaire", "cout_unitaire_estime", "cout_unitaire_snapshot", "cout_total",
  "cout_total_reel", "cout_total_impute", "cout_ingredients_specifiques", "cout_matieres_globales",
  "cout_unitaire_50_estime", "cout_unitaire_20_estime", "marge_brute_ligne",
  "marge_brute_50_estimee", "marge_brute_20_estimee", "total_catalogue_ttc",
  "total_catalogue_ht", "total_encaisse_ttc", "total_catalogue_ligne_ttc",
  "total_catalogue_ligne_ht", "total_ligne_ttc", "total_ligne_ht", "total_total_ttc",
  "montant", "montant_ttc", "montant_ht", "montant_tva", "montant_esp", "montant_cb",
  "montant_chq", "remise_totale", "remise_habituelle", "taux_tva", "total_tva",
  "prix_emplacement", "total_frais_ttc", "ca_total_ttc", "stock_initial_total",
  "stock_vendu_total", "stock_theorique_total", "stock_compte_total", "stock_ecart_total",
  "journees_count", "total_bouteilles_preparees", "total_50cl_prepare", "total_20cl_prepare",
  "parfums_prepare_count", "nb_transactions", "especes_comptees", "cb_sumup", "autre_paiement",
  "total_reel", "total_tickets_calcule", "ecart", "quantite_par_litre_rhum", "volume_reference_l",
  "sucre_cible_g_l", "dilution_cible_pct", "volume_final_cible_l", "temps_maceration_jours",
  "annee_reference", "annee_production", "volume_rhum_l", "volume_final_estime_l",
  "volume_final_reel_l", "dilution_pct_estimee", "dilution_pct_reelle", "pertes_l",
  "nombre_bouteilles_50", "nombre_bouteilles_20", "nombre_bouteilles_total", "quantite_prevue",
  "quantite_reelle", "quantite_initiale", "quantite_restante", "quantite_consommee",
  "ordre_affichage", "ordre", "version"
]);
const BOOLEAN_COLUMNS = new Set([
  "actif", "vendable_seul", "composable_coffret", "dossier_envoye", "acceptation",
  "table_fournie", "barnum_fourni", "chaises_fournies", "eclairage_fourni", "electricite_fournie",
  "stock_prepare", "obligatoire"
]);

function normalizedDatabaseValue(column, value) {
  if (value === null || value === undefined) return value;
  if (BOOLEAN_COLUMNS.has(column)) return truthyDatabaseValue(value);
  if (NUMERIC_COLUMNS.has(column) && String(value).trim() !== "") {
    const number = Number(String(value).trim().replace(/\s/g, "").replace(",", "."));
    if (Number.isFinite(number)) return number;
  }
  return value;
}

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", ...headers }
});

function allowedOrigins(env) {
  return String(env.CORS_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function isAllowedOrigin(origin, env) {
  const configured = allowedOrigins(env);
  if (configured.includes(origin)) return true;

  let parsedOrigin;
  try { parsedOrigin = new URL(origin); }
  catch { return false; }
  if (parsedOrigin.protocol !== "https:" || parsedOrigin.username || parsedOrigin.password ||
    parsedOrigin.port || parsedOrigin.pathname !== "/" || parsedOrigin.search || parsedOrigin.hash) {
    return false;
  }

  return configured.some((candidate) => {
    const wildcard = candidate.match(/^https:\/\/\*\.([a-z0-9.-]+)$/i);
    if (!wildcard) return false;
    const suffix = "." + wildcard[1].toLowerCase();
    const hostname = parsedOrigin.hostname.toLowerCase();
    if (!hostname.endsWith(suffix)) return false;
    const label = hostname.slice(0, -suffix.length);
    return /^[a-z0-9-]+$/.test(label);
  });
}

function withCors(request, env, response) {
  const origin = request.headers.get("Origin");
  if (!origin) return response;
  if (!isAllowedOrigin(origin, env)) {
    return json({ ok: false, error: "origin_not_allowed" }, 403, { "vary": "Origin" });
  }
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  headers.set("access-control-allow-headers", "authorization, content-type, x-request-id");
  headers.set("access-control-max-age", "600");
  headers.set("vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}

function decodeBase64Url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function authenticate(request, env) {
  if (!env.AUTH_SECRET) return { ok: false, status: 503, code: "auth_not_configured" };
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
  if (!match) return { ok: false, status: 401, code: "authentication_required" };
  const token = match[1];
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, status: 401, code: "invalid_token" };

  try {
    const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
    if (header.alg !== "HS256" || claims.aud !== "lugdurum-v3" ||
      !String(claims.sub || "").trim() || !["admin", "vendeur"].includes(String(claims.role || "")) ||
      !Number.isFinite(Number(claims.exp)) || Number(claims.exp) <= Math.floor(Date.now() / 1000)) {
      return { ok: false, status: 401, code: "invalid_token_claims" };
    }
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(env.AUTH_SECRET),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "HMAC", key, decodeBase64Url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    if (!valid) return { ok: false, status: 401, code: "invalid_token_signature" };
    return { ok: true, user: { user_id: String(claims.sub), role: String(claims.role) } };
  } catch {
    return { ok: false, status: 401, code: "invalid_token" };
  }
}

async function health(env) {
  if (!env.DB) return json({ ok: false, environment: env.ENVIRONMENT || "development", api_version: API_VERSION, error: "d1_binding_missing" }, 503);
  try {
    const migration = await env.DB.prepare(
      "SELECT version, applied_at FROM schema_versions ORDER BY version DESC LIMIT 1"
    ).first();
    return json({
      ok: true,
      environment: env.ENVIRONMENT || "development",
      api_version: API_VERSION,
      schema_version: migration?.version || null,
      database: "ready"
    });
  } catch {
    return json({ ok: false, environment: env.ENVIRONMENT || "development", api_version: API_VERSION, error: "d1_not_ready" }, 503);
  }
}

const SELLER_CHANGE_DAY_TABLES = new Set([
  "missions_vente", "missions_stock", "journees_vente", "transactions",
  "ventes_lignes", "mouvements_stock", "frais", "clotures_journees"
]);

async function getChanges(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const cursor = Math.max(0, Number(url.searchParams.get("cursor")) || 0);
  const limit = Math.max(1, Math.min(MAX_PAGE_SIZE, Number(url.searchParams.get("limit")) || 100));
  const result = await env.DB.prepare(
    "SELECT cursor, entity_type, record_id, change_type, revision, changed_at FROM change_log WHERE cursor > ? ORDER BY cursor LIMIT ?"
  ).bind(cursor, limit + 1).all();
  const rows = result.results || [];
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  let visible = page;
  if (authUser?.role !== "admin") {
    const idsByTable = new Map();
    for (const change of page) {
      const tableName = String(change.entity_type || "").trim();
      if (!SELLER_READ_TABLES.has(tableName)) continue;
      const table = SOURCE_TABLES[tableName];
      const keyField = table?.keyField || (tableName === "listes" ? "_source_record_key" : null);
      if (!keyField) continue;
      if (!idsByTable.has(tableName)) idsByTable.set(tableName, new Set());
      idsByTable.get(tableName).add(String(change.record_id || ""));
    }

    const visibleIdsByTable = new Map();
    await Promise.all([...idsByTable.entries()].map(async ([tableName, idSet]) => {
      const ids = [...idSet].filter(Boolean);
      if (!ids.length) return;
      const table = SOURCE_TABLES[tableName];
      const keyField = table?.keyField || "_source_record_key";
      const scopeSql = sellerScopeSql(tableName);
      const placeholders = ids.map(() => "?").join(", ");
      const scoped = SELLER_CHANGE_DAY_TABLES.has(tableName) || tableName === "journees_vente";
      const bindings = scoped ? [...ids, authUser.user_id] : ids;
      const found = await env.DB.prepare(`SELECT ${quoteIdentifier(keyField)} AS record_id
        FROM ${quoteIdentifier(tableName)}
        WHERE ${quoteIdentifier(keyField)} IN (${placeholders}) AND (${scopeSql})`)
        .bind(...bindings).all();
      visibleIdsByTable.set(tableName, new Set((found.results || []).map((row) => String(row.record_id))));
    }));
    visible = page.filter((change) => visibleIdsByTable.get(String(change.entity_type || ""))
      ?.has(String(change.record_id || "")));
  }
  return json({
    ok: true,
    changes: visible,
    scanned_count: page.length,
    next_cursor: page.length ? Number(page[page.length - 1].cursor) : cursor,
    has_more: hasMore
  });
}

function normalizedRole(value) {
  const role = String(value || "").trim().toLowerCase();
  if (["admin", "administrateur", "administrator"].includes(role)) return "admin";
  if (["vendeur", "seller"].includes(role)) return "vendeur";
  return "";
}

async function loadAuthenticatedUser(env, authUser) {
  if (!env.DB) return { ok: false, status: 503, error: "d1_binding_missing" };
  try {
    const row = await env.DB.prepare(
      "SELECT user_id, role, actif FROM utilisateurs WHERE user_id = ? LIMIT 1"
    ).bind(authUser.user_id).first();
    const role = normalizedRole(row?.role);
    if (!row || !truthyDatabaseValue(row.actif) || !role || role !== authUser.role) {
      return { ok: false, status: 403, error: "user_not_authorized" };
    }
    return { ok: true, user: { user_id: String(row.user_id), role } };
  } catch {
    return { ok: false, status: 503, error: "user_authorization_unavailable" };
  }
}

function dayAuthorizationSql() {
  return `EXISTS (
    SELECT 1 FROM journees_vente AS authorized_day
    WHERE EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(authorized_day.vendeurs_autorises)
        THEN authorized_day.vendeurs_autorises ELSE '[]' END) AS authorized_vendor
      WHERE coalesce(json_extract(authorized_vendor.value, '$.user_id'), authorized_vendor.value) = ?
    )`;
}

function sellerScopeSql(tableName, userId) {
  const dayScope = dayAuthorizationSql();
  if (tableName === "utilisateurs") {
    return "lower(coalesce(\"utilisateurs\".actif, '')) IN ('true', '1', 'oui', 'yes')";
  }
  if (tableName === "journees_vente") {
    return `EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid("journees_vente"."vendeurs_autorises")
        THEN "journees_vente"."vendeurs_autorises" ELSE '[]' END) AS authorized_vendor
      WHERE coalesce(json_extract(authorized_vendor.value, '$.user_id'), authorized_vendor.value) = ?
    )`;
  }
  if (tableName === "missions_stock") {
    return `${dayScope}
      AND authorized_day.stock_mission_id = "missions_stock".mission_id
    )`;
  }
  if (tableName === "missions_vente") {
    return `${dayScope}
      AND authorized_day.mission_id = "missions_vente".mission_id
    )`;
  }
  if (["transactions", "ventes_lignes"].includes(tableName)) {
    return `${dayScope}
      AND authorized_day.journee_id = "${tableName}".journee_id
    )`;
  }
  if (tableName === "mouvements_stock") {
    return `${dayScope}
      AND (authorized_day.journee_id = "mouvements_stock".journee_id
        OR (coalesce("mouvements_stock".stock_mission_id, '') <> ''
          AND authorized_day.stock_mission_id = "mouvements_stock".stock_mission_id))
    )`;
  }
  if (["frais", "clotures_journees"].includes(tableName)) {
    return `${dayScope}
      AND (authorized_day.journee_id = "${tableName}".journee_id
        OR (coalesce("${tableName}".stock_mission_id, '') <> ''
          AND authorized_day.stock_mission_id = "${tableName}".stock_mission_id))
    )`;
  }
  return "1 = 1";
}

function parsePageCursors(url, requestedNames) {
  const value = url.searchParams.get("cursor");
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    return parsed;
  } catch {
    if (requestedNames.length === 1) return { [requestedNames[0]]: value };
    throw new TypeError("invalid_cursor");
  }
}

async function readCoreData(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const requestedNames = [...new Set(normalizeTableList_(url.searchParams.get("tables")))];
  if (!requestedNames.length || requestedNames.length > 20) {
    return json({ ok: false, error: "invalid_tables" }, 400);
  }
  const rawLimit = url.searchParams.get("limit");
  const limitValue = rawLimit === null ? 500 : Number(rawLimit);
  if (!Number.isInteger(limitValue) || limitValue < 1) return json({ ok: false, error: "invalid_limit" }, 400);
  const limit = Math.min(500, limitValue);
  const includeRevisions = ["1", "true"].includes(String(url.searchParams.get("include_revisions") || "").toLowerCase());
  if (includeRevisions && authUser.role !== "admin") {
    return json({ ok: false, error: "revisions_admin_only" }, 403);
  }
  let cursors;
  try { cursors = parsePageCursors(url, requestedNames); }
  catch { return json({ ok: false, error: "invalid_cursor" }, 400); }

  const response = { ok: true, api_mode: "getCoreData", pagination: {} };
  for (const requestedName of requestedNames) {
    const tableName = CORE_TABLE_ALIASES[requestedName] ||
      (SOURCE_TABLES[requestedName] ? requestedName : "");
    if (!tableName || !SOURCE_TABLES[tableName]) {
      return json({ ok: false, error: "table_not_available" }, 400);
    }
    if (authUser.role === "vendeur" && !SELLER_READ_TABLES.has(tableName)) {
      return json({ ok: false, error: "table_not_authorized" }, 403);
    }

    const table = SOURCE_TABLES[tableName];
    const columns = table.columns.map(quoteIdentifier).join(", ");
    const where = [];
    const bindings = [];
    if (authUser.role === "vendeur") {
      const scope = sellerScopeSql(tableName, authUser.user_id);
      where.push(scope);
      if (scope.includes("?")) bindings.push(authUser.user_id);
    }
    const rawCursor = cursors[requestedName];
    if (rawCursor !== undefined && rawCursor !== null && String(rawCursor) !== "") {
      if (table.keyField) {
        where.push(`${quoteIdentifier(table.keyField)} > ?`);
        bindings.push(String(rawCursor));
      } else {
        const numericCursor = Number(rawCursor);
        if (!Number.isSafeInteger(numericCursor) || numericCursor < 0) {
          return json({ ok: false, error: "invalid_cursor" }, 400);
        }
        where.push('"_source_row_number" > ?');
        bindings.push(numericCursor);
      }
    }
    const orderBy = table.keyField ? quoteIdentifier(table.keyField) : '"_source_row_number"';
    const revisionColumn = includeRevisions ? ', "_revision"' : "";
    const sql = `SELECT ${columns}, "_source_row_number"${revisionColumn} FROM ${quoteIdentifier(tableName)}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY ${orderBy} LIMIT ?`;
    bindings.push(limit + 1);
    try {
      const result = await env.DB.prepare(sql).bind(...bindings).all();
      const records = result.results || [];
      const hasMore = records.length > limit;
      const page = hasMore ? records.slice(0, limit) : records;
      const outputColumns = authUser.role === "vendeur" && tableName === "utilisateurs"
        ? ["user_id", "nom", "role", "actif"]
        : table.columns;
      response[requestedName] = page.map((row) => {
        const output = Object.fromEntries(outputColumns
          .filter((column) => row[column] !== undefined)
          .map((column) => [column, normalizedDatabaseValue(column, row[column])]));
        if (includeRevisions) output._server_revision = Number(row._revision) || 0;
        return output;
      });
      const last = page[page.length - 1];
      response.pagination[requestedName] = {
        limit,
        has_more: hasMore,
        next_cursor: hasMore && last
          ? (table.keyField ? String(last[table.keyField] || "") : Number(last._source_row_number || 0))
          : null
      };
    } catch {
      return json({ ok: false, error: "core_data_unavailable" }, 503);
    }
  }
  return json(response);
}

function normalizedStatus(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .trim().toLowerCase().replace(/\s+/g, "_");
}

function isCancelledOrClosed(row) {
  const status = normalizedStatus(row?.statut || row?.status || row?.paiement_statut);
  return Boolean(row?.closed_at) || ["annule", "annulee", "refuse", "refusee", "cloture", "cloturee", "termine", "terminee"]
    .includes(status);
}

function isHistoricalDay(row) {
  return String(row?.source || "").trim().toUpperCase() === "SAISIE_HISTORIQUE" ||
    String(row?.journee_id || "").startsWith("J_HIST_") ||
    String(row?.mission_id || row?.evenement_id || "").startsWith("EVT_HIST_") ||
    String(row?.stock_mission_id || "").startsWith("MST_HIST_");
}

function isSaleIncludedInQuickSummary(transaction) {
  const status = normalizedStatus(transaction?.statut);
  const paymentStatus = normalizedStatus(transaction?.paiement_statut);
  const excluded = new Set(["paiement_en_attente", "sumup_lance", "partiellement_paye", "en_attente", "attente",
    "annule", "annulee", "refuse", "refusee", "rembourse", "remboursee"]);
  if (excluded.has(status) || excluded.has(paymentStatus)) return false;
  return isValidPaidTransactionForVenteRapideGetData_(transaction);
}

function centsFromReadValue(value) {
  const normalized = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!normalized) return 0;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? Math.round((amount + Number.EPSILON) * 100) : 0;
}

function amountFromTransactionCents(transaction) {
  for (const field of ["total_encaisse_ttc", "total_encaisse", "total_catalogue_ttc", "total_catalogue"]) {
    if (transaction?.[field] !== undefined && transaction[field] !== null && String(transaction[field]).trim() !== "") {
      return centsFromReadValue(transaction[field]);
    }
  }
  return 0;
}

function paidTransactionFilterSql(alias = "") {
  const column = (name) => alias ? `${alias}."${name}"` : `"${name}"`;
  return `lower(trim(coalesce(${column("statut")}, ''))) NOT IN ('paiement_en_attente','sumup_lance','partiellement_paye','en_attente','attente','annule','annulee','annulé','annulée','refuse','refusee','refusé','refusée','rembourse','remboursee','remboursé','remboursée')
    AND lower(trim(coalesce(${column("paiement_statut")}, ''))) NOT IN ('paiement_en_attente','sumup_lance','partiellement_paye','en_attente','attente','annule','annulee','annulé','annulée','refuse','refusee','refusé','refusée','rembourse','remboursee','remboursé','remboursée')
    AND (lower(trim(coalesce(${column("statut")}, ''))) IN ('validee','valide','validée','validé','cloture','cloturee','clôture','clôturée')
      OR lower(trim(coalesce(${column("paiement_statut")}, ''))) IN ('paye','payee','payé','payée'))`;
}

function centsSql(column) {
  return `ROUND(CAST(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(${column}, ''), '0')), ' ', ''), ',', '.') AS REAL) * 100)`;
}

async function readQuickSaleSummary(env, dayId, authUser) {
  const where = ['"journee_id" = ?', paidTransactionFilterSql()];
  const bindings = [dayId];
  if (authUser.role === "vendeur") {
    where.push(sellerScopeSql("transactions", authUser.user_id));
    bindings.push(authUser.user_id);
  }
  const total = legacyTransactionAmountSql("transactions");
  const result = await env.DB.prepare(`SELECT UPPER(TRIM(COALESCE(NULLIF(mode_paiement, ''), 'AUTRE'))) AS mode,
    COUNT(*) AS tickets,
    COALESCE(SUM(${centsSql(total)}), 0) AS total_cents,
    COALESCE(SUM(${centsSql("montant_esp")}), 0) AS cash_cents,
    COALESCE(SUM(${centsSql("montant_cb")}), 0) AS card_cents,
    COALESCE(SUM(${centsSql("montant_chq")}), 0) AS cheque_cents,
    SUM(CASE WHEN (montant_esp IS NOT NULL AND trim(montant_esp) <> '') OR
      (montant_cb IS NOT NULL AND trim(montant_cb) <> '') OR
      (montant_chq IS NOT NULL AND trim(montant_chq) <> '') THEN 1 ELSE 0 END) AS breakdown_count
    FROM transactions WHERE ${where.join(" AND ")} GROUP BY UPPER(TRIM(COALESCE(NULLIF(mode_paiement, ''), 'AUTRE')))`)
    .bind(...bindings).all();
  const paymentCents = {};
  let ticketCount = 0;
  let totalCents = 0;
  for (const row of result.results || []) {
    const mode = String(row.mode || "AUTRE");
    const count = Number(row.tickets) || 0;
    const amount = Number(row.total_cents) || 0;
    ticketCount += count;
    totalCents += amount;
    if (mode === "MIXTE" && Number(row.breakdown_count) > 0) {
      paymentCents.ESP = (paymentCents.ESP || 0) + (Number(row.cash_cents) || 0);
      paymentCents.CB = (paymentCents.CB || 0) + (Number(row.card_cents) || 0);
      paymentCents.CHQ = (paymentCents.CHQ || 0) + (Number(row.cheque_cents) || 0);
    } else {
      paymentCents[mode] = (paymentCents[mode] || 0) + amount;
    }
  }
  return {
    ticketCount,
    totalCents,
    byPayment: Object.fromEntries(Object.entries(paymentCents).map(([key, value]) => [key, value / 100]))
  };
}

async function readEntityRows(env, tableName, whereSql = "", bindings = [], limit = 500, includeRevision = false) {
  const table = SOURCE_TABLES[tableName];
  if (!table) throw new TypeError("table_not_available");
  const columns = [
    ...table.columns.map(quoteIdentifier),
    ...(tableName === "transactions" ? ['"_source_values_json"'] : []),
    ...(includeRevision ? ['"_revision" AS "_server_revision"'] : [])
  ].join(", ");
  const order = table.keyField ? quoteIdentifier(table.keyField) : '"_source_row_number"';
  const result = await env.DB.prepare(`SELECT ${columns} FROM ${quoteIdentifier(tableName)}${whereSql ? ` WHERE ${whereSql}` : ""} ORDER BY ${order} LIMIT ?`)
    .bind(...bindings, limit).all();
  return (result.results || []).map((row) => {
    const output = Object.fromEntries(table.columns
      .filter((column) => row[column] !== undefined)
      .map((column) => [column, normalizedDatabaseValue(column, row[column])]));
    // V2 exposes both aliases. Keep `montant` for current pages while D1
    // stores the canonical amount in `montant_ttc`.
    if (tableName === "frais" && output.montant === undefined) {
      output.montant = output.montant_ttc ?? null;
    }
    if (tableName === "transactions") {
      // Only the two historical amount aliases are exposed, never the source row.
      try {
        const source = JSON.parse(row._source_values_json || "{}");
        if (Array.isArray(source.headers) && Array.isArray(source.values)) {
          for (const header of ["total_encaisse", "total_catalogue"]) {
            const index = source.headers.indexOf(header);
            if (index >= 0 && ["string", "number"].includes(typeof source.values[index])) output[header] = source.values[index];
          }
        }
      } catch { /* Invalid legacy source metadata does not replace canonical amounts. */ }
    }
    if (includeRevision) output._server_revision = Number(row._server_revision) || 0;
    return output;
  });
}

function currentParisDate() {
  return formatDateIso(new Date());
}

async function readQuickSaleData(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const startedAt = Date.now();
  const requestedStockMissionId = String(url.searchParams.get("stock_mission_id") ||
    url.searchParams.get("stockMissionId") || url.searchParams.get("mission_stock_id") ||
    url.searchParams.get("mission_id") || "").trim();
  const requestedDayId = String(url.searchParams.get("journee_id") ||
    url.searchParams.get("journeeId") || url.searchParams.get("active_journee_id") || "").trim();
  const transactionCursor = String(url.searchParams.get("transactions_cursor") || "").trim();
  if (requestedStockMissionId.length > 128 || requestedDayId.length > 128 || transactionCursor.length > 128) {
    return json({ ok: false, error: "invalid_context" }, 400);
  }

  try {
    const [catalogue, offresVente] = await Promise.all([
      readEntityRows(env, "catalogue", "", [], 1000),
      readEntityRows(env, "offres_vente", "", [], 500)
    ]);

    const dayWhere = [];
    const dayBindings = [];
    if (requestedDayId) {
      dayWhere.push('"journee_id" = ?');
      dayBindings.push(requestedDayId);
    }
    if (authUser.role === "vendeur") {
      dayWhere.push(sellerScopeSql("journees_vente", authUser.user_id));
      dayBindings.push(authUser.user_id);
    }
    if (!requestedDayId && requestedStockMissionId) {
      dayWhere.push('"stock_mission_id" = ?');
      dayBindings.push(requestedStockMissionId);
    }
    dayWhere.push("coalesce(closed_at, '') = ''");
    dayWhere.push("lower(coalesce(statut, '')) NOT LIKE '%clotur%'");
    dayWhere.push("lower(coalesce(statut, '')) NOT LIKE '%annul%'");
    dayWhere.push("upper(coalesce(source, '')) <> 'SAISIE_HISTORIQUE'");
    const days = await readEntityRows(env, "journees_vente", dayWhere.join(" AND "), dayBindings, requestedDayId ? 2 : 500);
    const selectableDays = days.filter((day) => !isCancelledOrClosed(day) && !isHistoricalDay(day));
    let journee = null;
    if (requestedDayId) {
      journee = selectableDays.find((day) => String(day.journee_id || "") === requestedDayId) || null;
    } else if (requestedStockMissionId) {
      const current = selectableDays.filter((day) => normalizedStatus(day.statut) === "en_cours");
      const pool = current.length ? current : selectableDays;
      journee = pool.length === 1 ? pool[0] : null;
    } else {
      const today = currentParisDate();
      const todayDays = selectableDays.filter((day) => String(day.date || "").slice(0, 10) === today);
      const current = todayDays.filter((day) => normalizedStatus(day.statut) === "en_cours");
      const pool = current.length ? current : todayDays;
      journee = pool.length === 1 ? pool[0] : null;
    }

    let stockMissionId = requestedStockMissionId || String(journee?.stock_mission_id || "").trim();
    if (journee && stockMissionId && String(journee.stock_mission_id || "") !== stockMissionId) journee = null;
    if (journee && !stockMissionId) stockMissionId = String(journee.stock_mission_id || "").trim();

    let stockMission = null;
    let linkedDays = [];
    let transactions = [];
    let transactionsHasMore = false;
    let summary = { ticketCount: 0, totalCents: 0, byPayment: {} };
    let stockBySku = {};
    let stockPreviewAvailable = false;
    if (journee && stockMissionId) {
      const missionWhere = ['"mission_id" = ?'];
      const missionBindings = [stockMissionId];
      if (authUser.role === "vendeur") {
        missionWhere.push(sellerScopeSql("missions_stock", authUser.user_id));
        missionBindings.push(authUser.user_id);
      }
      const missions = await readEntityRows(env, "missions_stock", missionWhere.join(" AND "), missionBindings, 2);
      stockMission = missions.find((item) => String(item.mission_id || "") === stockMissionId) || null;
      if (stockMission && isCancelledOrClosed(stockMission)) stockMission = null;
      if (stockMission) {
        const stockAvailability = saleStockAvailabilitySql(
          stockMissionId, String(journee.journee_id || ""), "trim(coalesce(product.sku_id, ''))"
        );
        try {
          const stockRows = await env.DB.prepare(`SELECT trim(coalesce(product.sku_id, '')) AS sku_id,
              (${stockAvailability.sql}) AS quantite_disponible
            FROM catalogue product
            WHERE trim(coalesce(product.sku_id, '')) <> ''
            ORDER BY product.sku_id
            LIMIT 1000`).bind(...stockAvailability.params).all();
          stockBySku = Object.fromEntries((stockRows.results || []).map((row) => {
            const skuId = String(row.sku_id || "");
            const quantity = row.quantite_disponible == null ? null : Number(row.quantite_disponible);
            return [skuId, Number.isFinite(quantity) ? quantity : null];
          }).filter(([skuId]) => Boolean(skuId)));
          stockPreviewAvailable = true;
        } catch {
          stockBySku = {};
        }
        const linkedWhere = ['"stock_mission_id" = ?', "coalesce(closed_at, '') = ''",
          "lower(coalesce(statut, '')) NOT LIKE '%clotur%'", "lower(coalesce(statut, '')) NOT LIKE '%annul%'",
          "upper(coalesce(source, '')) <> 'SAISIE_HISTORIQUE'"];
        const linkedBindings = [stockMissionId];
        if (authUser.role === "vendeur") {
          linkedWhere.push(sellerScopeSql("journees_vente", authUser.user_id));
          linkedBindings.push(authUser.user_id);
        }
        const txWhere = ['"journee_id" = ?'];
        const txBindings = [String(journee.journee_id || "")];
        txWhere.push(paidTransactionFilterSql());
        if (authUser.role === "vendeur") {
          txWhere.push(sellerScopeSql("transactions", authUser.user_id));
          txBindings.push(authUser.user_id);
        }
        if (transactionCursor) {
          txWhere.push('"transaction_id" > ?');
          txBindings.push(transactionCursor);
        }
        const [linkedRows, transactionRows, daySummary] = await Promise.all([
          readEntityRows(env, "journees_vente", linkedWhere.join(" AND "), linkedBindings, 500),
          readEntityRows(env, "transactions", txWhere.join(" AND "), txBindings, 501),
          readQuickSaleSummary(env, String(journee.journee_id || ""), authUser)
        ]);
        linkedDays = linkedRows.filter((day) => !isCancelledOrClosed(day) && !isHistoricalDay(day));
        transactionsHasMore = transactionRows.length > 500;
        transactions = transactionRows.slice(0, 500).filter(isSaleIncludedInQuickSummary);
        summary = daySummary;
      } else {
        journee = null;
        stockMissionId = "";
      }
    } else {
      journee = null;
      stockMissionId = "";
    }

    const totalCents = summary.totalCents;
    const byPayment = summary.byPayment;
    const resume = {
      ca_jour_ttc: totalCents / 100,
      ca_total_ttc: totalCents / 100,
      total_encaisse_ttc: totalCents / 100,
      nb_transactions: summary.ticketCount,
      tickets_count: summary.ticketCount,
      by_payment: byPayment,
      ventes_en_attente_sync: 0,
      total_pending_sync: 0
    };
    return json({
      ok: true,
      api_mode: "getVenteRapideData",
      generated_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt,
      requested_context: { stock_mission_id: requestedStockMissionId, mission_id: requestedStockMissionId, journee_id: requestedDayId },
      context_missing: !stockMission || !journee,
      stock_mission_id: stockMissionId,
      mission_id: stockMissionId,
      journee_id: String(journee?.journee_id || ""),
      stockMission,
      stock_mission: stockMission,
      missionStock: stockMission,
      mission_stock: stockMission,
      journee,
      activeJournee: journee,
      active_journee: journee,
      linkedDays,
      linked_days: linkedDays,
      catalogue,
      offresVente,
      offres_vente: offresVente,
      stock_by_sku: stockBySku,
      stock_preview_available: stockPreviewAvailable,
      transactions,
      transactions_count: summary.ticketCount,
      transactions_truncated: summary.ticketCount > transactions.length,
      transactions_pagination: {
        limit: 500,
        has_more: transactionsHasMore,
        next_cursor: transactionsHasMore && transactions.length
          ? String(transactions[transactions.length - 1].transaction_id || "")
          : null
      },
      resume,
      resume_journee: resume,
      tables: {
        catalogue, offresVente, offres_vente: offresVente,
        missionsStock: stockMission ? [stockMission] : [], missions_stock: stockMission ? [stockMission] : [],
        journees: linkedDays, transactions, mouvementsStock: [], mouvements_stock: []
      },
      active: {
        mission_id: stockMissionId, stock_mission_id: stockMissionId,
        journee_id: String(journee?.journee_id || ""), stockMission, stock_mission: stockMission,
        journee, activeJournee: journee, active_journee: journee, linkedDays, linked_days: linkedDays,
        transactions, mouvementsStock: [], mouvements_stock: []
      },
      rawCounts: {
        catalogue: catalogue.length, offresVente: offresVente.length,
        missionsStock: stockMission ? 1 : 0, journees: linkedDays.length,
        transactions_journee: transactions.length, mouvementsStock: 0
      },
      mouvements_stock_loaded: false,
      mouvementsStockLoaded: false
    });
  } catch {
    return json({ ok: false, error: "quick_sale_data_unavailable" }, 503);
  }
}

async function readHomeRows(env, tableName, whereSql = "", bindings = [], maxRows = 500) {
  const rows = await readEntityRows(env, tableName, whereSql, bindings, maxRows + 1);
  if (rows.length > maxRows) throw new RangeError("home_data_too_large");
  return rows;
}

function homeOpenStatusSql(alias = "") {
  const col = (name) => alias ? `${alias}."${name}"` : `"${name}"`;
  return `lower(trim(coalesce(${col("statut")}, ''))) NOT IN ('annule','annulee','annulé','annulée','refuse','refusee','refusé','refusée')`;
}

async function readHomeData(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const startedAt = Date.now();
  const today = currentParisDate();
  const requestedDayId = String(url.searchParams.get("selected_day_id") || url.searchParams.get("journee_id") || "").trim();
  const selectedType = String(url.searchParams.get("selected_type") || "").trim();
  const selectedId = String(url.searchParams.get("selected_id") || "").trim();
  const selectedStockId = String(url.searchParams.get("stock_mission_id") || "").trim();
  const workContext = ["1", "true", "oui"].includes(String(url.searchParams.get("work_context") || "").trim().toLowerCase()) ||
    ["1", "true", "oui"].includes(String(url.searchParams.get("ignore_legacy_context") || "").trim().toLowerCase());
  const manualDay = ["1", "true", "oui"].includes(String(url.searchParams.get("manual_day_selection") || "").trim().toLowerCase());
  const preferredDay = ["1", "true", "oui"].includes(String(url.searchParams.get("preferred_day_selection") || "").trim().toLowerCase());
  if ([requestedDayId, selectedType, selectedId, selectedStockId].some((value) => value.length > 128)) {
    return json({ ok: false, error: "invalid_context" }, 400);
  }

  const tables = { inscriptions: [], events: [], stockMissions: [], journees: [], transactions: [], mouvementsStock: [] };
  const dayWhere = [`(substr(coalesce(date, ''), 1, 10) >= ?${requestedDayId ? ' OR journee_id = ?' : ''})`];
  const dayBindings = [today];
  if (requestedDayId) dayBindings.push(requestedDayId);
  if (authUser.role === "vendeur") {
    dayWhere.push(sellerScopeSql("journees_vente", authUser.user_id));
    dayBindings.push(authUser.user_id);
  }
  try {
    tables.journees = await readHomeRows(env, "journees_vente", dayWhere.join(" AND "), dayBindings, 500);
    const eventIds = [...new Set(tables.journees.map((row) => String(row.mission_id || "").trim()).filter(Boolean))];
    const eventWhere = ["(coalesce(nullif(date_fin, ''), nullif(date_debut, ''), '') >= ?)", homeOpenStatusSql()];
    const eventBindings = [today];
    const eventSelectorIds = [...new Set([...eventIds, ...(selectedId && /mission|event|evenement/i.test(selectedType) ? [selectedId] : [])])];
    if (eventSelectorIds.length > 400) throw new RangeError("home_data_too_large");
    if (eventSelectorIds.length) {
      eventWhere[0] = `(${eventWhere[0]} OR mission_id IN (${eventSelectorIds.map(() => "?").join(", ")}))`;
      eventBindings.push(...eventSelectorIds);
    }
    tables.events = await readHomeRows(env, "missions_vente", eventWhere.join(" AND "), eventBindings, 500);

    const inscriptionWhere = ["(coalesce(nullif(date_fin, ''), nullif(date_debut, ''), '') >= ?)", homeOpenStatusSql()];
    const inscriptionBindings = [today];
    if (selectedId && /inscription/i.test(selectedType)) {
      inscriptionWhere[0] = `(${inscriptionWhere[0]} OR inscription_id = ?)`;
      inscriptionBindings.push(selectedId);
    }
    if (authUser.role === "vendeur") {
      inscriptionWhere.push("(responsable_user_id = ? OR instr(coalesce(vendeurs_prevus, ''), ?) > 0)");
      inscriptionBindings.push(authUser.user_id, authUser.user_id);
    }
    tables.inscriptions = await readHomeRows(env, "inscriptions_evenements", inscriptionWhere.join(" AND "), inscriptionBindings, 500);

    const stockIds = [...new Set(tables.journees.map((row) => String(row.stock_mission_id || "").trim()).filter(Boolean))];
    if (selectedStockId) stockIds.push(selectedStockId);
    const eventIdsForStock = [...new Set(tables.events.map((row) => String(row.mission_id || "").trim()).filter(Boolean))];
    if (stockIds.length > 400 || eventIdsForStock.length > 400) throw new RangeError("home_data_too_large");
    const stockPredicates = ["(coalesce(nullif(date_fin, ''), nullif(date_debut, ''), '') >= ?)"];
    const stockBindings = [today];
    const stockLinks = [];
    if (stockIds.length) { stockLinks.push(`mission_id IN (${stockIds.map(() => "?").join(",")})`); stockBindings.push(...stockIds); }
    if (eventIdsForStock.length) { stockLinks.push(`evenement_id IN (${eventIdsForStock.map(() => "?").join(",")})`); stockBindings.push(...eventIdsForStock); }
    if (stockLinks.length) stockPredicates[0] = `(${stockPredicates[0]} OR ${stockLinks.join(" OR ")})`;
    stockPredicates.push(homeOpenStatusSql());
    if (authUser.role === "vendeur") {
      stockPredicates.push(sellerScopeSql("missions_stock", authUser.user_id));
      stockBindings.push(authUser.user_id);
    }
    tables.stockMissions = await readHomeRows(env, "missions_stock", stockPredicates.join(" AND "), stockBindings, 500);

    const stockMissionIds = [...new Set(tables.stockMissions.map((row) => String(row.mission_id || "").trim()).filter(Boolean))];
    const relevantEventIds = [...new Set([...eventIdsForStock, ...tables.stockMissions.map((row) => String(row.evenement_id || "").trim()).filter(Boolean)])];
    if (stockMissionIds.length > 400 || relevantEventIds.length > 400) throw new RangeError("home_data_too_large");
    const relatedParts = [];
    const relatedBindings = [];
    if (stockMissionIds.length) { relatedParts.push(`stock_mission_id IN (${stockMissionIds.map(() => "?").join(",")})`); relatedBindings.push(...stockMissionIds); }
    if (relevantEventIds.length) { relatedParts.push(`mission_id IN (${relevantEventIds.map(() => "?").join(",")})`); relatedBindings.push(...relevantEventIds); }
    if (relatedParts.length) {
      const linkedDayWhere = [`(${relatedParts.join(" OR ")})`];
      const linkedDayBindings = [...relatedBindings];
      if (authUser.role === "vendeur") {
        linkedDayWhere.push(sellerScopeSql("journees_vente", authUser.user_id));
        linkedDayBindings.push(authUser.user_id);
      }
      const linkedDays = await readHomeRows(env, "journees_vente", linkedDayWhere.join(" AND "), linkedDayBindings, 500);
      const byId = new Map(tables.journees.map((row) => [String(row.journee_id || ""), row]));
      for (const row of linkedDays) byId.set(String(row.journee_id || ""), row);
      tables.journees = [...byId.values()];
    }

    const params = {
      user_id: authUser.user_id,
      today,
      selected_type: selectedType,
      selected_id: selectedId,
      selected_day_id: requestedDayId,
      journee_id: requestedDayId,
      work_context: workContext,
      ignore_legacy_context: workContext,
      manual_day_selection: manualDay,
      preferred_day_selection: preferredDay
    };
    const preliminary = buildHomeDataResponse_(params, tables);
    const active = preliminary.active || {};
    const activeDayId = String(active.journee?.journee_id || "").trim();
    const activeEventId = String(active.journee?.mission_id || active.event?.mission_id || "").trim();
    const activeStockId = String(active.stockMission?.mission_id || active.stockMission?.stock_mission_id || "").trim();

    if (activeStockId) {
      const movementWhere = [`(stock_mission_id = ? OR (coalesce(stock_mission_id, '') = '' AND mission_id = ?)${activeDayId ? ' OR journee_id = ?' : ''})`];
      const movementBindings = [activeStockId, activeStockId];
      if (activeDayId) movementBindings.push(activeDayId);
      if (authUser.role === "vendeur") {
        movementWhere.push(sellerScopeSql("mouvements_stock", authUser.user_id));
        movementBindings.push(authUser.user_id);
      }
      tables.mouvementsStock = await readHomeRows(env, "mouvements_stock", movementWhere.join(" AND "), movementBindings, 2000);
    }
    if (activeDayId) {
      const txWhere = ['"journee_id" = ?'];
      const txBindings = [activeDayId];
      if (authUser.role === "vendeur") {
        txWhere.push(sellerScopeSql("transactions", authUser.user_id));
        txBindings.push(authUser.user_id);
      }
      tables.transactions = await readHomeRows(env, "transactions", txWhere.join(" AND "), txBindings, 2000);
    }

    const result = buildHomeDataResponse_(params, tables);
    if (activeEventId) {
      const eventScope = authUser.role === "vendeur" ? sellerScopeSql("transactions", authUser.user_id) : "1 = 1";
      const eventBindings = authUser.role === "vendeur" ? [activeEventId, authUser.user_id] : [activeEventId];
      const eventAggregate = await env.DB.prepare(`SELECT COUNT(*) AS transaction_count,
        COALESCE(SUM(${centsSql(legacyTransactionAmountSql("transactions"))}), 0) AS amount_cents
        FROM transactions WHERE journee_id IN
        (SELECT d.journee_id FROM journees_vente AS d WHERE d.mission_id = ?)
        AND lower(trim(coalesce(nullif(statut, ''), nullif(paiement_statut, ''), ''))) NOT IN
        ('annule','annulee','annulé','annulée','refuse','refusee','refusé','refusée')
        AND (${eventScope})`).bind(...eventBindings).first();
      result.resume.ca_evenement_ttc = (Number(eventAggregate?.amount_cents) || 0) / 100;
      result.resume.nb_transactions_evenement = Number(eventAggregate?.transaction_count) || 0;
    }
    result.duration_ms = Date.now() - startedAt;
    return json({ ok: true, ...result });
  } catch (error) {
    const code = error instanceof RangeError && error.message === "home_data_too_large"
      ? "home_data_too_large" : "home_data_unavailable";
    return json({ ok: false, error: code }, code === "home_data_too_large" ? 413 : 503);
  }
}

async function readClosureRows(env, tableName, whereSql, bindings = [], limit = MAX_CLOSURE_ROWS, includeRevision = false) {
  const rows = await readEntityRows(env, tableName, whereSql, bindings, limit + 1, includeRevision);
  if (rows.length > limit) throw new RangeError("closure_data_too_large");
  return rows;
}

async function readClosureData(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const startedAt = Date.now();
  const dayId = String(url.searchParams.get("journee_id") || url.searchParams.get("journeeId") || "").trim();
  const stockId = String(url.searchParams.get("stock_mission_id") || url.searchParams.get("stockMissionId") || "").trim();
  if (!dayId || !stockId || dayId.length > 128 || stockId.length > 128) {
    return json({ ok: false, error: "invalid_closure_context" }, 400);
  }

  const dayWhere = ['"journee_id" = ?', '"stock_mission_id" = ?'];
  const dayBindings = [dayId, stockId];
  if (authUser.role === "vendeur") {
    dayWhere.push(sellerScopeSql("journees_vente", authUser.user_id));
    dayBindings.push(authUser.user_id);
  }

  try {
    const [activeDays, stockMissions] = await Promise.all([
      readEntityRows(env, "journees_vente", dayWhere.join(" AND "), dayBindings, 2, true),
      readEntityRows(env, "missions_stock", '"mission_id" = ?', [stockId], 2, true)
    ]);
    const activeDay = activeDays.find((row) => String(row.journee_id || "") === dayId &&
      String(row.stock_mission_id || row.mission_stock_id || "") === stockId);
    const stockMission = stockMissions.find((row) => String(row.mission_id || "") === stockId);
    if (!activeDay || !stockMission) return json({ ok: false, error: "closure_context_not_found" }, 404);

    const [linkedDays, transactions, movements] = await Promise.all([
      readClosureRows(env, "journees_vente", '"stock_mission_id" = ?', [stockId], MAX_CLOSURE_ROWS, true),
      readClosureRows(env, "transactions", '"journee_id" = ?', [dayId]),
      readClosureRows(env, "mouvements_stock",
        '("stock_mission_id" = ? OR (("stock_mission_id" IS NULL OR trim("stock_mission_id") = \'\') AND "mission_id" = ?))',
        [stockId, stockId], MAX_CLOSURE_ROWS, true)
    ]);

    const eventIds = [...new Set(linkedDays.map((day) => String(
      day.evenement_id || day.mission_vente_id || day.mission_id || ""
    ).trim()).filter(Boolean))];
    const missionRows = [];
    for (let index = 0; index < eventIds.length; index += MAX_PAGE_SIZE) {
      const ids = eventIds.slice(index, index + MAX_PAGE_SIZE);
      const placeholders = ids.map(() => "?").join(", ");
      const rows = await readClosureRows(env, "missions_vente", `"mission_id" IN (${placeholders})`, ids);
      missionRows.push(...rows);
      if (missionRows.length > MAX_CLOSURE_ROWS) throw new RangeError("closure_data_too_large");
    }
    const seenMissionIds = new Set();
    const missions = missionRows.filter((row) => {
      const id = String(row.mission_id || "").trim();
      if (!id || seenMissionIds.has(id)) return false;
      seenMissionIds.add(id);
      return true;
    });

    const activeEventIds = [...new Set([
      activeDay.mission_id, activeDay.evenement_id, activeDay.mission_vente_id
    ].map((value) => String(value || "").trim()).filter(Boolean))];
    const eventPlaceholders = activeEventIds.length ? activeEventIds.map(() => "?").join(", ") : "''";
    const feeWhere = [
      '(trim(coalesce("journee_id", \'\')) = \'\' OR trim("journee_id") = ?)',
      '(trim(coalesce("stock_mission_id", \'\')) = \'\' OR trim("stock_mission_id") = ?)',
      '(trim(coalesce("journee_id", \'\')) = ? OR trim(coalesce("stock_mission_id", \'\')) = ? OR '
        + `(trim(coalesce("journee_id", \'\')) = \'\' AND trim(coalesce("stock_mission_id", \'\')) = \'\' AND `
        + `(trim(coalesce("mission_id", \'\')) IN (${eventPlaceholders}) OR trim(coalesce("evenement_id", \'\')) IN (${eventPlaceholders}))))`
    ].join(" AND ");
    const feeBindings = [dayId, stockId, dayId, stockId, ...activeEventIds, ...activeEventIds];

    const [fees, closures] = await Promise.all([
      readClosureRows(env, "frais", feeWhere, feeBindings, MAX_CLOSURE_ROWS, true),
      readClosureRows(env, "clotures_journees",
        '(coalesce("salon_id", \'\') = ? OR coalesce("journee_id", \'\') = ?)', [dayId, dayId], MAX_CLOSURE_ROWS, true)
    ]);

    const detailMissing = transactions.filter((transaction) => isValidClosureTransaction(transaction) &&
      !hasCompleteClosureTicketDetail(transaction));
    const transactionIds = detailMissing.map((transaction) => String(transaction.transaction_id || "").trim());
    if (transactionIds.some((id) => !id)) return json({ ok: false, error: "closure_sale_detail_missing" }, 409);
    const salesLines = [];
    for (let index = 0; index < transactionIds.length; index += MAX_PAGE_SIZE) {
      const ids = transactionIds.slice(index, index + MAX_PAGE_SIZE);
      const placeholders = ids.map(() => "?").join(", ");
      const rows = await readClosureRows(env, "ventes_lignes", `"transaction_id" IN (${placeholders})`, ids);
      salesLines.push(...rows);
      if (salesLines.length > MAX_CLOSURE_ROWS) throw new RangeError("closure_data_too_large");
    }
    const lineTransactionIds = new Set(salesLines.map((line) => String(line.transaction_id || "").trim()));
    if (transactionIds.some((id) => !lineTransactionIds.has(id))) {
      return json({ ok: false, error: "closure_sale_detail_missing" }, 409);
    }

    return json({
      ok: true,
      api_mode: "getClotureData",
      generated_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt,
      journee_id: dayId,
      stock_mission_id: stockId,
      missions,
      missionsStock: [stockMission],
      journees: linkedDays,
      transactions,
      ventesLignes: salesLines,
      frais: fees,
      mouvementsStock: movements,
      clotures: closures
    });
  } catch (error) {
    const code = String(error?.message || "");
    if (code === "closure_data_too_large") return json({ ok: false, error: code }, 413);
    if (code === "closure_sale_detail_missing") return json({ ok: false, error: code }, 409);
    return json({ ok: false, error: "closure_data_unavailable" }, 503);
  }
}

async function readExpenseData(url, env, authUser) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const startedAt = Date.now();
  const stockId = String(url.searchParams.get("stock_mission_id") || url.searchParams.get("stockMissionId") || "").trim();
  if (!stockId || stockId.length > 128) return json({ ok: false, error: "invalid_expense_context" }, 400);

  const stockWhere = ['"mission_id" = ?'];
  const stockBindings = [stockId];
  if (authUser.role === "vendeur") {
    stockWhere.push(sellerScopeSql("missions_stock", authUser.user_id));
    stockBindings.push(authUser.user_id);
  }

  try {
    const stockMissions = await readEntityRows(env, "missions_stock", stockWhere.join(" AND "), stockBindings, 2);
    const stockMission = stockMissions.find((row) => String(row.mission_id || "").trim() === stockId);
    if (!stockMission) return json({ ok: false, error: "expense_context_not_found" }, 404);

    const [linkedDays, frais] = await Promise.all([
      readClosureRows(env, "journees_vente", '"stock_mission_id" = ?', [stockId]),
      readClosureRows(env, "frais",
        '("stock_mission_id" = ? OR (("stock_mission_id" IS NULL OR trim("stock_mission_id") = \'\') AND "mission_id" = ?))',
        [stockId, stockId], MAX_CLOSURE_ROWS, true)
    ]);

    return json({
      ok: true,
      api_mode: "getFraisData",
      generated_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt,
      stock_mission_id: stockId,
      stockMission,
      journees: linkedDays,
      frais,
      tables: { missionsStock: [stockMission], journees: linkedDays, frais }
    });
  } catch (error) {
    const code = String(error?.message || "");
    if (code === "closure_data_too_large") return json({ ok: false, error: "expense_data_too_large" }, 413);
    return json({ ok: false, error: "expense_data_unavailable" }, 503);
  }
}

function parseGoalJsonArray(value, limit, maxLength = 128) {
  let parsed;
  try { parsed = JSON.parse(String(value || "[]")); } catch { return null; }
  if (!Array.isArray(parsed) || !parsed.length || parsed.length > limit) return null;
  const normalized = parsed.map((item) => String(item || "").trim());
  if (normalized.some((item) => !item || item.length > maxLength)) return null;
  return [...new Set(normalized)];
}

function collectiveGoalTransactionFilterSql(alias = "t") {
  const normalized = (column) => {
    let expression = "lower(trim(coalesce(" + alias + ".\"" + column + "\", '')))";
    const accents = [["á", "a"], ["à", "a"], ["â", "a"], ["ä", "a"], ["ã", "a"], ["å", "a"],
      ["æ", "ae"], ["ç", "c"], ["é", "e"], ["è", "e"], ["ê", "e"], ["ë", "e"],
      ["í", "i"], ["ì", "i"], ["î", "i"], ["ï", "i"], ["ó", "o"], ["ò", "o"],
      ["ô", "o"], ["ö", "o"], ["õ", "o"], ["ú", "u"], ["ù", "u"], ["û", "u"],
      ["ü", "u"], ["ý", "y"], ["ÿ", "y"], ["œ", "oe"]];
    for (const [accent, plain] of accents) {
      expression = "replace(" + expression + ", '" + accent + "', '" + plain + "')";
    }
    // SQLite lower() ne traite que l’ASCII par défaut.
    for (const [accent, plain] of [["É", "e"], ["È", "e"], ["Ê", "e"], ["Ë", "e"], ["Ô", "o"], ["À", "a"], ["Â", "a"], ["Ç", "c"], ["Ù", "u"], ["Û", "u"]]) {
      expression = "replace(" + expression + ", '" + accent + "', '" + plain + "')";
    }
    for (const codePoint of [768, 769, 770, 771, 776, 807]) {
      expression = "replace(" + expression + ", char(" + codePoint + "), '')";
    }
    return "replace(replace(" + expression + ", ' ', '_'), '-', '_')";
  };
  const status = normalized("statut");
  const payment = normalized("paiement_statut");
  const excluded = ["annule", "refuse", "rembourse", "sumup_lance", "partiellement_paye", "en_attente", "attente", "lance"];
  const notExcluded = (expression) => excluded.map((marker) => `${expression} NOT LIKE '%${marker}%'`).join(" AND ");
  return `(${notExcluded(status)}) AND (${notExcluded(payment)})
    AND (${status} IN ('validee','valide','cloture','cloturee') OR ${payment} IN ('paye','payee'))`;
}

function parseCollectiveGoal(row) {
  const targets = parseGoalJsonArray(row?.targets_json, 50, 32)?.map(Number);
  const journeeIds = parseGoalJsonArray(row?.journee_ids_json, 900);
  const sellerIds = parseGoalJsonArray(row?.seller_ids_json, 100);
  if (!targets?.length || !journeeIds?.length || !sellerIds?.length ||
      targets.some((value, index) => !Number.isFinite(value) || value <= 0 ||
        (index > 0 && value <= targets[index - 1]))) return null;
  return {
    id: String(row.goal_id || ""), title: String(row.title || ""),
    starts_on: String(row.starts_on || ""), ends_on: String(row.ends_on || ""),
    targets, journeeIds, sellerIds
  };
}

async function loadCollectiveGoal(env, goalId) {
  const row = await env.DB.prepare(`SELECT goal_id, title, starts_on, ends_on,
      targets_json, journee_ids_json, seller_ids_json
    FROM objectifs_collectifs WHERE goal_id = ? AND actif = 1 LIMIT 1`).bind(goalId).first();
  if (!row) return { ok: false, status: 404, error: "goal_not_found" };
  const goal = parseCollectiveGoal(row);
  return goal ? { ok: true, goal } : { ok: false, status: 503, error: "goal_config_invalid" };
}

// Le périmètre V2 conserve les identifiants configurés et ajoute les journées
// du type demandé dans la période, quel que soit leur statut.
function collectiveGoalScopeCteSql() {
  return `WITH configured_goal_days AS (
      SELECT value AS journee_id FROM json_each(?)
    ), goal_types AS (
      SELECT trim(mission_type) AS mission_type
      FROM objectifs_collectifs_scope
      WHERE goal_id = ? AND trim(COALESCE(mission_type, '')) <> ''
    ), eligible_goal_days AS (
      SELECT configured.journee_id, substr(COALESCE(d.date, ''), 1, 10) AS journee_date
      FROM configured_goal_days AS configured
      LEFT JOIN journees_vente AS d ON d.journee_id = configured.journee_id
      UNION
      SELECT d.journee_id, substr(COALESCE(d.date, ''), 1, 10) AS journee_date
      FROM journees_vente AS d
      JOIN missions_vente AS m ON m.mission_id = d.mission_id
      WHERE substr(COALESCE(d.date, ''), 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND substr(COALESCE(d.date, ''), 1, 10) >= ?
        AND substr(COALESCE(d.date, ''), 1, 10) <= ?
        AND EXISTS (SELECT 1 FROM goal_types WHERE goal_types.mission_type = trim(COALESCE(m.type_evenement, '')))
    )`;
}

// Les anciens intitulés sont conservés dans le JSON source lors de l’import.
// Ils ne sont pas des colonnes physiques du schéma V3.
function collectiveGoalAmountSql(alias = "t") {
  return legacyTransactionAmountSql(alias);
}

function goalPeriod() {
  return { revenueCents: 0, cardCents: 0, cashCents: 0, otherCents: 0,
    bottles: { "50": 0, "20": 0 }, products: [] };
}

function parseGoalTicket(value) {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value || "[]") : value;
    return Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.items) ? parsed.items : [];
  } catch { return []; }
}

function addGoalProduct(period, item, inheritedFormat, inheritedQuantity, catalogueByCode) {
  if (typeof item === "string") item = { parfum_code: item };
  if (!item || typeof item !== "object") return;
  const format = Number(inheritedFormat || item.format_cl || 0);
  const quantity = Number(inheritedQuantity || item.quantite || 1);
  const code = String(item.parfum_code || item.sku_id || "").trim();
  const catalogue = catalogueByCode.get(code);
  const name = String(item.parfum_nom || item.label || catalogue?.parfum_nom || code).trim();
  if (![20, 50].includes(format) || !code || !Number.isFinite(quantity) || quantity <= 0) return;
  const key = `${format}|${code}`;
  let product = period.products.find((entry) => entry.key === key);
  if (!product) {
    product = { key, format_cl: format, code, name, quantity: 0 };
    period.products.push(product);
  }
  product.quantity += quantity;
  period.bottles[String(format)] += quantity;
}

function finalizeGoalPeriod(period) {
  const round = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
  period.revenue = round(period.revenueCents / 100);
  period.card = round(period.cardCents / 100);
  period.cash = round(period.cashCents / 100);
  period.other = round(period.otherCents / 100);
  delete period.revenueCents;
  delete period.cardCents;
  delete period.cashCents;
  delete period.otherCents;
  period.products.sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  return period;
}

async function readCollectiveGoal(url, env) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const goalId = String(url.searchParams.get("goal_id") || url.searchParams.get("goalId") || "").trim();
  if (!goalId || goalId.length > 128) return json({ ok: false, error: "invalid_goal_id" }, 400);
  try {
    const loaded = await loadCollectiveGoal(env, goalId);
    if (!loaded.ok) return json({ ok: false, error: loaded.error }, loaded.status);
    const { goal } = loaded;
    const today = currentParisDate();
    const total = collectiveGoalAmountSql("t");
    const [rows, eligibleDays] = await Promise.all([
      env.DB.prepare(`${collectiveGoalScopeCteSql()}
        SELECT COALESCE(t.user_id, '') AS user_id,
        COUNT(*) AS tickets,
        COALESCE(SUM(${centsSql(total)}), 0) AS total_cents,
        COALESCE(SUM(CASE WHEN d.journee_date = ? THEN ${centsSql(total)} ELSE 0 END), 0) AS daily_cents
      FROM transactions AS t
      JOIN eligible_goal_days AS d ON d.journee_id = t.journee_id
      WHERE ${collectiveGoalTransactionFilterSql("t")}
      GROUP BY COALESCE(t.user_id, '')`)
        .bind(JSON.stringify(goal.journeeIds), goal.id, goal.starts_on, goal.ends_on, today).all(),
      env.DB.prepare(`${collectiveGoalScopeCteSql()}
        SELECT COUNT(*) AS eligible_day_count FROM eligible_goal_days`)
        .bind(JSON.stringify(goal.journeeIds), goal.id, goal.starts_on, goal.ends_on).first()
    ]);
    const contributions = Object.fromEntries(goal.sellerIds.map((id) => [id, 0]));
    const dailyContributions = Object.fromEntries(goal.sellerIds.map((id) => [id, 0]));
    let amountCents = 0;
    let ticketCount = 0;
    for (const row of rows.results || []) {
      const totalCents = Number(row.total_cents) || 0;
      const dailyCents = Number(row.daily_cents) || 0;
      const userId = String(row.user_id || "");
      amountCents += totalCents;
      ticketCount += Number(row.tickets) || 0;
      if (Object.hasOwn(contributions, userId)) {
        contributions[userId] += totalCents;
        dailyContributions[userId] += dailyCents;
      }
    }
    for (const userId of goal.sellerIds) {
      contributions[userId] /= 100;
      dailyContributions[userId] /= 100;
    }
    const targetIndex = Math.min(goal.targets.length - 1,
      goal.targets.findIndex((target) => amountCents < Math.round(target * 100)) < 0
        ? goal.targets.length - 1
        : goal.targets.findIndex((target) => amountCents < Math.round(target * 100)));
    const target = goal.targets[targetIndex];
    const targetCents = Math.round(target * 100);
    const amount = amountCents / 100;
    return json({ ok: true, available: true, goal_id: goal.id, title: goal.title,
      starts_on: goal.starts_on, ends_on: goal.ends_on, targets: goal.targets,
      target_index: targetIndex + 1, target, complete: targetIndex === goal.targets.length - 1 && amountCents >= targetCents,
      amount, contributions, daily_contributions: dailyContributions, daily_date: today,
      percent: targetCents ? Math.floor(amountCents / targetCents * 100) : 0,
      remaining: Math.max(0, targetCents - amountCents) / 100,
      eligible_day_count: Number(eligibleDays?.eligible_day_count) || 0, transaction_count: ticketCount,
      updated_at: new Date().toISOString() });
  } catch {
    return json({ ok: false, error: "goal_data_unavailable" }, 503);
  }
}

async function readCollectiveGoalSellerDetails(url, env) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const goalId = String(url.searchParams.get("goal_id") || url.searchParams.get("goalId") || "").trim();
  const sellerId = String(url.searchParams.get("seller_id") || url.searchParams.get("sellerId") || "").trim();
  if (!goalId || goalId.length > 128 || !sellerId || sellerId.length > 128) {
    return json({ ok: false, error: "invalid_goal_or_seller" }, 400);
  }
  try {
    const loaded = await loadCollectiveGoal(env, goalId);
    if (!loaded.ok) return json({ ok: false, error: loaded.error }, loaded.status);
    const { goal } = loaded;
    if (!goal.sellerIds.includes(sellerId)) return json({ ok: false, error: "seller_not_available" }, 400);
    const [rows, catalogueRows] = await Promise.all([
      env.DB.prepare(`${collectiveGoalScopeCteSql()}
        SELECT t.user_id, t.journee_id, t.mode_paiement, t.paiement_statut,
          t.statut, ${collectiveGoalAmountSql("t")} AS goal_total,
          t.montant_esp, t.montant_cb, t.montant_chq, t.detail_ticket,
          d.journee_date
        FROM transactions AS t
        JOIN eligible_goal_days AS d ON d.journee_id = t.journee_id
        WHERE t.user_id = ? AND ${collectiveGoalTransactionFilterSql("t")}`)
        .bind(JSON.stringify(goal.journeeIds), goal.id, goal.starts_on, goal.ends_on, sellerId).all(),
      readEntityRows(env, "catalogue", "", [], 1000)
    ]);
    const catalogueByCode = new Map(catalogueRows.map((item) => [String(item.parfum_code || "").trim(), item]));
    const periods = { total: goalPeriod(), daily: goalPeriod() };
    const today = currentParisDate();
    for (const transaction of rows.results || []) {
      const amountCents = centsFromReadValue(transaction.goal_total);
      const targets = [periods.total];
      if (String(transaction.journee_date || "") === today) targets.push(periods.daily);
      const mode = String(transaction.mode_paiement || "").trim().toUpperCase();
      for (const period of targets) {
        period.revenueCents += amountCents;
        const splitValues = [transaction.montant_esp, transaction.montant_cb, transaction.montant_chq];
        if (mode === "MIXTE" && splitValues.some((value) => value !== "" && value !== null && value !== undefined)) {
          period.cashCents += centsFromReadValue(transaction.montant_esp);
          period.cardCents += centsFromReadValue(transaction.montant_cb);
          period.otherCents += centsFromReadValue(transaction.montant_chq);
        } else if (mode === "CB") period.cardCents += amountCents;
        else if (mode === "ESP") period.cashCents += amountCents;
        else period.otherCents += amountCents;
        for (const item of parseGoalTicket(transaction.detail_ticket)) {
          if (Array.isArray(item?.composition)) {
            for (const part of item.composition) addGoalProduct(period, part, Number(item.format_cl) || 20, 1, catalogueByCode);
          } else addGoalProduct(period, item, null, null, catalogueByCode);
        }
      }
    }
    Object.values(periods).forEach(finalizeGoalPeriod);
    return json({ ok: true, available: true, goal_id: goal.id, seller_id: sellerId,
      daily_date: today, periods });
  } catch {
    return json({ ok: false, error: "goal_seller_details_unavailable" }, 503);
  }
}

const quoteIdentifier = (identifier) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) throw new TypeError("invalid_column");
  return `"${identifier}"`;
};

function safeImportDiagnostic(error) {
  const message = String(error?.message || "").toLowerCase();
  if (/too many terms in compound select/.test(message)) return "sqlite_compound_select_limit";
  if (/too many sql variables|too many parameters/.test(message)) return "sqlite_bind_limit";
  if (/too many arguments on function/.test(message)) return "sqlite_function_argument_limit";
  if (/foreign key constraint failed/.test(message)) return "foreign_key_constraint";
  if (/no such (table|column)/.test(message)) return "schema_mismatch";
  if (/unique constraint|constraint failed/.test(message)) return "constraint_failed";
  if (/database is locked|database is busy/.test(message)) return "database_busy";
  return "database_operation_failed";
}

function normalizeTextValue(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("invalid_number");
    return String(value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value) || typeof value === "object") return JSON.stringify(value);
  throw new TypeError("invalid_value");
}

function moneyToCents(value, field) {
  if (typeof value !== "number" && typeof value !== "string") throw new TypeError(`invalid_money:${field}`);
  let text = String(value).trim().replace(/\s/g, "");
  if (text.includes(",") && !text.includes(".")) text = text.replace(",", ".");
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)) throw new TypeError(`invalid_money:${field}`);
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = (negative ? text.slice(1) : text).split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new TypeError(`invalid_money:${field}`);
  return negative ? -cents : cents;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function prepareSourceRow(tableName, input, overrides = {}) {
  const table = SOURCE_TABLES[tableName];
  if (!table || !input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("invalid_row");
  const combined = { ...input, ...overrides };
  const allowed = new Set(table.columns);
  const row = {};
  for (const column of table.columns) {
    if (combined[column] !== undefined) row[column] = normalizeTextValue(combined[column]);
  }
  if (!String(row[table.keyField] || "").trim()) throw new TypeError(`missing_key:${tableName}`);

  for (const field of MONEY_FIELDS[tableName] || []) {
    if (combined[field] !== undefined && combined[field] !== null && combined[field] !== "") {
      row[`_${field}_centimes`] = String(moneyToCents(combined[field], field));
    }
  }
  const unsupported = Object.keys(input).filter((key) => !allowed.has(key) &&
    !["lignes", "lines", "ventes_lignes", "ventesLignes", "paiement_repartition_prevue_json"].includes(key));
  if (unsupported.length) throw new TypeError(`unknown_column:${tableName}`);
  return row;
}

function makeInsert(tableName, row, { operationId, fingerprint } = {}) {
  const table = SOURCE_TABLES[tableName];
  const fields = Object.keys(row);
  if (tableName === "referentiel") fields.push("_source_record_key");
  fields.push("_source_row_number", "_source_values_json", "_source_import_id", "_revision");
  const values = fields.map((field) => {
    if (field === "_source_row_number") return "0";
    if (field === "_source_import_id") return "'api-v3'";
    if (field === "_revision") return "1";
    if (field === "_source_values_json") return "?";
    if (field === "_source_record_key") return "?";
    return "?";
  });
  const params = [...Object.values(row), JSON.stringify(row)];
  if (tableName === "referentiel") params.push(String(row._source_record_key || ""));
  const suffix = operationId
    ? ` WHERE EXISTS (SELECT 1 FROM sync_operations WHERE operation_id = ? AND payload_fingerprint = ?)`
    : "";
  if (operationId) params.push(operationId, fingerprint);
  return {
    sql: `INSERT INTO ${quoteIdentifier(tableName)} (${fields.map(quoteIdentifier).join(", ")}) SELECT ${values.join(", ")}${suffix}`,
    params
  };
}

function parseAuthorizedVendors(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function truthyDatabaseValue(value) {
  return ["true", "1", "oui", "yes"].includes(String(value ?? "").trim().toLowerCase());
}

function validateSaleShape(body, authUser) {
  const operationId = String(body?.operation_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) throw new TypeError("invalid_operation_id");
  const rawTransaction = body?.transaction;
  const rawLines = body?.lines;
  if (!rawTransaction || typeof rawTransaction !== "object" || Array.isArray(rawTransaction)) throw new TypeError("invalid_transaction");
  if (!Array.isArray(rawLines) || !rawLines.length || rawLines.length > MAX_SALE_LINES) throw new TypeError("invalid_lines");

  const transaction = prepareSourceRow("transactions", rawTransaction);
  if (String(transaction.user_id || "").trim() !== authUser.user_id) throw new TypeError("user_mismatch");
  const transactionId = String(transaction.transaction_id).trim();
  const eventId = String(transaction.mission_id || "").trim();
  const dayId = String(transaction.journee_id || "").trim();
  const stockId = String(transaction.stock_mission_id || "").trim();
  if (!eventId || !dayId || !stockId) throw new TypeError("sale_context_required");
  if (!transaction.date_heure || !Number.isFinite(Date.parse(transaction.date_heure))) throw new TypeError("invalid_sale_date");
  if (String(transaction.paiement_statut || "").trim().toUpperCase() !== "PAYE") throw new TypeError("payment_not_confirmed");
  if (!new Set(["validee", "valide"]).has(String(transaction.statut || "").trim().toLowerCase())) throw new TypeError("sale_not_finalized");

  if (!writeVenteShouldCreateStockMovementsForTransaction_(transaction)) throw new TypeError("sale_stock_movement_not_allowed");

  const paymentMode = String(transaction.mode_paiement || "").trim().toUpperCase();
  if (!new Set(["ESP", "ESPECES", "CHQ", "CHEQUE", "CB", "MIXTE"]).has(paymentMode)) throw new TypeError("unsupported_payment_mode");
  const provider = String(transaction.paiement_provider || "").trim().toUpperCase();
  const foreignTxId = String(transaction.sumup_foreign_tx_id || "").trim();
  const paymentAttemptId = String(body?.payment_attempt_id || "").trim();
  const usesSumup = provider === "SUMUP" || Boolean(foreignTxId);
  if (!new Set(["", "EXTERNE", "SUMUP"]).has(provider)) throw new TypeError("unsupported_payment_provider");
  if (usesSumup && (provider !== "SUMUP" || !foreignTxId || !paymentAttemptId || !["CB", "MIXTE"].includes(paymentMode))) {
    throw new TypeError("payment_verification_required");
  }
  if (!usesSumup && paymentAttemptId) throw new TypeError("payment_attempt_not_applicable");
  const expectedSource = usesSumup && paymentMode === "CB" ? "SUMUP"
    : paymentMode === "CB" ? "WEBAPP_CB_MANUEL"
    : paymentMode === "MIXTE" ? "WEBAPP_MIXTE"
      : ["CHQ", "CHEQUE"].includes(paymentMode) ? "WEBAPP_CHEQUE" : "WEBAPP_ESPECES";
  if (String(transaction.source || "").trim() !== expectedSource) throw new TypeError("payment_source_mismatch");
  const totalCents = moneyToCents(transaction.total_encaisse_ttc, "total_encaisse_ttc");
  if (totalCents <= 0) throw new TypeError("invalid_paid_total");
  if (paymentMode === "CB" && provider === "EXTERNE" && !String(transaction.note || "").trim()) {
    throw new TypeError("external_card_confirmation_required");
  }
  if (paymentMode === "CB" && !new Set(["EXTERNE", "SUMUP"]).has(provider)) {
    throw new TypeError("payment_verification_required");
  }

  const lines = rawLines.map((input) => {
    const line = prepareSourceRow("ventes_lignes", input);
    if (String(line.transaction_id || "").trim() !== transactionId) throw new TypeError("line_transaction_mismatch");
    for (const [field, expected] of [["mission_id", eventId], ["journee_id", dayId], ["stock_mission_id", stockId]]) {
      if (String(line[field] || "").trim() !== expected) throw new TypeError(`line_${field}_mismatch`);
    }
    if (!String(line.sku_id || "").trim()) throw new TypeError("line_sku_required");
    const quantity = Number(line.quantite);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new TypeError("invalid_line_quantity");
    if (new Set(["annule", "annulee", "annulee", "cancelled", "canceled"]).has(String(line.statut || "").trim().toLowerCase())) {
      throw new TypeError("cancelled_line");
    }
    if (!writeVenteShouldCreateStockMovementForLine_(line)) throw new TypeError("line_stock_movement_not_allowed");
    return line;
  });
  if (new Set(lines.map((line) => line.ligne_id)).size !== lines.length) throw new TypeError("duplicate_line_id");

  if (paymentMode === "MIXTE") {
    const cash = moneyToCents(transaction.montant_esp ?? 0, "montant_esp");
    const card = moneyToCents(transaction.montant_cb ?? 0, "montant_cb");
    const cheque = moneyToCents(transaction.montant_chq ?? 0, "montant_chq");
    if (cash < 0 || card < 0 || cheque < 0 || cash + card + cheque !== totalCents || [cash, card, cheque].filter((part) => part > 0).length < 2) {
      throw new TypeError("invalid_mixed_payment");
    }
    if (card > 0 && !new Set(["EXTERNE", "SUMUP"]).has(provider)) throw new TypeError("payment_verification_required");
    if (card > 0 && provider === "EXTERNE" && !String(transaction.note || "").trim()) throw new TypeError("external_card_confirmation_required");
    if (card === 0 && new Set(["EXTERNE", "SUMUP"]).has(provider)) throw new TypeError("payment_provider_mismatch");
  }

  const lineCatalogCents = lines.reduce((sum, line) => {
    if (line.total_catalogue_ligne_ttc === undefined) throw new TypeError("line_total_required");
    return sum + moneyToCents(line.total_catalogue_ligne_ttc, "line_total");
  }, 0);
  if (transaction.total_catalogue_ttc !== undefined &&
      lineCatalogCents !== moneyToCents(transaction.total_catalogue_ttc, "total_catalogue_ttc")) {
    throw new TypeError("sale_line_total_mismatch");
  }
  if (transaction.remise_totale !== undefined) {
    const discountCents = moneyToCents(transaction.remise_totale, "remise_totale");
    if (discountCents < 0 || lineCatalogCents - discountCents !== totalCents) throw new TypeError("sale_discount_mismatch");
  }

  const lineIds = lines.map((line) => String(line.ligne_id).trim());
  const movements = lines.map((line, index) => {
    const movementId = `MVT_${line.ligne_id}_VENTE`;
    return prepareSourceRow("mouvements_stock", {
      mouvement_stock_id: movementId,
      date_heure: transaction.date_heure,
      mission_id: eventId,
      stock_mission_id: stockId,
      journee_id: dayId,
      type_mouvement: "vente",
      sens: "SORTIE",
      sku_id: line.sku_id,
      parfum_code: line.parfum_code || "",
      parfum_nom: line.parfum_nom || "",
      format_cl: line.format_cl || "",
      quantite: line.quantite,
      source: transaction.source || "WEBAPP",
      source_id: transaction.source_id || transactionId,
      transaction_id: transactionId,
      ligne_id: line.ligne_id,
      statut: "valide",
      note: line.note || "",
      user_id: authUser.user_id,
      created_at: line.created_at || transaction.created_at || transaction.date_heure,
      updated_at: transaction.updated_at || transaction.date_heure
    });
  });
  if (new Set(movements.map((movement) => movement.mouvement_stock_id)).size !== lines.length || lineIds.length !== lines.length) {
    throw new TypeError("duplicate_movement_id");
  }
  const sumupAmountCents = paymentMode === "CB" ? totalCents
    : paymentMode === "MIXTE" ? moneyToCents(transaction.montant_cb ?? 0, "montant_cb") : 0;
  return { operationId, paymentAttemptId: usesSumup ? paymentAttemptId : "", sumupAmountCents,
    foreignTxId, transaction, lines, movements, eventId, dayId, stockId, transactionId };
}

function saleContextGuardSql() {
  return `EXISTS (
    SELECT 1 FROM utilisateurs u, journees_vente j, missions_stock s
    WHERE u.user_id = ? AND lower(coalesce(u.actif,'')) IN ('true','1','oui','yes')
      AND lower(coalesce(u.role,'')) IN ('admin','vendeur')
      AND lower(coalesce(u.role,'')) = ?
      AND j.journee_id = ? AND coalesce(j.mission_id,'') = ?
      AND coalesce(j.stock_mission_id,'') = ?
      AND lower(coalesce(j.statut,'')) NOT LIKE '%clotur%'
      AND lower(coalesce(j.statut,'')) NOT LIKE '%annul%'
      AND coalesce(j.closed_at,'') = ''
      AND (
        EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(j.vendeurs_autorises) THEN j.vendeurs_autorises ELSE '[]' END) vendor
          WHERE coalesce(json_extract(vendor.value,'$.user_id'), vendor.value) = ?
        )
        OR (NOT json_valid(j.vendeurs_autorises)
          AND trim(coalesce(j.vendeurs_autorises,'')) = u.user_id)
      )
      AND s.mission_id = ?
      AND lower(coalesce(s.statut,'')) NOT LIKE '%clotur%'
      AND lower(coalesce(s.statut,'')) NOT LIKE '%annul%'
      AND coalesce(s.closed_at,'') = ''
      AND (lower(coalesce(s.stock_prepare,'')) IN ('true','1','oui','yes') OR lower(coalesce(s.statut,'')) IN ('pret','en_cours'))
  )`;
}

function saleStockAvailabilitySql(stockId, dayId, skuExpression, skuParams = []) {
  const dayExpr = (alias) => `coalesce(nullif(trim(${alias}.to_journee_id), ''), trim(coalesce(${alias}.journee_id, '')))`;
  const stockExpr = (alias) => `coalesce(nullif(trim(${alias}.stock_mission_id), ''), trim(coalesce(${alias}.mission_id, '')))`;
  const typeExpr = (alias) => `lower(trim(coalesce(${alias}.type_mouvement, '')))`;
  const statusExpr = (alias) => `lower(trim(coalesce(${alias}.statut, '')))`;
  const active = (alias) => `${statusExpr(alias)} NOT IN ('annule', 'annulee', 'refuse', 'refusee', 'brouillon')`;
  const reportTypes = "('report_cloture', 'report', 'stock_report')";
  const bindings = [];
  const addReportExists = (alias) => {
    bindings.push(stockId, dayId);
    return `EXISTS (
      SELECT 1 FROM mouvements_stock ${alias}
      WHERE ${stockExpr(alias)} = ? AND ${active(alias)}
        AND ${dayExpr(alias)} = ? AND ${typeExpr(alias)} IN ${reportTypes}
    )`;
  };
  const addFirstDay = () => {
    bindings.push(stockId, dayId);
    return `(SELECT first_day.journee_id FROM journees_vente first_day
      WHERE trim(coalesce(first_day.stock_mission_id, '')) = ?
      ORDER BY coalesce(first_day.date, ''), first_day.journee_id LIMIT 1) = ?`;
  };
  const addPreparationExists = (alias) => {
    bindings.push(stockId, ...skuParams, dayId);
    return `EXISTS (
      SELECT 1 FROM mouvements_stock ${alias}
      WHERE ${stockExpr(alias)} = ? AND trim(coalesce(${alias}.sku_id, '')) = ${skuExpression}
        AND ${active(alias)} AND ${typeExpr(alias)} = 'preparation'
        AND (trim(coalesce(${alias}.journee_id, '')) = '' OR ${alias}.journee_id = ?)
    )`;
  };

  const opening = `(${addReportExists("opening_report")} OR (${addFirstDay()} AND ${addPreparationExists("opening_preparation")}))`;
  bindings.push(dayId);
  const reportOpening = `(${dayExpr("m")} = ? AND ${typeExpr("m")} IN ${reportTypes})`;

  bindings.push(dayId);
  const reportForDay = addReportExists("report_check");
  const firstDay = addFirstDay();
  bindings.push(dayId);
  const preparationOpening = `(${dayExpr("m")} = ? AND NOT ${reportForDay} AND ${firstDay}
    AND ${typeExpr("m")} = 'preparation'
    AND (trim(coalesce(m.journee_id, '')) = '' OR m.journee_id = ?))`;

  bindings.push(dayId);
  const sameDayNonReport = `(${dayExpr("m")} = ? AND ${typeExpr("m")} NOT IN ${reportTypes})`;

  bindings.push(stockId, ...skuParams);
  const sql = `SELECT CASE WHEN ${opening} THEN coalesce(sum(CASE
    WHEN ${reportOpening} THEN coalesce(cast(nullif(m.quantite, '') AS REAL), 0)
    WHEN ${preparationOpening} THEN coalesce(cast(nullif(m.quantite, '') AS REAL), 0)
    WHEN ${sameDayNonReport} THEN CASE
      WHEN ${typeExpr("m")} IN ('preparation', 'cloture_compte') THEN 0
      WHEN ${typeExpr("m")} = 'vente' OR lower(trim(coalesce(m.sens, ''))) = 'sortie'
        OR ${typeExpr("m")} IN ('perte', 'casse', 'sortie_stock')
        THEN -coalesce(cast(nullif(m.quantite, '') AS REAL), 0)
      WHEN lower(trim(coalesce(m.sens, ''))) = 'entree'
        OR ${typeExpr("m")} IN ('reappro', 'reapprovisionnement', 'entree_stock')
        THEN coalesce(cast(nullif(m.quantite, '') AS REAL), 0)
      ELSE 0 END
    ELSE 0 END), 0) ELSE NULL END
    FROM mouvements_stock m
    WHERE ${stockExpr("m")} = ? AND trim(coalesce(m.sku_id, '')) = ${skuExpression} AND ${active("m")}`;
  return { sql, params: bindings };
}

function saleStockGuardSql(sale) {
  const stockId = String(sale.stockId || "");
  const dayId = String(sale.dayId || "");
  const quantitiesBySku = new Map();
  for (const line of sale.lines) {
    const skuId = String(line.sku_id || "").trim();
    quantitiesBySku.set(skuId, (quantitiesBySku.get(skuId) || 0) + Number(line.quantite));
  }

  const checks = [];
  const bindings = [];
  for (const [skuId, requiredQuantity] of quantitiesBySku) {
    const availability = saleStockAvailabilitySql(stockId, dayId, "?", [skuId]);
    bindings.push(...availability.params, requiredQuantity);
    checks.push(`(${availability.sql}) >= ?`);
  }
  return { sql: checks.join(" AND ") || "0 = 1", params: bindings };
}

function feeContextGuardSql(fee, authUser) {
  const dayId = String(fee.journee_id || "").trim();
  const stockId = String(fee.stock_mission_id || "").trim();
  const feeMissionId = String(fee.mission_id || "").trim();
  const eventId = String(fee.evenement_id ||
    (feeMissionId && feeMissionId !== stockId ? feeMissionId : "")).trim();
  const vendorScope = (alias) => `EXISTS (
    SELECT 1 FROM json_each(CASE WHEN json_valid(${alias}.vendeurs_autorises)
      THEN ${alias}.vendeurs_autorises ELSE '[]' END) AS fee_vendor
    WHERE coalesce(json_extract(fee_vendor.value, '$.user_id'), fee_vendor.value) = ?
  )`;
  const authorized = (alias, params) => {
    if (authUser.role !== "vendeur") return "1 = 1";
    params.push(authUser.user_id);
    return vendorScope(alias);
  };

  const params = [];
  let contextSql;
  if (dayId) {
    const conditions = ['d.journee_id = ?'];
    params.push(dayId);
    if (stockId) { conditions.push("d.stock_mission_id = ?"); params.push(stockId); }
    if (eventId) { conditions.push("d.mission_id = ?"); params.push(eventId); }
    conditions.push(authorized("d", params));
    contextSql = `EXISTS (SELECT 1 FROM journees_vente AS d WHERE ${conditions.join(" AND ")})`;
  } else if (stockId && eventId) {
    const scope = authorized("d", params);
    contextSql = `EXISTS (SELECT 1 FROM journees_vente AS d
      WHERE d.stock_mission_id = ? AND d.mission_id = ? AND ${scope})`;
    params.unshift(stockId, eventId);
  } else if (stockId) {
    const scope = authorized("d", params);
    contextSql = `EXISTS (SELECT 1 FROM missions_stock AS s
      WHERE s.mission_id = ? AND (${authUser.role === "vendeur"
        ? `EXISTS (SELECT 1 FROM journees_vente AS d WHERE d.stock_mission_id = s.mission_id AND ${scope})`
        : "1 = 1"}))`;
    params.unshift(stockId);
  } else if (eventId) {
    const scope = authorized("d", params);
    contextSql = `EXISTS (SELECT 1 FROM missions_vente AS e
      WHERE e.mission_id = ? AND (${authUser.role === "vendeur"
        ? `EXISTS (SELECT 1 FROM journees_vente AS d WHERE d.mission_id = e.mission_id AND ${scope})`
        : "1 = 1"}))`;
    params.unshift(eventId);
  } else {
    return { sql: "0 = 1", params: [] };
  }

  return {
    sql: `EXISTS (SELECT 1 FROM utilisateurs AS u
      WHERE u.user_id = ? AND lower(coalesce(u.actif, '')) IN ('true','1','oui','yes')
        AND CASE lower(trim(coalesce(u.role, '')))
          WHEN 'administrateur' THEN 'admin' WHEN 'administrator' THEN 'admin'
          WHEN 'seller' THEN 'vendeur' ELSE lower(trim(coalesce(u.role, ''))) END = ?) AND ${contextSql}`,
    params: [authUser.user_id, authUser.role, ...params]
  };
}

function validateFeeBundle(body, authUser) {
  const operationId = String(body?.operation_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) throw new TypeError("invalid_operation_id");
  const raw = body?.frais || body?.row || body?.data;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("invalid_fee");
  const rawFee = { ...raw };
  delete rawFee._server_revision;
  const expectedRaw = body.expected_revision ?? raw._server_revision ?? 0;
  const expectedRevision = Number(expectedRaw);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision > 1000000000) {
    throw new TypeError("invalid_expected_revision");
  }
  const feeId = String(rawFee.frais_id || "").trim();
  if (!feeId || feeId.length > 128) throw new TypeError("fee_id_required");
  const suppliedUserId = String(rawFee.user_id || "").trim();
  if (suppliedUserId && suppliedUserId !== authUser.user_id) throw new TypeError("user_mismatch");
  const amountInput = rawFee.montant_ttc ?? rawFee.montant;
  if (amountInput === undefined || amountInput === null || String(amountInput).trim() === "") {
    throw new TypeError("fee_amount_required");
  }
  const amountCents = moneyToCents(amountInput, "montant_ttc");
  if (amountCents < 0) throw new TypeError("invalid_fee_amount");
  if (rawFee.montant_ttc !== undefined && rawFee.montant !== undefined &&
      moneyToCents(rawFee.montant, "montant") !== moneyToCents(rawFee.montant_ttc, "montant_ttc")) {
    throw new TypeError("fee_amount_mismatch");
  }
  for (const field of ["montant_ht", "montant_tva"]) {
    if (rawFee[field] !== undefined && rawFee[field] !== null && String(rawFee[field]).trim() !== "") {
      moneyToCents(rawFee[field], field);
    }
  }
  if (rawFee.date && !Number.isFinite(Date.parse(String(rawFee.date)))) throw new TypeError("invalid_fee_date");

  const feeContext = {
    mission_id: String(rawFee.mission_id || rawFee.evenement_id || "").trim(),
    evenement_id: String(rawFee.evenement_id || "").trim(),
    stock_mission_id: String(rawFee.stock_mission_id || "").trim(),
    journee_id: String(rawFee.journee_id || "").trim()
  };
  if (![feeContext.mission_id, feeContext.stock_mission_id, feeContext.journee_id].some(Boolean)) {
    throw new TypeError("fee_context_required");
  }
  if (Object.values(feeContext).some((value) => value.length > 128)) throw new TypeError("invalid_fee_context");

  const now = new Date().toISOString();
  const canonicalInput = { ...rawFee, user_id: authUser.user_id };
  canonicalInput.montant_ttc = (amountCents / 100).toFixed(2);
  delete canonicalInput.montant;
  if (!String(canonicalInput.source || "").trim()) canonicalInput.source = "WEBAPP_V3";
  delete canonicalInput.updated_at;
  const fingerprintPayload = canonicalize({ frais: canonicalInput, expected_revision: expectedRevision });
  const fee = prepareSourceRow("frais", {
    ...canonicalInput,
    mission_id: feeContext.mission_id || rawFee.mission_id || "",
    created_at: String(rawFee.created_at || now),
    updated_at: now
  });
  return {
    operationId, fee, feeId, expectedRevision,
    fingerprintPayload, feeContext
  };
}

function makeFeeUpsert(fee, operationId, fingerprint, expectedRevision) {
  const fields = Object.keys(fee);
  const insertFields = [...fields, "_source_row_number", "_source_values_json", "_source_import_id", "_revision"];
  const values = [...fields.map(() => "?"), "0", "?", "'api-v3'", "1"];
  const updates = fields.filter((field) => field !== "created_at")
    .map((field) => `${quoteIdentifier(field)} = excluded.${quoteIdentifier(field)}`);
  updates.push('"_source_values_json" = excluded."_source_values_json"');
  updates.push('"_source_import_id" = \'api-v3\'');
  updates.push('"_revision" = "frais"."_revision" + 1');
  return {
    sql: `INSERT INTO "frais" (${insertFields.map(quoteIdentifier).join(", ")})
      SELECT ${values.join(", ")}
      WHERE EXISTS (SELECT 1 FROM sync_operations WHERE operation_id = ?
        AND payload_fingerprint = ? AND status = 'pending')
      ON CONFLICT("frais_id") DO UPDATE SET ${updates.join(", ")}
      WHERE "frais"."_revision" = ?`,
    params: [...Object.values(fee), JSON.stringify(fee), operationId, fingerprint, expectedRevision]
  };
}

// Corrections append-only, réservées à la préproduction et à une session administrateur.
async function saveAdminStockAdjustment(request, env, user) {
  if (user?.role !== "admin") return json({ ok: false, error: "admin_only" }, 403);
  if (env.ENVIRONMENT !== "development" || env.ADMIN_STOCK_ADJUSTMENTS_ENABLED !== "true") {
    return json({ ok: false, error: "admin_stock_adjustments_disabled" }, 503);
  }
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  let body;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 4096) return json({ ok: false, error: "payload_too_large" }, 413);
    body = JSON.parse(raw);
  } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const operationId = String(body?.operation_id || "").trim();
  const referenceId = String(body?.reference_movement_id || "").trim();
  const reason = String(body?.reason || "").trim();
  const direction = String(body?.direction || "");
  const quantity = Number(body?.quantity);
  const revision = Number(body?.expected_revision);
  if (body?.confirmed !== true || !/^[A-Za-z0-9._:-]{8,128}$/.test(operationId) ||
      !referenceId || referenceId.length > 128 || reason.length < 5 || reason.length > 200 ||
      !["entree", "sortie"].includes(direction) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000 ||
      !Number.isSafeInteger(revision) || revision < 1) {
    return json({ ok: false, error: "invalid_stock_adjustment" }, 400);
  }
  const payload = { reference_movement_id: referenceId, expected_revision: revision, direction, quantity, reason };
  const fingerprint = await sha256(JSON.stringify(canonicalize(payload)));
  const digest = await sha256(operationId);
  const movementId = "MVT_ADMIN_" + digest.slice(0, 32);
  const auditId = "audit_stock_" + digest.slice(0, 32);
  const now = new Date().toISOString();
  const readReceipt = () => env.DB.prepare("SELECT operation_type,user_id,payload_fingerprint,status,result_json,server_cursor FROM sync_operations WHERE operation_id = ?")
    .bind(operationId).first();
  const receiptResponse = (receipt, idempotent) => {
    if (receipt.operation_type !== "admin.stock_adjustment" || receipt.user_id !== user.user_id ||
        receipt.payload_fingerprint !== fingerprint || receipt.status !== "confirmed") {
      return json({ ok: false, error: "idempotency_conflict" }, 409);
    }
    return json({ ok: true, status: "confirmed", idempotent, ...JSON.parse(receipt.result_json),
      server_cursor: Number(receipt.server_cursor || 0) });
  };
  try {
    const previous = await readReceipt();
    if (previous) return receiptResponse(previous, true);
    const ref = await env.DB.prepare(`SELECT m.stock_mission_id,m.journee_id,m.sku_id,m.parfum_code,m.parfum_nom,m.format_cl,
        d.mission_id FROM mouvements_stock m
      JOIN journees_vente d ON d.journee_id = m.journee_id AND d.stock_mission_id = m.stock_mission_id
      JOIN missions_stock s ON s.mission_id = m.stock_mission_id
      JOIN catalogue c ON c.sku_id = m.sku_id
      WHERE m.mouvement_stock_id = ? AND m._revision = ? LIMIT 1`).bind(referenceId, revision).first();
    if (!ref || !ref.stock_mission_id || !ref.journee_id || !ref.sku_id) {
      return json({ ok: false, error: "stock_reference_conflict" }, 409);
    }
    const availability = saleStockAvailabilitySql(ref.stock_mission_id, ref.journee_id, "?", [ref.sku_id]);
    const guard = `EXISTS (SELECT 1 FROM utilisateurs u
      JOIN mouvements_stock m ON m.mouvement_stock_id = ? AND m._revision = ?
      JOIN journees_vente d ON d.journee_id = m.journee_id AND d.stock_mission_id = m.stock_mission_id
      JOIN missions_stock s ON s.mission_id = d.stock_mission_id
      WHERE u.user_id = ? AND lower(trim(coalesce(u.role,''))) IN ('admin','administrateur','administrator')
        AND lower(coalesce(u.actif,'')) IN ('true','1','oui','yes')
        AND m.stock_mission_id = ? AND m.journee_id = ? AND m.sku_id = ? AND d.mission_id = ?
        AND coalesce(d.closed_at,'') = '' AND coalesce(s.closed_at,'') = ''
        AND lower(coalesce(d.statut,'')) NOT LIKE '%clotur%' AND lower(coalesce(d.statut,'')) NOT LIKE '%annul%'
        AND lower(coalesce(s.statut,'')) NOT LIKE '%clotur%' AND lower(coalesce(s.statut,'')) NOT LIKE '%annul%'
        AND (${availability.sql}) >= ?)`;
    const guardParams = [referenceId, revision, user.user_id, ref.stock_mission_id, ref.journee_id, ref.sku_id,
      ref.mission_id, ...availability.params, direction === "sortie" ? quantity : 0];
    const movement = prepareSourceRow("mouvements_stock", {
      mouvement_stock_id: movementId, date_heure: now, mission_id: ref.mission_id,
      stock_mission_id: ref.stock_mission_id, journee_id: ref.journee_id, sku_id: ref.sku_id,
      parfum_code: ref.parfum_code || "", parfum_nom: ref.parfum_nom || "", format_cl: ref.format_cl || "",
      type_mouvement: direction === "entree" ? "entree_stock" : "sortie_stock",
      sens: direction === "entree" ? "ENTREE" : "SORTIE", quantite: quantity,
      source: "ADMIN_CORRECTION", source_id: referenceId, user_id: user.user_id, statut: "valide"
    });
    const insert = makeInsert("mouvements_stock", movement);
    const result = JSON.stringify({ mouvement_stock_id: movementId, audit_id: auditId });
    const pending = "EXISTS (SELECT 1 FROM sync_operations WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending')";
    const statements = [
      env.DB.prepare(`INSERT OR IGNORE INTO sync_operations
        (operation_id,operation_type,user_id,payload_json,payload_fingerprint,status,result_json,created_at,updated_at,server_cursor)
        SELECT ?,'admin.stock_adjustment',?,?,?,'pending',?,?,?,NULL WHERE ${guard}`)
        .bind(operationId, user.user_id, JSON.stringify(payload), fingerprint, result, now, now, ...guardParams),
      env.DB.prepare(insert.sql + " WHERE " + pending).bind(...insert.params, operationId, fingerprint),
      env.DB.prepare(`INSERT INTO admin_data_audit
        (change_id,user_id,changed_at,table_name,record_id,operation,old_values_json,new_values_json,reason,result)
        SELECT ?,?,?,'mouvements_stock',?,'create','{}',?,?,'success' WHERE ${pending}`)
        .bind(auditId, user.user_id, now, movementId, JSON.stringify(movement), reason, operationId, fingerprint),
      env.DB.prepare(`INSERT INTO change_log (entity_type,record_id,change_type,revision,changed_at,operation_id)
        SELECT 'mouvements_stock',?,'create',1,?,? WHERE ${pending}`)
        .bind(movementId, now, operationId, operationId, fingerprint),
      env.DB.prepare(`UPDATE sync_operations SET status = 'confirmed', updated_at = ?,
        server_cursor = (SELECT max(cursor) FROM change_log WHERE operation_id = ?)
        WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending'`)
        .bind(now, operationId, operationId, fingerprint)
    ];
    const results = await env.DB.batch(statements);
    const receipt = await readReceipt();
    if (!receipt) return json({ ok: false, error: "stock_adjustment_conflict" }, 409);
    return receiptResponse(receipt, Number(results?.[0]?.meta?.changes || 0) === 0);
  } catch { return json({ ok: false, error: "stock_adjustment_unavailable" }, 503); }
}

async function saveFeeBundle(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.BUSINESS_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "business_write_disabled" }, 503);
  }
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_FEE_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  let fee;
  try { fee = validateFeeBundle(body, authUser); }
  catch (error) {
    const code = String(error?.message || "invalid_fee").split(":")[0];
    return json({ ok: false, error: code }, 400);
  }

  const payloadJson = JSON.stringify(canonicalize({ frais: fee.fee, expected_revision: fee.expectedRevision }));
  const fingerprint = await sha256(JSON.stringify(fee.fingerprintPayload));
  const now = new Date().toISOString();
  const resultJson = JSON.stringify({ frais_id: fee.feeId, revision: fee.expectedRevision + 1,
    created_at: fee.fee.created_at, updated_at: fee.fee.updated_at });
  const contextGuard = feeContextGuardSql(fee.feeContext, authUser);
  const revisionGuard = fee.expectedRevision === 0
    ? { sql: "NOT EXISTS (SELECT 1 FROM frais WHERE frais_id = ?)", params: [fee.feeId] }
    : { sql: `EXISTS (SELECT 1 FROM frais WHERE frais_id = ? AND _revision = ?
        AND (? = 'admin' OR coalesce(user_id, '') = ?))`,
      params: [fee.feeId, fee.expectedRevision, authUser.role, authUser.user_id] };
  const upsert = makeFeeUpsert(fee.fee, fee.operationId, fingerprint, fee.expectedRevision);
  const statements = [
    env.DB.prepare(`INSERT OR IGNORE INTO sync_operations
      (operation_id, operation_type, user_id, payload_json, payload_fingerprint, status, result_json, created_at, updated_at, server_cursor)
      SELECT ?, 'fee.upsert', ?, ?, ?, 'pending', ?, ?, ?, NULL
      WHERE ${contextGuard.sql} AND ${revisionGuard.sql}`)
      .bind(fee.operationId, authUser.user_id, payloadJson, fingerprint, resultJson, now, now,
        ...contextGuard.params, ...revisionGuard.params),
    env.DB.prepare(upsert.sql).bind(...upsert.params),
    env.DB.prepare(`INSERT INTO change_log
      (entity_type, record_id, change_type, revision, changed_at, operation_id)
      SELECT 'frais', f.frais_id, ?, f._revision, ?, ? FROM frais AS f
      WHERE f.frais_id = ? AND f.updated_at = ?
        AND EXISTS (SELECT 1 FROM sync_operations WHERE operation_id = ?
          AND payload_fingerprint = ? AND status = 'pending')`)
      .bind(fee.expectedRevision === 0 ? "create" : "upsert", now, fee.operationId,
        fee.feeId, fee.fee.updated_at, fee.operationId, fingerprint),
    env.DB.prepare(`UPDATE sync_operations SET status = 'confirmed', result_json = ?,
      server_cursor = (SELECT max(cursor) FROM change_log WHERE operation_id = ?), updated_at = ?
      WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending'
        AND EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)`)
      .bind(resultJson, fee.operationId, now, fee.operationId, fingerprint, fee.operationId),
    env.DB.prepare(`DELETE FROM sync_operations WHERE operation_id = ? AND status = 'pending'
      AND NOT EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)`)
      .bind(fee.operationId, fee.operationId)
  ];

  let batchResults;
  try { batchResults = await env.DB.batch(statements); }
  catch { return json({ ok: false, error: "fee_write_failed" }, 503); }

  try {
    const existingOperation = await env.DB.prepare(`SELECT operation_type, user_id, payload_fingerprint,
      status, result_json, server_cursor FROM sync_operations WHERE operation_id = ?`)
      .bind(fee.operationId).first();
    if (existingOperation) {
      if (existingOperation.operation_type !== "fee.upsert" || existingOperation.user_id !== authUser.user_id ||
          existingOperation.payload_fingerprint !== fingerprint || existingOperation.status !== "confirmed") {
        return json({ ok: false, error: "idempotency_conflict" }, 409);
      }
      const idempotent = Number(batchResults?.[0]?.meta?.changes || 0) === 0;
      return json({ ok: true, status: "confirmed", idempotent,
        ...(existingOperation.result_json ? JSON.parse(existingOperation.result_json) : {}),
        server_cursor: Number(existingOperation.server_cursor || 0) });
    }

    const context = await env.DB.prepare(`SELECT CASE WHEN ${contextGuard.sql} THEN 1 ELSE 0 END AS valid`)
      .bind(...contextGuard.params).first();
    if (!context?.valid) return json({ ok: false, error: "fee_context_not_found" }, 404);
    const existingFee = await env.DB.prepare("SELECT user_id FROM frais WHERE frais_id = ? LIMIT 1")
      .bind(fee.feeId).first();
    if (existingFee && authUser.role === "vendeur" && String(existingFee.user_id || "") !== authUser.user_id) {
      return json({ ok: false, error: "fee_not_authorized" }, 403);
    }
    return json({ ok: false, error: existingFee ? "fee_revision_conflict" : "fee_write_conflict" }, 409);
  } catch {
    return json({ ok: false, error: "fee_write_unavailable" }, 503);
  }
}

const CLOSURE_TRANSIENT_FIELDS = new Set([
  "_server_revision", "user_id", "user_nom", "evenement_id", "nb_transactions", "paiements",
  "stock_initial_total", "stock_vendu_total", "stock_theorique_total", "stock_compte_total",
  "stock_ecart_total", "stock_lignes"
]);

function closureSourceRow(tableName, input, extras = []) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("invalid_closure_row");
  const table = SOURCE_TABLES[tableName];
  if (!table) throw new TypeError("invalid_closure_table");
  const allowed = new Set([...table.columns, ...CLOSURE_TRANSIENT_FIELDS, ...extras]);
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new TypeError(`unknown_column:${tableName}`);
  const projected = Object.fromEntries(table.columns.filter((key) => input[key] !== undefined).map((key) => [key, input[key]]));
  return prepareSourceRow(tableName, projected);
}

function closureRevision(value, field) {
  const revision = Number(value ?? 0);
  if (!Number.isSafeInteger(revision) || revision < 0 || revision > 1000000000) {
    throw new TypeError(`invalid_${field}_revision`);
  }
  return revision;
}

function closureContextGuardSql(closure, authUser) {
  const assignment = authUser.role === "vendeur"
    ? `EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(d.vendeurs_autorises)
        THEN d.vendeurs_autorises ELSE '[]' END) AS v
        WHERE coalesce(json_extract(v.value, '$.user_id'), v.value) = ?)`
    : "1 = 1";
  return {
    sql: `EXISTS (SELECT 1 FROM utilisateurs AS u
      JOIN journees_vente AS d ON d.journee_id = ?
      JOIN missions_stock AS s ON s.mission_id = d.stock_mission_id
      WHERE u.user_id = ? AND lower(coalesce(u.actif,'')) IN ('true','1','oui','yes')
        AND lower(trim(coalesce(u.role,''))) = ?
        AND d.stock_mission_id = ? AND d.mission_id = ?
        AND lower(trim(coalesce(d.statut,''))) NOT IN ('cloture','cloturee','annule','annulee')
        AND coalesce(d.closed_at,'') = ''
        AND NOT EXISTS (SELECT 1 FROM clotures_journees AS c
          WHERE (c.salon_id = d.journee_id OR c.journee_id = d.journee_id)
            AND lower(trim(coalesce(c.statut,''))) IN ('cloture','cloturee'))
        AND ${assignment})`,
    params: [closure.dayId, authUser.user_id, authUser.role, closure.stockId, closure.eventId,
      ...(authUser.role === "vendeur" ? [authUser.user_id] : [])]
  };
}

function closureRevisionGuard(tableName, keyField, keyValue, revision) {
  if (revision === 0) return { sql: `NOT EXISTS (SELECT 1 FROM ${quoteIdentifier(tableName)} WHERE ${quoteIdentifier(keyField)} = ?)`, params: [keyValue] };
  return { sql: `EXISTS (SELECT 1 FROM ${quoteIdentifier(tableName)} WHERE ${quoteIdentifier(keyField)} = ? AND "_revision" = ?)`, params: [keyValue, revision] };
}

function makeClosureUpsert(tableName, row, operationId, fingerprint, expectedRevision, preserveSource = false) {
  const table = SOURCE_TABLES[tableName];
  const keyField = table.keyField;
  const fields = Object.keys(row);
  const insertFields = [...fields, "_source_row_number", "_source_values_json", "_source_import_id", "_revision"];
  const values = [...fields.map(() => "?"), "0", "?", "'api-v3'", "1"];
  const updates = fields.filter((field) => field !== "created_at")
    .map((field) => `${quoteIdentifier(field)} = excluded.${quoteIdentifier(field)}`);
  if (!preserveSource) {
    updates.push('"_source_values_json" = excluded."_source_values_json"');
    updates.push('"_source_import_id" = \'api-v3\'');
  }
  updates.push(`${quoteIdentifier("_revision")} = ${quoteIdentifier(tableName)}.${quoteIdentifier("_revision")} + 1`);
  return {
    sql: `INSERT INTO ${quoteIdentifier(tableName)} (${insertFields.map(quoteIdentifier).join(", ")})
      SELECT ${values.join(", ")} WHERE EXISTS (SELECT 1 FROM sync_operations
        WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending')
      ON CONFLICT(${quoteIdentifier(keyField)}) DO UPDATE SET ${updates.join(", ")}
      WHERE ${quoteIdentifier(tableName)}.${quoteIdentifier("_revision")} = ?`,
    params: [...Object.values(row), JSON.stringify(row), operationId, fingerprint, expectedRevision]
  };
}

function validateClosureBundle(body, authUser) {
  const operationId = String(body?.operation_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) throw new TypeError("invalid_operation_id");
  const rawClosure = body?.cloture || body?.closure || body?.row;
  if (!rawClosure || typeof rawClosure !== "object" || Array.isArray(rawClosure)) throw new TypeError("invalid_closure");
  const dayId = String(rawClosure.journee_id || "").trim();
  const stockId = String(rawClosure.stock_mission_id || "").trim();
  const eventId = String(rawClosure.mission_id || "").trim();
  const salonId = String(rawClosure.salon_id || "").trim();
  const closureId = String(rawClosure.cloture_id || "").trim();
  if (!dayId || !stockId || !eventId || salonId !== dayId || !closureId ||
      [dayId, stockId, eventId, salonId, closureId].some((value) => value.length > 128)) {
    throw new TypeError("invalid_closure_context");
  }
  const suppliedUserId = String(rawClosure.user_id || "").trim();
  if (suppliedUserId && suppliedUserId !== authUser.user_id) throw new TypeError("user_mismatch");
  const normalizedClosureStatus = String(rawClosure.statut || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const isFinal = ["cloturee", "cloture"].includes(normalizedClosureStatus);
  if (!isFinal && normalizedClosureStatus !== "brouillon") throw new TypeError("invalid_closure_status");
  if (rawClosure.date && !/^\d{4}-\d{2}-\d{2}$/.test(String(rawClosure.date))) throw new TypeError("invalid_closure_date");
  if (rawClosure.date_cloture && !Number.isFinite(Date.parse(String(rawClosure.date_cloture)))) throw new TypeError("invalid_closure_date");

  const requiredMoney = ["especes_comptees", "cb_sumup", "autre_paiement", "total_reel", "total_tickets_calcule", "ecart", "ca_total_ttc", "total_frais_ttc"];
  const cents = {};
  for (const field of requiredMoney) {
    if (rawClosure[field] === undefined || rawClosure[field] === null || String(rawClosure[field]).trim() === "") {
      throw new TypeError(`closure_${field}_required`);
    }
    cents[field] = moneyToCents(rawClosure[field], field);
  }
  if (["especes_comptees", "cb_sumup", "autre_paiement", "total_reel", "total_tickets_calcule", "ca_total_ttc", "total_frais_ttc"]
      .some((field) => cents[field] < 0)) throw new TypeError("invalid_closure_amount");
  if (cents.especes_comptees + cents.cb_sumup + cents.autre_paiement !== cents.total_reel ||
      cents.total_reel - cents.total_tickets_calcule !== cents.ecart ||
      cents.ca_total_ttc !== cents.total_tickets_calcule) throw new TypeError("closure_amount_mismatch");

  const now = new Date().toISOString();
  const closureInput = { ...rawClosure, updated_at: now,
    created_at: String(rawClosure.created_at || now) };
  const closure = closureSourceRow("clotures_journees", closureInput);
  const expected = body.expected_revisions && typeof body.expected_revisions === "object" ? body.expected_revisions : {};
  const closureRevisionValue = closureRevision(expected.closure ?? rawClosure._server_revision, "closure");
  const rawMovements = body.mouvements || body.movements || [];
  if (!Array.isArray(rawMovements) || rawMovements.length > MAX_CLOSURE_MOVEMENTS) throw new TypeError("invalid_closure_movements");
  const movementIds = new Set();
  const preparedSkuIds = new Set();
  const movements = rawMovements.map((raw) => {
    const movement = { ...raw };
    const movementId = String(movement.mouvement_stock_id || "").trim();
    if (!movementId || movementId.length > 128 || movementIds.has(movementId)) throw new TypeError("invalid_closure_movement_id");
    movementIds.add(movementId);
    if (String(movement.source_type || "").toUpperCase() !== "CLOTURE" ||
        String(movement.source_id || "") !== closureId ||
        String(movement.type_mouvement || "").toUpperCase() !== "CLOTURE_COMPTE" ||
        String(movement.journee_id || "") !== dayId || String(movement.stock_mission_id || "") !== stockId ||
        String(movement.mission_id || "") !== eventId) throw new TypeError("closure_movement_context_mismatch");
    const quantity = Number(String(movement.quantite ?? "").replace(/\s/g, "").replace(",", "."));
    if (!Number.isSafeInteger(quantity) || quantity < 0) throw new TypeError("invalid_closure_count");
    movement.updated_at = now;
    movement.created_at = String(movement.created_at || now);
    return {
      id: movementId,
      row: closureSourceRow("mouvements_stock", movement),
      expectedRevision: closureRevision(expected.movements?.[movementId] ?? raw?._server_revision, "movement")
    };
  });

  const rawJournee = body.journee || null;
  const rawMission = body.mission_stock || body.missionStock || null;
  if (isFinal && (!rawJournee || !rawMission)) throw new TypeError("closure_state_patch_required");
  if (!isFinal && (rawJournee || rawMission || movements.length)) throw new TypeError("draft_closure_cannot_change_stock");
  if (Boolean(rawJournee) !== Boolean(rawMission)) throw new TypeError("invalid_closure_state_patch");
  let journee = null;
  let missionStock = null;
  let dayRevision = null;
  let stockRevision = null;
  if (rawJournee && rawMission) {
    if (String(rawJournee.journee_id || "") !== dayId || String(rawJournee.mission_id || "") !== eventId ||
        String(rawJournee.stock_mission_id || "") !== stockId || String(rawJournee.cloture_id || "") !== closureId ||
        !String(rawJournee.closed_at || "").trim() ||
        String(rawMission.mission_id || "") !== stockId) throw new TypeError("closure_state_patch_context_mismatch");
    const dayStatus = String(rawJournee.statut || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const stockStatus = String(rawMission.statut || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (!isFinal || dayStatus !== "cloture" || !["en_cours", "cloture", "cloturee"].includes(stockStatus)) {
      throw new TypeError("invalid_closure_state_transition");
    }
    journee = closureSourceRow("journees_vente", { ...rawJournee, updated_at: now });
    missionStock = closureSourceRow("missions_stock", { ...rawMission, updated_at: now });
    dayRevision = closureRevision(expected.journee ?? rawJournee._server_revision, "day");
    stockRevision = closureRevision(expected.mission_stock ?? rawMission._server_revision, "stock");
  }

  const fingerprintPayload = canonicalize({
    cloture: { ...closure, updated_at: undefined }, movements: movements.map(({ id, row, expectedRevision }) => ({ id, row: { ...row, updated_at: undefined }, expected_revision: expectedRevision })),
    journee: journee ? { ...journee, updated_at: undefined } : null,
    mission_stock: missionStock ? { ...missionStock, updated_at: undefined } : null,
    expected_revisions: { closure: closureRevisionValue, journee: dayRevision, mission_stock: stockRevision }
  });
  return {
    operationId, closure, closureId, dayId, stockId, eventId, isFinal, movements,
    journee, missionStock, closureRevision: closureRevisionValue, dayRevision, stockRevision,
    fingerprintPayload
  };
}

async function saveClosureBundle(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.BUSINESS_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "business_write_disabled" }, 503);
  }
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_CLOSURE_WRITE_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  let closure;
  try { closure = validateClosureBundle(body, authUser); }
  catch (error) {
    const code = String(error?.message || "invalid_closure").split(":")[0];
    return json({ ok: false, error: code }, 400);
  }

  const payload = {
    cloture: closure.closure,
    movements: closure.movements.map((item) => item.row),
    journee: closure.journee,
    mission_stock: closure.missionStock,
    expected_revisions: { closure: closure.closureRevision, journee: closure.dayRevision,
      mission_stock: closure.stockRevision,
      movements: Object.fromEntries(closure.movements.map((item) => [item.id, item.expectedRevision])) }
  };
  const payloadJson = JSON.stringify(canonicalize(payload));
  const fingerprint = await sha256(JSON.stringify(closure.fingerprintPayload));
  const now = new Date().toISOString();
  const rowUpdatedAt = String(closure.closure.updated_at || now);
  const changes = [
    { table: "clotures_journees", id: closure.closure.salon_id, revision: closure.closureRevision },
    ...closure.movements.map((item) => ({ table: "mouvements_stock", id: item.row.mouvement_stock_id, revision: item.expectedRevision })),
    ...(closure.journee ? [{ table: "journees_vente", id: closure.journee.journee_id, revision: closure.dayRevision }] : []),
    ...(closure.missionStock ? [{ table: "missions_stock", id: closure.missionStock.mission_id, revision: closure.stockRevision }] : [])
  ];
  const context = closureContextGuardSql(closure, authUser);
  const revisionGuards = [
    closureRevisionGuard("clotures_journees", "salon_id", closure.closure.salon_id, closure.closureRevision),
    ...closure.movements.map((item) => closureRevisionGuard("mouvements_stock", "mouvement_stock_id", item.id, item.expectedRevision)),
    ...(closure.journee ? [closureRevisionGuard("journees_vente", "journee_id", closure.journee.journee_id, closure.dayRevision)] : []),
    ...(closure.missionStock ? [closureRevisionGuard("missions_stock", "mission_id", closure.missionStock.mission_id, closure.stockRevision)] : [])
  ];
  const guardsSql = [context.sql, ...revisionGuards.map((guard) => guard.sql)].join(" AND ");
  const guardsParams = [...context.params, ...revisionGuards.flatMap((guard) => guard.params)];
  const resultPayload = {
    cloture_id: closure.closureId,
      updated_at: rowUpdatedAt,
    revision: Object.fromEntries(changes.map((change) => [
      `${change.table}:${change.id}`, change.revision + 1
    ])),
    movement_count: closure.movements.length,
    closure_status: closure.isFinal ? "cloturee" : "brouillon"
  };
  const statements = [env.DB.prepare(`INSERT OR IGNORE INTO sync_operations
      (operation_id, operation_type, user_id, payload_json, payload_fingerprint, status, result_json, created_at, updated_at, server_cursor)
      SELECT ?, 'closure.save', ?, ?, ?, 'pending', ?, ?, ?, NULL WHERE ${guardsSql}`)
    .bind(closure.operationId, authUser.user_id, payloadJson, fingerprint, JSON.stringify(resultPayload), now, now, ...guardsParams)];

  const rows = [
    { table: "clotures_journees", row: closure.closure, revision: closure.closureRevision },
    ...closure.movements.map((item) => ({ table: "mouvements_stock", row: item.row, revision: item.expectedRevision })),
    ...(closure.journee ? [{ table: "journees_vente", row: closure.journee, revision: closure.dayRevision }] : []),
    ...(closure.missionStock ? [{ table: "missions_stock", row: closure.missionStock, revision: closure.stockRevision }] : [])
  ];
  for (const item of rows) {
    const upsert = makeClosureUpsert(item.table, item.row, closure.operationId, fingerprint, item.revision);
    statements.push(env.DB.prepare(upsert.sql).bind(...upsert.params));
  }
  for (const change of changes) {
    const table = SOURCE_TABLES[change.table];
    statements.push(env.DB.prepare(`INSERT INTO change_log
      (entity_type, record_id, change_type, revision, changed_at, operation_id)
      SELECT ?, ?, ?, e."_revision", ?, ? FROM ${quoteIdentifier(change.table)} AS e
      WHERE e.${quoteIdentifier(table.keyField)} = ? AND e."updated_at" = ? AND EXISTS (
        SELECT 1 FROM sync_operations WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending')`)
      .bind(change.table, change.id, change.revision === 0 ? "create" : "upsert", now, closure.operationId,
        change.id, rowUpdatedAt, closure.operationId, fingerprint));
  }
  statements.push(env.DB.prepare(`UPDATE sync_operations SET status = 'confirmed', result_json = ?,
      server_cursor = (SELECT max(cursor) FROM change_log WHERE operation_id = ?), updated_at = ?
      WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending'
        AND (SELECT count(*) FROM change_log WHERE operation_id = ?) = ?`)
    .bind(JSON.stringify(resultPayload), closure.operationId, now, closure.operationId, fingerprint,
      closure.operationId, changes.length));
  statements.push(env.DB.prepare(`DELETE FROM sync_operations WHERE operation_id = ? AND status = 'pending'
      AND NOT EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)`)
    .bind(closure.operationId, closure.operationId));

  let batchResults;
  try { batchResults = await env.DB.batch(statements); }
  catch { return json({ ok: false, error: "closure_write_failed" }, 503); }
  try {
    const existing = await env.DB.prepare(`SELECT operation_type, user_id, payload_fingerprint, status, result_json, server_cursor
      FROM sync_operations WHERE operation_id = ?`).bind(closure.operationId).first();
    if (existing) {
      if (existing.operation_type !== "closure.save" || existing.user_id !== authUser.user_id ||
          existing.payload_fingerprint !== fingerprint || existing.status !== "confirmed") {
        return json({ ok: false, error: "idempotency_conflict" }, 409);
      }
      const idempotent = Number(batchResults?.[0]?.meta?.changes || 0) === 0;
      return json({ ok: true, status: "confirmed", idempotent,
        ...(existing.result_json ? JSON.parse(existing.result_json) : {}),
        server_cursor: Number(existing.server_cursor || 0) });
    }
    const validContext = await env.DB.prepare(`SELECT CASE WHEN ${context.sql} THEN 1 ELSE 0 END AS valid`)
      .bind(...context.params).first();
    if (!validContext?.valid) return json({ ok: false, error: "closure_context_not_found" }, 404);
    return json({ ok: false, error: "closure_revision_conflict" }, 409);
  } catch { return json({ ok: false, error: "closure_write_unavailable" }, 503); }
}

function preparationRevision(value, field) {
  const revision = Number(value ?? 0);
  if (!Number.isSafeInteger(revision) || revision < 0 || revision > 1000000000) {
    throw new TypeError(`invalid_${field}_revision`);
  }
  return revision;
}

function prepareVersionedRow(tableName, input, now) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("invalid_preparation_row");
  const table = SOURCE_TABLES[tableName];
  if (!table) throw new TypeError("invalid_preparation_table");
  const allowed = new Set([...table.columns, "_server_revision"]);
  if (Object.keys(input).some((key) => !allowed.has(key))) throw new TypeError(`unknown_column:${tableName}`);
  const row = Object.fromEntries(table.columns.filter((key) => input[key] !== undefined).map((key) => [key, input[key]]));
  row.created_at = String(row.created_at || now);
  row.updated_at = now;
  return prepareSourceRow(tableName, row);
}

function validateStockPreparationBundle(body, authUser) {
  const operationId = String(body?.operation_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) throw new TypeError("invalid_operation_id");
  const rawMission = body?.mission_stock || body?.missionStock || body?.mission;
  if (!rawMission || typeof rawMission !== "object" || Array.isArray(rawMission)) throw new TypeError("invalid_stock_mission");
  const stockId = String(rawMission.mission_id || "").trim();
  if (!stockId || stockId.length > 128) throw new TypeError("stock_mission_id_required");
  const expected = body.expected_revisions && typeof body.expected_revisions === "object" ? body.expected_revisions : {};
  const missionRevision = preparationRevision(expected.mission_stock ?? rawMission._server_revision, "mission_stock");
  if (missionRevision === 0 && authUser.role !== "admin") throw new TypeError("stock_mission_create_admin_required");
  const now = new Date().toISOString();
  const missionStock = prepareVersionedRow("missions_stock", rawMission, now);
  const missionStatus = String(missionStock.statut || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (["cloture", "cloturee", "annule", "annulee"].includes(missionStatus) || String(missionStock.closed_at || "").trim()) {
    throw new TypeError("stock_mission_closed");
  }

  const rawDays = body.journees || body.days || [];
  if (!Array.isArray(rawDays) || rawDays.length > MAX_PREPARATION_DAYS) throw new TypeError("invalid_preparation_days");
  const dayIds = new Set();
  const days = rawDays.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("invalid_preparation_day");
    const dayId = String(raw.journee_id || "").trim();
    const linkedStockId = String(raw.stock_mission_id || "").trim();
    if (!dayId || dayId.length > 128 || dayIds.has(dayId) || (linkedStockId && linkedStockId !== stockId)) {
      throw new TypeError("preparation_day_context_mismatch");
    }
    if (!linkedStockId && authUser.role !== "admin") throw new TypeError("stock_day_assignment_admin_required");
    dayIds.add(dayId);
    const dayStatus = String(raw.statut || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (["cloture", "cloturee", "annule", "annulee"].includes(dayStatus) || String(raw.closed_at || "").trim()) {
      throw new TypeError("preparation_day_closed");
    }
    const revision = preparationRevision(expected.days?.[dayId] ?? raw._server_revision, "day");
    return { id: dayId, revision, row: prepareVersionedRow("journees_vente", raw, now) };
  });

  const rawMovements = body.mouvements || body.movements || [];
  if (!Array.isArray(rawMovements) || rawMovements.length > MAX_PREPARATION_MOVEMENTS) throw new TypeError("invalid_preparation_movements");
  const movementIds = new Set();
  const preparedSkuIds = new Set();
  const movements = rawMovements.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("invalid_preparation_movement");
    const movementId = String(raw.mouvement_stock_id || "").trim();
    const dayId = String(raw.journee_id || "").trim();
    if (!movementId || movementId.length > 128 || movementIds.has(movementId) ||
        String(raw.stock_mission_id || "") !== stockId || !dayId || dayId.length > 128) {
      throw new TypeError("preparation_movement_context_mismatch");
    }
    movementIds.add(movementId);
    if (dayIds.size && !dayIds.has(dayId)) throw new TypeError("preparation_movement_day_not_in_bundle");
    const movementType = String(raw.type_mouvement || "").trim().toUpperCase();
    const skuId = String(raw.sku_id || "").trim();
    if (!["PREPARATION", "REAPPROVISIONNEMENT"].includes(movementType) ||
        String(raw.sens || "").trim().toUpperCase() !== "ENTREE" || !skuId) {
      throw new TypeError("invalid_preparation_movement_type");
    }
    const movementStatus = String(raw.statut || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const cancelled = ["annule", "annulee"].includes(movementStatus);
    if (movementType === "PREPARATION" && !cancelled && preparedSkuIds.has(skuId)) {
      throw new TypeError("duplicate_preparation_sku");
    }
    if (movementType === "PREPARATION" && !cancelled) preparedSkuIds.add(skuId);
    const quantity = Number(String(raw.quantite ?? "").replace(/\s/g, "").replace(",", "."));
    if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 100000 || (!cancelled && quantity <= 0)) {
      throw new TypeError("invalid_preparation_quantity");
    }
    if (raw.user_id && String(raw.user_id).trim() !== authUser.user_id) throw new TypeError("user_mismatch");
    const revision = preparationRevision(expected.movements?.[movementId] ?? raw._server_revision, "movement");
    const normalized = prepareVersionedRow("mouvements_stock", { ...raw, user_id: authUser.user_id }, now);
    return { id: movementId, dayId, revision, row: normalized };
  });
  if (!days.length && authUser.role === "vendeur" && !movements.length) throw new TypeError("preparation_context_required");

  const canonicalRows = {
    mission_stock: { ...missionStock, created_at: undefined, updated_at: undefined },
    jours: days.map((item) => ({ id: item.id, revision: item.revision, row: { ...item.row, created_at: undefined, updated_at: undefined } })),
    mouvements: movements.map((item) => ({ id: item.id, day_id: item.dayId, revision: item.revision,
      row: { ...item.row, created_at: undefined, updated_at: undefined } }))
  };
  return { operationId, stockId, missionStock, missionRevision, days, movements, now, canonicalRows };
}

function stockPreparationContextSql(preparation, authUser) {
  const params = [preparation.stockId];
  const sellerAccess = authUser.role === "vendeur"
    ? `EXISTS (SELECT 1 FROM missions_stock AS s
        WHERE s.mission_id = ? AND EXISTS (
          SELECT 1 FROM journees_vente AS assigned_day
          JOIN json_each(CASE WHEN json_valid(assigned_day.vendeurs_autorises)
            THEN assigned_day.vendeurs_autorises ELSE '[]' END) AS vendor
          WHERE assigned_day.stock_mission_id = s.mission_id
            AND coalesce(json_extract(vendor.value, '$.user_id'), vendor.value) = ?))`
    : "1 = 1";
  if (authUser.role === "vendeur") params.push(preparation.stockId, authUser.user_id);
  const missionClause = preparation.missionRevision === 0
    ? "NOT EXISTS (SELECT 1 FROM missions_stock AS s WHERE s.mission_id = ?)"
    : `EXISTS (SELECT 1 FROM missions_stock AS s
        WHERE s.mission_id = ? AND lower(trim(coalesce(s.statut,''))) NOT IN ('cloture','cloturee','annule','annulee')
          AND coalesce(s.closed_at,'') = '' AND ${sellerAccess})`;
  const clauses = [missionClause];
  const dayStockPredicate = authUser.role === "admin"
    ? "(trim(coalesce(d.stock_mission_id,'')) = '' OR d.stock_mission_id = ?)"
    : "d.stock_mission_id = ?";
  for (const day of preparation.days) {
    clauses.push(`EXISTS (SELECT 1 FROM journees_vente AS d
      JOIN missions_vente AS origin_event ON origin_event.mission_id = d.mission_id
      WHERE d.journee_id = ? AND ${dayStockPredicate}
        AND lower(trim(coalesce(d.statut,''))) NOT IN ('cloture','cloturee','annule','annulee')
        AND coalesce(d.closed_at,'') = ''${authUser.role === "vendeur"
          ? ` AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(d.vendeurs_autorises)
              THEN d.vendeurs_autorises ELSE '[]' END) AS vendor
              WHERE coalesce(json_extract(vendor.value, '$.user_id'), vendor.value) = ?)` : ""})`);
    params.push(day.id, preparation.stockId);
    if (authUser.role === "vendeur") params.push(authUser.user_id);
  }
  for (const movement of preparation.movements) {
    clauses.push(`EXISTS (SELECT 1 FROM journees_vente AS d
      JOIN missions_vente AS origin_event ON origin_event.mission_id = d.mission_id
      WHERE d.journee_id = ? AND ${dayStockPredicate}
        AND lower(trim(coalesce(d.statut,''))) NOT IN ('cloture','cloturee','annule','annulee')
        AND coalesce(d.closed_at,'') = ''${authUser.role === "vendeur"
          ? ` AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(d.vendeurs_autorises)
              THEN d.vendeurs_autorises ELSE '[]' END) AS vendor
              WHERE coalesce(json_extract(vendor.value, '$.user_id'), vendor.value) = ?)` : ""})`);
    params.push(movement.dayId, preparation.stockId);
    if (authUser.role === "vendeur") params.push(authUser.user_id);
    if (String(movement.row.type_mouvement || "").trim().toUpperCase() === "PREPARATION") {
      clauses.push(`NOT EXISTS (SELECT 1 FROM mouvements_stock AS prior
        WHERE prior.stock_mission_id = ? AND prior.sku_id = ?
          AND prior.mouvement_stock_id != ?
          AND upper(trim(coalesce(prior.type_mouvement,''))) = 'PREPARATION'
          AND lower(trim(coalesce(prior.statut,''))) NOT IN ('annule','annulee'))`);
      params.push(preparation.stockId, movement.row.sku_id, movement.id);
    }
  }
  return { sql: clauses.join(" AND "), params };
}

async function saveStockPreparationBundle(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.BUSINESS_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "business_write_disabled" }, 503);
  }
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_PREPARATION_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }
  let preparation;
  try { preparation = validateStockPreparationBundle(body, authUser); }
  catch (error) {
    const code = String(error?.message || "invalid_preparation").split(":")[0];
    return json({ ok: false, error: code }, 400);
  }

  const fingerprint = await sha256(JSON.stringify(canonicalize(preparation.canonicalRows)));
  const now = preparation.now;
  const changes = [
    { table: "missions_stock", id: preparation.stockId, revision: preparation.missionRevision },
    ...preparation.days.map((item) => ({ table: "journees_vente", id: item.id, revision: item.revision })),
    ...preparation.movements.map((item) => ({ table: "mouvements_stock", id: item.id, revision: item.revision }))
  ];
  const resultPayload = {
    stock_mission_id: preparation.stockId,
    revision: Object.fromEntries(changes.map((item) => [`${item.table}:${item.id}`, item.revision + 1])),
    day_count: preparation.days.length,
    movement_count: preparation.movements.length
  };
  const context = stockPreparationContextSql(preparation, authUser);
  const revisionGuards = [
    closureRevisionGuard("missions_stock", "mission_id", preparation.stockId, preparation.missionRevision),
    ...preparation.days.map((item) => closureRevisionGuard("journees_vente", "journee_id", item.id, item.revision)),
    ...preparation.movements.map((item) => closureRevisionGuard("mouvements_stock", "mouvement_stock_id", item.id, item.revision))
  ];
  const guardsSql = [context.sql, ...revisionGuards.map((item) => item.sql)].join(" AND ");
  const guardParams = [...context.params, ...revisionGuards.flatMap((item) => item.params)];
  const payload = {
    mission_stock: preparation.missionStock,
    journees: preparation.days.map((item) => item.row),
    mouvements: preparation.movements.map((item) => item.row),
    expected_revisions: {
      mission_stock: preparation.missionRevision,
      days: Object.fromEntries(preparation.days.map((item) => [item.id, item.revision])),
      movements: Object.fromEntries(preparation.movements.map((item) => [item.id, item.revision]))
    }
  };
  const payloadJson = JSON.stringify(canonicalize(payload));
  const statements = [env.DB.prepare(`INSERT OR IGNORE INTO sync_operations
    (operation_id, operation_type, user_id, payload_json, payload_fingerprint, status, result_json, created_at, updated_at, server_cursor)
    SELECT ?, 'stock-preparation.save', ?, ?, ?, 'pending', ?, ?, ?, NULL WHERE ${guardsSql}`)
    .bind(preparation.operationId, authUser.user_id, payloadJson, fingerprint, JSON.stringify(resultPayload), now, now, ...guardParams)];
  const rows = [
    { table: "missions_stock", id: preparation.stockId, revision: preparation.missionRevision, row: preparation.missionStock },
    ...preparation.days.map((item) => ({ table: "journees_vente", id: item.id, revision: item.revision, row: item.row })),
    ...preparation.movements.map((item) => ({ table: "mouvements_stock", id: item.id, revision: item.revision, row: item.row }))
  ];
  for (const item of rows) {
    const upsert = makeClosureUpsert(item.table, item.row, preparation.operationId, fingerprint, item.revision);
    statements.push(env.DB.prepare(upsert.sql).bind(...upsert.params));
  }
  for (const item of rows) {
    const table = SOURCE_TABLES[item.table];
    statements.push(env.DB.prepare(`INSERT INTO change_log
      (entity_type, record_id, change_type, revision, changed_at, operation_id)
      SELECT ?, ?, ?, entity."_revision", ?, ? FROM ${quoteIdentifier(item.table)} AS entity
      WHERE entity.${quoteIdentifier(table.keyField)} = ? AND entity."updated_at" = ? AND EXISTS (
        SELECT 1 FROM sync_operations WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending')`)
      .bind(item.table, item.id, item.revision === 0 ? "create" : "upsert", now, preparation.operationId,
        item.id, now, preparation.operationId, fingerprint));
  }
  statements.push(env.DB.prepare(`UPDATE sync_operations SET status = 'confirmed', result_json = ?,
      server_cursor = (SELECT max(cursor) FROM change_log WHERE operation_id = ?), updated_at = ?
      WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending'
        AND (SELECT count(*) FROM change_log WHERE operation_id = ?) = ?`)
    .bind(JSON.stringify(resultPayload), preparation.operationId, now, preparation.operationId, fingerprint,
      preparation.operationId, rows.length));
  statements.push(env.DB.prepare(`DELETE FROM sync_operations WHERE operation_id = ? AND status = 'pending'
      AND NOT EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)`)
    .bind(preparation.operationId, preparation.operationId));

  let batchResults;
  try { batchResults = await env.DB.batch(statements); }
  catch { return json({ ok: false, error: "stock_preparation_write_failed" }, 503); }
  try {
    const existing = await env.DB.prepare(`SELECT operation_type, user_id, payload_fingerprint, status, result_json, server_cursor
      FROM sync_operations WHERE operation_id = ?`).bind(preparation.operationId).first();
    if (existing) {
      if (existing.operation_type !== "stock-preparation.save" || existing.user_id !== authUser.user_id ||
          existing.payload_fingerprint !== fingerprint || existing.status !== "confirmed") {
        return json({ ok: false, error: "idempotency_conflict" }, 409);
      }
      return json({ ok: true, status: "confirmed", idempotent: Number(batchResults?.[0]?.meta?.changes || 0) === 0,
        ...(existing.result_json ? JSON.parse(existing.result_json) : {}), server_cursor: Number(existing.server_cursor || 0) });
    }
    const contextValid = await env.DB.prepare(`SELECT CASE WHEN ${context.sql} THEN 1 ELSE 0 END AS valid`).bind(...context.params).first();
    if (!contextValid?.valid) return json({ ok: false, error: "stock_preparation_context_not_found" }, 404);
    return json({ ok: false, error: "stock_preparation_revision_conflict" }, 409);
  } catch { return json({ ok: false, error: "stock_preparation_write_unavailable" }, 503); }
}

async function saveSaleBundle(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.SALES_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "sale_write_disabled" }, 503);
  }
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_SALE_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  let sale;
  try { sale = validateSaleShape(body, authUser); }
  catch (error) {
    const code = String(error?.message || "invalid_sale");
    const status = code === "payment_verification_required" ? 409 : 400;
    return json({ ok: false, error: code.split(":")[0] }, status);
  }

  const salePayload = { transaction: sale.transaction, lines: sale.lines,
    ...(sale.paymentAttemptId ? { payment_attempt_id: sale.paymentAttemptId } : {}) };
  const payloadJson = JSON.stringify(canonicalize(salePayload));
  const fingerprint = await sha256(payloadJson);
  const now = new Date().toISOString();
  const resultJson = JSON.stringify({ transaction_id: sale.transactionId, line_count: sale.lines.length, movement_count: sale.movements.length });
  const guard = saleContextGuardSql();
  const stockGuard = saleStockGuardSql(sale);
  const contextParams = [authUser.user_id, authUser.role, sale.dayId, sale.eventId, sale.stockId, authUser.user_id, sale.stockId];

  const replayIfPresent = async () => {
    const existing = await env.DB.prepare(`SELECT operation_type, user_id, payload_fingerprint, status, result_json, server_cursor
      FROM sync_operations WHERE operation_id = ?`).bind(sale.operationId).first();
    if (!existing) return null;
    if (existing.operation_type !== "sale.create" || existing.user_id !== authUser.user_id ||
        existing.payload_fingerprint !== fingerprint || existing.status !== "confirmed") {
      return json({ ok: false, error: "idempotency_conflict" }, 409);
    }
    if (sale.paymentAttemptId) {
      const consumed = await env.DB.prepare(`SELECT attempt_id FROM sumup_payment_attempts
        WHERE attempt_id = ? AND transaction_id = ? AND foreign_tx_id = ? AND user_id = ?
          AND consumed_operation_id = ? AND state = 'consumed'`)
        .bind(sale.paymentAttemptId, sale.transactionId, sale.foreignTxId, authUser.user_id, sale.operationId).first();
      if (!consumed) return json({ ok: false, error: "payment_attempt_conflict" }, 409);
    }
    const transactionExists = await env.DB.prepare("SELECT transaction_id FROM transactions WHERE transaction_id = ?")
      .bind(sale.transactionId).first();
    if (!transactionExists) return json({ ok: false, error: "sale_write_incomplete" }, 503);
    return json({ ok: true, status: "confirmed", idempotent: true,
      ...(existing.result_json ? JSON.parse(existing.result_json) : {}), server_cursor: Number(existing.server_cursor || 0) });
  };

  try {
    const replay = await replayIfPresent();
    if (replay) return replay;
  } catch { return json({ ok: false, error: "sale_idempotency_read_failed" }, 503); }

  if (sale.paymentAttemptId) {
    let attempt;
    try {
      attempt = await env.DB.prepare(`SELECT attempt_id, transaction_id, foreign_tx_id, user_id, mission_id,
        journee_id, stock_mission_id, amount_cents, currency, payment_mode, partial_cash_cents,
        partial_cheque_cents, sale_total_cents, state, verified_at
        FROM sumup_payment_attempts WHERE attempt_id = ? AND user_id = ?`)
        .bind(sale.paymentAttemptId, authUser.user_id).first();
    } catch { return json({ ok: false, error: "payment_attempt_read_failed" }, 503); }
    if (!attempt) return json({ ok: false, error: "payment_attempt_not_found" }, 404);
    if (attempt.state !== "verified" || !attempt.verified_at) {
      return json({ ok: false, error: attempt.state === "consumed" ? "payment_attempt_consumed" : "payment_attempt_not_verified" }, 409);
    }
    const paymentMode = String(sale.transaction.mode_paiement || "").trim().toUpperCase();
    const cashCents = moneyToCents(sale.transaction.montant_esp ?? 0, "montant_esp");
    const chequeCents = moneyToCents(sale.transaction.montant_chq ?? 0, "montant_chq");
    const saleTotalCents = moneyToCents(sale.transaction.total_encaisse_ttc, "total_encaisse_ttc");
    const matches = attempt.transaction_id === sale.transactionId && attempt.foreign_tx_id === sale.foreignTxId &&
      attempt.user_id === authUser.user_id && attempt.mission_id === sale.eventId && attempt.journee_id === sale.dayId &&
      attempt.stock_mission_id === sale.stockId && Number(attempt.amount_cents) === sale.sumupAmountCents &&
      attempt.payment_mode === paymentMode && Number(attempt.partial_cash_cents || 0) === cashCents &&
      Number(attempt.partial_cheque_cents || 0) === chequeCents &&
      Number(attempt.sale_total_cents || attempt.amount_cents) === saleTotalCents && attempt.currency === "EUR";
    if (!matches) return json({ ok: false, error: "payment_attempt_mismatch" }, 409);
  }

  const statements = [];
  if (sale.paymentAttemptId) {
    statements.push(env.DB.prepare(`UPDATE sumup_payment_attempts SET state = 'consumed', consumed_operation_id = ?, updated_at = ?
      WHERE attempt_id = ? AND transaction_id = ? AND foreign_tx_id = ? AND user_id = ? AND mission_id = ?
        AND journee_id = ? AND stock_mission_id = ? AND amount_cents = ? AND currency = 'EUR'
        AND payment_mode = ? AND partial_cash_cents = ? AND partial_cheque_cents = ? AND sale_total_cents = ?
        AND state = 'verified' AND verified_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM sync_operations WHERE operation_id = ?)
        AND ${guard} AND ${stockGuard.sql}`)
      .bind(sale.operationId, now, sale.paymentAttemptId, sale.transactionId, sale.foreignTxId, authUser.user_id,
        sale.eventId, sale.dayId, sale.stockId, sale.sumupAmountCents,
        String(sale.transaction.mode_paiement || "").trim().toUpperCase(),
        moneyToCents(sale.transaction.montant_esp ?? 0, "montant_esp"),
        moneyToCents(sale.transaction.montant_chq ?? 0, "montant_chq"),
        moneyToCents(sale.transaction.total_encaisse_ttc, "total_encaisse_ttc"),
        sale.operationId, ...contextParams, ...stockGuard.params));
  }
  const consumedAttemptClause = sale.paymentAttemptId ? `AND EXISTS (
      SELECT 1 FROM sumup_payment_attempts WHERE attempt_id = ? AND transaction_id = ?
        AND foreign_tx_id = ? AND user_id = ? AND mission_id = ? AND journee_id = ? AND stock_mission_id = ?
        AND amount_cents = ? AND currency = 'EUR' AND state = 'consumed' AND consumed_operation_id = ?
    )` : "";
  statements.push(env.DB.prepare(`INSERT OR IGNORE INTO sync_operations
    (operation_id, operation_type, user_id, payload_json, payload_fingerprint, status, result_json, created_at, updated_at, server_cursor)
    SELECT ?, 'sale.create', ?, ?, ?, 'confirmed', ?, ?, ?, NULL
    WHERE ${guard} AND ${stockGuard.sql} ${consumedAttemptClause}`)
    .bind(sale.operationId, authUser.user_id, payloadJson, fingerprint, resultJson, now, now,
      ...contextParams, ...stockGuard.params,
      ...(sale.paymentAttemptId ? [sale.paymentAttemptId, sale.transactionId, sale.foreignTxId, authUser.user_id,
        sale.eventId, sale.dayId, sale.stockId, sale.sumupAmountCents, sale.operationId] : [])));

  const tx = makeInsert("transactions", sale.transaction, { operationId: sale.operationId, fingerprint });
  statements.push(env.DB.prepare(tx.sql).bind(...tx.params));
  for (const line of sale.lines) {
    const insert = makeInsert("ventes_lignes", line, { operationId: sale.operationId, fingerprint });
    statements.push(env.DB.prepare(insert.sql).bind(...insert.params));
  }
  for (const movement of sale.movements) {
    const insert = makeInsert("mouvements_stock", movement, { operationId: sale.operationId, fingerprint });
    statements.push(env.DB.prepare(insert.sql).bind(...insert.params));
  }
  const changes = [
    ["transactions", sale.transactionId],
    ...sale.lines.map((line) => ["ventes_lignes", line.ligne_id]),
    ...sale.movements.map((movement) => ["mouvements_stock", movement.mouvement_stock_id])
  ];
  for (const [entityType, recordId] of changes) {
    statements.push(env.DB.prepare(`INSERT INTO change_log (entity_type, record_id, change_type, revision, changed_at, operation_id)
      SELECT ?, ?, 'create', 1, ?, ? WHERE EXISTS (SELECT 1 FROM sync_operations WHERE operation_id = ? AND payload_fingerprint = ?)`)
      .bind(entityType, recordId, now, sale.operationId, sale.operationId, fingerprint));
  }
  statements.push(env.DB.prepare(`UPDATE sync_operations SET server_cursor = (
      SELECT max(cursor) FROM change_log WHERE operation_id = ?
    ), updated_at = ? WHERE operation_id = ? AND payload_fingerprint = ?`)
    .bind(sale.operationId, now, sale.operationId, fingerprint));

  try {
    const result = await env.DB.batch(statements);
    const operationIndex = sale.paymentAttemptId ? 1 : 0;
    const transactionIndex = operationIndex + 1;
    const changesWritten = Number(result?.[operationIndex]?.meta?.changes || 0);
    const txWritten = Number(result?.[transactionIndex]?.meta?.changes || 0);
    if (!changesWritten) {
      const replay = await replayIfPresent();
      if (replay) return replay;
      if (sale.paymentAttemptId) {
        const attempt = await env.DB.prepare("SELECT state FROM sumup_payment_attempts WHERE attempt_id = ? AND user_id = ?")
          .bind(sale.paymentAttemptId, authUser.user_id).first();
        if (attempt?.state === "consumed") return json({ ok: false, error: "payment_attempt_consumed" }, 409);
      }
      const context = await env.DB.prepare(`SELECT CASE WHEN ${guard} THEN 1 ELSE 0 END AS valid`)
        .bind(...contextParams).first();
      return context?.valid
        ? json({ ok: false, error: "stock_conflict" }, 409)
        : json({ ok: false, error: "sale_context_not_valid" }, 409);
    }
    if (txWritten !== 1) return json({ ok: false, error: "sale_write_incomplete" }, 500);
    const cursor = await env.DB.prepare("SELECT max(cursor) AS cursor FROM change_log WHERE operation_id = ?")
      .bind(sale.operationId).first();
    return json({ ok: true, status: "confirmed", idempotent: false, ...JSON.parse(resultJson), server_cursor: Number(cursor?.cursor || 0) }, 201);
  } catch {
    try {
      const replay = await replayIfPresent();
      if (replay) return replay;
      const transactionExists = await env.DB.prepare("SELECT transaction_id FROM transactions WHERE transaction_id = ?")
        .bind(sale.transactionId).first();
      if (transactionExists) return json({ ok: false, error: "transaction_id_conflict" }, 409);
    } catch { /* Do not expose SQL or record contents to clients. */ }
    return json({ ok: false, error: "sale_write_failed" }, 503);
  }
}

const SUMUP_FOREIGN_TX_ID = /^LUG_[0-9]{13}_[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;

function validatePaymentAttempt(body, authUser) {
  const attemptId = String(body?.attempt_id || "").trim();
  const transactionId = String(body?.transaction_id || "").trim();
  const foreignTxId = String(body?.foreign_tx_id || "").trim();
  const missionId = String(body?.mission_id || "").trim();
  const dayId = String(body?.journee_id || "").trim();
  const stockId = String(body?.stock_mission_id || "").trim();
  const amountCents = Number(body?.amount_cents);
  const paymentMode = String(body?.payment_mode || "CB").trim().toUpperCase();
  const cashCents = Number(body?.cash_cents || 0);
  const chequeCents = Number(body?.cheque_cents || 0);
  const saleTotalCents = Number(body?.sale_total_cents ?? amountCents);
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(attemptId)) throw new TypeError("invalid_attempt_id");
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(transactionId)) throw new TypeError("invalid_transaction_id");
  if (!SUMUP_FOREIGN_TX_ID.test(foreignTxId)) throw new TypeError("invalid_foreign_tx_id");
  if (!missionId || !dayId || !stockId) throw new TypeError("payment_context_required");
  if (!Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 1000000) {
    throw new TypeError("invalid_payment_amount");
  }
  if (String(body?.currency || "").toUpperCase() !== "EUR") throw new TypeError("invalid_currency");
  if (!["CB", "MIXTE"].includes(paymentMode) ||
      ![cashCents, chequeCents, saleTotalCents].every(Number.isSafeInteger) ||
      cashCents < 0 || chequeCents < 0 || saleTotalCents < 1 || saleTotalCents > 1000000) {
    throw new TypeError("invalid_payment_split");
  }
  if (paymentMode === "CB" &&
      (cashCents !== 0 || chequeCents !== 0 || saleTotalCents !== amountCents)) {
    throw new TypeError("invalid_payment_split");
  }
  if (paymentMode === "MIXTE" &&
      (cashCents + chequeCents <= 0 || cashCents + chequeCents + amountCents !== saleTotalCents)) {
    throw new TypeError("invalid_payment_split");
  }
  return { attemptId, transactionId, foreignTxId, missionId, dayId, stockId, amountCents,
    paymentMode, cashCents, chequeCents, saleTotalCents,
    currency: "EUR", userId: authUser.user_id, role: authUser.role };
}

async function createSumupPaymentAttempt(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.PAYMENT_ATTEMPTS_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "payment_attempt_write_disabled" }, 503);
  }
  if (!env.DB || typeof env.DB.prepare !== "function") return json({ ok: false, error: "d1_binding_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_PAYMENT_ATTEMPT_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  let attempt;
  try { attempt = validatePaymentAttempt(body, authUser); }
  catch (error) { return json({ ok: false, error: String(error?.message || "invalid_payment_attempt").split(":")[0] }, 400); }

  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
  const guard = saleContextGuardSql();
  const bindings = [attempt.userId, attempt.role, attempt.dayId, attempt.missionId, attempt.stockId,
    attempt.userId, attempt.stockId];
  try {
    const existing = await env.DB.prepare(`SELECT attempt_id, transaction_id, foreign_tx_id, user_id,
      mission_id, journee_id, stock_mission_id, amount_cents, currency, payment_mode, partial_cash_cents,
      partial_cheque_cents, sale_total_cents, state, expires_at
      FROM sumup_payment_attempts WHERE attempt_id = ? OR transaction_id = ? OR foreign_tx_id = ? LIMIT 1`)
      .bind(attempt.attemptId, attempt.transactionId, attempt.foreignTxId).first();
    if (existing) {
      const same = existing.attempt_id === attempt.attemptId && existing.transaction_id === attempt.transactionId &&
        existing.foreign_tx_id === attempt.foreignTxId && existing.user_id === attempt.userId &&
        existing.mission_id === attempt.missionId && existing.journee_id === attempt.dayId &&
        existing.stock_mission_id === attempt.stockId && Number(existing.amount_cents) === attempt.amountCents &&
        existing.currency === attempt.currency && existing.payment_mode === attempt.paymentMode &&
        Number(existing.partial_cash_cents || 0) === attempt.cashCents &&
        Number(existing.partial_cheque_cents || 0) === attempt.chequeCents &&
        Number(existing.sale_total_cents || existing.amount_cents) === attempt.saleTotalCents;
      if (!same) return json({ ok: false, error: "payment_attempt_conflict" }, 409);
      if (Date.parse(existing.expires_at) <= now.getTime()) return json({ ok: false, error: "payment_attempt_expired" }, 410);
      return json({ ok: true, status: existing.state, idempotent: true,
        attempt_id: attempt.attemptId, expires_at: existing.expires_at });
    }
    const result = await env.DB.prepare(`INSERT INTO sumup_payment_attempts
      (attempt_id, transaction_id, foreign_tx_id, user_id, mission_id, journee_id, stock_mission_id,
       amount_cents, currency, payment_mode, partial_cash_cents, partial_cheque_cents, sale_total_cents,
       state, expires_at, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?
      WHERE ${guard} AND NOT EXISTS (SELECT 1 FROM transactions WHERE transaction_id = ?)`)
      .bind(attempt.attemptId, attempt.transactionId, attempt.foreignTxId, attempt.userId,
        attempt.missionId, attempt.dayId, attempt.stockId, attempt.amountCents, attempt.currency,
        attempt.paymentMode, attempt.cashCents, attempt.chequeCents, attempt.saleTotalCents,
        expiresAt, createdAt, createdAt, ...bindings, attempt.transactionId).run();
    if (Number(result?.meta?.changes || 0) !== 1) return json({ ok: false, error: "payment_context_not_valid" }, 409);
    return json({ ok: true, status: "pending", idempotent: false, attempt_id: attempt.attemptId, expires_at: expiresAt }, 201);
  } catch {
    return json({ ok: false, error: "payment_attempt_write_failed" }, 503);
  }
}

async function verifySumupPaymentAttempt(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.SUMUP_VERIFICATION_ENABLED !== "true") {
    return json({ ok: false, error: "sumup_verification_disabled" }, 503);
  }
  if (!env.DB || typeof env.DB.prepare !== "function") return json({ ok: false, error: "d1_binding_unavailable" }, 503);
  if (!env.SUMUP_API_KEY || !env.SUMUP_MERCHANT_CODE) return json({ ok: false, error: "NOT_CONFIGURED" }, 503);

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_PAYMENT_ATTEMPT_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const attemptId = String(body?.attempt_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(attemptId)) return json({ ok: false, error: "invalid_attempt_id" }, 400);

  const now = new Date();
  const nowIso = now.toISOString();
  let attempt;
  try {
    attempt = await env.DB.prepare(`SELECT attempt_id, transaction_id, foreign_tx_id, user_id, mission_id,
      journee_id, stock_mission_id, amount_cents, currency, state, verify_count, expires_at
      FROM sumup_payment_attempts WHERE attempt_id = ? AND user_id = ?`)
      .bind(attemptId, authUser.user_id).first();
  } catch { return json({ ok: false, error: "payment_attempt_read_failed" }, 503); }
  if (!attempt) return json({ ok: false, error: "payment_attempt_not_found" }, 404);
  if (Date.parse(attempt.expires_at) <= now.getTime()) return json({ ok: false, error: "payment_attempt_expired" }, 410);
  if (attempt.state === "rejected" || attempt.state === "consumed") {
    return json({ ok: false, error: `payment_attempt_${attempt.state}` }, 409);
  }
  if (Number(attempt.verify_count) >= MAX_SUMUP_VERIFICATIONS) return json({ ok: false, error: "verification_limit_reached" }, 429);

  let claim;
  try {
    claim = await env.DB.prepare(`UPDATE sumup_payment_attempts SET verify_count = verify_count + 1,
      last_checked_at = ?, updated_at = ? WHERE attempt_id = ? AND user_id = ? AND state IN ('pending','verified')
      AND expires_at > ? AND verify_count < ? AND
      (last_checked_at IS NULL OR julianday(?) - julianday(last_checked_at) >= (1.0 / 86400.0))`)
      .bind(nowIso, nowIso, attemptId, authUser.user_id, nowIso, MAX_SUMUP_VERIFICATIONS, nowIso).run();
  } catch { return json({ ok: false, error: "payment_attempt_update_failed" }, 503); }
  if (Number(claim?.meta?.changes || 0) !== 1) return json({ ok: false, error: "verification_already_running_or_limited" }, 429);

  const check = await verifySumupTransaction(attempt, env,
    typeof env.SUMUP_FETCH === "function" ? env.SUMUP_FETCH : globalThis.fetch);
  const terminal = ["MISMATCH", "REFUNDED", "CHARGEBACK", "CHARGE_BACK", "CANCELLED", "FAILED", "NON_COLLECTION"]
    .includes(check.status);
  const state = check.verified ? "verified" : terminal ? "rejected" : "pending";
  const verifiedAt = check.verified ? nowIso : null;
  const transactionCode = check.verified ? String(check.transaction_code || "").slice(0, 32) : "";
  try {
    await env.DB.prepare(`UPDATE sumup_payment_attempts SET state = ?, sumup_status = ?,
      transaction_code = ?, verified_at = ?, updated_at = ? WHERE attempt_id = ? AND user_id = ?
      AND state IN ('pending','verified')`)
      .bind(state, check.status, transactionCode, verifiedAt, nowIso, attemptId, authUser.user_id).run();
  } catch { return json({ ok: false, error: "payment_attempt_update_failed" }, 503); }
  return json({ ok: true, ...check, attempt_id: attemptId, state });
}

async function createSumupPaymentCancellation(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.PAYMENT_CANCELLATIONS_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "payment_cancellation_write_disabled" }, 503);
  }
  if (!env.DB || typeof env.DB.prepare !== "function") return json({ ok: false, error: "d1_binding_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_PAYMENT_ATTEMPT_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const cancellationId = String(body?.cancellation_id || "").trim();
  const operationId = String(body?.operation_id || "").trim();
  const attemptId = String(body?.attempt_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(cancellationId)) return json({ ok: false, error: "invalid_cancellation_id" }, 400);
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) return json({ ok: false, error: "invalid_operation_id" }, 400);
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(attemptId)) return json({ ok: false, error: "invalid_attempt_id" }, 400);
  if (body?.refund_confirmed !== true) return json({ ok: false, error: "refund_confirmation_required" }, 400);

  const responseFor = (row, idempotent) => json({
    ok: true, status: "confirmed", idempotent,
    cancellation_id: row.cancellation_id, attempt_id: row.attempt_id,
    refunded_cash_cents: Number(row.refunded_cash_cents || 0),
    refunded_cheque_cents: Number(row.refunded_cheque_cents || 0)
  }, idempotent ? 200 : 201);
  const lookup = async () => env.DB.prepare(`SELECT cancellation_id, operation_id, attempt_id, user_id,
    refunded_cash_cents, refunded_cheque_cents
    FROM sumup_payment_cancellations
    WHERE cancellation_id = ? OR operation_id = ? OR attempt_id = ? LIMIT 1`)
    .bind(cancellationId, operationId, attemptId).first();
  const existingResult = async () => {
    const existing = await lookup();
    if (!existing) return null;
    if (existing.cancellation_id !== cancellationId || existing.operation_id !== operationId ||
        existing.attempt_id !== attemptId || existing.user_id !== authUser.user_id) {
      return json({ ok: false, error: "payment_cancellation_conflict" }, 409);
    }
    return responseFor(existing, true);
  };
  try {
    const replay = await existingResult();
    if (replay) return replay;
  } catch { return json({ ok: false, error: "payment_cancellation_read_failed" }, 503); }

  let attempt;
  try {
    attempt = await env.DB.prepare(`SELECT attempt_id, transaction_id, user_id, mission_id, journee_id,
      stock_mission_id, amount_cents, payment_mode, partial_cash_cents, partial_cheque_cents,
      sale_total_cents, state, sumup_status
      FROM sumup_payment_attempts WHERE attempt_id = ? AND user_id = ?`)
      .bind(attemptId, authUser.user_id).first();
  } catch { return json({ ok: false, error: "payment_attempt_read_failed" }, 503); }
  if (!attempt) return json({ ok: false, error: "payment_attempt_not_found" }, 404);
  const safeStatus = String(attempt.sumup_status || "").trim().toUpperCase();
  const cash = Number(attempt.partial_cash_cents || 0);
  const cheque = Number(attempt.partial_cheque_cents || 0);
  const card = Number(attempt.amount_cents || 0);
  if (attempt.state !== "rejected" || attempt.payment_mode !== "MIXTE" ||
      !["FAILED", "CANCELLED", "NON_COLLECTION"].includes(safeStatus) ||
      !Number.isSafeInteger(cash) || !Number.isSafeInteger(cheque) || cash < 0 || cheque < 0 ||
      cash + cheque <= 0 || cash + cheque + card !== Number(attempt.sale_total_cents)) {
    return json({ ok: false, error: "payment_attempt_not_cancellable" }, 409);
  }

  const now = new Date().toISOString();
  try {
    const result = await env.DB.prepare(`INSERT INTO sumup_payment_cancellations
      (cancellation_id, operation_id, attempt_id, transaction_id, user_id, mission_id, journee_id,
       stock_mission_id, payment_mode, sumup_status, sumup_amount_cents, refunded_cash_cents,
       refunded_cheque_cents, status, refund_confirmed_at, created_at)
      SELECT ?, ?, a.attempt_id, a.transaction_id, a.user_id, a.mission_id, a.journee_id,
       a.stock_mission_id, a.payment_mode, a.sumup_status, a.amount_cents, a.partial_cash_cents,
       a.partial_cheque_cents, 'ANNULATION_APRES_ENCAISSEMENT', ?, ?
      FROM sumup_payment_attempts a
      WHERE a.attempt_id = ? AND a.user_id = ? AND a.state = 'rejected'
        AND a.payment_mode = 'MIXTE' AND a.sumup_status IN ('FAILED','CANCELLED','NON_COLLECTION')
        AND a.partial_cash_cents + a.partial_cheque_cents > 0
        AND a.partial_cash_cents + a.partial_cheque_cents + a.amount_cents = a.sale_total_cents`)
      .bind(cancellationId, operationId, now, now, attemptId, authUser.user_id).run();
    if (Number(result?.meta?.changes || 0) === 1) {
      return responseFor({
        cancellation_id: cancellationId, attempt_id: attemptId,
        refunded_cash_cents: cash, refunded_cheque_cents: cheque
      }, false);
    }
    const replay = await existingResult();
    return replay || json({ ok: false, error: "payment_attempt_not_cancellable" }, 409);
  } catch {
    try {
      const replay = await existingResult();
      if (replay) return replay;
    } catch { /* Do not expose SQL or payment records to clients. */ }
    return json({ ok: false, error: "payment_cancellation_write_failed" }, 503);
  }
}

function eventPlanRevision(value, field) {
  const revision = Number(value ?? 0);
  if (!Number.isSafeInteger(revision) || revision < 0 || revision > 1000000000) {
    throw new TypeError(`invalid_${field}_revision`);
  }
  return revision;
}

function isIsoCalendarDate(value) {
  const date = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function validateEventPlanBundle(body, authUser) {
  if (authUser.role !== "admin") throw new TypeError("event_plan_admin_required");
  const operationId = String(body?.operation_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) throw new TypeError("invalid_operation_id");
  const rawInscription = body?.inscription;
  if (!rawInscription || typeof rawInscription !== "object" || Array.isArray(rawInscription)) {
    throw new TypeError("invalid_event_plan_inscription");
  }
  const inscriptionId = String(rawInscription.inscription_id || "").trim();
  if (!inscriptionId || inscriptionId.length > 128) throw new TypeError("event_plan_inscription_id_required");
  const expected = body.expected_revisions && typeof body.expected_revisions === "object" ? body.expected_revisions : {};
  const now = new Date().toISOString();
  const inscription = prepareVersionedRow("inscriptions_evenements", rawInscription, now);
  const inscriptionRevision = eventPlanRevision(expected.inscription ?? rawInscription._server_revision, "inscription");

  const rawEvent = body.event || body.mission || null;
  let event = null;
  let eventId = "";
  let eventRevision = null;
  if (rawEvent !== null) {
    if (!rawEvent || typeof rawEvent !== "object" || Array.isArray(rawEvent)) throw new TypeError("invalid_event_plan_event");
    eventId = String(rawEvent.mission_id || "").trim();
    if (!eventId || eventId.length > 128 || String(rawEvent.inscription_id || "") !== inscriptionId ||
        String(inscription.evenement_id || inscription.mission_id || "") !== eventId) {
      throw new TypeError("event_plan_event_link_mismatch");
    }
    event = prepareVersionedRow("missions_vente", rawEvent, now);
    eventRevision = eventPlanRevision(expected.mission ?? rawEvent._server_revision, "mission");
    if (!isIsoCalendarDate(event.date_debut) || !isIsoCalendarDate(event.date_fin) || event.date_fin < event.date_debut) {
      throw new TypeError("event_plan_event_dates_invalid");
    }
    const acceptedStatus = String(inscription.statut || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase() === "ACCEPTE";
    const acceptedFlag = truthyDatabaseValue(inscription.acceptation);
    if (eventRevision === 0 && !acceptedStatus && !acceptedFlag) throw new TypeError("event_plan_inscription_not_accepted");
  }

  const rawDays = body.journees || [];
  if (!Array.isArray(rawDays) || rawDays.length > MAX_EVENT_PLAN_DAYS || (rawDays.length > 0 && !event)) {
    throw new TypeError("invalid_event_plan_days");
  }
  const dayIds = new Set();
  const activeDates = new Set();
  const days = rawDays.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("invalid_event_plan_day");
    const dayId = String(raw.journee_id || "").trim();
    const status = String(raw.statut || "prevu").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    if (!dayId || dayId.length > 128 || dayIds.has(dayId) || String(raw.mission_id || "") !== eventId ||
        (raw.evenement_id && String(raw.evenement_id) !== eventId) || String(raw.stock_mission_id || "").trim() ||
        !["prevu", "annule"].includes(status) || String(raw.started_at || "").trim() || String(raw.closed_at || "").trim() ||
        !isIsoCalendarDate(raw.date)) {
      throw new TypeError("event_plan_day_context_mismatch");
    }
    if (status === "prevu" && (String(raw.date) < String(event.date_debut) || String(raw.date) > String(event.date_fin) || activeDates.has(String(raw.date)))) {
      throw new TypeError("event_plan_day_outside_event_dates");
    }
    if (status === "prevu") activeDates.add(String(raw.date));
    dayIds.add(dayId);
    const revision = eventPlanRevision(expected.days?.[dayId] ?? raw._server_revision, "day");
    return { id: dayId, revision, row: prepareVersionedRow("journees_vente", { ...raw, evenement_id: eventId }, now) };
  });

  const rows = [
    { table: "inscriptions_evenements", id: inscriptionId, revision: inscriptionRevision, row: inscription },
    ...(event ? [{ table: "missions_vente", id: eventId, revision: eventRevision, row: event }] : []),
    ...days.map((item) => ({ table: "journees_vente", id: item.id, revision: item.revision, row: item.row }))
  ];
  const canonicalRows = rows.map((item) => ({ table: item.table, id: item.id, revision: item.revision,
    row: { ...item.row, created_at: undefined, updated_at: undefined } }));
  return { operationId, inscriptionId, eventId, inscription, event, days, rows, canonicalRows, now };
}

async function saveEventPlanBundle(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.BUSINESS_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "business_write_disabled" }, 503);
  }
  if (authUser.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_EVENT_PLAN_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }
  let plan;
  try { plan = validateEventPlanBundle(body, authUser); }
  catch (error) {
    const code = String(error?.message || "invalid_event_plan").split(":")[0];
    return json({ ok: false, error: code }, code === "event_plan_admin_required" ? 403 : 400);
  }

  const fingerprint = await sha256(JSON.stringify(canonicalize(plan.canonicalRows)));
  const operationRows = {
    inscription: plan.inscription,
    event: plan.event,
    journees: plan.days.map((item) => item.row),
    expected_revisions: {
      inscription: plan.rows[0].revision,
      mission: plan.event ? plan.rows.find((row) => row.table === "missions_vente").revision : null,
      days: Object.fromEntries(plan.days.map((item) => [item.id, item.revision]))
    }
  };
  const resultPayload = {
    inscription_id: plan.inscriptionId,
    mission_id: plan.eventId || "",
    revision: Object.fromEntries(plan.rows.map((item) => [`${item.table}:${item.id}`, item.revision + 1])),
    day_count: plan.days.length,
    updated_at: plan.now
  };
  const revisionGuards = plan.rows.map((item) => closureRevisionGuard(
    item.table, SOURCE_TABLES[item.table].keyField, item.id, item.revision));
  const safeDayGuards = plan.days.map((item) => ({
    sql: `(${item.revision === 0 ? "1 = 1" : `NOT EXISTS (
      SELECT 1 FROM journees_vente AS current_day
      WHERE current_day.journee_id = ? AND (
        coalesce(current_day.stock_mission_id,'') <> '' OR coalesce(current_day.started_at,'') <> '' OR
        coalesce(current_day.closed_at,'') <> '' OR
        lower(trim(coalesce(current_day.statut,'prevu'))) NOT IN ('prevu','annule')
      )
    )`})`,
    params: item.revision === 0 ? [] : [item.id]
  }));
  const dateChangeGuard = plan.event ? {
    sql: `NOT EXISTS (
      SELECT 1 FROM missions_vente AS current_event
      WHERE current_event.mission_id = ?
        AND (coalesce(current_event.date_debut,'') <> ? OR coalesce(current_event.date_fin,'') <> ?)
        AND EXISTS (SELECT 1 FROM journees_vente AS d WHERE d.mission_id = current_event.mission_id
          AND (coalesce(d.stock_mission_id,'') <> '' OR coalesce(d.started_at,'') <> '' OR coalesce(d.closed_at,'') <> ''
            OR lower(trim(coalesce(d.statut,''))) NOT IN ('prevu','annule')))
    )`,
    params: [plan.eventId, String(plan.event.date_debut || ""), String(plan.event.date_fin || "")]
  } : null;
  const guardsSql = [...revisionGuards.map((item) => item.sql), ...safeDayGuards.map((item) => item.sql), ...(dateChangeGuard ? [dateChangeGuard.sql] : [])].join(" AND ");
  const guardParams = [...revisionGuards.flatMap((item) => item.params), ...safeDayGuards.flatMap((item) => item.params), ...(dateChangeGuard?.params || [])];
  const payloadJson = JSON.stringify(canonicalize(operationRows));
  const statements = [env.DB.prepare(`INSERT OR IGNORE INTO sync_operations
    (operation_id, operation_type, user_id, payload_json, payload_fingerprint, status, result_json, created_at, updated_at, server_cursor)
    SELECT ?, 'event-plan.save', ?, ?, ?, 'pending', ?, ?, ?, NULL WHERE ${guardsSql}`)
    .bind(plan.operationId, authUser.user_id, payloadJson, fingerprint, JSON.stringify(resultPayload), plan.now, plan.now, ...guardParams)];
  for (const item of plan.rows) {
    const upsert = makeClosureUpsert(item.table, item.row, plan.operationId, fingerprint, item.revision);
    statements.push(env.DB.prepare(upsert.sql).bind(...upsert.params));
  }
  for (const item of plan.rows) {
    const table = SOURCE_TABLES[item.table];
    statements.push(env.DB.prepare(`INSERT INTO change_log
      (entity_type, record_id, change_type, revision, changed_at, operation_id)
      SELECT ?, ?, ?, entity."_revision", ?, ? FROM ${quoteIdentifier(item.table)} AS entity
      WHERE entity.${quoteIdentifier(table.keyField)} = ? AND entity."updated_at" = ? AND EXISTS (
        SELECT 1 FROM sync_operations WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending')`)
      .bind(item.table, item.id, item.revision === 0 ? "create" : "upsert", plan.now, plan.operationId,
        item.id, plan.now, plan.operationId, fingerprint));
  }
  statements.push(env.DB.prepare(`UPDATE sync_operations SET status = 'confirmed', result_json = ?,
      server_cursor = (SELECT max(cursor) FROM change_log WHERE operation_id = ?), updated_at = ?
      WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending'
        AND (SELECT count(*) FROM change_log WHERE operation_id = ?) = ?`)
    .bind(JSON.stringify(resultPayload), plan.operationId, plan.now, plan.operationId, fingerprint,
      plan.operationId, plan.rows.length));
  statements.push(env.DB.prepare(`DELETE FROM sync_operations WHERE operation_id = ? AND status = 'pending'
      AND NOT EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)`)
    .bind(plan.operationId, plan.operationId));

  let batchResults;
  try { batchResults = await env.DB.batch(statements); }
  catch { return json({ ok: false, error: "event_plan_write_failed" }, 503); }
  try {
    const existing = await env.DB.prepare(`SELECT operation_type, user_id, payload_fingerprint, status, result_json, server_cursor
      FROM sync_operations WHERE operation_id = ?`).bind(plan.operationId).first();
    if (existing) {
      if (existing.operation_type !== "event-plan.save" || existing.user_id !== authUser.user_id ||
          existing.payload_fingerprint !== fingerprint || existing.status !== "confirmed") {
        return json({ ok: false, error: "idempotency_conflict" }, 409);
      }
      return json({ ok: true, status: "confirmed", idempotent: Number(batchResults?.[0]?.meta?.changes || 0) === 0,
        ...(existing.result_json ? JSON.parse(existing.result_json) : {}), server_cursor: Number(existing.server_cursor || 0) });
    }
    return json({ ok: false, error: "event_plan_revision_conflict" }, 409);
  } catch { return json({ ok: false, error: "event_plan_write_unavailable" }, 503); }
}



const MAX_PRODUCTION_WRITE_BYTES = 192 * 1024;
const MAX_PRODUCTION_WRITE_ROWS = 40;
const PRODUCTION_BUNDLE_TABLES = Object.freeze({
  historical: new Set(["missions_vente", "missions_stock", "journees_vente", "transactions", "ventes_lignes", "frais"]),
  recipe: new Set(["recettes", "recettes_ingredients", "ingredients"]),
  cuvee: new Set(["cuvees", "cuvees_ingredients_reels", "cuvees_matieres_consommees", "mouvements_matieres", "matieres_lots"]),
  materials: new Set(["matieres_premieres", "matieres_lots", "mouvements_matieres"])
});

function validateProductionBundle(body, authUser) {
  if (authUser.role !== "admin") throw new TypeError("production_admin_required");
  const operationId = String(body?.operation_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) throw new TypeError("invalid_operation_id");
  const bundleType = String(body?.bundle_type || "");
  const allowedTables = PRODUCTION_BUNDLE_TABLES[bundleType];
  if (!allowedTables) throw new TypeError("invalid_production_bundle_type");
  const rawRows = body?.rows;
  if (!Array.isArray(rawRows) || rawRows.length < 1 || rawRows.length > MAX_PRODUCTION_WRITE_ROWS) {
    throw new TypeError("invalid_production_rows");
  }
  const now = new Date().toISOString();
  const ids = new Set();
  const rows = rawRows.map((item) => {
    const tableName = String(item?.table || "");
    if (!allowedTables.has(tableName) || !SOURCE_TABLES[tableName]) {
      throw new TypeError("production_table_not_allowed");
    }
    const raw = item?.row;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("invalid_production_row");
    const definition = SOURCE_TABLES[tableName];
    const expectedRevision = Number(item.expected_revision);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision > 1000000000) {
      throw new TypeError("invalid_production_revision");
    }
    const id = String(raw[definition.keyField] || "").trim();
    if (!id || id.length > 128) throw new TypeError("production_id_required");
    const compound = tableName + ":" + id;
    if (ids.has(compound)) throw new TypeError("duplicate_production_row");
    ids.add(compound);
    if (bundleType === "historical" && !Number.isFinite(Date.parse(String(raw.created_at || "")))) {
      throw new TypeError("historical_created_at_required");
    }
    const input = { ...raw };
    if (definition.columns.includes("created_at") && !input.created_at) input.created_at = now;
    const row = prepareSourceRow(tableName, input, definition.columns.includes("updated_at") ? { updated_at: now } : {});
    return { table: tableName, id, row, expectedRevision };
  });
  const byTable = (table) => rows.filter((item) => item.table === table);
  if (bundleType === "historical") {
    const events = byTable("missions_vente"), stocks = byTable("missions_stock"), days = byTable("journees_vente");
    if (events.length !== 1 || stocks.length !== 1 || days.length !== 1) throw new TypeError("historical_context_required");
    const event = events[0], stock = stocks[0], day = days[0];
    const isHistorical = item => String(item.row.source || "") === "SAISIE_HISTORIQUE" &&
      Number.isFinite(Date.parse(String(item.row.created_at || "")));
    if (rows.some(item => !isHistorical(item)) ||
        String(stock.row.evenement_id || "") !== event.id ||
        String(day.row.mission_id || "") !== event.id || String(day.row.stock_mission_id || "") !== stock.id ||
        !isIsoCalendarDate(day.row.date) || String(event.row.date_debut || "") !== String(day.row.date) ||
        String(event.row.date_fin || "") !== String(day.row.date) ||
        [event, stock, day].some(item => String(item.row.statut || "") !== "cloture")) {
      throw new TypeError("historical_context_mismatch");
    }
    const transactions = byTable("transactions");
    const txIds = new Set(transactions.map(item => item.id));
    if ([...transactions, ...byTable("ventes_lignes"), ...byTable("frais")].some(item =>
      String(item.row.journee_id || "") !== day.id || String(item.row.stock_mission_id || "") !== stock.id)) {
      throw new TypeError("historical_relation_mismatch");
    }
    if (transactions.some(item => String(item.row.mission_id || "") !== stock.id ||
        !["validee", "annulee"].includes(String(item.row.statut || ""))) ||
        byTable("ventes_lignes").some(item => !txIds.has(String(item.row.transaction_id || "")) ||
          String(item.row.evenement_id || "") !== event.id ||
          !["valide", "annule"].includes(String(item.row.statut || "")))) {
      throw new TypeError("historical_relation_mismatch");
    }
    const revenue = transactions.filter(item => item.row.statut === "validee")
      .reduce((sum, item) => sum + moneyToCents(item.row.total_encaisse_ttc || 0, "historical_revenue"), 0);
    const expenses = byTable("frais").filter(item => item.row.statut !== "annule")
      .reduce((sum, item) => sum + moneyToCents(item.row.montant_ttc ?? item.row.montant ?? 0, "historical_expense"), 0);
    if (revenue < 0 || expenses < 0 ||
        [stock, day].some(item => moneyToCents(item.row.ca_total_ttc || 0, "historical_ca") !== revenue ||
          moneyToCents(item.row.total_frais_ttc || 0, "historical_frais") !== expenses)) {
      throw new TypeError("historical_amount_mismatch");
    }
  } else if (bundleType === "recipe") {
    const recipes = byTable("recettes");
    if (recipes.length !== 1) throw new TypeError("production_recipe_required");
    const recipeId = recipes[0].id;
    if (byTable("recettes_ingredients").some((item) => String(item.row.recette_id || "") !== recipeId)) {
      throw new TypeError("production_recipe_ingredient_mismatch");
    }
  } else if (bundleType === "cuvee") {
    const batches = byTable("cuvees");
    if (batches.length !== 1) throw new TypeError("production_cuvee_required");
    const cuveeId = batches[0].id;
    if (byTable("cuvees_ingredients_reels").some((item) => String(item.row.cuvee_id || "") !== cuveeId) ||
        byTable("cuvees_matieres_consommees").some((item) => String(item.row.cuvee_id || "") !== cuveeId)) {
      throw new TypeError("production_cuvee_relation_mismatch");
    }
    const consumptions = byTable("cuvees_matieres_consommees");
    const movements = byTable("mouvements_matieres");
    const lotUpdates = byTable("matieres_lots");
    const consumptionByLot = new Map();
    for (const item of consumptions) {
      const lotId = String(item.row.lot_id || "");
      const quantity = Number(item.row.quantite_consommee);
      if (!lotId || !String(item.row.matiere_id || "") || !Number.isFinite(quantity) || quantity <= 0 ||
          consumptionByLot.has(lotId)) {
        throw new TypeError("production_cuvee_relation_mismatch");
      }
      consumptionByLot.set(lotId, item);
    }
    const movementByLot = new Map();
    for (const item of movements) {
      const lotId = String(item.row.lot_id || "");
      const consumption = consumptionByLot.get(lotId);
      const movementQuantity = Number(item.row.quantite);
      if (String(item.row.type_mouvement || "") !== "consommation_cuvee" ||
          String(item.row.source_type || "") !== "cuvee" || String(item.row.source_id || "") !== cuveeId ||
          !consumption || String(item.row.matiere_id || "") !== String(consumption.row.matiere_id || "") ||
          !Number.isFinite(movementQuantity) ||
          Math.abs(movementQuantity + Number(consumption.row.quantite_consommee)) > 0.000001 ||
          movementByLot.has(lotId)) {
        throw new TypeError("production_cuvee_movement_mismatch");
      }
      movementByLot.set(lotId, item);
    }
    const lotUpdateById = new Map();
    for (const item of lotUpdates) {
      const lotId = String(item.row.lot_id || "");
      if (lotUpdateById.has(lotId)) throw new TypeError("production_cuvee_relation_mismatch");
      lotUpdateById.set(lotId, item);
    }
    if (movementByLot.size !== consumptionByLot.size || lotUpdateById.size !== consumptionByLot.size) {
      throw new TypeError("production_cuvee_relation_mismatch");
    }
    for (const [lotId, consumption] of consumptionByLot) {
      const lotUpdate = lotUpdateById.get(lotId);
      const remaining = Number(lotUpdate?.row?.quantite_restante);
      if (!lotUpdate || String(lotUpdate.row.matiere_id || "") !== String(consumption.row.matiere_id || "")) {
        throw new TypeError("production_cuvee_relation_mismatch");
      }
      if (lotUpdate.expectedRevision < 1) throw new TypeError("production_cuvee_lot_revision_required");
      if (!Number.isFinite(remaining) || remaining < 0) throw new TypeError("production_cuvee_lot_balance_invalid");
    }
  } else if (bundleType === "materials") {
    const materialsById = new Map(byTable("matieres_premieres").map((item) => [item.id, item]));
    const lotsById = new Map(byTable("matieres_lots").map((item) => [item.id, item]));
    const movements = byTable("mouvements_matieres");
    const archiveOnly = rows.length === 1 && materialsById.size === 0 && lotsById.size === 1 && movements.length === 0;
    if (archiveOnly) {
      const [lot] = lotsById.values();
      if (lot.expectedRevision < 1 || String(lot.row.statut || "") !== "archivee" ||
          Number(lot.row.quantite_restante) !== 0) {
        throw new TypeError("production_material_archive_requires_empty_lot");
      }
    } else {
      for (const item of byTable("matieres_lots")) {
        const materialId = String(item.row.matiere_id || "");
        if (!materialId || (materialsById.size > 0 && !materialsById.has(materialId))) {
          throw new TypeError("production_material_relation_mismatch");
        }
      }
      const movementByLot = new Map();
      for (const item of movements) {
        const lotId = String(item.row.lot_id || "");
        const lot = lotsById.get(lotId);
        if (!lot || String(item.row.matiere_id || "") !== String(lot.row.matiere_id || "") ||
            String(item.row.type_mouvement || "") !== "achat" ||
            String(item.row.source_type || "") !== "achat_lot" || String(item.row.source_id || "") !== lotId ||
            movementByLot.has(lotId)) {
          throw new TypeError("production_material_relation_mismatch");
        }
        movementByLot.set(lotId, item);
      }
      if (movementByLot.size !== lotsById.size) throw new TypeError("production_material_relation_mismatch");
    }
  }
  return { operationId, bundleType, rows, now };
}

async function saveProductionBundle(request, env, authUser, historicalOnly = false) {
  const operationType = historicalOnly ? "historical-day.save" : "production.save";
  const enabled = historicalOnly ? env.HISTORICAL_WRITE_ENABLED : env.PRODUCTION_WRITE_ENABLED;
  if (env.ENVIRONMENT !== "development" || enabled !== "true") {
    return json({ ok: false, error: historicalOnly ? "historical_write_disabled" : "production_write_disabled" }, 503);
  }
  if (authUser.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_PRODUCTION_WRITE_BYTES) {
    return json({ ok: false, error: "payload_too_large" }, 413);
  }
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }
  let bundle;
  try { bundle = validateProductionBundle(body, authUser); }
  catch (error) {
    const code = String(error?.message || "invalid_production_bundle").split(":")[0];
    return json({ ok: false, error: code }, code === "production_admin_required" ? 403 : 400);
  }
  if ((bundle.bundleType === "historical") !== historicalOnly) return json({ ok: false, error: "invalid_bundle_route" }, 400);
  const stableRows = bundle.rows.map((item) => ({
    table: item.table, id: item.id, expected_revision: item.expectedRevision,
    row: { ...item.row, ...(Object.hasOwn(item.row, "updated_at") ? { updated_at: "" } : {}) }
  }));
  const fingerprintPayload = { bundle_type: bundle.bundleType, rows: stableRows };
  const fingerprint = await sha256(JSON.stringify(canonicalize(fingerprintPayload)));
  const payloadJson = JSON.stringify(canonicalize(fingerprintPayload));
  const revisions = Object.fromEntries(bundle.rows.map((item) =>
    [item.table + ":" + item.id, item.expectedRevision + 1]));
  const resultJson = JSON.stringify({ bundle_type: bundle.bundleType, revisions, updated_at: bundle.now });
  const guards = bundle.rows.map((item) => {
    const definition = SOURCE_TABLES[item.table];
    const key = quoteIdentifier(definition.keyField);
    const table = quoteIdentifier(item.table);
    if (item.expectedRevision === 0) {
      return { sql: "NOT EXISTS (SELECT 1 FROM " + table + " WHERE " + key + " = ?)", params: [item.id] };
    }
    return { sql: "EXISTS (SELECT 1 FROM " + table + " WHERE " + key + " = ? AND \"_revision\" = ?" +
      (historicalOnly ? " AND source = 'SAISIE_HISTORIQUE'" : "") + ")",
      params: [item.id, item.expectedRevision] };
  });
  const stockGuards = bundle.bundleType === "cuvee" ? bundle.rows
    .filter((item) => item.table === "cuvees_matieres_consommees")
    .map((consumption) => {
      const lotUpdate = bundle.rows.find((item) => item.table === "matieres_lots" &&
        item.id === String(consumption.row.lot_id || ""));
      const quantity = Number(consumption.row.quantite_consommee);
      const remaining = Number(lotUpdate.row.quantite_restante);
      return {
        sql: "EXISTS (SELECT 1 FROM matieres_lots AS current_lot WHERE current_lot.lot_id = ? " +
          "AND current_lot._revision = ? AND current_lot.matiere_id = ? " +
          "AND CAST(current_lot.quantite_restante AS REAL) >= ? " +
          "AND abs(CAST(current_lot.quantite_restante AS REAL) - ? - CAST(? AS REAL)) < 0.000001)",
        params: [lotUpdate.id, lotUpdate.expectedRevision, String(consumption.row.matiere_id || ""),
          quantity, quantity, remaining]
      };
    }) : [];
  const existingMaterialGuards = bundle.bundleType === "materials" ? bundle.rows
    .filter((item) => item.table === "matieres_lots" &&
      !bundle.rows.some((candidate) => candidate.table === "matieres_premieres" &&
        candidate.id === String(item.row.matiere_id || "")))
    .map((item) => ({
      sql: "EXISTS (SELECT 1 FROM matieres_premieres WHERE matiere_id = ?)",
      params: [String(item.row.matiere_id || "")]
    })) : [];
  const materialArchiveGuards = bundle.bundleType === "materials" ? bundle.rows
    .filter((item) => item.table === "matieres_lots" && String(item.row.statut || "") === "archivee")
    .map((item) => {
      const immutableFields = SOURCE_TABLES.matieres_lots.columns
        .filter((field) => !["statut", "updated_at", "quantite_restante"].includes(field));
      const unchanged = immutableFields.map((field) =>
        `COALESCE(current_lot.${quoteIdentifier(field)}, '') = ?`).join(" AND ");
      return {
        sql: "EXISTS (SELECT 1 FROM matieres_lots AS current_lot WHERE current_lot.lot_id = ? " +
          "AND current_lot._revision = ? AND CAST(current_lot.quantite_restante AS REAL) = 0 " +
          "AND current_lot.statut NOT IN ('archivee', 'archivée', 'archive') AND " + unchanged + ")",
        params: [item.id, item.expectedRevision, ...immutableFields.map((field) => String(item.row[field] ?? ""))]
      };
    }) : [];
  const allGuards = [...guards, ...stockGuards, ...existingMaterialGuards, ...materialArchiveGuards];
  const guardSql = allGuards.map((guard) => guard.sql).join(" AND ");
  const guardParams = allGuards.flatMap((guard) => guard.params);
  const statements = [env.DB.prepare("INSERT OR IGNORE INTO sync_operations " +
    "(operation_id, operation_type, user_id, payload_json, payload_fingerprint, status, result_json, created_at, updated_at, server_cursor) " +
    "SELECT ?, '" + operationType + "', ?, ?, ?, 'pending', ?, ?, ?, NULL WHERE " + guardSql)
    .bind(bundle.operationId, authUser.user_id, payloadJson, fingerprint, resultJson,
      bundle.now, bundle.now, ...guardParams)];
  for (const item of bundle.rows) {
    const upsert = makeClosureUpsert(item.table, item.row, bundle.operationId, fingerprint, item.expectedRevision, historicalOnly);
    statements.push(env.DB.prepare(upsert.sql).bind(...upsert.params));
  }
  for (const item of bundle.rows) {
    statements.push(env.DB.prepare("INSERT INTO change_log " +
      "(entity_type, record_id, change_type, revision, changed_at, operation_id) " +
      "SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM sync_operations " +
      "WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending')")
      .bind(item.table, item.id, item.expectedRevision === 0 ? "create" : "upsert",
        item.expectedRevision + 1, bundle.now, bundle.operationId, bundle.operationId, fingerprint));
  }
  statements.push(env.DB.prepare("UPDATE sync_operations SET status = 'confirmed', result_json = ?, " +
    "server_cursor = (SELECT max(cursor) FROM change_log WHERE operation_id = ?), updated_at = ? " +
    "WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending' " +
    "AND (SELECT count(*) FROM change_log WHERE operation_id = ?) = ?")
    .bind(resultJson, bundle.operationId, bundle.now, bundle.operationId, fingerprint,
      bundle.operationId, bundle.rows.length));
  statements.push(env.DB.prepare("DELETE FROM sync_operations WHERE operation_id = ? AND status = 'pending' " +
    "AND NOT EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)")
    .bind(bundle.operationId, bundle.operationId));
  let batchResults;
  try { batchResults = await env.DB.batch(statements); }
  catch { return json({ ok: false, error: "production_write_failed" }, 503); }
  try {
    const existing = await env.DB.prepare("SELECT operation_type, user_id, payload_fingerprint, status, result_json, server_cursor " +
      "FROM sync_operations WHERE operation_id = ?").bind(bundle.operationId).first();
    if (existing) {
      if (existing.operation_type !== operationType || existing.user_id !== authUser.user_id ||
          existing.payload_fingerprint !== fingerprint || existing.status !== "confirmed") {
        return json({ ok: false, error: "idempotency_conflict" }, 409);
      }
      return json({ ok: true, status: "confirmed", idempotent: Number(batchResults?.[0]?.meta?.changes || 0) === 0,
        ...(existing.result_json ? JSON.parse(existing.result_json) : {}),
        server_cursor: Number(existing.server_cursor || 0) });
    }
    return json({ ok: false, error: "production_revision_conflict" }, 409);
  } catch { return json({ ok: false, error: "production_write_unavailable" }, 503); }
}

const MAX_CLIENT_WRITE_BYTES = 32 * 1024;
const MAX_PRO_ORDER_WRITE_BYTES = 128 * 1024;

function validateClientBundle(body, authUser) {
  if (authUser.role !== "admin") throw new TypeError("client_admin_required");
  const operationId = String(body?.operation_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) throw new TypeError("invalid_operation_id");
  const raw = body?.client;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("invalid_client");
  const clientId = String(raw.client_id || "").trim();
  if (!clientId || clientId.length > 128) throw new TypeError("client_id_required");
  const expectedRevision = Number(body.expected_revision ?? 0);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision > 1000000000) {
    throw new TypeError("invalid_client_revision");
  }
  const now = new Date().toISOString();
  const fields = SOURCE_TABLES.clients.columns;
  if (Object.keys(raw).some((field) => !fields.includes(field))) throw new TypeError("invalid_client_column");
  const input = {};
  for (const field of fields) {
    if (raw[field] !== undefined) input[field] = raw[field];
  }
  const client = prepareSourceRow("clients", input, {
    client_id: clientId,
    created_at: String(raw.created_at || now),
    updated_at: now
  });
  return { operationId, clientId, client, expectedRevision, now };
}

function makeClientUpsert(client, operationId, fingerprint, expectedRevision) {
  const fields = Object.keys(client);
  const insertFields = [...fields, "_source_row_number", "_source_values_json", "_source_import_id", "_revision"];
  const values = [...fields.map(() => "?"), "0", "?", "'api-v3'", "1"];
  const updates = fields.filter((field) => field !== "created_at")
    .map((field) => `${quoteIdentifier(field)} = excluded.${quoteIdentifier(field)}`);
  updates.push('"_source_values_json" = excluded."_source_values_json"');
  updates.push('"_source_import_id" = \'api-v3\'');
  updates.push('"_revision" = "clients"."_revision" + 1');
  return {
    sql: `INSERT INTO "clients" (${insertFields.map(quoteIdentifier).join(", ")})
      SELECT ${values.join(", ")}
      WHERE EXISTS (SELECT 1 FROM sync_operations WHERE operation_id = ?
        AND payload_fingerprint = ? AND status = 'pending')
      ON CONFLICT("client_id") DO UPDATE SET ${updates.join(", ")}
      WHERE "clients"."_revision" = ?`,
    params: [...Object.values(client), JSON.stringify(client), operationId, fingerprint, expectedRevision]
  };
}

async function saveClientBundle(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.CLIENTS_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "client_write_disabled" }, 503);
  }
  if (authUser.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_CLIENT_WRITE_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }
  let client;
  try { client = validateClientBundle(body, authUser); }
  catch (error) {
    const code = String(error?.message || "invalid_client").split(":")[0];
    return json({ ok: false, error: code }, code === "client_admin_required" ? 403 : 400);
  }

  const stableClient = { ...client.client, created_at: String(body.client.created_at || ""), updated_at: "" };
  const fingerprintPayload = { client: stableClient, expected_revision: client.expectedRevision };
  const fingerprint = await sha256(JSON.stringify(canonicalize(fingerprintPayload)));
  const payloadJson = JSON.stringify(canonicalize(fingerprintPayload));
  const resultJson = JSON.stringify({
    client_id: client.clientId, revision: client.expectedRevision + 1,
    created_at: client.client.created_at, updated_at: client.now
  });
  const revisionGuard = client.expectedRevision === 0
    ? { sql: "NOT EXISTS (SELECT 1 FROM clients WHERE client_id = ?)", params: [client.clientId] }
    : { sql: "EXISTS (SELECT 1 FROM clients WHERE client_id = ? AND _revision = ?)",
      params: [client.clientId, client.expectedRevision] };
  const upsert = makeClientUpsert(client.client, client.operationId, fingerprint, client.expectedRevision);
  const statements = [
    env.DB.prepare(`INSERT OR IGNORE INTO sync_operations
      (operation_id, operation_type, user_id, payload_json, payload_fingerprint, status, result_json, created_at, updated_at, server_cursor)
      SELECT ?, 'client.upsert', ?, ?, ?, 'pending', ?, ?, ?, NULL
      WHERE ${revisionGuard.sql}`)
      .bind(client.operationId, authUser.user_id, payloadJson, fingerprint, resultJson, client.now, client.now,
        ...revisionGuard.params),
    env.DB.prepare(upsert.sql).bind(...upsert.params),
    env.DB.prepare(`INSERT INTO change_log
      (entity_type, record_id, change_type, revision, changed_at, operation_id)
      SELECT 'clients', c.client_id, ?, c._revision, ?, ? FROM clients AS c
      WHERE c.client_id = ? AND c.updated_at = ?
        AND EXISTS (SELECT 1 FROM sync_operations WHERE operation_id = ?
          AND payload_fingerprint = ? AND status = 'pending')`)
      .bind(client.expectedRevision === 0 ? "create" : "upsert", client.now, client.operationId,
        client.clientId, client.now, client.operationId, fingerprint),
    env.DB.prepare(`UPDATE sync_operations SET status = 'confirmed', result_json = ?,
      server_cursor = (SELECT max(cursor) FROM change_log WHERE operation_id = ?), updated_at = ?
      WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending'
        AND EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)`)
      .bind(resultJson, client.operationId, client.now, client.operationId, fingerprint, client.operationId),
    env.DB.prepare(`DELETE FROM sync_operations WHERE operation_id = ? AND status = 'pending'
      AND NOT EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)`)
      .bind(client.operationId, client.operationId)
  ];

  let batchResults;
  try { batchResults = await env.DB.batch(statements); }
  catch { return json({ ok: false, error: "client_write_failed" }, 503); }
  try {
    const existing = await env.DB.prepare(`SELECT operation_type, user_id, payload_fingerprint,
      status, result_json, server_cursor FROM sync_operations WHERE operation_id = ?`)
      .bind(client.operationId).first();
    if (existing) {
      if (existing.operation_type !== "client.upsert" || existing.user_id !== authUser.user_id ||
          existing.payload_fingerprint !== fingerprint || existing.status !== "confirmed") {
        return json({ ok: false, error: "idempotency_conflict" }, 409);
      }
      return json({ ok: true, status: "confirmed",
        idempotent: Number(batchResults?.[0]?.meta?.changes || 0) === 0,
        ...(existing.result_json ? JSON.parse(existing.result_json) : {}),
        server_cursor: Number(existing.server_cursor || 0) });
    }
    const current = await env.DB.prepare("SELECT _revision FROM clients WHERE client_id = ?")
      .bind(client.clientId).first();
    if ((client.expectedRevision === 0 && current) ||
        (client.expectedRevision > 0 && Number(current?._revision || 0) !== client.expectedRevision)) {
      return json({ ok: false, error: "client_revision_conflict",
        current_revision: Number(current?._revision || 0) }, 409);
    }
    return json({ ok: false, error: "client_write_failed" }, 503);
  } catch {
    return json({ ok: false, error: "client_write_unavailable" }, 503);
  }
}


function validateProOrderBundle(body, authUser) {
  if (authUser.role !== "admin") throw new TypeError("pro_order_admin_required");
  const operationId = String(body?.operation_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) throw new TypeError("invalid_operation_id");
  const rawOrder = body?.commande;
  const rawLines = body?.lignes;
  const rawDocument = body?.document;
  if (!rawOrder || typeof rawOrder !== "object" || Array.isArray(rawOrder)) throw new TypeError("invalid_pro_order");
  if (!Array.isArray(rawLines) || !rawLines.length || rawLines.length > MAX_SALE_LINES) throw new TypeError("invalid_pro_order_lines");
  if (!rawDocument || typeof rawDocument !== "object" || Array.isArray(rawDocument)) throw new TypeError("invalid_pro_order_document");

  const now = new Date().toISOString();
  const commande = prepareSourceRow("commandes_pro", rawOrder, {
    created_at: String(rawOrder.created_at || now), updated_at: now
  });
  const lignes = rawLines.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("invalid_pro_order_line");
    return prepareSourceRow("commandes_pro_lignes", row, {
      created_at: String(row.created_at || now), updated_at: now
    });
  });
  const document = prepareSourceRow("documents", rawDocument, {
    created_at: String(rawDocument.created_at || now), updated_at: now
  });
  const commandeId = String(commande.commande_id || "").trim();
  const clientId = String(commande.client_id || "").trim();
  const documentId = String(document.document_id || "").trim();
  if (!commandeId || !clientId || !documentId) throw new TypeError("pro_order_identity_required");
  const expectedClientRevision = Number(body.expected_revisions?.client);
  if (!Number.isSafeInteger(expectedClientRevision) || expectedClientRevision < 1 || expectedClientRevision > 1000000000) {
    throw new TypeError("invalid_pro_order_client_revision");
  }
  if (!isIsoCalendarDate(commande.date_commande) ||
      (commande.date_livraison_prevue && !isIsoCalendarDate(commande.date_livraison_prevue))) {
    throw new TypeError("invalid_pro_order_date");
  }
  if (commande.statut !== "facturee" ||
      !["commande_ferme", "depot_initial", "reassort_depot", "regularisation_depot"].includes(String(commande.type_operation || "")) ||
      !["paye", "partiel", "non_paye"].includes(String(commande.paiement_statut || "")) ||
      !["VIR", "CB", "ESP", "CHQ", "AUTRE"].includes(String(commande.mode_paiement || ""))) {
    throw new TypeError("invalid_pro_order_status");
  }
  const amountCents = moneyToCents(commande.montant_total_ttc, "montant_total_ttc");
  if (amountCents <= 0 || moneyToCents(commande.montant_total_ht, "montant_total_ht") !== amountCents ||
      moneyToCents(commande.taux_tva, "taux_tva") !== 0 ||
      moneyToCents(commande.montant_tva, "montant_tva") !== 0) {
    throw new TypeError("pro_order_amount_mismatch");
  }
  if (document.type_document !== "facture" || document.prestataire !== "historique" ||
      !["payee", "facture_creee"].includes(String(document.statut || "")) ||
      !String(document.numero_document || "").trim() ||
      String(document.commande_id || "") !== commandeId || String(document.client_id || "") !== clientId ||
      !isIsoCalendarDate(document.date_document) ||
      (document.date_echeance && !isIsoCalendarDate(document.date_echeance)) ||
      moneyToCents(document.montant_ttc, "document_montant_ttc") !== amountCents ||
      moneyToCents(document.montant_ht, "document_montant_ht") !== amountCents ||
      moneyToCents(document.taux_tva, "document_taux_tva") !== 0 ||
      moneyToCents(document.montant_tva, "document_montant_tva") !== 0) {
    throw new TypeError("pro_order_document_mismatch");
  }
  const lineIds = new Set();
  let lineCents = 0;
  for (const line of lignes) {
    const lineId = String(line.commande_ligne_id || "").trim();
    const quantity = Number(line.quantite);
    const total = moneyToCents(line.total_ligne_ttc, "total_ligne_ttc");
    if (!lineId || lineIds.has(lineId) || String(line.commande_id || "") !== commandeId ||
        !String(line.sku_id || "").trim() || !Number.isSafeInteger(quantity) || quantity <= 0 ||
        Number(line.quantite_facturee) !== quantity || String(line.quantite_deposee || "") !== "" ||
        String(line.quantite_vendue || "") !== "" || String(line.quantite_reprise || "") !== "" ||
        total < 0 || moneyToCents(line.total_ligne_ht, "total_ligne_ht") !== total ||
        moneyToCents(line.prix_unitaire_ttc, "prix_unitaire_ttc") !== moneyToCents(line.prix_unitaire_ht, "prix_unitaire_ht") ||
        moneyToCents(line.taux_tva, "ligne_taux_tva") !== 0) {
      throw new TypeError("invalid_pro_order_line");
    }
    lineIds.add(lineId);
    lineCents += total;
  }
  if (lineCents !== amountCents) throw new TypeError("pro_order_line_total_mismatch");
  if (document.statut === "payee" && commande.paiement_statut !== "paye") {
    throw new TypeError("pro_order_payment_status_mismatch");
  }
  return { operationId, commandeId, clientId, clientRevision: expectedClientRevision,
    documentId, commande, lignes, document, lineIds: [...lineIds], now };
}


function validateProOrderActivityBundle(body, authUser) {
  if (authUser.role !== "admin") throw new TypeError("pro_order_admin_required");
  const operationId = String(body?.operation_id || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId)) throw new TypeError("invalid_operation_id");
  const rawOrder = body?.commande;
  const rawLines = body?.lignes;
  const rawDocument = body?.document || null;
  if (!rawOrder || typeof rawOrder !== "object" || Array.isArray(rawOrder)) throw new TypeError("invalid_pro_order");
  if (!Array.isArray(rawLines) || !rawLines.length || rawLines.length > MAX_SALE_LINES) throw new TypeError("invalid_pro_order_lines");
  if (rawDocument && (typeof rawDocument !== "object" || Array.isArray(rawDocument))) throw new TypeError("invalid_pro_order_document");

  const now = new Date().toISOString();
  const commande = prepareSourceRow("commandes_pro", rawOrder, {
    created_at: String(rawOrder.created_at || now), updated_at: now
  });
  const lignes = rawLines.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("invalid_pro_order_line");
    return prepareSourceRow("commandes_pro_lignes", row, {
      created_at: String(row.created_at || now), updated_at: now
    });
  });
  const document = rawDocument ? prepareSourceRow("documents", rawDocument, {
    created_at: String(rawDocument.created_at || now), updated_at: now
  }) : null;
  const commandeId = String(commande.commande_id || "").trim();
  const clientId = String(commande.client_id || "").trim();
  if (!commandeId || !clientId) throw new TypeError("pro_order_identity_required");
  const expectedClientRevision = Number(body.expected_revisions?.client);
  if (!Number.isSafeInteger(expectedClientRevision) || expectedClientRevision < 1 || expectedClientRevision > 1000000000) {
    throw new TypeError("invalid_pro_order_client_revision");
  }
  if (!isIsoCalendarDate(commande.date_commande) ||
      (commande.date_livraison_prevue && !isIsoCalendarDate(commande.date_livraison_prevue))) {
    throw new TypeError("invalid_pro_order_date");
  }
  if (!["depot_vente_complet", "depot_vente_releve", "depot_vente_reappro"].includes(String(commande.type_operation || "")) ||
      !["a_facturer", "stock_mis_a_jour"].includes(String(commande.statut || "")) ||
      !["a_regler", "paye", "attente"].includes(String(commande.paiement_statut || "")) ||
      !["VIR", "CB", "ESP", "CHQ", "AUTRE"].includes(String(commande.mode_paiement || ""))) {
    throw new TypeError("invalid_pro_order_status");
  }
  const amountCents = moneyToCents(commande.montant_total_ttc, "montant_total_ttc");
  if (amountCents < 0 || moneyToCents(commande.montant_total_ht, "montant_total_ht") !== amountCents ||
      moneyToCents(commande.taux_tva, "taux_tva") !== 0 ||
      moneyToCents(commande.montant_tva, "montant_tva") !== 0) {
    throw new TypeError("pro_order_amount_mismatch");
  }
  const lineIds = new Set();
  const skuIds = new Set();
  let lineCents = 0;
  let soldTotal = 0;
  let depositTotal = 0;
  let movementTotal = 0;
  for (const line of lignes) {
    const lineId = String(line.commande_ligne_id || "").trim();
    const skuId = String(line.sku_id || "").trim();
    const quantity = Number(line.quantite);
    const deposit = Number(line.quantite_deposee);
    const sold = Number(line.quantite_vendue);
    const returned = Number(line.quantite_reprise);
    const billed = Number(line.quantite_facturee);
    const total = moneyToCents(line.total_ligne_ttc, "total_ligne_ttc");
    const totalHt = moneyToCents(line.total_ligne_ht, "total_ligne_ht");
    const unit = moneyToCents(line.prix_unitaire_ttc, "prix_unitaire_ttc");
    const unitHt = moneyToCents(line.prix_unitaire_ht, "prix_unitaire_ht");
    const tva = moneyToCents(line.taux_tva, "ligne_taux_tva");
    const quantities = [quantity, deposit, sold, returned, billed];
    if (!lineId || lineIds.has(lineId) || !skuId || skuIds.has(skuId) ||
        String(line.commande_id || "") !== commandeId ||
        quantities.some((value) => !Number.isSafeInteger(value) || value < 0) ||
        deposit + sold + returned !== quantity || billed !== sold ||
        quantity <= 0 || !Number.isSafeInteger(total) || total < 0 || totalHt !== total ||
        !Number.isSafeInteger(unit) || unit < 0 || unitHt !== unit || tva !== 0 ||
        (sold === 0 && (total !== 0 || unit !== 0)) ||
        (sold > 0 && (total <= 0 || Math.abs(unit * sold - total) > Math.floor(sold / 2)))) {
      throw new TypeError("invalid_pro_order_line");
    }
    lineIds.add(lineId);
    skuIds.add(skuId);
    lineCents += total;
    soldTotal += sold;
    depositTotal += deposit;
    movementTotal += deposit + sold + returned;
  }
  if (movementTotal <= 0 || soldTotal + depositTotal <= 0 || soldTotal <= 0 && amountCents !== 0 ||
      soldTotal > 0 && amountCents <= 0 || lineCents !== amountCents) {
    throw new TypeError("pro_order_line_total_mismatch");
  }
  if (commande.statut !== (soldTotal > 0 ? "a_facturer" : "stock_mis_a_jour")) {
    throw new TypeError("invalid_pro_order_status");
  }
  if (document) {
    if (soldTotal <= 0 || document.type_document !== "facture" ||
        document.statut !== "facture_a_creer" || String(document.prestataire || "") !== "" ||
        String(document.numero_document || "") !== "" ||
        String(document.prestataire_document_id || "") !== "" || String(document.pdf_url || "") !== "" ||
        String(document.commande_id || "") !== commandeId || String(document.client_id || "") !== clientId ||
        !isIsoCalendarDate(document.date_document) ||
        (document.date_echeance && !isIsoCalendarDate(document.date_echeance)) ||
        moneyToCents(document.montant_ttc, "document_montant_ttc") !== amountCents ||
        moneyToCents(document.montant_ht, "document_montant_ht") !== amountCents ||
        moneyToCents(document.taux_tva, "document_taux_tva") !== 0 ||
        moneyToCents(document.montant_tva, "document_montant_tva") !== 0) {
      throw new TypeError("pro_order_document_mismatch");
    }
  } else if (soldTotal > 0) {
    throw new TypeError("pro_order_document_required");
  }
  return { operationId, commandeId, clientId, clientRevision: expectedClientRevision,
    documentId: document ? String(document.document_id || "").trim() : "",
    commande, lignes, document, lineIds: [...lineIds], now, soldTotal };
}

function makeProOrderInsert(tableName, row, operationId, fingerprint) {
  const fields = Object.keys(row);
  const insertFields = [...fields, "_source_row_number", "_source_values_json", "_source_import_id", "_revision"];
  const expressions = [...fields.map(() => "?"), "0", "?", "'api-v3'", "1"];
  return {
    sql: "INSERT INTO " + quoteIdentifier(tableName) + " (" +
      insertFields.map(quoteIdentifier).join(", ") + ") SELECT " + expressions.join(", ") +
      " WHERE EXISTS (SELECT 1 FROM sync_operations WHERE operation_id = ? " +
      "AND payload_fingerprint = ? AND status = 'pending')",
    params: [...Object.values(row), JSON.stringify(row), operationId, fingerprint]
  };
}

async function saveProOrderBundle(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.PRO_ORDERS_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "pro_order_write_disabled" }, 503);
  }
  if (authUser.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_PRO_ORDER_WRITE_BYTES) {
    return json({ ok: false, error: "payload_too_large" }, 413);
  }
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  let bundle;
  try { bundle = validateProOrderBundle(body, authUser); }
  catch (error) {
    const code = String(error?.message || "invalid_pro_order").split(":")[0];
    return json({ ok: false, error: code }, code === "pro_order_admin_required" ? 403 : 400);
  }

  const stableCommande = { ...bundle.commande, updated_at: "" };
  const stableLignes = bundle.lignes.map((row) => ({ ...row, updated_at: "" }));
  const stableDocument = { ...bundle.document, updated_at: "" };
  const fingerprintPayload = {
    commande: stableCommande,
    lignes: stableLignes,
    document: stableDocument,
    expected_revisions: { client: bundle.clientRevision, commande: 0, document: 0,
      lignes: Object.fromEntries(bundle.lineIds.map((id) => [id, 0])) }
  };
  const fingerprint = await sha256(JSON.stringify(canonicalize(fingerprintPayload)));
  const payloadJson = JSON.stringify(canonicalize(fingerprintPayload));
  const revisions = { commande: 1, document: 1,
    lignes: Object.fromEntries(bundle.lineIds.map((id) => [id, 1])) };
  const resultJson = JSON.stringify({
    commande_id: bundle.commandeId, document_id: bundle.documentId, revisions,
    created_at: bundle.commande.created_at, updated_at: bundle.now
  });
  const linePlaceholders = bundle.lineIds.map(() => "?").join(", ");
  const revisionGuard = {
    sql: "EXISTS (SELECT 1 FROM clients WHERE client_id = ? AND _revision = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM commandes_pro WHERE commande_id = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM documents WHERE document_id = ? " +
      "OR upper(trim(numero_document)) = upper(trim(?))) " +
      "AND NOT EXISTS (SELECT 1 FROM commandes_pro_lignes WHERE commande_id = ? " +
      "OR commande_ligne_id IN (" + linePlaceholders + "))",
    params: [bundle.clientId, bundle.clientRevision, bundle.commandeId, bundle.documentId,
      bundle.document.numero_document, bundle.commandeId, ...bundle.lineIds]
  };
  const statements = [
    env.DB.prepare("INSERT OR IGNORE INTO sync_operations " +
      "(operation_id, operation_type, user_id, payload_json, payload_fingerprint, status, result_json, created_at, updated_at, server_cursor) " +
      "SELECT ?, 'pro-order.save', ?, ?, ?, 'pending', ?, ?, ?, NULL WHERE " + revisionGuard.sql)
      .bind(bundle.operationId, authUser.user_id, payloadJson, fingerprint, resultJson,
        bundle.now, bundle.now, ...revisionGuard.params)
  ];
  for (const [tableName, rows] of [
    ["commandes_pro", [bundle.commande]],
    ["commandes_pro_lignes", bundle.lignes],
    ["documents", [bundle.document]]
  ]) {
    for (const row of rows) {
      const insert = makeProOrderInsert(tableName, row, bundle.operationId, fingerprint);
      statements.push(env.DB.prepare(insert.sql).bind(...insert.params));
    }
  }
  const auditRows = [
    { table: "commandes_pro", id: bundle.commandeId },
    ...bundle.lineIds.map((id) => ({ table: "commandes_pro_lignes", id })),
    { table: "documents", id: bundle.documentId }
  ];
  for (const row of auditRows) {
    statements.push(env.DB.prepare("INSERT INTO change_log " +
      "(entity_type, record_id, change_type, revision, changed_at, operation_id) " +
      "SELECT ?, ?, 'create', 1, ?, ? WHERE EXISTS " +
      "(SELECT 1 FROM sync_operations WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending')")
      .bind(row.table, row.id, bundle.now, bundle.operationId, bundle.operationId, fingerprint));
  }
  statements.push(env.DB.prepare("UPDATE sync_operations SET status = 'confirmed', result_json = ?, " +
    "server_cursor = (SELECT max(cursor) FROM change_log WHERE operation_id = ?), updated_at = ? " +
    "WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending' " +
    "AND EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)")
    .bind(resultJson, bundle.operationId, bundle.now, bundle.operationId, fingerprint, bundle.operationId));
  statements.push(env.DB.prepare("DELETE FROM sync_operations WHERE operation_id = ? AND status = 'pending' " +
    "AND NOT EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)")
    .bind(bundle.operationId, bundle.operationId));

  let batchResults;
  try { batchResults = await env.DB.batch(statements); }
  catch { return json({ ok: false, error: "pro_order_write_failed" }, 503); }
  try {
    const existing = await env.DB.prepare("SELECT operation_type, user_id, payload_fingerprint, status, result_json, server_cursor " +
      "FROM sync_operations WHERE operation_id = ?").bind(bundle.operationId).first();
    if (existing) {
      if (existing.operation_type !== "pro-order.save" || existing.user_id !== authUser.user_id ||
          existing.payload_fingerprint !== fingerprint || existing.status !== "confirmed") {
        return json({ ok: false, error: "idempotency_conflict" }, 409);
      }
      return json({ ok: true, status: "confirmed",
        idempotent: Number(batchResults?.[0]?.meta?.changes || 0) === 0,
        ...(existing.result_json ? JSON.parse(existing.result_json) : {}),
        server_cursor: Number(existing.server_cursor || 0) });
    }
    const client = await env.DB.prepare("SELECT _revision FROM clients WHERE client_id = ?")
      .bind(bundle.clientId).first();
    if (!client) return json({ ok: false, error: "pro_order_client_not_found" }, 409);
    if (Number(client._revision || 0) !== bundle.clientRevision) {
      return json({ ok: false, error: "pro_order_client_revision_conflict",
        current_revision: Number(client._revision || 0) }, 409);
    }
    const duplicate = await env.DB.prepare("SELECT " +
      "EXISTS (SELECT 1 FROM commandes_pro WHERE commande_id = ?) OR " +
      "EXISTS (SELECT 1 FROM documents WHERE document_id = ? " +
      "OR upper(trim(numero_document)) = upper(trim(?))) OR " +
      "EXISTS (SELECT 1 FROM commandes_pro_lignes WHERE commande_id = ? OR commande_ligne_id IN (" +
      linePlaceholders + ")) AS found")
      .bind(bundle.commandeId, bundle.documentId, bundle.document.numero_document,
        bundle.commandeId, ...bundle.lineIds).first();
    if (Number(duplicate?.found || 0)) return json({ ok: false, error: "pro_order_duplicate" }, 409);
    return json({ ok: false, error: "pro_order_write_failed" }, 503);
  } catch {
    return json({ ok: false, error: "pro_order_write_unavailable" }, 503);
  }
}


async function saveProOrderActivityBundle(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.PRO_ORDERS_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "pro_order_activity_write_disabled" }, 503);
  }
  if (authUser.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_PRO_ORDER_WRITE_BYTES) {
    return json({ ok: false, error: "payload_too_large" }, 413);
  }
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  let bundle;
  try { bundle = validateProOrderActivityBundle(body, authUser); }
  catch (error) {
    const code = String(error?.message || "invalid_pro_order").split(":")[0];
    return json({ ok: false, error: code }, code === "pro_order_admin_required" ? 403 : 400);
  }

  const stableCommande = { ...bundle.commande, updated_at: "" };
  const stableLignes = bundle.lignes.map((row) => ({ ...row, updated_at: "" }));
  const stableDocument = bundle.document ? { ...bundle.document, updated_at: "" } : null;
  const fingerprintPayload = {
    commande: stableCommande, lignes: stableLignes, document: stableDocument,
    expected_revisions: { client: bundle.clientRevision, commande: 0,
      document: 0, lignes: Object.fromEntries(bundle.lineIds.map((id) => [id, 0])) }
  };
  const fingerprint = await sha256(JSON.stringify(canonicalize(fingerprintPayload)));
  const payloadJson = JSON.stringify(canonicalize(fingerprintPayload));
  const revisions = { commande: 1, lignes: Object.fromEntries(bundle.lineIds.map((id) => [id, 1])),
    ...(bundle.document ? { document: 1 } : {}) };
  const resultValue = {
    commande_id: bundle.commandeId,
    ...(bundle.documentId ? { document_id: bundle.documentId } : {}),
    revisions, created_at: bundle.commande.created_at, updated_at: bundle.now
  };
  const resultJson = JSON.stringify(resultValue);
  const linePlaceholders = bundle.lineIds.map(() => "?").join(", ");
  const statusExpr = "lower(trim(coalesce(nullif(c.statut, ''), nullif(c.paiement_statut, ''), 'valide')))";
  const stockChecks = bundle.lignes.map((line) => {
    const stockSkuSql = String(line.sku_id) === "VIRT_20CL_MIXTE"
      ? "(l.sku_id = ? OR l.sku_id IN (SELECT sku_id FROM catalogue WHERE CAST(format_cl AS INTEGER) = 20))"
      : "l.sku_id = ?";
    return {
      sql: "AND ? <= coalesce((SELECT sum(" +
        "coalesce(cast(nullif(trim(l.quantite_deposee), '') AS REAL), 0) - " +
        "coalesce(cast(nullif(trim(l.quantite_vendue), '') AS REAL), 0) - " +
        "coalesce(cast(nullif(trim(l.quantite_reprise), '') AS REAL), 0)) " +
        "FROM commandes_pro c JOIN commandes_pro_lignes l ON l.commande_id = c.commande_id " +
        "WHERE c.client_id = ? AND " + statusExpr + " NOT IN ('annule', 'annulee', 'annulée', 'refuse', 'refusee', 'refusée') " +
        "AND " + stockSkuSql + "), 0)",
      params: [Number(line.quantite_vendue) + Number(line.quantite_reprise), bundle.clientId, String(line.sku_id)]
    };
  });
  const catalogueChecks = bundle.lignes.filter((line) => String(line.sku_id) !== "VIRT_20CL_MIXTE")
    .map((line) => ({ sql: "AND EXISTS (SELECT 1 FROM catalogue WHERE sku_id = ?)",
      params: [String(line.sku_id)] }));
  const revisionGuard = {
    sql: "EXISTS (SELECT 1 FROM clients WHERE client_id = ? AND _revision = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM commandes_pro WHERE commande_id = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM documents WHERE document_id = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM commandes_pro_lignes WHERE commande_id = ? " +
      "OR commande_ligne_id IN (" + linePlaceholders + ")) " +
      catalogueChecks.map((item) => item.sql).join(" ") +
      stockChecks.map((item) => item.sql).join(" "),
    params: [bundle.clientId, bundle.clientRevision, bundle.commandeId, bundle.documentId,
      bundle.commandeId, ...bundle.lineIds,
      ...catalogueChecks.flatMap((item) => item.params),
      ...stockChecks.flatMap((item) => item.params)]
  };
  const statements = [
    env.DB.prepare("INSERT OR IGNORE INTO sync_operations " +
      "(operation_id, operation_type, user_id, payload_json, payload_fingerprint, status, result_json, created_at, updated_at, server_cursor) " +
      "SELECT ?, 'pro-order.activity', ?, ?, ?, 'pending', ?, ?, ?, NULL WHERE " + revisionGuard.sql)
      .bind(bundle.operationId, authUser.user_id, payloadJson, fingerprint, resultJson,
        bundle.now, bundle.now, ...revisionGuard.params)
  ];
  for (const [tableName, rows] of [
    ["commandes_pro", [bundle.commande]],
    ["commandes_pro_lignes", bundle.lignes],
    ...(bundle.document ? [["documents", [bundle.document]]] : [])
  ]) {
    for (const row of rows) {
      const insert = makeProOrderInsert(tableName, row, bundle.operationId, fingerprint);
      statements.push(env.DB.prepare(insert.sql).bind(...insert.params));
    }
  }
  const auditRows = [
    { table: "commandes_pro", id: bundle.commandeId },
    ...bundle.lineIds.map((id) => ({ table: "commandes_pro_lignes", id })),
    ...(bundle.document ? [{ table: "documents", id: bundle.documentId }] : [])
  ];
  for (const row of auditRows) {
    statements.push(env.DB.prepare("INSERT INTO change_log " +
      "(entity_type, record_id, change_type, revision, changed_at, operation_id) " +
      "SELECT ?, ?, 'create', 1, ?, ? WHERE EXISTS " +
      "(SELECT 1 FROM sync_operations WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending')")
      .bind(row.table, row.id, bundle.now, bundle.operationId, bundle.operationId, fingerprint));
  }
  statements.push(env.DB.prepare("UPDATE sync_operations SET status = 'confirmed', result_json = ?, " +
    "server_cursor = (SELECT max(cursor) FROM change_log WHERE operation_id = ?), updated_at = ? " +
    "WHERE operation_id = ? AND payload_fingerprint = ? AND status = 'pending' " +
    "AND EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)")
    .bind(resultJson, bundle.operationId, bundle.now, bundle.operationId, fingerprint, bundle.operationId));
  statements.push(env.DB.prepare("DELETE FROM sync_operations WHERE operation_id = ? AND status = 'pending' " +
    "AND NOT EXISTS (SELECT 1 FROM change_log WHERE operation_id = ?)")
    .bind(bundle.operationId, bundle.operationId));

  let batchResults;
  try { batchResults = await env.DB.batch(statements); }
  catch { return json({ ok: false, error: "pro_order_activity_write_failed" }, 503); }
  try {
    const existing = await env.DB.prepare("SELECT operation_type, user_id, payload_fingerprint, status, result_json, server_cursor " +
      "FROM sync_operations WHERE operation_id = ?").bind(bundle.operationId).first();
    if (existing) {
      if (existing.operation_type !== "pro-order.activity" || existing.user_id !== authUser.user_id ||
          existing.payload_fingerprint !== fingerprint || existing.status !== "confirmed") {
        return json({ ok: false, error: "idempotency_conflict" }, 409);
      }
      return json({ ok: true, status: "confirmed",
        idempotent: Number(batchResults?.[0]?.meta?.changes || 0) === 0,
        ...(existing.result_json ? JSON.parse(existing.result_json) : {}),
        server_cursor: Number(existing.server_cursor || 0) });
    }
    const client = await env.DB.prepare("SELECT _revision FROM clients WHERE client_id = ?")
      .bind(bundle.clientId).first();
    if (!client) return json({ ok: false, error: "pro_order_client_not_found" }, 409);
    if (Number(client._revision || 0) !== bundle.clientRevision) {
      return json({ ok: false, error: "pro_order_client_revision_conflict",
        current_revision: Number(client._revision || 0) }, 409);
    }
    const duplicate = await env.DB.prepare("SELECT " +
      "EXISTS (SELECT 1 FROM commandes_pro WHERE commande_id = ?) OR " +
      "EXISTS (SELECT 1 FROM documents WHERE document_id = ?) OR " +
      "EXISTS (SELECT 1 FROM commandes_pro_lignes WHERE commande_id = ? OR commande_ligne_id IN (" +
      linePlaceholders + ")) AS found")
      .bind(bundle.commandeId, bundle.documentId || "__none__", bundle.commandeId, ...bundle.lineIds).first();
    if (Number(duplicate?.found || 0)) return json({ ok: false, error: "pro_order_duplicate" }, 409);
    for (const line of bundle.lignes) {
      const skuId = String(line.sku_id);
      if (skuId === "VIRT_20CL_MIXTE") continue;
      const product = await env.DB.prepare("SELECT sku_id FROM catalogue WHERE sku_id = ?")
        .bind(skuId).first();
      if (!product) return json({ ok: false, error: "pro_order_unknown_sku", sku_id: skuId }, 409);
    }
    for (const line of bundle.lignes) {
      const stockSkuSql = String(line.sku_id) === "VIRT_20CL_MIXTE"
        ? "(l.sku_id = ? OR l.sku_id IN (SELECT sku_id FROM catalogue WHERE CAST(format_cl AS INTEGER) = 20))"
        : "l.sku_id = ?";
      const remaining = await env.DB.prepare("SELECT coalesce(sum(" +
        "coalesce(cast(nullif(trim(l.quantite_deposee), '') AS REAL), 0) - " +
        "coalesce(cast(nullif(trim(l.quantite_vendue), '') AS REAL), 0) - " +
        "coalesce(cast(nullif(trim(l.quantite_reprise), '') AS REAL), 0)), 0) AS quantity " +
        "FROM commandes_pro c JOIN commandes_pro_lignes l ON l.commande_id = c.commande_id " +
        "WHERE c.client_id = ? AND " + statusExpr + " NOT IN ('annule', 'annulee', 'annulée', 'refuse', 'refusee', 'refusée') " +
        "AND " + stockSkuSql).bind(bundle.clientId, String(line.sku_id)).first();
      const requested = Number(line.quantite_vendue) + Number(line.quantite_reprise);
      if (requested > Number(remaining?.quantity || 0)) {
        return json({ ok: false, error: "pro_order_insufficient_stock",
          sku_id: String(line.sku_id), available: Number(remaining?.quantity || 0) }, 409);
      }
    }
    return json({ ok: false, error: "pro_order_activity_write_failed" }, 503);
  } catch {
    return json({ ok: false, error: "pro_order_activity_write_unavailable" }, 503);
  }
}

function validateImportBatch(body) {
  const importId = String(body?.import_id || "").trim();
  const sourceName = String(body?.source_name || "").trim();
  const sourceRevision = body?.source_revision == null ? null : String(body.source_revision);
  const tableName = String(body?.table || "");
  const batchIndex = Number(body?.batch_index);
  const totalBatches = Number(body?.total_batches);
  const batchId = String(body?.batch_id || "").trim();
  const definition = SOURCE_TABLES[tableName];
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(importId)) throw new TypeError("invalid_import_id");
  if (String(body?.confirm_import_id || "").trim() !== importId) throw new TypeError("import_confirmation_mismatch");
  if (!sourceName || sourceName.length > 100 || /[\u0000-\u001f]/.test(sourceName)) throw new TypeError("invalid_source_name");
  if (sourceRevision !== null && (sourceRevision.length > 200 || /[\u0000-\u001f]/.test(sourceRevision))) {
    throw new TypeError("invalid_source_revision");
  }
  if (!definition || !Array.isArray(definition.columns) || !definition.columns.length) throw new TypeError("invalid_import_table");
  if (!Number.isSafeInteger(batchIndex) || batchIndex < 0 || !Number.isSafeInteger(totalBatches) ||
      totalBatches < 1 || totalBatches > 10000 || batchIndex >= totalBatches) {
    throw new TypeError("invalid_import_batch_index");
  }
  if (batchId !== tableName + ":" + batchIndex || !/^[A-Za-z0-9._:-]{1,128}$/.test(batchId)) {
    throw new TypeError("invalid_import_batch_id");
  }
  if (!Array.isArray(body.records) || body.records.length < 1 || body.records.length > MAX_IMPORT_BATCH_ROWS) {
    throw new TypeError("invalid_import_batch_rows");
  }
  const expectedFields = [...definition.columns];
  if (!definition.keyField) expectedFields.push("_source_record_key");
  const expectedKeys = new Set([...expectedFields, "_source_row_number", "_source_values_json"]);
  const seenKeys = new Set();
  const seenRows = new Set();
  const records = body.records.map((entry) => {
    const rowNumber = Number(entry?.source_row_number);
    const record = entry?.record;
    if (!Number.isSafeInteger(rowNumber) || rowNumber < 1 || !record || typeof record !== "object" ||
        Array.isArray(record)) throw new TypeError("invalid_import_record");
    const keys = Object.keys(record);
    if (keys.length !== expectedKeys.size || keys.some((key) => !expectedKeys.has(key))) {
      throw new TypeError("invalid_import_record_columns");
    }
    if (Number(record._source_row_number) !== rowNumber || seenRows.has(rowNumber)) {
      throw new TypeError("invalid_import_source_row");
    }
    seenRows.add(rowNumber);
    for (const field of expectedFields) {
      const value = record[field];
      if (value !== null && value !== undefined &&
          !["string", "number", "boolean"].includes(typeof value)) throw new TypeError("invalid_import_cell");
      if (typeof value === "number" && !Number.isFinite(value)) throw new TypeError("invalid_import_cell");
    }
    const keyField = definition.keyField || "_source_record_key";
    const keyValue = String(record[keyField] || "").trim();
    if (!keyValue || seenKeys.has(keyValue)) throw new TypeError("invalid_import_record_key");
    seenKeys.add(keyValue);
    if (typeof record._source_values_json !== "string" || record._source_values_json.length > 64 * 1024) {
      throw new TypeError("invalid_import_source_values");
    }
    let sourceValues;
    try { sourceValues = JSON.parse(record._source_values_json); }
    catch { throw new TypeError("invalid_import_source_values"); }
    if (!sourceValues || !Array.isArray(sourceValues.headers) || !Array.isArray(sourceValues.values) ||
        sourceValues.headers.length !== sourceValues.values.length || sourceValues.headers.length > 200) {
      throw new TypeError("invalid_import_source_values");
    }
    return { sourceRowNumber: rowNumber, record };
  });
  return {
    importId, sourceName, sourceRevision, tableName, definition,
    batchId, batchIndex, totalBatches, records
  };
}

async function readImportStatus(url, env, authUser) {
  if (authUser.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (!env.DB) return json({ ok: false, error: "d1_binding_unavailable" }, 503);
  const importId = String(url.searchParams.get("import_id") || "").trim();
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(importId)) return json({ ok: false, error: "invalid_import_id" }, 400);
  try {
    const rollbackRow = await env.DB.prepare(
      "SELECT import_id, source_name, source_revision, rolled_back_at, reason, row_counts_json " +
      "FROM import_rollback_receipts WHERE import_id = ? LIMIT 1"
    ).bind(importId).first();
    let rollback = null;
    if (rollbackRow) {
      let rowCounts = {};
      try { rowCounts = JSON.parse(rollbackRow.row_counts_json); } catch { rowCounts = {}; }
      rollback = {
        import_id: rollbackRow.import_id, source_name: rollbackRow.source_name,
        source_revision: rollbackRow.source_revision, rolled_back_at: rollbackRow.rolled_back_at,
        reason: rollbackRow.reason, row_counts: rowCounts
      };
    }
    const run = await env.DB.prepare(
      "SELECT import_id, source_name, source_revision, status, started_at, completed_at, report_json " +
      "FROM import_runs WHERE import_id = ? LIMIT 1"
    ).bind(importId).first();
    if (!run) return json({ ok: true, import: null, batches: [], rollback });
    const result = await env.DB.prepare(
      "SELECT table_name, batch_index, payload_fingerprint, row_count, expected_batch_count, created_at " +
      "FROM import_batch_receipts WHERE import_id = ? ORDER BY table_name, batch_index"
    ).bind(importId).all();
    const sourceTables = Object.keys(SOURCE_TABLES);
    const countPairs = sourceTables.flatMap((tableName) => [
      "'" + tableName.replace(/'/g, "''") + "'",
      "(SELECT count(*) FROM " + quoteIdentifier(tableName) + " WHERE \"_source_import_id\" = ?)"
    ]);
    const countSql = "SELECT json_object(" + countPairs.join(", ") + ") AS table_counts_json";
    const countRow = await env.DB.prepare(countSql).bind(...sourceTables.map(() => importId)).first();
    const tableCounts = JSON.parse(String(countRow?.table_counts_json || "{}"));
    const tables = sourceTables.map((tableName) => ({
      table_name: tableName, row_count: Number(tableCounts[tableName]) || 0
    }));
    return json({ ok: true, import: run, batches: result.results || [], tables, rollback });
  } catch (error) {
    return json({ ok: false, error: "import_status_unavailable",
      ...(env.ENVIRONMENT === "development" ? { diagnostic: safeImportDiagnostic(error) } : {}) }, 503);
  }
}

async function applyImportBatch(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.IMPORT_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "import_write_disabled" }, 503);
  }
  if (authUser.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_IMPORT_BATCH_BYTES) {
    return json({ ok: false, error: "payload_too_large" }, 413);
  }
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }
  let batch;
  try { batch = validateImportBatch(body); }
  catch (error) { return json({ ok: false, error: String(error?.message || "invalid_import_batch").split(":")[0] }, 400); }

  const manifest = JSON.stringify({ expected_batches: batch.totalBatches });
  const now = new Date().toISOString();
  const payloadFingerprint = await sha256(JSON.stringify(canonicalize({
    import_id: batch.importId, source_name: batch.sourceName, source_revision: batch.sourceRevision,
    table: batch.tableName, batch_id: batch.batchId, batch_index: batch.batchIndex,
    total_batches: batch.totalBatches,
    records: batch.records.map((item) => ({ source_row_number: item.sourceRowNumber, record: item.record }))
  })));
  try {
    const rollback = await env.DB.prepare(
      "SELECT import_id FROM import_rollback_receipts WHERE import_id = ? LIMIT 1"
    ).bind(batch.importId).first();
    if (rollback) return json({ ok: false, error: "import_rolled_back" }, 409);
    const existingReceipt = await env.DB.prepare(
      "SELECT payload_fingerprint, row_count, expected_batch_count FROM import_batch_receipts " +
      "WHERE import_id = ? AND batch_id = ? LIMIT 1"
    ).bind(batch.importId, batch.batchId).first();
    if (existingReceipt) {
      if (existingReceipt.payload_fingerprint !== payloadFingerprint ||
          Number(existingReceipt.row_count) !== batch.records.length ||
          Number(existingReceipt.expected_batch_count) !== batch.totalBatches) {
        return json({ ok: false, error: "import_batch_replay_conflict" }, 409);
      }
      const run = await env.DB.prepare(
        "SELECT status FROM import_runs WHERE import_id = ? LIMIT 1"
      ).bind(batch.importId).first();
      return json({ ok: true, replayed: true, status: run?.status || "running" });
    }
    const run = await env.DB.prepare(
      "SELECT source_name, source_revision, status, report_json FROM import_runs WHERE import_id = ? LIMIT 1"
    ).bind(batch.importId).first();
    if (run && (run.source_name !== batch.sourceName || run.source_revision !== batch.sourceRevision ||
        run.report_json !== manifest || run.status !== "running")) {
      return json({ ok: false, error: "import_manifest_conflict" }, 409);
    }

    const keyField = batch.definition.keyField || "_source_record_key";
    const ids = batch.records.map((item) => String(item.record[keyField]));
    const placeholders = ids.map(() => "?").join(", ");
    const collisions = await env.DB.prepare(
      "SELECT " + quoteIdentifier(keyField) + " AS record_key FROM " + quoteIdentifier(batch.tableName) +
      " WHERE " + quoteIdentifier(keyField) + " IN (" + placeholders + ") LIMIT 1"
    ).bind(...ids).all();
    if ((collisions.results || []).length) return json({ ok: false, error: "import_key_conflict" }, 409);

    const statements = [env.DB.prepare(
      "INSERT OR IGNORE INTO import_runs " +
      "(import_id, source_name, source_revision, status, started_at, report_json) " +
      "SELECT ?, ?, ?, 'running', ?, ? WHERE NOT EXISTS " +
      "(SELECT 1 FROM import_runs WHERE import_id = ?)"
    ).bind(batch.importId, batch.sourceName, batch.sourceRevision, now, manifest, batch.importId)];
    const runGuard = "EXISTS (SELECT 1 FROM import_runs WHERE import_id = ? AND source_name = ? " +
      "AND source_revision IS ? AND status = 'running' AND report_json = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM import_batch_receipts WHERE import_id = ? AND batch_id = ?)";
    for (const item of batch.records) {
      const insertFields = [...batch.definition.columns];
      if (!batch.definition.keyField) insertFields.push("_source_record_key");
      insertFields.push("_source_row_number", "_source_values_json", "_source_import_id", "_revision");
      const values = [...batch.definition.columns.map((field) => item.record[field] ?? null)];
      if (!batch.definition.keyField) values.push(item.record._source_record_key);
      values.push(item.sourceRowNumber, item.record._source_values_json, batch.importId, 1);
      const placeholdersForRow = values.map(() => "?").join(", ");
      statements.push(env.DB.prepare(
        "INSERT INTO " + quoteIdentifier(batch.tableName) + " (" +
        insertFields.map(quoteIdentifier).join(", ") + ") SELECT " + placeholdersForRow +
        " WHERE " + runGuard
      ).bind(...values, batch.importId, batch.sourceName, batch.sourceRevision, manifest, batch.importId, batch.batchId));
    }
    statements.push(env.DB.prepare(
      "INSERT INTO import_batch_receipts " +
      "(import_id, batch_id, table_name, batch_index, payload_fingerprint, row_count, expected_batch_count, created_at) " +
      "SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE " + runGuard
    ).bind(batch.importId, batch.batchId, batch.tableName, batch.batchIndex, payloadFingerprint,
      batch.records.length, batch.totalBatches, now, batch.importId, batch.sourceName,
      batch.sourceRevision, manifest, batch.importId, batch.batchId));
    statements.push(env.DB.prepare(
      "UPDATE import_runs SET status = 'complete', completed_at = ?, report_json = json_set(report_json, '$.completed_at', ?) " +
      "WHERE import_id = ? AND status = 'running' AND " +
      "(SELECT count(*) FROM import_batch_receipts WHERE import_id = ?) = ?"
    ).bind(now, now, batch.importId, batch.importId, batch.totalBatches));
    await env.DB.batch(statements);
    const receipt = await env.DB.prepare(
      "SELECT payload_fingerprint, row_count, expected_batch_count FROM import_batch_receipts " +
      "WHERE import_id = ? AND batch_id = ? LIMIT 1"
    ).bind(batch.importId, batch.batchId).first();
    if (!receipt || receipt.payload_fingerprint !== payloadFingerprint) {
      return json({ ok: false, error: "import_batch_not_applied" }, 409);
    }
    const status = await env.DB.prepare(
      "SELECT status FROM import_runs WHERE import_id = ? LIMIT 1"
    ).bind(batch.importId).first();
    const receiptCount = await env.DB.prepare(
      "SELECT count(*) AS count FROM import_batch_receipts WHERE import_id = ?"
    ).bind(batch.importId).first();
    return json({
      ok: true, replayed: false, status: status?.status || "running",
      applied_rows: batch.records.length, completed_batches: Number(receiptCount?.count) || 0,
      expected_batches: batch.totalBatches
    });
  } catch (error) {
    const message = String(error?.message || "");
    if (/unique|constraint/i.test(message)) return json({ ok: false, error: "import_key_conflict" }, 409);
    return json({ ok: false, error: "import_batch_write_failed" }, 503);
  }
}

async function rollbackImport(request, env, authUser) {
  if (env.ENVIRONMENT !== "development" || env.IMPORT_WRITE_ENABLED !== "true") {
    return json({ ok: false, error: "import_write_disabled" }, 503);
  }
  if (authUser.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (!env.DB || typeof env.DB.batch !== "function") return json({ ok: false, error: "d1_batch_unavailable" }, 503);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_IMPORT_ROLLBACK_BYTES) {
    return json({ ok: false, error: "payload_too_large" }, 413);
  }
  let body;
  try { body = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const importId = String(body?.import_id || "").trim();
  const confirmation = String(body?.confirm_import_id || "").trim();
  const reason = String(body?.reason || "").trim();
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(importId) || confirmation !== importId) {
    return json({ ok: false, error: "import_confirmation_mismatch" }, 400);
  }
  if (!reason || reason.length > 200 || /[\u0000-\u001f]/.test(reason)) {
    return json({ ok: false, error: "invalid_rollback_reason" }, 400);
  }
  let failureStage = "rollback_receipt_lookup";
  try {
    const existing = await env.DB.prepare(
      "SELECT import_id, source_name, source_revision, rolled_back_at, reason, row_counts_json " +
      "FROM import_rollback_receipts WHERE import_id = ? LIMIT 1"
    ).bind(importId).first();
    if (existing) {
      let rowCounts = {};
      try { rowCounts = JSON.parse(existing.row_counts_json); } catch { rowCounts = {}; }
      return json({ ok: true, replayed: true, rollback: {
        import_id: existing.import_id, source_name: existing.source_name,
        source_revision: existing.source_revision, rolled_back_at: existing.rolled_back_at,
        reason: existing.reason, row_counts: rowCounts
      } });
    }
    failureStage = "rollback_run_lookup";
    const run = await env.DB.prepare(
      "SELECT source_name, source_revision, status FROM import_runs WHERE import_id = ? LIMIT 1"
    ).bind(importId).first();
    if (!run) return json({ ok: false, error: "import_not_found" }, 404);
    if (!["running", "complete"].includes(String(run.status))) {
      return json({ ok: false, error: "import_not_rollbackable" }, 409);
    }
    const sourceTables = Object.keys(SOURCE_TABLES);
    const rowCountExpressions = sourceTables.map((tableName) =>
      "'" + tableName.replace(/'/g, "''") + "', (SELECT count(*) FROM " + quoteIdentifier(tableName) +
      " WHERE \"_source_import_id\" = ?)"
    ).join(", ");
    const rowCountsJson = "json_object(" + rowCountExpressions + ")";
    const rolledBackAt = new Date().toISOString();
    const statements = [env.DB.prepare(
      "UPDATE import_runs SET status = 'rolling_back' WHERE import_id = ? AND status IN ('running', 'complete')"
    ).bind(importId), env.DB.prepare(
      "INSERT INTO import_rollback_receipts " +
      "(import_id, source_name, source_revision, rolled_back_at, reason, row_counts_json) " +
      "SELECT ?, ?, ?, ?, ?, " + rowCountsJson + " WHERE EXISTS " +
      "(SELECT 1 FROM import_runs WHERE import_id = ? AND status = 'rolling_back') AND NOT EXISTS " +
      "(SELECT 1 FROM import_rollback_receipts WHERE import_id = ?)"
    ).bind(importId, run.source_name, run.source_revision, rolledBackAt, reason,
      ...sourceTables.map(() => importId), importId, importId)];
    const statementStages = ["set_run_rolling_back", "write_rollback_tombstone"];
    for (const tableName of sourceTables) {
      statements.push(env.DB.prepare(
        "DELETE FROM " + quoteIdentifier(tableName) + " WHERE \"_source_import_id\" = ? " +
        "AND EXISTS (SELECT 1 FROM import_rollback_receipts WHERE import_id = ?)"
      ).bind(importId, importId));
      statementStages.push("delete_source:" + tableName);
    }
    statements.push(env.DB.prepare(
      "DELETE FROM import_batch_receipts WHERE import_id = ? " +
      "AND EXISTS (SELECT 1 FROM import_rollback_receipts WHERE import_id = ?)"
    ).bind(importId, importId));
    statementStages.push("delete_batch_receipts");
    statements.push(env.DB.prepare(
      "DELETE FROM import_runs WHERE import_id = ? " +
      "AND EXISTS (SELECT 1 FROM import_rollback_receipts WHERE import_id = ?)"
    ).bind(importId, importId));
    statementStages.push("delete_import_run");
    if (body?.diagnostic_probe === true) {
      if (importId !== "TEST_V3_IMPORT_20261207") {
        return json({ ok: false, error: "rollback_probe_unavailable" }, 404);
      }
      const schemaDiagnostics = {};
      try {
        const [foreignKeys, missionColumns] = await Promise.all([
          env.DB.prepare("PRAGMA foreign_key_list('sumup_payment_attempts')").all(),
          env.DB.prepare("PRAGMA table_info('missions_stock')").all()
        ]);
        schemaDiagnostics.sumup_payment_foreign_keys = (foreignKeys.results || []).map((row) => ({
          table: String(row.table || ""), from: String(row.from || ""), to: String(row.to || "")
        }));
        schemaDiagnostics.missions_stock_primary_key = (missionColumns.results || [])
          .filter((row) => Number(row.pk) > 0)
          .map((row) => ({ column: String(row.name || ""), position: Number(row.pk) }));
      } catch (error) {
        schemaDiagnostics.schema_probe_failure = safeImportDiagnostic(error);
      }
      const probePrefix = async (count) => {
        try {
          const sentinel = env.DB.prepare("SELECT v3_rollback_probe_sentinel");
          await env.DB.batch([...statements.slice(0, count), sentinel]);
          return { sentinelReached: false, diagnostic: "probe_unexpected_success" };
        } catch (error) {
          const message = String(error?.message || "").toLowerCase();
          return {
            sentinelReached: message.includes("v3_rollback_probe_sentinel"),
            diagnostic: safeImportDiagnostic(error)
          };
        }
      };
      let low = 0;
      let high = statements.length;
      const baseline = await probePrefix(0);
      if (!baseline.sentinelReached) {
        return json({ ok: false, error: "rollback_probe_unavailable", diagnostic: baseline.diagnostic }, 503);
      }
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        const probe = await probePrefix(middle);
        if (probe.sentinelReached) low = middle;
        else high = middle - 1;
      }
      if (low < statements.length) {
        const failure = await probePrefix(low + 1);
        return json({ ok: true, diagnostic_probe: {
          statement_count: statements.length,
          successful_prefix_count: low,
          first_failing_statement: statementStages[low],
          failure_class: failure.diagnostic,
          ...schemaDiagnostics
        } });
      }
      return json({ ok: true, diagnostic_probe: {
        statement_count: statements.length,
        successful_prefix_count: low,
        first_failing_statement: null,
        failure_class: null,
        ...schemaDiagnostics
      } });
    }
    failureStage = "rollback_atomic_batch";
    await env.DB.batch(statements);
    failureStage = "rollback_receipt_verify";
    const receipt = await env.DB.prepare(
      "SELECT import_id, source_name, source_revision, rolled_back_at, reason, row_counts_json " +
      "FROM import_rollback_receipts WHERE import_id = ? LIMIT 1"
    ).bind(importId).first();
    if (!receipt) return json({ ok: false, error: "import_rollback_not_applied" }, 409);
    return json({ ok: true, replayed: false, rollback: {
      import_id: receipt.import_id, source_name: receipt.source_name,
      source_revision: receipt.source_revision, rolled_back_at: receipt.rolled_back_at,
      reason: receipt.reason, row_counts: JSON.parse(receipt.row_counts_json)
    } });
  } catch (error) {
    const message = String(error?.message || "");
    if (/unique|constraint/i.test(message)) {
      let receipt = null;
      try {
        receipt = await env.DB.prepare(
          "SELECT import_id, source_name, source_revision, rolled_back_at, reason, row_counts_json " +
          "FROM import_rollback_receipts WHERE import_id = ? LIMIT 1"
        ).bind(importId).first();
      } catch { receipt = null; }
      if (receipt) {
        let rowCounts = {};
        try { rowCounts = JSON.parse(receipt.row_counts_json); } catch { rowCounts = {}; }
        return json({ ok: true, replayed: true, rollback: {
          import_id: receipt.import_id, source_name: receipt.source_name,
          source_revision: receipt.source_revision, rolled_back_at: receipt.rolled_back_at,
          reason: receipt.reason, row_counts: rowCounts
        } });
      }
      return json({ ok: false, error: "import_rollback_conflict" }, 409);
    }
    return json({ ok: false, error: "import_rollback_unavailable",
      ...(env.ENVIRONMENT === "development" ? {
        diagnostic: failureStage + ":" + safeImportDiagnostic(error)
      } : {}) }, 503);
  }
}

export async function handleRequest(request, env = {}) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    return withCors(request, env, new Response(null, { status: 204 }));
  }
  if (request.method === "GET" && url.pathname === "/api/v3/health") {
    return withCors(request, env, await health(env));
  }
  if (request.method === "POST" && url.pathname === "/api/v3/auth/login") {
    return withCors(request, env, await loginWithAccessKey(request, env));
  }
  if (request.method === "POST" && url.pathname === "/api/v3/integrations/wix/webhook") {
    return receiveWixOrderWebhook(request, env);
  }
  if (!url.pathname.startsWith("/api/v3/")) {
    return withCors(request, env, json({ ok: false, error: "not_found" }, 404));
  }

  const auth = await authenticate(request, env);
  if (!auth.ok) {
    return withCors(request, env, json({ ok: false, error: auth.code }, auth.status));
  }

  const databaseUser = await loadAuthenticatedUser(env, auth.user);
  if (!databaseUser.ok) {
    return withCors(request, env, json({ ok: false, error: databaseUser.error }, databaseUser.status));
  }

  let response;
  if (request.method === "GET" && url.pathname === "/api/v3/bootstrap") {
    response = json({
      ok: true,
      environment: env.ENVIRONMENT || "development",
      api_version: API_VERSION,
      authenticated_user: databaseUser.user,
      entities: TABLE_NAMES
    });
  } else if (request.method === "GET" && url.pathname === "/api/v3/core-data") {
    response = await readCoreData(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/recettes-data") {
    if (databaseUser.user.role === "vendeur") {
      response = json({ ok: false, error: "table_not_authorized" }, 403);
    } else {
      try {
        const payload = await readRecettesData(url.searchParams.get("view"), async table => {
          const rows = await readEntityRows(env, table, "", [], 5001);
          if (rows.length > 5000) throw new RangeError("recettes_data_too_large");
          return rows;
        });
        response = json({ ok: true, ...payload });
      } catch {
        response = json({ ok: false, error: "recettes_data_unavailable" }, 503);
      }
    }
  } else if (request.method === "GET" && url.pathname === "/api/v3/vente-rapide-data") {
    response = await readQuickSaleData(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/home-data") {
    response = await readHomeData(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/dashboard-summary") {
    response = await readDashboardSummary(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/dashboard-details") {
    response = await readDashboardDetails(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/hourly-sales-stats") {
    response = await readHourlySalesStats(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/wix-sales/summary") {
    response = await readWixSalesSummary(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/wix-sales/orders") {
    response = await readWixSalesOrders(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/wix-sales/product-details") {
    response = await readWixProductDetails(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/product-stats") {
    response = await readProductStats(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/product-stats/details") {
    response = await readProductStatsDetails(url, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/admin/sumup/correlation-diagnostic") {
    response = await handleSumupCorrelationDiagnostic(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/admin/normalization-preview") {
    if (databaseUser.user.role !== "admin") response = json({ ok: false, error: "admin_only" }, 403);
    else {
      try {
        const raw = await request.text();
        if (raw.length > 131072) throw new RangeError();
        const body = JSON.parse(raw);
        if (!Object.hasOwn(SOURCE_TABLES, body.table) || !Array.isArray(body.rows) || body.rows.length > 100 ||
            body.rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) throw new TypeError();
        response = json({ ok: true, rows: normalizeSheetRows(body.table, body.rows) });
      } catch { response = json({ ok: false, error: "invalid_normalization_preview" }, 400); }
    }
  } else if (url.pathname.startsWith("/api/v3/admin/vosfactures/")) {
    response = await handleVosFactures(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/admin/data/stock-adjustments") {
    response = await saveAdminStockAdjustment(request, env, databaseUser.user);
  } else if (url.pathname.startsWith("/api/v3/admin/data/")) {
    response = await handleAdminDataRequest(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/admin/wix/sync") {
    response = await syncWixOrdersPage(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/admin/wix/webhook-process") {
    response = await processWixWebhookInbox(request, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/admin/wix/sync-status") {
    response = await readWixSyncDiagnostics(url, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/admin/wix/import") {
    response = await importWixCsvBatch(request, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/admin/wix/import-status") {
    response = await readWixCsvImportStatus(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/cloture-data") {
    response = await readClosureData(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/frais-data") {
    response = await readExpenseData(url, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/collective-goal") {
    response = await readCollectiveGoal(url, env);
  } else if (request.method === "GET" && url.pathname === "/api/v3/collective-goal/seller-details") {
    response = await readCollectiveGoalSellerDetails(url, env);
  } else if (request.method === "GET" && url.pathname === "/api/v3/reference-changes") {
    response = await readReferenceChanges(url, env, databaseUser.user, normalizedDatabaseValue);
  } else if (request.method === "GET" && url.pathname === "/api/v3/changes") {
    try { response = await getChanges(url, env, databaseUser.user); }
    catch { response = json({ ok: false, error: "change_feed_unavailable" }, 503); }
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/clients") {
    response = await saveClientBundle(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/pro-orders") {
    response = await saveProOrderBundle(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/pro-order-activities") {
    response = await saveProOrderActivityBundle(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/historical-days") {
    response = await saveProductionBundle(request, env, databaseUser.user, true);
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/production") {
    response = await saveProductionBundle(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/fees") {
    response = await saveFeeBundle(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/closures") {
    response = await saveClosureBundle(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/stock-preparation") {
    response = await saveStockPreparationBundle(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/event-plans") {
    response = await saveEventPlanBundle(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/sync/sales") {
    response = await saveSaleBundle(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/payments/attempts") {
    response = await createSumupPaymentAttempt(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/payments/verify") {
    response = await verifySumupPaymentAttempt(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/payments/cancellations") {
    response = await createSumupPaymentCancellation(request, env, databaseUser.user);
  } else if (request.method === "GET" && url.pathname === "/api/v3/admin/import/status") {
    response = await readImportStatus(url, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/admin/import/batches") {
    response = await applyImportBatch(request, env, databaseUser.user);
  } else if (request.method === "POST" && url.pathname === "/api/v3/admin/import/rollback") {
    response = await rollbackImport(request, env, databaseUser.user);
  } else {
    response = json({ ok: false, error: "route_not_migrated" }, 501);
  }
  return withCors(request, env, response);
}

export default { fetch: handleRequest };
