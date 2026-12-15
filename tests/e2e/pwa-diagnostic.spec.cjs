const { test, expect } = require('@playwright/test');

async function blockExternalRequests(page) {
  const appOrigin = 'http://127.0.0.1:4173';
  await page.route('**/*', async route => {
    if (new URL(route.request().url()).origin !== appOrigin) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
}

async function delayExternalRequests(page) {
  const appOrigin = 'http://127.0.0.1:4173';
  let resolveExternalRequest;
  const externalRequestSeen = new Promise(resolve => {
    resolveExternalRequest = resolve;
  });
  await page.route('**/*', async route => {
    if (new URL(route.request().url()).origin !== appOrigin) {
      resolveExternalRequest();
      await new Promise(resolve => setTimeout(resolve, 2500));
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
  return externalRequestSeen;
}

test('l’accueil donne accès au diagnostic dans la même fenêtre et expose le mode PWA', async ({ page }) => {
  await blockExternalRequests(page);
  await page.addInitScript(() => {
    localStorage.setItem('lugdurum_current_user_id', 'U_JEROME');
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
  });

  await page.goto('./index.html');
  const link = page.locator('#diagnosticSyncLink');
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', './diagnostic-sync.html');
  expect(await link.getAttribute('target')).toBeNull();

  await link.click();
  await expect(page).toHaveURL(/\/diagnostic-sync\.html$/);
  await expect(page.getByRole('heading', { name: 'Diagnostic synchro' })).toBeVisible();
  await expect(page.locator('#runtimeDisplayMode')).toHaveText('PWA autonome');
  await expect(page.locator('#runtimeIosStandalone')).toHaveText('Oui');
  await expect(page.locator('#runtimeCleanupVersion')).toHaveText('8-closed-day-sales-retention');
  await expect(page.locator('#runtimeScriptVersions')).toContainText('lugdurum-api.js (chargé');
  await expect(page.locator('#runtimeScriptVersions')).toContainText('diagnostic-sync.js (chargé');
  await expect(page.locator('.runtimeDiagnostic')).toContainText('ne permet pas de déterminer');
  expect(page.context().pages()).toHaveLength(1);

  const homeLink = page.getByRole('link', { name: 'Retour à l’accueil' });
  await expect(homeLink).toHaveAttribute('href', './index.html');
  await homeLink.click();
  await expect(page).toHaveURL(/\/index\.html$/);

  const manifest = await page.evaluate(async () => {
    const response = await fetch('./manifest.webmanifest');
    return response.json();
  });
  expect(manifest.scope).toBe('./');
  expect(manifest.start_url).toBe('./');
});

for (const profile of [
  { userId: 'U_ANTHONY', name: 'Anthony' },
  { userId: 'U_WILL', name: 'William' }
]) {
  test(`l’accueil masque le diagnostic pour ${profile.name}`, async ({ page }) => {
    await blockExternalRequests(page);
    await page.addInitScript((userId) => {
      localStorage.setItem('lugdurum_current_user_id', userId);
    }, profile.userId);

    await page.goto('./index.html');
    await expect(page.locator('#currentUserName')).toContainText(profile.name);
    await expect(page.locator('#diagnosticSyncLink')).toHaveCount(0);
    const storageLink = page.locator('#storageRecoveryLink');
    await expect(storageLink).toBeVisible();
    await expect(storageLink).toHaveAttribute('href', './diagnostic-sync.html?storage_only=1');
  });
}

test('l’accueil masque le diagnostic quand aucun profil n’est identifié', async ({ page }) => {
  await blockExternalRequests(page);
  await page.addInitScript(() => {
    localStorage.removeItem('lugdurum_current_user_id');
  });

  await page.goto('./index.html');
  await expect(page.locator('#currentUserName')).toContainText('Choisir vendeur');
  await expect(page.locator('#diagnosticSyncLink')).toHaveCount(0);
  await expect(page.locator('#storageRecoveryLink')).toBeVisible();
});

test('le lien suit immédiatement le changement de profil pendant le chargement', async ({ page }) => {
  const externalRequestSeen = delayExternalRequests(page);
  await page.addInitScript(() => {
    localStorage.setItem('lugdurum_current_user_id', 'U_JEROME');
  });

  await page.goto('./index.html');
  await externalRequestSeen;
  await expect(page.locator('#diagnosticSyncLink')).toBeVisible();

  await page.evaluate(() => window.LugdurumUsers.select('U_ANTHONY'));
  await expect(page.locator('#currentUserName')).toContainText('Anthony');
  await expect(page.locator('#diagnosticSyncLink')).toHaveCount(0);

  await page.evaluate(() => window.LugdurumUsers.select('U_JEROME'));
  await expect(page.locator('#currentUserName')).toContainText('Jérôme');
  await expect(page.locator('#diagnosticSyncLink')).toBeVisible();
});

test('le diagnostic identifie une consultation depuis un navigateur', async ({ page }) => {
  await blockExternalRequests(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: false });
  });

  await page.goto('./diagnostic-sync.html');
  await expect(page.locator('#runtimeDisplayMode')).toHaveText('Navigateur');
  await expect(page.locator('#runtimeIosStandalone')).toHaveText('Non');
  await expect(page.locator('#runtimeServiceWorker')).not.toHaveText('Lecture…');
});

test('la récupération vendeur fonctionne hors ligne sans exposer les outils de transactions', async ({ page, context }) => {
  await blockExternalRequests(page);
  await page.goto('./diagnostic-sync.html?storage_only=1');
  await page.evaluate(() => {
    const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    localStorage.setItem('lugdurum_missions_stock', JSON.stringify([
      { mission_id: 'M_DONE', statut: 'cloture' }
    ]));
    localStorage.setItem('lugdurum_journees', JSON.stringify([
      { journee_id: 'J_DONE', mission_id: 'EV_DONE', stock_mission_id: 'M_DONE', date: old }
    ]));
    localStorage.setItem('lugdurum_mouvements_stock', JSON.stringify([
      { mouvement_stock_id: 'MV_OLD', stock_mission_id: 'M_DONE', created_at: old }
    ]));
    localStorage.setItem('lugdurum_pending_writes', JSON.stringify([{
      id: 'Q_PENDING', action: 'upsertMouvementStock', payload: {
        mouvement: { mouvement_stock_id: 'MV_PENDING', transaction_id: 'TX_PENDING', stock_mission_id: 'M_DONE', created_at: old }
      }
    }]));
  });
  await context.setOffline(true);

  await expect(page.getByRole('heading', { name: 'Libérer de l’espace' })).toBeVisible();
  await expect.poll(() => page.locator('[data-full-diagnostic]').evaluateAll(nodes =>
    nodes.length === 5 && nodes.every(node => getComputedStyle(node).display === 'none')
  )).toBe(true);
  await expect(page.locator('#salesCacheDiagnostic')).toBeHidden();
  await page.getByRole('button', { name: 'Libérer de l’espace' }).click();
  await expect(page.locator('#storageRecoveryStatus')).toContainText('réserve critique disponible');
  const recovered = await page.evaluate(() => ({
    movements: JSON.parse(localStorage.getItem('lugdurum_mouvements_stock') || '[]').map(row => row.mouvement_stock_id),
    queuedMovements: JSON.parse(localStorage.getItem('lugdurum_pending_writes') || '[]')
      .map(write => write?.payload?.mouvement?.mouvement_stock_id || write?.payload?.mouvement_stock?.mouvement_stock_id)
      .filter(Boolean)
  }));
  expect(recovered.movements).not.toContain('MV_OLD');
  expect(recovered.queuedMovements).toContain('MV_PENDING');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lugdurum_critical_storage_reserve')?.length || 0))
    .toBeGreaterThanOrEqual(16 * 1024);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lugdurum_pending_writes') || '[]').length))
    .toBe(1);
});

test('le bouton diagnostic libère un ancien mouvement tout en gardant la file critique', async ({ page }) => {
  await blockExternalRequests(page);
  await page.addInitScript(() => {
    const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    localStorage.setItem('lugdurum_missions_stock', JSON.stringify([
      { mission_id: 'M_DONE', statut: 'cloture' },
      { mission_id: 'M_ACTIVE', statut: 'en_cours' }
    ]));
    localStorage.setItem('lugdurum_journees', JSON.stringify([
      { journee_id: 'J_DONE', mission_id: 'EV_DONE', stock_mission_id: 'M_DONE', date: old }
    ]));
    localStorage.setItem('lugdurum_mouvements_stock', JSON.stringify([
      { mouvement_stock_id: 'MV_OLD', stock_mission_id: 'M_DONE', created_at: old },
      { mouvement_stock_id: 'MV_ACTIVE', stock_mission_id: 'M_ACTIVE', created_at: old },
      { mouvement_stock_id: 'MV_PENDING', transaction_id: 'TX_PENDING', stock_mission_id: 'M_DONE', created_at: old }
    ]));
    localStorage.setItem('lugdurum_pending_writes', JSON.stringify([{
      id: 'Q_PENDING', action: 'batchUpsert', payload: { operations: [{
        sheetKey: 'mouvementsStock', row: {
          mouvement_stock_id: 'MV_PENDING', transaction_id: 'TX_PENDING',
          stock_mission_id: 'M_DONE', created_at: old
        }
      }] }
    }]));
  });

  await page.goto('./diagnostic-sync.html');
  await page.getByRole('button', { name: 'Libérer de l’espace' }).click();
  await expect(page.locator('#storageRecoveryStatus')).toContainText('libéré — stockage restant :');
  await expect(page.locator('#storageRecoveryStatus')).toContainText('1 écriture(s) en attente conservée(s)');
  await expect(page.locator('#storageRecoveryStatus')).toContainText('réserve critique disponible');

  const result = await page.evaluate(() => ({
    movements: JSON.parse(localStorage.getItem('lugdurum_mouvements_stock') || '[]').map(row => row.mouvement_stock_id),
    queue: localStorage.getItem('lugdurum_pending_writes'),
    reserve: localStorage.getItem('lugdurum_critical_storage_reserve'),
    diagnostic: window.LugdurumSalesCacheCleanup.getDiagnostics()
  }));
  expect(result.movements).toEqual(['MV_ACTIVE', 'MV_PENDING']);
  expect(result.queue).toContain('MV_PENDING');
  expect(result.reserve).toHaveLength(16 * 1024);
  expect(result.diagnostic.critical_reserve_available).toBe(true);
});


test('diagnostic complet suspend le rejeu et supprime uniquement une écriture confirmée', async ({ page }) => {
  await blockExternalRequests(page);
  await page.addInitScript(() => {
    localStorage.setItem('lugdurum_pending_writes', JSON.stringify([
      { id: 'Q_DISCARD', action: 'saveVenteRapideBundle', created_at: '2026-12-13T10:00:00Z', retry_count: 2, last_error: 'test erreur', payload: { transaction: { transaction_id: 'TX_TEST', total_encaisse_ttc: 42, paiement_statut: 'PAYE' } } },
      { id: 'Q_KEEP', action: 'saveFrais', payload: { frais_id: 'F_KEEP' } }
    ]));
    localStorage.setItem('lugdurum_pending_transactions', '[]');
  });
  await page.goto('./diagnostic-sync.html');
  await expect(page.locator('#officialQueueMode')).toContainText('Synchronisation suspendue');
  await expect(page.locator('#officialQueueList')).toContainText('42 €');
  await expect(page.locator('#officialQueueList')).toContainText('test erreur');
  const flush = await page.evaluate(() => window.LugdurumAPI.flushPendingWrites());
  expect(flush.paused).toBe(true);
  await expect(page.locator('#officialQueueCount')).toHaveText('2');
  const discard = page.locator('#officialQueueList article').filter({ hasText: 'Q_DISCARD' }).getByRole('button', { name: 'Supprimer cette opération locale' });
  page.once('dialog', dialog => dialog.dismiss());
  await discard.click();
  await expect(page.locator('#officialQueueCount')).toHaveText('2');
  page.once('dialog', dialog => dialog.accept());
  await discard.click();
  await expect(page.locator('#officialQueueCount')).toHaveText('1');
  await expect(page.locator('#officialQueueList')).not.toContainText('Q_DISCARD');
  await expect(page.locator('#officialQueueList')).toContainText('Q_KEEP');
  const stored = await page.evaluate(() => ({
    writes: JSON.parse(localStorage.getItem('lugdurum_pending_writes')),
    legacy: localStorage.getItem('lugdurum_pending_transactions')
  }));
  expect(stored.writes.map(row => row.id)).toEqual(['Q_KEEP']);
  expect(stored.legacy).toBe('[]');
});


test('la carte API reste en colonne et sans débordement sur mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await blockExternalRequests(page);
  await page.addInitScript(() => {
    localStorage.setItem('lugdurum_current_user_id', 'U_JEROME');
    localStorage.setItem('lugdurum_pending_writes', JSON.stringify([{
      id: 'Q_1797155722630_26c4f249-c1e5-4f0e-95d0-baad00487b4d',
      action: 'saveVenteRapideBundle',
      created_at: '2026-12-13T09:55:22.630Z',
      retry_count: 58,
      last_error: 'Vente refusée : la journée est clôturée ou annulée.',
      payload: { transaction: {
        transaction_id: 'LUG_1797097987711_ADD29FB1-834E-4E36-89A5-0D2B207865B5',
        journee_id: 'J_NOEL_2026_20261212_ARNAS',
        total_encaisse_ttc: 45.99, paiement_statut: 'PAYE'
      } }
    }]));
  });
  await page.goto('./diagnostic-sync.html');
  const card = page.locator('#officialQueueList > article');
  await expect(card).toHaveCount(1);
  await expect(card.locator('h3')).toHaveText('saveVenteRapideBundle');
  await expect(card.locator('p')).toContainText('45.99 €');
  await card.locator('summary').click();
  await expect(card.locator('pre')).toBeVisible();
  const geometry = await card.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const children = [...el.children].map(node => node.getBoundingClientRect());
    return {
      fits: el.scrollWidth <= el.clientWidth + 1 &&
        bounds.right <= document.documentElement.clientWidth + 1 &&
        children.every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1),
      stacked: children.every((rect, i) => i === 0 || rect.top >= children[i - 1].bottom - 1),
      fullWidth: Math.abs(children[3].width - children[1].width) <= 1
    };
  });
  expect(geometry).toEqual({ fits: true, stacked: true, fullWidth: true });
  await expect(card.getByRole('button', { name: 'Supprimer cette opération locale' })).toBeVisible();
  const count = await page.evaluate(() => JSON.parse(localStorage.getItem('lugdurum_pending_writes')).length);
  expect(count).toBe(1);
});
