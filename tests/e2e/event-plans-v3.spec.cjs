const { test, expect } = require('@playwright/test');

test('prévisualisation V3 reprend le cache historique dans IndexedDB sans vider localStorage', async ({ page }) => {
  const legacyRows = [{
    inscription_id: 'INS_LOCAL_V3_001', nom: 'Salon local hors ligne', statut: 'EN_ATTENTE_REPONSE',
    date_debut: '2026-12-19', date_fin: '2026-12-19', acceptation: false,
    vendeurs_prevus: JSON.stringify([{ user_id: 'U_JEROME' }]), created_at: '2026-12-01T10:00:00.000Z'
  }];
  await page.addInitScript((rows) => {
    localStorage.setItem('lugdurum_inscriptions_evenements', JSON.stringify(rows));
  }, legacyRows);

  await page.goto('inscriptions-evenements.html?backend=v3');
  await expect(page.locator('.inscriptionCard')).toContainText('Salon local hors ligne');
  await expect(page.locator('#formStatus')).toContainText('Données IndexedDB affichées');

  const state = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const rows = await storage.getAll('inscriptions_evenements');
    return {
      row: rows.find((item) => item.inscription_id === 'INS_LOCAL_V3_001'),
      legacy: localStorage.getItem('lugdurum_inscriptions_evenements')
    };
  });
  expect(state.row._v3_sync_state).toBe('legacy');
  expect(state.row._server_revision).toBeUndefined();
  expect(JSON.parse(state.legacy)).toHaveLength(1);
});

test('prévisualisation V3 enregistre une acceptation, son évènement et ses journées en une file locale', async ({ page }) => {
  await page.goto('inscriptions-evenements.html?backend=v3');
  await page.locator('#nameInput').fill('Foire synthétique V3');
  await page.locator('#startDateInput').fill('2026-12-20');
  await page.locator('#endDateInput').fill('2026-12-21');
  await page.locator('#acceptedInput').check();
  await page.locator('#saveInscriptionBtn').click();

  await expect(page.locator('#formStatus')).toContainText('en attente de synchronisation');
  const nextAction = page.locator('#v3StockNextAction');
  await expect(nextAction).toBeVisible();
  const nextHref = await nextAction.getAttribute('href');
  expect(nextHref).toContain('preparation-stock-v3.html?backend=v3&event_mission_id=');
  const saved = await page.evaluate(async () => {
    const storage = window.LugdurumStorageV3.create();
    const [inscriptions, events, days, operations] = await Promise.all([
      storage.getAll('inscriptions_evenements'), storage.getAll('missions_vente'),
      storage.getAll('journees_vente'), storage.getAll('pending_operations')
    ]);
    return { inscriptions, events, days, operations };
  });
  expect(saved.inscriptions).toHaveLength(1);
  expect(saved.events).toHaveLength(1);
  expect(saved.days.map((row) => row.date).sort()).toEqual(['2026-12-20', '2026-12-21']);
  expect(saved.days.every((row) => row.mission_id === saved.events[0].mission_id)).toBe(true);
  expect(saved.operations).toHaveLength(1);
  expect(decodeURIComponent(nextHref)).toContain(saved.events[0].mission_id);
  expect(saved.operations[0].type).toBe('event-plan.save');
  expect(saved.operations[0].state).toBe('pending');
});
