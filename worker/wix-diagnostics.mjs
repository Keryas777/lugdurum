const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }
});

const safeCount = (value) => Math.max(0, Number(value) || 0);
const safeErrorCode = (value) => {
  const code = String(value || "").trim();
  if (!code) return "";
  return /^[a-z][a-z0-9_]{0,59}$/.test(code) ? code : "unavailable";
};

export async function readWixSyncDiagnostics(_url, env, authUser) {
  if (env.ENVIRONMENT !== "development") return json({ ok: false, error: "wix_sync_diagnostics_unavailable" }, 503);
  if (authUser?.role !== "admin") return json({ ok: false, error: "admin_required" }, 403);
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);

  try {
    const schema = await env.DB.prepare("SELECT MAX(version) AS version FROM schema_versions").first();
    const schemaReady = String(schema?.version || "") >= "0009";
    const gates = {
      sync: env.WIX_SYNC_ENABLED === "true",
      csv_import: env.WIX_CSV_IMPORT_ENABLED === "true",
      webhook: env.WIX_WEBHOOK_ENABLED === "true",
      webhook_process: env.WIX_WEBHOOK_PROCESS_ENABLED === "true"
    };
    if (!schemaReady) return json({
      ok: true, environment: "development", schema_ready: false, gates,
      sync: null, webhook_inbox: null, imports: null, orders: null
    });

    const [sync, inboxRows, imports, orders] = await Promise.all([
      env.DB.prepare(`SELECT sync_name, updated_since, last_success_at, last_attempt_at,
        last_error_code, pages_completed, orders_seen, CASE WHEN cursor <> '' THEN 1 ELSE 0 END AS cursor_present
        FROM wix_sync_state WHERE sync_name='orders' LIMIT 1`).first(),
      env.DB.prepare(`SELECT state, COUNT(*) AS count, COALESCE(SUM(attempt_count),0) AS attempts,
        MIN(CASE WHEN state IN ('pending','retry') THEN COALESCE(next_attempt_at, received_at) END) AS next_due_at
        FROM wix_webhook_inbox GROUP BY state`).all(),
      env.DB.prepare(`SELECT b.state, b.row_count, b.batch_count, b.created_at, b.completed_at,
        (SELECT COUNT(*) FROM wix_import_batch_receipts r WHERE r.import_id=b.import_id) AS received_batches
        FROM wix_import_batches b ORDER BY b.created_at DESC LIMIT 1`).first(),
      env.DB.prepare(`SELECT COUNT(*) AS order_count,
        (SELECT COUNT(*) FROM wix_order_lines WHERE mapping_status='review') AS lines_to_review
        FROM wix_orders`).first()
    ]);

    const inbox = { pending: 0, processing: 0, processed: 0, retry: 0, rejected: 0, attempts: 0, next_due_at: null };
    for (const row of inboxRows.results || []) {
      const state = String(row.state || "");
      if (Object.hasOwn(inbox, state) && state !== "attempts" && state !== "next_due_at") inbox[state] = safeCount(row.count);
      inbox.attempts += safeCount(row.attempts);
      const due = String(row.next_due_at || "");
      if (due && (!inbox.next_due_at || due < inbox.next_due_at)) inbox.next_due_at = due;
    }

    return json({
      ok: true,
      environment: "development",
      schema_ready: true,
      gates,
      sync: sync ? {
        last_success_at: sync.last_success_at || null,
        last_attempt_at: sync.last_attempt_at || null,
        updated_since: sync.updated_since || null,
        cursor_present: Number(sync.cursor_present) === 1,
        last_error_code: safeErrorCode(sync.last_error_code),
        pages_completed: safeCount(sync.pages_completed),
        orders_seen: safeCount(sync.orders_seen)
      } : null,
      webhook_inbox: inbox,
      imports: imports ? {
        state: String(imports.state || "pending"),
        source_row_count: safeCount(imports.row_count),
        batch_count: safeCount(imports.batch_count),
        received_batches: safeCount(imports.received_batches),
        created_at: imports.created_at || null,
        completed_at: imports.completed_at || null
      } : null,
      orders: {
        order_count: safeCount(orders?.order_count),
        lines_to_review: safeCount(orders?.lines_to_review)
      }
    });
  } catch {
    return json({ ok: false, error: "wix_sync_diagnostics_unavailable" }, 503);
  }
}
