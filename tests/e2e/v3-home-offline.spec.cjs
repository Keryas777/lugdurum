const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'allow', timezoneId: 'Europe/Paris' });

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const userId = 'TEST_HOME_OFFLINE_ADMIN';
const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());

test('accueil V3 reprend journée et objectif depuis IndexedDB sans appeler le Worker hors ligne', async ({ page }) => {
  const workerRequests = [];
  page.on('request', request => {
    if (request.url().startsWith(workerOrigin + '/')) workerRequests.push(request.url());
  });

  let loadCount = 0;
  page.on('load', () => { loadCount += 1; });
  await page.goto('index.html?backend=v3');
  const initialLoadCount = loadCount;
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // The first controller change reloads the page once per PWA version; check the guard before waiting.
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const reloadExpected = await page.evaluate(() =>
    localStorage.getItem('lugdurum_pwa_reloaded_for_sw') !== 'v29-v3-offline-full-shells'
  );
  if (reloadExpected) await expect.poll(() => loadCount).toBeGreaterThan(initialLoadCount);

  const shellReady = await page.evaluate(async () => {
    const cache = await caches.open('lugdurum-cache-v3-home-v2');
    const paths = [
      'index.html', 'style.css', 'collective-goal.css',
      'lugdurum-storage-v3.js', 'lugdurum-v3-auth.js',
      'collective-goal.js', 'home.js', 'pwa.js'
    ];
    const entries = await Promise.all(paths.map(async path =>
      Boolean(await cache.match(new URL(path, location.href).href))
    ));
    return entries.every(Boolean);
  });
  expect(shellReady).toBe(true);

  await page.evaluate(async ({ userId, todayIso }) => {
    const storage = window.LugdurumStorageV3.create();
    const savedAt = new Date().toISOString();
    const day = {
      journee_id: 'TEST_HOME_OFFLINE_DAY',
      mission_id: 'TEST_HOME_OFFLINE_EVENT',
      stock_mission_id: 'TEST_HOME_OFFLINE_STOCK',
      date: todayIso,
      jour_label: 'J1',
      statut: 'en_cours',
      vendeurs_autorises: JSON.stringify([{ user_id: userId }])
    };
    const event = {
      mission_id: 'TEST_HOME_OFFLINE_EVENT',
      nom: 'Marché en cache',
      date_debut: todayIso,
      date_fin: todayIso,
      ville: 'Lyon',
      horaires: '10h - 18h',
      mise_en_place: '9h - 10h'
    };
    const stock = {
      mission_id: 'TEST_HOME_OFFLINE_STOCK',
      nom: 'Stock local',
      statut: 'pret',
      stock_prepare: true
    };
    const transaction = {
      transaction_id: 'TEST_HOME_OFFLINE_TX',
      journee_id: day.journee_id,
      total_encaisse_ttc: 125.5,
      statut: 'valide'
    };
    const movement = {
      mouvement_stock_id: 'TEST_HOME_OFFLINE_MOVEMENT',
      stock_mission_id: stock.mission_id,
      type_mouvement: 'preparation_initiale',
      quantite: 10
    };
    const workContext = {
      user_id: userId,
      journee_id: day.journee_id,
      mission_id: event.mission_id,
      stock_mission_id: stock.mission_id
    };
    const homePayload = {
      ok: true,
      api_mode: 'getHomeData',
      generated_at: savedAt,
      rawCounts: { inscriptions: 0, events: 1, stockMissions: 1, journees: 1, transactions: 1, mouvementsStock: 1 },
      tables: {
        inscriptions: [],
        events: [event],
        stockMissions: [stock],
        journees: [day],
        transactions: [transaction],
        mouvementsStock: [movement]
      },
      active: {
        event,
        mission: stock,
        journee: day,
        linkedDays: [day],
        transactions: [transaction],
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
    await storage.putMeta('v3:offline-profile:v1', {
      user_id: userId, nom: 'Admin local', role: 'admin', saved_at: savedAt
    });
    await storage.putMeta('v3:home-snapshot:v1:' + encodeURIComponent(userId), {
      user_id: userId,
      day_id: day.journee_id,
      saved_at: savedAt,
      payload: homePayload
    });
    await storage.putMeta('v3:collective-goal:v1:' + encodeURIComponent(userId), {
      user_id: userId,
      cached_at: savedAt,
      payload: {
        available: true,
        goal_id: 'noel-2026',
        targets: [15000, 17500, 20000],
        amount: 1589.54,
        contributions: { U_ANTHONY: 463.86, U_JEROME: 125.96, U_WILL: 999.72 },
        daily_contributions: { U_ANTHONY: 463.86, U_JEROME: 125.96, U_WILL: 999.72 },
        daily_date: todayIso,
        updated_at: savedAt
      }
    });
  }, { userId, todayIso });

  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await expect(page.locator('#v3AuthOffline')).toBeVisible();
  await page.locator('#v3AuthOffline').click();

  await expect(page.locator('#v3AuthSession')).toContainText('Mode hors ligne : Admin local (administrateur)');
  await expect(page.locator('.mainContent')).toBeVisible();
  await expect(page.locator('#missionTitle')).toContainText('Marché en cache');
  await expect(page.locator('#todayRevenue')).toContainText(/126\s*€/);
  await expect(page.locator('#collectiveGoalAmount')).toContainText('1\u202f589,54');
  await expect(page.locator('.lugdurumDataStateBadgeText')).toContainText('cache IndexedDB');
  expect(workerRequests).toEqual([]);
  const businessLocalStorageKeys = await page.evaluate(() => {
    const businessKey = /pending_writes|pending_transactions|transactions|mouvements_stock|inscriptions_evenements|evenements|missions_stock|journees|users_list_cache|home_data_cache/i;
    return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
      .filter((key) => key && businessKey.test(key));
  });
  expect(businessLocalStorageKeys).toEqual([]);

  await page.context().setOffline(false);
  await page.waitForTimeout(250);
  expect(workerRequests).toEqual([]);
});
