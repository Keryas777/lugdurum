const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

const appOrigin = 'http://127.0.0.1:4173';
const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const userId = 'TEST_ADMIN_PRODUCTION';
const accessKey = 'P'.repeat(43);
const accessToken = 'synthetic.production.signature';
const tables = [
  'recettes', 'recettes_ingredients', 'ingredients', 'cuvees',
  'cuvees_ingredients_reels', 'matieres_premieres', 'matieres_lots',
  'cuvees_matieres_consommees', 'mouvements_matieres'
];
const cors = {
  'access-control-allow-origin': appOrigin,
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '600',
  vary: 'Origin'
};

async function openProductionPage(page, pagePath, options = {}) {
  const calls = [];
  const fixture = Object.fromEntries(tables.map((table) => [table, []]));
  Object.assign(fixture, options.data || {});

  await page.route('**/*', async (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin !== appOrigin && origin !== workerOrigin) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  });
  await page.route(workerOrigin + '/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    calls.push({ method: request.method(), pathname: url.pathname, body: request.postData() });
    if (url.pathname === '/api/v3/auth/login') {
      const login = JSON.parse(request.postData() || '{}');
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true,
          access_token: accessToken,
          token_type: 'Bearer',
          expires_at: new Date(Date.now() + 3600000).toISOString(),
          authenticated_user: {
            user_id: login.user_id,
            nom: 'Compte de test',
            role: options.role || 'admin'
          }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/core-data') {
      expect(request.method()).toBe('GET');
      expect(request.headers().authorization).toBe('Bearer ' + accessToken);
      const requested = (url.searchParams.get('tables') || '').split(',').filter(Boolean);
      const response = { ok: true, pagination: {} };
      const fixtureAliases = {
        recettesIngredients: 'recettes_ingredients',
        cuveesIngredientsReels: 'cuvees_ingredients_reels',
        matieresPremieres: 'matieres_premieres',
        matieresLots: 'matieres_lots',
        cuveesMatieresConsommees: 'cuvees_matieres_consommees',
        mouvementsMatieres: 'mouvements_matieres'
      };
      for (const table of requested) {
        const fixtureTable = fixtureAliases[table] || table;
        const rows = fixture[table] || fixture[fixtureTable] || [];
        const pagination = { has_more: false, next_cursor: '' };
        response[table] = rows;
        response[fixtureTable] = rows;
        response.pagination[table] = pagination;
        response.pagination[fixtureTable] = pagination;
      }
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'private, no-store' },
        body: JSON.stringify(response)
      });
      return;
    }
    await route.fulfill({
      status: 404,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'not_found' })
    });
  });

  await page.goto(pagePath + '?backend=v3');
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  return calls;
}

async function readProductionStores(page, names) {
  return page.evaluate(async (storeNames) => {
    const storage = window.LugdurumStorageV3.create();
    await storage.open();
    const result = {};
    for (const name of storeNames) result[name] = await storage.getAll(name);
    return { ...result, localKeys: Object.keys(localStorage) };
  }, names);
}

function expectNoBusinessPost(calls) {
  expect(calls.filter((call) => call.method === 'POST' && call.pathname !== '/api/v3/auth/login')).toEqual([]);
}

test('recettes V3 conserve en un seul lot IndexedDB la recette et son nouvel ingrédient', async ({ page }) => {
  const calls = await openProductionPage(page, 'recipes-v3.html');
  await expect(page.locator('#v3ProductionApp')).toBeVisible();

  await expect(page.locator('#v3ProductionSource')).toContainText('Lecture Worker/D1');
  await page.locator('.v3pInlineIngredient summary').click();
  await page.locator('#v3NewIngredientName').fill('Ananas de test');
  await page.locator('#v3NewIngredientCategory').fill('fruit');
  await page.locator('#v3NewIngredientUnit').fill('g');
  await page.locator('#v3NewIngredientCost').fill('0.02');
  await page.locator('#v3NewIngredientSubmit').click();
  const ingredientRow = page.locator('.v3pIngredientRow').first();
  await expect(ingredientRow.locator('[data-field="unite"]')).toHaveValue('g');

  await page.locator('#v3RecipeName').fill('Recette ananas test');
  await page.locator('#v3RecipeCode').fill('TEST_ANANAS');
  await page.locator('#v3RecipeFlavor').fill('Ananas test');
  await ingredientRow.locator('[data-field="quantite_par_litre_rhum"]').fill('12');
  await page.locator('#v3RecipeForm button[type="submit"]').click();

  await expect(page.locator('#v3ProductionStatus')).toContainText('Elle reste locale');
  const saved = await readProductionStores(page, [
    'recettes', 'ingredients', 'recettes_ingredients', 'pending_operations'
  ]);
  expect(saved.recettes).toHaveLength(1);
  expect(saved.recettes[0]).toMatchObject({ nom: 'Recette ananas test', parfum_code: 'TEST_ANANAS' });
  expect(saved.ingredients).toHaveLength(1);
  expect(saved.ingredients[0]).toMatchObject({
    nom: 'Ananas de test', unite_defaut: 'g', cout_unitaire_estime: 0.02
  });
  expect(saved.recettes_ingredients).toHaveLength(1);
  expect(saved.recettes_ingredients[0]).toMatchObject({
    recette_id: saved.recettes[0].recette_id,
    ingredient_id: saved.ingredients[0].ingredient_id,
    quantite_par_litre_rhum: 12,
    unite: 'g'
  });
  expect(saved.pending_operations.filter((operation) => operation.type === 'production.save')).toHaveLength(1);
  expect(saved.localKeys).toEqual([]);
  expectNoBusinessPost(calls);
});

