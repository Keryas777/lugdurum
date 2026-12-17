// Généré par ops/generate-v3-legacy-sale-writes.cjs.
export function writeVenteNormalizeLine_(line, transactionRow, index, now) {
  if (!line || typeof line !== "object" || Array.isArray(line)) {
    throw new Error("Ligne de vente invalide.");
  }

  transactionRow = transactionRow || {};
  now = now || writeVenteNowIso_();

  var row = writeVenteClone_(line);
  var transactionId = String(
    row.transaction_id ||
    transactionRow.transaction_id ||
    ""
  ).trim();

  if (!transactionId) {
    transactionId = "TX_" + Date.now() + "_" + writeVenteRandomSuffix_();
  }

  if (!String(row.ligne_id || "").trim()) {
    row.ligne_id =
      transactionId +
      "_L" +
      String(Number(index || 0) + 1).padStart(2, "0");
  }

  row.ligne_id = String(row.ligne_id || "").trim();
  row.transaction_id = transactionId;

  if (!String(row.mission_id || "").trim()) {
    row.mission_id = String(transactionRow.mission_id || "").trim();
  }

  if (!String(row.stock_mission_id || "").trim()) {
    row.stock_mission_id = String(
      transactionRow.stock_mission_id ||
      transactionRow.mission_stock_id ||
      transactionRow.mission_id ||
      ""
    ).trim();
  }

  if (!String(row.evenement_id || "").trim()) {
    row.evenement_id = String(
      transactionRow.evenement_id ||
      transactionRow.event_id ||
      ""
    ).trim();
  }

  if (!String(row.journee_id || "").trim()) {
    row.journee_id = String(transactionRow.journee_id || "").trim();
  }

  if (!String(row.source || "").trim()) {
    row.source = String(transactionRow.source || "WEBAPP").trim();
  }

  if (!String(row.created_at || "").trim()) {
    row.created_at = now;
  }

  row.updated_at = now;

  if (!String(row.statut || "").trim()) {
    row.statut = "valide";
  }

  return row;
}

export function writeVenteExtractLines_(transaction) {
  if (!transaction || typeof transaction !== "object") {
    return [];
  }

  var candidates = [
    transaction.lignes,
    transaction.lines,
    transaction.ventes_lignes,
    transaction.ventesLignes
  ];

  for (var index = 0; index < candidates.length; index += 1) {
    var value = candidates[index];

    if (Array.isArray(value)) {
      return value;
    }

    if (typeof value === "string" && value.trim()) {
      try {
        var parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      } catch (error) {
        // Ce champ peut être un détail ticket texte : on ignore.
      }
    }
  }

  return [];
}

export function writeVenteShouldWriteLine_(line) {
  if (!line || typeof line !== "object" || Array.isArray(line)) {
    return false;
  }

  return Boolean(
    String(line.ligne_id || "").trim() ||
    String(line.sku_id || "").trim() ||
    String(line.parfum_code || "").trim()
  );
}

export function writeVenteBuildStockMovementsFromTransaction_(transactionRow, lignesRows) {
  transactionRow = transactionRow || {};
  lignesRows = writeVenteArray_(lignesRows);

  var now = writeVenteNowIso_();
  var transactionId = String(transactionRow.transaction_id || "").trim();

  return lignesRows
    .filter(writeVenteShouldCreateStockMovementForLine_)
    .map(function (line) {
      var ligneId = String(line.ligne_id || "").trim();

      return writeVenteNormalizeStockMovement_({
        mouvement_stock_id: "MVT_" + ligneId + "_VENTE",
        date_heure: transactionRow.date_heure || now,

        mission_id: transactionRow.mission_id || "",
        stock_mission_id:
          transactionRow.stock_mission_id ||
          transactionRow.mission_stock_id ||
          transactionRow.mission_id ||
          "",
        journee_id: transactionRow.journee_id || "",

        type_mouvement: "vente",
        sens: "SORTIE",

        sku_id: line.sku_id || "",
        parfum_code: line.parfum_code || "",
        parfum_nom: line.parfum_nom || "",
        format_cl: line.format_cl || "",

        quantite: writeVenteToNumber_(line.quantite, 0),

        source: transactionRow.source || line.source || "WEBAPP",
        source_id: transactionRow.source_id || transactionId,
        transaction_id: transactionId,
        ligne_id: ligneId,

        statut: "valide",
        note: line.note || "",
        user_id: transactionRow.user_id || line.user_id || "",

        created_at: line.created_at || now,
        updated_at: now
      });
    });
}

