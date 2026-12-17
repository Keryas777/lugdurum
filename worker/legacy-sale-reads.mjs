// Généré depuis apps-script/03_get_data.js par ops/generate-v3-legacy-sale-reads.cjs.
export function resolveVenteRapideContextGetData_(payload) {
  const missionsStock = Array.isArray(payload.missionsStock)
    ? payload.missionsStock
    : [];

  const journees = Array.isArray(payload.journees)
    ? payload.journees
    : [];

  let stockMissionId = String(payload.stockMissionId || "").trim();
  let journeeId = String(payload.journeeId || "").trim();

  let journee = journeeId
    ? journees.find(function (item) {
        return String(item.journee_id || "").trim() === journeeId;
      }) || null
    : null;

  if (!stockMissionId && journee) {
    stockMissionId = String(
      journee.stock_mission_id ||
      journee.mission_stock_id ||
      ""
    ).trim();
  }

  let stockMission = stockMissionId
    ? findStockMissionForStockOrEventIdGetData_(stockMissionId, missionsStock)
    : null;

  if (!stockMission && journee) {
    const possibleIds = [
      journee.stock_mission_id,
      journee.mission_stock_id,
      journee.mission_id,
      journee.evenement_id
    ]
      .map(function (value) {
        return String(value || "").trim();
      })
      .filter(Boolean);

    for (let index = 0; index < possibleIds.length; index += 1) {
      stockMission = findStockMissionForStockOrEventIdGetData_(
        possibleIds[index],
        missionsStock
      );

      if (stockMission) break;
    }
  }

  if (stockMission) {
    stockMissionId = getStockMissionIdGetData_(stockMission);
  }

  const linkedDays = stockMission
    ? getMissionJourneesGetData_(stockMission, journees)
    : journee
      ? [journee]
      : [];

  if (!journee && linkedDays.length > 0) {
    journee =
      linkedDays.find(function (day) {
        return normalizeStatusGetData_(day.statut) === "en_cours";
      }) ||
      linkedDays.find(function (day) {
        return (
          !isClosedStatusGetData_(day) &&
          !isCancelledStatusGetData_(day)
        );
      }) ||
      linkedDays[0] ||
      null;

    journeeId = journee ? String(journee.journee_id || "").trim() : "";
  }

  if (journee && !journeeId) {
    journeeId = String(journee.journee_id || "").trim();
  }

  return {
    stock_mission_id: stockMissionId,
    mission_id: stockMissionId,
    journee_id: journeeId,
    stockMission,
    journee,
    linkedDays
  };
}

export function findStockMissionForStockOrEventIdGetData_(id, missionsStock) {
  const safeId = String(id || "").trim();

  if (!safeId) return null;

  return (
    missionsStock.find(function (mission) {
      return getStockMissionIdGetData_(mission) === safeId;
    }) ||
    missionsStock.find(function (mission) {
      return getStockMissionEventIdGetData_(mission) === safeId;
    }) ||
    null
  );
}

export function isValidPaidTransactionForVenteRapideGetData_(transaction) {
  if (!transaction || isCancelledStatusGetData_(transaction)) return false;

  const statut = normalizeStatusGetData_(transaction.statut);
  const paiementStatut = normalizeStatusGetData_(transaction.paiement_statut);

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
      "sumup_lance",
      "partiellement_paye",
      "paiement_en_attente",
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
      "validée",
      "validé",
      "cloture",
      "cloturee",
      "clôture",
      "clôturée"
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
    ].indexOf(paiementStatut) >= 0
  ) {
    return true;
  }

  return false;
}

export function buildVenteRapideResumeGetData_(transactions) {
  const safeTransactions = Array.isArray(transactions)
    ? transactions
    : [];

  const caJourTtc = safeTransactions.reduce(function (sum, transaction) {
    return sum + getTransactionAmountGetData_(transaction);
  }, 0);

  const byPayment = safeTransactions.reduce(function (acc, transaction) {
    const mode = String(transaction.mode_paiement || "AUTRE").trim().toUpperCase() || "AUTRE";
    const fields = [transaction.montant_esp, transaction.montant_cb, transaction.montant_chq];
    const hasBreakdown = fields.some(function (value) { return value !== "" && value != null; });
    const values = mode === "MIXTE" && hasBreakdown
      ? { ESP: transaction.montant_esp, CB: transaction.montant_cb, CHQ: transaction.montant_chq }
      : mode === "MIXTE"
        ? { MIXTE: getTransactionAmountGetData_(transaction) }
        : (function () { var value = {}; value[mode] = getTransactionAmountGetData_(transaction); return value; })();

    Object.keys(values).forEach(function (key) {
      acc[key] = roundAmountGetData_(toNumberGetData_(acc[key], 0) + toNumberGetData_(values[key], 0));
    });

    return acc;
  }, {});

  return {
    ca_jour_ttc: roundAmountGetData_(caJourTtc),
    ca_total_ttc: roundAmountGetData_(caJourTtc),
    total_encaisse_ttc: roundAmountGetData_(caJourTtc),
    nb_transactions: safeTransactions.length,
    tickets_count: safeTransactions.length,
    by_payment: byPayment,
    ventes_en_attente_sync: 0,
    total_pending_sync: 0
  };
}

