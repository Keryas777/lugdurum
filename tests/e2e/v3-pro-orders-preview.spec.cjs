const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
const adminId = 'TEST_ADMIN_PRO_ORDERS';
const accessKey = 'P'.repeat(43);
const accessToken = 'synthetic.pro-orders.signature';
const clientId = 'TEST_CLIENT_PRO_001';
const products = [
  { sku_id: 'TEST_SKU_PRO_A', parfum_code: 'TEST_A', parfum_nom: 'Orange cannelle', format_cl: 50, gamme_tarif: 'standard', vendable_seul: true, actif: true },
  { sku_id: 'TEST_SKU_PRO_B', parfum_code: 'TEST_B', parfum_nom: 'Vanille Tonka', format_cl: 20, gamme_tarif: 'standard', vendable_seul: true, actif: true }
];
const offers = [
  { offre_id: 'TEST_BOTTLE_50', type_offre: 'bouteille', format_cl: 50, gamme_tarif: 'standard', prix_ttc: '18.00', prix_ht: '18.00', actif: true },
  { offre_id: 'COFFRET_3_20', type_offre: 'coffret', format_cl: 20, quantite_bouteilles: 3, prix_ttc: '30.00', prix_ht: '30.00', actif: true }
];

const client = {
  client_id: clientId, nom_commercial: 'Cave test pro', raison_sociale: 'SAS Cave test pro',
  type_client: 'caviste', statut: 'client_actif', ville: 'Lyon', _server_revision: 4
};
const orders = Array.from({ length: 12 }, (_, index) => {
  const suffix = String(index + 1).padStart(3, '0');
  return {
    commande_id: 'TEST_PO_' + suffix, client_id: clientId,
    type_operation: index === 0 ? 'depot_initial' : 'commande_ferme',
    date_commande: '2026-12-' + String(12 - index).padStart(2, '0'),
    date_livraison_prevue: '2026-12-20',
    statut: index === 0 ? 'en_cours' : 'facturee',
    montant_total_ttc: '75.00', montant_total_ht: '75.00', taux_tva: '0', montant_tva: '0',
    mode_paiement: 'VIR', paiement_statut: index === 0 ? 'partiel' : 'paye',
    note: '', _server_revision: 2
  };
});
const orderLines = orders.map((order, index) => ({
  commande_ligne_id: order.commande_id + '_L001', commande_id: order.commande_id,
  sku_id: index === 11 ? 'TEST_SKU_PRO_B' : 'TEST_SKU_PRO_A', quantite: 5, quantite_deposee: index === 0 ? 5 : 0,
  quantite_vendue: index === 0 ? 2 : 0, quantite_reprise: index === 0 ? 1 : 0,
  quantite_facturee: index === 0 ? 2 : 5, prix_unitaire_ttc: '15.00',
  prix_unitaire_ht: '15.00', taux_tva: '0', total_ligne_ttc: '75.00',
  total_ligne_ht: '75.00', _server_revision: 2
}));
const orderDocuments = [{
  document_id: 'TEST_DOC_PO_001', type_document: 'facture', client_id: clientId,
  commande_id: 'TEST_PO_001', numero_document: 'F-2026-0101',
  date_document: '2026-12-03', statut: 'facture_creee', prestataire: 'historique',
  montant_ttc: '30.00', montant_ht: '30.00', taux_tva: '0', montant_tva: '0',
  _server_revision: 1
}];
const referentials = [
  { client_type: 'caviste', client_statut: 'client_actif', commande_type_operation: 'commande_ferme', paiement_statut: 'paye' },
  { client_type: 'cave_independante', client_statut: 'prospect', commande_type_operation: 'depot_initial', paiement_statut: 'partiel' },
  { commande_type_operation: 'reassort_depot', paiement_statut: 'non_paye' },
  { commande_type_operation: 'regularisation_depot', paiement_statut: 'a_regler' },
  { paiement_statut: 'attente' }
];
const cors = {
  'access-control-allow-origin': appOrigin,
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '600', vary: 'Origin'
};

