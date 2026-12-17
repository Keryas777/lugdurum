"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const paymentContext = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "docs", "lugdurum-payment.js"), "utf8"), paymentContext);
const LugdurumPayment = paymentContext.window.LugdurumPayment;

// Banc de test DOM minimal : aucune connexion au vrai Google Sheets ni a SumUp.
const source = fs.readFileSync(
  path.join(__dirname, "..", "docs", "vente-rapide.js"),
  "utf8"
);
// Le bootstrap évolue avec le mode cache-first et la reprise SumUp.
const startup = source.slice(source.lastIndexOf("  handleSumupCallbackParams();"));

assert.ok(source.includes(startup), "Point d'injection du banc de test introuvable");
const code = source.replace(
  startup,
  "  window.__test = { state, els, saveTicket, confirmSumupSuccess, " +
    "confirmSumupFailure, reopenSumup, launchSumupPayment, buildTransaction, " +
    "showExternalCbConfirm, closeExternalCbConfirm, confirmExternalCbSale, " +
    "cancelMixedPartialAfterRefund, ensureMixedBackendCapability, " +
    "selectSharedSalesContext, compactSaleContextBundle, restoreTodayContextFromCache, loadContext, computeEventSummaryFromTransactions, renderDaySummary, " +
    "addBottle, offerOneBottle, removeTicketItem, clearTicket, undoLast, renderProducts, buildSumupUrl };\n})();"
);

function element() {
  return {
    textContent: "", value: "", innerHTML: "", hidden: true,
    dataset: {}, style: {}, children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, setAttribute() {}, appendChild() {}, remove() {},
    querySelector() { return null; }, querySelectorAll() { return []; }
  };
}

let nextDevice = 0;

function setup(saveBundle, pendingCount = () => 0, options = {}) {
  const id = ++nextDevice;
  let seq = 0;
  const calls = [];
  const queuedSales = [];
  const store = new Map();
  const els = new Map();
  const timers = [];

  const document = {
    title: "Test Lugdurum",
    getElementById(key) {
      if (!els.has(key)) els.set(key, element());
      return els.get(key);
    },
    querySelector: element,
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  const location = { _href: "https://example.test/vente-rapide.html" };
  Object.defineProperty(location, "href", {
    get() { return this._href; },
    set(value) {
      if (String(value).startsWith("sumupmerchant://") && !store.has("lugdurum_pending_sumup_ticket")) {
        throw new Error("SumUp launched before durable pending ticket");
      }
      this._href = value;
    }
  });
  const window = {
    location,
    history: { replaceState() {} },
    crypto: { randomUUID: () => "device-" + id + "-uuid-" + ++seq },
    LugdurumDayContext: {
      parisDateIso: () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date()),
      isOpen: () => true,
      isAuthorized: () => true,
      canSell: (day, userId, stock) => ({ allowed: Boolean(day && stock), reason: "" })
    },
    LugdurumPayment,
    confirm: () => false,
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
    addEventListener() {},
    LugdurumSalesCacheCleanup: options.cleanup ? {
      async run() { options.cleanupCalls = (options.cleanupCalls || 0) + 1; return options.cleanup; },
      recoverImmediate() { options.immediateRecoveryCalls = (options.immediateRecoveryCalls || 0) + 1; return options.cleanup; },
      releaseReserve() { options.reserveReleased = options.reserveReleased === true; return options.reserveReleased; },
      ensureReserve() { options.reserveChecked = (options.reserveChecked || 0) + 1; return true; },
      reportStorageFailure() {}
    } : undefined,
    LugdurumAPI: {
      saveVenteRapideBundle(payload) {
        calls.push(payload);
        return saveBundle(payload);
      },
      queueSumupSale(payload) {
        queuedSales.push(payload);
        return { queued: true, pending_count: 1 };
      },
      getPendingWritesCount: pendingCount,
      getTransactions: async () => []
    }
  };
  const localStorage = {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) {
      if (options.failWriteKeys?.includes(key)) {
        const error = new Error("Quota exceeded"); error.name = "QuotaExceededError"; throw error;
      }
      if (options.quotaKey === key && options.failQuota !== false) {
        if (options.failOnce) options.failQuota = false;
        const error = new Error("Quota exceeded"); error.name = "QuotaExceededError"; throw error;
      }
      store.set(key, String(value));
    },
    removeItem(key) { store.delete(key); }
  };
  vm.runInNewContext(code, {
    window, document, localStorage, navigator: { get onLine() { return options.online !== false; } },
    URL, URLSearchParams, DOMException, console
  }, { filename: "vente-rapide.js" });

  const api = window.__test;
  const testDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
  api.state.journeeActive = {
    mission_id: "MS_TEST", stock_mission_id: "MS_TEST",
    event_id: "EV_TEST", journee_id: "JV_TEST",
    user_id: "U_TEST", can_sell: true, label: "Test", date_label: ""
  };
  api.state.journees = [{
    journee_id: "JV_TEST", mission_id: "EV_TEST", stock_mission_id: "MS_TEST",
    date: testDate, statut: "en_cours"
  }];
  api.state.missionsStock = [{ mission_id: "MS_TEST", statut: "en_cours" }];
  // Dans ce groupe de tests unitaires, la journée factice MS_TEST/JV_TEST
  // représente un contexte déjà validé. Les tests du chargement réseau
  // couvrent séparément la phase d'identification de la journée.
  api.state.contextLoaded = true;
  api.state.paymentMode = "ESP";
  api.state.ticketItems = [{
    item_id: "ITEM_1", type: "bottle", sku_id: "SKU_TEST",
    parfum_code: "TEST", parfum_nom: "Produit test", format_cl: 50,
    quantite: 1, prix_unitaire_ttc: 25, prix_unitaire_ht: 25, taux_tva: 0
  }];
  api.els.amountPaidInput.value = "25";
  return { api, calls, queuedSales, store, timers, window, options };
}


