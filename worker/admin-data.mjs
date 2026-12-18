import { SOURCE_TABLES } from "./source-schema.generated.mjs";

const MAX_PAGE_SIZE = 100;
const MAX_OFFSET = 100000;
const ADMIN_TABLES = Object.freeze({
  ...Object.fromEntries(Object.entries(SOURCE_TABLES).map(([name, meta]) => [name, {
    name, columns: meta.columns, keyField: meta.keyField || null, source: true,
    revision: true,
    searchable: meta.columns.filter((field) => !/(?:_json|payload|secret|token)$/i.test(field))
  }])),
  objectifs_collectifs: {
    name: "objectifs_collectifs",
    columns: ["goal_id", "title", "starts_on", "ends_on", "targets_json", "journee_ids_json", "seller_ids_json", "actif", "created_at", "updated_at"],
    keyField: "goal_id", source: false, revision: true,
    searchable: ["goal_id", "title", "starts_on", "ends_on"]
  },
  wix_orders: {
    name: "wix_orders",
    columns: ["wix_order_id", "numero_commande", "created_at", "updated_at", "order_status", "payment_status", "fulfillment_status", "currency", "total_cents", "products_cents", "customer_shipping_cents", "boxtal_shipping_cost_cents", "discount_cents", "tax_cents", "paid_cents", "refunded_cents", "payment_method", "customer_first_name", "customer_last_name", "shipping_address_line1", "shipping_address_line2", "shipping_postal_code", "shipping_city", "shipping_country", "source_origin", "source_import_id", "payload_fingerprint", "api_updated_at", "synced_at"],
    keyField: "wix_order_id", source: false, revision: false,
    searchable: ["wix_order_id", "numero_commande", "order_status", "payment_status", "customer_first_name", "customer_last_name", "shipping_postal_code", "shipping_city"]
  },
  wix_order_lines: {
    name: "wix_order_lines",
    columns: ["line_id", "wix_order_id", "line_key", "wix_line_item_id", "sku_id", "sku", "wix_sku", "product_name", "product_options", "quantity", "line_total_cents", "mapping_status", "source_origin", "synced_at"],
    keyField: "line_id", source: false, revision: false,
    searchable: ["line_id", "wix_order_id", "sku", "wix_sku", "product_name", "mapping_status"]
  },
  sumup_payment_attempts: {
    name: "sumup_payment_attempts",
    columns: ["attempt_id", "transaction_id", "consumed_operation_id", "foreign_tx_id", "user_id", "mission_id", "journee_id", "stock_mission_id", "amount_cents", "currency", "state", "sumup_status", "transaction_code", "verify_count", "last_checked_at", "verified_at", "expires_at", "created_at", "updated_at", "payment_mode", "partial_cash_cents", "partial_cheque_cents", "sale_total_cents"],
    keyField: "attempt_id", source: false, revision: false,
    searchable: ["attempt_id", "transaction_id", "user_id", "mission_id", "journee_id", "stock_mission_id", "state", "sumup_status"]
  },
  sumup_payment_cancellations: {
    name: "sumup_payment_cancellations",
    columns: ["cancellation_id", "operation_id", "attempt_id", "transaction_id", "user_id", "mission_id", "journee_id", "stock_mission_id", "payment_mode", "sumup_status", "sumup_amount_cents", "refunded_cash_cents", "refunded_cheque_cents", "status", "refund_confirmed_at", "created_at"],
    keyField: "cancellation_id", source: false, revision: false,
    searchable: ["cancellation_id", "operation_id", "attempt_id", "transaction_id", "user_id", "mission_id", "journee_id", "stock_mission_id", "sumup_status", "status"]
  },
  change_log: {
    name: "change_log",
    columns: ["cursor", "entity_type", "record_id", "change_type", "revision", "changed_at", "operation_id"],
    keyField: "cursor", source: false, revision: false,
    searchable: ["entity_type", "record_id", "change_type", "operation_id"]
  },
  sync_operations: {
    name: "sync_operations",
    columns: ["operation_id", "operation_type", "user_id", "payload_json", "payload_fingerprint", "status", "result_json", "created_at", "updated_at", "server_cursor"],
    keyField: "operation_id", source: false, revision: false,
    searchable: ["operation_id", "operation_type", "user_id", "status", "payload_fingerprint"]
  },
  schema_versions: {
    name: "schema_versions",
    columns: ["version", "applied_at", "checksum"],
    keyField: "version", source: false, revision: false,
    searchable: ["version", "checksum"]
  },
  import_runs: {
    name: "import_runs",
    columns: ["import_id", "source_name", "source_revision", "status", "started_at", "completed_at", "report_json"],
    keyField: "import_id", source: false, revision: false,
    searchable: ["import_id", "source_name", "source_revision", "status"]
  },
  migration_conflicts: {
    name: "migration_conflicts",
    columns: ["conflict_id", "source_table", "source_key", "conflict_type", "details_json", "state", "created_at", "resolved_at"],
    keyField: "conflict_id", source: false, revision: false,
    searchable: ["conflict_id", "source_table", "source_key", "conflict_type", "state"]
  },
  import_rollback_receipts: {
    name: "import_rollback_receipts",
    columns: ["import_id", "source_name", "source_revision", "rolled_back_at", "reason", "row_counts_json"],
    keyField: "import_id", source: false, revision: false,
    searchable: ["import_id", "source_name", "source_revision", "reason"]
  },
  wix_import_batches: {
    name: "wix_import_batches",
    columns: ["import_id", "source_file", "source_fingerprint", "row_count", "batch_count", "created_at", "completed_at", "state", "last_error_code"],
    keyField: "import_id", source: false, revision: false,
    searchable: ["import_id", "source_file", "source_fingerprint", "state", "last_error_code"]
  },
  wix_sync_state: {
    name: "wix_sync_state",
    columns: ["sync_name", "cursor", "updated_since", "last_success_at", "last_attempt_at", "last_error_code", "pages_completed", "orders_seen"],
    keyField: "sync_name", source: false, revision: false,
    searchable: ["sync_name", "cursor", "last_error_code"]
  },
  wix_webhook_inbox: {
    name: "wix_webhook_inbox",
    columns: ["event_id", "event_type", "wix_order_id", "payload_digest", "received_at", "processed_at", "state", "attempt_count", "next_attempt_at", "last_error_code"],
    keyField: "event_id", source: false, revision: false,
    searchable: ["event_id", "event_type", "wix_order_id", "payload_digest", "state", "last_error_code"]
  },
  admin_data_audit: {
    name: "admin_data_audit",
    columns: ["change_id", "user_id", "changed_at", "table_name", "record_id", "operation", "old_values_json", "new_values_json", "reason", "result"],
    keyField: "change_id", source: false, revision: false,
    searchable: ["change_id", "user_id", "table_name", "record_id", "operation", "reason", "result"]
  }
});

