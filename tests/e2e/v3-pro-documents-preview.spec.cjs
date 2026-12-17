const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
const accessKey = 'D'.repeat(43);
const accessToken = 'synthetic.pro-documents.signature';
const clientId = 'TEST_DOC_CLIENT_001';
const orderId = 'TEST_DOC_ORDER_001';
const documentId = 'TEST_DOC_INVOICE_001';

const rowsByTable = {
  clients: [{
    client_id: clientId,
    nom_commercial: 'Cave des Cèdres',
    raison_sociale: 'Cave des Cèdres SAS',
    siren: '123456789',
    siret: '12345678900012',
    email: 'compta@example.test',
    telephone: '0400000000',
    adresse: '12 rue des Vignes',
    code_postal: '69002',
    ville: 'Lyon',
    _server_revision: 3
  }],
  commandesPro: [{
    commande_id: orderId, client_id: clientId, date_commande: '2026-12-05', date_livraison_prevue: '2026-12-08',
    statut: 'facturee', paiement_statut: 'paye', mode_paiement: 'virement', type_operation: 'facture', montant_total_ttc: '54.00',
    montant_total_ht: '54.00', taux_tva: '0', montant_tva: '0', _server_revision: 2
  }],
  commandesLignes: [{
    commande_ligne_id: 'TEST_DOC_LINE_001', commande_id: orderId,
    sku_id: 'TEST_DOC_SKU_001', quantite_vendue: 3, prix_ttc: '18.00',
    total_ttc: '54.00', taux_tva: '0', _server_revision: 2
  }],
  documents: [{
    document_id: documentId, type_document: 'facture', client_id: clientId,
    commande_id: orderId, numero_document: 'FAC-TEST-2026-001',
    date_document: '2026-12-05', date_echeance: '',
    statut: 'facture_creee', prestataire: 'historique', prestataire_document_id: 'PROVIDER_DOC_001', pdf_url: 'https://docs.example.test/factures/fac-test.pdf',
    montant_ttc: '54.00', montant_ht: '54.00', taux_tva: '0', montant_tva: '0',
    _server_revision: 1
  }],
  catalogue: [{
    sku_id: 'TEST_DOC_SKU_001', parfum_code: 'PV', parfum_nom: 'Poire vanillée', format_cl: 50, actif: true
  }]
};

const cors = {
  'access-control-allow-origin': appOrigin,
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '600',
  vary: 'Origin'
};

const mockWorker = async (page, role = 'admin') => {
  const calls = [];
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
    if (url.pathname === '/api/v3/reference-changes' && request.method() === 'GET') {
      await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify({ ok: true, records: {}, next_cursor: 0, has_more: false }) });
      return;
    }
    calls.push({
      method: request.method(),
      pathname: url.pathname,
      tables: url.searchParams.get('tables')
    });
    if (url.pathname === '/api/v3/auth/login') {
      const login = JSON.parse(request.postData() || '{}');
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: true, access_token: accessToken, token_type: 'Bearer',
          expires_at: new Date(Date.now() + 3600000).toISOString(),
          authenticated_user: { user_id: login.user_id, nom: 'Compte de test', role }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/core-data') {
      expect(request.method()).toBe('GET');
      expect(request.headers().authorization).toBe('Bearer ' + accessToken);
      const table = url.searchParams.get('tables');
      expect(Object.keys(rowsByTable)).toContain(table);
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'private, no-store' },
        body: JSON.stringify({
          ok: true, [table]: rowsByTable[table],
          pagination: { [table]: { has_more: false, next_cursor: '' } }
        })
      });
      return;
    }
    throw new Error('Requête inattendue vers le Worker : ' + request.method() + ' ' + url.pathname);
  });
  return calls;
};

