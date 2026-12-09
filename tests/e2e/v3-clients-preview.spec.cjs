const { test, expect } = require('@playwright/test');

const workerOrigin = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin = 'http://127.0.0.1:4173';
const userId = 'TEST_ADMIN_CLIENTS';
const accessKey = 'J'.repeat(43);
const accessToken = 'synthetic.clients.signature';
const clientId = 'TEST_CLIENT_CLIENTS_001';
const cors = {
  'access-control-allow-origin': appOrigin,
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '600',
  vary: 'Origin'
};

const makeClient = (overrides = {}) => ({
  client_id: clientId,
  type_client: 'caviste',
  nom_commercial: 'Cave des tests',
  raison_sociale: 'SAS Cave des tests',
  siren: '123456789',
  siret: '12345678901234',
  email: 'cave@example.test',
  telephone: '0102030405',
  adresse: '1 rue du Marché',
  code_postal: '69000',
  ville: 'Lyon',
  contact_nom: 'Camille Test',
  statut: 'client_actif',
  conditions_paiement: '30 jours',
  remise_habituelle: '5%',
  source_contact: 'Salon test',
  note: 'Fiche de démonstration',
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-02T10:00:00.000Z',
  _server_revision: 3,
  ...overrides
});

const mockPageNetwork = async (page, options = {}) => {
  const calls = [];
  const clients = options.clients || [makeClient()];
  let conflictTriggered = false;
  const referentials = options.referentials || [
    { client_type: 'caviste', client_statut: 'client_actif' },
    { client_type: 'cave_independante', client_statut: 'prospect' }
  ];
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
          ok: true, access_token: accessToken, token_type: 'Bearer',
          expires_at: new Date(Date.now() + 3600000).toISOString(),
          authenticated_user: {
            user_id: login.user_id, nom: 'Administration test',
            role: options.role || 'admin'
          }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/core-data') {
      expect(request.method()).toBe('GET');
      expect(request.headers().authorization).toBe('Bearer ' + accessToken);
      const table = url.searchParams.get('tables');
      expect(['clients', 'referentiels']).toContain(table);
      expect(url.searchParams.get('include_revisions')).toBe('1');
      const rows = table === 'clients'
        ? (conflictTriggered && options.conflictClient ? [options.conflictClient] : clients)
        : referentials;
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'private, no-store' },
        body: JSON.stringify({
          ok: true,
          [table]: rows,
          pagination: { [table]: { has_more: false, next_cursor: '' } }
        })
      });
      return;
    }
    if (url.pathname === '/api/v3/sync/clients') {
      if (options.conflictOnClientsSync && !conflictTriggered) {
        conflictTriggered = true;
        await route.fulfill({
          status: 409,
          headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
          body: JSON.stringify({ ok: false, error: 'client_revision_conflict', current_revision: 4 })
        });
        return;
      }
      await route.fulfill({
        status: 503,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({ ok: false, error: 'client_write_disabled' })
      });
      return;
    }
    await route.fulfill({
      status: 404,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'not_found' })
    });
  });
  return calls;
};

test('clients V3 lit le cache D1, garde les changements localement et respecte le verrou serveur', async ({ page }) => {
  const calls = await mockPageNetwork(page);
  await page.goto('clients-v3.html?backend=v3');
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();

  await expect(page.locator('#v3ClientsApp')).toBeVisible();
  await expect(page.locator('#v3ClientList')).toContainText('Cave des tests');
  await expect(page.locator('#v3ClientsSource')).toContainText('chargé(s) depuis D1');
  await expect(page.locator('#v3ClientType option[value="cave_independante"]')).toHaveText('Cave independante');

  await page.locator('[data-action="edit"]').click();
  await page.locator('#v3ClientNote').fill('Modification conservée localement');
  await page.locator('#v3ClientSave').click();

  await expect(page.locator('#v3ClientFormStatus')).toContainText('client_write_disabled');
  const stored = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [clients, operations, referentiel] = await Promise.all([
      storage.getAll('clients'),
      storage.getAll('pending_operations'),
      storage.getAll('referentiel')
    ]);
    return { clients, operations, referentiel, localKeys: Object.keys(localStorage) };
  });
  expect(stored.referentiel.find((row) => row.key === 'client_type')?.values).toContain('cave_independante');
  expect(stored.clients).toHaveLength(1);
  expect(stored.clients[0]).toMatchObject({
    client_id: clientId,
    note: 'Modification conservée localement',
    _server_revision: 3,
    _v3_sync_state: 'pending'
  });
  const operation = stored.operations.find((item) => item.type === 'client.upsert');
  expect(operation).toMatchObject({
    state: 'needs_intervention',
    user_id: userId,
    payload: { expected_revision: 3, client: { client_id: clientId } }
  });
  expect(Object.keys(operation.payload.client).sort()).toEqual([
    'adresse', 'client_id', 'code_postal', 'conditions_paiement', 'contact_nom',
    'created_at', 'email', 'nom_commercial', 'note', 'raison_sociale',
    'remise_habituelle', 'siren', 'siret', 'source_contact', 'statut',
    'telephone', 'type_client', 'updated_at', 'ville'
  ].sort());
  expect(stored.localKeys).toEqual([]);
  const post = calls.find((call) => call.pathname === '/api/v3/sync/clients');
  expect(post).toBeTruthy();
  expect(JSON.parse(post.body)).toMatchObject({
    operation_id: operation.operation_id,
    expected_revision: 3,
    client: { client_id: clientId, note: 'Modification conservée localement' }
  });
});