const EDITABLE_FIELDS = Object.freeze({
  utilisateurs: ["nom", "email", "role", "actif", "note"],
  catalogue: ["parfum_code", "parfum_nom", "format_cl", "gamme_tarif", "vendable_seul", "composable_coffret", "cout_revient", "actif", "ordre_affichage", "note"],
  offres_vente: ["libelle", "type_offre", "format_cl", "gamme_tarif", "quantite_bouteilles", "prix_ttc", "prix_ht", "taux_tva", "regime_tva", "actif", "ordre_affichage", "supplement_parfum_code", "supplement_unitaire_ttc", "note"],
  inscriptions_evenements: ["nom", "type_evenement", "date_debut", "date_fin", "horaires", "mise_en_place", "ville", "lieu", "adresse", "statut", "prix_emplacement", "dossier_envoye", "date_dossier_envoye", "acceptation", "date_acceptation", "paiement_statut", "paiement_statut_label", "caution", "table_fournie", "barnum_fourni", "chaises_fournies", "eclairage_fourni", "electricite_fournie", "responsable_user_id", "contact_nom", "contact_mail", "contact_tel", "commentaire", "vendeurs_prevus", "vendeurs_prevus_noms"],
  clients: ["type_client", "nom_commercial", "raison_sociale", "siren", "siret", "email", "telephone", "adresse", "code_postal", "ville", "contact_nom", "statut", "conditions_paiement", "remise_habituelle", "source_contact", "note"],
  listes: ["liste_type", "valeur", "code", "actif", "ordre", "note"],
  referentiel: ["client_type", "client_statut", "commande_type_operation", "commande_statut", "paiement_statut", "document_type", "document_statut"],
  recettes: ["nom", "parfum_code", "parfum_nom", "version", "annee_reference", "statut", "type_recette", "description", "volume_reference_l", "sucre_cible_g_l", "dilution_cible_pct", "volume_final_cible_l", "temps_maceration_jours", "niveau_sucre_note", "sirop_note", "fabrication_note", "degustation_note"],
  ingredients: ["nom", "categorie", "unite_defaut", "fournisseur_defaut", "cout_unitaire_estime", "actif", "note"],
  matieres_premieres: ["nom", "categorie", "unite_stock", "actif", "note"],
  objectifs_collectifs: ["title", "starts_on", "ends_on", "targets_json", "journee_ids_json", "seller_ids_json", "actif"]
});
const CREATE_TABLES = new Set(["catalogue", "offres_vente", "inscriptions_evenements", "clients", "listes", "recettes", "ingredients", "matieres_premieres", "objectifs_collectifs"]);
const BOOL_FIELDS = new Set(["actif", "vendable_seul", "composable_coffret", "dossier_envoye", "table_fournie", "barnum_fourni", "chaises_fournies", "eclairage_fourni", "electricite_fournie", "obligatoire"]);
const INTEGER_FIELDS = new Set(["ordre", "ordre_affichage", "quantite_bouteilles", "format_cl", "temps_maceration_jours", "annee_reference"]);
const MONEY_FIELDS = new Set(["prix_ttc", "prix_ht", "taux_tva", "cout_revient", "supplement_unitaire_ttc", "prix_emplacement", "caution", "remise_habituelle", "cout_unitaire_estime"]);
const JSON_ARRAY_FIELDS = new Set(["targets_json", "journee_ids_json", "seller_ids_json"]);
const PROTECTED_TABLES = new Set(["transactions", "ventes_lignes", "mouvements_stock", "clotures_journees", "commandes_pro", "commandes_pro_lignes", "documents", "mouvements_matieres", "cuvees_ingredients_reels", "cuvees_matieres_consommees", "recettes_ingredients"]);

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}
function quote(value) { return '"' + String(value).replaceAll('"', '""') + '"'; }
function isAdmin(user) { return ["admin", "administrateur", "administrator"].includes(String(user?.role || "").trim().toLowerCase()); }
function truthy(value) { return ["1", "true", "oui", "yes", "x", "actif"].includes(String(value ?? "").trim().toLowerCase()); }
function tableMeta(name) { return ADMIN_TABLES[String(name || "").trim()] || null; }
function rowId(meta, row) { return String(meta.keyField ? row[meta.keyField] ?? "" : row._source_row_number ?? ""); }
function revisionColumn(meta) { return meta.revision ? ',"_revision"' : ""; }
function responseColumns(meta) { return meta.columns.concat(meta.source ? ["_source_row_number", "_server_revision"] : (meta.revision ? ["_server_revision"] : [])); }
function createId(name) {
  const random = Array.from(crypto.getRandomValues(new Uint8Array(5)), (value) => value.toString(16).padStart(2, "0")).join("");
  return "ADM_" + name.toUpperCase() + "_" + Date.now().toString(36) + "_" + random;
}
function asRecord(meta, row) {
  const output = {};
  for (const column of meta.columns) if (row[column] !== undefined) output[column] = row[column];
  if (meta.source && row._source_row_number !== undefined) output._source_row_number = Number(row._source_row_number) || 0;
  if (meta.revision && row._revision !== undefined) output._server_revision = Number(row._revision) || 0;
  return output;
}
function getKeyClause(meta, recordId) {
  if (meta.keyField) return { sql: quote(meta.keyField) + " = ?", value: String(recordId) };
  const numeric = Number(recordId);
  if (!Number.isSafeInteger(numeric) || numeric < 1) return null;
  return { sql: '"_source_row_number" = ?', value: numeric };
}
function validateInputValue(field, raw) {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const value = typeof raw === "string" ? raw.trim() : String(raw);
  if (value.length > 4000) return { ok: false };
  if (BOOL_FIELDS.has(field)) {
    if (["1", "true", "oui", "yes", "x", "actif"].includes(value.toLowerCase())) return { ok: true, value: "TRUE" };
    if (["0", "false", "non", "no", "inactif"].includes(value.toLowerCase())) return { ok: true, value: "FALSE" };
    return { ok: false };
  }
  if (INTEGER_FIELDS.has(field)) {
    if (!/^-?\d{1,8}$/.test(value)) return { ok: false };
    return { ok: true, value: String(Number(value)) };
  }
  if (MONEY_FIELDS.has(field)) {
    const normalized = value.replace(",", ".");
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(normalized)) return { ok: false };
    return { ok: true, value: normalized };
  }
  if (field === "role") {
    const role = value.toLowerCase();
    return ["admin", "vendeur"].includes(role) ? { ok: true, value: role } : { ok: false };
  }
  if (JSON_ARRAY_FIELDS.has(field)) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? { ok: true, value: JSON.stringify(parsed) } : { ok: false };
    } catch { return { ok: false }; }
  }
  if (/^date(?:_|$)|_on$/.test(field) && value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false };
  return { ok: true, value };
}
function cleanChanges(meta, body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || !body.changes ||
      typeof body.changes !== "object" || Array.isArray(body.changes)) return null;
  const allowed = EDITABLE_FIELDS[meta.name] || [];
  const entries = Object.entries(body.changes);
  if (!entries.length || entries.length > 20 || entries.some(([field]) => !allowed.includes(field) || !meta.columns.includes(field))) return null;
  const changes = {};
  for (const [field, raw] of entries) {
    const value = validateInputValue(field, raw);
    if (!value.ok) return null;
    changes[field] = value.value;
  }
  return changes;
}
function validateReason(value) {
  const reason = String(value || "").trim();
  return reason.length >= 5 && reason.length <= 500 ? reason : "";
}
function adminQueryParts(meta, url) {
  const where = [];
  const bindings = [];
  const query = String(url.searchParams.get("q") || "").trim().slice(0, 120);
  if (query && meta.searchable.length) {
    where.push("(" + meta.searchable.map((column) => "instr(lower(coalesce(cast(" + quote(column) + " as text),'')), lower(?)) > 0").join(" OR ") + ")");
    for (let i = 0; i < meta.searchable.length; i++) bindings.push(query);
  }
  const filterColumn = String(url.searchParams.get("filter_column") || "").trim();
  const filterValue = String(url.searchParams.get("filter_value") || "").trim().slice(0, 500);
  if (filterColumn && filterValue) {
    if (!meta.columns.includes(filterColumn)) return { invalid: true };
    where.push("instr(lower(coalesce(cast(" + quote(filterColumn) + " as text),'')), lower(?)) > 0");
    bindings.push(filterValue);
  }
  return { where, bindings };
}

