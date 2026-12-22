/* Ventes directes. Les onglets sont créés explicitement par installerVentesDirectes_.
 * Les lignes sont versionnées. Le changement de révision du ticket est le dernier
 * écrit de la correction. Les règlements sont indépendants et immuables.
 */
const DIRECT_SCHEMAS = {
  ventes_directes: ["transaction_id","date_vente","date_heure","user_id","recorded_by","canal","client","note","total_catalogue_ttc","remise_totale","total_vente_ttc","detail_ticket","statut","revision","created_at","updated_at","source","lignes_version_id"],
  ventes_directes_lignes: ["ligne_id","transaction_id","revision","sku_id","parfum_code","parfum_nom","format_cl","quantite","prix_unitaire_ttc","prix_unitaire_ht","taux_tva","total_catalogue_ligne_ttc","total_catalogue_ligne_ht","cout_unitaire","marge_brute_ligne","note","created_at"],
  ventes_directes_reglements: ["paiement_id","transaction_id","date_paiement","mode_paiement","montant","repartition_json","provider","reference","recorded_by","created_at"],
  ventes_directes_corrections: ["correction_id","transaction_id","revision","motif","recorded_by","created_at","avant_json","apres_json"]
};

function installerVentesDirectes_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(DIRECT_SCHEMAS).forEach(function (name) {
    const sheet = book.getSheetByName(name) || book.insertSheet(name);
    const headers = getSheetHeaders_(sheet);
    const expected = DIRECT_SCHEMAS[name];
    if (!headers.length) {
      sheet.getRange(1, 1, 1, expected.length).setValues([expected]);
      return;
    }
    const missing = expected.filter(function (key) { return !headers.includes(key); });
    // Seule la colonne ajoutée à la première version peut être complétée automatiquement.
    if (missing.length && !(name === "ventes_directes" && missing.length === 1 && missing[0] === "lignes_version_id")) {
      throw new Error("Structure existante à vérifier avant installation : " + name);
    }
    if (missing.length) sheet.getRange(1, headers.length + 1, 1, 1).setValues([missing]);
  });
}

function directRows_(name) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book.getSheetByName(name)) return [];
  return readSheetRows_(name);
}

function getVentesDirectes_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const ready = Object.keys(DIRECT_SCHEMAS).every(function (name) { return !!book.getSheetByName(name); });
  if (!ready) return { ready: false, ventes: [], lignes: [], reglements: [] };
  const sales = directRows_("ventes_directes");
  const byId = Object.create(null);
  sales.forEach(function (sale) { byId[String(sale.transaction_id)] = sale; });
  const lines = directRows_("ventes_directes_lignes").filter(function (line) {
    const sale = byId[String(line.transaction_id)];
    if (!sale) return false;
    const version = String(sale.lignes_version_id || "");
    return version ? String(line.ligne_id).indexOf(version + "_L") === 0 : Number(line.revision || 1) === 1;
  });
  return { ready: true, ventes: sales, lignes: lines, reglements: directRows_("ventes_directes_reglements") };
}

function directText_(value, field) {
  const text = String(value == null ? "" : value).trim();
  if (!text || text.length > 200) throw new Error("Champ invalide : " + field);
  return text;
}

function directLiteral_(value) {
  const text = String(value == null ? "" : value);
  return /^[=+@-]/.test(text) ? "'" + text : text;
}

function directPick_(row, schema) {
  const result = {};
  DIRECT_SCHEMAS[schema].forEach(function (key) {
    if (Object.prototype.hasOwnProperty.call(row, key)) result[key] = row[key];
  });
  return result;
}

function directCents_(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || !Number.isSafeInteger(Math.round(n * 100)) ||
      Math.abs(n * 100 - Math.round(n * 100)) > 0.00001) throw new Error("Montant invalide.");
  return Math.round(n * 100);
}