export function writeVenteShouldCreateStockMovementsForTransaction_(transactionRow) {
  if (!transactionRow || typeof transactionRow !== "object") {
    return false;
  }

  if (writeVenteIsCancelledStatus_(transactionRow.statut)) {
    return false;
  }

  var statut = writeVenteNormalizeStatus_(transactionRow.statut);
  var paiementStatut = writeVenteNormalizeStatus_(transactionRow.paiement_statut);

  if (
    [
      "paiement_en_attente",
      "sumup_lance",
      "partiellement_paye",
      "en_attente",
      "attente"
    ].indexOf(statut) >= 0
  ) {
    return false;
  }

  if (
    [
      "paiement_en_attente",
      "sumup_lance",
      "partiellement_paye",
      "en_attente",
      "attente"
    ].indexOf(paiementStatut) >= 0
  ) {
    return false;
  }

  if (
    [
      "validee",
      "valide",
      "validee",
      "valide",
      "cloture",
      "cloturee"
    ].indexOf(statut) >= 0
  ) {
    return true;
  }

  if (
    [
      "paye",
      "payee",
      "payé",
      "payée"
    ].indexOf(String(transactionRow.paiement_statut || "").trim().toLowerCase()) >= 0
  ) {
    return true;
  }

  return false;
}

export function writeVenteShouldCreateStockMovementForLine_(line) {
  if (!line || typeof line !== "object" || Array.isArray(line)) {
    return false;
  }

  if (writeVenteIsCancelledStatus_(line.statut)) {
    return false;
  }

  if (!String(line.ligne_id || "").trim()) {
    return false;
  }

  if (!String(line.sku_id || "").trim() && !String(line.parfum_code || "").trim()) {
    return false;
  }

  return writeVenteToNumber_(line.quantite, 0) > 0;
}

export function writeVenteNormalizeStockMovement_(movement) {
  var now = writeVenteNowIso_();
  var row = writeVenteClone_(movement || {});

  if (!String(row.mouvement_stock_id || "").trim()) {
    var baseId = [
      row.transaction_id,
      row.ligne_id,
      row.sku_id,
      "VENTE"
    ]
      .map(function (value) {
        return String(value || "").trim();
      })
      .filter(Boolean)
      .join("_");

    row.mouvement_stock_id = baseId
      ? "MVT_" + baseId
      : "MVT_VENTE_" + Date.now() + "_" + writeVenteRandomSuffix_();
  }

  row.mouvement_stock_id = String(row.mouvement_stock_id || "").trim();

  if (!String(row.date_heure || "").trim()) {
    row.date_heure = now;
  }

  if (!String(row.type_mouvement || "").trim()) {
    row.type_mouvement = "vente";
  }

  if (!String(row.sens || "").trim()) {
    row.sens = "SORTIE";
  }

  if (!String(row.statut || "").trim()) {
    row.statut = "valide";
  }

  if (!String(row.created_at || "").trim()) {
    row.created_at = now;
  }

  row.updated_at = now;

  return writeVenteNormalizeRow_(row);
}

export function writeVenteNormalizeRow_(row) {
  var output = {};

  Object.keys(row || {}).forEach(function (key) {
    var safeKey = String(key || "").trim();

    if (!safeKey) return;

    output[safeKey] = row[key];
  });

  return output;
}

export function writeVenteSerializeCellValue_(value) {
  if (value === null || value === undefined) {
    return "";
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  return value;
}

export function writeVenteClone_(value) {
  var output = {};

  Object.keys(value || {}).forEach(function (key) {
    output[key] = value[key];
  });

  return output;
}

export function writeVenteCloneWithoutKeys_(value, keys) {
  var ignored = {};
  var output = {};

  writeVenteArray_(keys).forEach(function (key) {
    ignored[key] = true;
  });

  Object.keys(value || {}).forEach(function (key) {
    if (ignored[key]) return;
    output[key] = value[key];
  });

  return output;
}

export function writeVenteArray_(value) {
  if (Array.isArray(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    try {
      var parsed = JSON.parse(value);

      if (Array.isArray(parsed)) {
        return parsed;
      }
    } catch (error) {
      return [];
    }
  }

  return [];
}

export function writeVenteHasOwn_(object, key) {
  return Object.prototype.hasOwnProperty.call(object || {}, key);
}

export function writeVenteNowIso_() {
  return new Date().toISOString();
}

export function writeVenteRandomSuffix_() {
  return Math.random()
    .toString(36)
    .slice(2, 8)
    .toUpperCase();
}

export function writeVenteToNumber_(value, fallback) {
  if (typeof value === "number" && isFinite(value)) {
    return value;
  }

  var normalized = String(value === null || value === undefined ? "" : value)
    .trim()
    .replace(/\s/g, "")
    .replace(",", ".");

  if (!normalized) return fallback;

  var number = Number(normalized);

  return isFinite(number) ? number : fallback;
}

export function writeVenteNormalizeStatus_(value) {
  return String(value === null || value === undefined ? "" : value)
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-\s]+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

export function writeVenteIsCancelledStatus_(status) {
  var normalized = writeVenteNormalizeStatus_(status);

  return [
    "annule",
    "annulee",
    "annulé",
    "annulée",
    "refuse",
    "refusee",
    "refusé",
    "refusée"
  ].indexOf(normalized) >= 0;
}
