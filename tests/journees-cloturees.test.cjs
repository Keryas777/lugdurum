"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

// On teste le vrai rendu sans contacter Apps Script ni démarrer l'application.
const docs = path.join(__dirname, "..", "docs");
const source = fs.readFileSync(path.join(docs, "journees-cloturees.js"), "utf8");
const bootstrap = /\n  init\(\);\s*\}\)\(\);\s*$/;
assert.match(source, bootstrap, "Bootstrap de la page introuvable");

const instrumented = source.replace(
  bootstrap,
  "\n  window.__test = { renderDetailProducts, renderDayCard, buildDaySummaries, state };\n})();"
);

const window = {};
vm.runInNewContext(instrumented, {
  window,
  document: { getElementById() { return null; } },
  console
}, { filename: "journees-cloturees.js" });

const { renderDetailProducts, renderDayCard, buildDaySummaries, state } = window.__test;

const products = [
  { parfum_code: "MV", gamme: "Collection", q50: 0, q20: 1, autres: 0 },
  { parfum_code: "VT", gamme: "Exception", q50: 2, q20: 1, autres: 0 },
  { parfum_code: "VB", gamme: "Prestige", q50: 1, q20: 0, autres: 0 },
  { parfum_code: "FP", gamme: "Exception", q50: 0, q20: 1, autres: 0 },
  { parfum_code: "LP", gamme: "Exception", q50: 1, q20: 0, autres: 0 }
];

test("Le tableau possède trois colonnes sémantiques et conserve les gammes", () => {
  const html = renderDetailProducts(products);
  assert.match(html, /<table class="closedSalesTable">/);
  assert.match(html, /<th scope="col">Réf\.<\/th>/);
  assert.match(html, /<th scope="col">50 cL<\/th>/);
  assert.match(html, /<th scope="col">20 cL<\/th>/);
  assert.equal((html.match(/class="closedSalesRow"/g) || []).length, 5);
  assert.ok(html.indexOf("Prestige") < html.indexOf("Exception"));
  assert.ok(html.indexOf("Exception") < html.indexOf("Collection"));
  assert.match(html, /<th scope="row">VT<\/th>\s*<td><span class="closedSalesQty">2<\/span><\/td>\s*<td><span class="closedSalesQty">1<\/span><\/td>/);
  assert.match(html, /<th scope="row">VB<\/th>\s*<td><span class="closedSalesQty">1<\/span><\/td>\s*<td><span class="closedSalesQtyEmpty" aria-label="0">—<\/span><\/td>/);
  assert.match(html, /<th scope="row">Total<\/th>\s*<td>4<\/td>\s*<td>3<\/td>/);
});

test("Aucune vente et autres formats sont pris en charge", () => {
  assert.match(renderDetailProducts([]), /Aucun produit vendu renseigné/);
  const html = renderDetailProducts([
    { parfum_code: "XX", gamme: "Autre", q50: 0, q20: 0, autres: 3 }
  ]);
  assert.match(html, /Autre/);
  assert.match(html, /Autres formats non affichés : 3 bouteille\(s\)/);
});

test("Les références sont échappées et les CSS sont reliés à la page", () => {
  const html = renderDetailProducts([
    { parfum_code: "<img src=x>", gamme: "Collection", q50: 1, q20: 0, autres: 0 }
  ]);
  assert.ok(!html.includes("<img src=x>"));
  assert.ok(html.includes("&lt;img src=x&gt;"));

  const css = fs.readFileSync(path.join(docs, "journees-cloturees.css"), "utf8");
  const page = fs.readFileSync(path.join(docs, "journees-cloturees.html"), "utf8");
  assert.match(css, /\.closedSalesTable \.closedSalesRow td/);
  assert.match(page, /journees-cloturees\.css\?v=4/);
  assert.match(page, /journees-cloturees\.js\?v=6/);
  assert.match(page, /class="detailBlock isSalesTable"/);
});