function directUser_(actor, seller) {
  const users = readSheetRows_("utilisateurs");
  const active = function (u) { return !["false","0","non","inactif"].includes(String(u.actif).toLowerCase()); };
  const a = users.find(function (u) { return String(u.user_id) === actor && active(u); });
  const s = users.find(function (u) { return String(u.user_id) === seller && active(u); });
  if (!a || !s) throw new Error("Utilisateur ou vendeur inactif.");
  if (actor !== seller && String(a.role).toLowerCase() !== "admin") {
    throw new Error("Seul un administrateur peut enregistrer pour un autre vendeur.");
  }
}

function directPayment_(p, saleId, actor) {
  const id = directText_(p.paiement_id, "paiement_id");
  const amount = directCents_(p.montant);
  if (!amount || p.transaction_id !== saleId) throw new Error("Règlement invalide.");
  const parts = JSON.parse(p.repartition_json || "{}");
  const keys = ["ESP","CB","CHQ","VIR"];
  if (!keys.concat(["MIXTE"]).includes(String(p.mode_paiement || ""))) throw new Error("Moyen de paiement invalide.");
  if (Object.keys(parts).some(function (key) { return !keys.includes(key); }) ||
      (p.mode_paiement !== "MIXTE" && keys.some(function (key) { return key !== p.mode_paiement && directCents_(parts[key] || 0) > 0; })) ||
      keys.reduce(function (sum, key) { return sum + directCents_(parts[key] || 0); }, 0) !== amount) {
    throw new Error("Répartition du règlement incohérente.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.date_paiement))) throw new Error("Date de règlement invalide.");
  return { paiement_id: id, transaction_id: saleId, date_paiement: p.date_paiement,
    mode_paiement: String(p.mode_paiement || ""), montant: amount / 100,
    repartition_json: JSON.stringify(parts), provider: String(p.provider || ""),
    reference: directLiteral_(p.reference), recorded_by: actor, created_at: p.created_at || new Date().toISOString() };
}

function saveVenteDirecte_(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const data = getVentesDirectes_();
    if (!data.ready) throw new Error("Les onglets Ventes directes doivent être installés.");
    const sale = payload.sale || {};
    const id = directText_(sale.transaction_id, "transaction_id");
    const actor = directText_(sale.recorded_by, "recorded_by");
    const seller = directText_(sale.user_id, "user_id");
    directUser_(actor, seller);
    const existing = data.ventes.find(function (v) { return v.transaction_id === id; });
    if (existing) {
      // Une création rejouée ne doit jamais écraser une vente ou une correction.
      if (String(existing.user_id) !== seller || String(existing.created_at) !== String(sale.created_at)) {
        throw new Error("Identifiant de vente déjà utilisé.");
      }
      return { transaction_id: id, revision: existing.revision, already_saved: true };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(sale.date_vente))) throw new Error("Date de vente invalide.");
    const total = directCents_(sale.total_vente_ttc);
    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    if (!lines.length) throw new Error("La vente doit contenir des lignes.");
    const ids = new Set();
    let lineTotal = 0;
    const cleanLines = lines.map(function (line) {
      const lineId = directText_(line.ligne_id, "ligne_id");
      if (ids.has(lineId) || line.transaction_id !== id || !Number.isSafeInteger(Number(line.quantite)) ||
          Number(line.quantite) <= 0 || !line.sku_id) throw new Error("Ligne invalide.");
      ids.add(lineId);
      lineTotal += directCents_(line.total_catalogue_ligne_ttc);
      return Object.assign(directPick_(line, "ventes_directes_lignes"), { revision: 1 });
    });
    const discount = directCents_(sale.remise_totale || 0);
    if (lineTotal - discount !== total) throw new Error("Total des lignes incohérent.");
    const payments = (Array.isArray(payload.payments) ? payload.payments : []).map(function (p) {
      return directPayment_(p, id, actor);
    });
    if (new Set(payments.map(function (p) { return p.paiement_id; })).size !== payments.length ||
        payments.reduce(function (sum, p) { return sum + directCents_(p.montant); }, 0) > total) {
      throw new Error("Règlements incohérents.");
    }
    // Une écriture interrompue avant le ticket peut avoir déjà créé ses lignes.
    // Le rejeu du même identifiant les complète sans toucher à une autre vente.
    const storedLines = directRows_("ventes_directes_lignes");
    if (payments.some(function (p) { return data.reglements.some(function (old) {
          return old.paiement_id === p.paiement_id && old.transaction_id !== id;
        }); }) ||
        cleanLines.some(function (l) { return storedLines.some(function (old) {
          return old.ligne_id === l.ligne_id && old.transaction_id !== id;
        }); })) {
      throw new Error("Identifiant de ligne ou de règlement déjà utilisé.");
    }
    if (payments.some(function (p) {
      return p.provider === "SUMUP" && p.reference && data.reglements.some(function (old) {
        return old.provider === "SUMUP" && old.reference === p.reference && old.paiement_id !== p.paiement_id;
      });
    })) throw new Error("Référence SumUp déjà enregistrée.");
    const header = Object.assign(directPick_(sale, "ventes_directes"), {
      client: directLiteral_(sale.client), note: directLiteral_(sale.note),
      canal: "DIRECT", revision: 1, statut: "validee"
    });
    cleanLines.forEach(function (line) { upsertRowInternal_("ventes_directes_lignes", line, { forcedKeyField: "ligne_id" }); });
    payments.forEach(function (p) { upsertRowInternal_("ventes_directes_reglements", p, { forcedKeyField: "paiement_id" }); });
    upsertRowInternal_("ventes_directes", header, { forcedKeyField: "transaction_id" });
    return { transaction_id: id, revision: 1 };
  } finally { lock.releaseLock(); }
}