const mockWorkerInPage = async (page, role = 'admin') => {
  const calls = [];
  await page.exposeFunction('__v3RecordWorkerRequest', (call) => calls.push(call));
  await page.addInitScript(({ workerOrigin, accessToken, rowsByTable, role }) => {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const requestUrl = typeof input === 'string' ? input : (input?.url || String(input));
      const url = new URL(requestUrl, window.location.href);
      if (url.origin !== workerOrigin) return nativeFetch(input, init);
      const method = String(init.method || input?.method || 'GET').toUpperCase();
      if (url.pathname === '/api/v3/reference-changes' && method === 'GET') {
        return Response.json({ ok: true, records: {}, next_cursor: 0, has_more: false });
      }
      await window.__v3RecordWorkerRequest({ method, pathname: url.pathname, tables: url.searchParams.get('tables') });
      if (method === 'OPTIONS') return new Response(null, { status: 204 });
      if (url.pathname === '/api/v3/auth/login' && method === 'POST') {
        const bodyText = typeof init.body === 'string' ? init.body : (typeof input?.clone === 'function' ? await input.clone().text() : '{}');
        const login = JSON.parse(bodyText || '{}');
        return new Response(JSON.stringify({
          ok: true, access_token: accessToken, token_type: 'Bearer',
          expires_at: new Date(Date.now() + 3600000).toISOString(),
          authenticated_user: { user_id: login.user_id, nom: 'Compte de test', role }
        }), { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
      }
      if (url.pathname === '/api/v3/core-data' && method === 'GET') {
        const authorization = new Headers(init.headers || input?.headers || {}).get('authorization');
        if (authorization !== 'Bearer ' + accessToken) {
          return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), { status: 401, headers: { 'content-type': 'application/json' } });
        }
        const table = url.searchParams.get('tables');
        if (!Object.prototype.hasOwnProperty.call(rowsByTable, table)) {
          return new Response(JSON.stringify({ ok: false, error: 'unexpected_table' }), { status: 500, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({ ok: true, [table]: rowsByTable[table], pagination: { [table]: { has_more: false, next_cursor: '' } } }), {
          status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' }
        });
      }
      return new Response(JSON.stringify({ ok: false, error: 'unexpected_worker_request' }), { status: 500, headers: { 'content-type': 'application/json' } });
    };
  }, { workerOrigin, accessToken, rowsByTable, role });
  await page.route('**/*', async (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin !== appOrigin && origin !== workerOrigin) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  });
  return calls;
};

const signIn = async (page, userId = 'TEST_ADMIN_PRO_DOCUMENTS') => {
  await page.goto('factures-pro.html?backend=v3');
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
};

test('factures pro V3 lit D1, ouvre le détail dans la même session et ne génère rien', async ({ page }) => {
  const calls = await mockWorker(page);
  await signIn(page);
  await expect(page.locator('#v3FacturesApp')).toBeVisible();
  await expect(page.locator('#invoicesTableBody .invoiceRow')).toHaveCount(1);
  await expect(page.locator('#invoicesTableBody')).toContainText('FAC-TEST-2026-001');
  for (const table of ['clients', 'commandesPro', 'documents', 'commandesLignes', 'catalogue']) {
    expect(calls.some((call) => call.pathname === '/api/v3/core-data' && call.tables === table)).toBe(true);
  }

  await page.locator('#invoicesTableBody .invoiceRow').click();
  await expect(page.locator('#v3InvoiceDetail')).toBeVisible();
  await expect(page.locator('#invoiceDetailContent')).toContainText('Cave des Cèdres');
  await expect(page.locator('#invoiceDetailContent')).toContainText('PV · Poire vanillée · 50 cL');
  await expect(page.locator('#invoiceDetailContent')).toContainText('TEST_DOC_SKU_001');
  await expect(page.locator('#invoiceDetailContent')).toContainText('virement');
  await expect(page.locator('#invoiceDetailContent')).toContainText('historique');
  await expect(page.locator('#invoiceDetailContent')).toContainText('PROVIDER_DOC_001');
  await expect(page.locator('#invoiceDetailContent')).toContainText('08/12/26');
  await expect(page.locator('#invoiceDetailContent')).toContainText(/54(?:,00)?\s*€/);
  await expect(page.locator('#invoiceDetailContent')).toContainText('0 %');
  await page.locator('.v3InvoiceTechnical summary').click();
  await expect(page.locator('#invoiceDetailContent')).toContainText('TEST_DOC_INVOICE_001');
  await expect(page.locator('#invoiceDetailContent')).toContainText('TEST_DOC_CLIENT_001');
  await expect(page.locator('#invoiceDetailContent a.v3InvoicePdfLink')).toHaveAttribute(
    'href', 'https://docs.example.test/factures/fac-test.pdf'
  );
  await expect(page.locator('#v3FacturesList')).toBeHidden();
  expect(await page.evaluate(() => window.LugdurumV3Auth.getSession()?.user?.role)).toBe('admin');

  const local = await page.evaluate(() => ({
    localStorage: Object.entries(localStorage),
    data: JSON.stringify(localStorage)
  }));
  expect(local.data).not.toContain(accessKey);
  expect(local.data).not.toContain(accessToken);
  expect(calls.filter((call) => call.method === 'POST').map((call) => call.pathname)).toEqual(['/api/v3/auth/login']);
  expect(calls.some((call) => call.pathname.startsWith('/api/v3/sync/'))).toBe(false);

  await page.locator('#invoiceDetailBack').click();
  await expect(page.locator('#v3FacturesList')).toBeVisible();
  await expect(page.locator('#v3InvoiceDetail')).toBeHidden();
});