test('clients V3 compare un conflit de révision et accepte la version D1', async ({ page }) => {
  const initial = makeClient();
  const remote = makeClient({
    nom_commercial: 'Cave version D1',
    note: 'Note enregistrée dans D1',
    _server_revision: 4
  });
  const calls = await mockPageNetwork(page, {
    clients: [initial],
    conflictOnClientsSync: true,
    conflictClient: remote
  });
  await page.goto('clients-v3.html?backend=v3');
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await page.locator('[data-action="edit"]').click();
  await page.locator('#v3ClientNote').fill('Modification conservée localement');
  await page.locator('#v3ClientSave').click();

  await expect(page.locator('#v3ClientFormStatus')).toContainText('Conflit de révision client');
  const card = page.locator('[data-client-id="' + clientId + '"]');
  await expect(card.locator('[data-action="retry"]')).toHaveCount(0);
  await card.locator('[data-action="compare-conflict"]').click();
  await expect(card.locator('.v3ClientConflict')).toContainText('Cave version D1');
  await expect(card.locator('.v3ClientConflict')).toContainText('Modification conservée localement');
  await expect(card.locator('.v3ClientConflict')).toContainText('Note enregistrée dans D1');
  await card.locator('[data-action="use-remote"]').click();

  await expect(page.locator('#v3ClientList')).toContainText('Cave version D1');
  await expect(page.locator('#v3ClientFormStatus')).toContainText('Version D1 chargée');
  const stored = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    return {
      clients: await storage.getAll('clients'),
      operations: await storage.getAll('pending_operations')
    };
  });
  expect(stored.clients[0]).toMatchObject({
    client_id: clientId,
    nom_commercial: 'Cave version D1',
    note: 'Note enregistrée dans D1',
    _server_revision: 4,
    _v3_sync_state: 'synced'
  });
  expect(stored.operations.find((item) => item.type === 'client.upsert')).toMatchObject({
    state: 'resolved',
    resolution: 'use_remote'
  });
  expect(calls.filter((call) => call.pathname === '/api/v3/sync/clients')).toHaveLength(1);
});