async function listTables(env) {
  const entries = await Promise.all(Object.entries(ADMIN_TABLES).map(async ([name, meta]) => {
    try {
      const result = await env.DB.prepare("SELECT count(*) AS total FROM " + quote(name)).first();
      return { name, count: Number(result?.total) || 0, key_field: meta.keyField || "_source_row_number",
        editable_fields: (EDITABLE_FIELDS[name] || []).length, available: true };
    } catch {
      return { name, count: null, key_field: meta.keyField || "_source_row_number",
        editable_fields: (EDITABLE_FIELDS[name] || []).length, available: false };
    }
  }));
  return json({ ok: true, tables: entries, capabilities: { stock_adjustments: env.ENVIRONMENT === "development" && env.ADMIN_STOCK_ADJUSTMENTS_ENABLED === "true" } });
}

async function readRecords(url, env, exportLimit = 0) {
  const meta = tableMeta(url.searchParams.get("table"));
  if (!meta || meta.name === "admin_data_audit") return json({ ok: false, error: "table_not_available" }, 400);
  const paginationLimit = exportLimit || Number(url.searchParams.get("limit") || 50);
  if (!Number.isInteger(paginationLimit) || paginationLimit < 1 || paginationLimit > (exportLimit ? 5000 : MAX_PAGE_SIZE)) {
    return json({ ok: false, error: "invalid_limit" }, 400);
  }
  const offset = Number(url.searchParams.get("offset") || 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > MAX_OFFSET) return json({ ok: false, error: "invalid_offset" }, 400);
  const filters = adminQueryParts(meta, url);
  if (filters.invalid) return json({ ok: false, error: "invalid_filter_column" }, 400);
  const whereSql = filters.where.length ? " WHERE " + filters.where.join(" AND ") : "";
  const sortBy = String(url.searchParams.get("sort_by") || meta.keyField || "_source_row_number");
  const sortColumn = meta.columns.includes(sortBy) ? sortBy : (meta.keyField || "_source_row_number");
  const direction = String(url.searchParams.get("sort_dir") || "asc").toLowerCase() === "desc" ? "DESC" : "ASC";
  try {
    const total = await env.DB.prepare("SELECT count(*) AS total FROM " + quote(meta.name) + whereSql).bind(...filters.bindings).first();
    const columns = meta.columns.map(quote).join(",") + (meta.source ? ',"_source_row_number","_revision"' : revisionColumn(meta));
    const page = await env.DB.prepare("SELECT " + columns + " FROM " + quote(meta.name) + whereSql +
      " ORDER BY " + quote(sortColumn) + " " + direction + " LIMIT ? OFFSET ?")
      .bind(...filters.bindings, paginationLimit, offset).all();
    const rows = (page.results || []).map((row) => asRecord(meta, row));
    return json({ ok: true, table: meta.name, columns: responseColumns(meta), rows,
      total: Number(total?.total) || 0, limit: paginationLimit, offset,
      editable_fields: EDITABLE_FIELDS[meta.name] || [] });
  } catch {
    return json({ ok: false, error: "admin_data_read_unavailable" }, 503);
  }
}