const mockPageNetwork = async (page, role = 'admin', includeOrders = false, clientOverride = {}, syncOverrides = {}) => {
  const calls = [];
  let proOrderPostIndex = 0;
  let proActivityPostIndex = 0;
  let conflictRevisionPending = false;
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
    calls.push({ method: request.method(), pathname: url.pathname, body: request.postData(),
      tables: url.searchParams.get('tables'), includeRevisions: url.searchParams.get('include_revisions') });
    if (url.pathname === '/api/v3/auth/login') {
      const login = JSON.parse(request.postData() || '{}');
      await route.fulfill({
        status: 200, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({ ok: true, access_token: accessToken, token_type: 'Bearer',
          expires_at: new Date(Date.now() + 3600000).toISOString(),
          authenticated_user: { user_id: login.user_id, nom: 'Administration de test', role } })
      });
      return;
    }
    if (url.pathname === '/api/v3/core-data') {
      expect(request.method()).toBe('GET');
      expect(request.headers().authorization).toBe('Bearer ' + accessToken);
      const table = url.searchParams.get('tables');
      const clientRow = { ...client, ...clientOverride };
      if (conflictRevisionPending && Number.isSafeInteger(Number(syncOverrides.freshClientRevision))) {
        clientRow._server_revision = Number(syncOverrides.freshClientRevision);
      }
      const rowsByTable = {
        clients: [clientRow], catalogue: products, offresVente: offers,
        commandesPro: includeOrders ? orders : [],
        commandesLignes: includeOrders ? orderLines : [],
        documents: includeOrders ? orderDocuments : [], referentiels: referentials
      };
      expect(Object.keys(rowsByTable)).toContain(table);
      const rows = rowsByTable[table];
      await route.fulfill({
        status: 200, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'private, no-store' },
        body: JSON.stringify({ ok: true, [table]: rows, pagination: { [table]: { has_more: false, next_cursor: '' } } })
      });
      return;
    }
    if (url.pathname === '/api/v3/sync/clients') {
      await route.fulfill({
        status: 503, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({ ok: false, error: 'client_write_disabled' })
      });
      return;
    }
    if (url.pathname === '/api/v3/sync/pro-orders') {
      const responses = Array.isArray(syncOverrides.proOrderResponses) ? syncOverrides.proOrderResponses : [];
      const response = responses[proOrderPostIndex] || syncOverrides.proOrderResponse ||
        { status: 503, error: 'pro_order_write_disabled' };
      proOrderPostIndex += 1;
      if (response.status === 409 && response.error === 'pro_order_client_revision_conflict') {
        conflictRevisionPending = true;
      }
      await route.fulfill({
        status: response.status,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: false,
          error: response.error,
          ...(response.current_revision == null ? {} : { current_revision: response.current_revision })
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/sync/pro-order-activities') {
      const responses = Array.isArray(syncOverrides.proActivityResponses) ? syncOverrides.proActivityResponses : [];
      const response = responses[proActivityPostIndex] || syncOverrides.proActivityResponse ||
        { status: 503, error: 'pro_order_activity_write_disabled' };
      proActivityPostIndex += 1;
      if (response.status === 409 && response.error === 'pro_order_client_revision_conflict') {
        conflictRevisionPending = true;
      }
      await route.fulfill({
        status: response.status,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          ok: false,
          error: response.error,
          ...(response.current_revision == null ? {} : { current_revision: response.current_revision })
        })
      });
      return;
    }
    await route.fulfill({
      status: 404, headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'not_found' })
    });
  });
  return calls;
};

const signIn = async (page, userId = adminId) => {
  await page.goto('pro-orders-v3.html?backend=v3');
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3ProOrdersApp')).toBeVisible();
  await expect(page.locator('#proClient')).toContainText('Cave test pro');
  await expect(page.locator('#proActivityClientType option[value="cave_independante"]')).toHaveText('Cave independante');
  await expect(page.locator('#proActivityPaymentStatus option')).toHaveCount(3);
  await expect(page.locator('#proActivityPaymentStatus option[value="a_regler"]')).toHaveText('À régler');
  await expect(page.locator('#proActivityPaymentStatus option[value="attente"]')).toHaveText('En attente');
};

test('pro-orders V3 enregistre facture existante et lignes atomiquement avant le gate Worker', async ({ page }) => {
  const calls = await mockPageNetwork(page);
  await signIn(page);
  await page.locator('#proClient').selectOption(clientId);
  await page.locator('#proType').selectOption('commande_ferme');
  await page.locator('#proPaymentMethod').selectOption('VIR');
  await page.locator('#proPaymentStatus').selectOption('paye');
  await page.locator('#proInvoiceNumber').fill('F-TEST-2026-001');
  await page.locator('#proLines .proSku').nth(0).selectOption('TEST_SKU_PRO_A');
  await page.locator('#proLines .proQuantity').nth(0).fill('1');
  await page.locator('#proLines .proUnitPrice').nth(0).fill('25.00');
  await page.locator('#proAddLine').click();
  await page.locator('#proLines .proSku').nth(1).selectOption('TEST_SKU_PRO_B');
  await page.locator('#proLines .proQuantity').nth(1).fill('1');
  await page.locator('#proLines .proUnitPrice').nth(1).fill('15.00');
  await expect(page.locator('#proTotal')).toContainText('40');
  await page.locator('#proSave').click();
  await expect(page.locator('#v3ProFormStatus')).toContainText('pro_order_write_disabled');

  const local = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [orders, lines, docs, operations] = await Promise.all([
      storage.getAll('commandes_pro'), storage.getAll('commandes_pro_lignes'),
      storage.getAll('documents'), storage.getAll('pending_operations')
    ]);
    return { orders, lines, docs, operations, localKeys: Object.keys(localStorage) };
  });
  expect(local.orders).toHaveLength(1);
  expect(local.orders[0]).toMatchObject({
    client_id: clientId, montant_total_ttc: '40.00', montant_total_ht: '40.00',
    taux_tva: '0', montant_tva: '0', _server_revision: 0, _v3_sync_state: 'pending'
  });
  expect(local.lines).toHaveLength(2);
  expect(local.lines.reduce((sum, line) => sum + Math.round(Number(line.total_ligne_ttc) * 100), 0)).toBe(4000);
  expect(local.docs).toHaveLength(1);
  expect(local.docs[0]).toMatchObject({
    numero_document: 'F-TEST-2026-001', prestataire: 'historique',
    note: expect.stringContaining('aucune facture')
  });
  expect(local.operations.filter((op) => op.type === 'pro-order.save')).toHaveLength(1);
  expect(local.operations.find((op) => op.type === 'pro-order.save')).toMatchObject({
    state: 'needs_intervention', user_id: adminId,
    payload: { expected_revisions: { client: 4 }, document: { numero_document: 'F-TEST-2026-001' } }
  });
  expect(local.localKeys).toEqual([]);
  expect(calls.filter((call) => call.pathname === '/api/v3/sync/pro-orders')).toHaveLength(1);
});


