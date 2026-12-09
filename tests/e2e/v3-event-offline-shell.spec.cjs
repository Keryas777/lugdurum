const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'allow' });

test('shell évènement V3 et reprise du profil IndexedDB après fermeture hors ligne', async ({ page }) => {
  await page.goto('inscriptions-evenements.html?backend=v3');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // Use a second navigation to activate the installed worker; an immediate reload can detach Chromium's page.
  await page.goto('inscriptions-evenements.html?backend=v3');
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  const shellState = await page.evaluate(async () => {
    const cache = await caches.open('lugdurum-cache-v3-events-v1');
    const paths = [
      'inscriptions-evenements.html',
      'inscriptions-evenements.css',
      'lugdurum-storage-v3.js',
      'lugdurum-v3-auth.js',
      'lugdurum-sync-v3.js',
      'lugdurum-api.js',
      'inscriptions-evenements.js',
      'pwa.js'
    ];
    const entries = await Promise.all(paths.map(async (path) =>
      Boolean(await cache.match(new URL(path, location.href).href))
    ));
    const retained = await Promise.all([
      'lugdurum-cache-v3-stock-prep-v1',
      'lugdurum-cache-v3-production-v3'
    ].map((name) => caches.has(name)));
    return { entries, retained };
  });
  expect(shellState.entries.every(Boolean)).toBe(true);
  expect(shellState.retained).toEqual([true, true]);

  await page.evaluate(async () => {
    localStorage.setItem('lugdurum_pwa_version', 'ancienne-version');
    const storage = window.LugdurumStorageV3.create();
    await storage.putMeta('v3:offline-profile:v1', {
      user_id: 'U_JEROME',
      nom: 'Jay',
      role: 'admin',
      saved_at: new Date().toISOString()
    });
  });
  await page.reload();
  await expect.poll(() => page.evaluate(async () =>
    (await Promise.all(
      ['lugdurum-cache-v3-stock-prep-v1', 'lugdurum-cache-v3-production-v3']
        .map((name) => caches.has(name))
    )).every(Boolean)
  )).toBe(true);

  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await expect(page.locator('#v3AuthOffline')).toBeVisible();
  await page.locator('#v3AuthOffline').click();
  await expect(page.locator('#v3AuthSession')).toContainText('Mode hors ligne : Jay (administrateur)');
  await expect(page.locator('#v3AuthStatus')).toContainText('cache et nouvelles opérations restent sur cet appareil');
});
