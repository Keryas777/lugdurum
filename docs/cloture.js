(() => {
  "use strict";

  /*
    Clôture V11 :
    - Charge lugdurum-api.js avant ce fichier.
    - Source prioritaire : Google Sheets via getClotureData(), fallback getCoreData().
    - Lit missions_stock, missions_vente, journees_vente, transactions,
      ventes_lignes, frais, mouvements_stock et clotures_journees.
    - Clôture : salon_id reste une clé historique ; les champs V2
      cloture_id, journee_id, mission_id, stock_mission_id et date sont écrits.
    - Le détail stock compté est écrit dans mouvements_stock via CLOTURE_COMPTE.
    - Les stocks initiaux sont lus dans mouvements_stock :
      PREPARATION / REPORT_CLOTURE / REAPPRO.
    - Compatible ancien cache local stock_preparations si présent.
    - Corrige l’identifiant des mouvements : mouvement_stock_id.
  */

  const LEGACY_CURRENT_USER = {
    user_id: "U_JEROME",
    nom: "Jérôme",
    capabilities: ["physical_stock_count"]
  };

  const getCurrentUser = () => window.LugdurumUsers
    ? window.LugdurumUsers.getCurrent?.() || null
    : LEGACY_CURRENT_USER;
  const canCountPhysicalStock = () =>
    getCurrentUser()?.capabilities?.includes("physical_stock_count") === true;
  const routeParams = new URLSearchParams(window.location?.search || "");
  const routeUserId = String(routeParams.get("user_id") || "").trim();
  const ROUTE_CONTEXT_MISMATCH = Boolean(routeUserId && routeUserId !== String(getCurrentUser()?.user_id || "").trim());
  const ROUTE_CONTEXT = !ROUTE_CONTEXT_MISMATCH && routeParams.get("journee_id")
    ? {
        journee_id: String(routeParams.get("journee_id") || "").trim(),
        mission_id: String(routeParams.get("mission_id") || routeParams.get("event_id") || "").trim(),
        stock_mission_id: String(routeParams.get("stock_mission_id") || "").trim()
      }
    : null;

  const STORAGE_KEYS = {
    events: "lugdurum_evenements",
    stockMissions: "lugdurum_missions_stock",
    journees: "lugdurum_journees",

    activeMissionId: "lugdurum_active_mission_id",
    activeStockMissionId: "lugdurum_active_stock_mission_id",
    activeJourneeId: "lugdurum_active_journee_id",
    preparationContext: "lugdurum_preparation_context",

    pendingTransactions: "lugdurum_pending_transactions",
    closureIgnoredLegacy: "lugdurum_cloture_legacy_tests_ignores",
    closureSnapshot: "lugdurum_cloture_snapshot_v1",
    transactionsCache: "lugdurum_transactions_cache",
    transactionsBackup: "lugdurum_transactions_backup",
    ventesLignes: "lugdurum_ventes_lignes_cache",

    frais: "lugdurum_frais",
    mouvementsStock: "lugdurum_mouvements_stock",
    clotures: "lugdurum_clotures",

    stockCarryovers: "lugdurum_stock_carryovers",

    legacyStockPreparations: "lugdurum_stock_preparations",
    legacyStockPreparationLines: "lugdurum_stock_preparation_lignes"
  };

  const MOVEMENT_TYPES = {
    PREPARATION: "PREPARATION",
    REAPPRO: "REAPPRO",
    REPORT_CLOTURE: "REPORT_CLOTURE",
    CLOTURE_COMPTE: "CLOTURE_COMPTE"
  };

  const PAYMENT_LABELS = {
    ESP: "Espèces",
    ESPECES: "Espèces",
    CHQ: "Chèque",
    CHEQUE: "Chèque",
    CB: "Carte bancaire",
    WEBAPP_ESPECES: "Espèces",
    WEBAPP_CHEQUE: "Chèque",
    WEBAPP_CB_MANUEL: "CB manuel",
    HISTORIQUE: "Historique",
    SUMUP: "SumUp",
    MANUEL: "Manuel"
  };

  const CORE_TABLES = [
    "missions",
    "missionsStock",
    "journees",
    "transactions",
    "frais",
    "mouvementsStock",
    "clotures"
  ];

  const state = {
    mission: null,
    journee: null,
    eventItem: null,
    linkedDays: [],
    nextDay: null,

    events: [],
    stockMissions: [],
    journees: [],
    allTransactions: [],
    ventesLignes: [],
    transactions: [],
    frais: [],
    mouvementsStock: [],
    mouvementsStockFromServer: false,
    clotures: [],

    stockRows: [],
    counts: new Map(),
    existingClosure: null,

    isSaving: false,
    writeUncertain: false,
    dataLoaded: false,
    hasEditedCounts: false
  };

  const els = {
    closeStatusLabel: document.getElementById("closeStatusLabel"),
    closeHeroTitle: document.getElementById("closeHeroTitle"),
    closeMissionMeta: document.getElementById("closeMissionMeta"),
    closeRevenue: document.getElementById("closeRevenue"),
    closeTickets: document.getElementById("closeTickets"),
    closeStockGap: document.getElementById("closeStockGap"),

    noContextPanel: document.getElementById("noContextPanel"),
    salesPanel: document.getElementById("salesPanel"),
    stockPanel: document.getElementById("stockPanel"),
    feesPanel: document.getElementById("feesPanel"),
    finalPanel: document.getElementById("finalPanel"),

    paymentSummary: document.getElementById("paymentSummary"),
    stockInitialTotal: document.getElementById("stockInitialTotal"),
    stockSoldTotal: document.getElementById("stockSoldTotal"),
    stockTheoryTotal: document.getElementById("stockTheoryTotal"),
    stockCountedTotal: document.getElementById("stockCountedTotal"),
    stockCloseRows: document.getElementById("stockCloseRows"),
    feesSummary: document.getElementById("feesSummary"),

    fillTheoreticalBtn: document.getElementById("fillTheoreticalBtn"),
    clearCountsBtn: document.getElementById("clearCountsBtn"),
    saveDraftBtn: document.getElementById("saveDraftBtn"),
    closeDayBtn: document.getElementById("closeDayBtn"),
    carryNextDayBtn: document.getElementById("carryNextDayBtn"),
    closedDayActions: document.getElementById("closedDayActions"),
    closedDayMessage: document.getElementById("closedDayMessage"),
    closeNoteInput: document.getElementById("closeNoteInput"),
    closeStatus: document.getElementById("closeStatus"),
    mixedPartialClosureAlert: document.getElementById("mixedPartialClosureAlert"),
    closeDataFreshness: document.getElementById("closeDataFreshness"),
    legacyRecoveryPanel: document.getElementById("legacyRecoveryPanel")
  };

  const api = () => window.LugdurumAPI || null;
  const hasApi = () => Boolean(api());

  const formatCurrency = (value) =>
    new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: Number(value || 0) % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    }).format(Number(value || 0));

  const formatDate = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric"
  });

  const safeLocalGet = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };

  const safeLocalSet = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Cache non critique.
    }
  };

  const safeLocalRemove = (key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // Cache non critique.
    }
  };

  const readJson = (key, fallback) => {
    try {
      const raw = safeLocalGet(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };

  const writeJson = (key, value) => {
    safeLocalSet(key, JSON.stringify(value));
  };

  const getArray = (key) => {
    const value = readJson(key, []);
    return Array.isArray(value) ? value : [];
  };

  const getObject = (key) => {
    const value = readJson(key, {});
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  const escapeAttr = (value) =>
    escapeHtml(value).replaceAll("`", "&#096;");

  const toNumber = (value, fallback = 0) => {
    if (typeof value === "number" && Number.isFinite(value)) return value;

    const normalized = String(value ?? "")
      .trim()
      .replace(/\s/g, "")
      .replace(",", ".");

    if (!normalized) return fallback;

    const number = Number(normalized);
    return Number.isFinite(number) ? number : fallback;
  };

  const formatAmount = (value) =>
    Math.round((toNumber(value, 0) + Number.EPSILON) * 100) / 100;

  const parseLocalDate = (value) => {
    if (!value) return null;
    return new Date(`${String(value).slice(0, 10)}T12:00:00`);
  };

  const formatDisplayDate = (isoDate) => {
    const date = parseLocalDate(isoDate);
    if (!date) return "Date inconnue";
    return formatDate.format(date);
  };

  const normalizeStatus = (value) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

  const normalizeMovementType = (value) =>
    String(value || "").trim().toUpperCase();

  const isCancelledStatus = (item) => {
    const status = normalizeStatus(item?.statut || item?.paiement_statut);

    return [
      "annule",
      "annulee",
      "refuse",
      "refusee",
      "rembourse",
      "remboursee"
    ].includes(status);
  };

  const isActiveMovement = (movement) => !isCancelledStatus(movement);

  // Même exclusion que le CA partagé de vente rapide. Ne PAS changer
  // isCancelledStatus, également utilisé pour les missions et mouvements.
  const isInvalidSaleTransaction = (transaction) => {
    const status = normalizeStatus(transaction?.statut);
    const paymentStatus = normalizeStatus(transaction?.paiement_statut);

    return (
      status.includes("annule") ||
      status.includes("refuse") ||
      status.includes("rembourse") ||
      status.includes("attente") ||
      status.includes("partiellement_paye") ||
      paymentStatus.includes("annule") ||
      paymentStatus.includes("refuse") ||
      paymentStatus.includes("rembourse") ||
      paymentStatus.includes("attente") ||
      paymentStatus.includes("partiellement_paye") ||
      paymentStatus.includes("lance")
    );
  };

  const normalizeSkuId = (line) =>
    String(line.sku_id || line.sku || "").trim();

  const normalizeParfumCode = (line, skuId = "") =>
    String(
      line.parfum_code ||
      line.code ||
      (skuId ? skuId.split("_")[0] : "")
    )
      .trim()
      .toUpperCase();

  const normalizeFormatCl = (line, skuId = "") =>
    toNumber(
      line.format_cl,
      skuId && skuId.includes("_") ? toNumber(skuId.split("_")[1], 0) : 0
    );

  const mergeById = (arrays, idKey) => {
    const map = new Map();

    arrays.flat().forEach((item) => {
      if (!item || typeof item !== "object") return;

      const id = String(item[idKey] || "").trim();
      if (!id) return;

      const existing = map.get(id);

      if (!existing) {
        map.set(id, item);
        return;
      }

      const existingUpdated = String(existing.updated_at || existing.date_cloture || existing.created_at || "");
      const itemUpdated = String(item.updated_at || item.date_cloture || item.created_at || "");

      if (itemUpdated >= existingUpdated) {
        map.set(id, item);
      }
    });

    return [...map.values()];
  };

  const setStatus = (message, type = "") => {
    if (!els.closeStatus) return;

    els.closeStatus.textContent = message;
    els.closeStatus.className = "closeStatus";

    if (type) {
      els.closeStatus.classList.add(type);
    }
  };

  const renderDataFreshness = (message = "") => {
    if (!els.closeDataFreshness) return;
    els.closeDataFreshness.textContent = message ||
      (state.dataLoaded
        ? "Données de vente vérifiées depuis Google Sheets"
        : "Stock en cache local provisoire · vérification des ventes en cours");
    els.closeDataFreshness.classList.toggle("isVerified", state.dataLoaded && !message);
  };

  const setSaving = (isSaving) => {
    state.isSaving = isSaving;

    renderClosureActions();
  };

  const getPendingWritesCount = () => {
    if (hasApi() && typeof api().getPendingWritesCount === "function") {
      return toNumber(api().getPendingWritesCount(), 0);
    }

    return 0;
  };

  const getActiveIds = () => {
    if (ROUTE_CONTEXT_MISMATCH) return { missionId: "", journeeId: "" };
    const context = getObject(STORAGE_KEYS.preparationContext);
    const journeeId = ROUTE_CONTEXT?.journee_id || safeLocalGet(STORAGE_KEYS.activeJourneeId) ||
      context.journee_id || "";
    const linkedDay = state.journees.find((day) =>
      String(day.journee_id || "") === String(journeeId));
    const linkedStockId = String(
      linkedDay?.stock_mission_id || linkedDay?.mission_stock_id || ""
    ).trim();
    // Le vieux champ mission_id peut désigner l'évènement d'origine.
    const legacyId = String(
      context.mission_id || safeLocalGet(STORAGE_KEYS.activeMissionId) || ""
    ).trim();
    const legacyStockId = state.stockMissions.some((mission) =>
      String(mission.mission_id || "") === legacyId) ? legacyId : "";
    return {
      missionId: ROUTE_CONTEXT
        ? String(ROUTE_CONTEXT.stock_mission_id || linkedStockId || "").trim()
        : safeLocalGet(STORAGE_KEYS.activeStockMissionId) || context.stock_mission_id || linkedStockId || legacyStockId,
      journeeId
    };
  };

  const getEventId = (eventItem) =>
    String(eventItem?.evenement_id || eventItem?.mission_id || "").trim();

  const getDayEventId = (journee) =>
    String(
      journee?.mission_id ||
      journee?.evenement_id ||
      journee?.mission_vente_id ||
      ""
    ).trim();

  const getEventById = (eventId) =>
    state.events.find((eventItem) => getEventId(eventItem) === String(eventId || "")) ||
    null;

  const getDayTitle = (journee) => {
    if (!journee) return "Journée inconnue";

    const eventItem = getEventById(getDayEventId(journee));

    if (!eventItem) return journee.jour_label || "Journée";

    if (eventItem.date_debut === eventItem.date_fin) {
      return eventItem.nom;
    }

    return `${eventItem.nom} — ${journee.jour_label || "Journée"}`;
  };

  const getMissionJournees = (missionId) =>
    state.journees
      .filter((journee) => {
        const explicitStockId = String(
          journee.stock_mission_id || journee.mission_stock_id || ""
        ).trim();
        return explicitStockId === missionId;
      })
      .filter((journee) => !isCancelledStatus(journee))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const getExistingClosure = (journeeId) =>
    state.clotures.find((cloture) => {
      return (
        String(cloture.salon_id || "") === journeeId ||
        String(cloture.journee_id || "") === journeeId
      );
    }) || null;

  const getTransactionsForDay = (journeeId) =>
    state.allTransactions.filter((transaction) => {
      return (
        String(transaction.journee_id || "") === journeeId &&
        !isInvalidSaleTransaction(transaction)
      );
    });

  const getTransactionTotal = (transaction) =>
    toNumber(
      transaction.total_encaisse_ttc,
      toNumber(transaction.total_encaisse, toNumber(transaction.total_catalogue_ttc, 0))
    );

  const getPaymentKey = (transaction) =>
    String(
      transaction.paiement_provider ||
      transaction.mode_paiement ||
      transaction.source ||
      "MANUEL"
    )
      .trim()
      .toUpperCase();

  const getPaymentSummary = () => {
    return state.transactions.reduce((map, transaction) => {
      if (String(transaction.mode_paiement || "").toUpperCase() === "MIXTE" && window.LugdurumPayment) {
        const breakdown = window.LugdurumPayment.getBreakdown(transaction);
        [["ESP", breakdown.ESP], ["CB", breakdown.CB], ["CHQ", breakdown.CHQ]].forEach(([key, cents]) => {
          if (cents <= 0) return;
          const current = map.get(key) || { key, label: PAYMENT_LABELS[key] || key, total: 0, count: 0 };
          current.total += cents / 100;
          current.count += 1;
          map.set(key, current);
        });
        return map;
      }
      const key = getPaymentKey(transaction);
      const current = map.get(key) || {
        key,
        label: PAYMENT_LABELS[key] || key,
        total: 0,
        count: 0
      };

      current.total += getTransactionTotal(transaction);
      current.count += 1;

      map.set(key, current);
      return map;
    }, new Map());
  };

  const getPaymentBucketsForSheet = () => {
    const summary = [...getPaymentSummary().values()];

    return summary.reduce(
      (totals, payment) => {
        const key = String(payment.key || "").toUpperCase();

        if (["ESP", "ESPECES", "WEBAPP_ESPECES"].includes(key)) {
          totals.especes += payment.total;
          return totals;
        }

        if (["CB", "SUMUP", "WEBAPP_CB_MANUEL", "HISTORIQUE"].includes(key)) {
          totals.cb += payment.total;
          return totals;
        }

        totals.autre += payment.total;
        return totals;
      },
      {
        especes: 0,
        cb: 0,
        autre: 0
      }
    );
  };

  const getTransactionLineIdsForDay = () =>
    new Set(state.transactions.map((transaction) => transaction.transaction_id).filter(Boolean));

  const getRemoteSaleLinesForDay = () => {
    const transactionIds = getTransactionLineIdsForDay();

    // Ne jamais soustraire le stock d'un ticket exclu/annulé seulement
    // parce qu'une ancienne ligne conserve le même journee_id.
    // La relation ventes_lignes.transaction_id est la source de vérité.
    return state.ventesLignes
      .filter((line) => !isCancelledStatus(line))
      .filter((line) => {
        const transactionId = String(line.transaction_id || "").trim();
        return Boolean(transactionId) && transactionIds.has(transactionId);
      });
  };

  const addSoldQuantity = (map, rawLine) => {
    const skuId = normalizeSkuId(rawLine);

    if (!skuId) return;

    const parfumCode = normalizeParfumCode(rawLine, skuId);
    const formatCl = normalizeFormatCl(rawLine, skuId);

    const current = map.get(skuId) || {
      sku_id: skuId,
      parfum_code: parfumCode,
      parfum_nom: String(rawLine.parfum_nom || rawLine.nom || rawLine.name || parfumCode).trim(),
      format_cl: formatCl,
      quantite_vendue: 0
    };

    current.quantite_vendue += toNumber(rawLine.quantite, toNumber(rawLine.qty, 0));

    map.set(skuId, current);
  };

  const parseDetailTicket = (transaction) => {
    const detail = transaction?.detail_ticket;

    if (Array.isArray(detail)) return detail;

    if (typeof detail === "string" && detail.trim()) {
      try {
        const parsed = JSON.parse(detail);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }

    return [];
  };

  const getSoldMap = () => {
    const map = new Map();
    const remoteLines = getRemoteSaleLinesForDay();
    const remoteTransactionIds = new Set(
      remoteLines.map((line) => String(line.transaction_id || "").trim()).filter(Boolean)
    );

    remoteLines.forEach((line) => addSoldQuantity(map, line));

    state.transactions.forEach((transaction) => {
      if (
        transaction.transaction_id &&
        remoteTransactionIds.has(String(transaction.transaction_id))
      ) {
        return;
      }

      if (Array.isArray(transaction.lignes) && transaction.lignes.length > 0) {
        transaction.lignes.forEach((line) => addSoldQuantity(map, line));
        return;
      }

      parseDetailTicket(transaction).forEach((item) => {
        if (item.type === "bottle") {
          addSoldQuantity(map, item);
          return;
        }

        if (item.type === "box" && Array.isArray(item.composition)) {
          item.composition.forEach((product) => {
            addSoldQuantity(map, {
              ...product,
              quantite: 1
            });
          });
          return;
        }

        if (item.sku_id && item.quantite) {
          addSoldQuantity(map, item);
        }
      });
    });

    return map;
  };

  const getMovementQuantity = (movement) =>
    toNumber(
      movement.quantite,
      toNumber(
        movement.quantite_preparee,
        toNumber(movement.stock_initial, toNumber(movement.quantity, toNumber(movement.qty, 0)))
      )
    );

  const addStockLineToMap = (map, rawLine, quantityField) => {
    const skuId = normalizeSkuId(rawLine);

    if (!skuId) return;

    const parfumCode = normalizeParfumCode(rawLine, skuId);
    const formatCl = normalizeFormatCl(rawLine, skuId);
    const quantity =
      quantityField === "stock_initial"
        ? toNumber(rawLine.stock_initial, getMovementQuantity(rawLine))
        : getMovementQuantity(rawLine);

    const current = map.get(skuId) || {
      sku_id: skuId,
      parfum_code: parfumCode,
      parfum_nom: String(rawLine.parfum_nom || rawLine.nom || rawLine.name || parfumCode).trim(),
      format_cl: formatCl,
      ordre_affichage: toNumber(rawLine.ordre_affichage, 9999),
      stock_initial: 0,
      reappro: 0
    };

    current[quantityField] += quantity;
    current.ordre_affichage = Math.min(
      current.ordre_affichage,
      toNumber(rawLine.ordre_affichage, current.ordre_affichage)
    );

    map.set(skuId, current);
  };

  const getCurrentDayReportMovements = () => {
    const missionId = String(state.mission?.mission_id || "");
    const journeeId = String(state.journee?.journee_id || "");

    return state.mouvementsStock
      .filter(isActiveMovement)
      .filter((movement) => {
        const type = normalizeMovementType(movement.type_mouvement || movement.type);
        const movementMissionId = String(movement.stock_mission_id || movement.mission_id || "");
        const movementJourneeId = String(movement.journee_id || "");
        const toJourneeId = String(movement.to_journee_id || movement.journee_destination_id || "");

        return (
          movementMissionId === missionId &&
          [MOVEMENT_TYPES.REPORT_CLOTURE, "REPORT", "STOCK_REPORT"].includes(type) &&
          (toJourneeId === journeeId || movementJourneeId === journeeId)
        );
      });
  };

  const getPreparationMovements = () => {
    const missionId = String(state.mission?.mission_id || "");
    const journeeId = String(state.journee?.journee_id || "");

    return state.mouvementsStock
      .filter(isActiveMovement)
      .filter((movement) => {
        const type = normalizeMovementType(movement.type_mouvement || movement.type);
        const movementMissionId = String(movement.stock_mission_id || movement.mission_id || "");
        const movementJourneeId = String(movement.journee_id || "");

        return (
          movementMissionId === missionId &&
          type === MOVEMENT_TYPES.PREPARATION &&
          (!movementJourneeId || movementJourneeId === journeeId)
        );
      });
  };

  const getReapproMovements = () => {
    const missionId = String(state.mission?.mission_id || "");
    const journeeId = String(state.journee?.journee_id || "");

    return state.mouvementsStock
      .filter(isActiveMovement)
      .filter((movement) => {
        const type = normalizeMovementType(movement.type_mouvement || movement.type);
        const movementMissionId = String(movement.stock_mission_id || movement.mission_id || "");
        const movementJourneeId = String(movement.journee_id || "");

        return (
          movementMissionId === missionId &&
          ["REAPPRO", "REAPPROVISIONNEMENT"].includes(type) &&
          (!movementJourneeId || movementJourneeId === journeeId)
        );
      });
  };

  const getClosureCountMovements = () => {
    const missionId = String(state.mission?.mission_id || "");
    const journeeId = String(state.journee?.journee_id || "");

    return state.mouvementsStock
      .filter(isActiveMovement)
      .filter((movement) => {
        const type = normalizeMovementType(movement.type_mouvement || movement.type);
        const movementMissionId = String(movement.stock_mission_id || movement.mission_id || "");
        const movementJourneeId = String(movement.journee_id || "");

        return (
          movementMissionId === missionId &&
          movementJourneeId === journeeId &&
          type === MOVEMENT_TYPES.CLOTURE_COMPTE
        );
      });
  };

  const getLegacyPreparationLines = () => {
    const missionId = String(state.mission?.mission_id || "");
    const preparations = getArray(STORAGE_KEYS.legacyStockPreparations);
    const lines = getArray(STORAGE_KEYS.legacyStockPreparationLines);

    const preparation =
      preparations
        .filter((item) => item.mission_id === missionId || item.stock_mission_id === missionId)
        .sort((a, b) =>
          String(b.updated_at || b.created_at || "").localeCompare(
            String(a.updated_at || a.created_at || "")
          )
        )[0] || null;

    if (!preparation) return [];

    if (Array.isArray(preparation.lignes) && preparation.lignes.length > 0) {
      return preparation.lignes;
    }

    return lines.filter((line) => {
      return (
        line.stock_preparation_id === preparation.stock_preparation_id ||
        line.mission_id === missionId ||
        line.stock_mission_id === missionId
      );
    });
  };

  const getLegacyCarryoverLines = () => {
    if (!state.journee) return [];

    const journeeId = state.journee.journee_id;

    return getArray(STORAGE_KEYS.stockCarryovers)
      .filter((item) => item.to_journee_id === journeeId)
      .flatMap((item) => Array.isArray(item.lignes) ? item.lignes : []);
  };

  const buildInitialStockMap = () => {
    const map = new Map();

    const reportMovements = getCurrentDayReportMovements();

    if (reportMovements.length > 0) {
      reportMovements.forEach((movement) => {
        addStockLineToMap(map, movement, "stock_initial");
      });
    } else {
      const preparationMovements = getPreparationMovements();

      if (preparationMovements.length > 0) {
        preparationMovements.forEach((movement) => {
          addStockLineToMap(map, movement, "stock_initial");
        });
      } else {
        getLegacyPreparationLines().forEach((line) => {
          addStockLineToMap(
            map,
            {
              ...line,
              quantite:
                line.quantite_preparee ??
                line.quantite_emportee ??
                line.quantite ??
                line.quantity ??
                line.qty
            },
            "stock_initial"
          );
        });
      }

      getLegacyCarryoverLines().forEach((line) => {
        addStockLineToMap(
          map,
          {
            ...line,
            quantite: line.stock_initial ?? line.quantite ?? line.qty
          },
          "stock_initial"
        );
      });
    }

    getReapproMovements().forEach((movement) => {
      addStockLineToMap(map, movement, "reappro");
    });

    return map;
  };

  const buildStockRows = () => {
    if (!state.mission) return [];

    const soldMap = getSoldMap();
    const stockMap = buildInitialStockMap();
    const rowsBySku = new Map();

    stockMap.forEach((line, skuId) => {
      const sold = soldMap.get(skuId);

      rowsBySku.set(skuId, {
        ...line,
        quantite_vendue: sold ? sold.quantite_vendue : 0
      });
    });

    soldMap.forEach((sold, skuId) => {
      if (rowsBySku.has(skuId)) return;

      rowsBySku.set(skuId, {
        sku_id: skuId,
        parfum_code: sold.parfum_code,
        parfum_nom: sold.parfum_nom || sold.parfum_code,
        format_cl: sold.format_cl,
        ordre_affichage: 9999,
        stock_initial: 0,
        reappro: 0,
        quantite_vendue: sold.quantite_vendue
      });
    });

    return [...rowsBySku.values()]
      .map((row) => {
        const stockTheorique = row.stock_initial + row.reappro - row.quantite_vendue;

        return {
          ...row,
          stock_theorique: stockTheorique
        };
      })
      .sort((a, b) => {
        const byFormat = b.format_cl - a.format_cl;
        if (byFormat !== 0) return byFormat;

        const byOrder = a.ordre_affichage - b.ordre_affichage;
        if (byOrder !== 0) return byOrder;

        return String(a.parfum_code).localeCompare(String(b.parfum_code));
      });
  };

  const restoreExistingCounts = () => {
    state.counts = new Map();

    if (!state.existingClosure) {
      return;
    }

    const stockLines = Array.isArray(state.existingClosure.stock_lignes)
      ? state.existingClosure.stock_lignes
      : [];

    if (stockLines.length > 0) {
      stockLines.forEach((line) => {
        if (!line.sku_id) return;

        const value = toNumber(line.stock_compte, NaN);

        if (Number.isFinite(value)) {
          state.counts.set(line.sku_id, value);
        }
      });
    } else {
      getClosureCountMovements().forEach((movement) => {
        const skuId = normalizeSkuId(movement);
        if (!skuId) return;

        const value = getMovementQuantity(movement);

        if (Number.isFinite(value)) {
          state.counts.set(skuId, value);
        }
      });
    }

    if (state.existingClosure.note && els.closeNoteInput) {
      els.closeNoteInput.value = state.existingClosure.note;
    }
  };

  const getCountedValue = (skuId) => {
    if (!state.counts.has(skuId)) return "";
    return state.counts.get(skuId);
  };

  const getStockTotals = () => {
    return state.stockRows.reduce(
      (totals, row) => {
        const counted = getCountedValue(row.sku_id);

        totals.initial += row.stock_initial;
        totals.sold += row.quantite_vendue;
        totals.theory += row.stock_theorique;

        if (counted !== "") {
          totals.counted += Number(counted);
          totals.hasCounted += 1;
          totals.gap += Number(counted) - row.stock_theorique;
        }

        return totals;
      },
      {
        initial: 0,
        sold: 0,
        theory: 0,
        counted: 0,
        hasCounted: 0,
        gap: 0
      }
    );
  };

  const getFraisForContext = () => {
    if (!state.mission || !state.journee) return [];

    const stockId = String(state.mission.mission_id || "").trim();
    const dayId = String(state.journee.journee_id || "").trim();
    const eventId = getDayEventId(state.journee);
    return state.frais.filter((item) => {
      if (isCancelledStatus(item)) return false;
      const feeDayId = String(item.journee_id || "").trim();
      const feeStockId = String(item.stock_mission_id || "").trim();
      const feeEventId = String(item.mission_id || item.evenement_id || "").trim();
      if (feeDayId && feeDayId !== dayId) return false;
      if (feeStockId) return feeStockId === stockId;
      if (feeDayId) return true;
      // Compatibilité des frais historiques attachés à la mission de stock.
      return Boolean(feeEventId && (feeEventId === eventId || feeEventId === stockId));
    });
  };

  const getFraisTotal = () =>
    getFraisForContext().reduce((sum, item) => {
      return sum + toNumber(item.montant_ttc, toNumber(item.montant, toNumber(item.prix, 0)));
    }, 0);

  const setPanelHidden = (element, hidden) => {
    if (element) element.hidden = hidden;
  };

  const renderNoContext = () => {
    const hasContext = Boolean(state.mission && state.journee);

    setPanelHidden(els.noContextPanel, hasContext);
    setPanelHidden(els.salesPanel, !hasContext);
    setPanelHidden(els.stockPanel, !hasContext || !canCountPhysicalStock());
    setPanelHidden(els.feesPanel, !hasContext);
    setPanelHidden(els.finalPanel, !hasContext);

    if (hasContext) return;

    els.closeStatusLabel.textContent = "Aucune journée active";
    els.closeHeroTitle.textContent = "Rien à clôturer";
    els.closeMissionMeta.textContent =
      "Crée ou reprends une mission de stock avant de clôturer une journée.";

    els.closeRevenue.textContent = "—";
    els.closeTickets.textContent = "—";
    els.closeStockGap.textContent = "—";
  };

  const getMixedPartialForDay = (journeeId) => {
    try {
      const raw = localStorage.getItem("lugdurum_mixed_payment_partial");
      if (raw === null) return null;
      const record = JSON.parse(raw);
      const transaction = record?.transaction;
      if (!transaction?.transaction_id || transaction.mode_paiement !== "MIXTE" || !transaction.journee_id) {
        return { invalid: true };
      }
      return String(transaction.journee_id) === String(journeeId || "")
        ? { record, transaction } : null;
    } catch (error) {
      return { invalid: true, error };
    }
  };

  const renderMixedPartialWarning = () => {
    const partial = getMixedPartialForDay(state.journee?.journee_id);
    const alert = els.mixedPartialClosureAlert;
    if (!alert) return Boolean(partial);
    alert.hidden = !partial;
    if (partial?.invalid) {
      alert.textContent = "Le dossier local de paiement mixte est illisible. Par sécurité, aucune clôture définitive n’est autorisée tant que son état n’a pas été vérifié dans Diagnostic synchro.";
    } else if (partial) {
      const received = toNumber(partial.transaction.montant_esp, 0) + toNumber(partial.transaction.montant_chq, 0);
      alert.textContent = `Clôture bloquée : un paiement mixte non résolu (transaction ${partial.transaction.transaction_id}) a déjà reçu ${formatCurrency(received)}. Reprends le règlement ou rends effectivement les sommes avant de clôturer cette journée.`;
    }
    return Boolean(partial);
  };

  // Une seule source de vérité pour les boutons et leurs garde-fous.
  // Une clôture partielle (journee OU ligne de clôture) n'est jamais éditable.
  const isDayClosed = () =>
    ["cloture", "cloturee"].includes(normalizeStatus(state.journee?.statut)) ||
    ["cloture", "cloturee"].includes(normalizeStatus(state.existingClosure?.statut));

  const getClosureActionState = () => {
    const hasContext = Boolean(state.mission && state.journee);
    const closed = hasContext && isDayClosed();
    const confirmedClosed = closed && state.dataLoaded &&
      normalizeStatus(state.journee.statut) === "cloture" &&
      normalizeStatus(state.existingClosure?.statut) === "cloturee";
    const pending = getPendingWritesCount() > 0;
    const partial = hasContext && Boolean(getMixedPartialForDay(state.journee.journee_id));
    const canEdit = hasContext && !closed && !state.isSaving && !state.writeUncertain &&
      (state.dataLoaded || !pending);
    const missionId = String(state.mission?.mission_id || "").trim();
    const nextDayId = String(state.nextDay?.journee_id || "").trim();
    const hasNextDay = Boolean(missionId && nextDayId && canCountPhysicalStock());
    const alreadyReported = hasNextDay &&
      getExistingCarryoverMovements(missionId, nextDayId).length > 0;
    const showCarry = confirmedClosed && hasNextDay && !alreadyReported;
    return {
      hasContext, closed, confirmedClosed, pending, partial, canEdit,
      canClose: canEdit && state.dataLoaded && !partial && !pending,
      alreadyReported, showCarry,
      canCarry: showCarry && !state.isSaving && !state.writeUncertain && !pending && !partial
    };
  };

  const renderClosureActions = () => {
    const actions = getClosureActionState();
    els.saveDraftBtn.hidden = !actions.hasContext || actions.closed;
    els.closeDayBtn.hidden = !actions.hasContext || actions.closed;
    els.saveDraftBtn.disabled = !actions.canEdit;
    els.closeDayBtn.disabled = !actions.canClose;
    els.fillTheoreticalBtn.disabled = !actions.canEdit;
    els.clearCountsBtn.disabled = !actions.canEdit;
    els.closeNoteInput.readOnly = !actions.canEdit;
    els.stockCloseRows.querySelectorAll("[data-count-sku]").forEach((input) => {
      input.readOnly = !actions.canEdit;
    });
    els.carryNextDayBtn.hidden = !actions.showCarry;
    els.carryNextDayBtn.disabled = !actions.canCarry;
    els.closedDayActions.hidden = !actions.closed;
    if (actions.closed) {
      els.closedDayMessage.classList.toggle("isSuccess", actions.confirmedClosed);
      els.closedDayMessage.textContent = !actions.confirmedClosed
        ? "Journée déjà clôturée ou état partiel. Vérifie la synchronisation avant toute action sur le stock."
        : actions.alreadyReported
          ? "Journée clôturée. Le stock a déjà été reporté vers la prochaine journée."
          : actions.showCarry
            ? "Journée clôturée. Souhaites-tu conserver le stock pour " + getDayTitle(state.nextDay) + " ?"
            : "Journée clôturée. Consultation en lecture seule.";
    }
  };

  const renderHero = () => {
    if (!state.mission || !state.journee) {
      renderNoContext();
      return;
    }

    const revenue = state.transactions.reduce((sum, transaction) => {
      return sum + getTransactionTotal(transaction);
    }, 0);

    const totals = getStockTotals();
    const eventLabel = getDayTitle(state.journee);

    els.closeStatusLabel.textContent =
      isDayClosed()
        ? "Journée déjà clôturée"
        : "Journée active";

    els.closeHeroTitle.textContent = eventLabel;

    els.closeMissionMeta.textContent =
      `${state.mission.nom || "Mission de stock"} · ${formatDisplayDate(state.journee.date)}`;

    els.closeRevenue.textContent = formatCurrency(revenue);
    els.closeTickets.textContent = String(state.transactions.length);

    els.closeStockGap.textContent =
      totals.hasCounted > 0
        ? `${totals.gap > 0 ? "+" : ""}${totals.gap}`
        : "—";

  };

  const renderPayments = () => {
    const payments = [...getPaymentSummary().values()];

    if (payments.length === 0) {
      els.paymentSummary.innerHTML =
        `<p class="closeEmpty">Aucune vente trouvée pour cette journée.</p>`;
      return;
    }

    const total = payments.reduce((sum, payment) => sum + payment.total, 0);

    els.paymentSummary.innerHTML = `
      <div class="paymentCards">
        ${payments
          .map((payment) => `
            <article class="paymentCard">
              <span>${escapeHtml(payment.label)}</span>
              <strong>${formatCurrency(payment.total)}</strong>
              <small>${payment.count} ticket${payment.count > 1 ? "s" : ""}</small>
            </article>
          `)
          .join("")}
      </div>

      <div class="closeTotalLine">
        <span>Total encaissé</span>
        <strong>${formatCurrency(total)}</strong>
      </div>
    `;
  };

  const renderStockSummary = () => {
    const totals = getStockTotals();
    els.stockInitialTotal.textContent = String(totals.initial);
    els.stockSoldTotal.textContent = String(totals.sold);
    els.stockTheoryTotal.textContent = String(totals.theory);
    els.stockCountedTotal.textContent =
      totals.hasCounted > 0 ? String(totals.counted) : "—";
  };

  const renderStockRows = () => {
    renderStockSummary();

    if (state.stockRows.length === 0) {
      els.stockCloseRows.innerHTML =
        `<p class="closeEmpty">Aucune préparation stock ni vente trouvée pour cette journée.</p>`;
      return;
    }

    els.stockCloseRows.innerHTML = state.stockRows
      .map((row) => {
        const counted = getCountedValue(row.sku_id);
        const gap = counted === "" ? null : Number(counted) - row.stock_theorique;
        const gapClass =
          gap === null
            ? ""
            : gap === 0
              ? "isOk"
              : "isAlert";

        return `
          <article class="stockCloseRow" data-stock-row="${escapeAttr(row.sku_id)}">
            <div class="stockCloseMain">
              <strong>${escapeHtml(row.parfum_code)} ${escapeHtml(row.format_cl)} cL</strong>
              <span>${escapeHtml(row.parfum_nom || row.parfum_code)}</span>
            </div>

            <div class="stockCloseNumbers">
              <span>
                Initial
                <strong>${row.stock_initial}</strong>
              </span>

              <span>
                Vendu
                <strong>${row.quantite_vendue}</strong>
              </span>

              <span>
                Théorique
                <strong>${row.stock_theorique}</strong>
              </span>
            </div>

            <label class="stockCountField">
              <span>Compté</span>
              <input
                type="number"
                inputmode="numeric"
                min="0"
                step="1"
                value="${escapeAttr(counted)}"
                data-count-sku="${escapeAttr(row.sku_id)}"
              />
            </label>

            <div class="stockGap ${gapClass}">
              <span>Écart</span>
              <strong>${gap === null ? "—" : `${gap > 0 ? "+" : ""}${gap}`}</strong>
            </div>
          </article>
        `;
      })
      .join("");
  };

  const renderFees = () => {
    const frais = getFraisForContext();

    if (frais.length === 0) {
      els.feesSummary.innerHTML =
        `<p class="closeEmpty">Aucun frais trouvé pour cette journée ou mission.</p>`;
      return;
    }

    const total = getFraisTotal();

    els.feesSummary.innerHTML = `
      <div class="feesCards">
        ${frais
          .map((item) => {
            const amount = toNumber(item.montant_ttc, toNumber(item.montant, toNumber(item.prix, 0)));

            return `
              <article class="feesCard">
                <span>${escapeHtml(item.categorie || item.type || "Frais")}</span>
                <strong>${formatCurrency(amount)}</strong>
                ${item.note ? `<small>${escapeHtml(item.note)}</small>` : ""}
              </article>
            `;
          })
          .join("")}
      </div>

      <div class="closeTotalLine">
        <span>Total frais</span>
        <strong>${formatCurrency(total)}</strong>
      </div>
    `;
  };

  const renderAll = () => {
    renderNoContext();
    renderMixedPartialWarning();

    if (state.mission && state.journee) {
      renderHero();
      renderPayments();
      renderStockRows();
      renderFees();
    }
    renderClosureActions();
  };

  const buildClosure = (status) => {
    const now = new Date().toISOString();
    const totals = getStockTotals();
    const paymentBuckets = getPaymentBucketsForSheet();

    const revenue = state.transactions.reduce((sum, transaction) => {
      return sum + getTransactionTotal(transaction);
    }, 0);

    const totalReel = paymentBuckets.especes + paymentBuckets.cb + paymentBuckets.autre;

    const paymentSummary = [...getPaymentSummary().values()].map((payment) => ({
      mode_paiement: payment.key,
      libelle: payment.label,
      total_ttc: payment.total,
      nb_transactions: payment.count
    }));

    const salonId = state.journee.journee_id;
    const existingId = state.existingClosure?.cloture_id || "";
    const clotureId =
      existingId ||
      `CLOT_${salonId}`;

    return {
      salon_id: salonId,
      cloture_id: clotureId,

      mission_id: getDayEventId(state.journee),
      stock_mission_id: state.mission.mission_id,
      journee_id: state.journee.journee_id,
      evenement_id: getDayEventId(state.journee),
      date: String(state.journee.date || "").slice(0, 10),

      user_id: getCurrentUser()?.user_id || "",
      user_nom: getCurrentUser()?.nom || "",
      statut: status,

      date_cloture: now,
      especes_comptees: formatAmount(paymentBuckets.especes),
      cb_sumup: formatAmount(paymentBuckets.cb),
      autre_paiement: formatAmount(paymentBuckets.autre),
      total_reel: formatAmount(totalReel),
      total_tickets_calcule: formatAmount(revenue),
      ecart: formatAmount(totalReel - revenue),

      ca_total_ttc: formatAmount(revenue),
      nb_transactions: state.transactions.length,
      paiements: paymentSummary,
      total_frais_ttc: formatAmount(getFraisTotal()),

      stock_initial_total: totals.initial,
      stock_vendu_total: totals.sold,
      stock_theorique_total: totals.theory,
      stock_compte_total: canCountPhysicalStock() && totals.hasCounted > 0 ? totals.counted : "",
      stock_ecart_total: canCountPhysicalStock() && totals.hasCounted > 0 ? totals.gap : "",

      stock_lignes: canCountPhysicalStock() ? state.stockRows.map((row) => {
        const counted = getCountedValue(row.sku_id);
        const hasCount = counted !== "";
        const stockCompte = hasCount ? Number(counted) : "";

        return {
          sku_id: row.sku_id,
          parfum_code: row.parfum_code,
          parfum_nom: row.parfum_nom,
          format_cl: row.format_cl,
          stock_initial: row.stock_initial,
          reappro: row.reappro,
          quantite_vendue: row.quantite_vendue,
          stock_theorique: row.stock_theorique,
          stock_compte: stockCompte,
          ecart: hasCount ? stockCompte - row.stock_theorique : ""
        };
      }) : [],

      note: els.closeNoteInput.value.trim(),
      created_at: state.existingClosure?.created_at || now,
      updated_at: now
    };
  };

  const buildClosureMovements = (closure) => {
    if (!canCountPhysicalStock()) return [];
    if (!closure || !Array.isArray(closure.stock_lignes)) return [];

    return closure.stock_lignes
      .filter((line) => line.stock_compte !== "")
      .map((line) => ({
        mouvement_stock_id: `MVT_CLOT_${closure.cloture_id}_${line.sku_id}`,
        type_mouvement: MOVEMENT_TYPES.CLOTURE_COMPTE,
        mission_id: closure.mission_id,
        stock_mission_id: closure.stock_mission_id,
        journee_id: closure.journee_id,
        source_id: closure.cloture_id,
        source_type: "CLOTURE",
        sku_id: line.sku_id,
        parfum_code: line.parfum_code,
        parfum_nom: line.parfum_nom,
        format_cl: line.format_cl,
        quantite: line.stock_compte,
        quantite_theorique: line.stock_theorique,
        ecart: line.ecart,
        statut: "valide",
        note: closure.note,
        user_id: getCurrentUser()?.user_id || "",
        created_at: closure.created_at,
        updated_at: closure.updated_at
      }));
  };

  const upsertLocalById = (items, item, idKey) => {
    const index = items.findIndex((existing) => existing[idKey] === item[idKey]);

    if (index >= 0) {
      items[index] = item;
    } else {
      items.push(item);
    }

    return items;
  };

  const upsertClosureLocal = (closure) => {
    state.clotures = upsertLocalById(state.clotures, closure, "salon_id");
    writeJson(STORAGE_KEYS.clotures, state.clotures);
    state.existingClosure = closure;
  };

  const upsertMovementsLocal = (movements) => {
    movements.forEach((movement) => {
      state.mouvementsStock = upsertLocalById(
        state.mouvementsStock,
        movement,
        "mouvement_stock_id"
      );
    });

    cacheMouvementsStock();
  };

  const validateCountsBeforeClose = () => {
    if (!canCountPhysicalStock()) return true;
    if (state.stockRows.length === 0) return true;

    const missing = state.stockRows.filter((row) => !state.counts.has(row.sku_id));

    if (missing.length === 0) return true;

    setStatus(
      "Renseigne tous les stocks comptés ou utilise “Remplir avec le stock théorique”.",
      "isError"
    );

    return false;
  };

  const buildDayAndMissionPatchAfterClose = (closure) => {
    const now = new Date().toISOString();

    const updatedJournee = {
      ...state.journee,
      statut: "cloture",
      cloture_id: closure.cloture_id,
      closed_at: now,
      updated_at: now
    };

    const linkedAfterClose = state.linkedDays.map((journee) => {
      if (journee.journee_id !== updatedJournee.journee_id) return journee;
      return updatedJournee;
    });

    const allClosed =
      canCountPhysicalStock() && linkedAfterClose.length > 0 &&
      linkedAfterClose.every((journee) => {
        return normalizeStatus(journee.statut) === "cloture" || isCancelledStatus(journee);
      });

    const previousRevenue = state.existingClosure
      ? toNumber(state.existingClosure.ca_total_ttc, toNumber(state.existingClosure.total_tickets_calcule, 0))
      : 0;

    const previousFrais = state.existingClosure
      ? toNumber(state.existingClosure.total_frais_ttc, 0)
      : 0;

    const updatedMission = {
      ...state.mission,
      statut: canCountPhysicalStock()
        ? allClosed ? "cloture" : "en_cours"
        : state.mission.statut,
      ca_total_ttc:
        toNumber(state.mission.ca_total_ttc, 0) -
        previousRevenue +
        toNumber(closure.ca_total_ttc, 0),
      total_frais_ttc:
        toNumber(state.mission.total_frais_ttc, 0) -
        previousFrais +
        toNumber(closure.total_frais_ttc, 0),
      ...(canCountPhysicalStock() ? {
        stock_initial_total: closure.stock_initial_total,
        stock_vendu_total: closure.stock_vendu_total,
        stock_theorique_total: closure.stock_theorique_total,
        stock_compte_total: closure.stock_compte_total,
        stock_ecart_total: closure.stock_ecart_total
      } : {}),
      updated_at: now,
      closed_at: allClosed ? now : state.mission.closed_at || ""
    };

    return {
      updatedJournee,
      updatedMission,
      linkedAfterClose,
      allClosed
    };
  };

  const applyDayAndMissionPatchLocal = (patch) => {
    state.journees = state.journees.map((journee) => {
      if (journee.journee_id !== patch.updatedJournee.journee_id) return journee;
      return patch.updatedJournee;
    });

    state.stockMissions = state.stockMissions.map((mission) => {
      if (mission.mission_id !== patch.updatedMission.mission_id) return mission;
      return patch.updatedMission;
    });

    writeJson(STORAGE_KEYS.journees, state.journees);
    writeJson(STORAGE_KEYS.stockMissions, state.stockMissions);

    state.journee = patch.updatedJournee;
    state.mission = patch.updatedMission;
    state.linkedDays = patch.linkedAfterClose;

    if (patch.allClosed) {
      safeLocalRemove(STORAGE_KEYS.activeJourneeId);
      safeLocalRemove(STORAGE_KEYS.activeMissionId);
      safeLocalRemove(STORAGE_KEYS.activeStockMissionId);

      writeJson(STORAGE_KEYS.preparationContext, {
        mission_id: getDayEventId(state.journee),
        stock_mission_id: state.mission.mission_id,
        journee_id: "",
        step: "mission_cloturee",
        updated_at: new Date().toISOString()
      });
    }
  };

  // Le moteur Sheets accepte une keyField explicite. Sans cela, une
  // ancienne configuration de clotures_journees utilise encore cloture_id
  // alors que la clé métier réellement présente est salon_id.
  const CLOTURE_BATCH_KEYS = Object.freeze({
    clotures: "salon_id",
    mouvementsStock: "mouvement_stock_id",
    journees: "journee_id",
    missionsStock: "mission_id"
  });

  const buildBatchOperation = (sheetKey, data) => {
    const keyField = CLOTURE_BATCH_KEYS[sheetKey];
    if (!keyField || !String(data?.[keyField] || "").trim()) {
      throw new Error(`Identifiant ${keyField || "inconnu"} manquant pour ${sheetKey}.`);
    }
    return { sheetKey, keyField, data };
  };

  const buildClosureSheetRow = (closure) => ({
    // La clé d'upsert salon_id reste compatible avec l'onglet historique.
    salon_id: closure.salon_id,
    cloture_id: closure.cloture_id,
    journee_id: closure.journee_id,
    mission_id: closure.mission_id,
    stock_mission_id: closure.stock_mission_id,
    date: closure.date,
    date_cloture: closure.date_cloture,
    especes_comptees: closure.especes_comptees,
    cb_sumup: closure.cb_sumup,
    autre_paiement: closure.autre_paiement,
    total_reel: closure.total_reel,
    total_tickets_calcule: closure.total_tickets_calcule,
    ecart: closure.ecart,
    note: closure.note,
    ca_total_ttc: closure.ca_total_ttc,
    total_frais_ttc: closure.total_frais_ttc,
    statut: closure.statut,
    created_at: closure.created_at,
    updated_at: closure.updated_at
  });

  const saveClosureToApi = async ({ closure, movements, patch }) => {
    if (!hasApi() || typeof api().batchUpsert !== "function") {
      throw new Error("Enregistrement groupé indisponible : mise à jour LugdurumAPI nécessaire.");
    }

    // Tous les éléments d'une clôture dans une seule écriture groupée.
    // Les clés salon_id, mouvement_stock_id, journee_id et mission_id
    // garantissent un upsert idempotent lors d'une retransmission réseau.
    // batchUpsert_ exécute le lot sous un même verrou Sheets.
    const operations = [
      buildBatchOperation("clotures", buildClosureSheetRow(closure)),
      ...movements.map((movement) => buildBatchOperation("mouvementsStock", movement))
    ];
    if (patch) {
      operations.push(
        buildBatchOperation("journees", patch.updatedJournee),
        buildBatchOperation("missionsStock", patch.updatedMission)
      );
    }

    const response = await api().batchUpsert(operations);
    if (response?.queued === true) {
      // L'écriture est seulement conservée dans la file officielle.
      // La journée n'est pas clôturée tant que le lot n'est pas confirmé.
      return { queued: true, pending_count: response.pending_count || 1 };
    }

    // Ne pas déduire le succès d'une simple réponse HTTP sans résultat.
    const results = response?.results;
    if (!Array.isArray(results) || results.length !== operations.length ||
        results.some((result) => result?.ok !== true)) {
      throw new Error("Réponse du lot de clôture incomplète. Vérifie Sheets avant une nouvelle tentative.");
    }
    return { queued: false, operations_count: operations.length };
  };

  // Les anciennes sauvegardes ne sont pas la file d'attente officielle.
  // Seules celles de la journée clôturée (ou sans journee_id vérifiable)
  // doivent éventuellement bloquer. Ne jamais les supprimer sans décision.
  const getLegacyTransactionFingerprint = (transaction) => {
    const id = String(transaction?.transaction_id || "").trim();
    if (!id) return "";
    return JSON.stringify([
      id,
      String(transaction?.journee_id || "").trim(),
      String(transaction?.date_heure || "").trim(),
      String(transaction?.total_encaisse_ttc ?? transaction?.total_encaisse ?? "")
    ]);
  };

  const getUnmatchedLegacyPendingForClose = () => {
    const dayId = String(state.journee?.journee_id || "").trim();
    const remoteIds = new Set(
      state.allTransactions.map((transaction) =>
        String(transaction.transaction_id || "").trim()
      ).filter(Boolean)
    );
    const ignored = getObject(STORAGE_KEYS.closureIgnoredLegacy);
    return getArray(STORAGE_KEYS.pendingTransactions).filter((transaction) => {
      const id = String(transaction?.transaction_id || "").trim();
      const transactionDay = String(transaction?.journee_id || "").trim();
      if (id && remoteIds.has(id)) return false;
      if (transactionDay && transactionDay !== dayId) return false;
      const fingerprint = getLegacyTransactionFingerprint(transaction);
      return !fingerprint || !ignored[fingerprint];
    });
  };

  const hideLegacyRecovery = () => {
    if (!els.legacyRecoveryPanel) return;
    els.legacyRecoveryPanel.hidden = true;
    els.legacyRecoveryPanel.replaceChildren();
  };

  const renderLegacyRecovery = (transactions) => {
    const panel = els.legacyRecoveryPanel;
    if (!panel) return;
    panel.replaceChildren();
    panel.hidden = !transactions.length;
    if (!transactions.length) return;

    const introduction = document.createElement("p");
    introduction.textContent =
      "Ancien(s) ticket(s) local(aux) absent(s) de Google Sheets. Vérifie chaque ligne avant de poursuivre : une vente réelle non synchronisée doit être récupérée, pas ignorée.";
    panel.append(introduction);

    transactions.forEach((transaction) => {
      const record = document.createElement("div");
      record.className = "legacyRecoveryRecord";
      const id = String(transaction?.transaction_id || "").trim();
      const dayId = String(transaction?.journee_id || "").trim();
      const total = getTransactionTotal(transaction);
      const date = String(transaction?.date_heure || transaction?.created_at || "").trim();

      const summary = document.createElement("p");
      summary.className = "legacyRecoveryDetails";
      summary.textContent =
        `${formatCurrency(total)} · ${date || "Date inconnue"} · ${id || "Sans identifiant"}` +
        (dayId ? "" : " · Journée inconnue");
      record.append(summary);

      if (id && dayId === String(state.journee?.journee_id || "")) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btnGhost legacyRecoveryButton";
        button.textContent = "C'est un ticket test : l'écarter de cette clôture";
        button.addEventListener("click", () => {
          if (state.isSaving) return;
          const fingerprint = getLegacyTransactionFingerprint(transaction);
          // Jamais d'ignorance silencieuse d'une vente : confirmation explicite.
          const confirmed = window.confirm(
            `Confirmer que ce ticket de ${formatCurrency(total)} est uniquement un TEST, sans paiement réel ?\n\nIdentifiant : ${id}\n\nIl sera ignoré pour cette clôture seulement. Sa sauvegarde locale restera intacte.\n\nN'accepte PAS si la vente a réellement eu lieu.`
          );
          if (!confirmed) return;

          const ignored = getObject(STORAGE_KEYS.closureIgnoredLegacy);
          ignored[fingerprint] = {
            journee_id: dayId,
            transaction_id: id,
            confirme_a: new Date().toISOString()
          };
          writeJson(STORAGE_KEYS.closureIgnoredLegacy, ignored);
          const remaining = getUnmatchedLegacyPendingForClose();
          renderLegacyRecovery(remaining);
          setStatus(
            remaining.length
              ? `${remaining.length} ancien(s) ticket(s) à examiner encore. Aucun effacement effectué.`
              : "Ticket test écarté de cette clôture, sans supprimer sa sauvegarde. Vérifie le stock, puis clique à nouveau sur « Clôturer la journée ».",
            remaining.length ? "isError" : "isSuccess"
          );
        });
        record.append(button);
      } else {
        const warning = document.createElement("small");
        warning.textContent = "Identification insuffisante : aucune exclusion automatique possible.";
        record.append(warning);
      }
      panel.append(record);
    });
  };

  const saveClosure = async (status) => {
    if (!state.mission || !state.journee || state.isSaving) return null;
    if (!getClosureActionState().canEdit) {
      renderClosureActions();
      setStatus("Modification bloquée : journée déjà clôturée ou enregistrement à vérifier.", "isError");
      return null;
    }
    if (window.LugdurumUsers && !getCurrentUser()) {
      setStatus("Clôture bloquée : sélectionne un vendeur actif pour cette journée.", "isError");
      return null;
    }

    if (status === "cloturee") {
      if (renderMixedPartialWarning()) {
        setStatus("Clôture finale bloquée : un paiement mixte partiel de cette journée reste à résoudre.", "isError");
        renderClosureActions();
        return null;
      }
      hideLegacyRecovery();
      if (!state.dataLoaded) {
        setStatus("Clôture finale impossible : lecture Google Sheets non confirmée. Réessaie avec une connexion active.", "isError");
        return null;
      }
      const queuedWrites = getPendingWritesCount();
      const oldLocalTickets = getUnmatchedLegacyPendingForClose();
      if (queuedWrites > 0 || oldLocalTickets.length > 0) {
        renderLegacyRecovery(oldLocalTickets);
        setStatus(
          queuedWrites > 0
            ? `Clôture bloquée : ${queuedWrites} écriture(s) dans la file de synchronisation actuelle. Vérifie la connexion et attends leur envoi.` +
              (oldLocalTickets.length ? ` Il reste aussi ${oldLocalTickets.length} ancien(s) ticket(s) à examiner ci-dessous.` : "")
            : `Clôture bloquée : ${oldLocalTickets.length} ancien(s) ticket(s) local(aux) absent(s) de Google Sheets. Examine-les ci-dessous.`,
          "isError"
        );
        return null;
      }
      if (!validateCountsBeforeClose()) return null;
    }

    const closure = buildClosure(status);
    const movements = status === "cloturee" ? buildClosureMovements(closure) : [];
    const patch = status === "cloturee" ? buildDayAndMissionPatchAfterClose(closure) : null;

    // Ne pas mettre le cache en état « clôturé » avant la confirmation
    // du lot serveur. Un échec ne doit pas créer de fausse clôture locale.
    setSaving(true);
    setStatus(
      status === "cloturee"
        ? "Enregistrement de la clôture..."
        : "Enregistrement du brouillon..."
    );

    try {
      const response = await saveClosureToApi({
        closure,
        movements,
        patch
      });

      if (response.queued) {
        state.dataLoaded = false;
        state.writeUncertain = true;
        renderDataFreshness("Clôture en attente de synchronisation · données à revérifier");
        setStatus(
          "Clôture mise en attente, non confirmée dans Google Sheets. Attends la synchronisation puis rouvre cette page avant de reporter le stock.",
          "isError"
        );
        return null;
      }

      // Uniquement après confirmation du lot : refléter la clôture et
      // les mouvements en local, puis autoriser le report vers J2.
      upsertClosureLocal(closure);
      upsertMovementsLocal(movements);
      if (patch) applyDayAndMissionPatchLocal(patch);
      if (status === "cloturee") {
        // Le lot serveur est confirmé : nettoyer dès J1, sans attendre la
        // dernière journée de la mission de stock.
        void window.LugdurumSalesCacheCleanup?.run();
      } else {
        cacheTargetedClosureData();
      }

      const pendingCount = getPendingWritesCount();

      setStatus(
        pendingCount > 0
          ? `${status === "cloturee" ? "Journée clôturée" : "Brouillon enregistré"} · ${pendingCount} écriture(s) en attente de synchronisation.`
          : status === "cloturee"
            ? state.nextDay
              ? "Journée clôturée. Tu peux reporter le stock vers la prochaine journée."
              : "Journée clôturée."
            : "Brouillon de clôture enregistré.",
        pendingCount > 0 ? "isError" : "isSuccess"
      );

      renderAll();
      return closure;
    } catch (error) {
      // Le backend a pu écrire une partie d'un lot avant l'erreur.
      // Bloquer toute nouvelle clôture ou report jusqu'à une nouvelle
      // lecture Sheets et conserver les quantités saisies à l'écran.
      state.dataLoaded = false;
      state.writeUncertain = true;
      renderDataFreshness("Enregistrement non confirmé · actualisation nécessaire");
      setStatus(
        `Enregistrement non confirmé dans Google Sheets : ${error.message}. Rouvre la clôture pour vérifier l'état serveur avant toute nouvelle tentative.`,
        "isError"
      );
      return null;
    } finally {
      setSaving(false);
    }
  };

  const saveDraft = () => {
    saveClosure("brouillon");
  };

  const closeDay = () => {
    saveClosure("cloturee");
  };

  const buildCarryoverMovements = (carryover) => {
    if (!carryover || !Array.isArray(carryover.lignes)) return [];

    return carryover.lignes.map((line) => ({
      mouvement_stock_id: `MVT_REPORT_${carryover.carryover_id}_${line.sku_id}`,
      type_mouvement: MOVEMENT_TYPES.REPORT_CLOTURE,
      mission_id: carryover.mission_id,
      stock_mission_id: carryover.stock_mission_id,
      journee_id: carryover.to_journee_id,
      from_journee_id: carryover.from_journee_id,
      to_journee_id: carryover.to_journee_id,
      source_id: carryover.source_cloture_id,
      source_type: "REPORT_CLOTURE",
      sku_id: line.sku_id,
      parfum_code: line.parfum_code,
      parfum_nom: line.parfum_nom,
      format_cl: line.format_cl,
      quantite: line.stock_initial,
      statut: "valide",
      note: "Report de stock depuis clôture",
      user_id: getCurrentUser()?.user_id || "",
      created_at: carryover.created_at,
      updated_at: carryover.updated_at
    }));
  };


  // Une journée de destination ne doit recevoir qu'un report par mission
  // de stock. Détecter aussi les anciens reports à ID aléatoire déjà en Sheets.
  const getExistingCarryoverMovements = (stockMissionId, nextDayId) =>
    state.mouvementsStock
      .filter(isActiveMovement)
      .filter((movement) => {
        const type = normalizeMovementType(movement.type_mouvement || movement.type);
        const mission = String(movement.stock_mission_id || movement.mission_id || "").trim();
        const destination = String(movement.to_journee_id || movement.journee_id || "").trim();
        return mission === stockMissionId &&
          destination === nextDayId &&
          [MOVEMENT_TYPES.REPORT_CLOTURE, "REPORT", "STOCK_REPORT"].includes(type);
      });

  const saveCarryoverToApi = async ({ movements }) => {
    if (!hasApi() || typeof api().batchUpsert !== "function") {
      throw new Error("Écriture groupée du report indisponible.");
    }
    if (!Array.isArray(movements) || !movements.length) {
      throw new Error("Report impossible : aucune ligne de stock à transmettre.");
    }

    // Un seul POST sous verrou Apps Script, clés fixes par mouvement :
    // la file d'attente peut rejouer le lot sans ajouter de nouvelles lignes.
    const operations = movements.map((movement) =>
      buildBatchOperation("mouvementsStock", movement)
    );
    const response = await api().batchUpsert(operations);

    if (response?.queued === true) {
      // Conservé par LugdurumAPI ; rien n'est encore confirmé en Sheets.
      return { queued: true, pending_count: response.pending_count || 1 };
    }
    if (!Array.isArray(response?.results) ||
        response.results.length !== operations.length ||
        response.results.some((result) => result?.ok !== true)) {
      throw new Error("Report non confirmé : réponse du lot incomplète.");
    }
    return { queued: false, operations_count: operations.length };
  };

  const carryStockToNextDay = async () => {
    if (state.isSaving) return;
    // Une clôture locale/queued ne doit JAMAIS déclencher un report réel.
    if (!state.dataLoaded || getPendingWritesCount() > 0) {
      setStatus("Report bloqué : attends une clôture confirmée sur Google Sheets et une synchronisation terminée.", "isError");
      return;
    }
    if (!state.nextDay) {
      setStatus("Aucune prochaine journée disponible pour le report.", "isError");
      return;
    }
    if (!state.existingClosure ||
        normalizeStatus(state.existingClosure.statut) !== "cloturee" ||
        normalizeStatus(state.journee?.statut) !== "cloture") {
      setStatus("Report bloqué : J1 doit être réellement clôturée dans Google Sheets.", "isError");
      return;
    }

    if (!canCountPhysicalStock() || getMixedPartialForDay(state.journee?.journee_id) || state.writeUncertain) {
      renderClosureActions();
      setStatus("Report bloqué : inventaire non autorisé ou enregistrement à vérifier.", "isError");
      return;
    }

    const missionId = String(state.mission?.mission_id || "").trim();
    const fromDayId = String(state.journee?.journee_id || "").trim();
    const nextDayId = String(state.nextDay?.journee_id || "").trim();
    if (!missionId || !fromDayId || !nextDayId) {
      setStatus("Report impossible : mission ou journée introuvable.", "isError");
      return;
    }

    const existing = getExistingCarryoverMovements(missionId, nextDayId);
    if (existing.length) {
      setStatus(
        "Report déjà présent pour J2 (" + existing.length + " mouvement(s)). Aucun nouveau report envoyé. Vérifie le stock dans Google Sheets.",
        "isError"
      );
      return;
    }

    const ok = window.confirm(
      "Reporter le stock compté vers " + getDayTitle(state.nextDay) + " ?"
    );
    if (!ok) return;

    const now = new Date().toISOString();
    const stockLines = Array.isArray(state.existingClosure.stock_lignes)
      ? state.existingClosure.stock_lignes
      : state.stockRows.map((row) => {
          const counted = getCountedValue(row.sku_id);
          return {
            sku_id: row.sku_id,
            parfum_code: row.parfum_code,
            parfum_nom: row.parfum_nom,
            format_cl: row.format_cl,
            stock_compte: counted === "" ? row.stock_theorique : Number(counted)
          };
        });

    const carryover = {
      // Clé déterministe : une répétition côté réseau ne crée pas de doublons.
      carryover_id: "CARRY_" + fromDayId + "_" + nextDayId,
      mission_id: getDayEventId(state.nextDay),
      stock_mission_id: missionId,
      from_journee_id: fromDayId,
      to_journee_id: nextDayId,
      source_cloture_id: state.existingClosure.cloture_id || state.existingClosure.salon_id,
      lignes: stockLines
        .filter((line) => line.stock_compte !== "")
        .map((line) => ({
          sku_id: line.sku_id,
          parfum_code: line.parfum_code,
          parfum_nom: line.parfum_nom,
          format_cl: line.format_cl,
          stock_initial: Math.max(0, toNumber(line.stock_compte, 0)),
          source: "REPORT_CLOTURE"
        })),
      created_at: now,
      updated_at: now
    };
    const movements = buildCarryoverMovements(carryover);
    setSaving(true);
    setStatus("Report du stock en cours (" + movements.length + " références)…");

    try {
      const response = await saveCarryoverToApi({ movements });
      if (response.queued) {
        state.dataLoaded = false;
        state.writeUncertain = true;
        renderDataFreshness("Report du stock en attente de synchronisation");
        setStatus(
          "Report mis en attente, non confirmé dans Google Sheets. Attends la synchronisation et recharge la page avant toute nouvelle action.",
          "isError"
        );
        return;
      }

      // Uniquement après confirmation serveur, enregistrer le contexte J2.
      const carryovers = getArray(STORAGE_KEYS.stockCarryovers);
      const previousIndex = carryovers.findIndex((item) =>
        item.from_journee_id === fromDayId && item.to_journee_id === nextDayId
      );
      if (previousIndex >= 0) carryovers[previousIndex] = carryover;
      else carryovers.push(carryover);
      writeJson(STORAGE_KEYS.stockCarryovers, carryovers);
      upsertMovementsLocal(movements);

      safeLocalSet(STORAGE_KEYS.activeMissionId, getDayEventId(state.nextDay));
      safeLocalSet(STORAGE_KEYS.activeStockMissionId, missionId);
      safeLocalSet(STORAGE_KEYS.activeJourneeId, nextDayId);

      writeJson(STORAGE_KEYS.preparationContext, {
        mission_id: getDayEventId(state.nextDay),
        stock_mission_id: missionId,
        journee_id: nextDayId,
        step: "stock_reporte",
        source: "cloture",
        carryover_id: carryover.carryover_id,
        updated_at: now
      });

      setStatus("Stock reporté et confirmé dans Google Sheets pour la prochaine journée.", "isSuccess");
    } catch (error) {
      state.dataLoaded = false;
      state.writeUncertain = true;
      renderDataFreshness("Report non confirmé · relecture Sheets nécessaire");
      setStatus(
        "Report non confirmé : " + error.message + ". Ne relance pas le report avant de vérifier Google Sheets.",
        "isError"
      );
    } finally {
      setSaving(false);
    }
  };

  const fillTheoreticalCounts = () => {
    if (!getClosureActionState().canEdit) return;
    state.stockRows.forEach((row) => {
      state.counts.set(row.sku_id, Math.max(0, row.stock_theorique));
    });

    setStatus("");
    renderAll();
  };

  const clearCounts = () => {
    if (!getClosureActionState().canEdit) return;
    state.counts = new Map();
    setStatus("");
    renderAll();
  };

  const cacheCoreData = () => {
    writeJson(STORAGE_KEYS.events, state.events);
    writeJson(STORAGE_KEYS.stockMissions, state.stockMissions);
    writeJson(STORAGE_KEYS.journees, state.journees);
    writeJson(STORAGE_KEYS.frais, state.frais);
    cacheMouvementsStock();
    writeJson(STORAGE_KEYS.clotures, state.clotures);
  };

  const isClosedDayForCache = (dayId) => state.journees.some((day) =>
    String(day?.journee_id || "").trim() === dayId &&
    ["cloture", "cloturee"].includes(normalizeStatus(day.statut)));

  const cacheTargetedClosureData = () => {
    const active = getActiveIds();
    if (!active.journeeId || !active.missionId) return;
    // La consultation en ligne ne recrée pas de snapshot de ventes clôturées.
    if (isClosedDayForCache(active.journeeId)) return;
    const movements = getFilteredMovements(state.mouvementsStock);
    if (!Array.isArray(movements)) return false;
    let transactions = state.allTransactions;
    let ventesLignes = state.ventesLignes;
    if (state.mouvementsStockFromServer === true) {
      const filtered = window.LugdurumSalesCacheCleanup?.filterSalesData?.({
        transactions: state.allTransactions,
        lines: state.ventesLignes,
        stockMissions: state.stockMissions,
        days: state.journees
      });
      if (filtered) {
        const activeDayTransactions = state.allTransactions.filter((transaction) =>
          String(transaction?.journee_id || "").trim() === active.journeeId
        );
        const activeTransactionIds = new Set(activeDayTransactions.map((transaction) =>
          String(transaction?.transaction_id || "").trim()
        ).filter(Boolean));
        const byTransaction = new Map(filtered.transactions.map((transaction) => [
          String(transaction?.transaction_id || "").trim(), transaction
        ]).filter(([id]) => id));
        activeDayTransactions.forEach((transaction) => byTransaction.set(
          String(transaction.transaction_id).trim(), transaction
        ));
        transactions = [...byTransaction.values()];

        const byLine = new Map(filtered.lines.map((line) => [
          String(line?.ligne_id || line?.vente_ligne_id || line?.id || "").trim(), line
        ]).filter(([id]) => id));
        state.ventesLignes.filter((line) => activeTransactionIds.has(
          String(line?.transaction_id || line?.vente_id || "").trim()
        )).forEach((line) => byLine.set(
          String(line?.ligne_id || line?.vente_ligne_id || line?.id || "").trim(), line
        ));
        ventesLignes = [...byLine.values()];
      }
    }
    // Cache strictement dédié à la clôture : ne jamais remplacer les
    // caches globaux missions/journées par des tableaux filtrés.
    writeJson(STORAGE_KEYS.closureSnapshot, {
      journee_id: active.journeeId,
      stock_mission_id: active.missionId,
      checked_at: new Date().toISOString(),
      data: {
        missions: state.events,
        missionsStock: state.stockMissions,
        journees: state.journees,
        transactions,
        ventesLignes,
        frais: state.frais,
        mouvementsStock: movements,
        clotures: state.clotures
      }
    });
    return true;
  };

  const getFilteredMovements = (movements = state.mouvementsStock, protectedMissionIds = []) =>
    window.LugdurumSalesCacheCleanup?.filterStockMovements?.({
      movements,
      stockMissions: state.stockMissions,
      days: state.journees,
      serverConfirmed: state.mouvementsStockFromServer === true,
      protectedMissionIds
    }) || null;

  const cacheMouvementsStock = () => {
    const filtered = getFilteredMovements();
    if (!filtered) return false;
    state.mouvementsStock = filtered;
    writeJson(STORAGE_KEYS.mouvementsStock, filtered);
    return true;
  };

  const loadLocalData = () => {
    state.mouvementsStockFromServer = false;
    const cachedTransactions = getArray(STORAGE_KEYS.transactionsCache);
    // À l'ouverture, seules les transactions du dernier cache principal
    // sont prévisualisées. Les sauvegardes legacy ne doivent pas faire
    // réapparaître les anciens tickets tests dans le CA provisoire.
    state.events = getArray(STORAGE_KEYS.events);
    state.stockMissions = getArray(STORAGE_KEYS.stockMissions);
    state.journees = getArray(STORAGE_KEYS.journees);
    state.allTransactions = mergeById([cachedTransactions], "transaction_id");
    state.ventesLignes = getArray(STORAGE_KEYS.ventesLignes);
    state.frais = getArray(STORAGE_KEYS.frais);
    state.mouvementsStock = getArray(STORAGE_KEYS.mouvementsStock);
    state.clotures = getArray(STORAGE_KEYS.clotures);

    // Prévisualisation rapide d'un dernier état Sheets confirmé.
    // Il reste PROVISOIRE jusqu'à une nouvelle lecture réseau réussie.
    const snapshot = getObject(STORAGE_KEYS.closureSnapshot);
    const active = getActiveIds();
    const stored = snapshot.data;
    const keys = [
      "missions", "missionsStock", "journees", "transactions",
      "ventesLignes", "frais", "mouvementsStock", "clotures"
    ];
    if (snapshot.journee_id === active.journeeId &&
        snapshot.stock_mission_id === active.missionId &&
        stored && keys.every((key) => Array.isArray(stored[key]))) {
      state.events = stored.missions;
      state.stockMissions = stored.missionsStock;
      state.journees = stored.journees;
      state.allTransactions = mergeById([stored.transactions], "transaction_id");
      state.ventesLignes = stored.ventesLignes;
      state.frais = stored.frais;
      state.mouvementsStock = stored.mouvementsStock;
      state.clotures = stored.clotures;
    }
  };

  const normalizeCoreArray = (coreData, key) => {
    const value = coreData?.[key];
    if (Array.isArray(value)) return value;
    if (value && typeof value === "object" && value.ok === false) {
      throw new Error(value.error || `Table coreData invalide : ${key}`);
    }
    // Jamais de cache local pour valider une clôture définitive.
    throw new Error(`Table Google Sheets manquante : ${key}`);
  };

  // L'action ciblée est déployée séparément d'une mise à jour GitHub.
  // Ne revenir à l'ancienne API QUE lorsque le serveur annonce
  // explicitement que l'action n'existe pas encore. Une erreur réseau,
  // un contexte invalide ou une réponse incomplète restent des erreurs.
  const isClotureActionNotDeployed = (error) =>
    /action GET inconnue\s*:\s*getClotureData|action inconnue\s*:\s*getClotureData/i
      .test(String(error?.message || ""));

  const loadRemoteDataWithClotureData = async () => {
    const context = getActiveIds();
    const journeeId = String(context.journeeId || "").trim();
    const stockMissionId = String(context.missionId || "").trim();

    if (!journeeId || !stockMissionId) {
      throw new Error("Impossible de vérifier la clôture : journée ou mission de stock manquante.");
    }

    const payload = await api().getClotureData({
      journee_id: journeeId,
      stock_mission_id: stockMissionId
    }, {
      flushBeforeRead: false,
      timeoutMs: 45000
    });

    if (!payload || payload.api_mode !== "getClotureData" ||
        String(payload.journee_id || "") !== journeeId ||
        String(payload.stock_mission_id || "") !== stockMissionId) {
      throw new Error("Réponse getClotureData invalide : contexte incohérent.");
    }

    const required = [
      "missions", "missionsStock", "journees", "transactions",
      "ventesLignes", "frais", "mouvementsStock", "clotures"
    ];
    if (required.some((key) => !Array.isArray(payload[key]))) {
      throw new Error("Réponse getClotureData incomplète : données de clôture non confirmées.");
    }
    if (!payload.missionsStock.some((mission) =>
      String(mission.mission_id || "") === stockMissionId) ||
        !payload.journees.some((day) =>
          String(day.journee_id || "") === journeeId &&
          String(day.stock_mission_id || day.mission_stock_id || "") === stockMissionId)) {
      throw new Error("Réponse getClotureData incohérente : mission ou journée absente.");
    }
    if (payload.transactions.some((tx) =>
      String(tx.journee_id || "") !== journeeId)) {
      throw new Error("Réponse getClotureData incohérente : transactions hors journée.");
    }

    return {
      events: payload.missions,
      stockMissions: payload.missionsStock,
      journees: payload.journees,
      transactions: payload.transactions,
      ventesLignes: payload.ventesLignes,
      frais: payload.frais,
      mouvementsStock: payload.mouvementsStock,
      clotures: payload.clotures
    };
  };

  const loadRemoteDataWithCoreData = async () => {
    if (!hasApi() || typeof api().getCoreData !== "function") {
      throw new Error("LugdurumAPI.getCoreData() indisponible.");
    }

    // Les écritures en attente se rejouent déjà automatiquement via API.
    // Ne pas retarder le chargement d'une page consultative pour les flusher.
    const coreData = await api().getCoreData(CORE_TABLES, {
      flushBeforeRead: false
    });

    if (!coreData || typeof coreData !== "object" || Array.isArray(coreData)) {
      throw new Error("Réponse getCoreData invalide.");
    }

    // Une réponse partielle ne doit pas être confondue avec une journée
    // sans ventes : la clôture exige un tableau de tickets distant complet.
    if (!Array.isArray(coreData.transactions)) {
      throw new Error("Transactions absentes dans la réponse getCoreData.");
    }

    return {
      events: normalizeCoreArray(coreData, "missions", state.events),
      stockMissions: normalizeCoreArray(coreData, "missionsStock", state.stockMissions),
      journees: normalizeCoreArray(coreData, "journees", state.journees),
      transactions: coreData.transactions,
      ventesLignes: [],
      frais: normalizeCoreArray(coreData, "frais", state.frais),
      mouvementsStock: normalizeCoreArray(coreData, "mouvementsStock", state.mouvementsStock),
      clotures: normalizeCoreArray(coreData, "clotures", state.clotures)
    };
  };

  const requiredApiArray = async (fnName) => {
    if (!hasApi() || typeof api()[fnName] !== "function") {
      throw new Error(`Lecture Google Sheets indisponible : ${fnName}`);
    }
    const result = await api()[fnName]();
    if (!Array.isArray(result)) {
      throw new Error(`Lecture Google Sheets incomplète : ${fnName}`);
    }
    return result;
  };

  const loadRequiredRemoteTransactions = async () => {
    if (!hasApi() || typeof api().getTransactions !== "function") {
      throw new Error("Lecture des transactions Google Sheets indisponible.");
    }

    const transactions = await api().getTransactions();
    if (!Array.isArray(transactions)) {
      throw new Error("Réponse transactions invalide : clôture non confirmée.");
    }
    return transactions;
  };

  const loadRemoteDataWithSeparateCalls = async () => {
    const [
      events,
      stockMissions,
      journees,
      transactions,
      frais,
      mouvementsStock,
      clotures
    ] = await Promise.all([
      requiredApiArray("getMissions"),
      requiredApiArray("getMissionsStock"),
      requiredApiArray("getJournees"),
      loadRequiredRemoteTransactions(),
      requiredApiArray("getFrais"),
      requiredApiArray("getMouvementsStock"),
      requiredApiArray("getClotures")
    ]);

    return {
      events,
      stockMissions,
      journees,
      transactions,
      ventesLignes: [],
      frais,
      mouvementsStock,
      clotures
    };
  };

  // Les ventes récentes portent déjà leur détail de produit dans les tickets.
  // L'onglet ventes_lignes (potentiellement volumineux et lent) n'est lu
  // que pour les tickets de la journée sans lignes ni détail exploitable.
  const needsRemoteSaleLines = (transactions, dayId) =>
    transactions.some((transaction) => {
      if (String(transaction?.journee_id || "").trim() !== dayId ||
          isInvalidSaleTransaction(transaction)) return false;
      if (Array.isArray(transaction.lignes) && transaction.lignes.length) return false;
      const items = parseDetailTicket(transaction);
      if (!items.length) return true;
      return items.some((item) => {
        if (item?.type === "box") {
          return !Array.isArray(item.composition) || !item.composition.length ||
            item.composition.some((part) => !part?.sku_id);
        }
        return !item?.sku_id;
      });
    });

  const loadRequiredSaleLinesIfNeeded = async (remote) => {
    const dayId = String(getActiveIds().journeeId || "").trim();
    if (!dayId || !needsRemoteSaleLines(remote.transactions, dayId)) return [];
    if (!hasApi() || typeof api().getVentesLignes !== "function") {
      throw new Error("Détails des ventes indisponibles pour clôturer cette journée.");
    }
    const lines = await api().getVentesLignes();
    if (!Array.isArray(lines)) throw new Error("Réponse ventes_lignes invalide.");
    const requiredIds = remote.transactions
      .filter((transaction) => String(transaction?.journee_id || "").trim() === dayId)
      .filter((transaction) => !isInvalidSaleTransaction(transaction))
      .filter((transaction) => needsRemoteSaleLines([transaction], dayId))
      .map((transaction) => String(transaction.transaction_id || "").trim())
      .filter(Boolean);
    if (requiredIds.some((id) => !lines.some((line) => String(line.transaction_id || "").trim() === id))) {
      throw new Error("Lignes produit manquantes pour certains tickets : stock non confirmé.");
    }
    return lines;
  };

  const loadRemoteData = async () => {
    if (!hasApi()) {
      throw new Error("lugdurum-api.js n’est pas chargé.");
    }

    let remote;
    let targeted = false;

    if (typeof api().getClotureData === "function") {
      try {
        remote = await loadRemoteDataWithClotureData();
        targeted = true;
      } catch (error) {
        if (!isClotureActionNotDeployed(error)) throw error;
        console.info("getClotureData non déployée : chargement de compatibilité.");
      }
    }

    if (!remote) {
      try {
        remote = await loadRemoteDataWithCoreData();
      } catch {
        remote = await loadRemoteDataWithSeparateCalls();
      }
      remote.ventesLignes = await loadRequiredSaleLinesIfNeeded(remote);
    }

    // La réponse ciblée inclut déjà les lignes nécessaires si le détail
    // des tickets n'était pas suffisant. Ne pas refaire un GET lourd.
    if (targeted && !Array.isArray(remote.ventesLignes)) {
      throw new Error("Lignes de stock absentes dans getClotureData.");
    }

    const active = getActiveIds();
    const stockId = String(active.missionId || "").trim();
    const dayId = String(active.journeeId || "").trim();
    if (!stockId || !dayId ||
        !remote.stockMissions.some((mission) =>
          String(mission.mission_id || "").trim() === stockId) ||
        !remote.journees.some((day) => {
          if (String(day.journee_id || "").trim() !== dayId) return false;
          const explicitStockId = String(
            day.stock_mission_id || day.mission_stock_id || ""
          ).trim();
          return explicitStockId === stockId;
        })) {
      throw new Error("Lecture Google Sheets incohérente : journée ou mission de stock absente.");
    }

    state.events = remote.events;
    state.stockMissions = remote.stockMissions;
    state.journees = remote.journees;

    // Les anciennes sauvegardes locales ne sont pas une preuve de vente.
    // En ligne, Sheets est prioritaire et EXCLUSIF : les sauvegardes peuvent
    // encore contenir des tickets tests annulés depuis un autre appareil.
    // On ne supprime aucune sauvegarde pour préserver la récupération offline.
    state.allTransactions = mergeById([remote.transactions], "transaction_id");
    state.ventesLignes = remote.ventesLignes;
    state.frais = remote.frais;
    // Après lecture confirmée, le serveur est autoritaire : ne pas
    // ressusciter un ancien mouvement ou une ancienne clôture locale.
    state.mouvementsStock = mergeById([remote.mouvementsStock], "mouvement_stock_id");
    state.mouvementsStockFromServer = true;
    state.clotures = mergeById([
      remote.clotures.map((closure) => ({
        ...closure,
        // Les lignes V2 peuvent déjà exister sans l'ancien salon_id.
        salon_id: closure.salon_id || closure.journee_id || ""
      }))
    ], "salon_id");

    state.dataLoaded = true;
    if (targeted) {
      cacheTargetedClosureData();
    } else {
      cacheCoreData();
    }
  };

  const loadContext = () => {
    const active = getActiveIds();
    const missionId = String(active.missionId || "").trim();
    const journeeId = String(active.journeeId || "").trim();

    state.mission =
      state.stockMissions.find((mission) => String(mission.mission_id || "") === missionId) ||
      null;

    state.journee =
      state.journees.find((journee) => String(journee.journee_id || "") === journeeId) ||
      null;

    if (ROUTE_CONTEXT && state.journee && (
      (ROUTE_CONTEXT.mission_id && ROUTE_CONTEXT.mission_id !== getDayEventId(state.journee)) ||
      (ROUTE_CONTEXT.stock_mission_id && ROUTE_CONTEXT.stock_mission_id !== String(state.journee.stock_mission_id || state.journee.mission_stock_id || "").trim())
    )) {
      state.mission = null;
      state.journee = null;
    }

    if (!state.mission || !state.journee) {
      state.mission = null;
      state.journee = null;
      state.eventItem = null;
      state.linkedDays = [];
      state.nextDay = null;
      state.transactions = [];
      state.stockRows = [];
      state.existingClosure = null;
      state.counts = new Map();
      return false;
    }

    state.eventItem = getEventById(getDayEventId(state.journee));
    state.linkedDays = getMissionJournees(state.mission.mission_id);

    state.nextDay =
      state.linkedDays.find((journee) => {
        return (
          String(journee.date).localeCompare(String(state.journee.date)) > 0 &&
          normalizeStatus(journee.statut) !== "cloture" &&
          !isCancelledStatus(journee)
        );
      }) || null;

    state.transactions = getTransactionsForDay(state.journee.journee_id);
    state.existingClosure = getExistingClosure(state.journee.journee_id);
    state.stockRows = buildStockRows();

    restoreExistingCounts();

    return true;
  };

  document.addEventListener("input", (event) => {
    const input = event.target.closest("[data-count-sku]");
    if (!input || !getClosureActionState().canEdit) return;

    const skuId = input.dataset.countSku;

    if (input.value.trim() === "") {
      state.counts.delete(skuId);
    } else {
      state.counts.set(skuId, toNumber(input.value, 0));
    }
    state.hasEditedCounts = true;

    // Ne pas régénérer le champ actif : Safari perdrait le focus / clavier.
    const stockRow = state.stockRows.find((row) => row.sku_id === skuId);
    const gapEl = input.closest(".stockCloseRow")?.querySelector(".stockGap");
    if (stockRow && gapEl) {
      const counted = getCountedValue(skuId);
      const gap = counted === "" ? null : Number(counted) - stockRow.stock_theorique;
      gapEl.classList.toggle("isOk", gap === 0);
      gapEl.classList.toggle("isAlert", gap !== null && gap !== 0);
      const gapValue = gapEl.querySelector("strong");
      if (gapValue) gapValue.textContent = gap === null ? "—" : `${gap > 0 ? "+" : ""}${gap}`;
    }
    setStatus("");
    renderHero();
    renderStockSummary();
  });

  els.fillTheoreticalBtn.addEventListener("click", fillTheoreticalCounts);
  els.clearCountsBtn.addEventListener("click", clearCounts);
  els.saveDraftBtn.addEventListener("click", saveDraft);
  els.closeDayBtn.addEventListener("click", closeDay);
  els.carryNextDayBtn.addEventListener("click", carryStockToNextDay);

  window.addEventListener("lugdurum:sync-status", (event) => {
    const detail = event.detail || {};
    const pendingCount = Number(detail.pending_count || detail.pendingCount || 0);

    if (pendingCount > 0) {
      setStatus(`${pendingCount} écriture(s) en attente de synchronisation.`, "isError");
    }
    renderClosureActions();
  });

  const init = async () => {
    loadLocalData();
    loadContext();
    renderAll();
    renderDataFreshness();

    try {
      setStatus("Actualisation des données...");
      await loadRemoteData();

      // L'utilisateur peut avoir commencé le comptage pendant le réseau.
      // Ne jamais effacer ses valeurs lors de la reconstruction des lignes.
      const editedDayId = state.journee?.journee_id;
      const editedCounts = state.hasEditedCounts ? new Map(state.counts) : null;
      loadContext();
      if (editedCounts && !isDayClosed() && editedDayId === state.journee?.journee_id) {
        const skus = new Set(state.stockRows.map((row) => row.sku_id));
        editedCounts.forEach((value, sku) => {
          if (skus.has(sku)) state.counts.set(sku, value);
        });
      }
      renderAll();
      renderDataFreshness();
      setStatus("");
    } catch (error) {
      renderClosureActions();
      renderDataFreshness("Impossible de vérifier Sheets · stock local provisoire");
      setStatus(
        `Lecture Sheets impossible. Données locales affichées : ${error.message}`,
        "isError"
      );
    }
  };

  init();
})();
