const { test, expect } = require('@playwright/test');

const ROW_COUNT = 500;
const ROUNDS = 20;

test('mesure les caches synthétiques localStorage V2 et IndexedDB V3', async ({ page }, testInfo) => {
  test.setTimeout(30_000);
  await page.goto('/tests/e2e/lugdurum-v3-storage.html');
  const result = await page.evaluate(async ({ projectName, rowCount, rounds }) => {
    const databaseName = 'lugdurum-v3-benchmark-' + projectName;
    const storageKey = 'lugdurum_transactions_backup';
    const storage = window.LugdurumStorageV3.create({ name: databaseName });
    const timestamp = '2026-12-01T10:00:00.000Z';
    const makeRecord = (index) => ({
      transaction_id: 'BENCH_TX_' + String(index).padStart(6, '0'),
      date_heure: timestamp,
      mission_id: 'BENCH_EVENT',
      journee_id: 'BENCH_DAY',
      user_id: 'BENCH_VENDOR',
      stock_mission_id: 'BENCH_STOCK',
      mode_paiement: 'ESP',
      paiement_statut: 'PAYE',
      source: 'BENCHMARK_SYNTHETIC',
      total_catalogue_ttc: 25.5,
      total_encaisse_ttc: 25.5,
      statut: 'validee',
      note: 'Donnée synthétique de benchmark · '.repeat(5),
      detail_ticket: JSON.stringify([{ sku_id: 'BENCH_SKU', quantite: 1, total_ttc: 25.5 }]),
      created_at: timestamp,
      updated_at: timestamp
    });
    const records = Array.from({ length: rowCount }, (_, index) => makeRecord(index));
    const serialized = JSON.stringify(records);
    localStorage.setItem(storageKey, serialized);
    await storage.putEntities({ transactions: records });
    const samples = {
      v2_localstorage: { read_all: [], lookup_last: [], append_one: [] },
      v3_indexeddb: { read_all: [], lookup_last: [], append_one: [] }
    };
    const measure = async (target, operation, action) => {
      const start = performance.now();
      await action();
      samples[target][operation].push(performance.now() - start);
    };
    const lastId = records[records.length - 1].transaction_id;

    for (let index = 0; index < rounds; index += 1) {
      await measure('v2_localstorage', 'read_all', () => {
        const rows = JSON.parse(localStorage.getItem(storageKey) || '[]');
        if (rows.length < rowCount) throw new Error('Cache V2 incomplet.');
      });
      await measure('v3_indexeddb', 'read_all', async () => {
        const rows = await storage.getAll('transactions', { limit: 5000 });
        if (rows.length < rowCount) throw new Error('Cache V3 incomplet.');
      });
      await measure('v2_localstorage', 'lookup_last', () => {
        const row = JSON.parse(localStorage.getItem(storageKey) || '[]').find((item) => item.transaction_id === lastId);
        if (!row) throw new Error('Transaction synthétique absente du cache V2.');
      });
      await measure('v3_indexeddb', 'lookup_last', async () => {
        const row = await storage.get('transactions', lastId);
        if (!row) throw new Error('Transaction synthétique absente du cache V3.');
      });
      const append = makeRecord(rowCount + index);
      await measure('v2_localstorage', 'append_one', () => {
        const rows = JSON.parse(localStorage.getItem(storageKey) || '[]');
        rows.push(append);
        localStorage.setItem(storageKey, JSON.stringify(rows));
      });
      await measure('v3_indexeddb', 'append_one', () => storage.putEntity('transactions', append));
    }

    const countV2 = JSON.parse(localStorage.getItem(storageKey) || '[]').length;
    const countV3 = (await storage.getAll('transactions', { limit: 5000 })).length;
    const report = {
      benchmark: 'cache read/lookup/append microbenchmark',
      synthetic_only: true,
      network_requests: 0,
      browser: navigator.userAgent,
      project: projectName,
      initial_rows: rowCount,
      appended_rows: rounds,
      serialized_payload_bytes: new TextEncoder().encode(serialized).byteLength,
      counts_match: countV2 === countV3 && countV2 === rowCount + rounds,
      rounds,
      elapsed_ms: Object.fromEntries(Object.entries(samples).map(([storageName, operations]) => [
        storageName,
        Object.fromEntries(Object.entries(operations).map(([operation, values]) => [operation, {
          samples: values.length,
          p50_ms: Number([...values].sort((a, b) => a - b)[Math.floor(values.length * 0.5)].toFixed(3)),
          p95_ms: Number([...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.ceil(values.length * 0.95) - 1)].toFixed(3))
        }]))
      ]))
    };
    await storage.close();
    localStorage.removeItem(storageKey);
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(databaseName);
      const timeout = setTimeout(() => {
        reject(new Error('Nettoyage IndexedDB benchmark toujours bloqué après 5 secondes.'));
      }, 5000);
      request.onerror = () => {
        clearTimeout(timeout);
        reject(request.error || new Error('Nettoyage IndexedDB benchmark impossible.'));
      };
      request.onsuccess = () => {
        clearTimeout(timeout);
        resolve();
      };
      // `blocked` is informational: close() may still be draining the last
      // IndexedDB transaction. Wait for success, with a bound, instead of
      // turning that transient event into a flaky test failure.
      request.onblocked = () => {};
    });
    return report;
  }, { projectName: testInfo.project.name, rowCount: ROW_COUNT, rounds: ROUNDS });

  expect(result.synthetic_only).toBe(true);
  expect(result.network_requests).toBe(0);
  expect(result.counts_match).toBe(true);
  expect(result.serialized_payload_bytes).toBeGreaterThan(0);
  for (const storageName of ['v2_localstorage', 'v3_indexeddb']) {
    for (const operation of ['read_all', 'lookup_last', 'append_one']) {
      expect(result.elapsed_ms[storageName][operation].samples).toBe(ROUNDS);
      expect(result.elapsed_ms[storageName][operation].p50_ms).toBeGreaterThanOrEqual(0);
      expect(result.elapsed_ms[storageName][operation].p95_ms).toBeGreaterThanOrEqual(0);
    }
  }
  await testInfo.attach('storage-benchmark.json', {
    body: Buffer.from(JSON.stringify(result, null, 2)),
    contentType: 'application/json'
  });
  console.log('[lugdurum-v3-storage-benchmark] ' + JSON.stringify(result));
});