test("La carte récapitulative ne montre plus les chips produits", () => {
  const html = renderDayCard({
    key: "JR-TEST", journee_id: "JR-TEST",
    label: "Foire aux pansettes de Gerzat — J1",
    date: "2024-10-13", ville: "Gerzat",
    ca: 561, frais: 0, tickets: 3,
    paiements: [{ label: "Espèces", total: 398.02 }, { label: "CB", total: 99 }],
    products
  });
  assert.ok(!html.includes("closedProductsGrid"));
  assert.ok(!html.includes("closedProductChip"));
  assert.ok(!html.includes(">VB<"));
  assert.match(html, /Foire aux pansettes de Gerzat/);
  assert.match(html, /Voir détail/);
  assert.match(html, /Modifier/);
  assert.match(html, /Frais/);
  assert.match(html, /Net/);
  assert.match(html, /Espèces/);
  assert.match(renderDetailProducts(products), /<th scope="row">VB<\/th>/);
});

function startClosedDaysWithStorage({ failCache = "", apiFails = false, identical = false } = {}) {
  const memory = new Map([["lugdurum_pending_writes", '[{"id":"VENTE_A_SYNC"}]']]);
  const rows = { getTransactions: [{ transaction_id: "TX_ONLINE", total_encaisse_ttc: 25 }] };
  const cacheMap = {
    getTransactions: "lugdurum_transactions_cache",
    getVentesLignes: "lugdurum_ventes_lignes_cache",
    getFrais: "lugdurum_frais_cache",
    getJournees: "lugdurum_journees_cache",
    getMissionsStock: "lugdurum_missions_stock_cache",
    getMissions: "lugdurum_missions_vente_cache",
    getCatalogue: "lugdurum_catalogue_cache"
  };
  let writes = 0;
  if (identical) {
    Object.entries(cacheMap).forEach(([fn, key]) => {
      memory.set(key, JSON.stringify(rows[fn] || []));
    });
  }
  const localStorage = {
    getItem(key) { return memory.has(key) ? memory.get(key) : null; },
    setItem(key, value) {
      writes++;
      if (key === failCache) {
        const error = new Error("The quota has been exceeded.");
        error.name = "QuotaExceededError";
        throw error;
      }
      memory.set(key, String(value));
    }
  };
  const status = {
    textContent: "",
    className: "",
    classList: { add() {}, remove() {} }
  };
  const document = {
    getElementById(id) { return id === "closedDaysStatus" ? status : null; },
    addEventListener() {},
    querySelectorAll() { return []; }
  };
  const script = source.replace(
    bootstrap,
    "\\n  window.__test = { init, loadRemote, state };\\n})();".replaceAll("\\n", "\n")
  );
  const pageWindow = { LugdurumAPI: {} };
  Object.keys(cacheMap).forEach((fn) => {
    pageWindow.LugdurumAPI[fn] = async () => {
      if (apiFails && fn === "getFrais") throw new Error("Google indisponible");
      return rows[fn] || [];
    };
  });
  vm.runInNewContext(script, { window: pageWindow, document, localStorage, console }, { filename: "journees-cloturees.js" });
  return {
    ...pageWindow.__test, status, memory,
    get writes() { return writes; }
  };
}

test("Safari plein : les ventes distantes restent affichées sans réécrire le cache des historiques", async () => {
  const h = startClosedDaysWithStorage({ failCache: "lugdurum_transactions_cache" });
  await h.init();
  assert.equal(h.state.source, "api");
  assert.equal(h.state.transactions[0].transaction_id, "TX_ONLINE");
  assert.doesNotMatch(h.status.textContent, /API indisponible/);
  assert.equal(JSON.parse(h.memory.get("lugdurum_pending_writes"))[0].id, "VENTE_A_SYNC");
  assert.equal(h.memory.has("lugdurum_transactions_cache"), false);
  assert.equal(h.memory.has("lugdurum_ventes_lignes_cache"), false);
});

