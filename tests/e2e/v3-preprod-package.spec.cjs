const { test, expect } = require("@playwright/test");

test("l’accueil de préproduction est neutre et ne charge que des ressources locales", async ({ page }) => {
  const externalRequests = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://127.0.0.1:4174/")) externalRequests.push(request.url());
  });
  await page.goto("/index.html");
  await expect(page.getByRole("heading", { name: "Parcours V3" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Modules V3" }).getByRole("link")).toHaveCount(13);
  expect(externalRequests).toEqual([]);
});

test("la shell V3 s’installe et recharge les modules hors ligne sans servir l’API du cache", async ({ page, context }) => {
  await page.goto("/dashboard-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Dashboard V3" })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration("./");
    return Boolean(registration?.active);
  })).toBe(true);

  const cachedRequests = await page.evaluate(async () => {
    const cache = await caches.open("lugdurum-v3-preprod-shell-v2");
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
      }
    };`
  }));
  await page.goto("/ventes-site-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Ventes du site" })).toBeVisible();
  await expect(page.locator("#v3WebsiteSalesApp")).toBeVisible();
  await expect(page.locator("#v3WebsiteSalesRevenue")).toHaveText("125,00 €");
  await expect(page.locator("#v3WebsiteSalesUnmapped")).toHaveText("1");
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
  const productQueries = [];
  const productRequests = [];
  let lastProductDetailQuery = null;
  page.on("request", (request) => {
    if (request.url().includes("/api/v3/product-stats")) productRequests.push(request.url());
  });
  await page.route("**/lugdurum-v3-preprod-host.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: "window.LugdurumV3PreprodHost = true;"
  }));
  await page.route("**/lugdurum-v3-auth.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.LugdurumV3Auth = { isAuthenticated: () => true, getAccessToken: async () => 'synthetic.jwt.token', getSession: () => ({ user: { user_id: 'ADMIN_SYNTH', nom: 'Admin synthétique', role: 'admin' }, offline: false }) };"
  }));
  await page.route("https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/api/v3/product-stats**", async (route) => {
    const url = new URL(route.request().url());
    const channel = url.searchParams.get("channel") || "ALL";
    productQueries.push(Object.fromEntries(url.searchParams.entries()));
    const payload = {
      ok: true, source: "d1_aggregate", period: { from: null, to: null, year: url.searchParams.get("year") === "ALL" ? null : 2026 },
      // Keep this test focused on channel filtering; year auto-selection has a
      // separate contract and would introduce a second concurrent request.
      wix_available: true, years: [],
      summary: { quantite: channel === "WIX" ? 1 : 7, ca_cents: channel === "WIX" ? 1200 : 8450, reference_count: 1,
        products_truncated: false, formats: [{ format_cl: "20", quantite: channel === "WIX" ? 1 : 7, ca_cents: channel === "WIX" ? 1200 : 8450 }] },
      products: [{ sku_id: "VB_20", parfum_code: "VB", parfum_nom: "Vanille bleue", format_cl: "20",
        quantite: channel === "WIX" ? 1 : 7, ca_cents: channel === "WIX" ? 1200 : 8450 }]
    };
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(payload) });
  });
  await page.route("https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/api/v3/product-stats/details**", async (route) => {
    const url = new URL(route.request().url());
    lastProductDetailQuery = Object.fromEntries(url.searchParams.entries());
    const offset = Number(url.searchParams.get("offset") || 0);
    const rows = [
      { date: "2026-04-02", channel: "WIX", event_id: "", event_name: "Ventes internet", quantite: 1, ca_cents: 1200 },
      { date: "2026-03-10", channel: "CAVISTES", event_id: "", event_name: "Commandes professionnelles", quantite: 3, ca_cents: 4500 },
      { date: "2026-01-02", channel: "MARCHES", event_id: "EVT-SYNTH", event_name: "Marché synthétique", quantite: 3, ca_cents: 2750 }
    ];
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({
      ok: true, source: "d1_aggregate", product: { sku_id: "VB_20", format_cl: "20" },
      summary: { groupes: 3, quantite: 7, ca_cents: 8450 }, rows: rows.slice(offset, offset + 2),
      page: { limit: 2, offset, has_more: offset === 0, next_offset: offset === 0 ? 2 : null }, wix_available: true
    }) });
  });

  await page.goto("/stats-produits-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Stats produits" })).toBeVisible();
  await expect(page.locator("#productTotalRevenue")).toHaveText("84,50 €");
  await expect(page.locator("#productRows .productVisualRow")).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType("resource").some((entry) => entry.name.includes("/api/v3/core-data")))).toBe(false);
  await expect(page.locator("#productRefresh")).toBeEnabled();

  const wixFilter = page.locator("[data-channel='WIX']");
  await wixFilter.click();
  await expect(wixFilter).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => {
    if (productQueries.some((query) => query.channel === "WIX")) return true;
    const state = await page.evaluate(() => ({
      online: navigator.onLine,
      session: window.LugdurumV3Auth?.getSession?.(),
      notice: document.querySelector("#productStatsNotice")?.textContent,
      refreshDisabled: document.querySelector("#productRefresh")?.disabled
    }));
    return { requests: productRequests, state };
  }).toBe(true);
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
  await expect.poll(() => lastProductDetailQuery?.sku === "VB_20" && lastProductDetailQuery?.offset === "2").toBe(true);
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
