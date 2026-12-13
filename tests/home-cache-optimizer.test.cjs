"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const loadOptimizer = () => {
  const data = new Map();
  const localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key)
  };
  const window = { LugdurumAPI: { getPendingWritesCount: () => 0, getLegacyPendingTransactions: () => [] } };
  const context = { window, localStorage, navigator: { onLine: true }, Date, Set, Map, console };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../docs/sales-cache-cleanup.js"), "utf8"), context);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../docs/home-cache-optimizer.js"), "utf8"), context);
  return window.LugdurumHomeCacheOptimizer;
};

const day = (age, now) => new Date(now - age * 24 * 60 * 60 * 1000).toISOString();

test("cache accueil : limite les ventes, conserve les mouvements sans base de stock et refuse une réponse incomplète", () => {
  const optimizer = loadOptimizer();
  const now = Date.now();
  const source = {
    homeData: {
      transaction_ids_complete: true,
      transactionIds: ["recent", "old-active", "old-closed", "unknown"],
      active: {
        transactions: [{ transaction_id: "old-closed", date_vente: day(80, now), stock_mission_id: "M_CLOSED", journee_id: "J_CLOSED" }],
        ventesLignes: [
          { vente_ligne_id: "L_RECENT", transaction_id: "recent", label: "recent" },
          { vente_ligne_id: "L_OLD", transaction_id: "old-closed", label: "old" },
          { vente_ligne_id: "L_UNKNOWN", label: "unknown relation" }
        ]
      },
      tables: {
        transactions: [
          { transaction_id: "recent", date_vente: day(1, now), stock_mission_id: "M_CLOSED" },
          { transaction_id: "old-active", date_vente: day(80, now), stock_mission_id: "M_OPEN" },
          { transaction_id: "old-closed", date_vente: day(80, now), stock_mission_id: "M_CLOSED", journee_id: "J_CLOSED" },
          { transaction_id: "unknown", date_vente: day(80, now), stock_mission_id: "M_UNKNOWN" }
        ],
        stockMissions: [
          { mission_id: "M_OPEN", statut: "en_cours" },
          { mission_id: "M_CLOSED", statut: "cloture" }
        ],
        journees: [{ journee_id: "J_CLOSED", statut: "cloture" }],
        mouvementsStock: [
          { mouvement_stock_id: "MV_ACTIVE", stock_mission_id: "M_OPEN", created_at: day(80, now) },
          { mouvement_stock_id: "MV_OLD", stock_mission_id: "M_CLOSED", created_at: day(80, now) },
          { mouvement_stock_id: "MV_UNKNOWN", stock_mission_id: "M_UNKNOWN", created_at: day(80, now) }
        ]
      }
    }
  };
  const compacted = optimizer.compact(source, { now, serverConfirmedMovements: true });
  const tables = compacted.homeData.tables;
  assert.deepEqual(Array.from(tables.transactions, (row) => row.transaction_id), ["recent", "old-active", "unknown"]);
  assert.deepEqual(Array.from(tables.mouvementsStock, (row) => row.mouvement_stock_id), ["MV_ACTIVE", "MV_UNKNOWN"], "l'ancien mouvement confirmé d'une mission terminée est retiré; les missions actives et les liens inconnus restent");
  assert.equal(compacted.homeData.active.transactions, undefined, "les copies de ventes imbriquées sont retirées après canonicalisation");
  assert.equal(compacted.homeData.active.ventesLignes, undefined, "les copies de lignes imbriquées sont retirées après canonicalisation");
  assert.equal(compacted.homeData.transaction_ids_complete, false);
  assert.equal(compacted.homeData.transactionIds, undefined);
  assert.equal(source.homeData.tables.transactions.length, 4, "la réponse réseau originale reste intacte");
  assert.equal(optimizer.compact({ homeData: { tables: { transactions: [] } } }, { now }), null);
  let repeated = compacted;
  for (let cycle = 0; cycle < 5; cycle += 1) {
    repeated = optimizer.compact(repeated, { now, serverConfirmedMovements: true });
    assert.equal(JSON.stringify(repeated), JSON.stringify(compacted), `le cycle ${cycle + 1} ne réintroduit ni ne duplique l'historique`);
  }
});

test("cache accueil : mesure une réduction nette sur un historique représentatif", () => {
  const optimizer = loadOptimizer();
  const now = Date.now();
  const transactions = [];
  const movements = [];
  const missions = [];
  for (let i = 0; i < 24000; i += 1) {
    const missionId = `M${i}`;
    const ageDays = i < 5 ? 80 + i : i % 730;
    missions.push({ mission_id: missionId, statut: i < 5 ? "en_cours" : "cloture" });
    transactions.push({
      transaction_id: `T${i}`, date_vente: day(ageDays, now), stock_mission_id: missionId, journee_id: i < 5 ? "J_OPEN" : "J_CLOSED",
      total_encaisse_ttc: 42.5, mode_paiement: "CB", vendeur: "Jérôme", detail_ticket: "Rhum arrangé 50 cl"
    });
    movements.push({ mouvement_stock_id: `MV${i}`, stock_mission_id: missionId, created_at: day(ageDays, now), sku_id: "R-50-VAN", quantite: -1 });
  }
  const payload = { data: {
    transactions, stockMissions: missions, journees: [{ journee_id: "J_OPEN", statut: "en_cours" }, { journee_id: "J_CLOSED", statut: "cloture" }], mouvementsStock: movements,
    transactionIds: transactions.map((row) => row.transaction_id), transaction_ids_complete: true
  } };
  const before = Buffer.byteLength(JSON.stringify(payload));
  const compacted = optimizer.compact(payload, { now, serverConfirmedMovements: true });
  const after = Buffer.byteLength(JSON.stringify(compacted));
  assert.ok(after < before, "le cache compacté réduit le volume sérialisé");
  assert.equal(compacted.data.transactions.some((row) => row.transaction_id === "T0"), true, "mission active ancienne conservée");
  assert.equal(compacted.data.mouvementsStock.some((row) => row.mouvement_stock_id === "MV0"), true, "mouvement ancien d'une mission active conservé");
  assert.equal(compacted.data.mouvementsStock.some((row) => row.mouvement_stock_id === "MV8"), false, "mouvement ancien confirmé d'une mission terminée supprimé");
  console.log(`home-cache-volume: before=${before} after=${after} saved=${before - after} bytes (${((before - after) / before * 100).toFixed(2)}%)`);
});