test("paiement mixte : une transaction, ventilation réelle et montant CB seul transmis à SumUp", () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.paymentMode = "MIXTE";
  app.api.state.mixedPayment = { cashCents: 2000, chequeCents: 0, cbCents: 500, transactionId: "TX_MIXTE_TEST" };
  const transaction = app.api.buildTransaction({
    provider: "SUMUP", paymentStatus: "PARTIELLEMENT_PAYE", status: "paiement_en_attente", foreignTxId: "LUG_CB_TEST"
  });
  assert.equal(transaction.transaction_id, "TX_MIXTE_TEST");
  assert.equal(transaction.mode_paiement, "MIXTE");
  assert.equal(transaction.total_encaisse_ttc, 20);
  assert.equal(transaction.montant_esp, 20);
  assert.equal(transaction.montant_cb, 0);
  assert.equal(transaction.montant_chq, 0);
  assert.deepEqual(JSON.parse(transaction.paiement_repartition_prevue_json), { especes: 20, cheque: 0, cb: 5 });
  assert.equal(transaction.lignes.length, 1);
  assert.equal(new URL(app.api.buildSumupUrl(transaction, "LUG_CB_TEST")).searchParams.get("amount"), "5.00");
  assert.equal(LugdurumPayment.isPartial(transaction), true);

  const paid = app.api.buildTransaction({ provider: "SUMUP", paymentStatus: "PAYE", status: "validee", foreignTxId: "LUG_CB_TEST" });
  assert.equal(paid.total_encaisse_ttc, 25);
  assert.equal(paid.remise_totale, 0);
  assert.equal(paid.montant_esp + paid.montant_cb + paid.montant_chq, paid.total_encaisse_ttc);
  assert.equal(LugdurumPayment.isPartial(paid), false);
});

test("paiement mixte partiel : supprimer, annuler ou modifier le mode ne change pas le ticket", () => {
  const app = setup(async () => ({ ok: true }));
  const originalItem = app.api.state.ticketItems[0];
  const original = {
    transaction_id: "TX_PARTIAL_LOCK", mode_paiement: "MIXTE", paiement_statut: "PARTIELLEMENT_PAYE",
    mission_id: "EV_TEST", stock_mission_id: "MS_TEST", journee_id: "JV_TEST", user_id: "U_TEST",
    total_encaisse_ttc: 20, total_catalogue_ttc: 25, montant_esp: 20, montant_cb: 0, montant_chq: 0,
    detail_ticket: JSON.stringify(app.api.state.ticketItems),
    paiement_repartition_prevue_json: JSON.stringify({ especes: 20, cb: 5, cheque: 0 })
  };
  app.store.set("lugdurum_mixed_payment_partial", JSON.stringify({ transaction: original }));
  app.api.clearTicket();
  app.api.undoLast();
  app.api.removeTicketItem("ITEM_1");
  assert.equal(app.api.state.ticketItems.length, 1);
  assert.equal(app.api.state.ticketItems[0], originalItem);
  assert.equal(app.api.state.journeeActive.journee_id, original.journee_id);
  assert.equal(app.api.state.journeeActive.mission_id, original.stock_mission_id);
  assert.equal(app.api.state.journeeActive.user_id, original.user_id);
  assert.equal(app.calls.length, 0, "aucune vente ni sortie de stock n'est créée pendant le verrouillage");
});

test("paiement mixte : un échec SumUp non résolu reste en attente, sans nouvelle tentative", () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.paymentMode = "MIXTE";
  app.api.state.mixedPayment = { cashCents: 2000, chequeCents: 0, cbCents: 500, transactionId: "TX_RETRY_SAFE" };
  const transaction = app.api.buildTransaction({ provider: "SUMUP", paymentStatus: "PARTIELLEMENT_PAYE", status: "paiement_en_attente", foreignTxId: "LUG_PREVIOUS" });
  app.store.set("lugdurum_pending_sumup_ticket", JSON.stringify({ transaction, foreign_tx_id: "LUG_PREVIOUS", sumup_url: "sumupmerchant://pay" }));
  app.api.confirmSumupFailure();
  assert.ok(app.store.has("lugdurum_pending_sumup_ticket"), "sans résolution certaine, la tentative précédente reste intacte");
  assert.equal(app.store.has("lugdurum_mixed_payment_partial"), false);
  assert.equal(app.calls.length, 0);
});

test("annulation après encaissement : un remboursement seulement annoncé ne libère rien", () => {
  const app = setup(async () => ({ ok: true }));
  app.store.set("lugdurum_mixed_payment_partial", JSON.stringify({ transaction: {
    transaction_id: "TX_REFUND_PENDING", mode_paiement: "MIXTE", user_id: "U_TEST",
    journee_id: "JV_TEST", mission_id: "EV_TEST", stock_mission_id: "MS_TEST",
    montant_esp: 20, montant_chq: 0, montant_cb: 0
  } }));
  app.window.confirm = () => false;
  assert.equal(app.api.cancelMixedPartialAfterRefund(), false);
  assert.ok(app.store.has("lugdurum_mixed_payment_partial"));
  assert.equal(app.store.has("lugdurum_mixed_payment_cancellations"), false);
});

test("annulation après encaissement : le remboursement réel est journalisé avant de libérer la tentative", () => {
  const app = setup(async () => ({ ok: true }));
  app.store.set("lugdurum_mixed_payment_partial", JSON.stringify({ transaction: {
    transaction_id: "TX_REFUNDED", mode_paiement: "MIXTE", user_id: "U_TEST",
    journee_id: "JV_TEST", mission_id: "EV_TEST", stock_mission_id: "MS_TEST",
    montant_esp: 20, montant_chq: 0, montant_cb: 0
  } }));
  app.window.confirm = () => true;
  assert.equal(app.api.cancelMixedPartialAfterRefund(), true);
  assert.equal(app.store.has("lugdurum_mixed_payment_partial"), false);
  const cancellations = JSON.parse(app.store.get("lugdurum_mixed_payment_cancellations"));
  assert.equal(cancellations.length, 1);
  assert.equal(cancellations[0].remboursement_effectue, true);
  assert.equal(cancellations[0].rapprochement_statut, "A_RAPPROCHER");
});

