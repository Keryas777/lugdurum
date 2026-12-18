const { test, expect } = require('@playwright/test');

const databaseName = 'lugdurum-v3-playwright';

async function createStorage(page) {
  await page.evaluate((name) => window.LugdurumStorageV3.create({ name }), databaseName);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/e2e/lugdurum-v3-storage.html');
});

test('creates the structured stores and persists a sale bundle atomically', async ({ page }) => {
  const result = await page.evaluate(async (name) => {
    const storage = window.LugdurumStorageV3.create({ name });
    const db = await storage.open();
    const expectedStores = [
      'transactions', 'ventes_lignes', 'mouvements_stock', 'pending_operations',
      'payment_attempts', 'payment_cancellations', 'legacy_imports', 'migration_state'
    ];
    const sale = {
      transaction_id: 'TEST_TX_001',
      journee_id: 'TEST_DAY_001',
      stock_mission_id: 'TEST_STOCK_001',
      user_id: 'TEST_VENDOR_001',
      total_encaisse_ttc: 18
    };
    const lines = [{
      ligne_id: 'TEST_LINE_001', transaction_id: sale.transaction_id,
      sku_id: 'TEST_SKU_001', quantite: 1, total_catalogue_ligne_ttc: 18
    }];
    const movements = [{
      mouvement_stock_id: 'TEST_MOVE_001', transaction_id: sale.transaction_id,
      stock_mission_id: sale.stock_mission_id, journee_id: sale.journee_id,
      sku_id: 'TEST_SKU_001', quantite: -1
    }];
    const operation = { operation_id: 'TEST_OP_001', type: 'sale.create', user_id: sale.user_id };
    const first = await storage.persistSaleBundle({ transaction: sale, lines, movements, operation });
    const replay = await storage.persistSaleBundle({ transaction: sale, lines, movements, operation });
    const counts = await Promise.all(['transactions', 'ventes_lignes', 'mouvements_stock', 'pending_operations']
      .map((store) => storage.getAll(store).then((rows) => [store, rows.length])));
    return {
      version: db.version,
      storesPresent: expectedStores.every((store) => db.objectStoreNames.contains(store)),
      first,
      replay,
      counts: Object.fromEntries(counts)
    };
  }, databaseName);

  expect(result.version).toBe(3);
  expect(result.storesPresent).toBe(true);
  expect(result.first.saved).toBe(true);
  expect(result.replay.idempotent).toBe(true);
  expect(result.counts).toEqual({ transactions: 1, ventes_lignes: 1, mouvements_stock: 1, pending_operations: 1 });
});

test('does not partially persist a malformed sale', async ({ page }) => {
  const result = await page.evaluate(async (name) => {
    const storage = window.LugdurumStorageV3.create({ name });
    try {
      await storage.persistSaleBundle({
        transaction: { transaction_id: 'TEST_TX_BAD' },
        lines: [{ transaction_id: 'OTHER_TX' }],
        movements: [],
        operation: { operation_id: 'TEST_OP_BAD' }
      });
      return { rejected: false };
    } catch (error) {
      return {
        rejected: true,
        error: error.message,
        transactionCount: (await storage.getAll('transactions')).length,
        operationCount: (await storage.getAll('pending_operations')).length
      };
    }
  }, databaseName);

  expect(result.rejected).toBe(true);
  expect(result.transactionCount).toBe(0);
  expect(result.operationCount).toBe(0);
});

test('copies legacy localStorage values durably, verifies them, and keeps the source intact', async ({ page }) => {
  const result = await page.evaluate(async (name) => {
    const raw = JSON.stringify({ pending: [{ operation_id: 'TEST_OP_MIGRATE' }], revision: 3 });
    localStorage.setItem('lugdurum_pending_writes', raw);
    const storage = window.LugdurumStorageV3.create({ name });
    const first = await storage.migrateLegacyStorage(['lugdurum_pending_writes']);
    const copied = await storage.get('legacy_imports', 'lugdurum_pending_writes');
    const state = await storage.get('migration_state', 'localStorage:lugdurum_pending_writes');
    const retry = await storage.migrateLegacyStorage(['lugdurum_pending_writes']);
    return {
      first: first[0],
      retry: retry[0],
      copiedExactly: copied?.raw_value === raw,
      state: state?.state,
      localValue: localStorage.getItem('lugdurum_pending_writes')
    };
  }, databaseName);

  expect(result.first.state).toBe('verified');
  expect(result.retry.state).toBe('verified');
  expect(result.copiedExactly).toBe(true);
  expect(result.state).toBe('verified');
  expect(result.localValue).toContain('TEST_OP_MIGRATE');
});
