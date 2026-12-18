"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");
const path = require("node:path");

// Aucun appel réel à SumUp et aucun secret requis.
const source = fs.readFileSync(
  path.join(__dirname, "..", "apps-script", "10_sumup_verification.gs"), "utf8"
);

const ID = "LUG_1791450000000_123E4567-E89B-12D3-A456-426614174000";
const BASE = {
  foreign_transaction_id: ID,
  merchant_code: "MH000001",
  amount: 34.90,
  currency: "EUR",
  status: "SUCCESSFUL",
  simple_status: "SUCCESSFUL",
  transaction_code: "TEST123"
};

function runSumup({ tx = BASE, httpCode = 200, hasKey = true, params = {}, fetchError = false } = {}) {
  const requests = [];
  const context = {
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(key) {
            if (!hasKey) return "";
            return key === "SUMUP_API_KEY" ? "FAKE_TEST_KEY" : "MH000001";
          }
        };
      }
    },
    UrlFetchApp: {
      fetch(url, opts) {
        requests.push({ url, opts });
        if (fetchError) throw new Error("Timeout test");
        return {
          getResponseCode() { return httpCode; },
          getContentText() { return JSON.stringify(tx); }
        };
      }
    }
  };
  vm.runInNewContext(source, context, { filename: "10_sumup_verification.gs" });
  const response = context.lugdurumGetSumupPaymentStatus({
    foreign_tx_id: ID,
    amount: "34.90",
    currency: "EUR",
    ...params
  });
  return { response, requests };
}

test("paiement réussi, même référence/marchand/montant/devise", () => {
  const { response, requests } = runSumup();
  assert.equal(response.status, "SUCCESSFUL");
  assert.equal(response.verified, true);
  assert.equal(response.foreign_tx_id, ID);
  assert.equal(response.transaction_code, "TEST123");
  assert.equal(requests.length, 1);
  assert.ok(requests[0].url.includes("foreign_transaction_id="));
  assert.equal(requests[0].opts.headers.Authorization, "Bearer FAKE_TEST_KEY");
  assert.equal(requests[0].opts.timeoutSeconds, 6);
  assert.equal(typeof response.timing.apps_script_ms, "number");
  assert.equal(typeof response.timing.sumup_fetch_ms, "number");
  assert.ok(!JSON.stringify(response).includes("FAKE_TEST_KEY"));
});

test("timing interne exposé sans secret et sans faux succès", () => {
  const timeout = runSumup({ fetchError: true });
  assert.equal(timeout.response.verified, false);
  assert.equal(timeout.response.status, "UNAVAILABLE");
  assert.equal(timeout.response.retryable, true);
  assert.equal(timeout.response.timing.apps_script_ms >= 0, true);
  assert.equal(timeout.response.timing.sumup_fetch_ms >= 0, true);
  assert.equal(timeout.requests[0].opts.timeoutSeconds, 6);

  const invalid = runSumup({ params: { foreign_tx_id: "REFERENCE_FAIBLE" } });
  assert.equal(invalid.response.verified, false);
  assert.equal(invalid.response.timing.sumup_fetch_ms, null);
  assert.equal(invalid.requests.length, 0);

  const notFound = runSumup({ httpCode: 404 });
  assert.equal(notFound.response.verified, false);
  assert.equal(notFound.response.status, "NOT_FOUND");
  assert.equal(typeof notFound.response.timing.sumup_fetch_ms, "number");
});

test("transaction non encore disponible", () => {
  const { response } = runSumup({ httpCode: 404 });
  assert.equal(response.status, "NOT_FOUND");
  assert.equal(response.verified, false);
});

test("paiement encore en attente", () => {
  const { response } = runSumup({ tx: { ...BASE, status: "PENDING" } });
  assert.equal(response.status, "PENDING");
  assert.equal(response.verified, false);
});

test("paiement échoué ou annulé ou remboursé", () => {
  for (const status of ["FAILED", "CANCELLED", "REFUNDED"]) {
    const { response } = runSumup({ tx: { ...BASE, status } });
    assert.equal(response.status, status);
    assert.equal(response.verified, false);
  }
});

test("remboursement postérieur au succès", () => {
  const { response } = runSumup({
    tx: { ...BASE, status: "SUCCESSFUL", simple_status: "REFUNDED" }
  });
  assert.equal(response.status, "REFUNDED");
  assert.equal(response.verified, false);
});

test("aucune validation sur incohérence de données", () => {
  const variations = [
    { amount: 35.9 },
    { currency: "USD" },
    { merchant_code: "WRONG" },
    { foreign_transaction_id: "WRONG" }
  ];
  for (const patch of variations) {
    const { response } = runSumup({ tx: { ...BASE, ...patch } });
    assert.equal(response.status, "MISMATCH");
    assert.equal(response.verified, false);
  }
});

test("référence trop faible ou mal formée rejetée avant appel API", () => {
  const { response, requests } = runSumup({
    params: { foreign_tx_id: "LUG_1791450000000_AB1234" }
  });
  assert.equal(response.status, "UNSUPPORTED_ID");
  assert.equal(requests.length, 0);
});

test("absence de clé API => aucune lecture SumUp", () => {
  const { response, requests } = runSumup({ hasKey: false });
  assert.equal(response.status, "NOT_CONFIGURED");
  assert.equal(requests.length, 0);
});

