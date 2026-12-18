const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'allow' });

const pages = [
  {
    label: 'frais V3',
    path: 'frais.html',
    cache: 'lugdurum-cache-v3-fees-v2',
    assets: ['frais.html', 'frais.css', 'lugdurum-storage-v3.js', 'lugdurum-sync-v3.js', 'lugdurum-v3-auth.js', 'lugdurum-api.js', 'lugdurum-users.js', 'frais.js', 'pwa.js']
  },
  {
    label: 'vente rapide V3',
    path: 'vente-rapide-v3.html',
    cache: 'lugdurum-cache-v3-sales-v2',
    assets: ['vente-rapide-v3.html', 'vente-rapide-v3.css', 'lugdurum-storage-v3.js', 'lugdurum-sync-v3.js', 'lugdurum-v3-auth.js', 'lugdurum-api.js', 'vente-rapide-v3.js', 'pwa.js']
  }
];

for (const scenario of pages) {
  test(`${scenario.label} garde son shell et reprend son profil après reload hors ligne`, async ({ page }) => {
    await page.goto(`${scenario.path}?backend=v3`);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await expect(page.locator('#v3AuthPanel')).toBeVisible();
    // clients.claim() prend en charge la page initiale; attendre le contrôleur évite une navigation en course.
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

    const shellReady = await page.evaluate(async ({ cacheName, assets }) => {
      const cache = await caches.open(cacheName);
      const results = await Promise.all(assets.map(async (path) =>
        Boolean(await cache.match(new URL(path, location.href).href))
      ));
      return results.every(Boolean);
    }, { cacheName: scenario.cache, assets: scenario.assets });
    expect(shellReady).toBe(true);

    // La prise de contrôle du service worker peut provoquer un reload concurrent.
    // Réessayer l’écriture dans le nouveau contexte avant de couper le réseau.
    await expect(async () => {
      await page.evaluate(async () => {
        const storage = window.LugdurumStorageV3.create();
        await storage.putMeta('v3:offline-profile:v1', {
          user_id: 'U_JEROME',
          nom: 'Jay',
          role: 'admin',
          saved_at: new Date().toISOString()
        });
      });
    }).toPass({ timeout: 15_000 });
    await page.context().setOffline(true);
    await page.reload();
    await expect(page.locator('#v3AuthPanel')).toBeVisible();
    await expect(page.locator('#v3AuthOffline')).toBeVisible();
    await page.locator('#v3AuthOffline').click();
    await expect(page.locator('#v3AuthSession')).toContainText('Mode hors ligne : Jay (administrateur)');
    await expect(page.locator('#v3AuthStatus')).toContainText('cache et nouvelles opérations restent sur cet appareil');
  });
}
