const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
const adminId = 'TEST_ADMIN_STOCK_PREPARATION';
const sellerId = 'TEST_SELLER_STOCK_PREPARATION';
const accessKey = 'S'.repeat(43);
const accessToken = 'synthetic.stock-preparation.signature';

const events = [
  { mission_id: 'TEST_EVENT_STOCK_A', nom: 'Marché de Lyon', ville: 'Lyon', statut: 'CONFIRME', _server_revision: 1 },
  { mission_id: 'TEST_EVENT_STOCK_B', nom: 'Salon de Villeurbanne', ville: 'Villeurbanne', statut: 'CONFIRME', _server_revision: 1 }
];
const catalogue = [
  { sku_id: 'TEST_STOCK_SKU_50', parfum_code: 'OC', parfum_nom: 'Orange Cannelle', format_cl: 50,
    actif: true, visible_webapp: true, vendable_seul: true, composable_coffret: true, ordre_affichage: 1,
    _server_revision: 1 },
  { sku_id: 'TEST_STOCK_SKU_20', parfum_code: 'VT', parfum_nom: 'Vanille Tonka', format_cl: 20,
    actif: true, visible_webapp: true, vendable_seul: true, composable_coffret: true, ordre_affichage: 2,
    _server_revision: 1 }
];
const makeFixture = (kind) => {
  const missionsStock = kind === 'create' ? [] : [{
    mission_id: 'TEST_SHARED_STOCK_01', nom: 'Stock partagé de test', date_debut: '2026-12-06',
    date_fin: '2026-12-08', statut: kind === 'active' ? 'en_cours' : 'pret', stock_prepare: true,
    responsable_user_id: adminId, total_bouteilles_preparees: 4, total_50cl_prepare: 4,
    total_20cl_prepare: 0, parfums_prepare_count: 1, _server_revision: 4
  }];
  const journees = kind === 'create' ? [
    { journee_id: 'TEST_DAY_STOCK_A', mission_id: events[0].mission_id, date: '2026-12-08',
      statut: 'prevu', _server_revision: 1 },
    { journee_id: 'TEST_DAY_STOCK_B', mission_id: events[1].mission_id, date: '2026-12-09',
      statut: 'prevu', _server_revision: 1 }
  ] : [
    { journee_id: 'TEST_DAY_STOCK_A', mission_id: events[0].mission_id,
      stock_mission_id: 'TEST_SHARED_STOCK_01', date: '2026-12-06',
      statut: kind === 'active' ? 'en_cours' : 'pret', _server_revision: 2 },
    { journee_id: 'TEST_DAY_STOCK_B', mission_id: events[1].mission_id,
      stock_mission_id: '', date: '2026-12-08', statut: 'prevu', _server_revision: 3 }
  ];
  const existingPreparation = {
    mouvement_stock_id: 'TEST_PREPARATION_STOCK_50', mission_id: 'TEST_SHARED_STOCK_01',
    stock_mission_id: 'TEST_SHARED_STOCK_01', journee_id: 'TEST_DAY_STOCK_A',
    type_mouvement: 'PREPARATION', sens: 'ENTREE', sku_id: 'TEST_STOCK_SKU_50',
    parfum_code: 'OC', parfum_nom: 'Orange Cannelle', format_cl: 50,
    quantite: 4, statut: 'valide', source: 'PREPARATION_STOCK', _server_revision: 2
  };
  const mouvementsStock = kind === 'create' ? [] : kind === 'duplicates' ? [
    { ...existingPreparation, mouvement_stock_id: 'TEST_PREPARATION_CANCELLED', quantite: 0, statut: 'annule', _server_revision: 1 },
    { ...existingPreparation, mouvement_stock_id: 'TEST_PREPARATION_DUPLICATE_1', quantite: 2, _server_revision: 2 },
    { ...existingPreparation, mouvement_stock_id: 'TEST_PREPARATION_DUPLICATE_2', quantite: 3, _server_revision: 3 }
  ] : [existingPreparation];
  return {
    catalogue, missionsStock, journees, missions: events, mouvementsStock
  };
};

