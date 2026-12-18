const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
const accessToken = 'synthetic.header.signature';
const accessKey = 'H'.repeat(43);
const userId = 'TEST_USER_JEROME';
const eventId = 'TEST_EVENT_PREPROD_01';
const dayId = 'TEST_DAY_PREPROD_20261206_01';
const stockId = 'TEST_STOCK_PREPROD_01';

test('vente rapide V3 conserve un cadeau 20 cL et calcule la remise au centime', async ({ page }) => {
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
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/v3/reference-changes') {
      const headers = { 'access-control-allow-origin': request.headers().origin || appOrigin,
        'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization, content-type',
        'content-type': 'application/json' };
      return route.fulfill({ status: request.method() === 'OPTIONS' ? 204 : 200, headers,
        body: request.method() === 'OPTIONS' ? '' : JSON.stringify({ ok: true, records: {}, next_cursor: 0, has_more: false }) });
    }
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    if (url.pathname === '/api/v3/auth/login') {
      await route.fulfill({
        status: 200, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({ ok: true, access_token: accessToken, token_type: 'Bearer',
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          authenticated_user: { user_id: userId, nom: 'Préproduction', role: 'vendeur' } })
      });
      return;
    }
    if (url.pathname === '/api/v3/vente-rapide-data') {
      await route.fulfill({
        status: 200, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true, context_missing: false,
          journee: { journee_id: dayId, mission_id: eventId, stock_mission_id: stockId, date: '2026-12-06', jour_label: 'J1', statut: 'en_cours' },
          stockMission: { mission_id: stockId, nom: 'Stock de test', statut: 'pret' },
          linkedDays: [], stock_by_sku: {},
          catalogue: [{
            sku_id: 'TEST_VT_20', parfum_code: 'VT', parfum_nom: 'Vanille Tonka',
            format_cl: 20, gamme_tarif: 'CLASSIQUE', vendable_seul: true,
            composable_coffret: false, actif: true, visible_webapp: true, ordre_affichage: 1
          }, {
            sku_id: 'TEST_VT_50', parfum_code: 'VT', parfum_nom: 'Vanille Tonka',
            format_cl: 50, gamme_tarif: 'CLASSIQUE', vendable_seul: true,
            composable_coffret: false, actif: true, visible_webapp: true, ordre_affichage: 2
          }],
          offresVente: [{
            offre_id: 'TEST_BTL_50', libelle: 'Bouteille 50 cL', type_offre: 'bouteille',
            format_cl: 50, gamme_tarif: 'CLASSIQUE', prix_ttc: 32.99, prix_ht: 32.99,
            taux_tva: 0, actif: true
          }],
          transactions: [], resume: { ca_jour_ttc: 0, nb_transactions: 0, by_payment: {} }
        })
      });
      return;
    }
    await route.fulfill({ status: 404, headers: { ...cors, 'content-type': 'application/json' }, body: '{"ok":false,"error":"not_found"}' });
  });

  await page.goto('vente-rapide-v3.html?backend=v3&journee_id=' + dayId + '&stock_mission_id=' + stockId);
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3QuickSaleApp')).toBeVisible();
  await page.locator('[data-format="20"]').click();
  await page.locator('[data-add-sku="TEST_VT_20"]').click();
  await page.locator('[data-add-sku="TEST_VT_20"]').click();
  await expect(page.locator('#v3GrossTotal')).toContainText('30,00');
  await page.locator('[data-gift-sku="TEST_VT_20"]').click();
  await expect(page.locator('#v3GrossTotal')).toContainText('15,00');
  await expect(page.locator('#v3CartLines')).toContainText('Cadeau · 0 €');
  await expect(page.locator('#v3CartTotal')).toContainText('15,00');
  await page.locator('[data-format="50"]').click();
  await page.locator('[data-add-sku="TEST_VT_50"]').click();
  await expect(page.locator('#v3GrossTotal')).toContainText('47,99');
  await page.locator('#v3SaleDiscount').fill('48,00');
  await expect(page.locator('#v3SaveSale')).toBeDisabled();
  await page.locator('#v3SaleDiscount').fill('2,99');
  await expect(page.locator('#v3CartTotal')).toContainText('45,00');
  await expect(page.locator('#v3SaveSale')).toBeEnabled();
  await page.locator('#v3SaveSale').click();
  await expect(page.locator('#v3SaleStatus')).toContainText('en attente de synchronisation');
  const persisted = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [transactions, lines, movements] = await Promise.all([
      db.getAll('transactions'), db.getAll('ventes_lignes'), db.getAll('mouvements_stock')
    ]);
    return { transactions, lines, movements };
  });
  expect(persisted.transactions).toHaveLength(1);
  expect(persisted.transactions[0]).toMatchObject({
    total_catalogue_ttc: 47.99, total_encaisse_ttc: 45, remise_totale: 2.99,
    motif_remise: 'Remise manuelle', montant_esp: 45, mode_paiement: 'ESP'
  });
  expect(persisted.lines).toHaveLength(3);
  expect(persisted.lines.map(line => line.total_catalogue_ligne_ttc)).toEqual([15, 0, 32.99]);
  expect(persisted.lines.find(line => line.note.includes('Cadeau'))).toMatchObject({
    sku_id: 'TEST_VT_20', quantite: 1, prix_unitaire_ttc: 0,
    total_catalogue_ligne_ttc: 0
  });
  expect(persisted.movements).toHaveLength(3);
  expect(persisted.movements.reduce((sum, movement) => sum + movement.quantite, 0)).toBe(3);
});

