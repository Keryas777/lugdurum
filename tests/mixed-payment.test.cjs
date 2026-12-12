const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const context = { window: {} };
vm.runInNewContext(fs.readFileSync("docs/lugdurum-payment.js", "utf8"), context);
const payment = context.window.LugdurumPayment;

test("répartition mixte calcule les quatre combinaisons en centimes", () => {
  assert.deepEqual({ ...payment.validateSplit(3199, 2000, 0) }, { valid: true, cbCents: 1199, remainingCents: 0, methods: 2 });
  assert.deepEqual({ ...payment.validateSplit(3199, 2000, 1199) }, { valid: true, cbCents: 0, remainingCents: 0, methods: 2 });
  assert.deepEqual({ ...payment.validateSplit(3199, 0, 1200) }, { valid: true, cbCents: 1999, remainingCents: 0, methods: 2 });
  assert.deepEqual({ ...payment.validateSplit(3199, 1000, 500) }, { valid: true, cbCents: 1699, remainingCents: 0, methods: 3 });
});

test("répartition incomplète, négative, dépassée ou à un seul moyen refusée", () => {
  assert.equal(payment.validateSplit(3199, 1000, 1000).valid, true); // complément CB calculé
  assert.equal(payment.validateSplit(3199, 3199, 0).valid, false);
  assert.equal(payment.validateSplit(3199, 3200, 0).valid, false);
  assert.equal(payment.validateSplit(3199, -1, 0).valid, false);
  assert.equal(payment.validateSplit(3199, 1000.5, 0).valid, false);
});

test("ventilation réelle mixte et compatibilité des anciennes transactions", () => {
  const mixed = { mode_paiement: "MIXTE", total_encaisse_ttc: 31.99, montant_esp: 20, montant_cb: 11.99, montant_chq: 0 };
  assert.equal(payment.getAmountFor(mixed, "ESP"), 20);
  assert.equal(payment.getAmountFor(mixed, "CB"), 11.99);
  assert.equal(payment.getBreakdown(mixed).ESP + payment.getBreakdown(mixed).CB + payment.getBreakdown(mixed).CHQ, payment.toCents(mixed.total_encaisse_ttc));
  assert.equal(payment.getAmountFor({ mode_paiement: "ESP", total_encaisse_ttc: 12.34 }, "ESP"), 12.34);
  assert.equal(payment.getAmountFor({ mode_paiement: "CHQ", total_encaisse_ttc: 12.34 }, "CHQ"), 12.34);
  assert.equal(payment.getAmountFor({ mode_paiement: "CB", total_encaisse_ttc: 12.34 }, "CB"), 12.34);
});

test("un paiement partiel est détecté et ne correspond pas au total attendu", () => {
  assert.equal(payment.isPartial({ mode_paiement: "MIXTE", paiement_statut: "PARTIELLEMENT_PAYE", total_encaisse_ttc: 31.99, montant_esp: 20, montant_cb: 0, montant_chq: 0 }), true);
});

test("Apps Script normalise les colonnes de ventilation et bloque le stock avant paiement complet", () => {
  const normalizers = { console };
  vm.runInNewContext(fs.readFileSync("apps-script/08_normalizers.js", "utf8"), normalizers);
  const row = normalizers.normalizeTransactionRow({
    transaction_id: "TX_MIXTE", mode_paiement: "MIXTE", montant_esp: 20,
    montant_cb: 11.99, montant_chq: 0, paiement_repartition_prevue_json: "{\"especes\":20,\"cb\":11.99,\"cheque\":0}"
  }, 0);
  assert.equal(row.mode_paiement, "MIXTE");
  assert.equal(row.montant_esp, 20);
  assert.equal(row.montant_cb, 11.99);
  assert.equal(row.montant_chq, 0);
  const writer = { console };
  vm.runInNewContext(fs.readFileSync("apps-script/06_write_bundles_vente.js", "utf8"), writer);
  assert.equal(writer.writeVenteShouldCreateStockMovementsForTransaction_({ statut: "paiement_en_attente", paiement_statut: "PARTIELLEMENT_PAYE" }), false);
  assert.equal(writer.writeVenteShouldCreateStockMovementsForTransaction_({ statut: "validee", paiement_statut: "PAYE" }), true);
});

test("résumé Apps Script : le CA mixte n'est compté qu'une fois et ventilé selon les encaissements réels", () => {
  const source = fs.readFileSync("apps-script/03_get_data.js", "utf8");
  const getFns = new Function(source + "\nreturn { isValidPaidTransactionForVenteRapideGetData_, buildVenteRapideResumeGetData_ };")();
  const paid = {
    transaction_id: "TX_SPLIT", statut: "validee", paiement_statut: "PAYE", mode_paiement: "MIXTE",
    total_encaisse_ttc: 31.99, montant_esp: 20, montant_cb: 11.99, montant_chq: 0
  };
  const partial = { ...paid, transaction_id: "TX_PARTIAL", statut: "paiement_en_attente", paiement_statut: "PARTIELLEMENT_PAYE", total_encaisse_ttc: 20, montant_cb: 0 };
  assert.equal(getFns.isValidPaidTransactionForVenteRapideGetData_(paid), true);
  assert.equal(getFns.isValidPaidTransactionForVenteRapideGetData_(partial), false);
  const resume = getFns.buildVenteRapideResumeGetData_([paid]);
  assert.equal(resume.ca_jour_ttc, 31.99);
  assert.equal(resume.nb_transactions, 1);
  assert.deepEqual({ ...resume.by_payment }, { ESP: 20, CB: 11.99, CHQ: 0 });
});

test("diagnostic synchro : montre le paiement mixte partiel et les annulations à rapprocher", () => {
  const diagnostic = fs.readFileSync("docs/diagnostic-sync.js", "utf8");
  assert.match(diagnostic, /lugdurum_mixed_payment_partial/);
  assert.match(diagnostic, /lugdurum_mixed_payment_cancellations/);
  assert.match(diagnostic, /rapprochement_statut === "A_RAPPROCHER"/);
  assert.match(diagnostic, /remboursement à vérifier/);
});


test("Apps Script : ping GET et POST annoncent une capacité mixte explicite indépendante de la version", () => {
  const router = { console, API_VERSION: "V99_TEST_FUTURE" };
  vm.runInNewContext(fs.readFileSync("apps-script/01_http_router.js", "utf8"), router);
  const get = router.invokeGetAction_("ping", {});
  const post = router.invokePostAction_("ping", {}, {});
  for (const response of [get, post]) {
    assert.equal(response.pong, true);
    assert.equal(response.version, "V99_TEST_FUTURE");
    assert.equal(response.capabilities.mixed_payment, true);
  }
  assert.equal(get.method, "GET");
  assert.equal(post.method, "POST");
});