async function mockWorker(page, { kind = 'create', role = 'admin' } = {}) {
  const calls = [];
  const fixture = makeFixture(kind);
  let offline = false;
  const cors = {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, x-request-id',
    'access-control-max-age': '600', vary: 'Origin'
  };
  await page.route('**/*', async route => {
    const origin = new URL(route.request().url()).origin;
    if (origin !== appOrigin && origin !== workerOrigin) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  });
  await page.route(workerOrigin + '/**', async route => {
    if (offline) {
      await route.abort('internetdisconnected');
      return;
    }
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    calls.push({ method: request.method(), pathname: url.pathname, tables: url.searchParams.get('tables') });
    if (url.pathname === '/api/v3/auth/login') {
      const body = JSON.parse(request.postData() || '{}');
      await route.fulfill({
        status: 200, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true, access_token: accessToken, token_type: 'Bearer',
          expires_at: new Date(Date.now() + 3600000).toISOString(),
          authenticated_user: { user_id: body.user_id, nom: 'Profil de test', role }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/core-data') {
      expect(request.method()).toBe('GET');
      expect(request.headers().authorization).toBe('Bearer ' + accessToken);
      expect(url.searchParams.get('include_revisions')).toBe('1');
      const table = url.searchParams.get('tables');
      const rows = fixture[table] || [];
      await route.fulfill({
        status: 200, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'private, no-store' },
        body: JSON.stringify({
          ok: true, api_mode: 'getCoreData', [table]: rows,
          pagination: { [table]: { limit: 500, has_more: false, next_cursor: null } }
        })
      });
      return;
    }
    await route.fulfill({
      status: 404, headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'not_found' })
    });
  });
  return { calls, fixture, setOffline(value) { offline = Boolean(value); } };
}

async function signIn(page, userId = adminId) {
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
}

async function openStockPrep(page, query = '') {
  await page.goto('preparation-stock-v3.html?backend=v3' + query);
  await signIn(page);
  await expect(page.locator('#v3StockPrepApp')).toBeVisible();
}

test('préparation V3 crée une mission partagée multi-évènements dans IndexedDB sans POST métier', async ({ page }) => {
  const { calls } = await mockWorker(page, { kind: 'create' });
  await openStockPrep(page, '&journee_id=TEST_DAY_STOCK_A');
  await page.locator('#v3StockMissionName').fill('Stock partagé Lyon et Villeurbanne');
  await page.locator('[data-v3-stock-day="TEST_DAY_STOCK_B"]').check();
  await page.locator('[data-v3-stock-qty="TEST_STOCK_SKU_50"]').fill('3');
  await page.locator('#v3StockPrepValidate').click();
  await expect(page.locator('#v3StockPrepStatus')).toContainText('1 opération(s) en attente');

  const saved = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [missions, days, movements, operations] = await Promise.all([
      db.getAll('missions_stock'), db.getAll('journees_vente'),
      db.getAll('mouvements_stock'), db.getAll('pending_operations')
    ]);
    return { missions, days, movements, operations, localKeys: Object.keys(localStorage) };
  });
  expect(saved.missions).toHaveLength(1);
  expect(saved.missions[0]).toMatchObject({
    nom: 'Stock partagé Lyon et Villeurbanne', statut: 'pret', stock_prepare: true,
    total_bouteilles_preparees: 3, total_50cl_prepare: 3, total_20cl_prepare: 0
  });
  const stockId = saved.missions[0].mission_id;
  expect(stockId).toMatch(/^STK_V3_/);
  expect(saved.days).toHaveLength(2);
  expect(saved.days.find(row => row.journee_id === 'TEST_DAY_STOCK_A')).toMatchObject({
    mission_id: events[0].mission_id, stock_mission_id: stockId, statut: 'pret'
  });
  expect(saved.days.find(row => row.journee_id === 'TEST_DAY_STOCK_B')).toMatchObject({
    mission_id: events[1].mission_id, stock_mission_id: stockId, statut: 'pret'
  });
  expect(saved.movements).toHaveLength(1);
  expect(saved.movements[0]).toMatchObject({
    stock_mission_id: stockId, journee_id: 'TEST_DAY_STOCK_A',
    type_mouvement: 'PREPARATION', sens: 'ENTREE', sku_id: 'TEST_STOCK_SKU_50',
    quantite: 3, statut: 'valide'
  });
  expect(saved.operations).toHaveLength(1);
  expect(saved.operations[0]).toMatchObject({ type: 'stock-preparation.save', state: 'pending' });
  expect(saved.operations[0].payload.journees).toHaveLength(2);
  expect(saved.operations[0].payload.mouvements).toHaveLength(1);
  expect(saved.localKeys).toEqual([]);
  expect(calls.filter(call => call.method === 'POST').map(call => call.pathname)).toEqual(['/api/v3/auth/login']);
});

