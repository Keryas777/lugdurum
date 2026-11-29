const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../docs/sales-cache-cleanup.js"), "utf8");
const txKey = "lugdurum_transactions_cache";
const lineKey = "lugdurum_ventes_lignes_cache";
const markerKey = "lugdurum_sales_cache_partial";

const makeHarness = ({
  transactions = [], lines = [], missions = [], days = [],
  online = true, pendingWrites = 0, pendingWriteRows = [], failLineRead = false, quota = Infinity
} = {}) => {
  const data = new Map();
  let used = 0;
  let apiCalls = 0;
  const storage = {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) {
      value = String(value);
      const nextUsed = used - (data.get(key)?.length || 0) + value.length;
      if (nextUsed > quota) {
        const error = new Error("Quota exceeded");
        error.name = "QuotaExceededError";
        throw error;
      }
      data.set(key, value);
      used = nextUsed;
    },
    removeItem(key) {
      if (data.has(key)) used -= data.get(key).length;
      data.delete(key);
    }
  };
  const api = {
    async getTransactions() { apiCalls += 1; return transactions; },
    async getVentesLignes() {
      apiCalls += 1;
      if (failLineRead) return { error: "partial" };
      return lines;
    },
    async getMissionsStock() { apiCalls += 1; return missions; },
    async getJournees() { apiCalls += 1; return days; },
    getPendingWritesCount() { return pendingWrites; },
    getLegacyPendingTransactions() { return []; }
  };
  const window = { LugdurumAPI: api, setTimeout: (callback, delay) => setTimeout(callback, delay) };
  if (pendingWriteRows.length) data.set("lugdurum_pending_writes", JSON.stringify(pendingWriteRows));
  vm.runInNewContext(source, {
    window,
    localStorage: storage,
    navigator: { onLine: online },
    console
  });
  return { storage, api, cleanup: window.LugdurumSalesCacheCleanup, get apiCalls() { return apiCalls; } };
};

{
  const h = makeHarness();
  const reserveKey = "lugdurum_critical_storage_reserve";
  assert.equal(h.storage.getItem(reserveKey)?.length, 16 * 1024, "la réserve est préparée dès le chargement du moteur");
  assert.equal(h.cleanup.releaseReserve(), true, "la réserve se libère en cas de quota");
  assert.equal(h.cleanup.ensureReserve(), true, "la réserve peut être reconstituée si l'espace est disponible");
  assert.equal(h.cleanup.getDiagnostics(), null, "aucune tentative de nettoyage n'est inventée");
}

{
  const h = makeHarness({ quota: 100 });
  assert.equal(h.storage.getItem("lugdurum_critical_storage_reserve"), null, "reconstitution impossible absorbée si le quota est trop bas");
  assert.equal(h.cleanup.ensureReserve(), false);
}

const setJson = (storage, key, value) => storage.setItem(key, JSON.stringify(value));
const getJson = (storage, key) => JSON.parse(storage.getItem(key));
const oldDate = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

