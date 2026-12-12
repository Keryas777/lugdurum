(() => {
  "use strict";

  const API_ORIGIN = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
  const byId = (id) => document.getElementById(id);
  const auth = () => window.LugdurumV3Auth || null;
  const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const count = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
  const months = Array.from({ length: 12 }, (_, index) =>
    new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, index, 1))));
  let activeRequest = 0;

  const DASHBOARD_CACHE_PREFIX = "v3:dashboard-cache:v2:";

  const getDashboardStorage = () => {
    const storageApi = window.LugdurumStorageV3;
    if (!storageApi || typeof storageApi.create !== "function") return null;
    try { return storageApi.create(); } catch { return null; }
  };

  const dashboardCacheKey = (userId, year) =>
    DASHBOARD_CACHE_PREFIX + encodeURIComponent(String(userId || "")) + ":" + String(year || "");

  const isDashboardSnapshot = (snapshot, userId, year) => Boolean(
    snapshot &&
    snapshot.user_id === String(userId) &&
    String(snapshot.year) === String(year) &&
    Number.isFinite(Date.parse(String(snapshot.cached_at || ""))) &&
    snapshot.summary && typeof snapshot.summary === "object" && !Array.isArray(snapshot.summary) &&
    snapshot.summary.ca_par_canal_cents && typeof snapshot.summary.ca_par_canal_cents === "object" &&
    snapshot.summary.commandes_par_canal && typeof snapshot.summary.commandes_par_canal === "object" &&
    snapshot.details && typeof snapshot.details === "object" &&
    Array.isArray(snapshot.details.monthly) &&
    snapshot.details.monthly.every((item) => Number.isFinite(Number(item?.total_revenue_cents))) &&
    Array.isArray(snapshot.details.days) &&
    Array.isArray(snapshot.details.products)
  );

  const readDashboardSnapshot = async (userId, year) => {
    const storage = getDashboardStorage();
    if (!storage || typeof storage.get !== "function") return null;
    try {
      const row = await storage.get("sync_meta", dashboardCacheKey(userId, year));
      const snapshot = row?.value;
      return isDashboardSnapshot(snapshot, userId, year) ? snapshot : null;
    } catch { return null; }
  };

  const writeDashboardSnapshot = async (userId, year, summary, details) => {
    const storage = getDashboardStorage();
    if (!storage || typeof storage.putMeta !== "function") return;
    const safeUserId = String(userId || "").trim();
    const safeYear = String(year || "").trim();
    if (!safeUserId || !/^\d{4}$/.test(safeYear) || !summary || typeof summary !== "object" ||
        !details || !Array.isArray(details.monthly) || !Array.isArray(details.days) ||
        !Array.isArray(details.products)) return;
    const key = dashboardCacheKey(safeUserId, safeYear);
    const snapshot = {
      user_id: safeUserId,
      year: Number(safeYear),
      cached_at: new Date().toISOString(),
      summary,
      details
    };
    await storage.putMeta(key, snapshot);

    if (typeof storage.getAll !== "function" || typeof storage.deleteMeta !== "function") return;
    try {
      const userPrefix = DASHBOARD_CACHE_PREFIX + encodeURIComponent(safeUserId) + ":";
      const savedRows = (await storage.getAll("sync_meta"))
        .filter((row) => String(row?.key || "").startsWith(userPrefix))
        .sort((a, b) => Date.parse(String(b?.value?.cached_at || "")) - Date.parse(String(a?.value?.cached_at || "")));
      await Promise.all(savedRows.slice(5).map((row) => storage.deleteMeta(row.key)));
    } catch { /* Cache pruning is best effort; the current aggregate is already saved. */ }
  };

  const formatDashboardCacheTime = (cachedAt) => {
    const timestamp = Date.parse(String(cachedAt || ""));
    return Number.isFinite(timestamp)
      ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" }).format(timestamp)
      : "date inconnue";
  };


  const showStatus = (element, message, isError = false) => {
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("isError", isError);
    element.setAttribute("role", isError ? "alert" : "status");
  };

  const clearMetrics = () => {
    for (const id of ["v3DashboardRevenue", "v3DashboardExpenses", "v3DashboardTickets",
      "v3DashboardFeeCount", "v3DashboardProducts", "v3DashboardStockMissions",
      "v3DashboardPrepared", "v3DashboardClosedDays"]) {
      const element = byId(id);
      if (element) element.textContent = "—";
    }
    for (const id of ["v3DashboardMarketRevenue", "v3DashboardCavisteRevenue", "v3DashboardWixRevenue",
      "v3DashboardMarketOrders", "v3DashboardCavisteOrders", "v3DashboardWixOrders"]) {
      const element = byId(id);
      if (element) element.textContent = "";
    }
    const wixStatus = byId("v3DashboardWixStatus");
    if (wixStatus) {
      wixStatus.hidden = true;
      wixStatus.textContent = "";
    }
  };

  const clearDetails = () => {
    for (const id of ["v3DashboardMonths", "v3DashboardProductRows", "v3DashboardDayRows"]) {
      const element = byId(id);
      if (element) element.replaceChildren();
    }
    for (const id of ["v3DashboardMonthlySection", "v3DashboardProductsSection", "v3DashboardDaysSection"]) {
      const element = byId(id);
      if (element) element.hidden = true;
    }
  };

  const renderSummary = (summary) => {
    byId("v3DashboardRevenue").textContent = money.format((Number(summary.ca_total_ttc) || 0));
    byId("v3DashboardExpenses").textContent = money.format((Number(summary.frais_total_ttc) || 0));
    byId("v3DashboardTickets").textContent = count.format(Number(summary.tickets) || 0);
    byId("v3DashboardFeeCount").textContent = count.format(Number(summary.frais_count) || 0);
    byId("v3DashboardProducts").textContent = count.format(Number(summary.product_references) || 0);
    byId("v3DashboardStockMissions").textContent = count.format(Number(summary.missions_stock_count) || 0);
    byId("v3DashboardPrepared").textContent = count.format(Number(summary.stock_prepare) || 0);
    byId("v3DashboardClosedDays").textContent = count.format(Number(summary.journees_cloturees) || 0);
    const channelRevenue = summary.ca_par_canal_cents || {};
    const channelOrders = summary.commandes_par_canal || {};
    byId("v3DashboardMarketRevenue").textContent = money.format((Number(channelRevenue.MARCHES) || 0) / 100);
    byId("v3DashboardCavisteRevenue").textContent = money.format((Number(channelRevenue.CAVISTES) || 0) / 100);
    byId("v3DashboardWixRevenue").textContent = summary.wix_available === false
      ? "Indisponible"
      : money.format((Number(channelRevenue.WIX) || 0) / 100);
    byId("v3DashboardMarketOrders").textContent = count.format(Number(channelOrders.MARCHES) || 0) + " ticket(s)";
    byId("v3DashboardCavisteOrders").textContent = count.format(Number(channelOrders.CAVISTES) || 0) + " commande(s)";
    byId("v3DashboardWixOrders").textContent = summary.wix_available === false
      ? "Aucun chiffre internet inclus dans le total"
      : count.format(Number(channelOrders.WIX) || 0) + " commande(s)";
    const wixStatus = byId("v3DashboardWixStatus");
    if (wixStatus) {
      const unavailable = summary.wix_available === false;
      wixStatus.hidden = !unavailable;
      wixStatus.textContent = summary.wix_status === "schema_missing"
        ? "Le canal internet n’est pas disponible dans le schéma D1 courant; les autres canaux restent affichés."
        : unavailable
          ? "La lecture du canal internet est indisponible; les autres canaux restent affichés."
          : "";
    }
  };

  const appendRow = (body, values, attributes = {}) => {
    const row = document.createElement("tr");
    for (const [name, value] of Object.entries(attributes)) row.dataset[name] = String(value);
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = String(value);
      row.append(cell);
    }
    body.append(row);
  };

  const renderDetails = (details) => {
    clearDetails();
    const monthlyBody = byId("v3DashboardMonths");
    const productBody = byId("v3DashboardProductRows");
    const dayBody = byId("v3DashboardDayRows");
    for (const item of details.monthly) {
      const month = Number(item.month);
      if (month < 1 || month > 12) continue;
      appendRow(monthlyBody, [
        months[month - 1],
        money.format((Number(item.revenue_cents) || 0) / 100),
        money.format((Number(item.cavistes_revenue_cents) || 0) / 100),
        money.format((Number(item.wix_revenue_cents) || 0) / 100),
        money.format((Number(item.total_revenue_cents) || 0) / 100),
        money.format((Number(item.expenses_cents) || 0) / 100)
      ], { month });
    }
    for (const item of details.products) {
      appendRow(productBody, [
        item.parfum_nom || item.sku_id || "Produit",
        Number(item.format_cl) ? Number(item.format_cl) + " cL" : "—",
        count.format(Number(item.quantite) || 0)
      ], { sku: item.sku_id });
    }
    for (const item of details.days) {
      appendRow(dayBody, [
        item.event_name || "Sans évènement",
        [item.date, item.jour_label].filter(Boolean).join(" · "),
        money.format((Number(item.revenue_cents) || 0) / 100),
        count.format(Number(item.ticket_count) || 0),
        money.format((Number(item.expenses_cents) || 0) / 100)
      ], { journee: item.journee_id });
    }
    byId("v3DashboardMonthlySection").hidden = false;
    byId("v3DashboardProductsSection").hidden = false;
    byId("v3DashboardDaysSection").hidden = false;
  };

  const renderCachedDashboard = (snapshot, message) => {
    byId("v3DashboardContent").hidden = false;
    byId("v3DashboardMetrics").hidden = false;
    renderSummary(snapshot.summary);
    renderDetails(snapshot.details);
    showStatus(byId("v3DashboardStatus"), message);
  };

  const loadSummary = async () => {
    const session = auth()?.getSession?.();
    if (!auth()?.isAuthenticated?.() || !session) return;
    const content = byId("v3DashboardContent");
    const metrics = byId("v3DashboardMetrics");
    const status = byId("v3DashboardStatus");
    const outsideStatus = byId("v3DashboardOutsideStatus");
    outsideStatus.hidden = true;

    if (session.user.role !== "admin") {
      content.hidden = true;
      clearMetrics();
      clearDetails();
      showStatus(status, "Cette vue annuelle est réservée au compte administrateur de préproduction.", true);
      return;
    }

    const year = String(byId("v3DashboardYear").value || "").trim();
    if (!/^\d{4}$/.test(year) || Number(year) < 2000 || Number(year) > 2100) {
      content.hidden = false;
      metrics.hidden = true;
      clearDetails();
      showStatus(status, "Choisis une année comprise entre 2000 et 2100.", true);
      return;
    }

    const requestId = ++activeRequest;
    content.hidden = false;
    metrics.hidden = true;
    clearMetrics();
    clearDetails();
    byId("v3DashboardRefresh").disabled = true;
    const cached = await readDashboardSnapshot(session.user.user_id, year);
    if (requestId !== activeRequest) return;
    if (session.offline || navigator.onLine === false) {
      if (cached) {
        renderCachedDashboard(cached, "Cache IndexedDB · dernière actualisation " + formatDashboardCacheTime(cached.cached_at) + ". Les agrégats peuvent être périmés.");
      } else {
        metrics.hidden = true;
        clearMetrics();
        clearDetails();
        showStatus(status, "Aucun agrégat annuel n’est en cache sur cet appareil. Reconnecte-toi pour charger cette année.", true);
      }
      byId("v3DashboardRefresh").disabled = false;
      return;
    }
    showStatus(status, "Lecture des agrégats dans D1…");
    try {
      const token = await auth().getAccessToken();
      const options = {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: { accept: "application/json", authorization: "Bearer " + token }
      };
      const [summaryResponse, detailsResponse] = await Promise.all([
        fetch(API_ORIGIN + "/api/v3/dashboard-summary?year=" + encodeURIComponent(year), options),
        fetch(API_ORIGIN + "/api/v3/dashboard-details?year=" + encodeURIComponent(year), options)
      ]);
      let summaryPayload = null;
      let detailsPayload = null;
      try { summaryPayload = await summaryResponse.json(); } catch { summaryPayload = null; }
      try { detailsPayload = await detailsResponse.json(); } catch { detailsPayload = null; }
      if (requestId !== activeRequest) return;
      if (summaryResponse.status === 403 && summaryPayload?.error === "admin_required") {
        content.hidden = true;
        clearDetails();
        showStatus(status, "Cette vue annuelle est réservée au compte administrateur de préproduction.", true);
        return;
      }
      if (!summaryResponse.ok || summaryPayload?.ok !== true ||
          Number(summaryPayload.year) !== Number(year) ||
          !summaryPayload.summary || typeof summaryPayload.summary !== "object" ||
          !summaryPayload.summary.ca_par_canal_cents || typeof summaryPayload.summary.ca_par_canal_cents !== "object" ||
          !summaryPayload.summary.commandes_par_canal || typeof summaryPayload.summary.commandes_par_canal !== "object") {
        content.hidden = true;
        clearDetails();
        showStatus(status, "Les agrégats V3 sont indisponibles. Réessaie après avoir vérifié la connexion.", true);
        return;
      }
      renderSummary(summaryPayload.summary);
      metrics.hidden = false;
      if (detailsResponse.ok && detailsPayload?.ok === true &&
          Number(detailsPayload.year) === Number(year) &&
          detailsPayload.details && Array.isArray(detailsPayload.details.monthly) &&
          detailsPayload.details.monthly.every((item) => Number.isFinite(Number(item?.total_revenue_cents))) &&
          Array.isArray(detailsPayload.details.days) && Array.isArray(detailsPayload.details.products)) {
        renderDetails(detailsPayload.details);
        try {
          await writeDashboardSnapshot(session.user.user_id, year, summaryPayload.summary, detailsPayload.details);
        } catch { /* Dashboard D1 stays available if local cache storage is unavailable. */ }
        if (requestId !== activeRequest) return;
        showStatus(status, "Données D1 · année métier " + year + ". Les lignes affichées sont agrégées; aucun ticket individuel n’est chargé.");
      } else {
        clearDetails();
        showStatus(status, "Résumé annuel disponible; les détails statistiques ne répondent pas. Réessaie après avoir vérifié la connexion.", true);
      }
    } catch {
      if (requestId !== activeRequest) return;
      if (cached) {
        renderCachedDashboard(cached, "Worker inaccessible · cache IndexedDB actualisé le " + formatDashboardCacheTime(cached.cached_at) + ".");
      } else {
        content.hidden = true;
        clearDetails();
        showStatus(status, "Worker inaccessible et aucun agrégat local disponible. Vérifie la connexion puis réessaie.", true);
      }
    } finally {
      if (requestId === activeRequest) byId("v3DashboardRefresh").disabled = false;
    }
  };

  const init = () => {
    const outsideStatus = byId("v3DashboardOutsideStatus");
    const yearInput = byId("v3DashboardYear");
    if (!auth()) {
      outsideStatus.hidden = false;
      showStatus(outsideStatus, "Ouvre cette page sur localhost avec backend=v3 pour accéder à la préproduction.");
      return;
    }

    const currentYear = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Paris",
      year: "numeric"
    }).format(new Date());
    yearInput.value = currentYear;
    outsideStatus.hidden = true;
    byId("v3DashboardYearForm").addEventListener("submit", (event) => {
      event.preventDefault();
      void loadSummary();
    });
    window.addEventListener("lugdurum-v3-auth-change", (event) => {
      if (!event.detail?.authenticated) {
        activeRequest += 1;
        byId("v3DashboardContent").hidden = true;
        clearMetrics();
        clearDetails();
        showStatus(byId("v3DashboardStatus"), "Session fermée. Les données ont été effacées de la page.");
        return;
      }
      void loadSummary();
    });
    if (auth().isAuthenticated()) void loadSummary();
    else showStatus(byId("v3DashboardOutsideStatus"), "Connecte-toi avec le compte administrateur de préproduction.");
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
