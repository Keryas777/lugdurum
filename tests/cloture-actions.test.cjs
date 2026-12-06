"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../docs/cloture.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "../docs/cloture.html"), "utf8");
const start = source.indexOf("  const isDayClosed =");
const end = source.indexOf("  const renderHero =", start);
assert.ok(start >= 0 && end > start);

function harness(overrides = {}) {
  const state = {
    mission: { mission_id: "STOCK" },
    journee: { journee_id: "J1", statut: "en_cours" },
    nextDay: { journee_id: "J2", jour_label: "Dimanche" },
    existingClosure: null,
    isSaving: false, writeUncertain: false, dataLoaded: true,
    pending: 0, partial: false, physical: true, reports: [],
    ...overrides
  };
  const makeElement = () => ({ hidden: false, disabled: false, readOnly: false,
    classList: { toggle() {} }, textContent: "" });
  const els = Object.fromEntries([
    "saveDraftBtn", "closeDayBtn", "carryNextDayBtn", "fillTheoreticalBtn",
    "clearCountsBtn", "closeNoteInput", "closedDayActions", "closedDayMessage"
  ].map(id => [id, makeElement()]));
  const count = makeElement();
  els.stockCloseRows = { querySelectorAll: () => [count] };
  const create = new Function("state", "els", "normalizeStatus", "getPendingWritesCount",
    "getMixedPartialForDay", "canCountPhysicalStock", "getExistingCarryoverMovements", "getDayTitle",
    source.slice(start, end) + "\nreturn { getClosureActionState, renderClosureActions };");
  const actions = create(state, els,
    v => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
    () => state.pending, () => state.partial, () => state.physical,
    (mission, next) => state.reports.filter(r => r.mission === mission && r.next === next),
    day => day.jour_label);
  return { state, els, count, ...actions };
}

function close(h) {
  h.state.journee.statut = "cloture";
  h.state.existingClosure = { statut: "cloturee" };
}

test("journée ouverte ou brouillon : deux actions, aucun report", () => {
  const h = harness();
  for (const closure of [null, { statut: "brouillon" }]) {
    h.state.existingClosure = closure;
    h.renderClosureActions();
    assert.equal(h.els.saveDraftBtn.hidden, false);
    assert.equal(h.els.saveDraftBtn.disabled, false);
    assert.equal(h.els.closeDayBtn.hidden, false);
    assert.equal(h.els.closeDayBtn.disabled, false);
    assert.equal(h.els.carryNextDayBtn.hidden, true);
    assert.equal(h.els.closedDayActions.hidden, true);
  }
});

test("clôture confirmée : compte et note en lecture seule, choix de stock après la fin du lot", () => {
  const h = harness();
  h.state.isSaving = true;
  h.renderClosureActions();
  assert.equal(h.els.saveDraftBtn.disabled, true);
  assert.equal(h.els.closeDayBtn.disabled, true);
  close(h);
  h.renderClosureActions();
  assert.equal(h.els.carryNextDayBtn.disabled, true);
  h.state.isSaving = false;
  h.renderClosureActions();
  assert.equal(h.els.saveDraftBtn.hidden, true);
  assert.equal(h.els.closeDayBtn.hidden, true);
  assert.equal(h.els.saveDraftBtn.disabled, true);
  assert.equal(h.els.closeDayBtn.disabled, true);
  assert.equal(h.els.fillTheoreticalBtn.disabled, true);
  assert.equal(h.els.clearCountsBtn.disabled, true);
  assert.equal(h.els.closeNoteInput.readOnly, true);
  assert.equal(h.count.readOnly, true);
  assert.equal(h.els.carryNextDayBtn.hidden, false);
  assert.equal(h.els.carryNextDayBtn.disabled, false);
  assert.match(h.els.closedDayMessage.textContent, /Dimanche/);
});

test("report existant sur J2 : aucune nouvelle proposition, y compris au rechargement", () => {
  const h = harness({ reports: [{ mission: "STOCK", next: "J2" }] });
  close(h);
  h.renderClosureActions();
  assert.equal(h.els.carryNextDayBtn.hidden, true);
  assert.equal(h.els.carryNextDayBtn.disabled, true);
  assert.match(h.els.closedDayMessage.textContent, /déjà été reporté/);
});

test("clôture partielle ou cache non confirmé : ni réédition ni report", () => {
  for (const [day, closure, loaded] of [
    ["cloture", null, true], ["en_cours", "cloturee", true],
    ["cloture", "cloturee", false]
  ]) {
    const h = harness({ journee: { journee_id: "J1", statut: day },
      existingClosure: closure ? { statut: closure } : null, dataLoaded: loaded });
    h.renderClosureActions();
    assert.equal(h.els.saveDraftBtn.hidden, true);
    assert.equal(h.els.closeDayBtn.hidden, true);
    assert.equal(h.els.carryNextDayBtn.hidden, true);
  }
});

test("file d'attente et paiement mixte bloquent les actions définitives", () => {
  for (const override of [{ pending: 1 }, { partial: true }]) {
    const h = harness(override);
    assert.equal(h.getClosureActionState().canClose, false);
    close(h);
    assert.equal(h.getClosureActionState().canCarry, false);
  }
  const h = harness({ dataLoaded: false, writeUncertain: true });
  assert.equal(h.getClosureActionState().canEdit, false);
  assert.equal(h.getClosureActionState().canClose, false);
});

test("dernière journée ou vendeur sans inventaire : pas de report", () => {
  for (const override of [{ nextDay: null }, { physical: false }]) {
    const h = harness(override);
    close(h);
    h.renderClosureActions();
    assert.equal(h.els.carryNextDayBtn.hidden, true);
    assert.equal(h.els.closedDayActions.hidden, false);
  }
});

test("HTML initial sécurisé et garde-fous sur les handlers", () => {
  assert.match(html, /id="saveDraftBtn" disabled/);
  assert.match(html, /id="closeDayBtn" disabled/);
  assert.match(html, /id="closedDayActions" hidden/);
  assert.match(html, /id="carryNextDayBtn" hidden disabled/);
  assert.match(source, /const saveClosure = async \(status\) => \{[\s\S]*?if \(!getClosureActionState\(\).canEdit\)/);
  assert.match(source, /const carryStockToNextDay = async \(\) => \{[\s\S]*?if \(!state.dataLoaded \|\| getPendingWritesCount\(\) > 0\)/);
});
