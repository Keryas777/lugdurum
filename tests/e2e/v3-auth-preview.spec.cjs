const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
const accessToken = 'synthetic.header.signature';
const accessKey = 'D'.repeat(43);

test('prévisualisation V3 ouvre une session sans persister la clé ni le jeton', async ({ page }) => {
  const calls = [];
  await page.route('**/*', async (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin !== appOrigin && origin !== workerOrigin) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  });
  await page.route(`${workerOrigin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const origin = request.headers().origin || appOrigin;
    const cors = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type, x-request-id',
      'access-control-max-age': '600',
      vary: 'Origin'
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    calls.push({ method: request.method(), pathname: url.pathname, headers: request.headers() });
    if (url.pathname === '/api/v3/auth/login') {
      expect(JSON.parse(request.postData() || '{}')).toEqual({ user_id: 'TEST_SELLER_01', access_key: accessKey });
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true,
          access_token: accessToken,
          token_type: 'Bearer',
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          authenticated_user: { user_id: 'TEST_SELLER_01', nom: 'Préproduction', role: 'vendeur' }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/core-data') {
      const table = url.searchParams.get('tables') || '';
      const key = table === 'inscriptions' ? 'inscriptions' : table === 'missions' ? 'missions' : 'journees';
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({ ok: true, [key]: [], pagination: { [key]: { has_more: false, next_cursor: null } } })
      });
      return;
    }
    await route.fulfill({ status: 404, headers: { ...cors, 'content-type': 'application/json' }, body: '{"ok":false,"error":"not_found"}' });
  });

  await page.goto('inscriptions-evenements.html?backend=v3');
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await page.locator('#v3AuthUserId').fill('TEST_SELLER_01');
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3AuthSession')).toContainText('Préproduction (vendeur)');
  await expect(page.locator('#v3AuthAccessKey')).toHaveValue('');
  await expect.poll(() => calls.filter((call) => call.pathname === '/api/v3/core-data').length).toBe(3);

  const authenticatedReads = calls.filter((call) => call.pathname === '/api/v3/core-data');
  expect(authenticatedReads.every((call) => call.headers.authorization === `Bearer ${accessToken}`)).toBe(true);
  const persisted = await page.evaluate(() => {
    const readStorage = (storage) => Object.keys(storage).map((key) => storage.getItem(key) || '');
    const values = [...readStorage(localStorage), ...readStorage(sessionStorage)];
    return {
      keyPresent: values.some((value) => value.includes('D'.repeat(43))),
      tokenPresent: values.some((value) => value.includes('synthetic.header.signature'))
    };
  });
  expect(persisted).toEqual({ keyPresent: false, tokenPresent: false });

  await page.locator('#v3AuthLogout').click();
  await expect(page.locator('#v3AuthForm')).toBeVisible();
  await expect(page.locator('#v3AuthSession')).toBeHidden();
});
