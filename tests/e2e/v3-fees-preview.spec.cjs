const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
const accessToken = 'synthetic.header.signature';
const accessKey = 'F'.repeat(43);

test('prévisualisation des frais V3 lit le Worker, conserve la saisie dans IndexedDB et garde le rejet visible', async ({ page }) => {
  const calls = [];
  const requestedUrls = [];
  page.on('request', (request) => requestedUrls.push(request.url()));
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
    if (url.pathname === '/api/v3/frais-data') {
      expect(url.searchParams.get('stock_mission_id')).toBe('TEST_STOCK_01');
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true,
          api_mode: 'getFraisData',
          stockMission: { mission_id: 'TEST_STOCK_01', nom: 'Mission stock test', date_debut: '2026-12-06', date_fin: '2026-12-07' },
          journees: [{ journee_id: 'TEST_DAY_01', mission_id: 'TEST_EVENT_01', stock_mission_id: 'TEST_STOCK_01', date: '2026-12-06', jour_label: 'Jour 1' }],
          frais: [{ frais_id: 'TEST_FEE_REMOTE', mission_id: 'TEST_EVENT_01', stock_mission_id: 'TEST_STOCK_01', journee_id: 'TEST_DAY_01', date: '2026-12-06', categorie: 'EMPLACEMENT', montant: 25, paye_par: 'TEST_SELLER_01', user_id: 'TEST_SELLER_01', statut: 'valide', _server_revision: 1 }]
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/sync/fees') {
      expect(request.headers().authorization).toBe(`Bearer ${accessToken}`);
      expect(JSON.parse(request.postData() || '{}').frais?.frais_id).toBeTruthy();
      await route.fulfill({
        status: 503,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify({ ok: false, error: 'business_write_disabled' })
      });
      return;
    }
    await route.fulfill({ status: 404, headers: { ...cors, 'content-type': 'application/json' }, body: '{"ok":false,"error":"not_found"}' });
  });

  await page.goto('frais.html?backend=v3&stock_mission_id=TEST_STOCK_01&mission_id=TEST_EVENT_01&journee_id=TEST_DAY_01');
  await page.locator('#v3AuthUserId').fill('TEST_SELLER_01');
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3AuthSession')).toContainText('Préproduction (vendeur)');
  await expect(page.locator('#expensesTitle')).toHaveText('Mission stock test');
  await expect(page.locator('.expenseCard')).toContainText('25');
  await expect.poll(() => calls.filter((call) => call.pathname === '/api/v3/frais-data').length).toBe(1);

  await page.locator('#expenseDateInput').fill('2026-12-06');
  await page.locator('#expenseDayInput').selectOption('TEST_DAY_01');
  await page.locator('#expenseCategoryInput').selectOption('PEAGE');
  await page.locator('#expenseAmountInput').fill('12.50');
  await page.locator('#expensePaidByInput').selectOption('TEST_SELLER_01');
  await page.locator('#expensePaymentInput').selectOption('CB');
  await page.locator('#expenseLabelInput').fill('Péage test V3');
  await page.locator('#saveExpenseBtn').click();
  await expect(page.locator('#expenseStatus')).toContainText('business_write_disabled');

  const state = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [fees, operations] = await Promise.all([
      storage.getAll('frais'), storage.getAll('pending_operations')
    ]);
    const localValues = Object.keys(localStorage).map((key) => localStorage.getItem(key) || '');
    return { fees, operations, localValues };
  });
  const queuedFee = state.fees.find((fee) => fee.libelle === 'Péage test V3');
  expect(queuedFee).toMatchObject({ stock_mission_id: 'TEST_STOCK_01', mission_id: 'TEST_EVENT_01', journee_id: 'TEST_DAY_01', montant: 12.5 });
  expect(state.operations).toHaveLength(1);
  expect(state.operations[0]).toMatchObject({ type: 'fee.upsert', state: 'needs_intervention' });
  expect(state.operations[0].payload.frais.frais_id).toBe(queuedFee.frais_id);
  expect(state.localValues.join('\n')).not.toContain(queuedFee.frais_id);
  expect(calls.some((call) => call.pathname === '/api/v3/sync/fees')).toBe(true);
  expect(requestedUrls.some((url) => url.includes('script.google.com/macros/'))).toBe(false);

  await page.locator('#v3AuthLogout').click();
  await expect(page.locator('#expenseForm')).toBeHidden();
  await expect(page.locator('#v3AuthForm')).toBeVisible();
});
