const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../docs/sales-cache-cleanup.js"), "utf8");
const homeOptimizerSource = fs.readFileSync(path.join(__dirname, "../docs/home-cache-optimizer.js"), "utf8");
const txKey = "lugdurum_transactions_cache";
const lineKey = "lugdurum_ventes_lignes_cache";
const markerKey = "lugdurum_sales_cache_partial";

const makeHarness = ({
  transactions = [], lines = [], missions = [], days = [],
  online = true, pendingWrites = 0, pendingWriteRows = [], failLineRead = false, quota = Infinity
} = {}) => {
  const data = new Map();
  let used = 0;
  let maxQuota = quota;
  let apiCalls = 0;
  const storage = {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) {
      value = String(value);
      const nextUsed = used - (data.get(key)?.length || 0) + value.length;
      if (nextUsed > maxQuota) {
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
    },
    key(index) { return [...data.keys()][index] ?? null; },
    get length() { return data.size; }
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
  vm.runInNewContext(homeOptimizerSource, { window, localStorage: storage, Date, Set, Map, console });
  return {
    storage, api, cleanup: window.LugdurumSalesCacheCleanup,
    setQuota(value) { maxQuota = value; }, get used() { return used; },
    get apiCalls() { return apiCalls; }
  };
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

{
  const h = makeHarness();
  assert.equal(h.cleanup.isQuotaException({ name: "QuotaExceededError" }), true);
  assert.equal(h.cleanup.isQuotaException({ message: "The quota has been exceeded." }), true);
  assert.equal(h.cleanup.isQuotaException({ code: 1014 }), true);
  assert.equal(h.cleanup.isQuotaException(new Error("Network timeout")), false);
}

const setJson = (storage, key, value) => storage.setItem(key, JSON.stringify(value));
const getJson = (storage, key) => JSON.parse(storage.getItem(key));
const oldDate = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

// Reproduction du stockage saturé : seul le cache de présentation est évincé.
{
  const h = makeHarness();
  const ticketKey = "lugdurum_pending_sumup_ticket";
  const homeKey = "lugdurum_home_data_cache";
  const queueKey = "lugdurum_pending_writes";
  setJson(h.storage, ticketKey, { transaction: { transaction_id: "LUG_PENDING" } });
  setJson(h.storage, queueKey, []);
  setJson(h.storage, homeKey, { saved_at: new Date().toISOString(), payload: { data: { display: "x".repeat(400000) } } });
  h.storage.setItem("other_cache", "x".repeat(2200000));
  const ticket = h.storage.getItem(ticketKey);
  const queue = h.storage.getItem(queueKey);
  h.cleanup.releaseReserve();
  h.setQuota(h.used);
  const result = h.cleanup.recoverEmergency();
  assert.equal(result.homeCacheEvicted, true);
  assert.equal(result.critical_reserve_available, true);
  assert.equal(h.storage.getItem(homeKey), null);
  assert.equal(h.storage.getItem(ticketKey), ticket);
  assert.equal(h.storage.getItem(queueKey), queue);
  assert.equal(h.cleanup.canCacheHomeData({ payload: { display: "x".repeat(400000) } }), false);
}
{
  const h = makeHarness({ online: false });
  const homeKey = "lugdurum_home_data_cache";
  setJson(h.storage, homeKey, { saved_at: new Date().toISOString(), payload: { data: { display: "x".repeat(400000) } } });
  h.storage.setItem("other_cache", "x".repeat(2200000));
  const raw = h.storage.getItem(homeKey);
  h.cleanup.releaseReserve();
  h.setQuota(h.used);
  assert.equal(h.cleanup.recoverEmergency().homeCacheEvicted, false);
  assert.equal(h.storage.getItem(homeKey), raw);
}

(async () => {
  {
    const h = makeHarness();
    const dayOld = oldDate(90);
    const activeOld = oldDate(45);
    const recent = oldDate(2);
    const missions = [
      { mission_id: "M_DONE", statut: "cloture" },
      { mission_id: "M_OPEN", statut: "en_cours" }
    ];
    const days = [
      { journee_id: "J_DONE", mission_id: "EV_DONE", stock_mission_id: "M_DONE", date: dayOld },
      { journee_id: "J_SHARED", mission_id: "EV_TWO", stock_mission_id: "M_OPEN", date: activeOld }
    ];
    const movement = (id, missionId, date, note = "") => ({
      mouvement_stock_id: id, stock_mission_id: missionId, created_at: date,
      sku_id: "SKU_VAN_50", quantite: -1, note
    });
    const oldMovements = Array.from({ length: 4700 }, (_, i) =>
      movement(`MV_OLD_${i}`, "M_DONE", dayOld)
    );
    const mustKeep = [
      movement("MV_ACTIVE_OLD", "M_OPEN", activeOld),
      { ...movement("MV_SHARED_EVENT_ID", "", activeOld), mission_id: "EV_TWO", journee_id: "J_SHARED" },
      movement("MV_RECENT", "M_DONE", recent),
      movement("MV_BAD_DATE", "M_DONE", "date-invalid"),
      { mouvement_stock_id: "MV_UNKNOWN_MISSION", created_at: dayOld, quantite: -1 }
    ];
    const movements = [...oldMovements, ...mustKeep];
    setJson(h.storage, "lugdurum_missions_stock", missions);
    setJson(h.storage, "lugdurum_journees", days);
    setJson(h.storage, "lugdurum_mouvements_stock", movements);
    setJson(h.storage, "lugdurum_mouvements_stock_cache", Array.from({ length: 850 }, (_, i) =>
      movement(`MV_SECONDARY_${i}`, "M_DONE", dayOld)
    ));

    const oldTransactions = Array.from({ length: 250 }, (_, i) => ({
      transaction_id: `TX_HOME_${i}`, stock_mission_id: "M_DONE", journee_id: "J_DONE",
      date_vente: dayOld, detail_ticket: "sale".repeat(55)
    }));
    const oldLines = oldTransactions.map((row) => ({
      ligne_id: `${row.transaction_id}_L01`, transaction_id: row.transaction_id,
      sku_id: "SKU_VAN_50", detail: "line".repeat(22)
    }));
    const homeMovements = oldMovements.slice(0, 400);
    setJson(h.storage, "lugdurum_home_data_cache", {
      saved_at: new Date().toISOString(),
      payload: { homeData: {
        tables: { transactions: oldTransactions, ventesLignes: oldLines, stockMissions: missions, journees: days, mouvementsStock: homeMovements },
        active: { transactions: oldTransactions.slice(0, 180), ventesLignes: oldLines.slice(0, 180), mouvementsStock: homeMovements }
      } }
    });

    const snapshotTransactions = Array.from({ length: 280 }, (_, i) => ({
      transaction_id: `TX_SNAPSHOT_${i}`, stock_mission_id: "M_DONE", journee_id: "J_DONE",
      date_vente: dayOld, detail_ticket: "snapshot".repeat(34)
    }));
    const snapshotLines = snapshotTransactions.map((row) => ({
      ligne_id: `${row.transaction_id}_L01`, transaction_id: row.transaction_id,
      detail: "snapshot-line".repeat(12)
    }));
    setJson(h.storage, "lugdurum_cloture_snapshot_v1", {
      journee_id: "J_SHARED", stock_mission_id: "M_OPEN", checked_at: new Date().toISOString(),
      data: {
        missions: [], missionsStock: missions, journees: days,
        transactions: snapshotTransactions, ventesLignes: snapshotLines,
        mouvementsStock: oldMovements.slice(0, 400), frais: [], clotures: []
      }
    });

    const canonicalTransactions = Array.from({ length: 850 }, (_, i) => ({
      transaction_id: `TX_CACHE_${i}`, date_vente: dayOld, stock_mission_id: "M_DONE",
      detail_ticket: "cache".repeat(34)
    }));
    setJson(h.storage, txKey, canonicalTransactions);
    setJson(h.storage, lineKey, canonicalTransactions.slice(0, 730).map((row) => ({
      ligne_id: `${row.transaction_id}_L01`, transaction_id: row.transaction_id,
      detail: "cache-line".repeat(25)
    })));
    setJson(h.storage, "lugdurum_transactions_backup", canonicalTransactions.slice(0, 640));
    setJson(h.storage, "lugdurum_commandes_lignes_cache", Array.from({ length: 295 }, (_, i) => ({
      ligne_id: `CMD_LINE_${i}`, detail: "c".repeat(280)
    })));

    const pendingMovement = movement("MV_PENDING", "M_DONE", dayOld);
    oldMovements.push(pendingMovement);
    // L'ajout d'un mouvement pending au cache canonique simule une vente
    // locale dont l'écriture serveur n'est pas encore confirmée.
    setJson(h.storage, "lugdurum_mouvements_stock", [...oldMovements, ...mustKeep]);
    setJson(h.storage, "lugdurum_pending_writes", [{
      id: "Q_STOCK_PENDING", action: "batchUpsert", payload: { operations: [{
        sheetKey: "mouvementsStock", row: pendingMovement
      }] }
    }]);
    setJson(h.storage, "lugdurum_mixed_payment_partial", {
      transaction: { transaction_id: "TX_MIXED_OPEN", stock_mission_id: "M_OPEN", mode_paiement: "MIXTE" }
    });
    setJson(h.storage, "lugdurum_mixed_payment_cancellations", [{
      transaction_id: "TX_CANCEL_OPEN", rapprochement_statut: "A_RAPPROCHER"
    }]);
    setJson(h.storage, "lugdurum_pending_sumup_ticket", {
      transaction: { transaction_id: "TX_SUMUP_OPEN", stock_mission_id: "M_OPEN" }
    });
    setJson(h.storage, "lugdurum_critical_sale_attempt", {
      transaction: { transaction_id: "TX_ATTEMPT_OPEN", stock_mission_id: "M_OPEN" }
    });

    const size = () => {
      let total = 0;
      for (let i = 0; i < h.storage.length; i += 1) {
        const key = h.storage.key(i);
        const value = h.storage.getItem(key);
        total += (key.length + value.length) * 2;
      }
      return total;
    };
    const targetBytes = 5190 * 1024;
    h.storage.removeItem("lugdurum_critical_storage_reserve");
    const currentBytes = size();
    if (currentBytes < targetBytes) {
      h.storage.setItem("lugdurum_other_unclassified_cache", "x".repeat(Math.ceil((targetBytes - currentBytes) / 2)));
    }
    const before = size();
    assert.ok(Math.abs(before - targetBytes) < 4 * 1024, `fixture proche des 5 190 Kio (${before} octets)`);
    h.setQuota(h.used);

    const criticalBefore = [
      "lugdurum_pending_writes", "lugdurum_pending_sumup_ticket", "lugdurum_critical_sale_attempt",
      "lugdurum_mixed_payment_partial", "lugdurum_mixed_payment_cancellations"
    ].map((key) => h.storage.getItem(key));
    const recovered = h.cleanup.recoverImmediate();
    const after = size();
    const remainingMovements = getJson(h.storage, "lugdurum_mouvements_stock").map((row) => row.mouvement_stock_id);
    assert.equal(recovered.beforeBytes, before);
    assert.equal(recovered.afterBytes, after);
    assert.ok(recovered.removedBytes > 2 * 1024 * 1024, `gain mesuré supérieur à 2 Mio (${recovered.removedBytes})`);
    assert.ok(after < 3 * 1024 * 1024, `occupation courante sous 3 Mio (${after})`);
    assert.ok(!remainingMovements.includes("MV_OLD_0"), "mouvement ancien confirmé d'une mission terminée retiré");
    for (const id of ["MV_ACTIVE_OLD", "MV_SHARED_EVENT_ID", "MV_RECENT", "MV_BAD_DATE", "MV_UNKNOWN_MISSION", "MV_PENDING"]) {
      assert.ok(remainingMovements.includes(id), `${id} préservé`);
    }
    assert.deepEqual(
      ["lugdurum_pending_writes", "lugdurum_pending_sumup_ticket", "lugdurum_critical_sale_attempt",
        "lugdurum_mixed_payment_partial", "lugdurum_mixed_payment_cancellations"]
        .map((key) => h.storage.getItem(key)),
      criticalBefore,
      "file d'attente et états critiques conservés octet pour octet"
    );
    assert.equal(recovered.critical_reserve_available, true, "réserve critique disponible après récupération");
    assert.equal(h.storage.getItem("lugdurum_other_unclassified_cache") !== null, true, "cache non qualifié conservé");
    const secondRecovery = h.cleanup.recoverImmediate();
    assert.ok(size() <= after, "un second cycle à froid ne regonfle pas les caches nettoyés");
    assert.deepEqual(secondRecovery.beforeBytesByKey, secondRecovery.afterBytesByKey, "aucun cache métier n'est modifié au second passage");
    assert.ok(secondRecovery.removedBytes < 1024, "le second passage ne peut réduire que le petit journal de récupération");
    console.log(`offline-recovery-volume: before=${before} after=${after} saved=${recovered.removedBytes} bytes`);
  }

  {
    const now = Date.now();
    const h = makeHarness({
      pendingWriteRows: [{ action: "saveVenteRapideBundle", payload: {
        transaction: { transaction_id: "TX_P", stock_mission_id: "M_DONE" },
        mouvements_stock: [{ mouvement_stock_id: "MV_P", transaction_id: "TX_P", stock_mission_id: "M_DONE", created_at: oldDate(90) }]
      } }]
    });
    const filtered = h.cleanup.filterStockMovements({
      movements: [
        { mouvement_stock_id: "MV_OLD", stock_mission_id: "M_DONE", created_at: oldDate(90) },
        { mouvement_stock_id: "MV_P", transaction_id: "TX_P", stock_mission_id: "M_DONE", created_at: oldDate(90) },
        { mouvement_stock_id: "MV_ACTIVE", stock_mission_id: "M_OPEN", created_at: oldDate(90) },
        { mouvement_stock_id: "MV_RECENT", stock_mission_id: "M_DONE", created_at: new Date(now - 1000).toISOString() }
      ],
      stockMissions: [{ mission_id: "M_DONE", statut: "cloture" }, { mission_id: "M_OPEN", statut: "en_cours" }],
      days: [], now, serverConfirmed: true
    });
    assert.deepEqual(Array.from(filtered, (row) => row.mouvement_stock_id), ["MV_P", "MV_ACTIVE", "MV_RECENT"]);
  }

  {
    const now = Date.now();
    const old = oldDate(90);
    const h = makeHarness({ pendingWriteRows: [{ action: "upsertMouvementStock", payload: {
      mouvement: { mouvement_stock_id: "MV_QUEUED_DIRECT", transaction_id: "TX_QUEUED_DIRECT", stock_mission_id: "M_DONE", created_at: old }
    } }] });
    const filtered = h.cleanup.filterStockMovements({
      movements: [
        { mouvement_stock_id: "MV_QUEUED_DIRECT", transaction_id: "TX_QUEUED_DIRECT", stock_mission_id: "M_DONE", created_at: old },
        { mouvement_stock_id: "MV_CONFIRMED_OLD", stock_mission_id: "M_DONE", created_at: old }
      ],
      stockMissions: [{ mission_id: "M_DONE", statut: "cloture" }],
      days: [], now, serverConfirmed: true
    });
    assert.deepEqual(Array.from(filtered, (row) => row.mouvement_stock_id), ["MV_QUEUED_DIRECT"]);
  }

  {
    const h = makeHarness();
    const canonical = [{ mouvement_stock_id: "MV_SHARED", stock_mission_id: "M_DONE", quantite: -1 }];
    setJson(h.storage, "lugdurum_mouvements_stock", canonical);
    setJson(h.storage, "lugdurum_mouvements_stock_cache", canonical);
    h.cleanup.recoverImmediate();
    assert.equal(h.storage.getItem("lugdurum_mouvements_stock_cache"), null, "la copie secondaire identique est retirée");

    setJson(h.storage, "lugdurum_mouvements_stock_cache", [{ ...canonical[0], note: "contenu secondaire distinct" }]);
    h.cleanup.recoverImmediate();
    assert.notEqual(h.storage.getItem("lugdurum_mouvements_stock_cache"), null, "la copie secondaire divergente reste intacte");
  }

  {
    const h = makeHarness();
    const now = Date.now();
    const old = oldDate(90);
    const frenchOld = new Date(now - 90 * 24 * 60 * 60 * 1000);
    const french = `${String(frenchOld.getUTCDate()).padStart(2, "0")}/${String(frenchOld.getUTCMonth() + 1).padStart(2, "0")}/${frenchOld.getUTCFullYear()}`;
    const filtered = h.cleanup.filterStockMovements({
      movements: [
        { mouvement_stock_id: "MV_ISO_OLD", stock_mission_id: "M_DONE", created_at: old },
        { mouvement_stock_id: "MV_FR_OLD", stock_mission_id: "M_DONE", date_heure: french },
        { mouvement_stock_id: "MV_INVALID_ISO", stock_mission_id: "M_DONE", created_at: "2026-02-31" },
        { mouvement_stock_id: "MV_AMBIGUOUS_DATE", stock_mission_id: "M_DONE", created_at: "12/31/2026" },
        { mouvement_stock_id: "MV_AMBIGUOUS_MISSION", stock_mission_id: "M_DUP", created_at: old },
        { mouvement_stock_id: "MV_AMBIGUOUS_DAY", journee_id: "J_DUP", mission_id: "EV_UNKNOWN", created_at: old }
      ],
      stockMissions: [
        { mission_id: "M_DONE", statut: "cloture" },
        { mission_id: "M_DUP", statut: "cloture" },
        { mission_id: "M_DUP", statut: "en_cours" }
      ],
      days: [
        { journee_id: "J_DUP", mission_id: "EV_UNKNOWN", stock_mission_id: "M_DONE" },
        { journee_id: "J_DUP", mission_id: "EV_OTHER", stock_mission_id: "M_ACTIVE" }
      ],
      now,
      serverConfirmed: true
    });
    assert.deepEqual(Array.from(filtered, (row) => row.mouvement_stock_id), [
      "MV_INVALID_ISO", "MV_AMBIGUOUS_DATE", "MV_AMBIGUOUS_MISSION", "MV_AMBIGUOUS_DAY"
    ]);
  }

  {
    const h = makeHarness({
      transactions: [
        { transaction_id: "recent", date_vente: oldDate(6), stock_mission_id: "M_OPEN", journee_id: "J_RECENT_CLOSED" },
        { transaction_id: "old-active", date_vente: oldDate(80), stock_mission_id: "M_OPEN", journee_id: "J_OPEN" },
        { transaction_id: "old-closed", date_vente: oldDate(20), stock_mission_id: "M_CLOSED", journee_id: "J_OLD_CLOSED" }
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
      days: [{ journee_id: "J_RECENT_CLOSED", statut: "clôturée", stock_mission_id: "M_OPEN" },
        { journee_id: "J_OPEN", statut: "en_cours", stock_mission_id: "M_OPEN" },
        { journee_id: "J_OLD_CLOSED", statut: "cloture", stock_mission_id: "M_CLOSED" }]
    });
    setJson(h.storage, txKey, [{ transaction_id: "stale" }]);
    setJson(h.storage, lineKey, [{ ligne_id: "stale-line", transaction_id: "stale" }]);
    setJson(h.storage, "lugdurum_transactions", [{ legacy: true }]);
    setJson(h.storage, "lugdurum_ventes_lignes", [{ legacy: true }]);
    const result = await h.cleanup.run();
    assert.equal(result.result, "refreshed");
    assert.equal(h.cleanup.isPartial(), true, "le cache réduit reste identifié comme historique partiel hors ligne");
    assert.deepEqual(getJson(h.storage, txKey).map((row) => row.transaction_id).filter(Boolean), ["old-active", "stale"]);
    assert.deepEqual(getJson(h.storage, lineKey).map((row) => row.ligne_id).filter(Boolean), ["L_ACTIVE", "stale-line"]);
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
      transaction_id: `D${i}`, date_vente: oldDate(1), stock_mission_id: `DM${i}`, journee_id: "J_CLOSED",
      total_encaisse_ttc: 42.5, mode_paiement: "CB"
    }));
    const lines = transactions.flatMap((transaction, i) => [
      { ligne_id: `DL${i}-1`, transaction_id: transaction.transaction_id, sku_id: "SKU_VAN_50", quantite: 1 },
      { ligne_id: `DL${i}-2`, transaction_id: transaction.transaction_id, sku_id: "SKU_VAN_20", quantite: 1 }
    ]);
    const missions = transactions.map((transaction, i) => ({ mission_id: `DM${i}`, statut: "cloture" }));
    const h = makeHarness({ transactions, lines, missions, days: [{ journee_id: "J_CLOSED", statut: "cloture" }] });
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
    assert.equal(getJson(h.storage, txKey).length, 0, "même les ventes clôturées de la veille sortent du cache");
    assert.equal(getJson(h.storage, lineKey).length, 0, "les lignes des ventes clôturées sortent du cache");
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
      transactions.push({ transaction_id: transactionId, date_vente: oldDate(i < 5 ? 80 : i % 365), stock_mission_id: missionId, journee_id: i < 5 ? "J_OPEN" : "J_CLOSED", total_encaisse_ttc: 42.5, mode_paiement: "CB" });
      lines.push({ ligne_id: `L${i}-1`, transaction_id: transactionId, sku_id: "SKU_VAN_50", quantite: 1, prix_unitaire_ttc: 42.5 });
      lines.push({ ligne_id: `L${i}-2`, transaction_id: transactionId, sku_id: "SKU_VAN_20", quantite: 1, prix_unitaire_ttc: 15 });
      missions.push({ mission_id: missionId, statut: i < 5 ? "en_cours" : "cloture" });
    }
    const h = makeHarness({ transactions, lines, missions, days: [{ journee_id: "J_OPEN", statut: "en_cours" }, { journee_id: "J_CLOSED", statut: "cloture" }] });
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
      transactions: [{ transaction_id: "tx", date_vente: oldDate(30), journee_id: "J_CLOSED" }],
      days: [{ journee_id: "J_CLOSED", statut: "cloture" }], lines: []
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


  {
    const closed = { transaction_id: "TX_J1", journee_id: "J1", stock_mission_id: "M", total_encaisse_ttc: 32 };
    const open = { transaction_id: "TX_J2", journee_id: "J2", stock_mission_id: "M", total_encaisse_ttc: 15 };
    const pending = { transaction_id: "TX_PENDING", journee_id: "J1", stock_mission_id: "M", total_encaisse_ttc: 20 };
    const uncertain = { transaction_id: "TX_UNCERTAIN", journee_id: "J1", stock_mission_id: "M", total_encaisse_ttc: 17 };
    const orphan = { transaction_id: "TX_ORPHAN", journee_id: "J_UNKNOWN", stock_mission_id: "M" };
    const all = [closed, open, pending, uncertain, orphan];
    const lines = all.map(tx => ({ ligne_id: tx.transaction_id + "_L", transaction_id: tx.transaction_id, quantite: 1 }));
    const days = [{ journee_id: "J1", statut: "cloturee" }, { journee_id: "J2", statut: "en_cours", date: oldDate(90) }];
    const missions = [{ mission_id: "M", statut: "en_cours" }];
    const h = makeHarness({ transactions: all, lines: lines.filter(line => line.transaction_id !== uncertain.transaction_id), missions, days });
    setJson(h.storage, txKey, all); setJson(h.storage, lineKey, lines);
    setJson(h.storage, "lugdurum_transactions_backup", all.map(tx => ({ ...tx, lignes: lines.filter(line => line.transaction_id === tx.transaction_id) })));
    setJson(h.storage, "lugdurum_pending_sumup_ticket", { transaction: pending });
    const paymentBefore = h.storage.getItem("lugdurum_pending_sumup_ticket");
    setJson(h.storage, "lugdurum_cloture_snapshot_v1", { journee_id: "J1", data: {
      transactions: all, ventesLignes: lines, journees: days, missionsStock: missions, mouvementsStock: []
    } });
    setJson(h.storage, "lugdurum_home_data_cache", { saved_at: new Date().toISOString(), payload: { data: {
      transactions: all, ventesLignes: lines, journees: days, stockMissions: missions, mouvementsStock: []
    } } });
    assert.equal((await h.cleanup.run()).result, "refreshed");
    const expected = ["TX_J2", "TX_PENDING", "TX_UNCERTAIN", "TX_ORPHAN"];
    assert.deepEqual(getJson(h.storage, txKey).map(row => row.transaction_id), expected);
    assert.deepEqual(getJson(h.storage, lineKey).map(row => row.transaction_id).sort(), [...expected].sort());
    assert.deepEqual(getJson(h.storage, "lugdurum_transactions_backup").map(row => row.transaction_id), expected);
    assert.deepEqual(getJson(h.storage, "lugdurum_cloture_snapshot_v1").data.transactions.map(row => row.transaction_id), expected);
    assert.deepEqual(getJson(h.storage, "lugdurum_home_data_cache").payload.data.transactions.map(row => row.transaction_id), expected);
    assert.equal(h.storage.getItem("lugdurum_pending_sumup_ticket"), paymentBefore);
    const before = [txKey, lineKey, "lugdurum_transactions_backup"].map(key => h.storage.getItem(key));
    await h.cleanup.run();
    assert.deepEqual([txKey, lineKey, "lugdurum_transactions_backup"].map(key => h.storage.getItem(key)), before);
  }
  {
    const tx = { transaction_id: "TX_CLOSURE_QUEUE", journee_id: "J1" };
    const line = { ligne_id: "L_CLOSURE_QUEUE", transaction_id: tx.transaction_id };
    const h = makeHarness({ transactions: [tx], lines: [line], days: [{ journee_id: "J1", statut: "cloture" }],
      pendingWriteRows: [{ action: "batchUpsert", payload: { operations: [{ sheetKey: "journees", data: { journee_id: "J1", statut: "cloture" } }] } }]
    });
    setJson(h.storage, txKey, [tx]); setJson(h.storage, lineKey, [line]);
    await h.cleanup.run();
    assert.deepEqual(getJson(h.storage, txKey), [tx], "clôture partiellement synchronisée : pas de purge");
    h.storage.removeItem("lugdurum_pending_writes");
    await h.cleanup.run();
    assert.deepEqual(getJson(h.storage, txKey), []);
    assert.deepEqual(getJson(h.storage, lineKey), []);
  }
  {
    const tx = { transaction_id: "TX_CONCURRENT", journee_id: "J1" };
    const h = makeHarness({ transactions: [tx], days: [{ journee_id: "J1", statut: "cloture" }] });
    setJson(h.storage, txKey, [tx]);
    h.api.getTransactions = async () => {
      setJson(h.storage, "lugdurum_pending_sumup_ticket", { transaction: tx });
      return [tx];
    };
    assert.equal((await h.cleanup.run()).skipped, "local-state-changed");
    assert.deepEqual(getJson(h.storage, txKey), [tx]);
    assert.deepEqual(getJson(h.storage, "lugdurum_pending_sumup_ticket"), { transaction: tx });
  }
  {
    const tx = { transaction_id: "TX_DIVERGENT", journee_id: "J1", total_encaisse_ttc: 32 };
    const local = { ...tx, total_encaisse_ttc: 33 };
    const h = makeHarness({ transactions: [tx], days: [{ journee_id: "J1", statut: "cloture" }] });
    setJson(h.storage, txKey, [local]);
    await h.cleanup.run();
    assert.deepEqual(getJson(h.storage, txKey), [local], "divergence ni supprimée ni dupliquée");
  }
  {
    const tx = { transaction_id: "TX_OFFLINE", journee_id: "J1" };
    const h = makeHarness({ online: false });
    setJson(h.storage, txKey, [tx]);
    setJson(h.storage, "lugdurum_cloture_snapshot_v1", { journee_id: "J1", data: {
      transactions: [tx], ventesLignes: [], journees: [{ journee_id: "J1", statut: "cloture" }],
      missionsStock: [], mouvementsStock: []
    } });
    await h.cleanup.run();
    assert.deepEqual(getJson(h.storage, txKey), [tx]);
    assert.deepEqual(getJson(h.storage, "lugdurum_cloture_snapshot_v1").data.transactions, [tx]);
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
  console.log("sales-cache-cleanup: rétention par journée, écritures incertaines et échec réseau vérifiés");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
