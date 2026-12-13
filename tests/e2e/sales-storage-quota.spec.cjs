const { test, expect } = require('@playwright/test');

test('WebKit : quota localStorage sur la file récupéré par le nettoyage vérifié', async ({ page }) => {
  const apiRows = {
    getTransactions: [{ transaction_id: 'TX_CLOSED', journee_id: 'DAY_CLOSED', stock_mission_id: 'MST_CLOSED', padding: 'x'.repeat(12000) }],
    getVentesLignes: [{ ligne_id: 'TX_CLOSED_L01', transaction_id: 'TX_CLOSED', stock_mission_id: 'MST_CLOSED', padding: 'y'.repeat(12000) }],
    getMissionsStock: [{ mission_id: 'MST_CLOSED', statut: 'cloture', closed_at: '2026-11-27T20:00:00Z' }],
    getJournees: [{ journee_id: 'DAY_CLOSED', mission_id: 'EVT_CLOSED', stock_mission_id: 'MST_CLOSED', statut: 'cloture' }]
  };
  await page.addInitScript(() => {
    localStorage.setItem('lugdurum_transactions_cache', JSON.stringify([
      { transaction_id: 'TX_CLOSED', journee_id: 'DAY_CLOSED', stock_mission_id: 'MST_CLOSED', padding: 'x'.repeat(12000) }
    ]));
    localStorage.setItem('lugdurum_ventes_lignes_cache', JSON.stringify([
      { ligne_id: 'TX_CLOSED_L01', transaction_id: 'TX_CLOSED', stock_mission_id: 'MST_CLOSED', padding: 'y'.repeat(12000) }
    ]));
    const nativeSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'lugdurum_pending_writes') {
        const cachesRemain = (this.getItem('lugdurum_transactions_cache') || '').length > 2 ||
          (this.getItem('lugdurum_ventes_lignes_cache') || '').length > 2;
        if (cachesRemain) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return nativeSetItem.call(this, key, value);
    };
  });
  await page.route('https://script.google.com/macros/**', async route => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET') return route.abort();
    const callback = url.searchParams.get('callback');
    const action = url.searchParams.get('action');
    const data = apiRows[action] || [];
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `${callback}(${JSON.stringify({ ok: true, action, data })});`
    });
  });

  await page.goto('./diagnostic-sync.html');
  await expect.poll(() => page.evaluate(() => window.LugdurumAPI?.getPendingWritesCount())).toBe(0);
  const result = await page.evaluate(() => window.LugdurumAPI.queueSumupSale({
    transaction: {
      transaction_id: 'TX_SUMUP_QUOTA', sumup_foreign_tx_id: 'TX_SUMUP_QUOTA',
      paiement_provider: 'SUMUP', mode_paiement: 'CB', statut: 'validee',
      paiement_statut: 'PAYE', total_encaisse_ttc: 31.99,
      lignes: [{ ligne_id: 'TX_SUMUP_QUOTA_L01', transaction_id: 'TX_SUMUP_QUOTA', quantite: 1 }]
    },
    mouvements_stock: [{ mouvement_stock_id: 'MVT_TX_SUMUP_QUOTA_L01_VENTE', transaction_id: 'TX_SUMUP_QUOTA' }]
  }));
  const resultValue = await result;
  expect(resultValue.queued).toBe(true);
  const persisted = await page.evaluate(() => ({
    queue: JSON.parse(localStorage.getItem('lugdurum_pending_writes') || '[]'),
    txCache: JSON.parse(localStorage.getItem('lugdurum_transactions_cache') || '[]'),
    lineCache: JSON.parse(localStorage.getItem('lugdurum_ventes_lignes_cache') || '[]'),
    diagnostic: window.LugdurumSalesCacheCleanup.getDiagnostics()
  }));
  expect(persisted.queue).toHaveLength(1);
  expect(persisted.queue[0].payload.transaction.transaction_id).toBe('TX_SUMUP_QUOTA');
  expect(persisted.txCache).toHaveLength(0);
  expect(persisted.lineCache).toHaveLength(0);
  expect(persisted.diagnostic.removedTransactions).toBe(1);
  expect(persisted.diagnostic.removedLines).toBe(1);
});