test('pro-orders V3 expose le conflit de révision sans le présenter comme une attente', async ({ page }) => {
  const calls = await mockPageNetwork(page, 'admin', false, {}, {
    proOrderResponse: {
      status: 409,
      error: 'pro_order_client_revision_conflict',
      current_revision: 5
    }
  });
  await signIn(page);
  await page.locator('#proClient').selectOption(clientId);
  await page.locator('#proType').selectOption('commande_ferme');
  await page.locator('#proPaymentMethod').selectOption('VIR');
  await page.locator('#proPaymentStatus').selectOption('paye');
  await page.locator('#proInvoiceNumber').fill('F-TEST-CONFLICT-001');
  await page.locator('#proLines .proSku').nth(0).selectOption('TEST_SKU_PRO_A');
  await page.locator('#proLines .proQuantity').nth(0).fill('1');
  await page.locator('#proLines .proUnitPrice').nth(0).fill('25.00');
  await page.locator('#proSave').click();

  await expect(page.locator('#v3ProFormStatus')).toContainText('Conflit de révision client');
  const status = page.locator('#proPending [data-state="conflict"]');
  await expect(status).toContainText('D1 indique la révision 5');
  await expect(status).toContainText('aucune nouvelle tentative automatique');

  const local = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const operations = await storage.getAll('pending_operations');
    return operations.find((operation) => operation.type === 'pro-order.save');
  });
  expect(local).toMatchObject({
    state: 'conflict',
    last_error: 'pro_order_client_revision_conflict',
    conflict_details: { current_revision: 5 }
  });
  const posts = calls.filter((call) => call.pathname === '/api/v3/sync/pro-orders');
  expect(posts).toHaveLength(1);
  expect(JSON.parse(posts[0].body).expected_revisions.client).toBe(4);
});

test('pro-orders V3 reprend le conflit client après relecture D1 avec une nouvelle opération', async ({ page }) => {
  const calls = await mockPageNetwork(page, 'admin', false, {}, {
    freshClientRevision: 5,
    proOrderResponses: [
      { status: 409, error: 'pro_order_client_revision_conflict', current_revision: 5 },
      { status: 503, error: 'pro_order_write_disabled' }
    ]
  });
  await signIn(page);
  await page.locator('#proClient').selectOption(clientId);
  await page.locator('#proType').selectOption('commande_ferme');
  await page.locator('#proPaymentMethod').selectOption('VIR');
  await page.locator('#proPaymentStatus').selectOption('paye');
  await page.locator('#proInvoiceNumber').fill('F-TEST-REBASE-001');
  await page.locator('#proLines .proSku').nth(0).selectOption('TEST_SKU_PRO_A');
  await page.locator('#proLines .proQuantity').nth(0).fill('1');
  await page.locator('#proLines .proUnitPrice').nth(0).fill('25.00');
  await page.locator('#proSave').click();
  await expect(page.locator('#proPending [data-state="conflict"]')).toContainText('D1 indique la révision 5');

  const before = await page.evaluate(async () => {
    const operations = await window.LugdurumStorageV3.create().getAll('pending_operations');
    return operations.find((operation) => operation.type === 'pro-order.save');
  });
  const rebaseButton = page.locator('#proPending button[data-action="rebase-client-revision"]');
  await expect(rebaseButton).toBeEnabled();
  await rebaseButton.click();
  await expect(page.locator('#v3ProFormStatus')).toContainText('pro_order_write_disabled');
  await expect(page.locator('#proPending [data-state="needs_intervention"]')).toContainText('pro_order_write_disabled');

  const reads = calls.filter((call) => call.pathname === '/api/v3/core-data' && call.tables === 'clients');
  expect(reads).toHaveLength(2);
  expect(reads[1].includeRevisions).toBe('1');
  const posts = calls.filter((call) => call.pathname === '/api/v3/sync/pro-orders');
  expect(posts).toHaveLength(2);
  const firstPayload = JSON.parse(posts[0].body);
  const secondPayload = JSON.parse(posts[1].body);
  expect(firstPayload.operation_id).toBe(before.operation_id);
  expect(secondPayload.operation_id).not.toBe(firstPayload.operation_id);
  expect(firstPayload.expected_revisions.client).toBe(4);
  expect(secondPayload.expected_revisions.client).toBe(5);
  expect(secondPayload.document.numero_document).toBe('F-TEST-REBASE-001');
  expect(secondPayload.commande.commande_id).toBe(firstPayload.commande.commande_id);

  const local = await page.evaluate(async (id) => {
    const storage = window.LugdurumStorageV3.create();
    const [operations, orders, lines, documents, client] = await Promise.all([
      storage.getAll('pending_operations'), storage.getAll('commandes_pro'),
      storage.getAll('commandes_pro_lignes'), storage.getAll('documents'),
      storage.get('clients', id)
    ]);
    return { operations, orders, lines, documents, client };
  }, clientId);
  const previous = local.operations.find((operation) => operation.operation_id === firstPayload.operation_id);
  const next = local.operations.find((operation) => operation.operation_id === secondPayload.operation_id);
  expect(previous).toMatchObject({ state: 'superseded', superseded_by: secondPayload.operation_id });
  expect(next).toMatchObject({
    state: 'needs_intervention', payload: { expected_revisions: { client: 5 } },
    last_error: 'pro_order_write_disabled'
  });
  expect(local.orders).toHaveLength(1);
  expect(local.lines).toHaveLength(1);
  expect(local.documents).toHaveLength(1);
  expect(local.client._server_revision).toBe(5);
});

