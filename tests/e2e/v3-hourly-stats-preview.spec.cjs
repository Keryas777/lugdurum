const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
const accessToken = 'synthetic.hourly.signature';
const accessKey = 'H'.repeat(43);
const userId = 'TEST_ADMIN_HOURS';

function statsPayload({ count = 3, cents = 3750 } = {}) {
  const bins = Array.from({ length: 24 }, (_, hour) => ({ hour, cents: 0, count: 0 }));
  bins[11] = { hour: 11, cents: 1750, count: 2 };
  bins[12] = { hour: 12, cents: cents - 1750, count: count - 2 };
  return {
    ok: true, source: 'd1_aggregate', from: null, to: null, type: null,
    summary: { cents, count, excluded: 1 }, bins,
    types: [{ type_evenement: 'MARCHE', label: 'Marché' }]
  };
}

test('stats horaires V3 lit les agrégats D1, filtre côté serveur et reprend le cache IndexedDB hors ligne', async ({ page }) => {
  const requests = [];
  await page.route('**/*', async route => {
    const origin = new URL(route.request().url()).origin;
    if (origin !== appOrigin && origin !== workerOrigin) return route.abort('blockedbyclient');
    return route.fallback();
  });
  await page.route(workerOrigin + '/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const cors = {
      'access-control-allow-origin': appOrigin,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type, x-request-id',
      'access-control-max-age': '600',
      'content-type': 'application/json',
      vary: 'Origin'
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === '/api/v3/auth/login') {
      return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({
        ok: true, access_token: accessToken, token_type: 'Bearer',
        expires_at: new Date(Date.now() + 3600000).toISOString(),
        authenticated_user: { user_id: userId, nom: 'Admin synthétique', role: 'admin' }
      }) });
    }
    if (url.pathname === '/api/v3/hourly-sales-stats') {
      requests.push(url.searchParams.toString());
      const filtered = url.searchParams.get('type') === 'MARCHE';
      return route.fulfill({ status: 200, headers: cors, body: JSON.stringify(statsPayload(filtered ? { count: 2, cents: 1750 } : {})) });
    }
    return route.fulfill({ status: 404, headers: cors, body: JSON.stringify({ ok: false, error: 'not_found' }) });
  });

  await page.goto('/stats-horaires-v3.html?backend=v3');
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3HoursContent')).toBeVisible();
  await expect(page.locator('#hoursTotal')).toContainText('37,50');
  await expect(page.locator('#hoursType')).toHaveValue('');
  await page.locator('#hoursType').selectOption('MARCHE');
  await expect(page.locator('#hoursTotal')).toContainText('17,50');
  expect(requests.some(value => value.includes('type=MARCHE'))).toBe(true);
  await page.locator('#hoursChart [role="button"][aria-label^="11h"]').click();
  await expect(page.locator('#hoursDetail')).toContainText('11h – 12h');

  const requestCount = requests.length;
  await page.context().setOffline(true);
  await page.locator('#hoursRefresh').click();
  await expect(page.locator('#hoursStatus')).toContainText('Cache IndexedDB');
  await expect(page.locator('#hoursPanel')).toBeVisible();
  expect(requests).toHaveLength(requestCount);
});