test('report puis réapprovisionnement reste rattaché au jour choisi sans mouvement de report', async ({ page }) => {
  const { calls } = await mockWorker(page, { kind: 'existing' });
  await openStockPrep(page, '&stock_mission_id=TEST_SHARED_STOCK_01&journee_id=TEST_DAY_STOCK_B');
  await page.locator('[data-v3-stock-mode="carry"]').click();
  await expect(page.locator('[data-v3-stock-day="TEST_DAY_STOCK_A"]')).not.toBeChecked();
  await expect(page.locator('[data-v3-stock-day="TEST_DAY_STOCK_B"]')).toBeChecked();
  await page.locator('#v3StockPrepCarry').click();
  await expect(page.locator('#v3StockPrepStatus')).toContainText('1 opération(s) en attente');

  await page.locator('[data-v3-stock-mode="restock"]').click();
  await expect(page.locator('[data-v3-stock-day="TEST_DAY_STOCK_B"]')).toBeChecked();
  await page.locator('[data-v3-stock-qty="TEST_STOCK_SKU_50"]').fill('2');
  await page.locator('[data-v3-stock-day="TEST_DAY_STOCK_A"]').check();
  await page.locator('#v3StockPrepRestock').click();
  await expect(page.locator('#v3StockPrepStatus')).toContainText('une seule journée');
  await page.locator('[data-v3-stock-day="TEST_DAY_STOCK_A"]').uncheck();
  await page.locator('#v3StockPrepRestock').click();
  await expect(page.locator('#v3StockPrepStatus')).toContainText('1 opération(s) en attente');

  const saved = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [days, movements, operations] = await Promise.all([
      db.getAll('journees_vente'), db.getAll('mouvements_stock'), db.getAll('pending_operations')
    ]);
    return { days, movements, operations };
  });
  expect(saved.days.find(row => row.journee_id === 'TEST_DAY_STOCK_B')).toMatchObject({
    mission_id: events[1].mission_id, stock_mission_id: 'TEST_SHARED_STOCK_01'
  });
  expect(saved.movements).toHaveLength(2);
  expect(saved.movements.find(row => row.mouvement_stock_id === 'TEST_PREPARATION_STOCK_50')).toMatchObject({
    type_mouvement: 'PREPARATION', journee_id: 'TEST_DAY_STOCK_A', quantite: 4
  });
  expect(saved.movements.find(row => row.type_mouvement === 'REAPPROVISIONNEMENT')).toMatchObject({
    stock_mission_id: 'TEST_SHARED_STOCK_01', journee_id: 'TEST_DAY_STOCK_B',
    quantite: 2, statut: 'valide'
  });
  expect(saved.operations).toHaveLength(1);
  expect(saved.operations[0]).toMatchObject({ type: 'stock-preparation.save', state: 'pending' });
  expect(saved.operations[0].payload.journees).toHaveLength(1);
  expect(saved.operations[0].payload.journees[0]).toMatchObject({
    journee_id: 'TEST_DAY_STOCK_B', mission_id: events[1].mission_id
  });
  expect(saved.operations[0].payload.mouvements).toHaveLength(1);
  expect(saved.operations[0].payload.mouvements[0]).toMatchObject({
    type_mouvement: 'REAPPROVISIONNEMENT', journee_id: 'TEST_DAY_STOCK_B'
  });
  expect(calls.filter(call => call.method === 'POST').map(call => call.pathname)).toEqual(['/api/v3/auth/login']);
});