test('pro-orders V3 affiche le cycle et les quantités depuis le cache IDB avec recherche et pagination', async ({ page }) => {
  const calls = await mockPageNetwork(page, 'admin', true);
  await signIn(page);

  await expect(page.locator('#proOrderList .v3ProOrderCard')).toHaveCount(10);
  await expect(page.locator('#proOrderPage')).toContainText('Page 1 sur 2');
  await expect(page.locator('#proOrderList')).toContainText('F-2026-0101');
  await expect(page.locator('#proOrderList')).toContainText('Déposées : 5 · vendues : 2 · reprises : 1 · facturées : 2');
  await page.locator('#proOrderNext').click();
  await expect(page.locator('#proOrderList')).toContainText('TEST_PO_012');

  await page.locator('#proOrderSearch').fill('Vanille Tonka');
  await expect(page.locator('#proOrderList .v3ProOrderCard')).toHaveCount(1);
  await expect(page.locator('#proOrderList')).toContainText('TEST_PO_012');
  await page.locator('#proOrderSearch').fill('TEST_PO_012');
  await expect(page.locator('#proOrderList .v3ProOrderCard')).toHaveCount(1);
  await expect(page.locator('#proOrderPage')).toContainText('Page 1 sur 1');
  await page.locator('#proOrderSearch').fill('');
  await page.locator('#proOrderStatusFilter').selectOption('active');
  await expect(page.locator('#proOrderList .v3ProOrderCard')).toHaveCount(1);
  await expect(page.locator('#proOrderList')).toContainText('TEST_PO_001');

  const local = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [orders, lines, documents] = await Promise.all([
      storage.getAll('commandes_pro'), storage.getAll('commandes_pro_lignes'), storage.getAll('documents')
    ]);
    return { orders, lines, documents };
  });
  expect(local.orders).toHaveLength(12);
  expect(local.lines).toHaveLength(12);
  expect(local.documents).toHaveLength(1);
  for (const table of ['commandesPro', 'commandesLignes', 'documents']) {
    expect(calls.some((call) => call.pathname === '/api/v3/core-data' && call.tables === table)).toBe(true);
  }
});


test('pro-orders V3 enregistre ventes, reprises et réassort avec un placeholder de facture local', async ({ page }) => {
  const calls = await mockPageNetwork(page, 'admin', true);
  await signIn(page);
  await expect(page.locator('#proActivityClient')).toContainText('Cave test pro');
  await page.locator('#proActivityClient').selectOption(clientId);
  const row = page.locator('#proActivityLines article.v3ActivityRow[data-sku="TEST_SKU_PRO_A"]');
  await expect(row).toContainText('Stock actuel estimé : 2');
  await row.locator('input[data-field="remaining"]').fill('1');
  await row.locator('input[data-field="returned"]').fill('1');
  await row.locator('input[data-field="deposit"]').fill('1');
  await expect(page.locator('#proActivityInvoiceAmount')).toHaveValue('18.00');
  await page.locator('#proActivitySave').click();
  await expect(page.locator('#v3ProActivityStatus')).toContainText('non confirmée dans D1');
  await expect(page.locator('#v3ProActivityStatus')).toContainText('pro_order_activity_write_disabled');

  const local = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [orders, lines, documents, operations] = await Promise.all([
      storage.getAll('commandes_pro'), storage.getAll('commandes_pro_lignes'),
      storage.getAll('documents'), storage.getAll('pending_operations')
    ]);
    return {
      orders: orders.filter((row) => row.type_operation === 'depot_vente_complet'),
      lines: lines.filter((row) => row.commande_id.includes('CP_DEPOT_')),
      documents: documents.filter((row) => row.statut === 'facture_a_creer'),
      operations: operations.filter((row) => row.type === 'pro-order.activity')
    };
  });
  expect(local.orders).toHaveLength(1);
  expect(local.orders[0]).toMatchObject({
    statut: 'a_facturer', montant_total_ttc: '18.00', paiement_statut: 'a_regler',
    _server_revision: 0, _v3_sync_state: 'pending'
  });
  expect(local.lines).toHaveLength(1);
  expect(local.lines[0]).toMatchObject({
    quantite: 3, quantite_deposee: 1, quantite_vendue: 1,
    quantite_reprise: 1, quantite_facturee: 1, total_ligne_ttc: '18.00'
  });
  expect(local.documents).toHaveLength(1);
  expect(local.documents[0]).toMatchObject({
    numero_document: '', statut: 'facture_a_creer', prestataire: '', pdf_url: ''
  });
  expect(local.operations).toHaveLength(1);
  expect(local.operations[0].state).toBe('needs_intervention');
  expect(local.operations[0].payload.document.statut).toBe('facture_a_creer');
  expect(calls.filter((call) => call.method === 'POST' &&
    call.pathname === '/api/v3/sync/pro-order-activities')).toHaveLength(1);
});

