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
  await expect(page.locator('#runtimeCleanupVersion')).toHaveText('4-consolidated-seven-day-sales-cache');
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
