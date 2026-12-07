(() => {
  "use strict";

  const API_ORIGIN = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
  const byId = (id) => document.getElementById(id);
  const auth = () => window.LugdurumV3Auth || null;
  const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const count = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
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

  const renderSummary = (summary) => {
    byId("v3DashboardRevenue").textContent = money.format(Number(summary.ca_total_ttc) || 0);
    byId("v3DashboardExpenses").textContent = money.format(Number(summary.frais_total_ttc) || 0);
    byId("v3DashboardTickets").textContent = count.format(Number(summary.tickets) || 0);
    byId("v3DashboardFeeCount").textContent = count.format(Number(summary.frais_count) || 0);
    byId("v3DashboardProducts").textContent = count.format(Number(summary.product_references) || 0);
    byId("v3DashboardStockMissions").textContent = count.format(Number(summary.missions_stock_count) || 0);
    byId("v3DashboardPrepared").textContent = count.format(Number(summary.stock_prepare) || 0);
    byId("v3DashboardClosedDays").textContent = count.format(Number(summary.journees_cloturees) || 0);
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
      showStatus(status, "Cette vue annuelle est réservée au compte administrateur de préproduction.", true);
      return;
    }

    const year = String(byId("v3DashboardYear").value || "").trim();
    if (!/^\d{4}$/.test(year) || Number(year) < 2000 || Number(year) > 2100) {
      content.hidden = false;
      metrics.hidden = true;
      showStatus(status, "Choisis une année comprise entre 2000 et 2100.", true);
      return;
    }

    const requestId = ++activeRequest;
    content.hidden = false;
    metrics.hidden = true;
    clearMetrics();
    byId("v3DashboardRefresh").disabled = true;
    showStatus(status, "Lecture des agrégats dans D1…");
    try {
      const token = await auth().getAccessToken();
      const response = await fetch(API_ORIGIN + "/api/v3/dashboard-summary?year=" + encodeURIComponent(year), {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: { accept: "application/json", authorization: "Bearer " + token }
      });
      let payload = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (requestId !== activeRequest) return;
      if (response.status === 403 && payload?.error === "admin_required") {
        content.hidden = true;
        showStatus(status, "Cette vue annuelle est réservée au compte administrateur de préproduction.", true);
        return;
      }
      if (!response.ok || payload?.ok !== true || Number(payload.year) !== Number(year) ||
          !payload.summary || typeof payload.summary !== "object") {
        content.hidden = true;
        showStatus(status, "Les agrégats V3 sont indisponibles. Réessaie après avoir vérifié la connexion.", true);
        return;
      }
      renderSummary(payload.summary);
      metrics.hidden = false;
      showStatus(status, "Données D1 · année métier " + year + ". Les tickets et lignes individuels ne sont pas chargés.");
    } catch {
      if (requestId !== activeRequest) return;
      content.hidden = true;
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