test('la correction annule les doublons de préparation avant de garder un SKU actif', async ({ page }) => {
  const { calls } = await mockWorker(page, { kind: 'duplicates' });
  await openStockPrep(page, '&stock_mission_id=TEST_SHARED_STOCK_01&journee_id=TEST_DAY_STOCK_A');
  await page.locator('[data-v3-stock-qty="TEST_STOCK_SKU_50"]').fill('5');
  await page.locator('#v3StockPrepValidate').click();
  await expect(page.locator('#v3StockPrepStatus')).toContainText('1 opération(s) en attente');

  const saved = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [movements, operations] = await Promise.all([
      db.getAll('mouvements_stock'), db.getAll('pending_operations')
    ]);
    return { movements, operations };
  });
  const active = saved.movements.filter(row => row.sku_id === 'TEST_STOCK_SKU_50' &&
    row.type_mouvement === 'PREPARATION' && !['annule', 'annulee'].includes(String(row.statut).toLowerCase()));
  expect(active).toHaveLength(1);
  expect(active[0]).toMatchObject({ mouvement_stock_id: 'TEST_PREPARATION_DUPLICATE_1', quantite: 5, statut: 'valide' });
  expect(saved.movements.find(row => row.mouvement_stock_id === 'TEST_PREPARATION_DUPLICATE_2')).toMatchObject({
    quantite: 0, statut: 'annule'
  });
  expect(saved.operations).toHaveLength(1);
  expect(saved.operations[0].payload.mouvements).toHaveLength(2);
  expect(saved.operations[0].payload.mouvements.filter(row => row.statut === 'annule')).toHaveLength(1);
  expect(calls.filter(call => call.method === 'POST').map(call => call.pathname)).toEqual(['/api/v3/auth/login']);
});

test('stock en cours bloque la correction initiale et garde le réapprovisionnement disponible', async ({ page }) => {
  const { calls } = await mockWorker(page, { kind: 'active' });
  await openStockPrep(page, '&stock_mission_id=TEST_SHARED_STOCK_01&journee_id=TEST_DAY_STOCK_A');
  await expect(page.locator('#v3StockPrepSaveDraft')).toBeDisabled();
  await expect(page.locator('#v3StockPrepValidate')).toBeDisabled();
  await page.locator('[data-v3-stock-mode="restock"]').click();
  await expect(page.locator('#v3StockPrepRestock')).toBeEnabled();
  expect(calls.filter(call => call.method === 'POST').map(call => call.pathname)).toEqual(['/api/v3/auth/login']);
});

test('un vendeur ne lit aucune table de préparation réservée à l’administration', async ({ page }) => {
  const { calls } = await mockWorker(page, { kind: 'create', role: 'vendeur' });
  await page.goto('preparation-stock-v3.html?backend=v3');
  await signIn(page, sellerId);
  await expect(page.locator('#v3StockPrepDenied')).toBeVisible();
  expect(calls.filter(call => call.pathname === '/api/v3/core-data')).toHaveLength(0);
});