test.describe('factures pro V3 — shell PWA hors ligne', () => {
  test.use({ serviceWorkers: 'allow' });

  test('garde ses documents dans IndexedDB après reprise hors ligne', async ({ context, page }) => {
  const calls = await mockWorkerInPage(page);
  const warmupPage = await context.newPage();
  await warmupPage.goto('factures-pro.html?backend=v3');
  await warmupPage.waitForFunction(
    () => Boolean(navigator.serviceWorker?.controller),
    null,
    { timeout: 15000 }
  );
  await warmupPage.waitForFunction(async () => {
    const cache = await caches.open('lugdurum-cache-v3-pro-orders-v7');
    const paths = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
    return ['factures-pro.html', 'factures-pro.css', 'factures-pro.js', 'pwa.js',
      'lugdurum-storage-v3.js', 'lugdurum-v3-auth.js', 'lugdurum-api.js']
      .every((path) => paths.has(new URL(path, location.href).pathname));
  }, null, { timeout: 15000 });
  await warmupPage.close();

  await page.goto('factures-pro.html?backend=v3');
  await page.waitForFunction(
    () => Boolean(navigator.serviceWorker?.controller),
    null,
    { timeout: 15000 }
  );
  await expect(page.locator('#v3AuthSubmit')).toBeVisible();
  await page.locator('#v3AuthUserId').fill('TEST_ADMIN_PRO_DOCUMENTS');
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#invoicesTableBody .invoiceRow')).toHaveCount(1);
  const beforeOffline = calls.length;

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#v3AuthOffline')).toBeVisible();
  await page.locator('#v3AuthOffline').click();
  await expect(page.locator('#v3FacturesApp')).toBeVisible();
  await expect(page.locator('#invoicesTableBody .invoiceRow')).toHaveCount(1);
  await page.locator('#invoicesTableBody .invoiceRow').click();
  await expect(page.locator('#v3InvoiceDetail')).toBeVisible();
  await expect(page.locator('#invoiceDetailContent')).toContainText('Poire vanillée');
  expect(calls).toHaveLength(beforeOffline);
  await page.locator('#invoiceDetailBack').click();
  await expect(page.locator('#v3FacturesList')).toBeVisible();
});
});
test('factures pro V3 refuse un vendeur sans appeler core-data', async ({ page }) => {
  const calls = await mockWorker(page, 'vendeur');
  await signIn(page, 'TEST_VENDEUR_PRO_DOCUMENTS');
  await expect(page.locator('#v3FacturesAccessDenied')).toBeVisible();
  await expect(page.locator('#v3FacturesApp')).toBeHidden();
  expect(calls.filter((call) => call.pathname === '/api/v3/core-data')).toHaveLength(0);
});