const bottle20 = (code, order = 1) => ({
  sku_id: code + "_20",
  parfum_code: code,
  parfum_nom: code === "PE" ? "Pain d'Épices" : "Vanille Tonka",
  format_cl: 20,
  gamme_tarif: "classique",
  vendable_seul: false,
  composable_coffret: true,
  actif: true,
  visible_webapp: true,
  ordre_affichage: order
});

test("20 cL à l'unité : 15 € par défaut, sauf PE à 16 €, sans offres Sheets", () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.selectedMode = "BOTTLE_20";
  app.api.state.ticketItems = [];
  app.api.state.catalogue = [bottle20("VT"), bottle20("PE", 2)];
  app.api.state.offresVente = [];
  app.api.state.dataLoaded = true;

  app.api.renderProducts();
  const tiles = app.api.els.productGrid.innerHTML;
  assert.match(tiles, /20 cL · 15\s*€/u);
  assert.match(tiles, /20 cL · 16\s*€/u);
  assert.doesNotMatch(tiles, /prix à saisir au ticket/);

  app.api.addBottle(app.api.state.catalogue[0]);
  app.api.addBottle(app.api.state.catalogue[1]);
  assert.deepEqual(app.api.state.ticketItems.map((item) => item.prix_unitaire_ttc), [15, 16]);
  assert.deepEqual(app.api.state.ticketItems.map((item) => item.prix_unitaire_ht), [15, 16]);
});

test("20 cL offert parmi les achats : 0 € uniquement pour la ligne cadeau et sortie stock", async () => {
  const app = setup(async () => ({ ok: true }));
  const vt = bottle20("VT");
  const pe = bottle20("PE", 2);
  app.api.state.selectedMode = "BOTTLE_20";
  app.api.state.catalogue = [vt, pe];
  app.api.state.offresVente = [];
  app.api.state.ticketItems = [];
  app.api.addBottle(vt);
  app.api.addBottle(pe);
  app.api.addBottle(pe);

  const peLine = app.api.state.ticketItems.find((item) => item.parfum_code === "PE");
  app.api.offerOneBottle(peLine.item_id);
  const peItems = app.api.state.ticketItems.filter((item) => item.parfum_code === "PE");
  assert.equal(peItems.length, 2);
  assert.equal(peItems.find((item) => item.offert).prix_unitaire_ttc, 0);
  assert.equal(peItems.find((item) => !item.offert).prix_unitaire_ttc, 16);
  assert.match(app.api.els.ticketLines.innerHTML, /Offrir 1 bouteille/);

  app.api.els.amountPaidInput.value = "";
  await app.api.saveTicket();
  assert.equal(app.calls.length, 1);
  const saved = app.calls[0];
  assert.equal(saved.transaction.total_encaisse_ttc, 31);
  assert.equal(saved.transaction.lignes.length, 3);
  assert.ok(saved.transaction.lignes.some((line) =>
    line.parfum_code === "PE" && line.prix_unitaire_ttc === 0 && /Cadeau/.test(line.note)
  ));
  assert.equal(saved.mouvements_stock.length, 3);
  assert.equal(saved.mouvements_stock.reduce((sum, m) => sum + m.quantite, 0), 3);
  assert.equal(saved.mouvements_stock.filter((m) => m.sku_id === "PE_20").length, 2);
});

test("contexte local non vérifié : impossible d'encaisser même avec des IDs en cache", async () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.contextLoaded = false;
  const saved = await app.api.saveTicket();
  assert.equal(saved, false);
  assert.equal(app.calls.length, 0);
  assert.equal(app.api.state.ticketItems.length, 1);
  assert.match(app.api.els.saveStatus.textContent, /Vérification de la journée/);
});

test("double clic : une seule ecriture ticket et mouvements de stock", async () => {
  let resolve;
  const app = setup(() => new Promise((done) => { resolve = done; }));
  const first = app.api.saveTicket();
  await app.api.saveTicket();

  assert.equal(app.calls.length, 1);
  assert.equal(app.api.state.saveInProgress, true);
  assert.equal(app.calls[0].mouvements_stock.length, 1);

  resolve({ ok: true });
  await first;
  assert.equal(app.api.state.ticketItems.length, 0);
  assert.equal(app.api.state.saveInProgress, false);
  assert.ok(app.timers.length > 0, "CA differe apres vidage du panier");
});

test("echec incertain : retry avec panier identique = meme transaction_id", async () => {
  let attempt = 0;
  const app = setup(async () => {
    if (++attempt === 1) throw new Error("Reseau incertain");
    return { ok: true };
  });
  await app.api.saveTicket();
  assert.equal(app.api.state.ticketItems.length, 1, "Panier conserve apres erreur");
  const durableAttempt = JSON.parse(app.store.get("lugdurum_critical_sale_attempt"));
  assert.equal(durableAttempt.transaction.transaction_id, app.calls[0].transaction.transaction_id);
  assert.equal(durableAttempt.transaction.lignes[0].ligne_id, app.calls[0].transaction.lignes[0].ligne_id);
  assert.equal(durableAttempt.transaction.transaction_id, app.calls[0].mouvements_stock[0].transaction_id);

  await app.api.saveTicket();
  assert.equal(app.calls.length, 2);
  assert.equal(
    app.calls[0].transaction.transaction_id,
    app.calls[1].transaction.transaction_id
  );
  assert.equal(
    app.calls[0].mouvements_stock[0].mouvement_stock_id,
    app.calls[1].mouvements_stock[0].mouvement_stock_id
  );
  assert.equal(app.api.state.ticketItems.length, 0);
  assert.equal(app.store.has("lugdurum_critical_sale_attempt"), false);
});

test("deux vendeurs : transaction_id distincts", async () => {
  const a = setup(async () => ({ ok: true }));
  const b = setup(async () => ({ ok: true }));
  await Promise.all([a.api.saveTicket(), b.api.saveTicket()]);
  assert.notEqual(
    a.calls[0].transaction.transaction_id,
    b.calls[0].transaction.transaction_id
  );
});