export function getStockMissionIdGetData_(mission) {
  return String(
    mission &&
    (
      mission.mission_id ||
      mission.stock_mission_id ||
      mission.mission_stock_id ||
      ""
    )
  ).trim();
}

export function getStockMissionEventIdGetData_(mission) {
  return String(
    mission &&
    (
      mission.evenement_id ||
      mission.event_id ||
      mission.mission_vente_id ||
      ""
    )
  ).trim();
}

export function getMissionJourneesGetData_(mission, journees) {
  const stockMissionId = getStockMissionIdGetData_(mission);
  const eventId = getStockMissionEventIdGetData_(mission);

  return journees
    .filter(function (journee) {
      return !isHistoricalDayGetData_(journee);
    })
    .filter(function (journee) {
      return !isCancelledStatusGetData_(journee);
    })
    .filter(function (journee) {
      return (
        String(journee.stock_mission_id || "").trim() === stockMissionId ||
        String(journee.mission_stock_id || "").trim() === stockMissionId ||
        String(journee.mission_id || "").trim() === stockMissionId ||
        String(journee.evenement_id || "").trim() === stockMissionId ||
        Boolean(eventId && String(journee.mission_id || "").trim() === eventId) ||
        Boolean(eventId && String(journee.evenement_id || "").trim() === eventId)
      );
    })
    .sort(function (a, b) {
      return String(a.date || "").localeCompare(String(b.date || ""));
    });
}

export function getTransactionAmountGetData_(transaction) {
  return toNumberGetData_(
    transaction.total_encaisse_ttc ??
      transaction.total_encaisse ??
      transaction.total_catalogue_ttc ??
      transaction.total_catalogue,
    0
  );
}

export function isCancelledStatusGetData_(item) {
  const statut = normalizeStatusGetData_(
    item &&
    (
      item.statut ||
      item.paiement_statut ||
      item.status ||
      ""
    )
  );

  return [
    "annule",
    "annulee",
    "annulé",
    "annulée",
    "refuse",
    "refusee",
    "refusé",
    "refusée"
  ].indexOf(statut) >= 0;
}

export function isClosedStatusGetData_(item) {
  const statut = normalizeStatusGetData_(item && item.statut);

  return [
    "cloture",
    "cloturee",
    "clôture",
    "clôturée",
    "termine",
    "terminee",
    "terminé",
    "terminée"
  ].indexOf(statut) >= 0;
}

export function isHistoricalSourceGetData_(item) {
  return String(item && item.source || "")
    .trim()
    .toUpperCase() === "SAISIE_HISTORIQUE";
}

export function isHistoricalDayGetData_(journee) {
  const journeeId = String(journee && journee.journee_id || "").trim();
  const eventId = String(journee && (journee.evenement_id || journee.mission_id) || "").trim();
  const stockMissionId = String(journee && (journee.stock_mission_id || journee.mission_stock_id) || "").trim();

  return (
    isHistoricalSourceGetData_(journee) ||
    journeeId.indexOf("J_HIST_") === 0 ||
    eventId.indexOf("EVT_HIST_") === 0 ||
    stockMissionId.indexOf("MST_HIST_") === 0
  );
}

export function roundAmountGetData_(value) {
  return Math.round((toNumberGetData_(value, 0) + Number.EPSILON) * 100) / 100;
}

export function toNumberGetData_(value, fallback) {
  if (typeof value === "number" && isFinite(value)) return value;

  const normalized = String(value ?? "")
    .trim()
    .replace(/\s/g, "")
    .replace(",", ".");

  if (!normalized) return fallback;

  const number = Number(normalized);

  return isFinite(number) ? number : fallback;
}

export function normalizeStatusGetData_(value) {
  return normalizeKeyGetData_(value);
}

export function normalizeKeyGetData_(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-\s]+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

export function isValidClotureTransaction_(tx) {
  const norm = function (value) {
    return String(value || "").trim().toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  };
  const status = norm(tx && tx.statut);
  const paymentStatus = norm(tx && tx.paiement_statut);
  const badStatus = ["annule", "refuse", "rembourse", "attente"];
  if (badStatus.some(function (word) { return status.indexOf(word) >= 0; })) return false;
  if (["annule", "refuse", "rembourse", "attente", "lance"].some(function (word) {
    return paymentStatus.indexOf(word) >= 0;
  })) return false;
  return true;
}

export function hasCompleteClotureTicketDetail_(tx) {
  if (Array.isArray(tx.lignes) && tx.lignes.length > 0) {
    return tx.lignes.every(function (line) { return Boolean(line && line.sku_id); });
  }
  let details = tx.detail_ticket;
  if (typeof details === "string") {
    try { details = JSON.parse(details); }
    catch (_error) { return false; }
  }
  if (!Array.isArray(details) || !details.length) return false;
  return details.every(function (item) {
    if (!item || typeof item !== "object") return false;
    if (item.type === "box") {
      return Array.isArray(item.composition) && item.composition.length > 0 &&
        item.composition.every(function (part) { return Boolean(part && part.sku_id); });
    }
    return Boolean(item.sku_id);
  });
}