test('vente rapide V3 compose les coffrets 3 et 6 et préserve offres et suppléments', async ({ page }) => {
  test.setTimeout(30000);
  const cors = {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, x-request-id',
    'access-control-max-age': '600',
    vary: 'Origin'
  };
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
    if (url.pathname === '/api/v3/reference-changes') {
      const headers = { 'access-control-allow-origin': request.headers().origin || appOrigin,
        'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization, content-type',
        'content-type': 'application/json' };
      return route.fulfill({ status: request.method() === 'OPTIONS' ? 204 : 200, headers,
        body: request.method() === 'OPTIONS' ? '' : JSON.stringify({ ok: true, records: {}, next_cursor: 0, has_more: false }) });
    }
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    if (url.pathname === '/api/v3/auth/login') {
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true, access_token: accessToken, token_type: 'Bearer',
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          authenticated_user: { user_id: userId, nom: 'Préproduction', role: 'vendeur' }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/vente-rapide-data') {
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true, context_missing: false,
          journee: { journee_id: dayId, mission_id: eventId, stock_mission_id: stockId, date: '2026-12-06', jour_label: 'J1', statut: 'en_cours' },
          stockMission: { mission_id: stockId, nom: 'Stock de test', statut: 'pret' },
          linkedDays: [], stock_by_sku: {},
          catalogue: [{
            sku_id: 'TEST_PE_20', parfum_code: 'PE', parfum_nom: 'Passion Exotique',
            format_cl: 20, gamme_tarif: 'CLASSIQUE', vendable_seul: true,
            composable_coffret: true, actif: true, visible_webapp: true, ordre_affichage: 1
          }],
          offresVente: [{
            offre_id: 'TEST_BOX_3_20', libelle: 'Coffret test · 3 ×20 cL',
            type_offre: 'coffret', format_cl: 20, quantite_bouteilles: 3,
            prix_ttc: 39, prix_ht: 39, taux_tva: 0, actif: true,
            supplement_parfum_code: 'PE', supplement_unitaire_ttc: 1.5
          }, {
            offre_id: 'TEST_BOX_6_20', libelle: 'Coffret test · 6 ×20 cL',
            type_offre: 'coffret', format_cl: 20, quantite_bouteilles: 6,
            prix_ttc: 59.99, prix_ht: 59.99, taux_tva: 0, actif: true,
            supplement_parfum_code: 'PE', supplement_unitaire_ttc: 1.2
          }],
          transactions: [], resume: { ca_jour_ttc: 0, nb_transactions: 0, by_payment: {} }
        })
      });
      return;
    }
    await route.fulfill({ status: 404, headers: { ...cors, 'content-type': 'application/json' }, body: '{"ok":false,"error":"not_found"}' });
  });

  await page.goto(`vente-rapide-v3.html?backend=v3&journee_id=${dayId}&stock_mission_id=${stockId}`);
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3QuickSaleApp')).toBeVisible();
  await page.locator('[data-format="20"]').click();
  await page.locator('[data-product-mode="box"]').click();
  await expect(page.locator('[data-box-size="3"]')).toBeEnabled();
  await page.locator('[data-box-size="3"]').click();
  const component = page.locator('[data-add-box-sku="TEST_PE_20"]');
  await component.click();
  await component.click();
  await component.click();
  await expect(page.locator('#v3BoxProgress')).toContainText('3 / 3');
  await expect(page.locator('#v3BoxPrice')).toContainText('43,50');
  await page.locator('#v3AddBox').click();
  await expect(page.locator('#v3CartTotal')).toContainText('43,50');
  await expect(page.locator('#v3SaveSale')).toBeEnabled();
  await page.locator('#v3SaveSale').click();
  const readStoredSales = () => page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [transactions, lines, movements] = await Promise.all([
      db.getAll('transactions'), db.getAll('ventes_lignes'), db.getAll('mouvements_stock')
    ]);
    return { transactions, lines, movements };
  });
  await expect.poll(async () => (await readStoredSales()).transactions.length, { timeout: 20000 }).toBe(1);
  await expect(page.locator('#v3SaleStatus')).toContainText('en attente de synchronisation');
  const firstSale = await readStoredSales();
  expect(firstSale.transactions[0]).toMatchObject({ total_catalogue_ttc: 43.5, mode_paiement: 'ESP' });
  const threeBoxId = firstSale.transactions[0].transaction_id;
  const threeBoxLines = firstSale.lines.filter(line => line.transaction_id === threeBoxId);
  expect(threeBoxLines).toHaveLength(3);
  expect(threeBoxLines.map(line => line.offre_id)).toEqual(Array(3).fill('TEST_BOX_3_20'));
  expect(threeBoxLines.every(line => line.quantite === 1 && line.prix_unitaire_ttc === 14.5 &&
    line.conditionnement === 'BOX_3_20' && line.offre_libelle === 'Coffret test · 3 ×20 cL')).toBe(true);
  expect(firstSale.movements.filter(movement => movement.transaction_id === threeBoxId)).toHaveLength(3);

  await page.locator('[data-box-size="6"]').click();
  for (let index = 0; index < 6; index += 1) await component.click();
  await expect(page.locator('#v3BoxProgress')).toContainText('6 / 6');
  await expect(page.locator('#v3BoxPrice')).toContainText('67,19');
  await page.locator('#v3AddBox').click();
  await expect(page.locator('#v3CartTotal')).toContainText('67,19');
  await expect(page.locator('#v3SaveSale')).toBeEnabled();
  await page.locator('#v3SaveSale').click();
  await expect.poll(async () => (await readStoredSales()).transactions.length, { timeout: 20000 }).toBe(2);
  await expect(page.locator('#v3SaleStatus')).toContainText('en attente de synchronisation');
  const persisted = await readStoredSales();
  expect(persisted.transactions).toHaveLength(2);
  const sixBoxSale = persisted.transactions.find(transaction => transaction.total_catalogue_ttc === 67.19);
  expect(sixBoxSale).toMatchObject({ mode_paiement: 'ESP' });
  const sixBoxLines = persisted.lines.filter(line => line.transaction_id === sixBoxSale.transaction_id);
  expect(sixBoxLines).toHaveLength(6);
  expect(sixBoxLines.map(line => line.offre_id)).toEqual(Array(6).fill('TEST_BOX_6_20'));
  expect(sixBoxLines.slice(0, 5).every(line => line.quantite === 1 && line.prix_unitaire_ttc === 11.2 &&
    line.conditionnement === 'BOX_6_20' && line.offre_libelle === 'Coffret test · 6 ×20 cL')).toBe(true);
  expect(sixBoxLines[5]).toMatchObject({ prix_unitaire_ttc: 11.19, conditionnement: 'BOX_6_20' });
  expect(persisted.lines.reduce((sum, line) => sum + Math.round(line.total_catalogue_ligne_ttc * 100), 0)).toBe(11069);
  expect(persisted.movements).toHaveLength(9);
  expect(persisted.movements.reduce((sum, movement) => sum + movement.quantite, 0)).toBe(9);
});