test("Cache inchangé : ne réécrit pas sept historiques sur iOS", async () => {
  const h = startClosedDaysWithStorage({ identical: true });
  await h.init();
  assert.equal(h.state.source, "api");
  assert.equal(h.writes, 0);
  assert.equal(h.status.textContent, "");
});

test("Vraie panne API : le statut distingue le réseau du stockage local", async () => {
  const h = startClosedDaysWithStorage({ apiFails: true });
  await h.init();
  assert.equal(h.state.source, "local");
  assert.match(h.status.textContent, /Lecture API impossible/);
  assert.match(h.status.textContent, /Google indisponible/);
});

function dayFixture(overrides = {}) {
  Object.assign(state, {
    missions: [
      { mission_id: "EVT_C", nom: "Marché de Noël de Colombier-Saugnieu", ville: "Colombier-Saugnieu" },
      { mission_id: "EVT_COM", nom: "Marché de Noël de Communay", ville: "Communay" },
      { mission_id: "EVT_L", nom: "Marché de Noël de Luzinay", ville: "Luzinay" }
    ],
    missionsStock: [
      { mission_id: "MST_W", nom: "Stock déporté William" },
      { mission_id: "MST_COM", nom: "Marché de Noël de Communay" }
    ],
    journees: [
      { journee_id: "C1", mission_id: "EVT_C", stock_mission_id: "MST_W", jour_label: "J1", date: "2026-11-28", statut: "cloture" },
      { journee_id: "C2", mission_id: "EVT_C", stock_mission_id: "MST_W", jour_label: "J2", date: "2026-11-29", statut: "cloturee" },
      { journee_id: "COM", mission_id: "EVT_COM", stock_mission_id: "MST_COM", jour_label: "J1", date: "2026-11-28", statut: "cloture" },
      { journee_id: "L", mission_id: "EVT_L", stock_mission_id: "MST_COM", jour_label: "J1", date: "2026-11-29", statut: "pret" }
    ],
    transactions: [
      { transaction_id: "T1", journee_id: "C1", mission_id: "MST_W", stock_mission_id: "MST_W", total_encaisse_ttc: 1922.49, mode_paiement: "CB" },
      { transaction_id: "T2", journee_id: "C2", mission_id: "EVT_C", stock_mission_id: "MST_W", total_encaisse_ttc: 1348.75, mode_paiement: "ESP" },
      { transaction_id: "T3", journee_id: "COM", mission_id: "EVT_COM", stock_mission_id: "MST_COM", total_encaisse_ttc: 1057.73 },
      { transaction_id: "T4", journee_id: "L", mission_id: "EVT_L", stock_mission_id: "MST_COM", total_encaisse_ttc: 605.88 },
      { transaction_id: "T5", journee_id: "ABSENT", mission_id: "EVT_L", total_encaisse_ttc: 1 }
    ],
    frais: [{ journee_id: "L", mission_id: "EVT_L", montant_ttc: 10 }],
    lignes: [{ transaction_id: "T4", sku_id: "VT_50", quantite: 1 }],
    catalogue: [],
    ...overrides
  });
}

test("Colombier J1/J2 : titre et ville issus de la journée, même avec un ancien ID stock dans le ticket", () => {
  dayFixture();
  const days = buildDaySummaries();
  const j1 = days.find(d => d.journee_id === "C1");
  const j2 = days.find(d => d.journee_id === "C2");
  assert.equal(j1.label, "Marché de Noël de Colombier-Saugnieu — J1");
  assert.equal(j2.label, "Marché de Noël de Colombier-Saugnieu — J2");
  assert.equal(j1.ville, "Colombier-Saugnieu");
  assert.equal(j1.mission_id, "EVT_C");
  assert.equal(j1.ca, 1922.49);
  assert.equal(j2.ca, 1348.75);
  assert.equal(j1.tickets, 1);
  assert.equal(j1.paiements[0].total, 1922.49);
  assert.match(renderDayCard(j1), /Colombier-Saugnieu/);
  assert.doesNotMatch(renderDayCard(j1), /Stock déporté/);
});

