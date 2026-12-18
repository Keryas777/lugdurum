const { test, expect } = require("@playwright/test");

test("l’accueil de préproduction est neutre et ne charge que des ressources locales", async ({ page }) => {
  const externalRequests = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://127.0.0.1:4174/")) externalRequests.push(request.url());
  });
  await page.goto("/index.html");
  await expect(page.getByRole("heading", { name: "Parcours V3" })).toBeVisible();
  const modules = page.getByRole("navigation", { name: "Modules V3" });
  await expect(modules.getByRole("link")).toHaveCount(15);
  await expect(modules.getByRole("link", { name: "Administration des données" })).toHaveAttribute("href", "./admin-data-v3.html?backend=v3");
  expect(externalRequests).toEqual([]);
});

test("l’administration distingue l’évènement de la mission de stock dans la navigation des relations", async ({ page }) => {
  await page.addInitScript(() => {
    const apiOrigin = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
    const originalFetch = window.fetch.bind(window);
    window.__adminQueries = [];
    window.fetch = async (input, init = {}) => {
      const requestUrl = typeof input === "string" || input instanceof URL ? String(input) : input.url;
      const url = new URL(requestUrl, location.href);
      if (url.origin !== apiOrigin || !url.pathname.startsWith("/api/v3/admin/data/")) return originalFetch(input, init);
      const table = url.searchParams.get("table") || "";
      window.__adminQueries.push({ path: url.pathname, table, q: url.searchParams.get("q") || "" });
      const json = (body, status = 200) => new Response(JSON.stringify(body), {
        status, headers: { "content-type": "application/json" }
      });
      if (url.pathname.endsWith("/tables")) return json({ ok: true, tables: [
        { name: "journees_vente", count: 1, key_field: "journee_id", editable_fields: 0, available: true },
        { name: "missions_vente", count: 1, key_field: "mission_id", editable_fields: 0, available: true },
        { name: "missions_stock", count: 1, key_field: "mission_id", editable_fields: 0, available: true },
        { name: "admin_data_audit", count: 0, key_field: "change_id", editable_fields: 0, available: true }
      ] });
      if (url.pathname.endsWith("/audit")) return json({ ok: true, rows: [], total: 0, limit: 50, offset: 0 });
      if (url.pathname.endsWith("/record")) {
        const records = {
          journees_vente: { journee_id: "DAY_SYNTH", mission_id: "EVT_SYNTH", stock_mission_id: "STOCK_SYNTH", date: "2026-12-01" },
          missions_vente: { mission_id: "EVT_SYNTH", inscription_id: "INS_SYNTH", nom: "Évènement synthétique" },
          missions_stock: { mission_id: "STOCK_SYNTH", nom: "Stock synthétique" }
        };
        return json({ ok: true, table, id: url.searchParams.get("id"), record: records[table] || {},
          editable_fields: [], revision: null });
      }
      if (url.pathname.endsWith("/records")) {
        const rows = table === "journees_vente"
          ? [{ journee_id: "DAY_SYNTH", mission_id: "EVT_SYNTH", stock_mission_id: "STOCK_SYNTH", date: "2026-12-01" }]
          : table === "missions_vente"
            ? [{ mission_id: "EVT_SYNTH", nom: "Évènement synthétique" }]
            : table === "missions_stock"
              ? [{ mission_id: "STOCK_SYNTH", nom: "Stock synthétique" }]
              : [];
        return json({ ok: true, table, columns: rows.length ? Object.keys(rows[0]) : [], rows,
          total: rows.length, limit: 50, offset: 0, editable_fields: [] });
      }
      return json({ ok: false, error: "route_not_found" }, 404);
    };
  });
  await page.route("**/lugdurum-v3-preprod-host.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;"
  }));
  await page.route("**/lugdurum-v3-auth.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getAccessToken: () => 'synthetic.jwt.token', getSession: () => ({ user: { user_id: 'ADMIN_SYNTH', nom: 'Admin synthétique', role: 'admin' }, offline: false }), logout: async () => {} };"
  }));
  await page.goto("/admin-data-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Administration des données" })).toBeVisible();
  await page.locator("#adminTableSelect").selectOption("journees_vente");
  await expect(page.locator("#adminTableBody")).toContainText("DAY_SYNTH");
  await page.getByRole("button", { name: "Ouvrir" }).first().click();
  await expect(page.locator("#adminRecordTitle")).toHaveText("journees_vente · DAY_SYNTH");
  await expect(page.locator("#adminRecordPanel")).toBeVisible();

  const eventLink = page.getByRole("button", { name: "mission_id → missions_vente · EVT_SYNTH" });
  const stockLink = page.getByRole("button", { name: "stock_mission_id → missions_stock · STOCK_SYNTH" });
  await expect(eventLink).toBeVisible();
  await expect(stockLink).toBeVisible();
  await expect(page.getByRole("button", { name: "journee_id → journees_vente · DAY_SYNTH" })).toHaveCount(0);
  await eventLink.click();
  await expect.poll(() => page.evaluate(() => window.__adminQueries.some((call) =>
    call.path.endsWith("/records") && call.table === "missions_vente" && call.q === "EVT_SYNTH"))).toBe(true);

  await page.locator("#adminCloseRecord").click();
  await page.locator("#adminTableSelect").selectOption("journees_vente");
  await page.getByRole("button", { name: "Ouvrir" }).first().click();
  const dayStockLink = page.getByRole("button", { name: "stock_mission_id → missions_stock · STOCK_SYNTH" });
  await expect(dayStockLink).toBeVisible();
  await dayStockLink.click();
  await expect.poll(() => page.evaluate(() => window.__adminQueries.some((call) =>
    call.path.endsWith("/records") && call.table === "missions_stock" && call.q === "STOCK_SYNTH"))).toBe(true);
  await expect(page.locator("#adminTableBody")).toContainText("STOCK_SYNTH");
  await page.getByRole("button", { name: "Ouvrir" }).first().click();
  await expect(page.getByRole("button", { name: "mission_id → journees_vente · STOCK_SYNTH" })).toBeVisible();
  await expect(page.getByRole("button", { name: "mission_id → missions_vente · STOCK_SYNTH" })).toHaveCount(0);
});