test("contexte de vente : missions actives, futures et en attente conservées; anciens contextes retirés", () => {
  const app = setup(async () => ({ ok: true }));
  const now = Date.now();
  const date = (days) => new Date(now + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const bundle = { missionsStock: [], journees: [], events: [] };
  for (let i = 0; i < 300; i += 1) {
    const missionId = `M${i}`;
    const eventId = `EV${i}`;
    bundle.missionsStock.push({ mission_id: missionId, statut: i < 5 ? "en_cours" : "cloture" });
    bundle.events.push({ mission_id: eventId, nom: `Événement ${i}` });
    for (let j = 0; j < 3; j += 1) {
      bundle.journees.push({
        journee_id: `D${i}-${j}`, mission_id: eventId, stock_mission_id: missionId,
        date: i === 299 ? date(5) : date(-30 - j)
      });
    }
  }
  app.store.set("lugdurum_pending_writes", JSON.stringify([{
    action: "saveVenteRapideBundle",
    payload: { transaction: { transaction_id: "pending", stock_mission_id: "M6", journee_id: "D6-0" } }
  }]));
  const before = Buffer.byteLength(JSON.stringify(bundle));
  const compacted = app.api.compactSaleContextBundle(bundle);
  const after = Buffer.byteLength(JSON.stringify(compacted));
  assert.ok(after < before);
  assert.equal(compacted.missionsStock.some((mission) => mission.mission_id === "M0"), true);
  assert.equal(compacted.missionsStock.some((mission) => mission.mission_id === "M299"), true, "mission liée à une journée future conservée");
  assert.equal(compacted.missionsStock.some((mission) => mission.mission_id === "M6"), true, "mission de la vente en attente conservée");
  assert.equal(compacted.journees.some((day) => day.journee_id === "D6-0"), true);
  assert.equal(compacted.missionsStock.some((mission) => mission.mission_id === "M100"), false, "ancienne mission clôturée écartée");
  console.log(`sale-context-volume: before=${before} after=${after} saved=${before - after} bytes (${((before - after) / before * 100).toFixed(2)}%)`);
});

test("ecriture hors ligne mise en file : le ticket suivant reste disponible", async () => {
  const app = setup(async () => ({ queued: true }), () => 1);
  await app.api.saveTicket();
  assert.equal(app.calls.length, 1);
  assert.equal(app.api.state.ticketItems.length, 0);
  assert.equal(JSON.parse(app.store.get("lugdurum_transactions_backup")).length, 1);
});

test("bundle intégralement confirmé : ne conserve pas une sauvegarde transactionnelle redondante", async () => {
  const app = setup(async (payload) => ({
    remote_acknowledgement: true,
    remote_transaction_id: payload.transaction.transaction_id,
    remote_lignes_count: payload.transaction.lignes.length,
    remote_mouvements_stock_count: payload.mouvements_stock.length
  }));
  app.store.set("lugdurum_transactions_backup", JSON.stringify([
    { transaction_id: "TX_1778013700489", total_encaisse_ttc: 106.99, vendeur: "Salagnon" }
  ]));
  assert.equal(await app.api.saveTicket(), true);
  assert.deepEqual(JSON.parse(app.store.get("lugdurum_transactions_backup")), [
    { transaction_id: "TX_1778013700489", total_encaisse_ttc: 106.99, vendeur: "Salagnon" }
  ], "la confirmation de la vente courante ne retire jamais une sauvegarde historique Salagnon");
});

test("SumUp : sauvegarde locale immédiate, caisse débloquée sans POST Sheets", async () => {
  const app = setup(() => { throw new Error("POST inattendu pendant SumUp"); });
  app.api.state.paymentMode = "CB";

  const foreignId = "LUG_123456789";
  const transaction = app.api.buildTransaction({
    provider: "SUMUP", paymentStatus: "SUMUP_LANCE",
    status: "paiement_en_attente", foreignTxId: foreignId
  });
  app.store.set("lugdurum_pending_sumup_ticket", JSON.stringify({
    foreign_tx_id: foreignId,
    sumup_url: "sumupmerchant://pay",
    transaction
  }));

  await app.api.confirmSumupSuccess();

  assert.equal(app.calls.length, 0, "Aucun POST bloquant vers Sheets");
  assert.equal(app.queuedSales.length, 1, "Un seul bundle local");
  assert.equal(app.queuedSales[0].transaction.transaction_id, foreignId);
  assert.equal(app.queuedSales[0].mouvements_stock.length, 1);
  assert.equal(app.api.state.saveInProgress, false);
  assert.equal(app.api.els.sumupConfirmFailBtn.disabled, false);
  assert.equal(app.api.els.sumupReturnBtn.disabled, false);
  assert.equal(app.store.has("lugdurum_pending_sumup_ticket"), false);
  assert.equal(app.api.state.ticketItems.length, 0);
});

test("CB externe : confirmation volontaire, aucun appel SumUp, ticket CB et stock", async () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.paymentMode = "CB";
  app.api.showExternalCbConfirm();
  assert.equal(app.api.els.externalCbOverlay.hidden, false);
  assert.match(app.api.els.externalCbAmount.textContent, /25\s*€/u);
  assert.equal(app.calls.length, 0, "L'ouverture n'enregistre rien");

  await app.api.confirmExternalCbSale();

  assert.equal(app.calls.length, 1);
  const payload = app.calls[0];
  assert.equal(payload.transaction.mode_paiement, "CB");
  assert.equal(payload.transaction.paiement_provider, "EXTERNE");
  assert.equal(payload.transaction.source, "WEBAPP_CB_MANUEL");
  assert.equal(payload.transaction.paiement_statut, "PAYE");
  assert.equal(payload.transaction.statut, "validee");
  assert.equal(payload.transaction.sumup_foreign_tx_id, "");
  assert.match(payload.transaction.note, /confirmee manuellement/);
  assert.equal(payload.transaction.total_encaisse_ttc, 25);
  assert.equal(payload.transaction.lignes.length, 1);
  assert.equal(payload.mouvements_stock.length, 1);
  assert.equal(payload.mouvements_stock[0].sku_id, "SKU_TEST");
  assert.equal(app.window.location.href, "https://example.test/vente-rapide.html");
  assert.equal(app.api.els.externalCbOverlay.hidden, true);
  assert.equal(app.api.state.ticketItems.length, 0);
  assert.equal(JSON.parse(app.store.get("lugdurum_transactions_backup")).length, 1);
});