test.describe('reprise du shell V3 hors ligne', () => {
  test.use({ serviceWorkers: 'allow' });

  test('la page stock reprend son shell et un brouillon IndexedDB après rechargement hors ligne', async ({ page }) => {
  test.setTimeout(60000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error?.message || error)));
  const mock = await mockWorker(page, { kind: 'create' });
  await openStockPrep(page, '&journee_id=TEST_DAY_STOCK_A');
  await page.locator('#v3StockMissionName').fill('Brouillon hors ligne');
  await page.locator('[data-v3-stock-qty="TEST_STOCK_SKU_50"]').fill('2');
  await page.locator('#v3StockPrepSaveDraft').click();
  await expect(page.locator('#v3StockPrepStatus')).toContainText('1 opération(s) en attente');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  const userInput = page.locator('#v3AuthUserId');
  const keyInput = page.locator('#v3AuthAccessKey');
  await userInput.fill(adminId);
  await keyInput.fill(accessKey);
  const loginInputState = await page.evaluate(() => {
    const userId = document.getElementById('v3AuthUserId')?.value || '';
    const accessKey = document.getElementById('v3AuthAccessKey')?.value || '';
    return {
      userIdLength: userId.length,
      keyLength: accessKey.length,
      keyPatternValid: /^[A-Za-z0-9_-]{43}$/.test(accessKey),
      userIdInputType: document.getElementById('v3AuthUserId')?.type || '',
      keyInputType: document.getElementById('v3AuthAccessKey')?.type || '',
      formHidden: document.getElementById('v3AuthForm')?.hidden
    };
  });
  console.log('STOCK_PREPARATION_RELOAD_LOGIN_INPUT=' + JSON.stringify(loginInputState));
  await expect(userInput).toHaveValue(adminId);
  await expect(keyInput).toHaveValue(accessKey);
  await page.locator('#v3AuthSubmit').click();
  try {
    await expect(page.locator('#v3StockPrepApp')).toBeVisible({ timeout: 8000 });
  } catch (error) {
    const pageState = await page.evaluate(async () => {
      const getText = id => document.getElementById(id)?.textContent?.trim() || '';
      const storage = window.LugdurumStorageV3?.create?.();
      const counts = {};
      if (storage?.getAll) {
        for (const store of ['catalogue', 'missions_stock', 'journees_vente', 'missions_vente',
          'mouvements_stock', 'pending_operations']) {
          try { counts[store] = (await storage.getAll(store, { limit: 5000 })).length; }
          catch (failure) { counts[store] = String(failure?.message || failure); }
        }
      }
      return {
        authPanelHidden: document.getElementById('v3AuthPanel')?.hidden,
        authFormHidden: document.getElementById('v3AuthForm')?.hidden,
        authStatus: getText('v3AuthStatus'),
        appHidden: document.getElementById('v3StockPrepApp')?.hidden,
        deniedHidden: document.getElementById('v3StockPrepDenied')?.hidden,
        source: getText('v3StockPrepSource'),
        appStatus: getText('v3StockPrepStatus'),
        counts,
        apiLoaded: Boolean(window.LugdurumAPI),
        storageLoaded: Boolean(window.LugdurumStorageV3)
      };
    });
    console.log('STOCK_PREPARATION_RELOAD_DIAGNOSTIC=' + JSON.stringify({
      loginInputState, pageState, pageErrors, requests: mock.calls
    }));
    throw error;
  }
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  mock.setOffline(true);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('#v3AuthOffline')).toBeVisible();
  await page.locator('#v3AuthOffline').click();
  await expect(page.locator('#v3StockPrepApp')).toBeVisible();
  await expect(page.locator('#v3StockPrepSource')).toContainText('données IndexedDB');
  await page.locator('[data-v3-stock-qty="TEST_STOCK_SKU_50"]').fill('3');
  await page.locator('#v3StockPrepValidate').click();
  await expect(page.locator('#v3StockPrepStatus')).toContainText('1 opération(s) en attente');
  const saved = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [missions, days, movements, operations] = await Promise.all([
      db.getAll('missions_stock'), db.getAll('journees_vente'),
      db.getAll('mouvements_stock'), db.getAll('pending_operations')
    ]);
    return { missions, days, movements, operations, localKeys: Object.keys(localStorage) };
  });
  expect(saved.missions).toHaveLength(1);
  expect(saved.missions[0]).toMatchObject({ nom: 'Brouillon hors ligne', stock_prepare: true, total_bouteilles_preparees: 3 });
  expect(saved.movements).toHaveLength(1);
  expect(saved.movements[0]).toMatchObject({ type_mouvement: 'PREPARATION', quantite: 3, statut: 'valide' });
  expect(saved.operations).toHaveLength(1);
  expect(saved.operations[0]).toMatchObject({ type: 'stock-preparation.save', state: 'pending' });
  expect(saved.operations[0].payload.mission_stock.stock_prepare).toBe(true);
  expect(saved.localKeys).toEqual([]);
  expect(mock.calls.filter(call => call.method === 'POST').map(call => call.pathname)).toEqual(['/api/v3/auth/login', '/api/v3/auth/login']);
  });
});