test('clients V3 réapplique uniquement après comparaison et change de clé d’idempotence', async ({ page }) => {
  const initial = makeClient();
  const remote = makeClient({
    nom_commercial: 'Cave version D1',
    note: 'Note enregistrée dans D1',
    _server_revision: 4
  });
  const calls = await mockPageNetwork(page, {
    clients: [initial],
    conflictOnClientsSync: true,
    conflictClient: remote
  });
  await page.goto('clients-v3.html?backend=v3');
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await page.locator('[data-action="edit"]').click();
  await page.locator('#v3ClientNote').fill('Modification conservée localement');
  await page.locator('#v3ClientSave').click();

  const card = page.locator('[data-client-id="' + clientId + '"]');
  await card.locator('[data-action="compare-conflict"]').click();
  await expect(card.locator('.v3ClientConflict')).toContainText('Note enregistrée dans D1');
  await card.locator('[data-action="reapply-local"]').click();
  await expect(page.locator('#v3ClientFormStatus')).toContainText('client_write_disabled');

  const stored = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    return {
      clients: await storage.getAll('clients'),
      operations: await storage.getAll('pending_operations')
    };
  });
  const oldOperation = stored.operations.find((item) => item.state === 'superseded');
  const newOperation = stored.operations.find((item) => item.type === 'client.upsert' && item.state === 'needs_intervention');
  expect(oldOperation).toBeTruthy();
  expect(newOperation).toBeTruthy();
  expect(newOperation.operation_id).not.toBe(oldOperation.operation_id);
  expect(oldOperation.superseded_by).toBe(newOperation.operation_id);
  expect(newOperation.payload).toMatchObject({
    expected_revision: 4,
    client: { client_id: clientId, note: 'Modification conservée localement' }
  });
  expect(stored.clients[0]).toMatchObject({
    note: 'Modification conservée localement',
    _server_revision: 4,
    _v3_sync_state: 'pending'
  });
  const posts = calls.filter((call) => call.pathname === '/api/v3/sync/clients');
  expect(posts).toHaveLength(2);
  expect(JSON.parse(posts[1].body)).toMatchObject({
    operation_id: newOperation.operation_id,
    expected_revision: 4,
    client: { client_id: clientId, note: 'Modification conservée localement' }
  });
});

test('clients V3 protège les données si un vendeur ouvre la page admin', async ({ page }) => {
  const calls = await mockPageNetwork(page, { role: 'vendeur' });
  await page.goto('clients-v3.html?backend=v3');
  await page.locator('#v3AuthUserId').fill('TEST_SELLER_CLIENTS');
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();

  await expect(page.locator('#v3ClientAccessDenied')).toBeVisible();
  expect(calls.some((call) => call.pathname === '/api/v3/core-data')).toBe(false);
  expect(calls.some((call) => call.pathname === '/api/v3/sync/clients')).toBe(false);
});

test.describe('clients V3 — shell PWA hors ligne', () => {
  test.use({ serviceWorkers: 'allow' });

  test('clients V3 reprend son shell et ses fiches depuis IndexedDB après rechargement hors ligne', async ({ page }) => {
  const calls = await mockPageNetwork(page);
  await page.goto('clients-v3.html?backend=v3');
  await page.locator('#v3AuthUserId').fill(userId);
  await page.locator('#v3AuthAccessKey').fill(accessKey);
  await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3ClientList')).toContainText('Cave des tests');
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
  await expect.poll(() => page.evaluate(async () => {
    const cache = await caches.open('lugdurum-cache-v3-clients-v2');
    const paths = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
    return ['clients-v3.html', 'clients-v3.css', 'clients-v3.js', 'lugdurum-storage-v3.js',
      'lugdurum-v3-auth.js', 'lugdurum-api.js', 'lugdurum-sync-v3.js']
      .every((path) => paths.has(new URL(path, location.href).pathname));
  })).toBe(true);

  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', {
    configurable: true, get: () => false
  }));
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('#v3AuthOffline')).toBeVisible();
  await page.locator('#v3AuthOffline').click();
  await expect(page.locator('#v3ClientsApp')).toBeVisible();
  await expect(page.locator('#v3ClientList')).toContainText('Cave des tests');
  await expect(page.locator('#v3ClientsSource')).toContainText('lecture hors ligne');

  await page.locator('#v3ClientNew').click();
  await expect(page.locator('#v3ClientType option[value="cave_independante"]')).toHaveText('Cave independante');
  await page.locator('#v3ClientCommercialName').fill('Client créé sans réseau');
  await page.locator('#v3ClientEmail').fill('offline@example.test');
  await page.locator('#v3ClientSave').click();
  await expect(page.locator('#v3ClientFormStatus')).toContainText('synchronisée quand une session en ligne');
  const local = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [clients, operations] = await Promise.all([
      storage.getAll('clients'), storage.getAll('pending_operations')
    ]);
    return { clients, operations, localKeys: Object.keys(localStorage) };
  });
  expect(local.clients.some((client) => client.nom_commercial === 'Client créé sans réseau')).toBe(true);
  expect(local.operations.some((operation) => operation.type === 'client.upsert' &&
    operation.state === 'pending')).toBe(true);
  expect(local.localKeys).toEqual([]);
  expect(calls.filter((call) => call.method === 'POST' && call.pathname !== '/api/v3/auth/login')).toHaveLength(0);
});
  })