test("CB externe : annuler ne sauvegarde rien et conserve le panier", async () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.paymentMode = "CB";
  app.api.showExternalCbConfirm();
  app.api.closeExternalCbConfirm();
  await app.api.confirmExternalCbSale();

  assert.equal(app.api.els.externalCbOverlay.hidden, true);
  assert.equal(app.calls.length, 0);
  assert.equal(app.api.state.ticketItems.length, 1);
});

test("CB externe : double appui pendant POST ne duplique ni transaction ni stock", async () => {
  let resolve;
  const app = setup(() => new Promise((done) => { resolve = done; }));
  app.api.state.paymentMode = "CB";
  app.api.showExternalCbConfirm();
  const first = app.api.confirmExternalCbSale();
  await app.api.confirmExternalCbSale();

  assert.equal(app.calls.length, 1);
  assert.equal(app.api.els.externalCbConfirmBtn.disabled, true);
  assert.equal(app.api.els.externalCbCancelBtn.disabled, true);
  assert.equal(app.api.state.saveInProgress, true);
  resolve({ ok: true });
  await first;
  assert.equal(app.api.els.externalCbOverlay.hidden, true);
  assert.equal(app.api.state.saveInProgress, false);
});

test("CB externe : POST incertain puis reprise = mêmes ID transaction et mouvement", async () => {
  let attempts = 0;
  const app = setup(async () => {
    if (++attempts === 1) throw new Error("Perte reseau");
    return { ok: true };
  });
  app.api.state.paymentMode = "CB";
  app.api.showExternalCbConfirm();
  await app.api.confirmExternalCbSale();

  assert.equal(app.calls.length, 1);
  assert.equal(app.api.els.externalCbOverlay.hidden, false);
  assert.equal(app.api.state.ticketItems.length, 1);
  await app.api.confirmExternalCbSale();

  assert.equal(app.calls.length, 2);
  assert.equal(app.calls[0].transaction.transaction_id, app.calls[1].transaction.transaction_id);
  assert.equal(app.calls[0].mouvements_stock[0].mouvement_stock_id,
               app.calls[1].mouvements_stock[0].mouvement_stock_id);
  assert.equal(app.api.els.externalCbOverlay.hidden, true);
});

test("CB externe : interdiction si paiement SumUp encore en attente sur ce téléphone", async () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.paymentMode = "CB";
  app.store.set("lugdurum_pending_sumup_ticket", JSON.stringify({
    foreign_tx_id: "LUG_PENDING", transaction: { transaction_id: "LUG_PENDING" }
  }));
  app.api.showExternalCbConfirm();
  assert.equal(app.api.els.externalCbOverlay.hidden, true);
  assert.equal(app.calls.length, 0);
});

test("CB externe après refus de SumUp : panier restauré et pas de paiement lancé", async () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.paymentMode = "CB";
  const pending = app.api.buildTransaction({
    provider: "SUMUP",
    paymentStatus: "SUMUP_LANCE",
    status: "paiement_en_attente",
    foreignTxId: "LUG_PENDING"
  });
  app.store.set("lugdurum_pending_sumup_ticket", JSON.stringify({
    foreign_tx_id: "LUG_PENDING",
    transaction: pending,
    sumup_url: "sumupmerchant://pay"
  }));
  app.api.confirmSumupFailure();
  assert.equal(app.store.has("lugdurum_pending_sumup_ticket"), false);
  app.api.showExternalCbConfirm();
  await app.api.confirmExternalCbSale();
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].transaction.paiement_provider, "EXTERNE");
  assert.equal(app.calls[0].transaction.sumup_foreign_tx_id, "");
});

const todayIsoLocal = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());

const gerzatSharedFixture = () => {
  const date = todayIsoLocal();
  const missionsStock = [
    { mission_id: "MST_OLD", nom: "Gerzat (doublon)", statut: "annule",
      total_bouteilles_preparees: 0 },
    { mission_id: "MST_GERZAT", nom: "Gerzat", statut: "pret",
      stock_prepare: true, total_bouteilles_preparees: 152,
      total_50cl_prepare: 92, total_20cl_prepare: 60 }
  ];
  const journees = [
    { journee_id: "J_OLD", stock_mission_id: "MST_OLD", date, statut: "pret" },
    { journee_id: "J_GERZAT", stock_mission_id: "MST_GERZAT",
      mission_id: "EVT_GERZAT", jour_label: "J1", date, statut: "pret" },
    { journee_id: "J_GERZAT_J2", stock_mission_id: "MST_GERZAT",
      mission_id: "EVT_GERZAT", jour_label: "J2", date: "2099-11-12", statut: "pret" }
  ];
  const transactions = [
    { transaction_id: "TX_1", journee_id: "J_GERZAT", montant: 45.99,
      total_encaisse_ttc: 45.99, statut: "validee", paiement_statut: "PAYE" },
    { transaction_id: "TX_2", journee_id: "J_GERZAT",
      total_encaisse_ttc: 31.99, statut: "validee", paiement_statut: "PAYE" }
  ];
  const mouvementsStock = [
    { mouvement_stock_id: "PREP_GERZAT_50", stock_mission_id: "MST_GERZAT",
      journee_id: "J_GERZAT", type_mouvement: "PREPARATION",
      sku_id: "VT_50", format_cl: 50, quantite: 92, statut: "valide" },
    { mouvement_stock_id: "PREP_GERZAT_20", stock_mission_id: "MST_GERZAT",
      journee_id: "J_GERZAT", type_mouvement: "PREPARATION",
      sku_id: "VT_20", format_cl: 20, quantite: 60, statut: "valide" }
  ];
  return { missionsStock, journees, transactions, mouvementsStock };
};