async function readRecord(url, env) {
  const meta = tableMeta(url.searchParams.get("table"));
  const recordId = String(url.searchParams.get("id") || "").trim();
  const key = meta && getKeyClause(meta, recordId);
  if (!meta || meta.name === "admin_data_audit" || !key) return json({ ok: false, error: "invalid_record" }, 400);
  const columns = meta.columns.map(quote).join(",") + (meta.source ? ',"_source_row_number","_revision"' : revisionColumn(meta));
  try {
    const row = await env.DB.prepare("SELECT " + columns + " FROM " + quote(meta.name) + " WHERE " + key.sql + " LIMIT 1").bind(key.value).first();
    if (!row) return json({ ok: false, error: "record_not_found" }, 404);
    return json({ ok: true, table: meta.name, id: recordId, record: asRecord(meta, row),
      editable_fields: EDITABLE_FIELDS[meta.name] || [], revision: meta.revision ? Number(row._revision) || 0 : null });
  } catch {
    return json({ ok: false, error: "admin_data_read_unavailable" }, 503);
  }
}

async function readAudit(url, env) {
  const limit = Number(url.searchParams.get("limit") || 50);
  const offset = Number(url.searchParams.get("offset") || 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > MAX_OFFSET) {
    return json({ ok: false, error: "invalid_pagination" }, 400);
  }
  const where = [];
  const bindings = [];
  for (const field of ["table_name", "user_id"]) {
    const value = String(url.searchParams.get(field) || "").trim().slice(0, 128);
    if (value) { where.push(quote(field) + " = ?"); bindings.push(value); }
  }
  const whereSql = where.length ? " WHERE " + where.join(" AND ") : "";
  try {
    const total = await env.DB.prepare("SELECT count(*) AS total FROM admin_data_audit" + whereSql).bind(...bindings).first();
    const result = await env.DB.prepare("SELECT change_id,user_id,changed_at,table_name,record_id,operation,old_values_json,new_values_json,reason,result FROM admin_data_audit" +
      whereSql + " ORDER BY changed_at DESC, change_id DESC LIMIT ? OFFSET ?").bind(...bindings, limit, offset).all();
    return json({ ok: true, rows: result.results || [], total: Number(total?.total) || 0, limit, offset });
  } catch {
    return json({ ok: false, error: "admin_audit_unavailable" }, 503);
  }
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value);
  const firstNonWhitespace = typeof value === "string" ? text.trimStart().charAt(0) : "";
  const safeText = ["=", "+", "-", "@"].includes(firstNonWhitespace) ? "'" + text : text;
  return '"' + safeText.replaceAll('"', '""') + '"';
}
async function exportCsv(url, env) {
  const meta = tableMeta(url.searchParams.get("table"));
  if (!meta) return json({ ok: false, error: "table_not_available" }, 400);
  const limit = Math.min(5000, Math.max(1, Number(url.searchParams.get("limit") || 5000)));
  let headers;
  let rows;
  if (meta.name === "admin_data_audit") {
    const where = [];
    const bindings = [];
    for (const field of ["table_name", "user_id"]) {
      const value = String(url.searchParams.get(field) || "").trim().slice(0, 128);
      if (value) { where.push(quote(field) + " = ?"); bindings.push(value); }
    }
    const result = await env.DB.prepare("SELECT " + meta.columns.map(quote).join(",") + " FROM admin_data_audit" +
      (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY changed_at DESC LIMIT ?")
      .bind(...bindings, limit).all();
    headers = meta.columns;
    rows = result.results || [];
  } else {
    const response = await readRecords(url, env, limit);
    const payload = await response.json();
    if (!response.ok || !payload.ok) return json(payload, response.status);
    headers = payload.columns.filter((column) => !String(column).startsWith("_server_"));
    rows = payload.rows;
  }
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) lines.push(headers.map((field) => csvCell(row[field])).join(","));
  return new Response("\ufeff" + lines.join("\r\n"), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="lugdurum-' + meta.name + '-export.csv"',
      "cache-control": "no-store"
    }
  });
}