test("montant avec plus de deux décimales rejeté", () => {
  const { response, requests } = runSumup({ params: { amount: "34.901" } });
  assert.equal(response.status, "INVALID_REQUEST");
  assert.equal(requests.length, 0);
});


test("cle SumUp refusee : statut neutre sans donnees sensibles", () => {
  for (const httpCode of [401, 403]) {
    const { response } = runSumup({ httpCode });
    assert.equal(response.status, "NOT_AUTHORIZED");
    assert.equal(response.verified, false);
    assert.equal(response.transaction_code, undefined);
  }
});

test("chargeback et non-collection bloquent la validation", () => {
  for (const simple_status of ["CHARGEBACK", "CHARGE_BACK", "NON_COLLECTION"]) {
    const { response } = runSumup({
      tx: { ...BASE, simple_status }
    });
    assert.equal(response.verified, false);
    assert.equal(response.status, simple_status);
  }
});

test("route HTTP GET : status SumUp au format JSON de Lugdurum", () => {
  const routerSource = fs.readFileSync(
    path.join(__dirname, "..", "apps-script", "01_http_router.js"), "utf8"
  );
  const moduleSource = fs.readFileSync(
    path.join(__dirname, "..", "apps-script", "10_sumup_verification.gs"), "utf8"
  );
  const context = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (name) => name === "SUMUP_API_KEY" ? "FAKE_TEST_KEY" : "MH000001"
      })
    },
    UrlFetchApp: {
      fetch: () => ({
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify(BASE)
      })
    },
    ContentService: {
      MimeType: { JSON: "JSON", JAVASCRIPT: "JAVASCRIPT" },
      createTextOutput(value) {
        return {
          text: value, mime: null,
          setMimeType(type) { this.mime = type; return this; }
        };
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(routerSource, context, { filename: "01_http_router.js" });
  vm.runInContext(moduleSource, context, { filename: "10_sumup_verification.gs" });

  const output = context.doGet({
    parameter: {
      action: "getSumupPaymentStatus",
      foreign_tx_id: ID,
      amount: "34.90",
      currency: "EUR"
    }
  });

  const result = JSON.parse(output.text);
  assert.equal(output.mime, "JSON");
  assert.equal(result.ok, true);
  assert.equal(result.action, "getSumupPaymentStatus");
  assert.equal(result.data.verified, true);
  assert.equal(result.data.status, "SUCCESSFUL");
  assert.equal(result.data.foreign_tx_id, ID);
  assert.equal(result.data.transaction_code, "TEST123");
  assert.ok(!Object.hasOwn(result, "SUMUP_API_KEY"));
  assert.ok(!Object.hasOwn(result.data, "merchant_code"));

  // La couche de lecture PWA emploie JSONP (callback).
  const jsonpOutput = context.doGet({
    parameter: {
      action: "getSumupPaymentStatus",
      foreign_tx_id: ID,
      amount: "34.90",
      currency: "EUR",
      callback: "lugdurumTestCallback"
    }
  });
  assert.equal(jsonpOutput.mime, "JAVASCRIPT");
  assert.ok(jsonpOutput.text.startsWith("lugdurumTestCallback("));
  const jsonp = JSON.parse(jsonpOutput.text.slice("lugdurumTestCallback(".length, -2));
  assert.equal(jsonp.data.verified, true);
});