test('pro-orders V3 reprend un conflit de révision du dépôt après relecture D1 sans dupliquer le cycle', async ({ page }) => {
  const calls = await mockPageNetwork(page, 'admin', true, {}, {
    freshClientRevision: 5,
    proActivityResponses: [
      { status: 409, error: 'pro_order_client_revision_conflict', current_revision: 5 },
      { status: 503, error: 'pro_order_activity_write_disabled' }
    ]
  });
  await signIn(page);
  await page.locator('#proActivityClient').selectOption(clientId);
  const row = page.locator('#proActivityLines article.v3ActivityRow[data-sku="TEST_SKU_PRO_A"]');
  await row.locator('input[data-field="remaining"]').fill('1');
  await row.locator('input[data-field="returned"]').fill('1');
  await row.locator('input[data-field="deposit"]').fill('1');
  await page.locator('#proActivitySave').click();
  await expect(page.locator('#v3ProActivityStatus')).toContainText('pro_order_client_revision_conflict');
  const conflict = page.locator('#proActivityPending [data-state="conflict"]');
  await expect(conflict).toContainText('D1 indique la révision 5');
  await expect(page.locator('#proActivityPending button[data-retry-activity]')).toHaveCount(0);
  const before = await page.evaluate(async () => {
    const operations = await window.LugdurumStorageV3.create().getAll('pending_operations');
    return operations.find((operation) => operation.type === 'pro-order.activity');
  });
  const rebase = page.locator('#proActivityPending button[data-rebase-activity]');
  await expect(rebase).toBeEnabled();
  await rebase.click();
  await expect(page.locator('#v3ProActivityStatus')).toContainText('pro_order_activity_write_disabled');
  await expect(page.locator('#proActivityPending [data-state="needs_intervention"]')).toContainText('pro_order_activity_write_disabled');

  const reads = calls.filter((call) => call.pathname === '/api/v3/core-data' && call.tables === 'clients');
  expect(reads).toHaveLength(2);
  expect(reads[1].includeRevisions).toBe('1');
  const posts = calls.filter((call) => call.pathname === '/api/v3/sync/pro-order-activities');
  expect(posts).toHaveLength(2);
  const firstPayload = JSON.parse(posts[0].body);
  const secondPayload = JSON.parse(posts[1].body);
  expect(firstPayload.operation_id).toBe(before.operation_id);
  expect(secondPayload.operation_id).not.toBe(firstPayload.operation_id);
  expect(firstPayload.expected_revisions.client).toBe(4);
  expect(secondPayload.expected_revisions.client).toBe(5);
  expect(secondPayload.commande.commande_id).toBe(firstPayload.commande.commande_id);

  const local = await page.evaluate(async (id) => {
    const storage = window.LugdurumStorageV3.create();
    const [operations, orders, lines, documents, client] = await Promise.all([
      storage.getAll('pending_operations'), storage.getAll('commandes_pro'),
      storage.getAll('commandes_pro_lignes'), storage.getAll('documents'), storage.get('clients', id)
    ]);
    return { operations, orders, lines, documents, client };
  }, clientId);
  const superseded = local.operations.find((operation) => operation.operation_id === before.operation_id);
  const resumed = local.operations.find((operation) => operation.type === 'pro-order.activity' &&
    operation.operation_id !== before.operation_id);
  expect(superseded.state).toBe('superseded');
  expect(resumed).toMatchObject({
    state: 'needs_intervention', last_error: 'pro_order_activity_write_disabled',
    payload: { expected_revisions: { client: 5 } }
  });
  const resumedCommandeId = before.payload.commande.commande_id;
  expect(local.orders.filter((row) => row.commande_id === resumedCommandeId)).toHaveLength(1);
  expect(local.lines.filter((row) => row.commande_id === resumedCommandeId)).toHaveLength(1);
  expect(local.documents.filter((row) => row.commande_id === resumedCommandeId)).toHaveLength(1);
  expect(local.client._server_revision).toBe(5);
});

test('pro-orders V3 conserve les lignes filtrées et calcule les ventes depuis le comptage', async ({ page }) => {
  const calls = await mockPageNetwork(page, 'admin', true);
  await signIn(page);
  await page.locator('#proActivityClient').selectOption(clientId);
  await page.locator('#proActivity20Mode').selectOption('detail');
  const rowA = page.locator('#proActivityLines article.v3ActivityRow[data-sku="TEST_SKU_PRO_A"]');
  await rowA.locator('input[data-field="expected"]').fill('3');
  await rowA.locator('input[data-field="remaining"]').fill('2');
  await page.locator('#proActivitySearch').fill('Vanille Tonka');
  await page.locator('#proActivityLines article.v3ActivityRow[data-sku="TEST_SKU_PRO_B"] input[data-field="deposit"]').fill('2');
  await expect(page.locator('#proActivityInvoiceAmount')).toHaveValue('18.00');
  await page.locator('#proActivitySave').click();
  await expect(page.locator('#v3ProActivityStatus')).toContainText('non confirmée dans D1');

  const lines = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    return (await storage.getAll('commandes_pro_lignes')).filter((row) => row.commande_id.includes('CP_DEPOT_'));
  });
  expect(lines).toHaveLength(2);
  expect(lines.find((line) => line.sku_id === 'TEST_SKU_PRO_A')).toMatchObject({
    quantite_vendue: 1, quantite_deposee: 0
  });
  expect(lines.find((line) => line.sku_id === 'TEST_SKU_PRO_B')).toMatchObject({
    quantite_vendue: 0, quantite_deposee: 2
  });
  expect(calls.filter((call) => call.method === 'POST' &&
    call.pathname === '/api/v3/sync/pro-order-activities')).toHaveLength(1);
});