test('matières V3 conserve atomiquement la matière, le lot et le mouvement d’achat dans IndexedDB', async ({ page }) => {
  const calls = await openProductionPage(page, 'materials-v3.html');
  await expect(page.locator('#v3ProductionApp')).toBeVisible();

  await page.locator('#v3MaterialName').fill('Rhum de test');
  await page.locator('#v3MaterialCategory').fill('rhum');
  await page.locator('#v3MaterialUnit').fill('L');
  await page.locator('#v3LotName').fill('Lot décembre test');
  await page.locator('#v3LotSupplier').fill('Fournisseur de test');
  await page.locator('#v3LotInitialQty').fill('10');
  await page.locator('#v3LotTotalCost').fill('100');
  await page.locator('#v3LotInvoice').fill('TEST-FACTURE-001');
  await page.locator('#v3MaterialLotForm button[type="submit"]').click();

  await expect(page.locator('#v3ProductionStatus')).toContainText('restent locaux');
  const saved = await readProductionStores(page, [
    'matieres_premieres', 'matieres_lots', 'mouvements_matieres', 'pending_operations'
  ]);
  expect(saved.matieres_premieres).toHaveLength(1);
  expect(saved.matieres_premieres[0]).toMatchObject({
    nom: 'Rhum de test', categorie: 'rhum', unite_stock: 'L'
  });
  expect(saved.matieres_lots).toHaveLength(1);
  expect(saved.matieres_lots[0]).toMatchObject({
    matiere_id: saved.matieres_premieres[0].matiere_id,
    quantite_initiale: 10,
    quantite_restante: 10,
    cout_total: 100,
    cout_unitaire: 10
  });
  expect(saved.mouvements_matieres).toHaveLength(1);
  expect(saved.mouvements_matieres[0]).toMatchObject({
    lot_id: saved.matieres_lots[0].lot_id,
    type_mouvement: 'achat',
    quantite: 10,
    unite: 'L'
  });
  expect(saved.pending_operations.filter((operation) => operation.type === 'production.save')).toHaveLength(1);
  expect(saved.localKeys).toEqual([]);
  expectNoBusinessPost(calls);
});

test('cuvées V3 calcule les quantités réelles, les formats mixtes et garde un bundle local', async ({ page }) => {
  const recipe = {
    recette_id: 'TEST_RECETTE_CUVEE_001',
    nom: 'Recette cuvée de test',
    parfum_code: 'TEST_CUVEE',
    parfum_nom: 'Cuvée test',
    version: '1',
    statut: 'active',
    volume_reference_l: 1,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    _server_revision: 2
  };
  const ingredient = {
    ingredient_id: 'TEST_INGREDIENT_CUVEE_001',
    nom: 'Fruit de test',
    categorie: 'fruit',
    unite_defaut: 'g',
    cout_unitaire_estime: 0.02,
    fournisseur_defaut: 'Fournisseur test',
    actif: true,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    _server_revision: 4
  };
  const recipeLine = {
    recette_ingredient_id: 'TEST_RECETTE_INGREDIENT_001',
    recette_id: recipe.recette_id,
    ingredient_id: ingredient.ingredient_id,
    nom_ingredient: ingredient.nom,
    categorie: ingredient.categorie,
    quantite_par_litre_rhum: 10,
    unite: 'g',
    ordre_affichage: 1,
    obligatoire: true,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    _server_revision: 3
  };
  const calls = await openProductionPage(page, 'cuvees-v3.html', {
    data: {
      recettes: [recipe],
      ingredients: [ingredient],
      recettes_ingredients: [recipeLine]
    }
  });
  await expect(page.locator('#v3ProductionApp')).toBeVisible();
  await expect(page.locator('#v3ProductionSource')).toContainText('Lecture Worker/D1');
  await expect(page.locator('#v3CuveeRecipe option[value="' + recipe.recette_id + '"]')).toHaveCount(1);
  await page.locator('#v3CuveeRecipe').selectOption(recipe.recette_id);
  await page.locator('#v3CuveeRumVolume').fill('10');
  const planned = page.locator('.v3pCuveeIngredientRow [data-planned]');
  await expect(planned).toHaveText('100');

  await page.locator('#v3CuveeName').fill('Cuvée test 10 L');
  await page.locator('#v3CuveeFormat').selectOption('mixte');
  await page.locator('#v3CuveeBottles50').fill('5');
  await page.locator('#v3CuveeBottles20').fill('6');
  await page.locator('.v3pCuveeIngredientRow [data-actual]').fill('110');
  await page.locator('#v3CuveeForm button[type="submit"]').click();

  await expect(page.locator('#v3ProductionStatus')).toContainText('synchronisation serveur reste verrouillée');
  const saved = await readProductionStores(page, [
    'cuvees', 'cuvees_ingredients_reels', 'pending_operations'
  ]);
  expect(saved.cuvees).toHaveLength(1);
  expect(saved.cuvees[0]).toMatchObject({
    recette_id: recipe.recette_id,
    nombre_bouteilles_50: 5,
    nombre_bouteilles_20: 6,
    nombre_bouteilles_total: 11,
    cout_ingredients_specifiques: 2.2,
    cout_total: 2.2
  });
  expect(saved.cuvees_ingredients_reels).toHaveLength(1);
  expect(saved.cuvees_ingredients_reels[0]).toMatchObject({
    cuvee_id: saved.cuvees[0].cuvee_id,
    quantite_prevue: 100,
    quantite_reelle: 110,
    cout_total_reel: 2.2,
    unite: 'g'
  });
  expect(saved.pending_operations.filter((operation) => operation.type === 'production.save')).toHaveLength(1);
  expect(saved.localKeys).toEqual([]);
  expectNoBusinessPost(calls);
});