function createSumupFrontendHarness(verifiedResult, verificationEnabled = true, options = {}) {
  const original = fs.readFileSync(
    path.join(__dirname, "..", "docs", "vente-rapide.js"), "utf8"
  );
  // La production est maintenant en mode verification pour tous.
  // Les essais du parcours manuel conservent une simulation locale OFF.
  const enabled = verificationEnabled
    ? original
    : original.replace("verificationEnabled: true,", "verificationEnabled: false,");
  if (!verificationEnabled) {
    assert.notEqual(enabled, original, "Flag SumUp global attendu absent du frontend");
  } else {
    assert.ok(original.includes("verificationEnabled: true,"), "Verification globale attendue");
  }
  // Neutraliser uniquement le bootstrap : les tests contrôlent le contexte.
  const start = enabled.slice(enabled.lastIndexOf("  handleSumupCallbackParams();"));
  assert.ok(enabled.includes(start), "Demarrage du frontend non reconnu");
  const source = enabled.replace(
    start,
    "  window.__test = { state, els, verifyPendingSumup, confirmSumupSuccess, confirmSumupFailure, buildTransaction, buildForeignTxId, sumupPilotEnabled: SUMUP_CONFIG.verificationEnabled };\n})();"
  );
  const memory = new Map();
  if (options.previouslyEnabled) memory.set("lugdurum_sumup_pilot_enabled", "1");
  const elements = new Map();
  const saved = [];
  const queued = [];
  const timers = [];
  const timerDelays = [];
  const fakeElement = () => ({
    value: "", textContent: "", innerHTML: "", hidden: true, disabled: false,
    dataset: {}, children: [], style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, querySelector() { return null; },
    querySelectorAll() { return []; }
  });
  const document = {
    visibilityState: "visible",
    title: "Test",
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, fakeElement());
      return elements.get(id);
    },
    querySelector: fakeElement,
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  const window = {
    crypto: { randomUUID: () => "123E4567-E89B-12D3-A456-426614174000" },
    location: { href: options.url || "https://example.test/vente-rapide.html" },
    history: { replaceState() {} },
    setTimeout(callback, delay) {
      timers.push(callback);
      timerDelays.push(delay);
      return timers.length;
    },
    clearTimeout() {},
    addEventListener() {},
    LugdurumAPI: {
      async verifySumupPayment() {
        if (options.verificationSequence) {
          const next = options.verificationSequence.shift();
          if (next instanceof Error) throw next;
          return next || verifiedResult;
        }
        return options.verifyPromise || verifiedResult;
      },
      async saveVenteRapideBundle(payload) {
        saved.push(payload);
        if (options.manualSavePromise) return options.manualSavePromise;
        if (options.manualSaveError) throw new Error("Écriture incertaine");
        return { ok: true };
      },
      queueSumupSale(payload) {
        if (options.queueError) throw new Error(options.queueError);
        queued.push(payload);
        return { queued: true, pending_count: 1 };
      },
      async getTransactions() { return []; },
      getPendingWritesCount() { return 0; }
    }
  };
  const localStorage = {
    getItem(key) { return memory.get(key) || null; },
    setItem(key, value) { if (key === options.cacheFailureKey) throw new Error("Cache failure"); memory.set(key, String(value)); },
    removeItem(key) { memory.delete(key); }
  };
  vm.runInNewContext(source, {
    window, document, localStorage, navigator: { onLine: true },
    URL, URLSearchParams, console
  }, { filename: "vente-rapide.js" });
  const app = window.__test;
  app.state.journeeActive = {
    mission_id: "MS_TEST", stock_mission_id: "MS_TEST", event_id: "EV_TEST",
    journee_id: "JV_TEST", user_id: "U_TEST"
  };
  app.state.ticketItems = [{
    item_id: "1", type: "bottle", sku_id: "S", parfum_code: "P",
    parfum_nom: "TEST", format_cl: 50, quantite: 1,
    prix_unitaire_ttc: 34.90, prix_unitaire_ht: 34.90
  }];
  app.state.paymentMode = "CB";
  app.els.amountPaidInput.value = "34.90";
  const transaction = app.buildTransaction({
    provider: "SUMUP",
    paymentStatus: "SUMUP_LANCE",
    status: "paiement_en_attente",
    foreignTxId: ID
  });
  memory.set("lugdurum_pending_sumup_ticket", JSON.stringify({
    foreign_tx_id: ID,
    sumup_url: "sumupmerchant://pay/1.0",
    transaction
  }));
  return { app, memory, saved, queued, timers, timerDelays, elements };
}

test("PWA pilote : paiement API SUCCESSFUL => un ticket valide et panier vide", async () => {
  const h = createSumupFrontendHarness({
    verified: true,
    status: "SUCCESSFUL",
    foreign_tx_id: ID,
    transaction_code: "TEST123"
  });
  await h.app.verifyPendingSumup();
  assert.equal(h.queued.length, 1);
  assert.equal(h.queued[0].transaction.statut, "validee");
  assert.equal(h.queued[0].transaction.paiement_statut, "PAYE");
  assert.equal(h.queued[0].transaction.transaction_id, ID);
  assert.equal(h.app.state.ticketItems.length, 0);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), false);
});

test("PWA pilote : MISMATCH ne doit jamais enregistrer la vente", async () => {
  const h = createSumupFrontendHarness({ verified: false, status: "MISMATCH" });
  await h.app.verifyPendingSumup();
  assert.equal(h.saved.length, 0);
  assert.equal(h.app.state.ticketItems.length, 1);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), true);
});

test("PWA pilote : NOT_FOUND ne valide rien et planifie une nouvelle lecture", async () => {
  const h = createSumupFrontendHarness({
    verified: false, status: "NOT_FOUND", retryable: true
  });
  await h.app.verifyPendingSumup();
  assert.equal(h.saved.length, 0);
  assert.ok(h.timers.length > 0);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), true);
});

test("PWA pilote desactivee : le Payment Switch conserve les references courtes actuelles", () => {
  const inactive = createSumupFrontendHarness({}, false);
  const ref = inactive.app.buildForeignTxId();
  assert.match(ref, /^LUG_[0-9]{13}_[A-Z0-9]{6}$/);
  assert.ok(!ref.includes("123E4567-E89B-12D3-A456-426614174000"));
});

test("PWA pilote activee : reference UUID pour la verification API", () => {
  const active = createSumupFrontendHarness({});
  const ref = active.app.buildForeignTxId();
  assert.match(ref, /^LUG_[0-9]{13}_[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/);
});


test("production : verification SumUp identique et activee sur deux vendeurs", () => {
  const vendeurA = createSumupFrontendHarness({}, true);
  const vendeurB = createSumupFrontendHarness({}, true);
  assert.equal(vendeurA.app.sumupPilotEnabled, true);
  assert.equal(vendeurB.app.sumupPilotEnabled, true);
  assert.match(vendeurA.app.buildForeignTxId(), /^LUG_[0-9]{13}_[0-9A-F]{8}-/);
  assert.match(vendeurB.app.buildForeignTxId(), /^LUG_[0-9]{13}_[0-9A-F]{8}-/);
});

test("production : anciens liens et stockage pilote ne peuvent desactiver l'API", () => {
  const h = createSumupFrontendHarness({}, true, {
    previouslyEnabled: true,
    url: "https://example.test/vente-rapide.html?sumup_pilot=0"
  });
  assert.equal(h.app.sumupPilotEnabled, true);
  assert.match(h.app.buildForeignTxId(), /^LUG_[0-9]{13}_[0-9A-F]{8}-/);
});

test("secours : parcours manuel conserve des references courtes en mode OFF simule", () => {
  const h = createSumupFrontendHarness({}, false);
  assert.match(h.app.buildForeignTxId(), /^LUG_[0-9]{13}_[A-Z0-9]{6}$/);
});

test("PWA rapide : SumUp confirmé => ticket en file sans attendre Sheets", async () => {
  const h = createSumupFrontendHarness({
    verified: true,
    status: "SUCCESSFUL",
    foreign_tx_id: ID,
    transaction_code: "TEST123"
  }, true, { fastQueue: true });

  await h.app.verifyPendingSumup();
  assert.equal(h.queued.length, 1);
  assert.equal(h.saved.length, 0, "Aucun POST direct dans le chemin critique");
  assert.equal(h.queued[0].transaction.transaction_id, ID);
  assert.equal(h.queued[0].transaction.statut, "validee");
  assert.equal(h.queued[0].mouvements_stock.length, 1);
  assert.equal(h.app.state.ticketItems.length, 0);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), false);
  assert.equal(h.app.state.lastQueuedSumupId, ID);
});

