const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'allow' });

test('dashboard V3 reprend les agrégats utilisateur depuis IndexedDB après reload hors ligne', async ({ page }) => {
  const workerRequests = [];
  page.on('request', request => {
    if (request.url().startsWith('https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/')) {
      workerRequests.push(request.url());
    }
  });

  await page.goto('dashboard-v3.html?backend=v3');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // Activation calls clients.claim() and pwa.js can reload the same URL.
  // Ignore only that expected navigation race, then verify actual control.
  try {
    await page.goto('dashboard-v3.html?backend=v3');
  } catch (error) {
    if (!String(error?.message || error).includes('interrupted by another navigation')) throw error;
  }
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  const shellReady = await page.evaluate(async () => {
    const cache = await caches.open('lugdurum-cache-v3-dashboard-v2');
    const paths = [
      'dashboard-v3.html', 'dashboard.css', 'dashboard-v3.css',
      'stats-horaires-v3.html', 'stats-horaires-v3.css', 'stats-horaires-v3.js',
      'lugdurum-storage-v3.js', 'lugdurum-v3-auth.js', 'dashboard-v3.js', 'pwa.js'
    ];
    const entries = await Promise.all(paths.map(async path =>
      Boolean(await cache.match(new URL(path, location.href).href))
    ));
    return entries.every(Boolean);
  });
  expect(shellReady).toBe(true);

  await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const cachedAt = new Date().toISOString();
    await storage.putMeta('v3:offline-profile:v1', {
      user_id: 'U_JEROME', nom: 'Jay', role: 'admin', saved_at: cachedAt
    });
    await storage.putMeta('v3:dashboard-cache:v2:U_JEROME:2026', {
      user_id: 'U_JEROME',
      year: 2026,
      cached_at: cachedAt,
      summary: {
        ca_total_ttc: 2345.67, frais_total_ttc: 45.67, tickets: 24, frais_count: 3,
        ca_par_canal_cents: { MARCHES: 234567, CAVISTES: 0, WIX: 0 },
        commandes_par_canal: { MARCHES: 24, CAVISTES: 0, WIX: 0 },
        wix_available: true, wix_status: 'ready',
        product_references: 8, missions_stock_count: 2, stock_prepare: 64, journees_cloturees: 4
      },
      details: {
        wix_available: true, wix_status: 'ready',
        monthly: [{ month: 12, revenue_cents: 234567, cavistes_revenue_cents: 0, wix_revenue_cents: 0,
          total_revenue_cents: 234567, ticket_count: 24, cavistes_order_count: 0, wix_order_count: 0,
          expenses_cents: 4567, fee_count: 3 }],
        days: [{ journee_id: 'DAY_CACHE_1', date: '2026-12-08', jour_label: 'J1', event_name: 'Marché local', revenue_cents: 234567, ticket_count: 24, expenses_cents: 4567 }],
        products: [{ sku_id: 'SKU_CACHE_1', parfum_nom: 'Vanille', format_cl: 50, quantite: 8 }]
      }
    });
  });

  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await expect(page.locator('#v3AuthOffline')).toBeVisible();
  await page.locator('#v3AuthOffline').click();

  await expect(page.locator('#v3DashboardRevenue')).toContainText('2 345,67');
  await expect(page.locator('#v3DashboardExpenses')).toContainText('45,67');
  await expect(page.locator('#v3DashboardContent')).toBeVisible();
  await expect(page.locator('#v3DashboardStatus')).toContainText('Cache IndexedDB');
  await expect(page.locator('#v3DashboardMonths tr[data-month="12"]')).toContainText('2 345,67');
  await expect(page.locator('#v3DashboardProductRows tr[data-sku="SKU_CACHE_1"]')).toContainText('Vanille');
  await expect(page.locator('#v3DashboardDayRows tr[data-journee="DAY_CACHE_1"]')).toContainText('Marché local');
  expect(workerRequests).toEqual([]);
});
