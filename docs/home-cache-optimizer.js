(() => {
  "use strict";

  const TRANSACTION_KEYS = ["transactions", "currentTransactions", "dayTransactions", "transactions_jour"];
  const MISSION_KEYS = ["stockMissions", "missionsStock", "missions_stock"];
  const DAY_KEYS = ["journees", "journees_vente"];
  const LINE_KEYS = ["ventesLignes", "ventes_lignes", "lignesVente", "lignes_vente", "salesLines", "sales_lines", "lines"];
  const MOVEMENT_KEYS = ["mouvementsStock", "mouvements_stock", "stock_mouvements", "currentMouvementsStock", "mouvementsStockMission", "mouvements_stock_mission"];

  const pickArray = (source, keys) => {
    for (const key of keys) if (Array.isArray(source?.[key])) return source[key];
    return [];
  };

  const compact = (payload, {
    now = Date.now(),
    serverConfirmedMovements = false,
    serverConfirmedSales = true,
    pendingIds,
    pendingMovementIds,
    pendingTransactionIds
  } = {}) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    const envelopeKey = ["homeData", "home_data", "home"].find((key) =>
      payload[key] && typeof payload[key] === "object" && !Array.isArray(payload[key])
    );
    const envelope = envelopeKey ? payload[envelopeKey] : payload;
    const tablesKey = ["tables", "coreData", "core_data", "data"].find((key) =>
      envelope[key] && typeof envelope[key] === "object" && !Array.isArray(envelope[key])
    );
    if (!tablesKey) return null;
    const tables = { ...envelope[tablesKey] };
    const activeKey = ["active", "current"].find((key) =>
      envelope[key] && typeof envelope[key] === "object" && !Array.isArray(envelope[key])
    );
    const active = activeKey ? { ...envelope[activeKey] } : null;
    const hasArray = (keys) => keys.some((key) => Array.isArray(tables[key]));
    if (!hasArray(TRANSACTION_KEYS) || !hasArray(MISSION_KEYS) || !hasArray(DAY_KEYS)) return null;

    const missions = pickArray(tables, MISSION_KEYS);
    const days = pickArray(tables, DAY_KEYS);
    const transactionContainers = [tables, envelope, ...(active ? [active] : [])];
    const allTransactions = transactionContainers.flatMap((container) =>
      TRANSACTION_KEYS.flatMap((key) => Array.isArray(container[key]) ? container[key] : [])
    );
    const allLines = transactionContainers.flatMap((container) =>
      LINE_KEYS.flatMap((key) => Array.isArray(container[key]) ? container[key] : [])
    );
    const allMovements = transactionContainers.flatMap((container) =>
      MOVEMENT_KEYS.flatMap((key) => Array.isArray(container[key]) ? container[key] : [])
    );
    const uniqueRows = (rows, getId) => {
      const byId = new Map();
      for (const row of rows) {
        const id = String(getId(row) || "").trim();
        if (!id) return null;
        const existing = byId.get(id);
        if (existing && JSON.stringify(existing) !== JSON.stringify(row)) return null;
        byId.set(id, row);
      }
      return [...byId.values()];
    };
    const transactions = uniqueRows(allTransactions, (row) => row?.transaction_id || row?.id);
    const lines = uniqueRows(allLines, (row) => row?.ligne_id || row?.vente_ligne_id || row?.id);
    const movements = uniqueRows(allMovements, (row) => row?.mouvement_stock_id || row?.movement_id || row?.id);
    if (!transactions || !lines || !movements) return null;
    // Une projection déjà stockée peut contenir un ticket incertain ;
    // hors réseau, dédupliquer seulement.
    const filteredSales = serverConfirmedSales
      ? window.LugdurumSalesCacheCleanup?.filterSalesData?.({
          transactions, lines, stockMissions: missions, days, pendingIds, now
        })
      : { transactions, lines };
    if (!filteredSales) return null;
    const filteredMovements = window.LugdurumSalesCacheCleanup?.filterStockMovements?.({
      movements,
      stockMissions: missions,
      days,
      now,
      serverConfirmed: serverConfirmedMovements,
      pendingMovementIds,
      pendingTransactionIds
    });
    if (!filteredMovements) return null;

    // Un seul tableau canonique par type : la réponse serveur imbriquait les
    // mêmes tickets et mouvements sous tables, active et plusieurs alias.
    tables.transactions = filteredSales.transactions;
    tables.ventesLignes = filteredSales.lines;
    tables.mouvementsStock = filteredMovements;
    for (const key of [...TRANSACTION_KEYS, ...LINE_KEYS, ...MOVEMENT_KEYS]) {
      if (!["transactions", "ventesLignes", "mouvementsStock"].includes(key)) delete tables[key];
    }

    const compactEnvelope = { ...envelope, [tablesKey]: tables };
    if (active) compactEnvelope[activeKey] = active;
    for (const key of [...TRANSACTION_KEYS, ...LINE_KEYS, ...MOVEMENT_KEYS]) delete compactEnvelope[key];
    if (active) {
      for (const key of [...TRANSACTION_KEYS, ...LINE_KEYS, ...MOVEMENT_KEYS]) delete compactEnvelope[activeKey][key];
    }
    for (const key of ["transactionIds", "transaction_ids", "allTransactionIds", "all_transaction_ids"]) {
      if (Array.isArray(compactEnvelope[key])) delete compactEnvelope[key];
    }
    for (const key of ["transaction_ids_complete", "transactionIdsComplete", "all_transaction_ids_complete", "allTransactionIdsComplete", "remote_transaction_index_complete", "remoteTransactionIndexComplete"]) {
      if (key in compactEnvelope) compactEnvelope[key] = false;
    }
    const compactActive = activeKey && compactEnvelope[activeKey] && typeof compactEnvelope[activeKey] === "object"
      ? { ...compactEnvelope[activeKey] }
      : null;
    if (compactActive) {
      for (const key of ["transactionIds", "transaction_ids", "allTransactionIds", "all_transaction_ids"]) delete compactActive[key];
      for (const key of ["transaction_ids_complete", "remote_transaction_index_complete"]) if (key in compactActive) compactActive[key] = false;
      compactEnvelope[activeKey] = compactActive;
    }
    return envelopeKey ? { ...payload, [envelopeKey]: compactEnvelope } : compactEnvelope;
  };

  window.LugdurumHomeCacheOptimizer = Object.freeze({ compact, version: "3-closed-day-sales-retention" });
})();
