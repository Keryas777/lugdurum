const { test, expect } = require('@playwright/test');

const data = {
  missions: [
    { mission_id: 'EVT_A', nom: 'Marché A' },
    { mission_id: 'EVT_B', nom: 'Marché B' }
  ],
  journees: [
    { journee_id: 'J_A1', mission_id: 'EVT_A', stock_mission_id: 'STOCK_SHARED', date: '2026-12-05' },
    { journee_id: 'J_A2', mission_id: 'EVT_A', stock_mission_id: 'STOCK_SHARED', date: '2026-12-06' },
    { journee_id: 'J_B', mission_id: 'EVT_B', stock_mission_id: 'STOCK_SHARED', date: '2026-12-05' },
    { journee_id: 'J_OLD', mission_id: 'EVT_A', date: '2025-12-05' }
  ],
  catalogue: [
    { sku_id: 'VB_50', parfum_code: 'VB', parfum_nom: 'Vanille Bleue', format_cl: 50 },
    { sku_id: 'VB_20', parfum_code: 'VB', parfum_nom: 'Vanille Bleue', format_cl: 20 }
  ],
  transactions: [{
    transaction_id: 'T_FALLBACK', journee_id: 'J_B', mission_id: 'STOCK_SHARED',
    detail_ticket: JSON.stringify([{ type: 'bottle', sku_id: 'VB_50', quantite: 2, prix_unitaire_ttc: 30 }])
  }],
  ventesLignes: [
    ['L1','J_A1','VB_50',2], ['L2','J_A1','VB_50',3],
    ['L3','J_A2','VB_50',4], ['L4','J_B','VB_50',1],
    ['L5','J_A1','VB_20',2], ['L6','J_OLD','VB_50',8]
  ].map(([ligne_id,journee_id,sku_id,quantite]) => ({
    ligne_id, journee_id, mission_id: 'STOCK_SHARED', sku_id, quantite, prix_unitaire_ttc: 30
  })),
  commandesPro: [{ commande_id: 'C1', date_livraison_prevue: '2026-12-07' }],
  commandesLignes: [{ ligne_id: 'CL1', commande_id: 'C1', sku_id: 'VB_50', quantite: 6, prix_unitaire_ttc: 20 }]
};

test.beforeEach(async ({ page }) => {
  await page.route('**/lugdurum-api.js*', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'window.LugdurumAPI = { getCoreData: async () => (' + JSON.stringify(data) + ') };'
  }));
  await page.goto('stats-produits.html');
  await page.locator('#productYearSelect').selectOption('2026');
});

test('ventile le SKU par date et évènement, y compris le ticket de secours et les cavistes', async ({ page }) => {
  const tile = page.locator('[data-product-key="VB_50"]');
  await expect(tile.locator('.productVisualQty')).toHaveText('18');
  await tile.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading')).toHaveText('Vanille Bleue · 50 cL');
  const rows = dialog.locator('.productDetailsRow');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText('Cavistes / commandes pro');
  await expect(rows.nth(0)).toContainText('07/12/2026');
  await expect(rows.nth(0).locator('.productDetailsQuantity')).toHaveText('6');
  await expect(rows.nth(1)).toContainText('06/12/2026');
  await expect(rows.nth(1).locator('.productDetailsQuantity')).toHaveText('4');
  await expect(rows.nth(2)).toContainText('Marché A');
  await expect(rows.nth(2).locator('.productDetailsQuantity')).toHaveText('5');
  await expect(rows.nth(3)).toContainText('Marché B');
  await expect(rows.nth(3).locator('.productDetailsQuantity')).toHaveText('3');
  await expect(dialog).not.toContainText('STOCK_SHARED');
  await dialog.getByRole('button', { name: 'Fermer' }).click();
  await expect(dialog).not.toBeVisible();
});

test('respecte les filtres canal, format et année sans mélanger les références', async ({ page }) => {
  await page.getByRole('button', { name: 'Marchés', exact: true }).click();
  await page.getByRole('button', { name: '20 cL / coffrets', exact: true }).click();
  await expect(page.locator('[data-product-key="VB_50"]')).toHaveCount(0);
  await page.locator('[data-product-key="VB_20"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText('Vanille Bleue · 20 cL');
  await expect(dialog.locator('.productDetailsQuantity')).toHaveText('2');
  await dialog.getByRole('button', { name: 'Fermer' }).click();
  await page.getByRole('button', { name: '50 cL', exact: true }).click();
  await page.locator('#productYearSelect').selectOption('2025');
  await page.locator('[data-product-key="VB_50"]').click();
  await expect(dialog.locator('.productDetailsQuantity')).toHaveText('8');
  await expect(dialog).toContainText('05/12/2025');
});
