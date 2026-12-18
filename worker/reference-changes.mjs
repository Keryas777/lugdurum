import { SOURCE_TABLES } from "./source-schema.generated.mjs";

// Seules les tables présentes dans IndexedDB sont propagées par ce flux.
const ADMIN_TABLES = new Set([
  "catalogue", "offres_vente", "utilisateurs", "inscriptions_evenements",
  "clients", "recettes", "ingredients", "matieres_premieres"
]);
const SELLER_TABLES = new Set(["catalogue", "offres_vente"]);
const quote = value => '"' + String(value).replaceAll('"', '""') + '"';
const reply = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function readReferenceChanges(url, env, user, normalize = value => value) {
  if (!env.DB) return reply({ ok: false, error: "d1_binding_missing" }, 503);
  const allowed = user?.role === "admin" ? ADMIN_TABLES : user?.role === "vendeur" ? SELLER_TABLES : null;
  if (!allowed) return reply({ ok: false, error: "user_not_authorized" }, 403);
  const cursor = Number(url.searchParams.get("cursor") || 0);
  if (!Number.isSafeInteger(cursor) || cursor < 0) return reply({ ok: false, error: "invalid_cursor" }, 400);
  const names = [...allowed];
  try {
    const result = await env.DB.prepare(
      "SELECT cursor, entity_type, record_id FROM change_log WHERE cursor > ? AND change_type IN ('admin_create','admin_update') " +
      "AND entity_type IN (" + names.map(() => "?").join(",") + ") ORDER BY cursor LIMIT 101"
    ).bind(cursor, ...names).all();
    const rows = result.results || [];
    const page = rows.slice(0, 100);
    const groups = new Map();
    for (const change of page) {
      if (!groups.has(change.entity_type)) groups.set(change.entity_type, new Set());
      groups.get(change.entity_type).add(String(change.record_id));
    }
    const records = {};
    for (const [name, ids] of groups) {
      const meta = SOURCE_TABLES[name];
      if (!meta) throw new Error("unknown_table");
      const key = meta.keyField || "_source_row_number";
      const values = [...ids];
      const columns = [...meta.columns, "_source_row_number", "_revision"];
      const found = await env.DB.prepare(
        "SELECT " + columns.map(quote).join(",") + " FROM " + quote(name) +
        " WHERE " + quote(key) + " IN (" + values.map(() => "?").join(",") + ")"
      ).bind(...values).all();
      if ((found.results || []).length !== values.length) throw new Error("missing_record");
      records[name] = (found.results || []).map(row => ({
        ...Object.fromEntries(meta.columns.map(column => [column, normalize(column, row[column])])),
        _source_row_number: row._source_row_number, _server_revision: Number(row._revision) || 0
      }));
    }
    return reply({ ok: true, records, next_cursor: page.length ? Number(page.at(-1).cursor) : cursor, has_more: rows.length > 100 });
  } catch {
    return reply({ ok: false, error: "reference_changes_unavailable" }, 503);
  }
}