test('pro-orders V3 réassortit les 20 cL par parfum en mode global', async ({ page }) => {
  const calls = await mockPageNetwork(page, 'admin', true);
  await signIn(page);
  await page.locator('#proActivityClient').selectOption(clientId);
  await expect(page.locator('#proActivity20Mode')).toHaveValue('global');
  const row = page.locator('#proActivityLines article.v3ActivityRow[data-sku="TEST_SKU_PRO_B"]');
  await row.locator('input[data-global-sku="TEST_SKU_PRO_B"]').fill('2');
  await page.locator('#proActivitySave').click();
  await expect(page.locator('#v3ProActivityStatus')).toContainText('non confirmée dans D1');

  const local = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [orders, lines, documents] = await Promise.all([
      storage.getAll('commandes_pro'), storage.getAll('commandes_pro_lignes'), storage.getAll('documents')
    ]);
    return {
      orders: orders.filter((row) => row.commande_id.includes('CP_DEPOT_')),
      lines: lines.filter((row) => row.commande_id.includes('CP_DEPOT_')),
      documents: documents.filter((row) => row.commande_id?.includes('CP_DEPOT_'))
    };
  });
  expect(local.orders).toHaveLength(1);
  expect(local.orders[0]).toMatchObject({
    type_operation: 'depot_vente_complet', statut: 'stock_mis_a_jour', montant_total_ttc: '0.00'
  });
  expect(local.lines).toHaveLength(1);
  expect(local.lines[0]).toMatchObject({
    sku_id: 'TEST_SKU_PRO_B', quantite: 2, quantite_deposee: 2,
    quantite_vendue: 0, quantite_reprise: 0
  });
  expect(local.documents).toHaveLength(0);
  expect(calls.filter((call) => call.method === 'POST' &&
    call.pathname === '/api/v3/sync/pro-order-activities')).toHaveLength(1);
});

test('pro-orders V3 crée un client local et attend sa confirmation avant le dépôt', async ({ page }) => {
  const calls = await mockPageNetwork(page);
  await signIn(page);
  await page.locator('#proActivityNewClientToggle').click();
  await page.locator('#proActivityClientCommercialName').fill('Cave nouvelle synthétique');
  await page.locator('#proActivityClientLegalName').fill('SAS Cave nouvelle');
  await page.locator('#proActivityClientSiren').fill('123456789');
  await page.locator('#proActivityClientSiret').fill('12345678901234');
  await page.locator('#proActivityClientEmail').fill('cave@example.test');
  const row = page.locator('#proActivityLines article.v3ActivityRow[data-sku="TEST_SKU_PRO_A"]');
  await row.locator('input[data-field="deposit"]').fill('2');
  await page.locator('#proActivitySave').click();
  await expect(page.locator('#v3ProActivityStatus')).toContainText('Fiche client et opération conservées dans IndexedDB');

  const local = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [clients, orders, lines, operations] = await Promise.all([
      storage.getAll('clients'), storage.getAll('commandes_pro'),
      storage.getAll('commandes_pro_lignes'), storage.getAll('pending_operations')
    ]);
    return {
      client: clients.find((row) => row.siret === '12345678901234'),
      orders: orders.filter((row) => row.commande_id.includes('CP_DEPOT_')),
      lines: lines.filter((row) => row.commande_id.includes('CP_DEPOT_')),
      operations: operations.filter((row) => ['client.upsert', 'pro-order.activity'].includes(row.type))
    };
  });
  expect(local.client.client_id).toMatch(/^CLI_[0-9a-f-]{36}$/i);
  expect(local.client).toMatchObject({
    nom_commercial: 'Cave nouvelle synthétique',
    raison_sociale: 'SAS Cave nouvelle', siren: '123456789', email: 'cave@example.test',
    _server_revision: 0, _v3_sync_state: 'pending'
  });
  expect(local.orders).toHaveLength(1);
  expect(local.orders[0].client_id).toBe(local.client.client_id);
  expect(local.lines).toHaveLength(1);
  expect(local.lines[0]).toMatchObject({ sku_id: 'TEST_SKU_PRO_A', quantite_deposee: 2 });
  const clientOperation = local.operations.find((row) => row.type === 'client.upsert');
  const activity = local.operations.find((row) => row.type === 'pro-order.activity');
  expect(clientOperation).toBeTruthy();
  expect(activity.depends_on_operation_id).toBe(clientOperation.operation_id);
  expect(activity.payload.expected_revisions.client).toBe(0);
  expect(calls.filter((call) => call.method === 'POST' &&
    ['/api/v3/sync/clients', '/api/v3/sync/pro-order-activities'].includes(call.pathname))).toHaveLength(0);

  await expect(page.locator('#proActivityPending button[data-retry-activity]')).toHaveCount(1);
  await page.locator('#proActivityPending button[data-retry-activity]').click();
  await expect(page.locator('#v3ProActivityStatus')).toContainText('Le client n’est pas encore confirmé dans D1');
  expect(calls.filter((call) => call.pathname === '/api/v3/sync/clients')).toHaveLength(1);
  expect(calls.filter((call) => call.pathname === '/api/v3/sync/pro-order-activities')).toHaveLength(0);
});