test("PWA rapide : MISMATCH SumUp ne met jamais de ticket payé en file", async () => {
  const h = createSumupFrontendHarness(
    { verified: false, status: "MISMATCH" }, true, { fastQueue: true }
  );
  await h.app.verifyPendingSumup();
  assert.equal(h.queued.length, 0);
  assert.equal(h.saved.length, 0);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), true);
});

test("UI API : coche verte, résultat SumUp séparé de Sheets", async () => {
  const h = createSumupFrontendHarness({
    verified: true, status: "SUCCESSFUL", foreign_tx_id: ID, transaction_code: "TEST123"
  }, true, { fastQueue: true });
  await h.app.verifyPendingSumup();
  assert.equal(h.app.els.sumupConfirmOverlay.hidden, false);
  assert.equal(h.app.els.sumupSuccessHero.hidden, false);
  assert.equal(h.app.els.sumupPendingActions.hidden, true);
  assert.equal(h.app.els.sumupSuccessActions.hidden, false);
  assert.equal(h.app.els.sumupConfirmTitle.textContent, "PAIEMENT VALIDÉ !");
  assert.match(h.app.els.sumupConfirmText.textContent, /Paiement vérifié par SumUp/);
  assert.match(h.app.els.sumupConfirmText.textContent, /Google Sheets/);
});

test("UI manuelle : sans affirmer vérification par API", async () => {
  const h = createSumupFrontendHarness({ verified: false, status: "NOT_FOUND" }, true, { fastQueue: true });
  await h.app.confirmSumupSuccess();
  assert.equal(h.saved.length, 0);
  assert.equal(h.queued.length, 1);
  assert.equal(h.app.els.sumupConfirmTitle.textContent, "Paiement confirmé");
  assert.match(h.app.els.sumupConfirmText.textContent, /confirmé manuellement/);
  assert.ok(!h.app.els.sumupConfirmText.textContent.includes("vérifié par SumUp"));
});

test("MISMATCH API : la confirmation manuelle est interdite", async () => {
  const h = createSumupFrontendHarness({ verified: false, status: "MISMATCH" }, true, { fastQueue: true });
  await h.app.verifyPendingSumup();
  assert.equal(h.app.els.sumupConfirmSuccessBtn.disabled, true);
  await h.app.confirmSumupSuccess();
  assert.equal(h.saved.length, 0);
  assert.equal(h.queued.length, 0);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), true);
});

test("Concurrence : confirmation manuelle puis réponse API tardive => un seul ticket", async () => {
  let finishVerification;
  const verifyPromise = new Promise(resolve => { finishVerification = resolve; });
  const h = createSumupFrontendHarness({}, true, { verifyPromise });
  const verification = h.app.verifyPendingSumup();
  await h.app.confirmSumupSuccess();
  assert.equal(h.queued.length, 1);
  assert.equal(h.saved.length, 0, "Aucun POST réseau dans le parcours manuel");
  finishVerification({ verified: true, status: "SUCCESSFUL", foreign_tx_id: ID, transaction_code: "TEST123" });
  await verification;
  assert.equal(h.queued.length, 1);
  assert.equal(h.app.state.ticketItems.length, 0);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), false);
});

test("Erreur de stockage local : conserver le ticket SumUp pour réessayer", async () => {
  const h = createSumupFrontendHarness({}, true, { queueError: "Quota de stockage atteint" });
  await h.app.confirmSumupSuccess();
  assert.equal(h.queued.length, 0);
  assert.equal(h.saved.length, 0);
  assert.equal(h.app.state.saveInProgress, false);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), true);
  assert.equal(h.app.els.sumupConfirmOverlay.hidden, false);
  assert.match(h.app.els.sumupConfirmText.textContent, /Quota de stockage atteint/);
  assert.equal(h.app.state.ticketItems.length, 1);
});

test("Confirmation manuelle : même bundle transaction/lignes/stock, sans POST", async () => {
  const h = createSumupFrontendHarness({ verified: false, status: "NOT_FOUND" });
  await h.app.confirmSumupSuccess();
  assert.equal(h.queued.length, 1);
  assert.equal(h.saved.length, 0);
  assert.equal(h.queued[0].transaction.paiement_statut, "PAYE");
  assert.equal(h.queued[0].transaction.lignes.length, 1);
  assert.equal(h.queued[0].mouvements_stock.length, 1);
  assert.equal(h.queued[0].mouvements_stock[0].transaction_id, ID);
  assert.equal(h.app.state.lastQueuedSumupId, ID);
});