test('vente rapide V3 lit le Worker puis enregistre une vente durable locale sans synchroniser ni lancer SumUp', async ({ page }) => {
  test.setTimeout(30000);
  const calls = [];
  const requestedUrls = [];
  const saleSyncBodies = [];
  await page.addInitScript(() => {
    localStorage.setItem('lugdurum_transactions_cache', 'legacy-sales-cache');
    localStorage.setItem('lugdurum_mouvements_stock', 'legacy-stock-cache');
    localStorage.setItem('lugdurum_pending_writes', JSON.stringify([{ action: 'v2-sentinel', payload: { marker: 'must-not-send' } }]));
    localStorage.setItem('lugdurum_last_sync_state', 'legacy-sync-state');
  });
  page.on('request', request => requestedUrls.push(request.url()));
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
    if (url.pathname === '/api/v3/reference-changes') {
      const headers = { 'access-control-allow-origin': request.headers().origin || appOrigin,
        'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization, content-type',
        'content-type': 'application/json' };
      return route.fulfill({ status: request.method() === 'OPTIONS' ? 204 : 200, headers,
        body: request.method() === 'OPTIONS' ? '' : JSON.stringify({ ok: true, records: {}, next_cursor: 0, has_more: false }) });
    }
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
    if (url.pathname === '/api/v3/sync/sales') {
      expect(request.method()).toBe('POST');
      expect(request.headers().authorization).toBe(`Bearer ${accessToken}`);
      saleSyncBodies.push(JSON.parse(request.postData() || '{}'));
      const attempt = saleSyncBodies.length;
      await route.fulfill({
        status: attempt === 1 ? 503 : 201,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify(attempt === 1
          ? { ok: false, error: 'sale_write_disabled' }
          : { ok: true, status: 'confirmed', idempotent: false, transaction_id: 'local', line_count: 1, movement_count: 1, server_cursor: 64 })
      });
      return;
    }
    if (url.pathname === '/api/v3/vente-rapide-data') {
      expect(request.headers().authorization).toBe(`Bearer ${accessToken}`);
      expect(url.searchParams.get('journee_id')).toBe(dayId);
      expect(url.searchParams.get('stock_mission_id')).toBe(stockId);
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true,
          context_missing: false,
          journee_id: dayId,
          stock_mission_id: stockId,
          journee: {
            journee_id: dayId,
            mission_id: eventId,
            stock_mission_id: stockId,
            date: '2026-12-06',
            jour_label: 'J1',
            statut: 'en_cours'
          },
          stockMission: { mission_id: stockId, nom: 'Stock de test', statut: 'pret' },
          linkedDays: [],
          catalogue: [{
            sku_id: 'TEST_VT_50', parfum_code: 'VT', parfum_nom: 'Vanille Tonka',
            format_cl: 50, gamme_tarif: 'CLASSIQUE', vendable_seul: true,
            composable_coffret: false, actif: true, visible_webapp: true, ordre_affichage: 1
          }, {
            sku_id: 'TEST_VT_20', parfum_code: 'VT', parfum_nom: 'Vanille Tonka',
            format_cl: 20, gamme_tarif: 'CLASSIQUE', vendable_seul: true,
            composable_coffret: true, actif: true, visible_webapp: true, ordre_affichage: 3
          }, {
            sku_id: 'TEST_CF_50', parfum_code: 'CF', parfum_nom: 'Coffret uniquement',
            format_cl: 50, gamme_tarif: 'CLASSIQUE', vendable_seul: false,
            composable_coffret: true, actif: true, visible_webapp: true, ordre_affichage: 2
          }],
          stock_by_sku: { TEST_VT_50: 7 },
          stock_preview_available: true,
          offresVente: [{
            offre_id: 'TEST_BTL_50', libelle: 'Bouteille 50 cL', type_offre: 'bouteille',
            format_cl: 50, gamme_tarif: 'CLASSIQUE', prix_ttc: 32.99, prix_ht: 32.99,
            taux_tva: 0, actif: true
          }, {
            offre_id: 'TEST_BTL_20', libelle: 'Bouteille 20 cL', type_offre: 'bouteille',
            format_cl: 20, gamme_tarif: 'CLASSIQUE', prix_ttc: 19.50, prix_ht: 19.50,
            taux_tva: 0, actif: true
          }],
          transactions: [],
          resume: { ca_jour_ttc: 0, nb_transactions: 0, by_payment: {} }
        })
      });
      return;
    }
    await route.fulfill({ status: 404, headers: { ...cors, 'content-type': 'application/json' }, body: '{"ok":false,"error":"not_found"}' });
  });

  await page.goto(`vente-rapide-v3.html?backend=v3&journee_id=${dayId}&stock_mission_id=${stockId}`);
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await expect(page.locator('#v3QuickSaleApp')).toBeHidden();
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();

  await expect(page.locator('#v3AuthSession')).toContainText('Préproduction (vendeur)');
  await expect(page.locator('#v3AuthAccessKey')).toHaveValue('');
  await expect(page.locator('#v3QuickSaleApp')).toBeVisible();
  await expect(page.locator('#v3SaleContextMeta')).toContainText('Worker en ligne');
  await expect(page.locator('[data-add-sku="TEST_VT_50"]')).toBeVisible();
  await expect(page.locator('[data-add-sku="TEST_VT_50"]').locator('xpath=..')).toContainText('Stock indicatif : 7 bouteilles');
  await expect(page.locator('[data-add-sku="TEST_CF_50"]')).toHaveCount(0);
  await expect(page.locator('#v3CartTotal')).toContainText('0,00');

  await page.locator('[data-format="20"]').click();
  await expect(page.locator('[data-add-sku="TEST_VT_20"]').locator('xpath=..')).toContainText('15,00');
  await page.locator('[data-add-sku="TEST_VT_20"]').click();
  await expect(page.locator('#v3CartTotal')).toContainText('15,00');
  const unitPrice = page.locator('[data-unit-price-sku="TEST_VT_20"]');
  await unitPrice.fill('17,50');
  await unitPrice.press('Tab');
  await expect(page.locator('#v3CartTotal')).toContainText('17,50');
  await page.locator('[data-quantity="-1"][data-item-sku="TEST_VT_20"]').click();
  await expect(page.locator('#v3CartTotal')).toContainText('0,00');
  await page.locator('[data-format="50"]').click();

  await page.locator('[data-add-sku="TEST_VT_50"]').click();
  await expect(page.locator('#v3CartTotal')).toContainText('32,99');
  await page.locator('#v3QuickSalePayment').selectOption('MIXTE');
  await page.locator('#v3MixedCash').fill('20,00');
  await page.locator('#v3MixedCard').fill('12,98');
  await expect(page.locator('#v3SaveSale')).toBeDisabled();
  await page.locator('#v3MixedCard').fill('12,99');
  await expect(page.locator('#v3SaveSale')).toBeDisabled();
  await page.locator('#v3ExternalPaymentConfirmed').check();
  await expect(page.locator('#v3SaveSale')).toBeEnabled();
  await page.locator('#v3SaveSale').click();
  await expect(page.locator('#v3SaleStatus')).toContainText('en attente de synchronisation');
  await expect(page.locator('#v3PendingSaleCount')).toContainText('1 vente locale en attente');

  const persisted = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [transactions, lines, movements, operations, metadata] = await Promise.all([
      db.getAll('transactions'), db.getAll('ventes_lignes'), db.getAll('mouvements_stock'),
      db.getAll('pending_operations'), db.getAll('sync_meta')
    ]);
    return { transactions, lines, movements, operations, testTickets: metadata.filter(entry => entry.key.startsWith('quick-sale-test:v1:')) };
  });
  expect(persisted.transactions).toHaveLength(1);
  expect(persisted.lines).toHaveLength(1);
  expect(persisted.movements).toHaveLength(1);
  expect(persisted.operations).toHaveLength(1);
  expect(persisted.testTickets).toHaveLength(0);
  const sale = persisted.transactions[0];
  expect(sale).toMatchObject({ mission_id: eventId, stock_mission_id: stockId, journee_id: dayId, user_id: userId, mode_paiement: 'MIXTE', paiement_provider: 'EXTERNE', montant_esp: 20, montant_chq: 0, montant_cb: 12.99, source: 'WEBAPP_MIXTE', paiement_statut: 'PAYE', statut: 'valide', total_catalogue_ttc: 32.99, note: 'CB externe déjà encaissée', sync_status: 'pending' });
  expect(persisted.lines[0]).toMatchObject({ transaction_id: sale.transaction_id, mission_id: eventId, stock_mission_id: stockId, journee_id: dayId, quantite: 1 });
  expect(persisted.movements[0]).toMatchObject({ transaction_id: sale.transaction_id, mission_id: eventId, stock_mission_id: stockId, journee_id: dayId, sens: 'SORTIE' });
  expect(persisted.operations[0]).toMatchObject({ type: 'sale.create', state: 'pending', user_id: userId });
  expect(persisted.operations[0].payload.transaction).toMatchObject({ transaction_id: sale.transaction_id, paiement_statut: 'PAYE', statut: 'valide' });

  await page.locator('#v3SaleLogout').click();
  await expect(page.locator('#v3AuthForm')).toBeVisible();
  await expect(page.locator('#v3QuickSaleApp')).toBeHidden();

  await page.reload();
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  const recovered = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [transactions, lines, movements, operations] = await Promise.all([
      db.getAll('transactions'), db.getAll('ventes_lignes'),
      db.getAll('mouvements_stock'), db.getAll('pending_operations')
    ]);
    return { transactions, lines, movements, operations };
  });
  expect(recovered.transactions).toHaveLength(1);
  expect(recovered.lines).toHaveLength(1);
  expect(recovered.movements).toHaveLength(1);
  expect(recovered.operations[0]).toMatchObject({ operation_id: persisted.operations[0].operation_id, type: 'sale.create', state: 'pending', user_id: userId });

  expect(calls.map(call => `${call.method} ${call.pathname}`)).toEqual([
    'POST /api/v3/auth/login', 'GET /api/v3/vente-rapide-data'
  ]);
  expect(calls.some(call => call.pathname.includes('sync/sales'))).toBe(false);

  const storedState = await page.evaluate(() => ({
    sales: localStorage.getItem('lugdurum_transactions_cache'),
    movements: localStorage.getItem('lugdurum_mouvements_stock'),
    pending: localStorage.getItem('lugdurum_pending_writes'),
    sync: localStorage.getItem('lugdurum_last_sync_state'),
    values: [...Object.values(localStorage), ...Object.values(sessionStorage)]
  }));
  expect(storedState).toMatchObject({
    sales: 'legacy-sales-cache',
    movements: 'legacy-stock-cache',
    pending: JSON.stringify([{ action: 'v2-sentinel', payload: { marker: 'must-not-send' } }]),
    sync: 'legacy-sync-state'
  });
  expect(storedState.values.join('\\n')).not.toContain(accessKey);
  expect(storedState.values.join('\\n')).not.toContain(accessToken);

  const foreignSale = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [transactions, lines, movements] = await Promise.all([
      db.getAll('transactions'), db.getAll('ventes_lignes'), db.getAll('mouvements_stock')
    ]);
    const source = transactions.find(row => row.user_id === 'TEST_USER_JEROME');
    const sourceLine = lines.find(row => row.transaction_id === source.transaction_id);
    const sourceMovement = movements.find(row => row.transaction_id === source.transaction_id);
    const transactionId = 'TEST_FOREIGN_USER_TX_001';
    const lineId = 'TEST_FOREIGN_USER_TX_001_L01';
    return db.persistSaleBundle({
      transaction: { ...source, transaction_id: transactionId, user_id: 'TEST_OTHER_USER', sync_status: 'pending', server_cursor: 0 },
      lines: [{ ...sourceLine, ligne_id: lineId, transaction_id: transactionId }],
      movements: [{ ...sourceMovement, mouvement_stock_id: `MVT_${lineId}_VENTE`, transaction_id: transactionId, ligne_id: lineId }],
      operation: { operation_id: 'op:foreign-user-sale-001', type: 'sale.create', user_id: 'TEST_OTHER_USER' }
    });
  });
  expect(foreignSale.saved).toBe(true);

  await page.goto(`vente-rapide-v3.html?backend=v3&sync=v3&journee_id=${dayId}&stock_mission_id=${stockId}`);
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3AuthSession')).toContainText('Préproduction (vendeur)');
  await expect.poll(() => saleSyncBodies.length).toBe(1);
  const readLocalOperationState = () => page.evaluate(async (operationId) => {
    const db = window.LugdurumStorageV3.create();
    const operations = await db.getAll('pending_operations');
    return operations.find(operation => operation.operation_id === operationId)?.state || null;
  }, persisted.operations[0].operation_id);
  await expect.poll(readLocalOperationState).toBe('needs_intervention');
  await expect(page.locator('#v3SaleSyncRetry')).toBeVisible();
  await expect(page.locator('#v3SaleSyncRetry')).toBeEnabled();
  await expect(page.locator('#v3PendingSaleSyncStatus')).toContainText('écritures verrouillées');
  const afterGateClosed = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [transactions, operations] = await Promise.all([
      db.getAll('transactions'), db.getAll('pending_operations')
    ]);
    return { transactions, operations };
  });
  const localSaleAfterGate = afterGateClosed.transactions.find(row => row.transaction_id === persisted.transactions[0].transaction_id);
  const localOperationAfterGate = afterGateClosed.operations.find(row => row.operation_id === persisted.operations[0].operation_id);
  expect(localSaleAfterGate).toMatchObject({ sync_status: 'pending' });
  expect(localOperationAfterGate).toMatchObject({ state: 'needs_intervention', last_error: 'sale_write_disabled' });

  await page.locator('#v3SaleSyncRetry').click();
  await expect.poll(() => saleSyncBodies.length).toBe(2);
  await expect.poll(readLocalOperationState).toBe('confirmed');
  await expect(page.locator('#v3PendingSaleSyncStatus')).toContainText('vente confirmée par le Worker');
  await expect(page.locator('#v3PendingSaleCount')).toContainText('Aucune vente locale en attente');
  const finalState = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [transactions, operations] = await Promise.all([
      db.getAll('transactions'), db.getAll('pending_operations')
    ]);
    return { transactions, operations };
  });
  const localSaleAfterSync = finalState.transactions.find(row => row.transaction_id === persisted.transactions[0].transaction_id);
  const localOperationAfterSync = finalState.operations.find(row => row.operation_id === persisted.operations[0].operation_id);
  const foreignTransaction = finalState.transactions.find(row => row.transaction_id === 'TEST_FOREIGN_USER_TX_001');
  const foreignOperation = finalState.operations.find(row => row.operation_id === 'op:foreign-user-sale-001');
  expect(localSaleAfterSync).toMatchObject({ sync_status: 'confirmed', server_cursor: 64 });
  expect(localOperationAfterSync).toMatchObject({ state: 'confirmed', type: 'sale.create', user_id: userId });
  expect(foreignTransaction).toMatchObject({ user_id: 'TEST_OTHER_USER', sync_status: 'pending' });
  expect(foreignOperation).toMatchObject({ state: 'pending', type: 'sale.create', user_id: 'TEST_OTHER_USER' });
  expect(saleSyncBodies).toHaveLength(2);
  expect(saleSyncBodies[0].operation_id).toBe(persisted.operations[0].operation_id);
  expect(saleSyncBodies[0].transaction).toMatchObject({
    mode_paiement: 'MIXTE', paiement_provider: 'EXTERNE', montant_esp: 20,
    montant_chq: 0, montant_cb: 12.99, source: 'WEBAPP_MIXTE'
  });
  expect(saleSyncBodies[1].operation_id).toBe(saleSyncBodies[0].operation_id);
  expect(calls.map(call => `${call.method} ${call.pathname}`)).toEqual([
    'POST /api/v3/auth/login', 'GET /api/v3/vente-rapide-data',
    'POST /api/v3/auth/login', 'GET /api/v3/vente-rapide-data',
    'POST /api/v3/sync/sales', 'POST /api/v3/sync/sales'
  ]);
  expect(calls.some(call => call.pathname === '/api/v3/sync/fees')).toBe(false);
  expect(requestedUrls.some(url => url.includes('script.google.com/macros/') || /sumup/i.test(url))).toBe(false);
});