function saveReglementVenteDirecte_(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const data = getVentesDirectes_();
    const p = payload.payment || {};
    const id = directText_(p.transaction_id, "transaction_id");
    const sale = data.ventes.find(function (v) { return v.transaction_id === id; });
    if (!sale) throw new Error("Vente introuvable.");
    directUser_(directText_(p.recorded_by, "recorded_by"), String(sale.user_id));
    const payment = directPayment_(p, id, p.recorded_by);
    const previous = data.reglements.find(function (r) { return r.paiement_id === payment.paiement_id; });
    if (previous) {
      if (previous.transaction_id !== id || directCents_(previous.montant) !== directCents_(payment.montant)) {
        throw new Error("Référence de règlement déjà utilisée.");
      }
      return { paiement_id: payment.paiement_id, already_saved: true };
    }
    if (payment.provider === "SUMUP" && payment.reference && data.reglements.some(function (r) {
      return r.provider === "SUMUP" && r.reference === payment.reference;
    })) throw new Error("Référence SumUp déjà enregistrée.");
    const paid = data.reglements.filter(function (r) { return r.transaction_id === id; })
      .reduce(function (sum, r) { return sum + directCents_(r.montant); }, 0);
    if (paid + directCents_(payment.montant) > directCents_(sale.total_vente_ttc)) throw new Error("Règlement supérieur au reste dû.");
    upsertRowInternal_("ventes_directes_reglements", payment, { forcedKeyField: "paiement_id" });
    return { paiement_id: payment.paiement_id };
  } finally { lock.releaseLock(); }
}