test("Performance SumUp : NOT_FOUND déclenche un nouveau contrôle en 600 ms", async () => {
  const h = createSumupFrontendHarness({ verified: false, status: "NOT_FOUND", retryable: true });
  await h.app.verifyPendingSumup();
  assert.ok(h.timerDelays.includes(600), "Délai de relance trop long");
  assert.match(h.app.els.sumupConfirmText.textContent, /Transaction encore absente de l'API SumUp/);
  assert.match(h.app.els.sumupConfirmText.textContent, /tentative 1\/5/);
});

test("Performance SumUp : erreur réseau tente de nouveau après 900 ms, sans valider le ticket", async () => {
  const h = createSumupFrontendHarness({}, true, {
    verificationSequence: [new Error("JSONP temporairement indisponible")]
  });
  await h.app.verifyPendingSumup();
  assert.ok(h.timerDelays.includes(900), "Délai de secours imprévu");
  assert.equal(h.saved.length, 0);
  assert.equal(h.queued.length, 0);
  assert.match(h.app.els.sumupConfirmText.textContent, /Vérification SumUp momentanément indisponible/);
});

test("Performance SumUp : première lecture NOT_FOUND, seconde SUCCESSFUL = une seule vente", async () => {
  const h = createSumupFrontendHarness({}, true, {
    fastQueue: true,
    verificationSequence: [
      { verified: false, status: "NOT_FOUND", retryable: true },
      { verified: true, status: "SUCCESSFUL", foreign_tx_id: ID, transaction_code: "TEST123" }
    ]
  });
  await h.app.verifyPendingSumup();
  assert.equal(h.queued.length, 0);
  assert.equal(h.timerDelays[0], 600);
  h.timers[0]();
  // La lecture lancée par le timer est asynchrone.
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.equal(h.queued.length, 1);
  assert.equal(h.saved.length, 0);
  assert.equal(h.app.els.sumupConfirmTitle.textContent, "PAIEMENT VALIDÉ !");
});

 
// Tester le VRAI module LugdurumAPI, pas uniquement son mock frontend.
// Pas de fetch vers Apps Script : toute la sauvegarde doit être synchrone
// et immédiatement lisible depuis la file locale.
function createApiQueueHarness({ storageFails = false, silentFailure = false, cleanupRecovery = false, online = false,
  v3Config = null, v3Auth = null, v3Fetch = null } = {}) {
  const apiSource = fs.readFileSync(
    path.join(__dirname, "..", "docs", "lugdurum-api.js"), "utf8"
  );
  const memory = new Map();
  const storage = { failing: storageFails, silentFailure };
  const recovery = { calls: 0, reserveCalls: 0 };
  const localStorage = {
    get length() { return memory.size; },
    key(index) { return [...memory.keys()][index] ?? null; },
    getItem(key) { return memory.get(key) || null; },
    setItem(key, value) {
      if (key === "lugdurum_pending_writes" && storage.failing) {
        const error = new Error("QuotaExceededError");
        error.name = "QuotaExceededError";
        throw error;
      }
      if (key === "lugdurum_pending_writes" && storage.silentFailure) return;
      memory.set(key, String(value));
    },
    removeItem(key) { memory.delete(key); }
  };
  let networkCalls = 0;
  const window = {
    addEventListener() {}, dispatchEvent() {},
    setTimeout() { return 1; }, clearTimeout() {},
    LugdurumV3Config: v3Config || undefined,
    LugdurumV3Auth: v3Auth || undefined,
    LugdurumSalesCacheCleanup: cleanupRecovery ? {
      async run() {
        recovery.calls += 1;
        storage.failing = false;
        return { removedBytes: 4096, removedTransactions: 2, removedLines: 3 };
      },
      ensureReserve() { recovery.reserveCalls += 1; return true; },
      reportStorageFailure() {}
    } : undefined
  };
  const document = {
    body: null,
    addEventListener() {}
  };
  class CustomEvent {
    constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
  }
  vm.runInNewContext(apiSource, {
    window, document, localStorage, navigator: { onLine: online },
    CustomEvent, console, URL, URLSearchParams,
    fetch(...args) {
      networkCalls++;
      if (v3Fetch) return v3Fetch(...args);
      throw new Error("Réseau interdit dans la caisse");
    }
  }, { filename: "lugdurum-api.js" });

  const makeBundle = (id = ID, amount = 34.90) => ({
    transaction: {
      transaction_id: id,
      sumup_foreign_tx_id: id,
      paiement_provider: "SUMUP",
      mode_paiement: "CB",
      statut: "validee",
      paiement_statut: "PAYE",
      total_encaisse_ttc: amount,
      lignes: [{ ligne_id: id + "_L01", sku_id: "P_50", quantite: 1 }]
    },
    mouvements_stock: [{
      mouvement_stock_id: "MVT_" + id + "_L01_VENTE",
      transaction_id: id, quantite: 1
    }]
  });
  return { api: window.LugdurumAPI, makeBundle, memory, storage, recovery,
    get networkCalls() { return networkCalls; } };
}

test("LugdurumAPI : getCoreData V3 est opt-in, authentifié et conserve le contrat des clés V2", async () => {
  let request;
  const h = createApiQueueHarness({
    v3Config: {
      environment: "development",
      apiBaseUrl: "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev"
    },
    v3Auth: { async getAccessToken() { return "synthetic-v3-token"; } },
    async v3Fetch(url, options) {
      request = { url: new URL(url), options };
      return new Response(JSON.stringify({
        ok: true, api_mode: "getCoreData", catalogue: [{ sku_id: "FIXTURE_SKU" }],
        offresVente: [], pagination: { catalogue: { limit: 25, has_more: false, next_cursor: null } }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });

  const result = await h.api.getCoreData(["catalogue", "offres_vente"], {
    backend: "v3", limit: 25, cursor: { catalogue: "FIXTURE_SKU_0" }
  });
  assert.equal(request.url.pathname, "/api/v3/core-data");
  assert.equal(request.url.searchParams.get("tables"), "catalogue,offresVente");
  assert.equal(request.url.searchParams.get("limit"), "25");
  assert.deepEqual(JSON.parse(request.url.searchParams.get("cursor")), { catalogue: "FIXTURE_SKU_0" });
  assert.equal(request.options.credentials, "omit");
  assert.equal(request.options.cache, "no-store");
  assert.equal(request.options.headers.Authorization, "Bearer synthetic-v3-token");
  assert.equal(result.catalogue[0].sku_id, "FIXTURE_SKU");
  assert.equal(result.api_mode, "getCoreData");
});

test("LugdurumAPI : transport V3 refuse une origine non développement ou sans identité", async () => {
  const invalidOrigin = createApiQueueHarness({
    v3Config: { environment: "production", apiBaseUrl: "https://api.example.com" },
    v3Auth: { async getAccessToken() { return "token"; } }
  });
  await assert.rejects(invalidOrigin.api.getCoreDataV3(["catalogue"]), /développement/);
  assert.equal(invalidOrigin.networkCalls, 0);

  const noIdentity = createApiQueueHarness({
    v3Config: {
      environment: "development",
      apiBaseUrl: "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev"
    }
  });
  await assert.rejects(noIdentity.api.getCoreData(["catalogue"], { backend: "v3" }), /fournisseur de jeton/);
  assert.equal(noIdentity.networkCalls, 0);
});

test("LugdurumAPI : paiement SumUp stocké durablement sans POST, avec lignes et sortie", () => {
  const h = createApiQueueHarness();
  const result = h.api.queueSumupSale(h.makeBundle());
  assert.equal(result.queued, true);
  assert.equal(h.networkCalls, 0);
  const writes = JSON.parse(h.memory.get("lugdurum_pending_writes"));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].action, "saveVenteRapideBundle");
  assert.equal(writes[0].payload.transaction.lignes.length, 1);
  assert.equal(writes[0].payload.mouvements_stock.length, 1);
  assert.equal(writes[0].payload.transaction.transaction_id, ID);
});

test("LugdurumAPI : retry du même paiement n'ajoute pas une seconde vente", () => {
  const h = createApiQueueHarness();
  h.api.queueSumupSale(h.makeBundle());
  const replay = h.api.queueSumupSale(h.makeBundle());
  assert.equal(replay.already_queued, true);
  assert.equal(h.api.getPendingWritesCount(), 1);
  assert.equal(h.networkCalls, 0);
  const otherId = "LUG_1791450000001_123E4567-E89B-12D3-A456-426614174001";
  h.api.queueSumupSale(h.makeBundle(otherId));
  assert.equal(h.api.getPendingWritesCount(), 2, "Autre vendeur : ticket distinct");
  assert.throws(() => h.api.queueSumupSale(h.makeBundle(ID, 99)), /incohérent/);
});

test("LugdurumAPI : paiement mixte garde un seul transaction_id et un seul bundle stock idempotent", () => {
  const h = createApiQueueHarness();
  const bundle = h.makeBundle("TX_MIXTE_STABLE", 31.99);
  bundle.transaction.mode_paiement = "MIXTE";
  bundle.transaction.sumup_foreign_tx_id = "LUG_CB_ATTEMPT_2";
  bundle.transaction.montant_esp = 20;
  bundle.transaction.montant_cb = 11.99;
  bundle.transaction.montant_chq = 0;
  const result = h.api.queueSumupSale(bundle);
  const replay = h.api.queueSumupSale(bundle);
  assert.equal(result.queued, true);
  assert.equal(replay.already_queued, true);
  assert.equal(h.api.getPendingWritesCount(), 1);
  assert.equal(h.networkCalls, 0);
  const writes = JSON.parse(h.memory.get("lugdurum_pending_writes"));
  assert.equal(writes[0].payload.transaction.transaction_id, "TX_MIXTE_STABLE");
  assert.equal(writes[0].payload.transaction.sumup_foreign_tx_id, "LUG_CB_ATTEMPT_2");
  assert.equal(writes[0].payload.transaction.lignes.length, 1);
  assert.equal(writes[0].payload.mouvements_stock.length, 1);
});

test("LugdurumAPI : refus si paiement non validé ou référence différente", () => {
  const h = createApiQueueHarness();
  const pending = h.makeBundle();
  pending.transaction.paiement_statut = "SUMUP_LANCE";
  assert.throws(() => h.api.queueSumupSale(pending), /invalide/);
  const mismatch = h.makeBundle();
  mismatch.transaction.sumup_foreign_tx_id = "INCONNUE";
  assert.throws(() => h.api.queueSumupSale(mismatch), /invalide/);
  assert.equal(h.api.getPendingWritesCount(), 0);
});

test("LugdurumAPI : localStorage plein ne fait jamais semblant de sauvegarder", () => {
  const h = createApiQueueHarness({ storageFails: true });
  assert.throws(() => h.api.queueSumupSale(h.makeBundle()), /Sauvegarde locale impossible/);
  assert.equal(h.api.getPendingWritesCount(), 0);
  h.storage.failing = false;
  assert.equal(h.api.queueSumupSale(h.makeBundle()).queued, true);
  assert.equal(h.api.getPendingWritesCount(), 1);
});

test("LugdurumAPI : quota de la file déclenche nettoyage ciblé puis une seule sauvegarde durable", async () => {
  const h = createApiQueueHarness({ storageFails: true, cleanupRecovery: true, online: true });
  const result = await h.api.queueSumupSale(h.makeBundle());
  assert.equal(h.recovery.calls, 1);
  assert.equal(result.queued, true);
  assert.equal(h.api.getPendingWritesCount(), 1);
  const queued = JSON.parse(h.memory.get("lugdurum_pending_writes"));
  assert.equal(queued[0].payload.transaction.transaction_id, ID);
  assert.equal(queued[0].payload.transaction.lignes[0].ligne_id, `${ID}_L01`);
  assert.equal(queued[0].payload.mouvements_stock[0].transaction_id, ID);
  assert.equal(h.recovery.reserveCalls, 1, "la réserve est reconstituée après la sauvegarde critique si possible");
});

test("LugdurumAPI : un stockage silencieusement défaillant ne valide jamais la file", () => {
  const h = createApiQueueHarness({ silentFailure: true });
  assert.throws(() => h.api.queueSumupSale(h.makeBundle()), /Sauvegarde locale impossible/);
  assert.equal(h.api.getPendingWritesCount(), 0);
  assert.equal(h.networkCalls, 0);
});

test("LugdurumAPI : une vente ou un frais hors ligne échoue clairement sans stockage", async () => {
  const h = createApiQueueHarness({ storageFails: true });
  await assert.rejects(h.api.saveVenteRapideBundle(h.makeBundle()), /Sauvegarde locale impossible/);
  await assert.rejects(h.api.saveFrais({ frais_id: "FRAIS_TEST", montant_ttc: 12 }), /Sauvegarde locale impossible/);
  assert.equal(h.api.getPendingWritesCount(), 0);
  assert.equal(h.networkCalls, 0);
});

test("Diagnostic : mesure sans lire les données sensibles ni effacer la file", () => {
  const h = createApiQueueHarness();
  h.api.queueSumupSale(h.makeBundle());
  h.memory.set("other_application_cache", "abc".repeat(200));
  const before = h.memory.get("lugdurum_pending_writes");
  const info = h.api.getLocalStorageDiagnostics();
  assert.equal(info.available, true);
  assert.ok(info.estimated_origin_bytes > info.estimated_lugdurum_bytes);
  assert.ok(info.largest_lugdurum_keys.some((row) => row.key === "lugdurum_pending_writes"));
  assert.ok(!JSON.stringify(info).includes(ID), "Un diagnostic ne doit pas révéler les ventes.");
  assert.equal(h.memory.get("lugdurum_pending_writes"), before);
});

test("iOS: stock cache failure cannot keep a verified paid ticket open", async () => {
  const h = createSumupFrontendHarness(
    { verified: true, status: "SUCCESSFUL", foreign_tx_id: ID },
    true,
    { cacheFailureKey: "lugdurum_mouvements_stock" }
  );
  await h.app.verifyPendingSumup();
  assert.equal(h.queued.length, 1);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), false);
  assert.equal(h.app.state.ticketItems.length, 0);
  assert.equal(h.app.state.saveInProgress, false);
});

test("iOS: transaction cache failure cannot keep a verified paid ticket open", async () => {
  const h = createSumupFrontendHarness(
    { verified: true, status: "SUCCESSFUL", foreign_tx_id: ID },
    true,
    { cacheFailureKey: "lugdurum_transactions_backup" }
  );
  await h.app.verifyPendingSumup();
  assert.equal(h.queued.length, 1);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), false);
  assert.equal(h.app.state.ticketItems.length, 0);
  assert.equal(h.app.state.saveInProgress, false);
});