test('vente rapide V3 reprend une tentative SumUp et ne sauvegarde qu’après vérification simulée', async ({ page }) => {
  const calls = [];
  const requestedUrls = [];
  let attemptBody;
  let verifyBody;
  page.on('request', request => requestedUrls.push(request.url()));
  await page.route('**/*', async route => {
    const origin = new URL(route.request().url()).origin;
    if (origin !== appOrigin && origin !== workerOrigin) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  });
  await page.route(workerOrigin + '/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/v3/reference-changes') {
      const headers = { 'access-control-allow-origin': request.headers().origin || appOrigin,
        'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization, content-type',
        'content-type': 'application/json' };
      return route.fulfill({ status: request.method() === 'OPTIONS' ? 204 : 200, headers,
        body: request.method() === 'OPTIONS' ? '' : JSON.stringify({ ok: true, records: {}, next_cursor: 0, has_more: false }) });
    }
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
    calls.push({ method: request.method(), pathname: url.pathname });
    if (url.pathname === '/api/v3/auth/login') {
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true, access_token: accessToken, token_type: 'Bearer',
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          authenticated_user: { user_id: userId, nom: 'Préproduction', role: 'vendeur' }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/vente-rapide-data') {
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true, context_missing: false,
          journee: { journee_id: dayId, mission_id: eventId, stock_mission_id: stockId,
            date: '2026-12-06', jour_label: 'J1', statut: 'en_cours' },
          stockMission: { mission_id: stockId, nom: 'Stock synthétique', statut: 'pret' },
          linkedDays: [],
          catalogue: [{
            sku_id: 'TEST_VT_50', parfum_code: 'VT', parfum_nom: 'Vanille Tonka',
            format_cl: 50, gamme_tarif: 'CLASSIQUE', vendable_seul: true,
            composable_coffret: false, actif: true, visible_webapp: true, ordre_affichage: 1
          }],
          stock_by_sku: { TEST_VT_50: 7 },
          stock_preview_available: true,
          offresVente: [{
            offre_id: 'TEST_BTL_50', libelle: 'Bouteille 50 cL', type_offre: 'bouteille',
            format_cl: 50, gamme_tarif: 'CLASSIQUE', prix_ttc: 32.99, prix_ht: 32.99,
            taux_tva: 0, actif: true
          }],
          transactions: [],
          resume: { ca_jour_ttc: 0, nb_transactions: 0, by_payment: {} }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/payments/attempts') {
      expect(request.method()).toBe('POST');
      expect(request.headers().authorization).toBe('Bearer ' + accessToken);
      attemptBody = JSON.parse(request.postData() || '{}');
      expect(attemptBody).toMatchObject({
        user_id: userId, mission_id: eventId, journee_id: dayId,
        stock_mission_id: stockId, amount_cents: 3299, currency: 'EUR'
      });
      await route.fulfill({
        status: 201,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true, status: 'pending', idempotent: false,
          attempt_id: attemptBody.attempt_id,
          expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString()
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/payments/verify') {
      expect(request.method()).toBe('POST');
      expect(request.headers().authorization).toBe('Bearer ' + accessToken);
      verifyBody = JSON.parse(request.postData() || '{}');
      expect(verifyBody).toEqual({ attempt_id: attemptBody.attempt_id });
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true, verified: true, status: 'SUCCESSFUL', state: 'verified',
          foreign_tx_id: attemptBody.foreign_tx_id,
          attempt_id: attemptBody.attempt_id, transaction_code: 'SYNTHETIC'
        })
      });
      return;
    }
    await route.fulfill({
      status: 404, headers: { ...cors, 'content-type': 'application/json' },
      body: '{"ok":false,"error":"not_found"}'
    });
  });

  const pageUrl = 'vente-rapide-v3.html?backend=v3&journee_id=' + dayId + '&stock_mission_id=' + stockId;
  const login = async () => {
    await expect(page.locator('#v3AuthPanel')).toBeVisible();
    await page.locator('#v3AuthUserId').fill(userId);
    await page.locator('#v3AuthAccessKey').fill(accessKey);
    await page.locator('#v3AuthSubmit').click();
    await expect(page.locator('#v3AuthSession')).toContainText('Préproduction (vendeur)');
    await expect(page.locator('#v3QuickSaleApp')).toBeVisible();
  };

  await page.goto(pageUrl);
  await login();
  await page.locator('[data-add-sku="TEST_VT_50"]').click();
  await expect(page.locator('#v3CartTotal')).toContainText('32,99');
  await page.locator('#v3QuickSalePayment').selectOption('SUMUP');
  await expect(page.locator('#v3SumupPanel')).toBeVisible();
  await page.locator('#v3SumupStart').click();
  await expect(page.locator('#v3SumupStatus')).toContainText('enregistrée auprès du Worker');
  const beforeReload = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [attempts, sales] = await Promise.all([db.getAll('payment_attempts'), db.getAll('transactions')]);
    return { attempts, sales };
  });
  expect(beforeReload.attempts).toHaveLength(1);
  expect(beforeReload.attempts[0]).toMatchObject({
    attempt_id: attemptBody.attempt_id,
    transaction_id: beforeReload.attempts[0].sale_draft.transaction.transaction_id,
    foreign_tx_id: attemptBody.foreign_tx_id, amount_cents: 3299,
    state: 'pending', server_registered: true
  });
  expect(beforeReload.sales).toHaveLength(0);

  await page.reload();
  await login();
  await expect(page.locator('#v3QuickSalePayment')).toHaveValue('SUMUP');
  await expect(page.locator('#v3CartTotal')).toContainText('32,99');
  await expect(page.locator('#v3SumupStatus')).toContainText('récupérée depuis IndexedDB');
  await expect(page.locator('#v3SumupReturn')).toBeVisible();
  await page.locator('#v3SumupReturn').click();
  await expect(page.locator('#v3SumupStatus')).toContainText('Paiement vérifié par le Worker');
  await expect(page.locator('#v3SaveSale')).toBeEnabled();
  await page.locator('#v3SaveSale').click();
  await expect(page.locator('#v3SaleStatus')).toContainText('en attente de synchronisation');

  const finalState = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [attempts, transactions, lines, movements, operations] = await Promise.all([
      db.getAll('payment_attempts'), db.getAll('transactions'), db.getAll('ventes_lignes'),
      db.getAll('mouvements_stock'), db.getAll('pending_operations')
    ]);
    return { attempts, transactions, lines, movements, operations };
  });
  expect(finalState.attempts).toHaveLength(1);
  expect(finalState.attempts[0]).toMatchObject({
    attempt_id: attemptBody.attempt_id, state: 'consumed',
    consumed_operation_id: finalState.operations[0].operation_id
  });
  expect(finalState.transactions).toHaveLength(1);
  expect(finalState.transactions[0]).toMatchObject({
    transaction_id: attemptBody.transaction_id,
    mode_paiement: 'CB', paiement_provider: 'SUMUP', paiement_statut: 'PAYE',
    montant_cb: 32.99, total_encaisse_ttc: 32.99,
    sumup_foreign_tx_id: attemptBody.foreign_tx_id
  });
  expect(finalState.lines).toHaveLength(1);
  expect(finalState.movements).toHaveLength(1);
  expect(finalState.operations).toHaveLength(1);
  expect(finalState.operations[0].payload.payment_attempt_id).toBe(attemptBody.attempt_id);
  expect(verifyBody).toEqual({ attempt_id: attemptBody.attempt_id });
  expect(calls.map(call => call.method + ' ' + call.pathname)).toEqual([
    'POST /api/v3/auth/login', 'GET /api/v3/vente-rapide-data',
    'POST /api/v3/payments/attempts',
    'POST /api/v3/auth/login', 'GET /api/v3/vente-rapide-data',
    'POST /api/v3/payments/verify'
  ]);
  expect(calls.some(call => call.pathname === '/api/v3/sync/sales')).toBe(false);
  expect(requestedUrls.some(url => /sumupmerchant:|api\.sumup\.com|script\.google\.com/i.test(url))).toBe(false);
});