function auditStatement(env, values, tableName, guardSql, guardBindings) {
  return env.DB.prepare(
    "INSERT INTO admin_data_audit (change_id,user_id,changed_at,table_name,record_id,operation,old_values_json,new_values_json,reason,result) " +
    "SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM " + quote(tableName) + " WHERE " + guardSql + ")"
  ).bind(...values, ...guardBindings);
}
function changeLogStatement(env, table, recordId, operation, revision, changedAt, operationId, guardSql, guardBindings) {
  return env.DB.prepare(
    "INSERT INTO change_log (entity_type,record_id,change_type,revision,changed_at,operation_id) " +
    "SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM " + quote(table) + " WHERE " + guardSql + ")"
  ).bind(table, recordId, operation, revision, changedAt, operationId, ...guardBindings);
}

async function mutateRecord(request, env, user) {
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 20000) return json({ ok: false, error: "payload_too_large" }, 413);
    body = JSON.parse(raw);
  } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const meta = tableMeta(body?.table);
  if (!meta) return json({ ok: false, error: "table_not_available" }, 400);
  if (PROTECTED_TABLES.has(meta.name) || !EDITABLE_FIELDS[meta.name]) {
    return json({ ok: false, error: "protected_table_requires_business_correction" }, 403);
  }
  const reason = validateReason(body?.reason);
  const changes = cleanChanges(meta, body);
  if (!reason || !changes) return json({ ok: false, error: "invalid_change_or_reason" }, 400);
  if (body?.confirmed !== true) return json({ ok: false, error: "confirmation_required" }, 400);
  const isCreate = body?.operation === "create";
  if (isCreate && !CREATE_TABLES.has(meta.name)) return json({ ok: false, error: "creation_not_allowed" }, 403);
  if (!isCreate && !meta.revision) return json({ ok: false, error: "concurrency_control_unavailable" }, 409);

  const changedAt = new Date().toISOString();
  const changeId = createId("audit");
  let recordId = String(body?.record_id || "").trim();
  let oldValues = {};
  let newValues = { ...changes };
  let key;
  let statements = [];

  if (isCreate) {
    const requiredFields = {
      catalogue: ["parfum_code", "parfum_nom"],
      offres_vente: ["libelle", "prix_ttc"],
      inscriptions_evenements: ["nom"],
      clients: [],
      listes: ["liste_type", "valeur"],
      recettes: ["nom"],
      ingredients: ["nom"],
      matieres_premieres: ["nom"],
      objectifs_collectifs: ["title", "starts_on", "ends_on", "targets_json", "journee_ids_json", "seller_ids_json"]
    }[meta.name] || [];
    if (requiredFields.some((field) => !String(changes[field] ?? "").trim()) ||
        (meta.name === "clients" && !String(changes.nom_commercial || changes.raison_sociale || "").trim())) {
      return json({ ok: false, error: "required_field_missing" }, 400);
    }
    if (meta.source) {
      recordId = meta.keyField ? (recordId || createId(meta.name)) : "";
      const rowNumber = Date.now() * 1000 + Math.floor(Math.random() * 1000);
      if (!meta.keyField) recordId = String(rowNumber);
      const data = {};
      if (meta.keyField) data[meta.keyField] = recordId;
      if (meta.columns.includes("created_at")) data.created_at = changedAt;
      if (meta.columns.includes("updated_at")) data.updated_at = changedAt;
      Object.assign(data, changes);
      const columns = Object.keys(data).filter((field) => meta.columns.includes(field));
      const values = columns.map((field) => data[field]);
      const allValues = { ...data };
      const insert = "INSERT INTO " + quote(meta.name) + " (" + columns.map(quote).join(",") +
        ',"_source_row_number","_source_values_json","_source_import_id","_revision") VALUES (' +
        columns.map(() => "?").join(",") + ",?,?,?,1)";
      const sourceValuesJson = JSON.stringify(allValues);
      statements.push(env.DB.prepare(insert).bind(...values, rowNumber, sourceValuesJson, "admin:" + changeId));
      if (meta.keyField) key = { sql: quote(meta.keyField) + " = ?", value: recordId };
      else key = { sql: '"_source_row_number" = ?', value: rowNumber };
      newValues = allValues;
    } else {
      recordId = recordId || createId(meta.name);
      key = { sql: quote(meta.keyField) + " = ?", value: recordId };
      const fields = [meta.keyField, ...Object.keys(changes), "created_at", "updated_at", "_revision"].filter((field, index, list) =>
        field && meta.columns.includes(field) && list.indexOf(field) === index || ["_revision"].includes(field));
      const data = { [meta.keyField]: recordId, ...changes };
      if (meta.columns.includes("created_at")) data.created_at = changedAt;
      if (meta.columns.includes("updated_at")) data.updated_at = changedAt;
      const insertFields = fields;
      const insertValues = insertFields.map((field) => field === "_revision" ? 1 : data[field]);
      statements.push(env.DB.prepare("INSERT INTO " + quote(meta.name) + " (" + insertFields.map(quote).join(",") + ") VALUES (" +
        insertFields.map(() => "?").join(",") + ")").bind(...insertValues));
      newValues = data;
    }
  } else {
    recordId = String(body?.record_id || "").trim();
    const baseRevision = Number(body?.base_revision);
    key = getKeyClause(meta, recordId);
    if (!key || !Number.isSafeInteger(baseRevision) || baseRevision < 1) return json({ ok: false, error: "invalid_record_revision" }, 400);
    const columns = meta.columns.map(quote).join(",") + ',"_revision"';
    let row;
    try {
      row = await env.DB.prepare("SELECT " + columns + " FROM " + quote(meta.name) + " WHERE " + key.sql + " LIMIT 1").bind(key.value).first();
    } catch { return json({ ok: false, error: "record_not_found" }, 404); }
    if (!row) return json({ ok: false, error: "record_not_found" }, 404);
    if (Number(row._revision) !== baseRevision) return json({ ok: false, error: "revision_conflict", current_revision: Number(row._revision) || 0 }, 409);
    if (meta.name === "utilisateurs" && recordId === user.user_id &&
        (("role" in changes && changes.role !== "admin") || ("actif" in changes && !truthy(changes.actif)))) {
      return json({ ok: false, error: "cannot_disable_current_admin" }, 409);
    }
    oldValues = Object.fromEntries(Object.keys(changes).map((field) => [field, row[field] ?? null]));
    if (meta.columns.includes("updated_at") && !("updated_at" in changes)) changes.updated_at = changedAt;
    newValues = Object.fromEntries(Object.keys(changes).map((field) => [field, changes[field]]));
    const sets = Object.keys(changes).map((field) => quote(field) + " = ?").concat(['"_revision" = "_revision" + 1']);
    statements.push(env.DB.prepare("UPDATE " + quote(meta.name) + " SET " + sets.join(",") + " WHERE " + key.sql + ' AND "_revision" = ?')
      .bind(...Object.values(changes), key.value, baseRevision));
  }

  if (!key) return json({ ok: false, error: "invalid_record" }, 400);
  const currentRevision = isCreate ? 1 : Number(body.base_revision) + 1;
  const guardSql = quote(key.sql.includes("_source_row_number") ? "_source_row_number" : meta.keyField || "_source_row_number") + " = ? AND " + quote("_revision") + " = ?";
  const guardBindings = [key.value, currentRevision];
  const operation = isCreate ? "create" : "update";
  const auditValues = [changeId, user.user_id, changedAt, meta.name, recordId, operation,
    JSON.stringify(oldValues), JSON.stringify(newValues), reason, "success"];
  statements.push(auditStatement(env, auditValues, meta.name, guardSql, guardBindings));
  statements.push(changeLogStatement(env, meta.name, recordId, "admin_" + operation, currentRevision, changedAt, changeId, guardSql, guardBindings));
  try {
    const results = await env.DB.batch(statements);
    const first = results?.[0];
    if (Number(first?.meta?.changes || 0) !== 1) return json({ ok: false, error: "revision_conflict" }, 409);
    if (Number(results?.[1]?.meta?.changes || 0) !== 1 || Number(results?.[2]?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: "admin_audit_write_failed" }, 503);
    }
    return json({ ok: true, table: meta.name, id: recordId, revision: currentRevision,
      operation, audit_id: changeId, message: isCreate ? "Enregistrement créé et journalisé." : "Modification enregistrée et journalisée." });
  } catch {
    return json({ ok: false, error: "admin_data_write_failed" }, 503);
  }
}

export async function handleAdminDataRequest(request, env, user) {
  if (!isAdmin(user)) return json({ ok: false, error: "admin_only" }, 403);
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/api/v3/admin/data/tables") return listTables(env);
  if (request.method === "GET" && url.pathname === "/api/v3/admin/data/records") return readRecords(url, env);
  if (request.method === "GET" && url.pathname === "/api/v3/admin/data/record") return readRecord(url, env);
  if (request.method === "GET" && url.pathname === "/api/v3/admin/data/audit") return readAudit(url, env);
  if (request.method === "GET" && url.pathname === "/api/v3/admin/data/export") return exportCsv(url, env);
  if (request.method === "POST" && url.pathname === "/api/v3/admin/data/record") return mutateRecord(request, env, user);
  return json({ ok: false, error: "admin_route_not_found" }, 404);
}