test("iOS: manual SumUp confirmation also survives backup cache failure", async () => {
  const h = createSumupFrontendHarness(
    { verified: false, status: "NOT_FOUND" },
    true,
    { cacheFailureKey: "lugdurum_transactions_backup" }
  );
  await h.app.confirmSumupSuccess();
  assert.equal(h.queued.length, 1);
  assert.equal(h.memory.has("lugdurum_pending_sumup_ticket"), false);
  assert.equal(h.app.state.ticketItems.length, 0);
  assert.equal(h.app.state.saveInProgress, false);
});


// Diagnostic privé SumUp : ne jamais le rendre accessible via GET/JSONP.
function runPrivateSumupDiagnostic({ withoutForeign = false, missingConfig = false, notFoundByForeign = false } = {}) {
  const requests = [];
  const logged = [];
  const source = fs.readFileSync(
    path.join(__dirname, "..", "apps-script", "10_sumup_verification.gs"), "utf8"
  );
  const fakeCode = "TABCDE12345";
  const fakeProps = {
    SUMUP_DIAG_TRANSACTION_CODE: fakeCode,
    SUMUP_DIAG_FOREIGN_ID: ID,
    SUMUP_DIAG_EXPECTED_AMOUNT: "33.99",
    SUMUP_API_KEY: "FAKE_TEST_KEY",
    SUMUP_MERCHANT_CODE: "MH000001"
  };
  if (missingConfig) delete fakeProps.SUMUP_DIAG_TRANSACTION_CODE;
  const context = {
    PropertiesService: {
      getScriptProperties() {
        return { getProperty(key) { return fakeProps[key] || ""; } };
      }
    },
    Logger: { log(line) { logged.push(line); } },
    UrlFetchApp: {
      fetch(url, options) {
        requests.push({ url, options });
        const isForeignLookup = url.includes("foreign_transaction_id=");
        const statusCode = isForeignLookup && notFoundByForeign ? 404 : 200;
        return {
          getResponseCode() { return statusCode; },
          getContentText() {
            return JSON.stringify({
              transaction_code: fakeCode,
              foreign_transaction_id: withoutForeign ? "" : ID,
              merchant_code: "MH000001",
              amount: 33.99,
              currency: "EUR",
              status: "SUCCESSFUL",
              simple_status: "SUCCESSFUL",
              card: { last_4_digits: "9999" }
            });
          }
        };
      }
    }
  };
  vm.runInNewContext(source, context, { filename: "10_sumup_verification.gs" });
  const run = () => context.lugdurumDiagnoseSumupCorrelation();
  return { run, requests, logged, fakeCode };
}