(async () => {
  {
    const h = makeHarness({
      transactions: [
        { transaction_id: "recent", date_vente: oldDate(6), stock_mission_id: "M_CLOSED" },
        { transaction_id: "old-active", date_vente: oldDate(80), stock_mission_id: "M_OPEN" },
        { transaction_id: "old-closed", date_vente: oldDate(20), stock_mission_id: "M_CLOSED" }
      ],
      lines: [
        { ligne_id: "L_RECENT", transaction_id: "recent" },
        { ligne_id: "L_ACTIVE", transaction_id: "old-active" },
        { ligne_id: "L_OLD", transaction_id: "old-closed" }
      ],
      missions: [
        { mission_id: "M_OPEN", statut: "en_cours" },
        { mission_id: "M_CLOSED", statut: "cloture", closed_at: oldDate(10) }
      ],
      days: []
    });
    setJson(h.storage, txKey, [{ transaction_id: "stale" }]);
    setJson(h.storage, lineKey, [{ ligne_id: "stale-line", transaction_id: "stale" }]);
    setJson(h.storage, "lugdurum_transactions", [{ legacy: true }]);
    setJson(h.storage, "lugdurum_ventes_lignes", [{ legacy: true }]);
    const result = await h.cleanup.run();
    assert.equal(result.result, "refreshed");
    assert.equal(h.cleanup.isPartial(), true, "le cache réduit reste identifié comme historique partiel hors ligne");
    assert.deepEqual(getJson(h.storage, txKey).map((row) => row.transaction_id), ["recent", "old-active"]);
    assert.deepEqual(getJson(h.storage, lineKey).map((row) => row.ligne_id), ["L_RECENT", "L_ACTIVE"]);
    assert.equal(getJson(h.storage, "lugdurum_transactions").some((row) => row.legacy), true);
    assert.equal(getJson(h.storage, "lugdurum_ventes_lignes").some((row) => row.legacy), true);
  }

  {
    const h = makeHarness({
      transactions: [{ transaction_id: "recent", date_vente: oldDate(1) }],
      lines: [{ ligne_id: "line", transaction_id: "recent" }],
      missions: [], days: []
    });
    setJson(h.storage, txKey, [{ transaction_id: "uncertain-local", value: "keep" }]);
    setJson(h.storage, lineKey, [{ ligne_id: "uncertain-line", transaction_id: "uncertain-local" }]);
    setJson(h.storage, "lugdurum_transactions", [{ imported_without_date: true }]);
    setJson(h.storage, "lugdurum_ventes_lignes", [{ legacy_line_without_parent: true }]);
    setJson(h.storage, "lugdurum_pending_writes", [{ action: "saveTransaction", payload: { transaction: { transaction_id: "uncertain-local" } } }]);
    h.api.getPendingWritesCount = () => 1;
    await h.cleanup.run();
    assert.deepEqual(getJson(h.storage, txKey).map((row) => row.transaction_id), ["recent", "uncertain-local"]);
    assert.deepEqual(getJson(h.storage, lineKey).map((row) => row.ligne_id), ["line", "uncertain-line"]);
    assert.equal(getJson(h.storage, "lugdurum_transactions").some((row) => row.imported_without_date), true);
    assert.equal(getJson(h.storage, "lugdurum_ventes_lignes").some((row) => row.legacy_line_without_parent), true);
  }

  {
    const h = makeHarness({ failLineRead: true });
    for (const key of [txKey, "lugdurum_transactions"]) setJson(h.storage, key, [{ transaction_id: "keep" }]);
    for (const key of [lineKey, "lugdurum_ventes_lignes"]) setJson(h.storage, key, [{ ligne_id: "keep" }]);
    const before = [txKey, lineKey, "lugdurum_transactions", "lugdurum_ventes_lignes"].map((key) => h.storage.getItem(key));
    assert.equal((await h.cleanup.run()).skipped, "error");
    assert.deepEqual([txKey, lineKey, "lugdurum_transactions", "lugdurum_ventes_lignes"].map((key) => h.storage.getItem(key)), before);
  }

  {
    const h = makeHarness({ online: false });
    assert.equal((await h.cleanup.run()).skipped, "offline");
  }

  {
    const h = makeHarness();
    assert.equal((await h.cleanup.run()).skipped, "empty-cache");
    assert.equal(h.apiCalls, 0, "aucune lecture de maintenance sans historique local à réduire");
  }

  {
    const h = makeHarness({
      transactions: [{ transaction_id: "tx", date_vente: oldDate(30) }],
      lines: [{ ligne_id: "line", transaction_id: "tx" }]
    });
    setJson(h.storage, txKey, [{ transaction_id: "old-cache" }]);
    const first = h.cleanup.run();
    const concurrent = h.cleanup.run();
    assert.equal(first, concurrent, "les appels concurrents partagent le même rafraîchissement");
    await Promise.all([first, concurrent]);
    assert.equal(h.apiCalls, 4);
    assert.deepEqual(getJson(h.storage, txKey), []);
    assert.deepEqual(getJson(h.storage, lineKey), []);
  }

  for (const file of ["dashboard.js", "stats-annee.js", "stats-evenements.js", "stats-produits.js", "journees-cloturees.js"]) {
    const page = fs.readFileSync(path.join(__dirname, `../docs/${file}`), "utf8");
    assert.doesNotMatch(page, /writeJson\(CACHE_KEYS\.(transactions|ventesLignes),/, `${file} ne doit pas réécrire hors du filtre commun`);
  }
  const homeSource = fs.readFileSync(path.join(__dirname, "../docs/home.js"), "utf8");
  assert.match(homeSource, /filterSalesData/, "l'accueil filtre les transactions avant leur mise en cache legacy");
  console.log("sales-cache-cleanup: cache 7 jours, missions actives, écritures incertaines et échec réseau vérifiés");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