test('pro-orders V3 réutilise le client synchronisé quand le SIRET existe déjà', async ({ page }) => {
  const calls = await mockPageNetwork(page, 'admin', false, { siret: '12345678901234' });
  await signIn(page);
  await page.locator('#proActivityNewClientToggle').click();
  await page.locator('#proActivityClientCommercialName').fill('Nouvelle enseigne saisie');
  await page.locator('#proActivityClientSiret').fill('123 456 789 01234');
  const row = page.locator('#proActivityLines article.v3ActivityRow[data-sku="TEST_SKU_PRO_A"]');
  await row.locator('input[data-field="deposit"]').fill('2');
  await page.locator('#proActivitySave').click();
  await expect(page.locator('#v3ProActivityStatus')).toContainText('non confirmée dans D1');
  const local = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [clients, orders, operations] = await Promise.all([
      storage.getAll('clients'), storage.getAll('commandes_pro'), storage.getAll('pending_operations')
    ]);
    return {
      clients: clients.filter((row) => String(row.siret || '').replace(/\D/g, '') === '12345678901234'),
      orders: orders.filter((row) => row.commande_id.includes('CP_DEPOT_')),
      clientOperations: operations.filter((row) => row.type === 'client.upsert'),
      activities: operations.filter((row) => row.type === 'pro-order.activity')
    };
  });
  expect(local.clients).toHaveLength(1);
  expect(local.orders).toHaveLength(1);
  expect(local.orders[0].client_id).toBe(clientId);
  expect(local.clientOperations).toHaveLength(0);
  expect(local.activities).toHaveLength(1);
  expect(local.activities[0].depends_on_operation_id).toBeUndefined();
  expect(local.activities[0].payload.expected_revisions.client).toBe(4);
  expect(calls.filter((call) => call.pathname === '/api/v3/sync/clients')).toHaveLength(0);
  expect(calls.filter((call) => call.pathname === '/api/v3/sync/pro-order-activities')).toHaveLength(1);
});

test('pro-orders V3 enregistre un réassort seul sans créer de document', async ({ page }) => {
  const calls = await mockPageNetwork(page);
  await signIn(page);
  await expect(page.locator('#proActivityClient')).toContainText('Cave test pro');
  await page.locator('#proActivityClient').selectOption(clientId);
  await page.locator('#proActivityType').selectOption('depot_vente_reappro');
  const row = page.locator('#proActivityLines article.v3ActivityRow[data-sku="TEST_SKU_PRO_A"]');
  await row.locator('input[data-field="deposit"]').fill('4');
  await page.locator('#proActivitySave').click();
  await expect(page.locator('#v3ProActivityStatus')).toContainText('non confirmée dans D1');
  const local = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [orders, lines, documents, operations] = await Promise.all([
      storage.getAll('commandes_pro'), storage.getAll('commandes_pro_lignes'),
      storage.getAll('documents'), storage.getAll('pending_operations')
    ]);
    return { orders, lines, documents, operations };
  });
  expect(local.orders).toHaveLength(1);
  expect(local.orders[0]).toMatchObject({ type_operation: 'depot_vente_reappro', statut: 'stock_mis_a_jour', montant_total_ttc: '0.00' });
  expect(local.lines[0]).toMatchObject({ quantite: 4, quantite_deposee: 4, quantite_vendue: 0, quantite_reprise: 0, quantite_facturee: 0 });
  expect(local.documents).toHaveLength(0);
  expect(local.operations.find((row) => row.type === 'pro-order.activity').payload.document).toBeNull();
  const post = calls.find((call) => call.pathname === '/api/v3/sync/pro-order-activities');
  expect(JSON.parse(post.body).document).toBeNull();
});

test('pro-orders V3 ne lit aucun client ni catalogue pour un vendeur', async ({ page }) => {
  const calls = await mockPageNetwork(page, 'vendeur');
  await page.goto('pro-orders-v3.html?backend=v3');
  await page.locator('#v3AuthUserId').fill('TEST_SELLER_PRO_ORDERS');
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3ProAccessDenied')).toBeVisible();
  expect(calls.some((call) => call.pathname === '/api/v3/core-data')).toBe(false);
  expect(calls.some((call) => call.pathname === '/api/v3/sync/pro-orders')).toBe(false);
  expect(calls.some((call) => call.pathname === '/api/v3/sync/pro-order-activities')).toBe(false);
});

