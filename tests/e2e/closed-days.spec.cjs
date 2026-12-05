const { test, expect } = require('@playwright/test');

test('Journées clôturées : événement réel, filtre de clôture et détail sur stock partagé', async ({ page }) => {
  let closed = false;
  const event = (id, nom) => ({ mission_id: id, nom, ville: nom });
  const day = (id, eventId, stock, date, label, statut) => ({
    journee_id: id, mission_id: eventId, stock_mission_id: stock, date, jour_label: label, statut
  });
  const tx = (id, d, e, stock, amount) => ({
    transaction_id: id, journee_id: d, mission_id: e, stock_mission_id: stock,
    total_encaisse_ttc: amount, mode_paiement: 'CB', statut: 'validee'
  });
  await page.route('**/lugdurum-api.js*', async route => {
    const rows = {
      getMissions: [event('E_C', 'Colombier-Saugnieu'), event('E_COM', 'Communay'), event('E_L', 'Luzinay')],
      getMissionsStock: [event('M_W', 'Stock déporté William'), event('M_COM', 'Stock Communay')],
      getJournees: [
        day('C1', 'E_C', 'M_W', '2026-11-28', 'J1', 'cloture'),
        day('C2', 'E_C', 'M_W', '2026-11-29', 'J2', 'cloture'),
        day('COM', 'E_COM', 'M_COM', '2026-11-28', 'J1', 'cloture'),
        day('L', 'E_L', 'M_COM', '2026-11-29', 'J1', closed ? 'cloture' : 'pret')
      ],
      getTransactions: [tx('T1', 'C1', 'E_C', 'M_W', 1922.49), tx('T2', 'C2', 'E_C', 'M_W', 1348.75),
        tx('T3', 'COM', 'E_COM', 'M_COM', 1057.73), tx('T4', 'L', 'E_L', 'M_COM', 605.88)],
      getFrais: [], getVentesLignes: [], getCatalogue: []
    };
    await route.fulfill({ contentType: 'application/javascript', body:
      'window.LugdurumAPI = Object.fromEntries(Object.entries(' + JSON.stringify(rows) + ').map(([k,v]) => [k, async () => v]));' });
  });
  await page.goto('journees-cloturees.html');
  const cards = page.locator('.closedDayCard');
  await expect(cards).toHaveCount(3);
  await expect(cards.filter({ hasText: 'Colombier-Saugnieu — J1' })).toHaveCount(1);
  await expect(cards.filter({ hasText: 'Colombier-Saugnieu — J2' })).toHaveCount(1);
  await expect(cards.filter({ hasText: 'Communay — J1' })).toHaveCount(1);
  await expect(cards.filter({ hasText: 'Stock déporté William' })).toHaveCount(0);
  await expect(cards.filter({ hasText: 'Luzinay' })).toHaveCount(0);
  await page.locator('#closedSearch').fill('Colombier');
  await expect(cards).toHaveCount(2);
  await cards.filter({ hasText: 'Colombier-Saugnieu — J1' }).getByRole('button', { name: /Voir le détail/ }).click();
  await expect(page.locator('#dayDetailTitle')).toHaveText('Colombier-Saugnieu — J1');
  await expect(page.locator('#detailTickets')).toHaveText('1');
  await expect(page.locator('#dayDetailEditLink')).toHaveAttribute('href', /journee_id=C1$/);
  closed = true;
  await page.reload();
  await expect(cards).toHaveCount(4);
  await expect(cards.filter({ hasText: 'Luzinay — J1' })).toHaveCount(1);
  await expect(cards.filter({ hasText: 'Communay — J1' })).toHaveCount(1);
});