test("Luzinay ouverte : ventes, frais et lignes ne suffisent jamais à clôturer une journée", () => {
  for (const statut of ["pret", "en_cours", "annule", "", "brouillon"]) {
    dayFixture();
    state.journees[3].statut = statut;
    const days = buildDaySummaries();
    assert.equal(days.length, 3);
    assert.ok(!days.some(d => ["L", "ABSENT"].includes(d.journee_id)));
    assert.equal(Math.round(days.reduce((n, d) => n + d.ca, 0) * 100), 432897);
  }
});

test("Luzinay clôturée : J1 indépendant de Communay et agrégats conservés", () => {
  dayFixture();
  state.journees[3].statut = "cloture";
  const days = buildDaySummaries();
  const l = days.find(d => d.journee_id === "L");
  assert.equal(l.label, "Marché de Noël de Luzinay — J1");
  assert.equal(l.ca, 605.88);
  assert.equal(l.frais, 10);
  assert.equal(l.products[0].q50, 1);
  assert.equal(days.find(d => d.journee_id === "COM").label, "Marché de Noël de Communay — J1");
});

test("Journée moderne clôturée sans référentiel événement : jamais de faux titre stock", () => {
  dayFixture({ missions: [], transactions: [], lignes: [], frais: [] });
  assert.equal(buildDaySummaries().find(d => d.journee_id === "C1").label, "Journée — J1");
});

test("Historique explicite sans journée et journée clôturée sans vente restent consultables", () => {
  dayFixture({
    missions: [{ mission_id: "EVT_HIST_TEST", nom: "Historique" }, { mission_id: "E0", nom: "Sans vente" }],
    journees: [{ journee_id: "J0", mission_id: "E0", statut: "cloture", jour_label: "J1", date: "2026-11-28" }],
    transactions: [{ transaction_id: "TH", journee_id: "J_HIST_TEST", mission_id: "EVT_HIST_TEST", total_encaisse_ttc: 15, date_heure: "2025-11-28", source: "SAISIE_HISTORIQUE" }],
    lignes: [], frais: []
  });
  const days = buildDaySummaries();
  assert.equal(days.length, 2);
  assert.equal(days.find(d => d.journee_id === "J_HIST_TEST").label, "Historique");
  assert.equal(days.find(d => d.journee_id === "J0").ca, 0);
});

test("Statistiques annuelles : titres commerciaux distincts, CA inchangé y compris journée ouverte", () => {
  dayFixture();
  const annualSource = fs.readFileSync(path.join(docs, "stats-annee.js"), "utf8");
  assert.match(annualSource, bootstrap);
  const annualWindow = {};
  vm.runInNewContext(annualSource.replace(bootstrap, "\n  window.__test = { state, buildDaySummaries };\n})();"), {
    window: annualWindow,
    document: { getElementById() { return null; } },
    console
  }, { filename: "stats-annee.js" });
  Object.assign(annualWindow.__test.state, {
    missions: state.missions, missionsStock: state.missionsStock, journees: state.journees,
    transactions: state.transactions.filter(t => t.journee_id !== "ABSENT"), frais: state.frais
  });
  const days = annualWindow.__test.buildDaySummaries();
  assert.equal(days.find(d => d.journee_id === "C1").label, "Marché de Noël de Colombier-Saugnieu — J1");
  assert.equal(days.find(d => d.journee_id === "C2").label, "Marché de Noël de Colombier-Saugnieu — J2");
  assert.equal(days.find(d => d.journee_id === "COM").label, "Marché de Noël de Communay — J1");
  assert.equal(days.find(d => d.journee_id === "L").label, "Marché de Noël de Luzinay — J1");
  assert.equal(Math.round(days.reduce((n, d) => n + d.ca, 0) * 100), 493485);
  assert.match(fs.readFileSync(path.join(docs, "stats-annee.html"), "utf8"), /stats-annee\.js\?v=3/);
});