test.describe('pro-orders V3 — shell PWA hors ligne', () => {
  test.use({ serviceWorkers: 'allow' });

  test('saisit une commande historique après rechargement hors ligne sans envoyer de requête métier', async ({ page }) => {
    const calls = await mockPageNetwork(page);
    await signIn(page);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
    await expect.poll(() => page.evaluate(async () => {
      const cache = await caches.open('lugdurum-cache-v3-pro-orders-v6');
      const paths = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
      return ['pro-orders-v3.html', 'pro-orders-v3.css', 'pro-orders-v3.js', 'pro-deposit-v3.js',
        'lugdurum-storage-v3.js', 'lugdurum-v3-auth.js', 'lugdurum-api.js', 'lugdurum-sync-v3.js']
        .every((path) => paths.has(new URL(path, location.href).pathname));
    })).toBe(true);

    await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', {
      configurable: true, get: () => false
    }));
    await page.context().setOffline(true);
    await page.reload();
    await expect(page.locator('#v3AuthOffline')).toBeVisible();
    await page.locator('#v3AuthOffline').click();
    await expect(page.locator('#v3ProOrdersApp')).toBeVisible();
    await expect(page.locator('#proClient')).toContainText('Cave test pro');
    await expect(page.locator('#proActivityClientType option[value="cave_independante"]')).toHaveText('Cave independante');
    await page.locator('#proClient').selectOption(clientId);
    await page.locator('#proInvoiceNumber').fill('F-TEST-OFFLINE-001');
    await page.locator('#proLines .proSku').nth(0).selectOption('TEST_SKU_PRO_A');
    await page.locator('#proLines .proUnitPrice').nth(0).fill('12.50');
    await page.locator('#proSave').click();
    await expect(page.locator('#v3ProFormStatus')).toContainText('Synchronisation en attente');
    const queued = await page.evaluate(async () => {
      const storage = window.LugdurumStorageV3.create();
      const operations = await storage.getAll('pending_operations');
      return { operations, localKeys: Object.keys(localStorage) };
    });
    expect(queued.operations.some((op) => op.type === 'pro-order.save' && op.state === 'pending')).toBe(true);
    expect(queued.localKeys).toEqual([]);
    expect(calls.filter((call) => call.method === 'POST' && call.pathname !== '/api/v3/auth/login')).toHaveLength(0);
  });
  test('garde un nouveau client et son dépôt dans IndexedDB hors ligne après rechargement', async ({ page }) => {
    const calls = await mockPageNetwork(page);
    await signIn(page);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
    await expect.poll(() => page.evaluate(async () => {
      const cache = await caches.open('lugdurum-cache-v3-pro-orders-v6');
      const paths = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
      return ['pro-orders-v3.html', 'pro-orders-v3.css', 'pro-orders-v3.js', 'pro-deposit-v3.js',
        'lugdurum-storage-v3.js', 'lugdurum-v3-auth.js', 'lugdurum-api.js', 'lugdurum-sync-v3.js']
        .every((path) => paths.has(new URL(path, location.href).pathname));
    })).toBe(true);

    await page.context().setOffline(true);
    await page.locator('#proActivityNewClientToggle').click();
    await page.locator('#proActivityClientCommercialName').fill('Cave hors ligne');
    await page.locator('#proActivityClientSiret').fill('99887766554433');
    const row = page.locator('#proActivityLines article.v3ActivityRow[data-sku="TEST_SKU_PRO_A"]');
    await row.locator('input[data-field="deposit"]').fill('2');
    await page.locator('#proActivitySave').click();
    await expect(page.locator('#v3ProActivityStatus')).toContainText('conservées dans IndexedDB');
    expect(calls.filter((call) => call.method === 'POST' &&
      ['/api/v3/sync/clients', '/api/v3/sync/pro-order-activities'].includes(call.pathname))).toHaveLength(0);

    await page.reload();
    await expect(page.locator('#v3AuthOffline')).toBeVisible();
    await page.locator('#v3AuthOffline').click();
    await expect(page.locator('#v3ProOrdersApp')).toBeVisible();
    await expect(page.locator('#proActivityPending button[data-retry-activity]')).toHaveCount(1);
    const queued = await page.evaluate(async () => {
      const storage = window.LugdurumStorageV3.create();
      const [clients, orders, lines, operations] = await Promise.all([
        storage.getAll('clients'), storage.getAll('commandes_pro'),
        storage.getAll('commandes_pro_lignes'), storage.getAll('pending_operations')
      ]);
      return {
        client: clients.find((row) => row.siret === '99887766554433'),
        orders: orders.filter((row) => row.commande_id.includes('CP_DEPOT_')),
        lines: lines.filter((row) => row.commande_id.includes('CP_DEPOT_')),
        operations: operations.filter((row) => ['client.upsert', 'pro-order.activity'].includes(row.type))
      };
    });
    expect(queued.client?._v3_sync_state).toBe('pending');
    expect(queued.orders).toHaveLength(1);
    expect(queued.lines).toHaveLength(1);
    expect(queued.operations.filter((row) => row.type === 'client.upsert')).toHaveLength(1);
    expect(queued.operations.filter((row) => row.type === 'pro-order.activity')).toHaveLength(1);
    expect(calls.filter((call) => call.method === 'POST' &&
      ['/api/v3/sync/clients', '/api/v3/sync/pro-order-activities'].includes(call.pathname))).toHaveLength(0);
  });
});