test("diagnostic prive SumUp : deux lectures seulement, sans secrets ni carte dans les journaux", () => {
  const h = runPrivateSumupDiagnostic();
  const result = h.run();
  assert.equal(h.requests.length, 2);
  assert.match(h.requests[0].url, /transaction_code=TABCDE12345/);
  assert.match(h.requests[1].url, /foreign_transaction_id=LUG_/);
  assert.equal(result.by_transaction_code.found, true);
  assert.equal(result.by_transaction_code.foreign_id_matches, true);
  assert.equal(result.by_foreign_transaction_id.found, true);
  assert.equal(result.by_foreign_transaction_id.code_matches, true);
  assert.equal(result.by_transaction_code.amount_matches, true);
  assert.equal(result.by_transaction_code.merchant_matches, true);
  assert.equal(result.by_transaction_code.currency_matches, true);
  assert.equal(result.by_transaction_code.status, "SUCCESSFUL");
  assert.ok(h.requests.every(r => r.options.method === "get"));
  assert.ok(h.requests.every(r => r.options.timeoutSeconds === 6));
  const log = JSON.stringify(h.logged);
  assert.ok(!log.includes("FAKE_TEST_KEY"));
  assert.ok(!log.includes("MH000001"));
  assert.ok(!log.includes("9999"));
  assert.ok(!log.includes(ID));
  assert.ok(!log.includes(h.fakeCode));
});