function corrigerVenteDirecte_(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const data = getVentesDirectes_();
    const c = payload.correction || {};
    const id = directText_(c.transaction_id, "transaction_id");
    const sale = data.ventes.find(function (v) { return v.transaction_id === id; });
    if (!sale) throw new Error("Vente introuvable.");
    directUser_(directText_(c.recorded_by, "recorded_by"), String(sale.user_id));
    const correctionId = directText_(c.correction_id, "correction_id");
    const motif = directText_(c.motif, "motif");
    const previous = directRows_("ventes_directes_corrections").find(function (r) { return r.correction_id === correctionId; });
    if (previous) {
      if (previous.transaction_id !== id) throw new Error("Correction déjà utilisée.");
      if (Number(sale.revision) < Number(previous.revision)) {
        const recovered = JSON.parse(previous.apres_json);
        upsertRowInternal_("ventes_directes", recovered.sale || recovered, { forcedKeyField: "transaction_id" });
      }
      return { transaction_id: id, revision: previous.revision, already_saved: true };
    }
    if (directRows_("ventes_directes_corrections").some(function (r) {
      return r.transaction_id === id && Number(r.revision) > Number(sale.revision);
    })) throw new Error("Une correction précédente doit être resynchronisée.");
    if (Number(c.revision) !== Number(sale.revision)) throw new Error("Vente modifiée ailleurs. Recharge son détail.");
    const paid = data.reglements.filter(function (r) { return r.transaction_id === id; })
      .reduce(function (sum, r) { return sum + directCents_(r.montant); }, 0);
    const total = directCents_(c.total_vente_ttc);
    const hasLines = Array.isArray(c.lines);
    const catalog = directCents_(hasLines ? c.total_catalogue_ttc : sale.total_catalogue_ttc);
    if (total < paid || total > catalog) throw new Error("Total incompatible avec les règlements ou le catalogue.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(c.date_vente))) throw new Error("Date invalide.");
    const updated = Object.assign({}, sale, { date_vente: c.date_vente, client: directLiteral_(c.client),
      note: directLiteral_(c.note), total_vente_ttc: total / 100, total_catalogue_ttc: catalog / 100,
      remise_totale: (catalog - total) / 100,
      revision: Number(sale.revision) + 1, updated_at: new Date().toISOString() });
    let newLines = null;
    const oldLines = data.lignes.filter(function (line) { return line.transaction_id === id; });
    if (hasLines) {
      if (!c.lines.length || !c.detail_ticket) throw new Error("Le ticket corrigé est incomplet.");
      const ticket = JSON.parse(c.detail_ticket);
      if (!Array.isArray(ticket) || !ticket.length) throw new Error("Ticket invalide.");
      let sum = 0;
      newLines = c.lines.map(function (line, index) {
        if (!line.sku_id || !Number.isSafeInteger(Number(line.quantite)) || Number(line.quantite) <= 0 ||
            !Number.isFinite(Number(line.format_cl)) || Number(line.format_cl) <= 0) throw new Error("Ligne invalide.");
        sum += directCents_(line.total_catalogue_ligne_ttc);
        return Object.assign(directPick_(line, "ventes_directes_lignes"), {
          ligne_id: correctionId + "_L" + String(index + 1).padStart(3, "0"), transaction_id: id,
          revision: updated.revision, created_at: updated.updated_at
        });
      });
      if (sum !== catalog) throw new Error("Total des lignes incohérent.");
      const allLines = directRows_("ventes_directes_lignes");
      if (newLines.some(function (line) { return allLines.some(function (old) {
        return old.ligne_id === line.ligne_id && old.transaction_id !== id;
      }); })) throw new Error("Identifiant de ligne déjà utilisé.");
      updated.detail_ticket = c.detail_ticket;
      updated.lignes_version_id = correctionId;
    }
    // Les lignes et le journal précèdent le changement du pointeur du ticket.
    // Un rejeu complète une écriture interrompue sans altérer les versions précédentes.
    if (newLines) newLines.forEach(function (line) {
      upsertRowInternal_("ventes_directes_lignes", line, { forcedKeyField: "ligne_id" });
    });
    const before = { sale: sale, lines: oldLines };
    const after = { sale: updated, lines: newLines || oldLines };
    upsertRowInternal_("ventes_directes_corrections", { correction_id: correctionId, transaction_id: id,
      revision: updated.revision, motif: directLiteral_(motif), recorded_by: c.recorded_by, created_at: updated.updated_at,
      avant_json: JSON.stringify(before), apres_json: JSON.stringify(after) }, { forcedKeyField: "correction_id" });
    upsertRowInternal_("ventes_directes", updated, { forcedKeyField: "transaction_id" });
    return { transaction_id: id, revision: updated.revision };
  } finally { lock.releaseLock(); }
}

function installerVentesDirectes() {
  return installerVentesDirectes_();
}
