const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
test.use({ timezoneId: 'Europe/Paris' });

const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
const tomorrowDate = new Date(`${todayIso}T00:00:00Z`);
tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
const tomorrowIso = tomorrowDate.toISOString().slice(0, 10);
const dayId = `TEST_DAY_PREPROD_${todayIso.replaceAll('-', '')}_01`;
const otherDayId = `TEST_DAY_PREPROD_${tomorrowIso.replaceAll('-', '')}_01`;
const accessToken = 'synthetic.header.signature';
const accessKey = 'H'.repeat(43);
const userId = 'TEST_USER_JEROME';

test('aperçu local accueil V3 authentifié lit Worker et objectif sans toucher aux caches V2', async ({ page }) => {
  const calls = [];
  const requestedUrls = [];
  page.on('request', request => requestedUrls.push(request.url()));
  await page.addInitScript(() => {
    localStorage.setItem('lugdurum_home_data_cache', 'legacy-home-cache');
    localStorage.setItem('lugdurum_transactions_cache', 'legacy-sales-cache');
    localStorage.setItem('lugdurum_collective_goal_cache_v1', 'legacy-goal-cache');
    localStorage.setItem('lugdurum_pending_writes', JSON.stringify([{ action: 'v2-sentinel', payload: { marker: 'must-not-send' } }]));
    localStorage.setItem('lugdurum_last_sync_state', 'legacy-sync-state');
  });
  await page.route('**/*', async route => {
    const origin = new URL(route.request().url()).origin;
    if (origin !== appOrigin && origin !== workerOrigin) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  });
  await page.route(`${workerOrigin}/**`, async route => {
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
    calls.push({ method: request.method(), pathname: url.pathname, headers: request.headers(), url });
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
          authenticated_user: { user_id: userId, nom: 'Préproduction', role: 'vendeur' }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/home-data') {
      expect(request.headers().authorization).toBe(`Bearer ${accessToken}`);
      const selectedDayId = url.searchParams.get('selected_day_id') || dayId;
      const selectedDay = {
        journee_id: selectedDayId,
        mission_id: 'TEST_EVENT_PREPROD_01',
        stock_mission_id: 'TEST_STOCK_PREPROD_01',
        date: selectedDayId === otherDayId ? tomorrowIso : todayIso,
        jour_label: selectedDayId === otherDayId ? 'J2' : 'J1',
        statut: 'en_cours',
        vendeurs_autorises: JSON.stringify([{ user_id: userId }])
      };
      const event = {
        mission_id: 'TEST_EVENT_PREPROD_01', nom: 'Marché V3 de test',
        date_debut: todayIso, date_fin: tomorrowIso, ville: 'Lyon',
        horaires: '10h - 18h', mise_en_place: '9h - 10h'
      };
      const stock = {
        mission_id: 'TEST_STOCK_PREPROD_01', nom: 'Stock V3 partagé',
        statut: 'pret', stock_prepare: true
      };
      const workContext = {
        user_id: userId,
        journee_id: selectedDayId,
        mission_id: 'TEST_EVENT_PREPROD_01',
        stock_mission_id: 'TEST_STOCK_PREPROD_01'
      };
      const home = {
        ok: true,
        api_mode: 'getHomeData',
        generated_at: new Date().toISOString(),
        rawCounts: { inscriptions: 0, events: 1, stockMissions: 1, journees: 2, transactions: 2, mouvementsStock: 1 },
        tables: {
          inscriptions: [],
          events: [event],
          stockMissions: [stock],
          journees: [selectedDay, {
            ...selectedDay, journee_id: otherDayId, date: tomorrowIso, jour_label: 'J2'
          }],
          transactions: [{ transaction_id: 'TEST_TX_PREPROD_01', journee_id: selectedDayId, total_encaisse_ttc: 125.5, statut: 'valide' }],
          mouvementsStock: [{ mouvement_stock_id: 'TEST_MOV_PREPROD_01', stock_mission_id: 'TEST_STOCK_PREPROD_01', type_mouvement: 'preparation_initiale', quantite: 10 }]
        },
        active: {
          event,
          mission: stock,
          journee: selectedDay,
          linkedDays: [selectedDay],
          transactions: [{ transaction_id: 'TEST_TX_PREPROD_01', journee_id: selectedDayId, total_encaisse_ttc: 125.5, statut: 'valide' }],
          mouvementsStock: [],
          work_context: workContext
        },
        resume: { ca_jour_ttc: 125.5, ca_evenement_ttc: 125.5, nb_transactions: 1, nb_transactions_evenement: 1 },
        work_context: workContext,
        ui: {},
        progress: {},
        selectedSummary: {},
        nextAction: {},
        watchItems: []
      };
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify(home)
      });
      return;
    }
    if (url.pathname === '/api/v3/collective-goal') {
      expect(request.headers().authorization).toBe(`Bearer ${accessToken}`);
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true,
          available: true,
          goal_id: 'noel-2026',
          targets: [15000, 16000, 17500],
          amount: 1589.54,
          contributions: { U_ANTHONY: 463.86, U_JEROME: 125.96, U_WILL: 999.72 },
          daily_contributions: { U_ANTHONY: 463.86, U_JEROME: 125.96, U_WILL: 999.72 },
          daily_date: todayIso,
          updated_at: new Date().toISOString()
        })
      });
      return;
    }
    await route.fulfill({ status: 404, headers: { ...cors, 'content-type': 'application/json' }, body: '{"ok":false,"error":"not_found"}' });
  });

  await page.goto('index.html?backend=v3');
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await expect(page.locator('.userPill')).toBeHidden();
  await expect(page.locator('.mainContent')).toBeHidden();
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();

  await expect(page.locator('#v3AuthSession')).toContainText('Préproduction (vendeur)');
  await expect(page.locator('#v3AuthAccessKey')).toHaveValue('');
  await expect(page.locator('.mainContent')).toBeVisible();
  await expect(page.locator('#v3HomeLogout')).toBeVisible();
  await expect(page.locator('#missionTitle')).toContainText('Marché V3 de test');
  await expect(page.locator('#todayRevenue')).toContainText(/126\s*€/);
  await expect(page.locator('#collectiveGoalAmount')).toContainText('1\u202f589,54');
  await expect(page.locator('#v3PreviewNotice')).toContainText('lecture seule');
  await expect(page.locator('#v3QuickSalePreviewLink')).toHaveAttribute('href', new RegExp(`vente-rapide-v3\\.html\\?.*journee_id=${dayId}`));
  await expect.poll(() => calls.filter(call => call.pathname === '/api/v3/home-data').length).toBe(1);
  await expect.poll(() => calls.filter(call => call.pathname === '/api/v3/collective-goal').length).toBeGreaterThan(0);

  const defaultRoutes = calls.filter(call => call.pathname !== '/api/v3/auth/login' &&
    call.pathname !== '/api/v3/home-data' && call.pathname !== '/api/v3/collective-goal');
  expect(defaultRoutes).toEqual([]);
  expect(requestedUrls.some(url => url.includes('script.google.com/macros/'))).toBe(false);
  const storedState = await page.evaluate(() => ({
    cache: localStorage.getItem('lugdurum_home_data_cache'),
    sales: localStorage.getItem('lugdurum_transactions_cache'),
    goal: localStorage.getItem('lugdurum_collective_goal_cache_v1'),
    pending: localStorage.getItem('lugdurum_pending_writes'),
    sync: localStorage.getItem('lugdurum_last_sync_state'),
    values: [...Object.values(localStorage), ...Object.values(sessionStorage)]
  }));
  expect(storedState).toMatchObject({
    cache: 'legacy-home-cache',
    sales: 'legacy-sales-cache',
    goal: 'legacy-goal-cache',
    pending: JSON.stringify([{ action: 'v2-sentinel', payload: { marker: 'must-not-send' } }]),
    sync: 'legacy-sync-state'
  });
  expect(storedState.values.join('\n')).not.toContain(accessKey);
  expect(storedState.values.join('\n')).not.toContain(accessToken);

  await page.locator('#homeDaySelect').selectOption(otherDayId);
  await expect.poll(() => calls.filter(call => call.pathname === '/api/v3/home-data').length).toBe(2);
  expect(calls.filter(call => call.pathname === '/api/v3/home-data')[1].url.searchParams.get('selected_day_id'))
    .toBe(otherDayId);
  await expect(page.locator('#homeDayDate')).toContainText('J2');
  await expect(page.locator('#v3QuickSalePreviewLink')).toHaveAttribute('href', new RegExp(`journee_id=${otherDayId}`));
  await expect.poll(async () => page.evaluate(async id => {
    const storage = window.LugdurumStorageV3.create();
    return Boolean((await storage.get('sync_meta', 'v3:home-snapshot:v1:' + encodeURIComponent(id)))?.value);
  }, userId)).toBe(true);
  const v3Snapshots = await page.evaluate(async id => {
    const storage = window.LugdurumStorageV3.create();
    return {
      home: (await storage.get('sync_meta', 'v3:home-snapshot:v1:' + encodeURIComponent(id)))?.value || null,
      goal: (await storage.get('sync_meta', 'v3:collective-goal:v1:' + encodeURIComponent(id)))?.value || null
    };
  }, userId);
  expect(v3Snapshots.home).toMatchObject({ user_id: userId, day_id: otherDayId });
  expect(v3Snapshots.goal).toMatchObject({ user_id: userId, payload: { amount: 1589.54 } });
  expect(JSON.stringify(v3Snapshots)).not.toContain(accessKey);
  expect(JSON.stringify(v3Snapshots)).not.toContain(accessToken);
  await expect(page.locator('#primaryAction')).toHaveAttribute('href', /preparation-stock\.html/);
  await page.locator('#primaryAction').click();
  await expect(page).toHaveURL(/index\.html\?backend=v3/);
  await expect(page.locator('.lugdurumDataStateBadgeText')).toContainText('pas encore ouverte en V3');

  await page.locator('#v3HomeLogout').click();
  await expect(page.locator('#v3AuthForm')).toBeVisible();
  await expect(page.locator('.mainContent')).toBeHidden();
});