test("2 téléphones : J1, stock disponible depuis mouvements et CA commun retrouvés", async () => {
  const fixture = gerzatSharedFixture();
  const phones = [setup(async () => ({ ok: true })), setup(async () => ({ ok: true }))];

  await Promise.all(phones.map(async (phone) => {
    phone.window.location.search = "";
    const requestedTables = [];
    phone.window.LugdurumAPI.getCoreData = async (tables) => {
      requestedTables.push([...tables]);
      return { tables: fixture };
    };
    phone.window.LugdurumAPI.getCurrentUserId = () => "U_ANTHO";
    await phone.api.loadContext();

    assert.equal(phone.api.state.contextLoaded, true);
    assert.deepEqual(requestedTables[0], ["missionsStock", "journees", "missions"],
      "Les transactions ne doivent pas bloquer la confirmation de la journée");
    // Le CA est intentionnellement lancé après la résolution du contexte,
    // dans une autre promesse (parcours terrain plus rapide).
    await new Promise(setImmediate);

    assert.equal(phone.api.state.journeeActive.mission_id, "MST_GERZAT");
    assert.equal(phone.api.state.journeeActive.journee_id, "J_GERZAT");
    assert.equal(phone.api.state.journeeActive.user_id, "U_ANTHO");
    assert.equal(phone.api.state.sharedStock.total_bouteilles_preparees, 152);
    assert.equal(phone.api.els.stockPreparedTotal.textContent, "152");
    assert.equal(phone.api.els.stockPreparedBreakdown.textContent, "92 × 50 cL · 60 × 20 cL");
    assert.equal(phone.api.state.stockSummary.source, "preparation");
    assert.equal(phone.api.state.daySummary.tickets, 2);
    assert.equal(phone.api.state.daySummary.revenue.toFixed(2), "77.98");
    assert.equal(phone.api.els.dayRevenueTotal.textContent.includes("77"), true);
    assert.equal(phone.store.get("lugdurum_active_stock_mission_id"), "MST_GERZAT");
    assert.equal(phone.store.get("lugdurum_active_journee_id"), "J_GERZAT");
  }));
});

test("CA retardé : J2 est utilisable sans attendre les statistiques", async () => {
  const phone = setup(async () => ({ ok: true }));
  const fixture = gerzatSharedFixture();
  let resolveTransactions;
  const tablesRequested = [];
  phone.window.LugdurumAPI.getCoreData = (tables) => {
    tablesRequested.push([...tables]);
    if (tables.includes("transactions")) {
      return new Promise((resolve) => { resolveTransactions = resolve; });
    }
    return Promise.resolve({ tables: fixture });
  };

  await phone.api.loadContext();
  assert.equal(phone.api.state.contextLoaded, true);
  assert.equal(phone.api.state.journeeActive.journee_id, "J_GERZAT");
  assert.equal(phone.api.state.daySummary.isLoading, true);
  assert.equal(phone.api.state.daySummary.isLoaded, false);
  assert.deepEqual(tablesRequested, [
    ["missionsStock", "journees", "missions"],
    ["transactions"],
    ["mouvementsStock"]
  ]);

  // Les tickets partagés arrivent plus tard, sans cacher le bon contexte.
  resolveTransactions({ tables: { transactions: fixture.transactions } });
  await new Promise(setImmediate);
  assert.equal(phone.api.state.daySummary.tickets, 2);
  assert.equal(phone.api.state.daySummary.revenue.toFixed(2), "77.98");
});

test("Ancien cache J2 : priorité à la journée du jour sur la même mission", () => {
  const phone = setup(async () => ({ ok: true }));
  const fixture = gerzatSharedFixture();
  const result = phone.api.selectSharedSalesContext(
    fixture.missionsStock, fixture.journees,
    { stockMissionId: "MST_GERZAT", journeeId: "J_GERZAT_J2" }
  );
  assert.equal(result.journee.journee_id, "J_GERZAT");
});

test("URL explicite d'un événement : prioritaire sur un cache local obsolète", async () => {
  const phone = setup(async () => ({ ok: true }));
  const fixture = gerzatSharedFixture();
  phone.store.set("lugdurum_preparation_context", JSON.stringify({
    mission_id: "MST_OTHER", stock_mission_id: "MST_OTHER", journee_id: "J_OTHER"
  }));
  phone.window.location.search = "?stock_mission_id=MST_GERZAT&journee_id=J_GERZAT";
  phone.window.LugdurumAPI.getCoreData = async () => ({ tables: fixture });
  await phone.api.loadContext();
  assert.equal(phone.api.state.journeeActive.journee_id, "J_GERZAT");
  assert.equal(phone.api.state.journeeActive.mission_id, "MST_GERZAT");
});

test("URL de l’accueil vers une journée sans stock ne bascule pas vers une autre journée", () => {
  const phone = setup(async () => ({ ok: true }));
  const fixture = gerzatSharedFixture();
  fixture.journees.push({
    journee_id: "J_NO_STOCK", mission_id: "EV_NO_STOCK",
    date: todayIsoLocal(), statut: "prevu"
  });
  const result = phone.api.selectSharedSalesContext(
    fixture.missionsStock, fixture.journees,
    { journeeId: "J_NO_STOCK", explicitUrl: true }
  );
  assert.equal(result, null);
});

test("le cache hors ligne ne remplace pas une journée explicite par celle du jour", () => {
  const phone = setup(async () => ({ ok: true }));
  const fixture = gerzatSharedFixture();
  fixture.journees.push({
    journee_id: "J_NO_STOCK", mission_id: "EV_NO_STOCK",
    date: todayIsoLocal(), statut: "prevu"
  });
  phone.api.state.journeeActive.user_id = "U_JEROME";
  phone.store.set("lugdurum_missions_stock", JSON.stringify(fixture.missionsStock));
  phone.store.set("lugdurum_journees", JSON.stringify(fixture.journees));
  const restored = phone.api.restoreTodayContextFromCache({
    journeeId: "J_NO_STOCK", explicitUrl: true
  });
  assert.equal(restored, false);
  assert.equal(phone.api.state.journeeActive.journee_id, "");
});

test("Plusieurs journées aujourd'hui : aucune mission sélectionnée au hasard", () => {
  const phone = setup(async () => ({ ok: true }));
  const fixture = gerzatSharedFixture();
  fixture.missionsStock.push({ mission_id: "MST_OTHER", statut: "pret" });
  fixture.journees.push({
    journee_id: "J_OTHER", stock_mission_id: "MST_OTHER",
    date: todayIsoLocal(), statut: "pret"
  });
  const result = phone.api.selectSharedSalesContext(
    fixture.missionsStock, fixture.journees, {}
  );
  assert.equal(result, null);
});

