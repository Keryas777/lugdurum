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
    assert.deepEqual(getJson(h.storage, txKey).map((row) => row.transaction_id).filter(Boolean), ["recent", "old-active", "stale"]);
    assert.deepEqual(getJson(h.storage, lineKey).map((row) => row.ligne_id).filter(Boolean), ["L_RECENT", "L_ACTIVE", "stale-line"]);
    assert.equal(h.storage.getItem("lugdurum_transactions"), null, "la copie de ventes legacy est supprimée après migration sûre");
    assert.equal(h.storage.getItem("lugdurum_ventes_lignes"), null, "la copie de lignes legacy est supprimée après migration sûre");
    assert.equal(getJson(h.storage, txKey).some((row) => row.legacy), true, "l'entrée legacy incertaine reste dans la clé canonique");
    assert.equal(getJson(h.storage, lineKey).some((row) => row.legacy), true, "la ligne legacy sans rattachement reste préservée");
    const canonicalBeforeRetry = [h.storage.getItem(txKey), h.storage.getItem(lineKey)];
    await h.cleanup.run();
    assert.deepEqual([h.storage.getItem(txKey), h.storage.getItem(lineKey)], canonicalBeforeRetry, "la migration répétée est idempotente");
    assert.equal(h.storage.getItem("lugdurum_transactions"), null);
    assert.equal(h.storage.getItem("lugdurum_ventes_lignes"), null);
  }

  {
    const partial = { transaction: { transaction_id: "TX_PARTIAL", mode_paiement: "MIXTE", journee_id: "J1", montant_esp: 20, montant_cb: 0 } };
    const cancellations = [{ transaction_id: "TX_CANCEL", remboursement_effectue: true, rapprochement_statut: "A_RAPPROCHER" }];
    const h = makeHarness({
      transactions: [{ transaction_id: "TX_PARTIAL", date_vente: oldDate(90), stock_mission_id: "M_CLOSED" }],
      missions: [{ mission_id: "M_CLOSED", statut: "cloture", closed_at: oldDate(20) }]
    });
    setJson(h.storage, txKey, [{ transaction_id: "TX_PARTIAL", date_vente: oldDate(90), stock_mission_id: "M_CLOSED" }]);
    setJson(h.storage, "lugdurum_mixed_payment_partial", partial);
    setJson(h.storage, "lugdurum_mixed_payment_cancellations", cancellations);
    const result = await h.cleanup.run();
    assert.equal(result.result, "refreshed");
    assert.deepEqual(getJson(h.storage, "lugdurum_mixed_payment_partial"), partial, "le dossier d'encaissement partiel reste inchangé");
    assert.deepEqual(getJson(h.storage, "lugdurum_mixed_payment_cancellations"), cancellations, "le journal de rapprochement reste inchangé");
    assert.deepEqual(getJson(h.storage, txKey).map(row => row.transaction_id), ["TX_PARTIAL"], "le ticket métier associé reste protégé du nettoyage des caches");
  }

  {
    const transactions = Array.from({ length: 5000 }, (_, i) => ({
      transaction_id: `D${i}`, date_vente: oldDate(1), stock_mission_id: `DM${i}`,
      total_encaisse_ttc: 42.5, mode_paiement: "CB"
    }));
    const lines = transactions.flatMap((transaction, i) => [
      { ligne_id: `DL${i}-1`, transaction_id: transaction.transaction_id, sku_id: "SKU_VAN_50", quantite: 1 },
      { ligne_id: `DL${i}-2`, transaction_id: transaction.transaction_id, sku_id: "SKU_VAN_20", quantite: 1 }
    ]);
    const missions = transactions.map((transaction, i) => ({ mission_id: `DM${i}`, statut: "cloture" }));
    const h = makeHarness({ transactions, lines, missions });
    for (const key of [txKey, "lugdurum_transactions"]) setJson(h.storage, key, transactions);
    for (const key of [lineKey, "lugdurum_ventes_lignes"]) setJson(h.storage, key, lines);
    const size = () => [txKey, lineKey, "lugdurum_transactions", "lugdurum_ventes_lignes"]
      .reduce((total, key) => {
        const value = h.storage.getItem(key);
        return total + (value === null ? 0 : (key.length + value.length) * 2);
      }, 0);
    const before = size();
    const result = await h.cleanup.run();
    const after = size();
    assert.equal(result.result, "refreshed");
    assert.equal(getJson(h.storage, txKey).length, transactions.length, "les ventes récentes restent toutes en cache");
    assert.equal(getJson(h.storage, lineKey).length, lines.length, "les lignes des ventes récentes restent toutes en cache");
    assert.equal(h.storage.getItem("lugdurum_transactions"), null);
    assert.equal(h.storage.getItem("lugdurum_ventes_lignes"), null);
    console.log(`sales-dedup-volume: before=${before} after=${after} saved=${before - after} bytes (${((before - after) / before * 100).toFixed(2)}%)`);
  }

  {
    const transactions = [];
    const lines = [];
    const missions = [];
    for (let i = 0; i < 5000; i += 1) {
      const transactionId = `T${i}`;
      const missionId = `M${i}`;
      transactions.push({ transaction_id: transactionId, date_vente: oldDate(i < 5 ? 80 : i % 365), stock_mission_id: missionId, total_encaisse_ttc: 42.5, mode_paiement: "CB" });
      lines.push({ ligne_id: `L${i}-1`, transaction_id: transactionId, sku_id: "SKU_VAN_50", quantite: 1, prix_unitaire_ttc: 42.5 });
      lines.push({ ligne_id: `L${i}-2`, transaction_id: transactionId, sku_id: "SKU_VAN_20", quantite: 1, prix_unitaire_ttc: 15 });
      missions.push({ mission_id: missionId, statut: i < 5 ? "en_cours" : "cloture" });
    }
    const h = makeHarness({ transactions, lines, missions });
    for (const key of [txKey, "lugdurum_transactions"]) setJson(h.storage, key, transactions);
    for (const key of [lineKey, "lugdurum_ventes_lignes"]) setJson(h.storage, key, lines);
    const size = () => [txKey, lineKey, "lugdurum_transactions", "lugdurum_ventes_lignes"]
      .reduce((total, key) => {
        const value = h.storage.getItem(key);
        return total + (value === null ? 0 : (key.length + value.length) * 2);
      }, 0);
    const before = size();
    const result = await h.cleanup.run();
    const after = size();
    assert.equal(result.result, "refreshed");
    assert.equal(result.removedBytes, before - after);
    assert.equal(h.storage.getItem("lugdurum_transactions"), null);
    assert.equal(h.storage.getItem("lugdurum_ventes_lignes"), null);
    assert.equal(getJson(h.storage, txKey).some((row) => row.transaction_id === "T0"), true, "transaction ancienne de mission active conservée");
    console.log(`sales-cache-volume: before=${before} after=${after} saved=${before - after} bytes (${((before - after) / before * 100).toFixed(2)}%)`);
  }

  {
    const h = makeHarness({
      transactions: [{ transaction_id: "recent", date_vente: oldDate(1) }],
      lines: [{ ligne_id: "line", transaction_id: "recent" }],
      missions: [], days: []
    });
    setJson(h.storage, txKey, [{ transaction_id: "uncertain-local", value: "keep" }]);
    setJson(h.storage, lineKey, [{ ligne_id: "uncertain-line", transaction_id: "uncertain-local" }]);
    setJson(h.storage, "lugdurum_transactions", [
      { imported_without_date: true },
      { transaction_id: "legacy-divergent", date_vente: oldDate(30), stock_mission_id: "M_CLOSED" }
    ]);
    setJson(h.storage, "lugdurum_ventes_lignes", [
      { legacy_line_without_parent: true },
      { ligne_id: "legacy-divergent-line", transaction_id: "legacy-divergent" }
    ]);
    setJson(h.storage, "lugdurum_pending_writes", [{ action: "saveTransaction", payload: { transaction: { transaction_id: "uncertain-local" } } }]);
    h.api.getPendingWritesCount = () => 1;
    await h.cleanup.run();
    assert.deepEqual(getJson(h.storage, txKey).map((row) => row.transaction_id).filter(Boolean), ["recent", "uncertain-local", "legacy-divergent"]);
    assert.deepEqual(getJson(h.storage, lineKey).map((row) => row.ligne_id).filter(Boolean), ["line", "uncertain-line", "legacy-divergent-line"]);
    assert.equal(h.storage.getItem("lugdurum_transactions"), null);
    assert.equal(h.storage.getItem("lugdurum_ventes_lignes"), null);
    assert.equal(getJson(h.storage, txKey).some((row) => row.imported_without_date), true);
    assert.equal(getJson(h.storage, lineKey).some((row) => row.legacy_line_without_parent), true);
    assert.equal(getJson(h.storage, txKey).some((row) => row.transaction_id === "legacy-divergent"), true, "une entrée legacy absente de la réponse distante reste conservée");
    assert.equal(getJson(h.storage, lineKey).some((row) => row.ligne_id === "legacy-divergent-line"), true);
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
    const remoteTransaction = { transaction_id: "same-id", date_vente: oldDate(1), stock_mission_id: "M1", note: "Sheets" };
    const remoteLine = { ligne_id: "same-line", transaction_id: "same-id", quantite: 1 };
    const h = makeHarness({
      transactions: [remoteTransaction], lines: [remoteLine],
      missions: [{ mission_id: "M1", statut: "cloture" }]
    });
    setJson(h.storage, txKey, [remoteTransaction]);
    setJson(h.storage, lineKey, [remoteLine]);
    setJson(h.storage, "lugdurum_transactions", [{ ...remoteTransaction, note: "Legacy modifiée" }]);
    setJson(h.storage, "lugdurum_ventes_lignes", [{ ...remoteLine, quantite: 2 }]);
    await h.cleanup.run();
    assert.deepEqual(getJson(h.storage, "lugdurum_transactions").map((row) => row.note), ["Legacy modifiée"], "une référence divergente reste dans sa clé legacy");
    assert.deepEqual(getJson(h.storage, "lugdurum_ventes_lignes").map((row) => row.quantite), [2]);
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
      lines: []
    });
    setJson(h.storage, txKey, [{ transaction_id: "old-cache" }]);
    setJson(h.storage, lineKey, [{ ligne_id: "line", transaction_id: "old-cache" }]);
    const first = h.cleanup.run();
    const concurrent = h.cleanup.run();
    assert.equal(first, concurrent, "les appels concurrents partagent le même rafraîchissement");
    await Promise.all([first, concurrent]);
    assert.equal(h.apiCalls, 4);
    assert.deepEqual(getJson(h.storage, txKey), [{ transaction_id: "old-cache" }]);
    assert.deepEqual(getJson(h.storage, lineKey), [{ ligne_id: "line", transaction_id: "old-cache" }]);
  }

  for (const file of ["dashboard.js", "stats-annee.js", "stats-evenements.js", "stats-produits.js", "journees-cloturees.js"]) {
    const page = fs.readFileSync(path.join(__dirname, `../docs/${file}`), "utf8");
    assert.doesNotMatch(page, /writeJson\(CACHE_KEYS\.(transactions|ventesLignes),/, `${file} ne doit pas réécrire hors du filtre commun`);
  }
  const homeSource = fs.readFileSync(path.join(__dirname, "../docs/home.js"), "utf8");
  assert.match(homeSource, /filterSalesData/, "l'accueil filtre les transactions avant leur mise en cache");
  assert.match(homeSource, /transactions: "lugdurum_transactions_cache"/, "l'accueil n'écrit plus la clé transactionnelle redondante");
  const dashboardSource = fs.readFileSync(path.join(__dirname, "../docs/dashboard.js"), "utf8");
  assert.doesNotMatch(dashboardSource, /writeJson\(CACHE_KEYS\.mouvementsStock,/, "le dashboard ne recrée pas de copie du cache mouvements");
  console.log("sales-cache-cleanup: cache 7 jours, missions actives, écritures incertaines et échec réseau vérifiés");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
