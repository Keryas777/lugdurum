const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'allow' });

const previewPages = [
  'production-dashboard-v3.html',
  'recipes-v3.html',
  'cuvees-v3.html',
  'materials-v3.html'
];

test('production V3 preview pages require admin login before showing data', async ({ page }) => {
  const apiRequests = [];
  page.on('request', (request) => {
    if (request.url().includes('lugdurum-api-v3-dev')) apiRequests.push(request.url());
  });

  for (const path of previewPages) {
    await page.goto(path + '?backend=v3');
    await expect(page.locator('#v3AuthPanel')).toBeVisible();
    await expect(page.locator('#v3AuthUserId')).toBeVisible();
    await expect(page.locator('#v3ProductionApp')).toBeHidden();
    await expect(page.locator('#v3ProductionDenied')).toBeHidden();
    const config = await page.evaluate(() => window.LugdurumV3Config);
    expect(config.environment).toBe('development');
    expect(config.modules.production).toBe('v3');
  }

  expect(apiRequests).toEqual([]);
});

test('production V3 page shows a local-only gate without the explicit backend flag', async ({ page }) => {
  await page.goto('recipes-v3.html');
  await expect(page.locator('#v3ProductionLocalError')).toBeVisible();
  await expect(page.locator('#v3ProductionApp')).toBeHidden();
  await expect(page.locator('#v3AuthPanel')).toBeHidden();
});

test('production V3 shell can reopen offline after installation', async ({ page, context }) => {
  await page.goto('recipes-v3.html?backend=v3');
  await page.evaluate(async () => {
    await window.registerLugdurumV3ProductionServiceWorker();
  });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#v3ProductionLocalError')).toBeHidden();
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await expect(page.locator('h1')).toHaveText('Recettes & historique');
  await context.setOffline(false);
});