test("Une journée annulée ou un stock annulé ne bascule pas vers un autre contexte", () => {
  const phone = setup(async () => ({ ok: true }));
  const fixture = gerzatSharedFixture();
  const forbidden = phone.api.selectSharedSalesContext(
    fixture.missionsStock, fixture.journees,
    { stockMissionId: "MST_OLD", journeeId: "J_OLD", explicitUrl: true }
  );
  assert.equal(forbidden, null);
});

test("vendeur absent : impossible d'enregistrer un ticket par erreur sous Jérôme", async () => {
  const phone = setup(async () => ({ ok: true }));
  phone.api.state.journeeActive.user_id = "";
  await phone.api.saveTicket();
  assert.equal(phone.calls.length, 0);
  assert.match(phone.api.els.saveStatus.textContent, /Choisis d'abord le vendeur/);
  assert.equal(phone.api.state.ticketItems.length, 1);
});

test("vendeurs distincts : l'ID de chaque ticket conserve son auteur propre", async () => {
  const jerome = setup(async () => ({ ok: true }));
  const anthony = setup(async () => ({ ok: true }));
  jerome.api.state.journeeActive.user_id = "U_JEROME";
  anthony.api.state.journeeActive.user_id = "U_ANTHONY";
  await Promise.all([jerome.api.saveTicket(), anthony.api.saveTicket()]);
  assert.equal(jerome.calls[0].transaction.user_id, "U_JEROME");
  assert.equal(anthony.calls[0].transaction.user_id, "U_ANTHONY");
  assert.notEqual(jerome.calls[0].transaction.transaction_id, anthony.calls[0].transaction.transaction_id);
});

test("Ventes de la journée : un seul bouton Fermer, modale accessible au clavier", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "docs", "vente-rapide.html"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "..", "docs", "vente-rapide.css"), "utf8");
  const modal = html.split('id="dayDetailsOverlay"')[1]?.split('id="externalCbOverlay"')[0] || "";
  assert.match(modal, /id="closeDayDetailsBtn"/);
  assert.equal((modal.match(/class="saleDetailsClose"/g) || []).length, 1);
  assert.doesNotMatch(modal, /closeDayDetailsFooterBtn|saleDetailsFooter/);
  assert.doesNotMatch(source, /closeDayDetailsFooterBtn/);
  assert.doesNotMatch(css, /saleDetailsFooter/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /event\.key === "Tab" && els\.closeDayDetailsBtn/);
});

test("CA événement : J1 + J2, deux vendeurs, autre foire sur le même stock", () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.journeeActive.journee_id = "JV_GERZAT_J2";
  app.api.state.journees = [
    { journee_id: "JV_GERZAT_J1", mission_id: "EV_GERZAT", stock_mission_id: "MS_COMMUN", statut: "cloture" },
    { journee_id: "JV_GERZAT_J2", mission_id: "EV_GERZAT", stock_mission_id: "MS_COMMUN", statut: "en_cours" },
    { journee_id: "JV_AUTRE_J1", mission_id: "EV_AUTRE", stock_mission_id: "MS_COMMUN", statut: "en_cours" },
    { journee_id: "JV_ANNULEE", mission_id: "EV_GERZAT", stock_mission_id: "MS_COMMUN", statut: "annule" }
  ];
  const tx = (id, day, amount, user, status = "validee") => ({
    transaction_id: id, journee_id: day, mission_id: "MS_COMMUN", user_id: user,
    total_encaisse_ttc: amount, statut: status, paiement_statut: "PAYE"
  });
  const transactions = [
    tx("T1", "JV_GERZAT_J1", 75.01, "U_ANTHONY"),
    tx("T2", "JV_GERZAT_J2", 29.99, "U_JEROME"),
    tx("T2", "JV_GERZAT_J2", 29.99, "U_JEROME"),
    tx("T3", "JV_AUTRE_J1", 120, "U_ANTHONY"),
    tx("T4", "JV_GERZAT_J2", 8, "U_JEROME", "annulee"),
    tx("T5", "JV_ANNULEE", 12, "U_JEROME")
  ];
  const result = app.api.computeEventSummaryFromTransactions(transactions);
  assert.equal(result.revenue, 105);
  assert.equal(result.tickets, 2);
});

test("CA événement : pas de total trompeur sans journée liée à un événement", () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.journees = [];
  assert.equal(app.api.computeEventSummaryFromTransactions([]).revenue, null);
});

test("SumUp : récupération locale synchrone puis ouverture depuis le même geste utilisateur", () => {
  const app = setup(async () => ({ ok: true }), () => 0, {
    quotaKey: "lugdurum_pending_sumup_ticket", failOnce: true,
    cleanup: { removedBytes: 2000, changedKeys: ["lugdurum_home_data_cache"], removedTransactions: 1, removedLines: 1 }
  });
  app.api.state.paymentMode = "CB";
  const opening = app.api.launchSumupPayment();
  assert.equal(opening, true, "la récupération reste synchrone pendant le clic Safari");
  assert.equal(app.options.immediateRecoveryCalls, 1);
  assert.equal(app.options.cleanupCalls || 0, 0, "aucune lecture réseau ne retarde le lancement SumUp");
  assert.ok(app.store.has("lugdurum_pending_sumup_ticket"));
  const pending = JSON.parse(app.store.get("lugdurum_pending_sumup_ticket"));
  const transactionId = pending.transaction.transaction_id;
  assert.equal(app.window.location.href, pending.sumup_url);
  assert.equal(new URL(app.window.location.href).searchParams.get("foreign-tx-id"), transactionId);
  assert.equal(JSON.parse(app.store.get("lugdurum_pending_sumup_ticket")).transaction.transaction_id, transactionId);
});

