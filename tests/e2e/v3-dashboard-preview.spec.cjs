const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
const accessKey = 'D'.repeat(43);
const accessToken = 'synthetic.dashboard.signature';
const userId = 'TEST_USER_DASHBOARD';

async function installMocks(page, role, calls) {
  await page.route(workerOrigin + '/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const origin = request.headers().origin || appOrigin;
    const cors = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-max-age': '600',
      vary: 'Origin'
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    calls.push({ method: request.method(), pathname: url.pathname, url, headers: request.headers() });
    if (url.pathname === '/api/v3/auth/login') {
      expect(JSON.parse(request.postData() || '{}')).toEqual({ user_id: userId, access_key: accessKey });
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true,
          access_token: accessToken,
          token_type: 'Bearer',
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          authenticated_user: { user_id: userId, nom: 'Dashboard test', role }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/dashboard-details') {
      expect(request.headers().authorization).toBe('Bearer ' + accessToken);
      if (role !== 'admin') {
        await route.fulfill({
          status: 403,
          headers: { ...cors, 'content-type': 'application/json' },
          body: JSON.stringify({ ok: false, error: 'admin_required' })
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'private, no-store' },
        body: JSON.stringify({
          ok: true, source: 'd1_aggregate', year: Number(url.searchParams.get('year')),
          details: {
            monthly: Array.from({ length: 12 }, (_, index) => ({
              month: index + 1, revenue_cents: index === 11 ? 123450 : 0,
              cavistes_revenue_cents: 0, wix_revenue_cents: 0,
              total_revenue_cents: index === 11 ? 123450 : 0,
              ticket_count: index === 11 ? 42 : 0, expenses_cents: index === 11 ? 6789 : 0,
              fee_count: index === 11 ? 7 : 0, cavistes_order_count: 0, wix_order_count: 0
            })),
            days: [{ journee_id: 'TEST_DAY_DASH', date: '2026-12-06', jour_label: 'J1',
              event_name: 'Marché synthétique', revenue_cents: 123450, ticket_count: 42,
              expenses_cents: 6789, fee_count: 7 }],
            products: [{ sku_id: 'TEST_SKU_DASH', parfum_nom: 'Vanille test', format_cl: 50, quantite: 4 }],
            wix_available: false, wix_status: 'schema_missing'
          }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/dashboard-summary') {
      expect(request.headers().authorization).toBe('Bearer ' + accessToken);
      if (role !== 'admin') {
        await route.fulfill({
          status: 403,
          headers: { ...cors, 'content-type': 'application/json' },
          body: JSON.stringify({ ok: false, error: 'admin_required' })
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'private, no-store' },
        body: JSON.stringify({
          ok: true,
          source: 'd1_aggregate',
          year: Number(url.searchParams.get('year')),
          summary: {
            ca_total_ttc: 1234.5, frais_total_ttc: 67.89, tickets: 42, frais_count: 7,
            product_references: 9, missions_stock_count: 3, stock_prepare: 128.5, journees_cloturees: 5,
            ca_par_canal_cents: { MARCHES: 123450, CAVISTES: 0, WIX: 0 },
            commandes_par_canal: { MARCHES: 42, CAVISTES: 0, WIX: 0 },
            wix_available: false, wix_status: 'schema_missing'
          }
        })
      });
      return;
    }
    await route.fulfill({ status: 404, headers: { ...cors, 'content-type': 'application/json' }, body: '{"ok":false,"error":"not_found"}' });
  });
  await page.route('**/*', async route => {
    const origin = new URL(route.request().url()).origin;
    if (origin !== appOrigin && origin !== workerOrigin) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  });
}

test('dashboard V3 lit uniquement les agrégats D1 avec une session admin locale', async ({ page }) => {
  const calls = [];
  await page.addInitScript(() => {
    localStorage.setItem('lugdurum_transactions_cache', 'v2-sales-sentinel');
    localStorage.setItem('lugdurum_pending_writes', JSON.stringify([{ action: 'v2-sentinel' }]));
  });
  await installMocks(page, 'admin', calls);
  await page.goto('dashboard-v3.html?backend=v3');
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await expect(page.locator('#v3DashboardContent')).toBeHidden();
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();

  await expect(page.locator('#v3AuthSession')).toContainText('Dashboard test (administrateur)');
  await expect(page.locator('#v3AuthAccessKey')).toHaveValue('');
  await expect(page.locator('#v3DashboardRevenue')).toContainText('1\u202f234,50');
  await expect(page.locator('#v3DashboardExpenses')).toContainText('67,89');
  await expect(page.locator('#v3DashboardTickets')).toHaveText('42');
  await expect(page.locator('#v3DashboardContent')).toBeVisible();
  await expect(page.locator('#v3DashboardStatus')).toContainText('année métier 2026');
  await expect(page.locator('#v3DashboardMonths tr[data-month="12"]')).toContainText('1\u202f234,50');
  await expect(page.locator('#v3DashboardProductRows tr[data-sku="TEST_SKU_DASH"]')).toContainText('Vanille test');
  await expect(page.locator('#v3DashboardDayRows tr[data-journee="TEST_DAY_DASH"]')).toContainText('Marché synthétique');
  const cachedDashboard = await page.evaluate(async () => {
    const record = await window.LugdurumStorageV3.create()
      .get('sync_meta', 'v3:dashboard-cache:v2:TEST_USER_DASHBOARD:2026');
    return record?.value || null;
  });
  expect(cachedDashboard?.summary.ca_total_ttc).toBe(1234.5);
  expect(cachedDashboard?.details.products[0].sku_id).toBe('TEST_SKU_DASH');
  expect(JSON.stringify(cachedDashboard)).not.toContain(accessToken);
  expect(JSON.stringify(cachedDashboard)).not.toContain(accessKey);
  await expect.poll(() => calls.filter(call => call.pathname === '/api/v3/dashboard-summary').length).toBe(1);
  await expect.poll(() => calls.filter(call => call.pathname === '/api/v3/dashboard-details').length).toBe(1);
  expect(calls.filter(call => call.pathname === '/api/v3/dashboard-summary')[0].url.searchParams.get('year')).toBe('2026');

  await page.locator('#v3DashboardYear').fill('2025');
  await page.locator('#v3DashboardRefresh').click();
  await expect.poll(() => calls.filter(call => call.pathname === '/api/v3/dashboard-summary').length).toBe(2);
  await expect.poll(() => calls.filter(call => call.pathname === '/api/v3/dashboard-details').length).toBe(2);
  expect(calls.filter(call => call.pathname === '/api/v3/dashboard-summary')[1].url.searchParams.get('year')).toBe('2025');
  expect(calls.filter(call => call.pathname === '/api/v3/dashboard-details')[1].url.searchParams.get('year')).toBe('2025');

  const storage = await page.evaluate(() => ({
    sales: localStorage.getItem('lugdurum_transactions_cache'),
    pending: localStorage.getItem('lugdurum_pending_writes'),
    values: [...Object.values(localStorage), ...Object.values(sessionStorage)]
  }));
  expect(storage.sales).toBe('v2-sales-sentinel');
  expect(storage.pending).toBe(JSON.stringify([{ action: 'v2-sentinel' }]));
  expect(storage.values.join('\n')).not.toContain(accessKey);
  expect(storage.values.join('\n')).not.toContain(accessToken);

  await page.locator('#v3AuthLogout').click();
  await expect(page.locator('#v3DashboardContent')).toBeHidden();
  await expect(page.locator('#v3DashboardStatus')).toContainText('Session fermée');
  expect(calls.some(call => call.pathname.includes('script.google.com'))).toBe(false);
});

test('dashboard V3 refuse de montrer les agrégats à un vendeur', async ({ page }) => {
  const calls = [];
  await installMocks(page, 'vendeur', calls);
  await page.goto('dashboard-v3.html?backend=v3');
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();

  await expect(page.locator('#v3DashboardStatus')).toContainText('réservée au compte administrateur');
  await expect(page.locator('#v3DashboardContent')).toBeHidden();
  expect(calls.some(call => call.pathname === '/api/v3/dashboard-summary')).toBe(false);
  expect(calls.some(call => call.pathname === '/api/v3/dashboard-details')).toBe(false);
});