test("la shell V3 s’installe et recharge les modules hors ligne sans servir l’API du cache", async ({ page, context }) => {
  await page.goto("/dashboard-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Dashboard V3" })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration("./");
    return Boolean(registration?.active);
  })).toBe(true);

  const cachedRequests = await page.evaluate(async () => {
    const keys = await caches.keys();
    const name = keys.find(key => key === "lugdurum-v3-preprod-shell-v5");
    if (!name) return [];
    const cache = await caches.open(name);
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(cachedRequests).toContain("/vente-rapide-v3.html");
  expect(cachedRequests.some((url) => url.includes("/api/"))).toBe(false);

  await context.setOffline(true);
  await page.goto("/vente-rapide-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Vente rapide V3" })).toBeVisible();
});

test("l'historique Wix est interrogé par API, filtré par année et paginé sur mobile", async ({ page }) => {
  await page.addInitScript(() => { window.__wixCalls = []; });
  await page.route("**/lugdurum-v3-preprod-host.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;"
  }));
  await page.route("**/lugdurum-v3-auth.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getSession: () => ({ user: { user_id: 'ADMIN_SYNTH', nom: 'Admin synthétique', role: 'admin' }, offline: false }), logout: async () => {} };"
  }));
  await page.route("**/lugdurum-api.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `window.LugdurumAPI = {
      getWixSalesSummary: async (params = {}) => {
        window.__wixCalls.push({ method: 'summary', params });
        return { ok: true, months: [{ month: '2026-12' }, { month: '2025-11' }], summary: {
          order_count: 2, net_paid_cents: 12500, item_quantity: 3,
          unmapped_line_count: 1,
          customer_shipping_cents: 500, customer_shipping_orders: 1,
          boxtal_shipping_cost_cents: 350, boxtal_shipping_orders: 1
        }, products: [{ sku_id: 'VB_20', parfum_code: 'VB', parfum_nom: 'Vanille bleue', format_cl: '20', quantite: 1, ca_cents: 12500, commandes: 1 }] };
      },
      getWixSalesOrders: async (params = {}) => {
        window.__wixCalls.push({ method: 'orders', params });
        return { ok: true, orders: [{ wix_order_id: 'SYNTH_WIX_1', numero_commande: 'SYNTH-1',
          date_commande: '2026-12-01T10:00:00Z', statut_commande: 'FULFILLED', statut_paiement: 'PAID',
          statut_livraison: 'FULFILLED', montant_net_cents: 12500, montant_total_cents: 13000,
          montant_produits_cents: 12000, remise_cents: 500, tva_cents: 0,
          montant_regle_cents: 13000, montant_rembourse_cents: 500, port_client_cents: 500,
          cout_boxtal_cents: 350, moyen_reglement: 'Carte', client: { prenom: 'Client', nom: 'Synthétique', ville: 'Test' },
          lignes: [{ product_name: 'Vanille bleue', product_options: 'Vanille noire · 20 cL', sku: 'VB_20',
            quantity: 1, line_total_cents: 12500, mapping_status: 'review' }] }],
          page: { has_more: true } };
      },
      getWixProductDetails: async (params = {}) => {
        window.__wixCalls.push({ method: 'product', params });
        return { ok: true, product: { parfum_nom: 'Vanille bleue' },
          summary: { quantite: 1, ca_cents: 12500, commandes: 1 },
          rows: [{ numero_commande: 'SYNTH-1', wix_order_id: 'SYNTH_WIX_1', date_commande: '2026-12-01T10:00:00Z',
            statut_paiement: 'PAID', quantite: 1, montant_ligne_cents: 12500 }] };
      },
      getWixSyncDiagnostics: async () => ({ ok: true, environment: 'development', schema_ready: true,
        gates: { sync: false, csv_import: false, webhook: false, webhook_process: false },
        sync: { last_success_at: '2026-12-12T10:00:00Z', orders_seen: 41, pages_completed: 3, last_error_code: '' },
        webhook_inbox: { pending: 2, processing: 0, retry: 1, rejected: 0 },
        imports: { state: 'pending', received_batches: 1, batch_count: 2, source_row_count: 12 },
        orders: { order_count: 0, lines_to_review: 0 } })
    };`
  }));
  await page.goto("/ventes-site-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Ventes du site" })).toBeVisible();
  await expect(page.locator("#v3WebsiteSalesApp")).toBeVisible();
  await expect(page.locator("#v3WebsiteSalesRevenue")).toHaveText("125,00 €");
  await expect(page.locator("#v3WebsiteSalesUnmapped")).toHaveText("1");
  await expect(page.locator("#v3WixDiagnosticsStatus")).toContainText("Diagnostic actualisé");
  await expect(page.locator("#v3WixSyncState")).toContainText("41 commande(s)");
  await expect(page.locator("#v3WixWebhookState")).toContainText("2 en attente");
  await expect(page.locator("#v3WixImportState")).toContainText("1/2 lot(s)");
  await expect(page.locator("#v3WixGateState")).toContainText("tous les gates restent fermés");
  await expect(page.getByText("SYNTH-1")).toBeVisible();
  const order = page.locator(".v3WebsiteSalesOrder");
  await expect(order).toContainText("Référence à rapprocher");
  await expect(order).toContainText("Remise");
  await expect(order).toContainText("Montant remboursé");
  await expect(order).toContainText("Statut de livraison");
  await expect(order).toContainText("Vanille noire · 20 cL");
  await page.locator(".v3WebsiteSalesProduct").click();
  await expect(page.getByRole("dialog", { name: /Vanille bleue/ })).toBeVisible();
  await expect(page.locator("#v3WebsiteSalesProductDialogSummary")).toContainText("1 unité(s)");
  await expect.poll(() => page.evaluate(() => window.__wixCalls.some((call) => call.method === 'product' && call.params.sku === 'VB_20'))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.locator("#v3WebsiteSalesPeriod").selectOption("2026");
  await expect.poll(() => page.evaluate(() => window.__wixCalls.some((call) => call.method === 'summary' && call.params.year === '2026'))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__wixCalls.some((call) => call.method === 'orders' && call.params.year === '2026' && call.params.offset === 0))).toBe(true);
  await page.locator("#v3WebsiteSalesMore").click();
  await expect.poll(() => page.evaluate(() => window.__wixCalls.some((call) => call.method === 'orders' && call.params.year === '2026' && call.params.offset === 1))).toBe(true);
});

test("l'historique des commandes ne se charge pas pour un compte vendeur", async ({ page }) => {
  await page.route("**/lugdurum-v3-preprod-host.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;"
  }));
  await page.route("**/lugdurum-v3-auth.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getSession: () => ({ user: { user_id: 'VENDEUR_SYNTH', role: 'vendeur' }, offline: false }), logout: async () => {} };"
  }));
  await page.route("**/lugdurum-api.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: "window.LugdurumAPI = { getWixSalesSummary: async () => { throw new Error('appel interdit'); } };"
  }));
  await page.goto("/ventes-site-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Compte administrateur requis" })).toBeVisible();
  await expect(page.locator("#v3WebsiteSalesApp")).toBeHidden();
});

test("les statistiques produits agrègent les canaux et ouvrent un détail paginé sans historique brut", async ({ page }) => {
  await page.addInitScript(() => {
    const apiOrigin = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
    const originalFetch = window.fetch.bind(window);
    window.__productQueries = [];
    window.__lastProductDetailQuery = null;
    window.fetch = async (input, init) => {
      const requestUrl = typeof input === "string" || input instanceof URL ? String(input) : input.url;
      const url = new URL(requestUrl, location.href);
      if (url.origin !== apiOrigin || !url.pathname.startsWith("/api/v3/product-stats")) return originalFetch(input, init);
      const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      if (url.pathname === "/api/v3/product-stats/details") {
        window.__lastProductDetailQuery = Object.fromEntries(url.searchParams.entries());
        const offset = Number(url.searchParams.get("offset") || 0);
        const rows = [
          { date: "2026-04-02", channel: "WIX", event_id: "", event_name: "Ventes internet", quantite: 1, ca_cents: 1200 },
          { date: "2026-03-10", channel: "CAVISTES", event_id: "", event_name: "Commandes professionnelles", quantite: 3, ca_cents: 4500 },
          { date: "2026-01-02", channel: "MARCHES", event_id: "EVT-SYNTH", event_name: "Marché synthétique", quantite: 3, ca_cents: 2750 }
        ];
        return json({ ok: true, source: "d1_aggregate", product: { sku_id: "VB_20", format_cl: "20" },
          summary: { groupes: 3, quantite: 7, ca_cents: 8450 }, rows: rows.slice(offset, offset + 2),
          page: { limit: 2, offset, has_more: offset === 0, next_offset: offset === 0 ? 2 : null }, wix_available: true });
      }
      const channel = url.searchParams.get("channel") || "ALL";
      window.__productQueries.push(Object.fromEntries(url.searchParams.entries()));
      const quantity = channel === "WIX" ? 1 : 7;
      const revenue = channel === "WIX" ? 1200 : 8450;
      return json({ ok: true, source: "d1_aggregate", period: { from: null, to: null, year: null },
        wix_available: true, years: [],
        summary: { quantite: quantity, ca_cents: revenue, reference_count: 1, products_truncated: false,
          formats: [{ format_cl: "20", quantite: quantity, ca_cents: revenue }] },
        products: [{ sku_id: "VB_20", parfum_code: "VB", parfum_nom: "Vanille bleue", format_cl: "20", quantite: quantity, ca_cents: revenue }] });
    };
  });
  await page.route("**/lugdurum-v3-preprod-host.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;"
  }));
  await page.route("**/lugdurum-v3-auth.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getAccessToken: async () => 'synthetic.jwt.token', getSession: () => ({ user: { user_id: 'ADMIN_SYNTH', nom: 'Admin synthétique', role: 'admin' }, offline: false }) };"
  }));
  await page.goto("/stats-produits-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Stats produits" })).toBeVisible();
  await expect(page.locator("#productTotalRevenue")).toHaveText("84,50 €");
  await expect(page.locator("#productRows .productVisualRow")).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType("resource").some((entry) => entry.name.includes("/api/v3/core-data")))).toBe(false);
  await expect(page.locator("#productRefresh")).toBeEnabled();

  const wixFilter = page.locator("[data-channel='WIX']");
  await wixFilter.click();
  await expect(wixFilter).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => window.__productQueries.some((query) => query.channel === "WIX"))).toBe(true);
  await expect(page.locator("#productTotalRevenue")).toHaveText("12,00 €");
  await page.locator("[data-channel='ALL']").click();
  await expect(page.locator("#productTotalRevenue")).toHaveText("84,50 €");
  await page.locator("#productRows .productVisualRow").click();
  const dialog = page.getByRole("dialog", { name: /Vanille bleue/ });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Cavistes");
  await expect(dialog).toContainText("84,50 €");
  await expect(page.locator("#productDetailsMore")).toBeVisible();
  await page.locator("#productDetailsMore").click();
  await expect(dialog).toContainText("Marché synthétique");
  await expect.poll(() => page.evaluate(() => window.__lastProductDetailQuery?.sku === "VB_20" && window.__lastProductDetailQuery?.offset === "2")).toBe(true);
});

test("une indisponibilité du Worker affiche un état fini dans les statistiques produits", async ({ page }) => {
  await page.route("**/lugdurum-v3-preprod-host.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;"
  }));
  await page.route("**/lugdurum-v3-auth.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getAccessToken: async () => 'synthetic.jwt.token', getSession: () => ({ user: { user_id: 'ADMIN_SYNTH', role: 'admin' }, offline: false }) };"
  }));
  await page.route("https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/api/v3/product-stats**", (route) => route.fulfill({
    status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: "product_stats_unavailable" })
  }));
  await page.goto("/stats-produits-v3.html?backend=v3");
  await expect(page.locator("#productStatsNotice")).toContainText("temporairement indisponibles");
  await expect(page.locator("#productRows")).toContainText("temporairement indisponibles");
  await expect(page.locator("#productRefresh")).toBeEnabled();
});

test("le dashboard annuel ventile les canaux et reste lisible quand Wix est indisponible", async ({ page }) => {
  await page.addInitScript(() => {
    const apiOrigin = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
    const originalFetch = window.fetch.bind(window);
    window.__dashboardQueries = [];
    window.fetch = async (input, init) => {
      const requestUrl = typeof input === "string" || input instanceof URL ? String(input) : input.url;
      const url = new URL(requestUrl, location.href);
      if (url.origin !== apiOrigin || !url.pathname.startsWith("/api/v3/dashboard-")) return originalFetch(input, init);
      const year = Number(url.searchParams.get("year"));
      window.__dashboardQueries.push({ path: url.pathname, year });
      const wixAvailable = year !== 2025;
      const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      if (url.pathname === "/api/v3/dashboard-summary") return json({ ok: true, source: "d1_aggregate", year, summary: {
        ca_total_ttc: wixAvailable ? 200 : 150,
        ca_par_canal_cents: { MARCHES: 12500, CAVISTES: 2500, WIX: wixAvailable ? 5000 : 0 },
        commandes_par_canal: { MARCHES: 8, CAVISTES: 2, WIX: wixAvailable ? 3 : 0 },
        wix_available: wixAvailable, wix_status: wixAvailable ? "ready" : "schema_missing",
        frais_total_ttc: 20, tickets: 8, frais_count: 2, product_references: 4,
        missions_stock_count: 1, stock_prepare: 50, journees_cloturees: 2
      } });
      return json({ ok: true, source: "d1_aggregate", year, details: { wix_available: wixAvailable,
        wix_status: wixAvailable ? "ready" : "schema_missing", days: [], products: [], monthly: [{
          month: 12, revenue_cents: 12500, cavistes_revenue_cents: 2500,
          wix_revenue_cents: wixAvailable ? 5000 : 0, total_revenue_cents: wixAvailable ? 20000 : 15000,
          ticket_count: 8, cavistes_order_count: 2, wix_order_count: wixAvailable ? 3 : 0,
          expenses_cents: 2000, fee_count: 2
        }] } });
    };
  });
  await page.route("**/lugdurum-v3-preprod-host.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;"
  }));
  await page.route("**/lugdurum-v3-auth.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getAccessToken: async () => 'synthetic.jwt.token', getSession: () => ({ user: { user_id: 'ADMIN_SYNTH', role: 'admin' }, offline: false }) };"
  }));

  await page.goto("/dashboard-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Dashboard V3" })).toBeVisible();
  await expect(page.locator("#v3DashboardRevenue")).toHaveText("200,00 €");
  await expect(page.locator("#v3DashboardMarketRevenue")).toHaveText("125,00 €");
  await expect(page.locator("#v3DashboardCavisteRevenue")).toHaveText("25,00 €");
  await expect(page.locator("#v3DashboardWixRevenue")).toHaveText("50,00 €");
  await expect(page.locator("#v3DashboardMonths tr")).toContainText("200,00 €");
  await expect(page.locator("#v3DashboardMonths tr")).toContainText("50,00 €");

  await page.locator("#v3DashboardYear").fill("2025");
  await page.locator("#v3DashboardRefresh").click();
  await expect(page.locator("#v3DashboardRevenue")).toHaveText("150,00 €");
  await expect(page.locator("#v3DashboardWixRevenue")).toHaveText("Indisponible");
  await expect(page.locator("#v3DashboardWixStatus")).toContainText("canal internet n’est pas disponible");
  await expect(page.locator("#v3DashboardMarketRevenue")).toHaveText("125,00 €");
  await expect(page.locator("#v3DashboardRefresh")).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.__dashboardQueries.some((query) => query.year === 2025))).toBe(true);
});

test("le préflight CSV reste local et bloque tout envoi si le gate Worker est fermé", async ({ page }) => {
  const csv = [
    'External Wix key;Date Created;Payment Status;Order Total;First Name;Shipping Address Line 1;SKU;Product Name;Quantity;Line Total',
    'SYNTH_WIX_ORDER_1;2026-12-10;paid;12,00;CLIENTE FICTIVE;1 rue synthétique;OC_50;Orange cannelle;1;12,00'
  ].join('\n');
  await page.addInitScript((source) => { window.__csvSource = source; window.__csvBatches = []; }, csv);
  await page.route("**/lugdurum-v3-preprod-host.js*", (route) => route.fulfill({ contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;" }));
  await page.route("**/lugdurum-v3-auth.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getAccessToken: async () => 'synthetic.jwt.token', getSession: () => ({ user: { user_id: 'ADMIN_SYNTH', role: 'admin' }, offline: false }) };"
  }));
  await page.route("**/lugdurum-api.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `window.LugdurumAPI = {
      getWixSyncDiagnostics: async () => ({ ok: true, environment: 'development', schema_ready: true, gates: { csv_import: false } }),
      getWixCsvImportStatus: async () => { throw new Error('appel_interdit'); },
      importWixCsvBatch: async (payload) => { window.__csvBatches.push(payload); return { ok: true }; }
    };`
  }));
  await page.goto("/wix-csv-import-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Préflight CSV Wix" })).toBeVisible();
  await expect(page.locator("#v3WixCsvGate")).toContainText("Gate CSV fermé");
  await page.locator("#v3WixCsvFile").setInputFiles({ name: "fixture.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.locator('#v3WixCsvMapping select[data-field="orderId"]').selectOption("0");
  await page.locator("#v3WixCsvPreview").click();
  await expect(page.locator("#v3WixCsvOrders")).toHaveText("1");
  await expect(page.locator("#v3WixCsvLines")).toHaveText("1");
  await expect(page.locator("#v3WixCsvNet")).toHaveText("12,00 €");
  await expect(page.locator("#v3WixCsvApply")).toBeDisabled();
  await expect(page.getByText("CLIENTE FICTIVE")).toHaveCount(0);
  await expect(page.getByText("1 rue synthétique")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__csvBatches.length)).toBe(0);
});

test("l’import CSV admin reprend un reçu correspondant et n’envoie que le lot manquant", async ({ page }) => {
  const rows = [
    'Order ID;Date Created;Payment Status;Order Total;First Name;Shipping Address Line 1;SKU;Product Name;Quantity;Line Total'
  ];
  for (let index = 0; index < 26; index += 1) {
    rows.push(`SYNTH_WIX_${index};2026-12-10;paid;12,00;CLIENTE FICTIVE;${index} rue synthétique;OC_50;Orange cannelle;1;12,00`);
  }
  const csv = rows.join('\n');
  await page.addInitScript((source) => { window.__csvSource = source; window.__csvBatches = []; }, csv);
  await page.route("**/lugdurum-v3-preprod-host.js*", (route) => route.fulfill({ contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;" }));
  await page.route("**/lugdurum-v3-auth.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getAccessToken: async () => 'synthetic.jwt.token', getSession: () => ({ user: { user_id: 'ADMIN_SYNTH', role: 'admin' }, offline: false }) };"
  }));
  await page.route("**/lugdurum-api.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `window.LugdurumAPI = {
      getWixSyncDiagnostics: async () => ({ ok: true, environment: 'development', schema_ready: true, gates: { csv_import: true } }),
      getWixCsvImportStatus: async (importId) => {
        const plan = await window.LugdurumWixCsvCore.canonicalizeCsv({ text: window.__csvSource });
        const batches = window.LugdurumWixCsvCore.splitBatches(plan.orders);
        return { ok: true, import: { import_id: importId, source_fingerprint: plan.source_fingerprint,
          row_count: plan.source_row_count, batch_count: batches.length, receipts: [{ batch_index: 0,
            order_count: batches[0].length, payload_fingerprint: await window.LugdurumWixCsvCore.sha256Hex(JSON.stringify(batches[0])) }] } };
      },
      importWixCsvBatch: async (payload) => { window.__csvBatches.push(payload); return { ok: true, duplicate: false }; }
    };`
  }));
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/wix-csv-import-v3.html?backend=v3");
  await expect(page.locator("#v3WixCsvGate")).toContainText("Gate CSV ouvert");
  await page.locator("#v3WixCsvFile").setInputFiles({ name: "fixture.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.locator("#v3WixCsvPreview").click();
  await expect(page.locator("#v3WixCsvOrders")).toHaveText("26");
  await expect(page.locator("#v3WixCsvApply")).toBeEnabled();
  await page.locator("#v3WixCsvApply").click();
  await expect(page.locator("#v3WixCsvStatus")).toContainText("Import terminé : 2/2 lot(s) reçus");
  await expect.poll(() => page.evaluate(() => window.__csvBatches.length)).toBe(1);
  const sent = await page.evaluate(() => window.__csvBatches.map((batch) => ({ index: batch.batch_index, orders: batch.orders.length })));
  expect(sent).toEqual([{ index: 1, orders: 1 }]);
  await expect(page.getByText("CLIENTE FICTIVE")).toHaveCount(0);
  await expect(page.getByText("1 rue synthétique")).toHaveCount(0);
});

test("la saisie historique V3 enregistre un lot isolé sans appel Apps Script", async ({ page }) => {
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    window.__historicalRequests = [];
    window.fetch = async (input, options = {}) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url, location.href);
      if (url.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev") return originalFetch(input, options);
      const json = body => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      if (url.pathname === "/api/v3/core-data") {
        const table = url.searchParams.get("tables");
        return json({ ok: true, [table]: [], pagination: { [table]: { has_more: false } } });
      }
      if (url.pathname === "/api/v3/sync/historical-days") {
        const body = JSON.parse(options.body);
        window.__historicalRequests.push(body);
        const keys = { missions_vente: "mission_id", missions_stock: "mission_id", journees_vente: "journee_id",
          transactions: "transaction_id", ventes_lignes: "ligne_id", frais: "frais_id" };
        const revisions = Object.fromEntries(body.rows.map(item => [
          item.table + ":" + item.row[keys[item.table]], item.expected_revision + 1
        ]));
        return json({ ok: true, status: "confirmed", revisions, server_cursor: 1 });
      }
      throw Error("Route de test inattendue");
    };
  });
  await page.route("**/lugdurum-v3-preprod-host.js*", route => route.fulfill({
    contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;"
  }));
  await page.route("**/lugdurum-v3-auth.js*", route => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getAccessToken: () => 'synthetic.jwt.token', getSession: () => ({ user: { user_id: 'ADMIN_SYNTH', nom: 'Admin synthétique', role: 'admin' } }), logout: async () => {} };"
  }));
  const legacyRequests = [];
  page.on("request", request => {
    if (request.url().includes("script.google.com")) legacyRequests.push(request.url());
  });
  await page.goto("/saisie-ancienne-journee.html?backend=v3");
  await page.locator("#eventNameInput").fill("Marché synthétique");
  await page.locator("#eventDateInput").fill("2026-12-10");
  await page.locator("#saveOldDayBtn").click();
  await expect.poll(() => page.evaluate(() => window.__historicalRequests?.length || 0)).toBe(1);
  const body = await page.evaluate(() => window.__historicalRequests[0]);
  expect(body.bundle_type).toBe("historical");
  expect(body.rows.map(item => item.table)).toEqual(["missions_vente", "missions_stock", "journees_vente"]);
  expect(body.rows.every(item => item.row.source === "SAISIE_HISTORIQUE")).toBe(true);
  expect(legacyRequests).toEqual([]);
});