test('cuvée confirmée peut être archivée localement sans rejouer les mouvements de matières', async ({ page }) => {
  const cuvee = {
    cuvee_id: 'TEST_CUVEE_CONFIRMED_001',
    recette_id: 'TEST_RECIPE_001',
    nom: 'Cuvée confirmée de test',
    parfum_nom: 'Figue test',
    statut: 'brouillon',
    date_lancement: '2026-12-01',
    cout_total: 12.5,
    closed_at: '',
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    _server_revision: 4
  };
  const calls = await openProductionPage(page, 'cuvees-v3.html', { data: { cuvees: [cuvee] } });
  await expect(page.locator('#v3ProductionApp')).toBeVisible();
  const archive = page.locator('[data-cuvee-archive="TEST_CUVEE_CONFIRMED_001"]');
  await expect(archive).toBeVisible();
  await archive.click();

  await expect(page.locator('#v3ProductionStatus')).toContainText('Aucun mouvement de matière n’a été rejoué');
  const saved = await readProductionStores(page, [
    'cuvees', 'mouvements_matieres', 'cuvees_matieres_consommees', 'pending_operations'
  ]);
  expect(saved.cuvees).toHaveLength(1);
  expect(saved.cuvees[0]).toMatchObject({
    cuvee_id: 'TEST_CUVEE_CONFIRMED_001',
    statut: 'archivee',
    _server_revision: 4,
    _v3_sync_state: 'pending'
  });
  expect(Date.parse(saved.cuvees[0].closed_at)).not.toBeNaN();
  const operation = saved.pending_operations.find((item) => item.type === 'production.save');
  expect(operation).toBeTruthy();
  expect(operation.payload.bundle_type).toBe('cuvee');
  expect(operation.payload.rows).toHaveLength(1);
  expect(operation.payload.rows[0]).toMatchObject({
    table: 'cuvees',
    expected_revision: 4,
    row: { cuvee_id: 'TEST_CUVEE_CONFIRMED_001', statut: 'archivee' }
  });
  expect(saved.mouvements_matieres).toEqual([]);
  expect(saved.cuvees_matieres_consommees).toEqual([]);
  expectNoBusinessPost(calls);
});

test('brouillon de cuvée non confirmé ne propose pas un archivage serveur', async ({ page }) => {
  const cuvee = {
    cuvee_id: 'TEST_CUVEE_PENDING_001',
    nom: 'Brouillon de test',
    statut: 'brouillon',
    date_lancement: '2026-12-01',
    _server_revision: 0,
    _v3_sync_state: 'pending'
  };
  const calls = await openProductionPage(page, 'cuvees-v3.html', { data: { cuvees: [cuvee] } });
  await expect(page.locator('#v3ProductionApp')).toBeVisible();
  await expect(page.locator('[data-cuvee-archive="TEST_CUVEE_PENDING_001"]')).toHaveCount(0);
  await expect(page.locator('#v3CuveeList')).toContainText('Archivage après confirmation dans D1');
  expectNoBusinessPost(calls);
});

test('production V3 refuse le rôle vendeur avant toute lecture métier', async ({ page }) => {
  const calls = await openProductionPage(page, 'recipes-v3.html', { role: 'vendeur' });
  await expect(page.locator('#v3ProductionDenied')).toBeVisible();
  expect(calls.some((call) => call.pathname === '/api/v3/core-data')).toBe(false);
  expect(calls.filter((call) => call.method === 'POST' && call.pathname !== '/api/v3/auth/login')).toEqual([]);
});