test("diagnostic prive SumUp : distinguer paiement retrouve sans reference externe", () => {
  const h = runPrivateSumupDiagnostic({ withoutForeign: true, notFoundByForeign: true });
  const result = h.run();
  assert.equal(result.by_transaction_code.found, true);
  assert.equal(result.by_transaction_code.foreign_id_present, false);
  assert.equal(result.by_transaction_code.foreign_id_matches, false);
  assert.equal(result.by_foreign_transaction_id.http_status, 404);
});

test("diagnostic prive SumUp : aucune requete avec configuration absente", () => {
  const h = runPrivateSumupDiagnostic({ missingConfig: true });
  assert.throws(() => h.run(), /Paramètres du diagnostic SumUp/);
  assert.equal(h.requests.length, 0);
});

test("diagnostic SumUp : aucune route HTTP publique ajoutée pour le code natif", () => {
  const router = fs.readFileSync(
    path.join(__dirname, "..", "apps-script", "01_http_router.js"), "utf8"
  );
  assert.ok(!router.includes("lugdurumDiagnoseSumupCorrelation"));
});


test("LugdurumAPI : capacité mixte explicite, versions historiques auditées et refus par défaut", () => {
  const { api } = createApiQueueHarness();
  for (const version of ["V18_MIXED_PAYMENT_CAPABILITY", "V19_WIX_SITE_SALES", "V20_WIX_SITE_SALES_SETTLEMENTS"]) {
    assert.equal(api.supportsMixedPayment({ version }), true, version);
    assert.equal(api.supportsMixedPayment({ version, capabilities: { mixed_payment: false } }), false, version);
  }
  assert.equal(api.supportsMixedPayment({ version: "V99_FUTURE", capabilities: { mixed_payment: true } }), true);
  assert.equal(api.supportsMixedPayment({ version: "V99_FUTURE" }), false);
  assert.equal(api.supportsMixedPayment({ version: "V17_HOME_EVENT_SELECTOR_FIX_NAMES" }), false);
  assert.equal(api.supportsMixedPayment({ version: "V20_WIX_SITE_SALES_SETTLEMENTS", capabilities: {} }), false);
  assert.equal(api.supportsMixedPayment({ capabilities: { mixed_payment: "true" } }), false);
  assert.equal(api.supportsMixedPayment({ capabilities: null }), false);
  assert.equal(api.supportsMixedPayment(null), false);
});
