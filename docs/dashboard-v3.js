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
        count.format(Number(item.ticket_count) || 0),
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
          !summaryPayload.summary || typeof summaryPayload.summary !== "object") {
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
          Array.isArray(detailsPayload.details.days) && Array.isArray(detailsPayload.details.products)) {
        renderDetails(detailsPayload.details);
        showStatus(status, "Données D1 · année métier " + year + ". Les lignes affichées sont agrégées; aucun ticket individuel n’est chargé.");
      } else {
        clearDetails();
        showStatus(status, "Résumé annuel disponible; les détails statistiques ne répondent pas. Réessaie après avoir vérifié la connexion.", true);
      }
    } catch {
      if (requestId !== activeRequest) return;
      content.hidden = true;
      clearDetails();
      showStatus(status, "Worker inaccessible. Vérifie la connexion puis réessaie.", true);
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
