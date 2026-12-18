(() => {
  "use strict";
  const ALLOWED = new Set(["catalogue", "offres_vente", "utilisateurs", "inscriptions_evenements",
    "clients", "recettes", "ingredients", "matieres_premieres"]);

  function create(options) {
    const { storage, fetch: fetchImpl, getSession, getAccessToken, baseUrl } = options;
    let running = null;
    async function run() {
      const session = getSession();
      if (!session?.user?.user_id || session.offline) return { ok: false, error: "authentication_required" };
      const identity = session.user.user_id + ":" + session.user.role;
      const token = await getAccessToken();
      if (!token) return { ok: false, error: "authentication_required" };
      const key = "admin-reference-cursor:" + identity;
      const saved = await storage.get("sync_meta", key);
      let cursor = Number(saved?.value || 0);
      if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error("invalid_reference_cursor");
      let written = 0;
      for (let page = 0; page < 100; page++) {
        const response = await fetchImpl(baseUrl + "/api/v3/reference-changes?cursor=" + cursor, {
          method: "GET", cache: "no-store", credentials: "omit",
          headers: { Accept: "application/json", Authorization: "Bearer " + token }
        });
        const body = await response.json();
        if (!response.ok || body?.ok !== true) throw new Error("reference_changes_unavailable");
        const current = getSession();
        if (!current || current.offline || current.user?.user_id + ":" + current.user?.role !== identity) {
          throw new Error("reference_session_changed");
        }
        const next = Number(body.next_cursor);
        if (!Number.isSafeInteger(next) || next < cursor || (body.has_more && next <= cursor)) {
          throw new Error("invalid_reference_cursor");
        }
        const records = body.records || {};
        for (const [table, rows] of Object.entries(records)) {
          if (!ALLOWED.has(table) || !Array.isArray(rows) || rows.some(row =>
            !Number.isSafeInteger(row?._server_revision) || row._server_revision < 1)) {
            throw new Error("invalid_reference_records");
          }
        }
        const result = await storage.putEntities(records, { preservePending: true, newerRevisionOnly: true });
        written += result.written;
        if (result.pendingSkipped) return { ok: true, written, cursor, pending: true };
        // Le curseur avance uniquement après validation de la transaction IndexedDB.
        await storage.putMeta(key, next);
        cursor = next;
        if (!body.has_more) return { ok: true, written, cursor };
      }
      return { ok: true, written, cursor, has_more: true };
    }
    function sync() {
      if (!running) running = run().finally(() => { running = null; });
      return running;
    }
    return Object.freeze({ sync });
  }

  if (typeof module === "object" && module.exports) module.exports = { create };
  if (typeof window === "undefined") return;
  window.LugdurumReferenceSyncV3 = Object.freeze({ create });
  const config = window.LugdurumV3Config;
  if (config?.environment !== "development" ||
      config.apiBaseUrl !== "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev") return;
  let syncer;
  let lastAttempt = 0;
  async function refresh() {
    const auth = window.LugdurumV3Auth;
    if (!navigator.onLine || !auth?.getSession?.() || auth.getSession().offline ||
        !window.LugdurumStorageV3?.create) return;
    if (Date.now() - lastAttempt < 15000) return;
    lastAttempt = Date.now();
    try {
      if (!syncer) syncer = create({
        storage: window.LugdurumStorageV3.create(), fetch: window.fetch.bind(window),
        getSession: () => auth.getSession(), getAccessToken: () => auth.getAccessToken(),
        baseUrl: config.apiBaseUrl
      });
      const result = await syncer.sync();
      if (result.written) window.dispatchEvent(new CustomEvent("lugdurum-v3-references-changed", { detail: result }));
    } catch { /* Une erreur de lecture ne bloque pas la vente ni les opérations en attente. */ }
  }
  window.addEventListener("lugdurum-v3-auth-change", () => { void refresh(); });
  window.addEventListener("online", () => { void refresh(); });
  window.addEventListener("focus", () => { void refresh(); });
  window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 60000);
  void refresh();
})();