test("SumUp : ouverture nominale synchrone après sauvegarde durable", () => {
  const app = setup(async () => ({ ok: true }));
  app.api.state.paymentMode = "CB";
  const result = app.api.launchSumupPayment();
  assert.equal(result, true);
  assert.match(app.window.location.href, /^sumupmerchant:\/\//);
  assert.ok(app.store.has("lugdurum_pending_sumup_ticket"));
});
test("SumUp : récupération locale impossible bloque le lancement sans effacer le panier", () => {
  const app = setup(async () => ({ ok: true }), () => 0, {
    quotaKey: "lugdurum_pending_sumup_ticket", failOnce: false,
    cleanup: { skipped: "writes-uncertain", removedBytes: 0, changedKeys: [] }
  });
  app.api.state.paymentMode = "CB";
  const result = app.api.launchSumupPayment();
  assert.equal(result, false);
  assert.equal(app.window.location.href, "https://example.test/vente-rapide.html");
  assert.equal(app.store.has("lugdurum_pending_sumup_ticket"), false);
  assert.match(app.api.els.saveStatus.textContent, /SumUp n’a pas été ouvert/);
  assert.ok(app.api.state.ticketItems.length > 0, "le panier reste à l'écran lorsque SumUp n'a pas été lancé");
});

test("vente confirmée côté API : un échec de cache secondaire ne garde pas le panier", async () => {
  const app = setup(async () => ({ ok: true }), () => 0, {
    failWriteKeys: ["lugdurum_mouvements_stock", "lugdurum_transactions_backup"]
  });
  const saved = await app.api.saveTicket();
  assert.equal(saved, true);
  assert.equal(app.calls.length, 1);
  assert.equal(app.api.state.ticketItems.length, 0);
  assert.match(app.api.els.saveStatus.textContent, /Ticket enregistré/);
  assert.match(app.api.els.saveStatus.textContent, /cache secondaire non actualisé/);
});

test("réponse serveur partielle : mêmes identifiants conservés jusqu’au bundle complet", async () => {
  const app = setup(async (payload) => {
    if (app.calls.length === 1) return {
      remote_acknowledgement: true,
      remote_transaction_id: payload.transaction.transaction_id,
      remote_lignes_count: 0,
      remote_mouvements_stock_count: 0
    };
    return {
      remote_acknowledgement: true,
      remote_transaction_id: payload.transaction.transaction_id,
      remote_lignes_count: payload.transaction.lignes.length,
      remote_mouvements_stock_count: payload.mouvements_stock.length
    };
  });
  assert.equal(await app.api.saveTicket(), false);
  const firstId = app.calls[0].transaction.transaction_id;
  assert.equal(app.api.state.ticketItems.length, 1);
  assert.equal(JSON.parse(app.store.get("lugdurum_critical_sale_attempt")).transaction.transaction_id, firstId);
  assert.match(app.api.els.saveStatus.textContent, /Réponse serveur incomplète/);
  assert.equal(await app.api.saveTicket(), true);
  assert.equal(app.calls[1].transaction.transaction_id, firstId);
  assert.equal(app.calls[1].mouvements_stock[0].mouvement_stock_id, app.calls[0].mouvements_stock[0].mouvement_stock_id);
  assert.equal(app.api.state.ticketItems.length, 0);
});


test("Catalogue de vente rapide : toujours deux colonnes de parfums", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "..", "docs", "vente-rapide.css"), "utf8"
  );
  const rules = [...css.matchAll(/\.productGrid\s*\{([^}]*)\}/g)];
  assert.equal(rules.length, 1, "Aucune media query ne doit modifier la grille des parfums");
  assert.match(rules[0][1], /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.productBtn\s*\{[^}]*min-width:\s*0;/);
});

test("récap vente compact : libellés courts, cumul et alertes conservés", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "docs", "vente-rapide.html"), "utf8");
  assert.match(html, /class="daySalesHint">Détail<\/small>/);
  assert.match(html, /class="eventRevenueLabel">CA événement<\/span>/);
  const app = setup(async () => ({ ok: true }));
  Object.assign(app.api.state.daySummary, {
    isLoaded: true, isLoading: false, lastError: "", eventRevenue: 830.79, eventTickets: 23
  });
  app.api.renderDaySummary();
  assert.equal(app.api.els.eventRevenueStatus.textContent, "23 tickets · Détail");
  assert.match(app.api.els.eventRevenueTotal.textContent, /830,79/);
  app.api.state.daySummary.lastError = "network";
  app.api.renderDaySummary();
  assert.equal(app.api.els.eventRevenueStatus.textContent, "Réseau indisponible · total non actualisé");
  assert.match(app.api.els.eventRevenueTotal.textContent, /830,79/);
});


test("paiement mixte : la V20 est confirmée, le cache reste utilisable hors ligne et un refus explicite l'invalide", async () => {
  const options = {};
  const app = setup(async () => ({ ok: true }), () => 0, options);
  const key = "lugdurum_mixed_backend_capability_v1";
  let response = { version: "V20_WIX_SITE_SALES_SETTLEMENTS" };
  // Le prédicat réel est testé dans sumup-verification.test.cjs.
  app.window.LugdurumAPI.supportsMixedPayment = (value) => value?.capabilities !== undefined
    ? value.capabilities?.mixed_payment === true : value?.version === "V20_WIX_SITE_SALES_SETTLEMENTS";
  app.window.LugdurumAPI.ping = async () => response;
  assert.equal(await app.api.ensureMixedBackendCapability(), true);
  assert.equal(JSON.parse(app.store.get(key)).version, "V20_WIX_SITE_SALES_SETTLEMENTS");
  assert.equal(JSON.parse(app.store.get(key)).capabilities.mixed_payment, true);
  options.online = false;
  assert.equal(await app.api.ensureMixedBackendCapability(), true);
  options.online = true;
  response = { version: "V99_FUTURE", capabilities: { mixed_payment: true } };
  assert.equal(await app.api.ensureMixedBackendCapability(), true);
  response = { version: "V20_WIX_SITE_SALES_SETTLEMENTS", capabilities: { mixed_payment: false } };
  await assert.rejects(app.api.ensureMixedBackendCapability(), /n’annonce pas/);
  assert.equal(app.store.has(key), false);
  options.online = false;
  await assert.rejects(app.api.ensureMixedBackendCapability(), /bloqué hors ligne/);
});