test('vente rapide V3 annule un mixte après refus SumUp avec remboursement explicite', async ({ page }) => {
  const cors = {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, x-request-id',
    'access-control-max-age': '600',
    vary: 'Origin'
  };
  let attemptBody;
  let cancellationBody;
  const calls = [];
  await page.route('**/*', async route => {
    const origin = new URL(route.request().url()).origin;
    if (origin !== appOrigin && origin !== workerOrigin) return route.abort('blockedbyclient');
    return route.fallback();
  });
  await page.route(workerOrigin + '/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/v3/reference-changes') {
      const headers = { 'access-control-allow-origin': request.headers().origin || appOrigin,
        'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization, content-type',
        'content-type': 'application/json' };
      return route.fulfill({ status: request.method() === 'OPTIONS' ? 204 : 200, headers,
        body: request.method() === 'OPTIONS' ? '' : JSON.stringify({ ok: true, records: {}, next_cursor: 0, has_more: false }) });
    }
    const headers = { ...cors, 'access-control-allow-origin': request.headers().origin || appOrigin };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    calls.push(request.method() + ' ' + url.pathname);
    if (url.pathname === '/api/v3/auth/login') {
      return route.fulfill({
        status: 200, headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          ok: true, access_token: accessToken, token_type: 'Bearer',
          expires_at: new Date(Date.now() + 3600000).toISOString(),
          authenticated_user: { user_id: userId, nom: 'Préproduction', role: 'vendeur' }
        })
      });
    }
    if (url.pathname === '/api/v3/vente-rapide-data') {
      return route.fulfill({
        status: 200, headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          ok: true, context_missing: false,
          journee: { journee_id: dayId, mission_id: eventId, stock_mission_id: stockId,
            date: '2026-12-06', jour_label: 'J1', statut: 'en_cours' },
          stockMission: { mission_id: stockId, nom: 'Stock synthétique', statut: 'pret' },
          linkedDays: [],
          catalogue: [{
            sku_id: 'TEST_VT_50', parfum_code: 'VT', parfum_nom: 'Vanille Tonka',
            format_cl: 50, gamme_tarif: 'CLASSIQUE', vendable_seul: true,
            composable_coffret: false, actif: true, visible_webapp: true, ordre_affichage: 1
          }],
          stock_by_sku: { TEST_VT_50: 7 }, stock_preview_available: true,
          offresVente: [{
            offre_id: 'TEST_BTL_50', libelle: 'Bouteille 50 cL', type_offre: 'bouteille',
            format_cl: 50, gamme_tarif: 'CLASSIQUE', prix_ttc: 32.99, prix_ht: 32.99,
            taux_tva: 0, actif: true
          }],
          transactions: [], resume: { ca_jour_ttc: 0, nb_transactions: 0, by_payment: {} }
        })
      });
    }
    if (url.pathname === '/api/v3/payments/attempts') {
      attemptBody = JSON.parse(request.postData() || '{}');
      expect(attemptBody).toMatchObject({
        payment_mode: 'MIXTE', amount_cents: 2299, cash_cents: 1000,
        cheque_cents: 0, sale_total_cents: 3299, currency: 'EUR'
      });
      return route.fulfill({
        status: 201, headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          ok: true, status: 'pending', attempt_id: attemptBody.attempt_id,
          expires_at: new Date(Date.now() + 1800000).toISOString()
        })
      });
    }
    if (url.pathname === '/api/v3/payments/verify') {
      return route.fulfill({
        status: 200, headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          ok: true, verified: false, status: 'FAILED', state: 'rejected',
          attempt_id: attemptBody.attempt_id, foreign_tx_id: attemptBody.foreign_tx_id
        })
      });
    }
    if (url.pathname === '/api/v3/payments/cancellations') {
      cancellationBody = JSON.parse(request.postData() || '{}');
      expect(cancellationBody.refund_confirmed).toBe(true);
      expect(cancellationBody.attempt_id).toBe(attemptBody.attempt_id);
      return route.fulfill({
        status: 201, headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          ok: true, status: 'confirmed', idempotent: false,
          cancellation_id: cancellationBody.cancellation_id,
          attempt_id: attemptBody.attempt_id,
          refunded_cash_cents: 1000, refunded_cheque_cents: 0
        })
      });
    }
    return route.fulfill({
      status: 404, headers: { ...headers, 'content-type': 'application/json' },
      body: '{"ok":false,"error":"not_found"}'
    });
  });

  const login = async () => {
    await expect(page.locator('#v3AuthPanel')).toBeVisible();
    await page.locator('#v3AuthUserId').fill(userId);
    await page.locator('#v3AuthAccessKey').fill(accessKey);
    await page.locator('#v3AuthSubmit').click();
    await expect(page.locator('#v3AuthSession')).toContainText('Préproduction (vendeur)');
    await expect(page.locator('#v3QuickSaleApp')).toBeVisible();
  };

  await page.goto('vente-rapide-v3.html?backend=v3&sync=v3&journee_id=' + dayId + '&stock_mission_id=' + stockId);
  await login();
  await page.locator('[data-add-sku="TEST_VT_50"]').click();
  await page.locator('#v3QuickSalePayment').selectOption('MIXTE');
  await page.locator('#v3MixedCash').fill('10,00');
  await page.locator('#v3MixedCard').fill('22,99');
  await page.locator('#v3MixedSumup').check();
  await page.locator('#v3SumupStart').click();
  await expect(page.locator('#v3SumupStatus')).toContainText('enregistrée auprès du Worker');
  await page.locator('#v3SumupReturn').click();
  await expect(page.locator('#v3SumupStatus')).toContainText('refusé le paiement (FAILED)');
  await expect(page.locator('#v3SumupRefundField')).toBeVisible();
  await expect(page.locator('#v3SumupCancel')).toBeDisabled();

  await page.reload();
  await login();
  await expect(page.locator('#v3SumupStatus')).toContainText('refusée récupérée depuis IndexedDB');
  await page.locator('#v3SumupRefundConfirmed').check();
  await expect(page.locator('#v3SumupCancel')).toBeEnabled();
  await page.locator('#v3SumupCancel').click();
  await expect(page.locator('#v3SaleStatus')).toContainText('journal reçu par le Worker');

  const result = await page.evaluate(async () => {
    const db = window.LugdurumStorageV3.create();
    const [attempts, cancellations, transactions, movements, operations] = await Promise.all([
      db.getAll('payment_attempts'), db.getAll('payment_cancellations'), db.getAll('transactions'),
      db.getAll('mouvements_stock'), db.getAll('pending_operations')
    ]);
    return { attempts, cancellations, transactions, movements, operations };
  });
  expect(result.cancellations).toHaveLength(1);
  expect(result.cancellations[0]).toMatchObject({
    cancellation_id: cancellationBody.cancellation_id, state: 'confirmed',
    refund_confirmed: true, refunded_cash_cents: 1000, refunded_cheque_cents: 0,
    status: 'ANNULATION_APRES_ENCAISSEMENT'
  });
  expect(result.attempts[0]).toMatchObject({
    attempt_id: attemptBody.attempt_id, state: 'rejected', payment_mode: 'MIXTE',
    sumup_status: 'FAILED', cancellation_state: 'confirmed'
  });
  expect(result.operations).toHaveLength(1);
  expect(result.operations[0]).toMatchObject({
    operation_id: cancellationBody.operation_id, type: 'payment.cancel', state: 'confirmed'
  });
  expect(result.transactions).toHaveLength(0);
  expect(result.movements).toHaveLength(0);
  expect(calls).toContain('POST /api/v3/payments/cancellations');
  expect(calls.some(path => path.includes('sync/sales'))).toBe(false);
  expect(calls.some(path => path.includes('sumupmerchant:') || path.includes('script.google.com'))).toBe(false);
});
