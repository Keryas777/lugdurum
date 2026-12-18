(() => {
  "use strict";

  const KEYS = {
    transactions: "lugdurum_transactions_cache",
    lines: "lugdurum_ventes_lignes_cache",
    legacyTransactions: "lugdurum_transactions",
    legacyLines: "lugdurum_ventes_lignes",
    legacyPendingTransactions: "lugdurum_pending_transactions",
    partialMarker: "lugdurum_sales_cache_partial",
    diagnostics: "lugdurum_sales_cache_cleanup_diagnostic",
    criticalReserve: "lugdurum_critical_storage_reserve",
    mixedPaymentPartial: "lugdurum_mixed_payment_partial",
    mixedPaymentCancellations: "lugdurum_mixed_payment_cancellations",
    movements: "lugdurum_mouvements_stock",
    movementsSecondary: "lugdurum_mouvements_stock_cache",
    homeData: "lugdurum_home_data_cache",
    closureSnapshot: "lugdurum_cloture_snapshot_v1",
    transactionBackup: "lugdurum_transactions_backup"
  };
  const VERSION = "8-closed-day-sales-retention";
  const HOME_CACHE_BUDGET_BYTES = 3 * 1024 * 1024;
  const EMERGENCY_STORAGE_BYTES = 4 * 1024 * 1024;
  // La fenêtre historique ne concerne désormais que les mouvements de stock.
  const STOCK_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const RESERVE_CHARS = 16 * 1024;

  const asId = (value) => String(value ?? "").trim();
  const normalizeStatus = (value) => String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  const isQuotaException = (error) => {
    const name = String(error?.name || "").toLowerCase();
    const message = String(error?.message || "").toLowerCase();
    return name === "quotaexceedederror" || name === "ns_error_dom_quota_reached" ||
      error?.code === 22 || error?.code === 1014 ||
      (message.includes("quota") && (message.includes("exceed") || message.includes("full")));
  };

  const readArray = (key) => {
    const raw = localStorage.getItem(key);
    if (raw === null) return { exists: false, raw: null, value: [] };
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) throw new Error(`Cache invalide : ${key}`);
    return { exists: true, raw, value };
  };

  const keyBytes = (key) => {
    try {
      const value = localStorage.getItem(key);
      return value === null ? 0 : (key.length + value.length) * 2;
    } catch { return null; }
  };

  const getArray = async (api, name, options = {}) => {
    if (typeof api?.[name] !== "function") throw new Error(`API indisponible : ${name}`);
    const value = await api[name](options);
    if (!Array.isArray(value) || value.some((row) => !row || typeof row !== "object" || Array.isArray(row))) {
      throw new Error(`Réponse API incomplète : ${name}`);
    }
    return value;
  };

  const getTransactionId = (row) => asId(row?.transaction_id || row?.id);
  const getLineId = (row) => asId(row?.ligne_id || row?.vente_ligne_id || row?.id);
  const getStockMissionId = (row) => asId(row?.stock_mission_id || row?.mission_stock_id);
  const getLineTransactionId = (row) => asId(row?.transaction_id || row?.vente_id);
  const getMovementId = (row) => asId(row?.mouvement_stock_id || row?.movement_id || row?.id);
  const getMovementTransactionId = (row) => asId(row?.transaction_id || row?.vente_id);

  const parseTimestamp = (value) => {
    const raw = String(value ?? "").trim();
    const frenchDate = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (frenchDate) {
      const [, day, month, year, hour = "0", minute = "0", second = "0"] = frenchDate;
      const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
      const date = new Date(timestamp);
      if (date.getUTCFullYear() === Number(year) && date.getUTCMonth() === Number(month) - 1 &&
          date.getUTCDate() === Number(day) && Number(hour) < 24 && Number(minute) < 60 && Number(second) < 60) return timestamp;
      return null;
    }
    const isoDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ][0-2]\d:[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
    if (!isoDate) return null;
    const [, year, month, day] = isoDate;
    const calendarDate = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (calendarDate.getUTCFullYear() !== Number(year) || calendarDate.getUTCMonth() !== Number(month) - 1 ||
        calendarDate.getUTCDate() !== Number(day)) return null;
    const timestamp = Date.parse(raw);
    return Number.isFinite(timestamp) ? timestamp : null;
  };

  const getMovementTimestamp = (row, dayById) => {
    const day = dayById.get(asId(row?.journee_id || row?.to_journee_id));
    return parseTimestamp(row?.date_mouvement || row?.date || row?.date_heure || row?.created_at ||
      day?.date || day?.date_journee || day?.date_debut);
  };

  const getTransactionDate = (row, dayById) => {
    const direct = row?.date_vente || row?.date || row?.date_heure;
    const day = dayById.get(asId(row?.journee_id));
    const value = direct || day?.date || day?.date_journee || day?.date_debut;
    let timestamp = value ? Date.parse(value) : NaN;
    if (!Number.isFinite(timestamp)) {
      const frenchDate = String(value || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (frenchDate) timestamp = Date.parse(`${frenchDate[3]}-${frenchDate[2]}-${frenchDate[1]}`);
    }
    return Number.isFinite(timestamp) ? timestamp : null;
  };

  const isClosedDay = (day) => Boolean(day && ["cloture", "cloturee"].includes(normalizeStatus(day.statut || day.status)));

  // Comparaison conservatrice pour une copie locale : les champs renseignés
  // doivent être retrouvés dans Sheets. Les horodatages techniques peuvent
  // être normalisés par Apps Script ; les montants et identifiants ne le sont pas.
  const confirmedRow = (local, remote) => Boolean(remote && local && Object.entries(local).every(([key, value]) => {
    if (["lignes", "created_at", "updated_at"].includes(key) || value === undefined || value === null || value === "") return true;
    const other = remote[key];
    if (typeof value === "object") return JSON.stringify(value) === JSON.stringify(other);
    if (["date_heure", "date_vente"].includes(key) && parseTimestamp(value) !== null && parseTimestamp(other) !== null) return parseTimestamp(value) === parseTimestamp(other);
    return other !== undefined && other !== null && String(value) === String(other);
  }));

  const filterSalesData = ({ transactions = [], lines = [], stockMissions = [], days = [], pendingIds, now = Date.now(), serverConfirmedSales = true } = {}) => {
    if (![transactions, lines, stockMissions, days].every(Array.isArray)) return null;
    const hasUniqueKeys = (rows, getId) => {
      const ids = new Set();
      return rows.every((row) => {
        if (!row || typeof row !== "object" || Array.isArray(row)) return false;
        const id = getId(row);
        if (!id || ids.has(id)) return false;
        ids.add(id);
        return true;
      });
    };
    if (!hasUniqueKeys(transactions, getTransactionId) ||
        !hasUniqueKeys(stockMissions, (row) => asId(row.mission_id || row.stock_mission_id)) ||
        !hasUniqueKeys(days, (row) => asId(row.journee_id || row.day_id || row.id)) ||
        !hasUniqueKeys(lines, getLineId)) return null;
    let safePendingIds, pendingDays;
    try {
      safePendingIds = pendingIds instanceof Set ? pendingIds : getPendingMovementContext(window.LugdurumAPI)?.transactionIds ?? null;
      pendingDays = getPendingDayIds();
    } catch { return null; }
    if (safePendingIds === null || pendingDays === null) return null;
    const dayById = new Map(days.map((day) => [asId(day?.journee_id || day?.day_id || day?.id), day]));
    // Une journée clôturée n'est plus un espace de travail, même quand
    // sa mission de stock couvre d'autres journées encore ouvertes.
    // Les références historiques absentes ou ambiguës restent conservées.
    const selectedTransactions = transactions.filter((row) => {
      const id = getTransactionId(row);
      if (id && safePendingIds.has(id)) return true;
      const day = dayById.get(asId(row?.journee_id));
      return !serverConfirmedSales || pendingDays.has(asId(row?.journee_id)) || !isClosedDay(day);
    });
    try {
      const pendingRows = [KEYS.transactions, KEYS.legacyTransactions]
        .flatMap((key) => readArray(key).value)
        .concat(readArray(KEYS.legacyPendingTransactions).value)
        .filter((row) => safePendingIds.has(getTransactionId(row)));
      for (const row of pendingRows) {
        if (!selectedTransactions.some((item) => getTransactionId(item) === getTransactionId(row))) {
          selectedTransactions.push(row);
        }
      }
    } catch {
      return null;
    }
    const selectedIds = new Set(selectedTransactions.map(getTransactionId).filter(Boolean));
    const selectedLines = lines.filter((line) => {
      const transactionId = getLineTransactionId(line);
      return Boolean(transactionId && selectedIds.has(transactionId));
    });
    try {
      const pendingLines = [KEYS.lines, KEYS.legacyLines]
        .flatMap((key) => readArray(key).value)
        .filter((line) => safePendingIds.has(getLineTransactionId(line)) && getLineId(line));
      for (const transaction of readArray(KEYS.legacyPendingTransactions).value) {
        if (!safePendingIds.has(getTransactionId(transaction))) continue;
        for (const line of Array.isArray(transaction.lignes) ? transaction.lignes : []) {
          if (!getLineId(line)) continue;
          const normalizedLine = { ...line, transaction_id: line.transaction_id || getTransactionId(transaction) };
          if (!selectedLines.some((item) => getLineId(item) === getLineId(normalizedLine))) selectedLines.push(normalizedLine);
        }
      }
      for (const line of pendingLines) {
        if (!selectedLines.some((item) => getLineId(item) === getLineId(line))) selectedLines.push(line);
      }
    } catch {
      return null;
    }
    return { transactions: selectedTransactions, lines: selectedLines };
  };

  const hasReliableReconstruction = (row, kind, dayById) => {
    if (kind === "line") return Boolean(getLineId(row) && getLineTransactionId(row));
    return Boolean(getTransactionId(row) && getTransactionDate(row, dayById) !== null);
  };

  const getPendingTransactionIds = (api) => {
    const ids = new Set();
    const pendingWrites = readArray("lugdurum_pending_writes");
    for (const write of pendingWrites.value) {
      const action = asId(write?.action);
      const payload = write?.payload || {};
      if (["saveVenteRapideBundle", "saveTransaction"].includes(action)) {
        const id = getTransactionId(payload.transaction);
        if (!id) return null;
        ids.add(id);
      } else if (action === "batchUpsert") {
        const operations = payload.operations;
        if (!Array.isArray(operations)) return null;
        for (const operation of operations) {
          const sheet = asId(operation?.sheetKey || operation?.sheet_key || operation?.sheet || operation?.sheet_name);
          if (["transactions", "ventesLignes", "ventes_lignes"].includes(sheet)) {
            const row = operation?.row || operation?.data;
            const id = sheet === "transactions" ? getTransactionId(row) : getLineTransactionId(row);
            if (!id) return null;
            ids.add(id);
          }
        }
      }
    }
    if (typeof api?.getPendingWritesCount === "function" &&
        api.getPendingWritesCount() > pendingWrites.value.length) return null;

    const pending = readArray(KEYS.legacyPendingTransactions);
    for (const row of pending.value) {
      const id = getTransactionId(row);
      if (!id) return null;
      ids.add(id);
    }
    try {
      const sumup = JSON.parse(localStorage.getItem("lugdurum_pending_sumup_ticket") || "null");
      const id = getTransactionId(sumup?.transaction);
      if (id) ids.add(id);
    } catch { return null; }
    for (const key of [KEYS.mixedPaymentPartial, "lugdurum_critical_sale_attempt"]) {
      try {
        const record = JSON.parse(localStorage.getItem(key) || "null");
        const id = getTransactionId(record?.transaction);
        if (id) ids.add(id);
      } catch { return null; }
    }
    try {
      const cancellations = JSON.parse(localStorage.getItem(KEYS.mixedPaymentCancellations) || "[]");
      if (!Array.isArray(cancellations)) return null;
      for (const record of cancellations) {
        const id = getTransactionId(record?.transaction) || getTransactionId(record);
        if (id) ids.add(id);
      }
    } catch { return null; }
    if (typeof api?.getLegacyPendingTransactions === "function") {
      const legacy = api.getLegacyPendingTransactions();
      if (!Array.isArray(legacy)) return null;
      for (const row of legacy) {
        const id = getTransactionId(row);
        if (!id) return null;
        ids.add(id);
      }
    }
    return ids;
  };

  // Un lot de clôture encore en file protège les tickets de cette journée,
  // même si Sheets a déjà reçu une partie du lot.
  const getPendingDayIds = () => {
    const ids = new Set();
    const add = (row, closure = false) => {
      const id = asId(row?.journee_id || (closure ? row?.salon_id : ""));
      if (!id) return false;
      ids.add(id);
      return true;
    };
    for (const write of readArray("lugdurum_pending_writes").value) {
      const payload = write?.payload || {};
      if (payload.journee && !add(payload.journee)) return null;
      if (payload.cloture && !add(payload.cloture, true)) return null;
      for (const tx of Array.isArray(payload.transactions) ? payload.transactions : []) {
        if (tx?.journee_id) add(tx);
      }
      if (write?.action !== "batchUpsert") continue;
      if (!Array.isArray(payload.operations)) return null;
      for (const operation of payload.operations) {
        const sheet = normalizeStatus(operation?.sheetKey || operation?.sheet_key || operation?.sheet || operation?.sheet_name);
        const row = operation?.row || operation?.data;
        if (["journees", "journees_vente"].includes(sheet) && !add(row)) return null;
        if (["clotures", "clotures_journees"].includes(sheet) && !add(row, true)) return null;
      }
    }
    return ids;
  };

  const getPendingMovementContext = (api = window.LugdurumAPI) => {
    const transactionIds = getPendingTransactionIds(api);
    if (transactionIds === null) return null;
    const movementIds = new Set();
    const stockMissionIds = new Set();
    const addTransaction = (transaction) => {
      const id = getTransactionId(transaction);
      if (id) transactionIds.add(id);
    };
    const addMovement = (movement) => {
      const id = getMovementId(movement);
      if (!id) return false;
      movementIds.add(id);
      const transactionId = getMovementTransactionId(movement);
      if (transactionId) transactionIds.add(transactionId);
      return true;
    };
    const addStockMission = (mission) => {
      const id = asId(mission?.mission_id || mission?.stock_mission_id);
      if (!id) return false;
      stockMissionIds.add(id);
      return true;
    };
    const queue = readArray("lugdurum_pending_writes");
    for (const write of queue.value) {
      const action = asId(write?.action);
      const payload = write?.payload || {};
      addTransaction(payload.transaction);
      if (action === "upsertMouvementStock" && !addMovement(payload.mouvement || payload.mouvement_stock)) return null;
      if (action === "upsertMissionStock" && !addStockMission(payload.mission || payload.mission_stock)) return null;
      if (action === "saveMissionStockBundle" && !addStockMission(payload.mission_stock || payload.missionStock)) return null;
      const bundled = [payload.mouvements_stock, payload.mouvementsStock, payload.movements]
        .flatMap((value) => Array.isArray(value) ? value : []);
      if (bundled.some((movement) => !addMovement(movement))) return null;
      if (action === "batchUpsert") {
        if (!Array.isArray(payload.operations)) return null;
        for (const operation of payload.operations) {
          const sheet = normalizeStatus(operation?.sheetKey || operation?.sheet_key || operation?.sheet || operation?.sheet_name);
          const row = operation?.row || operation?.data;
          if (["mouvementsstock", "mouvements_stock", "stock_mouvements"].includes(sheet) && !addMovement(row)) return null;
          if (["missionsstock", "missions_stock"].includes(sheet)) {
            if (!addStockMission(row)) return null;
          }
          if (["transactions", "venteslignes", "ventes_lignes"].includes(sheet)) {
            const transactionId = getTransactionId(row) || getLineTransactionId(row);
            if (transactionId) transactionIds.add(transactionId);
          }
        }
      }
    }
    for (const key of ["lugdurum_pending_sumup_ticket", "lugdurum_critical_sale_attempt", KEYS.mixedPaymentPartial]) {
      try { addTransaction(JSON.parse(localStorage.getItem(key) || "null")?.transaction); }
      catch { return null; }
    }
    try {
      const cancellations = JSON.parse(localStorage.getItem(KEYS.mixedPaymentCancellations) || "[]");
      if (!Array.isArray(cancellations)) return null;
      cancellations.forEach((row) => addTransaction(row?.transaction || row));
    } catch { return null; }
    return { transactionIds, movementIds, stockMissionIds };
  };

  const filterStockMovements = ({
    movements = [], stockMissions = [], days = [], now = Date.now(),
    serverConfirmed = false, pendingMovementIds = null, pendingTransactionIds = null,
    protectedMissionIds = []
  } = {}) => {
    if (![movements, stockMissions, days].every(Array.isArray)) return null;
    const hasExplicitPendingContext =
      pendingMovementIds instanceof Set && pendingTransactionIds instanceof Set;
    let pending = { movementIds: new Set(), transactionIds: new Set(), stockMissionIds: new Set() };
    if (!hasExplicitPendingContext) {
      try { pending = getPendingMovementContext(window.LugdurumAPI); }
      catch { return null; }
      if (!pending) return null;
    }
    const pendingMovementSet = pendingMovementIds instanceof Set ? pendingMovementIds : pending.movementIds;
    const pendingTransactionSet = pendingTransactionIds instanceof Set ? pendingTransactionIds : pending.transactionIds;
    const protectedMissions = new Set([
      ...pending.stockMissionIds,
      ...(Array.isArray(protectedMissionIds) ? protectedMissionIds.map(asId) : [])
    ].filter(Boolean));
    const missionIds = new Set();
    const missionsById = new Map();
    const ambiguousMissionIds = new Set();
    for (const mission of stockMissions) {
      const id = asId(mission?.mission_id || mission?.stock_mission_id);
      if (!id) continue;
      if (ambiguousMissionIds.has(id)) continue;
      if (missionIds.has(id) && JSON.stringify(missionsById.get(id)) !== JSON.stringify(mission)) {
        missionsById.delete(id);
        missionIds.delete(id);
        ambiguousMissionIds.add(id);
        continue;
      }
      missionIds.add(id);
      missionsById.set(id, mission);
    }
    const dayById = new Map();
    const ambiguousDayIds = new Set();
    for (const day of days) {
      const id = asId(day?.journee_id || day?.day_id || day?.id);
      if (!id) continue;
      if (ambiguousDayIds.has(id)) continue;
      if (dayById.has(id)) {
        if (JSON.stringify(dayById.get(id)) !== JSON.stringify(day)) {
          dayById.delete(id);
          ambiguousDayIds.add(id);
        }
      } else {
        dayById.set(id, day);
      }
    }
    const terminalStatuses = new Set([
      "cloture", "cloturee", "termine", "terminee", "annule", "annulee",
      "refuse", "refusee", "rembourse", "remboursee", "archive", "archivee"
    ]);
    const cutoff = now - STOCK_CACHE_MAX_AGE_MS;
    const seenMovements = new Map();
    const deduplicated = [];
    for (const movement of movements) {
      const id = getMovementId(movement);
      if (!id) { deduplicated.push(movement); continue; }
      if (seenMovements.has(id)) {
        if (JSON.stringify(seenMovements.get(id)) !== JSON.stringify(movement)) return null;
        continue;
      }
      seenMovements.set(id, movement);
      deduplicated.push(movement);
    }
    return deduplicated.filter((movement) => {
      if (!movement || typeof movement !== "object" || Array.isArray(movement)) return true;
      const id = getMovementId(movement);
      const transactionId = getMovementTransactionId(movement);
      if (!id || pendingMovementSet.has(id) || (transactionId && pendingTransactionSet.has(transactionId))) return true;
      if (!serverConfirmed) return true;
      const timestamp = getMovementTimestamp(movement, dayById);
      if (timestamp === null || timestamp >= cutoff) return true;
      const day = dayById.get(asId(movement.journee_id || movement.to_journee_id));
      let missionId = getStockMissionId(movement);
      if (!missionId && day) missionId = asId(day.stock_mission_id || day.mission_stock_id);
      // Older records may carry mission_id as the stock mission ID. Accept it
      // only when it exactly matches a missions_stock ID; event IDs stay distinct.
      if (!missionId && missionIds.has(asId(movement.mission_id))) missionId = asId(movement.mission_id);
      if (!missionId) return true;
      if (protectedMissions.has(missionId)) return true;
      if (ambiguousMissionIds.has(missionId)) return true;
      const mission = missionsById.get(missionId);
      if (!mission) return true;
      const status = normalizeStatus(mission.statut || mission.status);
      return !terminalStatuses.has(status);
    });
  };

  const measureStorage = () => {
    try {
      let bytes = 0;
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        const value = localStorage.getItem(key);
        if (key !== null && value !== null) bytes += (key.length + value.length) * 2;
      }
      return bytes;
    } catch { return null; }
  };

  const measureKeys = (keys) => Object.fromEntries(keys.map((key) => [key, keyBytes(key)]));

  const compactJsonKey = (key, transform) => {
    const raw = localStorage.getItem(key);
    if (raw === null) return false;
    let original;
    let next;
    try {
      original = JSON.parse(raw);
      next = transform(original);
    } catch { return false; }
    if (next === null || next === undefined) return false;
    const serialized = JSON.stringify(next);
    if (serialized.length >= raw.length) return false;
    try {
      localStorage.setItem(key, serialized);
      return localStorage.getItem(key) === serialized;
    } catch {
      try {
        localStorage.removeItem(key);
        localStorage.setItem(key, serialized);
        return localStorage.getItem(key) === serialized;
      } catch (error) {
        try {
          if (localStorage.getItem(key) === null) localStorage.setItem(key, raw);
        } catch { /* Keep the smaller server-confirmed value if another tab changed quota. */ }
        reportStorageFailure({ key, stage: "quota-compaction", error: error?.message || error, recovery: "compaction-failed" });
        return false;
      }
    }
  };

  const compactHomeCache = (now) => {
    const optimizer = window.LugdurumHomeCacheOptimizer;
    if (typeof optimizer?.compact !== "function") return false;
    return compactJsonKey(KEYS.homeData, (cache) => {
      if (!cache || typeof cache !== "object" || Array.isArray(cache)) return null;
      const payload = cache.payload || cache;
      const compacted = optimizer.compact(payload, { now, serverConfirmedMovements: true, serverConfirmedSales: false });
      if (!compacted) return null;
      return cache.payload ? { ...cache, payload: compacted } : compacted;
    });
  };

  const compactClosureSnapshot = (now, pending) => compactJsonKey(KEYS.closureSnapshot, (snapshot) => {
    const data = snapshot?.data;
    if (!data || !Array.isArray(data.mouvementsStock) || !Array.isArray(data.missionsStock) || !Array.isArray(data.journees)) return null;
    const filteredMovements = filterStockMovements({
      movements: data.mouvementsStock,
      stockMissions: data.missionsStock,
      days: data.journees,
      now,
      serverConfirmed: true,
      pendingMovementIds: pending.movementIds,
      pendingTransactionIds: pending.transactionIds
    });
    if (!filteredMovements) return null;
    // Sans lecture Sheets, ne pas supprimer un ticket de ce snapshot :
    // il peut s'agir de l'unique copie d'une vente non confirmée.
    const nextData = { ...data, mouvementsStock: filteredMovements };
    return { ...snapshot, data: nextData };
  });

  const compactDuplicateMovementCache = () => {
    try {
      const operational = localStorage.getItem(KEYS.movements);
      const secondary = localStorage.getItem(KEYS.movementsSecondary);
      if (operational === null || secondary === null) return false;
      if (operational === secondary) {
        localStorage.removeItem(KEYS.movementsSecondary);
        return true;
      }
      const canonicalRows = JSON.parse(operational);
      const secondaryRows = JSON.parse(secondary);
      if (!Array.isArray(canonicalRows) || !Array.isArray(secondaryRows)) return false;
      const canonicalById = new Map(canonicalRows.map((row) => [getMovementId(row), row]).filter(([id]) => id));
      const isRedundantSubset = secondaryRows.every((row) => {
        const id = getMovementId(row);
        return Boolean(id && canonicalById.has(id) && JSON.stringify(canonicalById.get(id)) === JSON.stringify(row));
      });
      if (isRedundantSubset) {
        localStorage.removeItem(KEYS.movementsSecondary);
        return true;
      }
    } catch { /* Preserve diverging or unreadable cache copies. */ }
    return false;
  };

  const compactMovementCache = (pending) => compactJsonKey(KEYS.movements, (movements) => {
    if (!Array.isArray(movements)) return null;
    let missions;
    let days;
    try {
      missions = readArray("lugdurum_missions_stock").value;
      days = readArray("lugdurum_journees").value;
    } catch { return null; }
    const filtered = filterStockMovements({
      movements, stockMissions: missions, days, serverConfirmed: true,
      pendingMovementIds: pending.movementIds,
      pendingTransactionIds: pending.transactionIds
    });
    return filtered;
  });

  const compactDuplicateTransactionBackup = (pending) => compactJsonKey(KEYS.transactionBackup, (backup) => {
    if (!Array.isArray(backup)) return null;
    let canonical;
    try { canonical = readArray(KEYS.transactions).value; } catch { return null; }
    const byId = new Map(canonical.map((row) => [getTransactionId(row), row]).filter(([id]) => id));
    const next = backup.filter((row) => {
      const id = getTransactionId(row);
      if (!id || pending.transactionIds.has(id)) return true;
      const cached = byId.get(id);
      return !cached || JSON.stringify(cached) !== JSON.stringify(row);
    });
    return next;
  });

  const recoverImmediate = ({ rebuildReserve = true } = {}) => {
    const measuredKeys = [KEYS.homeData, KEYS.closureSnapshot, KEYS.movements,
      KEYS.movementsSecondary, KEYS.transactions, KEYS.lines, KEYS.transactionBackup];
    const beforeBytes = measureStorage();
    const beforeBytesByKey = measureKeys(measuredKeys);
    let pending = null;
    try { pending = getPendingMovementContext(window.LugdurumAPI); }
    catch { /* A damaged critical queue blocks pruning; it does not block the cash UI. */ }
    let changed = false;
    const removed = [];
    if (pending) {
      if (compactHomeCache(Date.now())) { changed = true; removed.push(KEYS.homeData); }
      if (compactClosureSnapshot(Date.now(), pending)) { changed = true; removed.push(KEYS.closureSnapshot); }
      if (compactDuplicateMovementCache()) { changed = true; removed.push(KEYS.movementsSecondary); }
      if (compactMovementCache(pending)) { changed = true; removed.push(KEYS.movements); }
      if (compactDuplicateTransactionBackup(pending)) { changed = true; removed.push(KEYS.transactionBackup); }
    }
    if (rebuildReserve) ensureReserve();
    const afterBytes = measureStorage();
    const afterBytesByKey = measureKeys(measuredKeys);
    const sizeKnown = Number.isFinite(beforeBytes) && Number.isFinite(afterBytes);
    const result = {
      version: VERSION,
      attempted_at: new Date().toISOString(),
      result: changed ? "recovered" : "no-safe-cache-reduction",
      reason: pending ? "" : "critical-write-state-uncertain",
      beforeBytes,
      afterBytes,
      removedBytes: sizeKnown ? Math.max(0, beforeBytes - afterBytes) : null,
      beforeBytesByKey,
      afterBytesByKey,
      changedKeys: [...new Set(removed)],
      criticalWritesPreserved: pending !== null,
      pendingWrites: (() => { try { return window.LugdurumAPI?.getPendingWritesCount?.() ?? readArray("lugdurum_pending_writes").value.length; } catch { return null; } })(),
      critical_reserve_available: (() => { try { return localStorage.getItem(KEYS.criticalReserve)?.length >= RESERVE_CHARS; } catch { return false; } })(),
      critical_reserve_bytes: (() => { try { return localStorage.getItem(KEYS.criticalReserve)?.length >= RESERVE_CHARS ? RESERVE_CHARS * 2 : 0; } catch { return 0; } })()
    };
    // Include the bounded diagnostic record in the final measurement. Rewriting
    // it after measuring can otherwise make the displayed "after" figure stale.
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const serialized = JSON.stringify(result);
        if (localStorage.getItem(KEYS.diagnostics) !== serialized) {
          localStorage.setItem(KEYS.diagnostics, serialized);
        }
        const measuredAfter = measureStorage();
        if (!Number.isFinite(measuredAfter)) break;
        result.afterBytes = measuredAfter;
        result.removedBytes = Number.isFinite(beforeBytes) ? Math.max(0, beforeBytes - measuredAfter) : null;
      }
      localStorage.setItem(KEYS.diagnostics, JSON.stringify(result));
    } catch { /* best effort after freeing space */ }
    return result;
  };

  // Le cache accueil est une projection reconstruite à chaque lecture réseau,
  // jamais la file officielle ni le journal d'encaissement. Sous pression,
  // l'utilisateur peut sacrifier cette projection pour conserver ses ventes.
  const canCacheHomeData = (value) => {
    try {
      const current = measureStorage();
      const old = keyBytes(KEYS.homeData);
      const next = (KEYS.homeData.length + JSON.stringify(value).length) * 2;
      return Number.isFinite(current) && Number.isFinite(old) &&
        current - old + next <= HOME_CACHE_BUDGET_BYTES;
    } catch { return false; }
  };

  const recoverEmergency = () => {
    const before = measureStorage();
    const immediate = recoverImmediate();
    let evictedHome = false;
    // Uniquement sur action explicite, en ligne et avec les journaux
    // critiques lisibles. Ne jamais effacer les caches de ventes/stock ici.
    if (typeof navigator !== "undefined" && navigator.onLine === true &&
        Number.isFinite(before) && before >= EMERGENCY_STORAGE_BYTES &&
        (!immediate.critical_reserve_available || immediate.afterBytes >= EMERGENCY_STORAGE_BYTES)) {
      try {
        const pending = getPendingMovementContext(window.LugdurumAPI);
        const raw = localStorage.getItem(KEYS.homeData);
        const cache = raw === null ? null : JSON.parse(raw);
        if (pending && cache && typeof cache.saved_at === "string" &&
            cache.payload && typeof cache.payload === "object" && !Array.isArray(cache.payload)) {
          localStorage.removeItem(KEYS.homeData);
          evictedHome = localStorage.getItem(KEYS.homeData) === null;
        }
      } catch { /* En cas d'incertitude, conserver la projection. */ }
    }
    const reserveReady = ensureReserve();
    const after = measureStorage();
    return {
      ...immediate,
      result: evictedHome ? "emergency-home-cache-evicted" : immediate.result,
      beforeBytes: before,
      afterBytes: after,
      removedBytes: Number.isFinite(before) && Number.isFinite(after) ? Math.max(0, before - after) : null,
      changedKeys: [...new Set([...(immediate.changedKeys || []), ...(evictedHome ? [KEYS.homeData] : [])])],
      critical_reserve_available: reserveReady,
      homeCacheEvicted: evictedHome
    };
  };

  const clean = async () => {
    const startedAt = new Date().toISOString();
    const diagnostic = { version: VERSION, attempted_at: startedAt, result: "running", reason: "" };
    const finish = (result) => {
      const reserveReady = ensureReserve();
      let previous = {};
      try { previous = JSON.parse(localStorage.getItem(KEYS.diagnostics) || "{}") || {}; }
      catch { /* Rebuild only this small best-effort diagnostic record. */ }
      const snapshot = {
        ...previous, ...diagnostic, ...result,
        critical_reserve_available: reserveReady,
        critical_reserve_bytes: reserveReady ? RESERVE_CHARS * 2 : 0,
        result: result.result || (result.skipped ? "skipped" : "completed"),
        completed_at: new Date().toISOString()
      };
      try { localStorage.setItem(KEYS.diagnostics, JSON.stringify(snapshot)); } catch { /* best effort */ }
      return result;
    };
    if (typeof navigator !== "undefined" && navigator.onLine === false) return finish({ skipped: "offline" });

    const keys = [KEYS.transactions, KEYS.lines, KEYS.legacyTransactions, KEYS.legacyLines];
    const watchedKeys = [...keys, KEYS.transactionBackup, KEYS.homeData, KEYS.closureSnapshot, KEYS.legacyPendingTransactions, "lugdurum_pending_writes", "lugdurum_pending_sumup_ticket", "lugdurum_critical_sale_attempt", KEYS.mixedPaymentPartial, KEYS.mixedPaymentCancellations];
    let previous;
    let previousPartial = null;
    let beforeBytesByKey = null;
    let criticalPaymentSnapshots = null;
    let watchedBefore = null;
    try {
      criticalPaymentSnapshots = Object.fromEntries(
        [KEYS.mixedPaymentPartial, KEYS.mixedPaymentCancellations].map((key) => [key, localStorage.getItem(key)])
      );
      // Données d'encaissement : un cache reconstructible ne peut ni les
      // supprimer ni démarrer si leur état local est illisible.
      for (const [key, raw] of Object.entries(criticalPaymentSnapshots)) {
        if (raw === null) continue;
        const parsed = JSON.parse(raw);
        if (key === KEYS.mixedPaymentCancellations && !Array.isArray(parsed)) {
          return finish({ skipped: "mixed-cancellation-journal-uncertain" });
        }
        if (key === KEYS.mixedPaymentPartial && (!parsed || typeof parsed !== "object" || !parsed.transaction?.transaction_id)) {
          return finish({ skipped: "mixed-payment-partial-uncertain" });
        }
      }
      previous = Object.fromEntries(keys.map((key) => [key, readArray(key)]));
      const backupBefore = readArray(KEYS.transactionBackup);
      watchedBefore = Object.fromEntries(watchedKeys.map((key) => [key, localStorage.getItem(key)]));
      beforeBytesByKey = Object.fromEntries(keys.map((key) => [key, keyBytes(key)]));
      if (keys.every((key) => previous[key].value.length === 0) && backupBefore.value.length === 0 && !localStorage.getItem(KEYS.homeData) && !localStorage.getItem(KEYS.closureSnapshot)) {
        return finish({ skipped: "empty-cache" });
      }
      previousPartial = localStorage.getItem(KEYS.partialMarker);
      const api = window.LugdurumAPI;
      const pendingBeforeRead = getPendingMovementContext(api)?.transactionIds ?? null;
      if (pendingBeforeRead === null) return finish({ skipped: "writes-uncertain" });
      const [transactions, lines, stockMissions, days] = await Promise.all([
        getArray(api, "getTransactions", { maintenance: true }),
        getArray(api, "getVentesLignes", { maintenance: true }),
        getArray(api, "getMissionsStock", { maintenance: true }),
        getArray(api, "getJournees", { maintenance: true })
      ]);

      const uniqueIds = (rows, getId) => {
        const ids = new Set();
        for (const row of rows) {
          const id = getId(row);
          if (!id || ids.has(id)) return false;
          ids.add(id);
        }
        return true;
      };
      if (!uniqueIds(transactions, getTransactionId)) return finish({ skipped: "transactions-uncertain" });
      if (!uniqueIds(lines, getLineId)) return finish({ skipped: "lines-uncertain" });
      if (!uniqueIds(stockMissions, (row) => asId(row.mission_id || row.stock_mission_id))) return finish({ skipped: "missions-uncertain" });
      if (!uniqueIds(days, (row) => asId(row.journee_id || row.day_id || row.id))) return finish({ skipped: "days-uncertain" });

      const pendingIds = getPendingMovementContext(api)?.transactionIds ?? null;
      if (pendingIds === null) return finish({ skipped: "writes-uncertain" });
      // La lecture réseau n'est pas atomique : une vente créée, confirmée ou
      // modifiée pendant celle-ci impose de recommencer, jamais de restaurer
      // un ancien journal de paiement.
      if (watchedKeys.some((key) => localStorage.getItem(key) !== watchedBefore[key])) return finish({ skipped: "local-state-changed" });
      for (const id of pendingBeforeRead) pendingIds.add(id);
      const pendingDays = getPendingDayIds();
      if (pendingDays === null) return finish({ skipped: "writes-uncertain" });
      for (const row of transactions) if (pendingDays.has(asId(row.journee_id))) pendingIds.add(getTransactionId(row));
      const remoteTx = new Map(transactions.map((row) => [getTransactionId(row), row]));
      const remoteLines = new Map(lines.map((row) => [getLineId(row), row]));
      const localLines = [...previous[KEYS.lines].value, ...previous[KEYS.legacyLines].value];
      const localTransactions = [...previous[KEYS.transactions].value, ...previous[KEYS.legacyTransactions].value, ...backupBefore.value];
      // Un ticket ne doit pas disparaître si une ligne locale n'a pas été
      // retrouvée dans Sheets, même si la transaction seule existe déjà.
      const uncertainIds = new Set();
      const lineConfirmed = (line, id = getLineTransactionId(line)) => {
        const remote = remoteLines.get(getLineId(line));
        return Boolean(id && remote && getLineTransactionId(remote) === id && confirmedRow(line, remote));
      };
      for (const line of localLines) {
        const id = getLineTransactionId(line);
        if (id && !lineConfirmed(line)) uncertainIds.add(id);
      }
      for (const row of localTransactions) {
        const id = getTransactionId(row);
        if (!id) continue;
        if (!confirmedRow(row, remoteTx.get(id)) ||
            (Array.isArray(row.lignes) && row.lignes.some((line) => !lineConfirmed(line, id)))) uncertainIds.add(id);
      }
      for (const id of uncertainIds) pendingIds.add(id);
      const filtered = filterSalesData({ transactions, lines, stockMissions, days, pendingIds });
      if (!filtered) return finish({ skipped: "remote-data-uncertain" });

      // Des ventes hors ligne peuvent ne pas apparaître dans Sheets. Les
      // conserver jusqu'à confirmation, sans toucher à la file de synchronisation.
      for (const id of pendingIds) {
        if (filtered.transactions.some((row) => getTransactionId(row) === id)) continue;
        const local = [...keys.flatMap((key) => previous[key].value), ...readArray(KEYS.legacyPendingTransactions).value]
          .find((row) => getTransactionId(row) === id);
        if (local) filtered.transactions.push(local);
      }
      for (const id of pendingIds) {
        for (const row of keys.flatMap((key) => previous[key].value)) {
          if (getLineId(row) && getLineTransactionId(row) === id &&
              !filtered.lines.some((line) => getLineId(line) === getLineId(row))) {
            filtered.lines.push(row);
          }
        }
      }
      const dayById = new Map(days.map((day) => [asId(day.journee_id || day.day_id || day.id), day]));
      const dedupeExactRows = (rows) => {
        const seen = new Set();
        return rows.filter((row) => {
          let fingerprint;
          try { fingerprint = JSON.stringify(row); } catch { return true; }
          if (seen.has(fingerprint)) return false;
          seen.add(fingerprint);
          return true;
        });
      };
      const remoteTransactionIds = new Set(transactions.map(getTransactionId).filter(Boolean));
      const remoteLineIds = new Set(lines.map(getLineId).filter(Boolean));
      const remoteTransactionById = new Map(transactions.map((row) => [getTransactionId(row), row]));
      const filteredTransactionJson = new Set(filtered.transactions.map((row) => JSON.stringify(row)));
      const preservedTransactions = dedupeExactRows([
        ...previous[KEYS.transactions].value.filter((row) => !getTransactionId(row) || !remoteTransactionIds.has(getTransactionId(row)) || !confirmedRow(row, remoteTx.get(getTransactionId(row)))),
        ...previous[KEYS.legacyTransactions].value.filter((row) =>
          !hasReliableReconstruction(row, "transaction", dayById) || !remoteTransactionIds.has(getTransactionId(row))
        )
      ]).filter((row) => !filteredTransactionJson.has(JSON.stringify(row)));
      const uncertainTransactionIds = new Set(preservedTransactions.map(getTransactionId).filter(Boolean));
      const remoteLineById = new Map(lines.map((line) => [getLineId(line), line]));
      const filteredLineJson = new Set(filtered.lines.map((row) => JSON.stringify(row)));
      const preservedLines = dedupeExactRows([
        ...previous[KEYS.lines].value.filter((row) =>
          !getLineId(row) || uncertainTransactionIds.has(getLineTransactionId(row)) || !remoteLineIds.has(getLineId(row)) || !lineConfirmed(row)
        ),
        ...previous[KEYS.legacyLines].value.filter((row) =>
          !hasReliableReconstruction(row, "line") ||
          uncertainTransactionIds.has(getLineTransactionId(row)) ||
          !remoteLineIds.has(getLineId(row))
        )
      ]).filter((row) => !filteredLineJson.has(JSON.stringify(row)));
      // Une divergence conserve la valeur canonique locale, sans dupliquer
      // le même ID. Les versions legacy divergentes restent en legacy.
      const mergeCanonical = (remoteRows, preservedRows, localRows, getId) => {
        const out = [...remoteRows];
        const positions = new Map(out.map((row, i) => [getId(row), i]).filter(([id]) => id));
        for (const row of preservedRows) {
          const id = getId(row);
          if (!id || !positions.has(id)) {
            if (id) positions.set(id, out.length);
            out.push(row);
          }
        }
        const preserve = new Set(preservedRows);
        for (const row of localRows) {
          const id = getId(row);
          if (id && positions.has(id) && preserve.has(row)) out[positions.get(id)] = row;
        }
        return out;
      };
      const hasConflictingIds = (rows, getId) => {
        const seen = new Map();
        for (const row of rows) {
          const id = getId(row);
          if (!id) continue;
          const json = JSON.stringify(row);
          if (seen.has(id) && seen.get(id) !== json) return true;
          seen.set(id, json);
        }
        return false;
      };
      if (hasConflictingIds(previous[KEYS.transactions].value, getTransactionId) ||
          hasConflictingIds(previous[KEYS.lines].value, getLineId)) return finish({ skipped: "local-cache-conflict" });
      const nextTransactions = mergeCanonical(filtered.transactions, preservedTransactions, previous[KEYS.transactions].value, getTransactionId);
      const retainedIds = new Set(nextTransactions.map(getTransactionId).filter(Boolean));
      const next = {
        [KEYS.transactions]: nextTransactions,
        [KEYS.lines]: mergeCanonical(
          filtered.lines.filter((line) => Boolean(getLineId(line) && getLineTransactionId(line) && retainedIds.has(getLineTransactionId(line)))),
          preservedLines, previous[KEYS.lines].value, getLineId
        )
      };
      const removedTransactions = previous[KEYS.transactions].value.filter((row) => {
        const id = getTransactionId(row);
        return id && !next[KEYS.transactions].some((item) => getTransactionId(item) === id);
      }).length;
      const removedLines = previous[KEYS.lines].value.filter((row) => {
        const id = getLineId(row);
        return id && !next[KEYS.lines].some((item) => getLineId(item) === id);
      }).length;
      const canonicalKeys = [KEYS.transactions, KEYS.lines];

      // Un recontrôle juste avant les remplacements protège les ventes créées
      // pendant les lectures réseau. En cas d'incertitude, aucun cache n'est modifié.
      const pendingBeforeWrite = getPendingMovementContext(api)?.transactionIds ?? null;
      if (pendingBeforeWrite === null) return finish({ skipped: "writes-pending-or-uncertain" });
      if (watchedKeys.some((key) => localStorage.getItem(key) !== watchedBefore[key]) ||
          [...pendingBeforeWrite].some((id) => !pendingIds.has(id))) return finish({ skipped: "local-state-changed" });
      try {
        // Si les clés legacy sont des copies exactes, la clé canonique conserve
        // déjà chaque octet utile : la retirer d'abord libère la place sous quota.
        for (const [legacyKey, canonicalKey] of [
          [KEYS.legacyTransactions, KEYS.transactions],
          [KEYS.legacyLines, KEYS.lines]
        ]) {
          if (previous[legacyKey].exists && previous[legacyKey].raw === previous[canonicalKey].raw) {
            localStorage.removeItem(legacyKey);
          }
        }
        for (const key of canonicalKeys) localStorage.setItem(key, JSON.stringify(next[key]));
        // Offline views must continue to identify these operational caches as
        // partial histories; the complete history remains available online.
        localStorage.setItem(KEYS.partialMarker, "1");
        // Les divergences incertaines ont été recopiées dans la source canonique
        // ou restent en legacy si une même clé métier porte un contenu différent.
        const nextTransactionJson = new Set(next[KEYS.transactions].map((item) => JSON.stringify(item)));
        const nextLineJson = new Set(next[KEYS.lines].map((item) => JSON.stringify(item)));
        const legacyTransactionSafeToRemove = previous[KEYS.legacyTransactions].value.every((row) => {
          const id = getTransactionId(row);
          const exactCanonical = nextTransactionJson.has(JSON.stringify(row));
          const remote = remoteTransactionById.get(id);
          return exactCanonical || (hasReliableReconstruction(row, "transaction", dayById) && remote && JSON.stringify(remote) === JSON.stringify(row));
        });
        const legacyLineSafeToRemove = previous[KEYS.legacyLines].value.every((row) => {
          const id = getLineId(row);
          const exactCanonical = nextLineJson.has(JSON.stringify(row));
          const remote = remoteLineById.get(id);
          return exactCanonical || (hasReliableReconstruction(row, "line") && remote && JSON.stringify(remote) === JSON.stringify(row));
        });
        if (legacyTransactionSafeToRemove) {
          try { localStorage.removeItem(KEYS.legacyTransactions); } catch { /* Migration retry on next load. */ }
        }
        if (legacyLineSafeToRemove) {
          try { localStorage.removeItem(KEYS.legacyLines); } catch { /* Migration retry on next load. */ }
        }
      } catch (error) {
        for (const key of canonicalKeys) {
          try {
            const old = previous[key];
            if (old.exists) localStorage.setItem(key, old.raw);
            else localStorage.removeItem(key);
          } catch { /* Best-effort rollback on quota failure. */ }
        }
        // Les copies identiques retirées avant l'écriture sont déjà intégralement
        // conservées dans leur clé canonique et n'ont pas besoin d'être restaurées.
        try {
          if (previousPartial === null) localStorage.removeItem(KEYS.partialMarker);
          else localStorage.setItem(KEYS.partialMarker, previousPartial);
        } catch { /* Best-effort rollback on quota failure. */ }
        throw error;
      }
      // Les sauvegardes peuvent inclure les lignes imbriquées ; ne retirer
      // que les tickets de journées confirmées et intégralement retrouvés.
      const closedConfirmed = (row) => {
        const id = getTransactionId(row);
        const remote = remoteTx.get(id);
        return Boolean(id && !pendingIds.has(id) && remote && !pendingDays.has(asId(remote.journee_id)) &&
          isClosedDay(dayById.get(asId(remote.journee_id))) &&
          confirmedRow(row, remote) &&
          (!Array.isArray(row.lignes) || row.lignes.every((line) => lineConfirmed(line, id))));
      };
      const pruneProjection = (data) => {
        if (!data || !Array.isArray(data.transactions)) return null;
        const removed = new Set(data.transactions.filter(closedConfirmed).map(getTransactionId));
        for (const row of data.transactions) if (!closedConfirmed(row)) removed.delete(getTransactionId(row));
        const projectionLines = Array.isArray(data.ventesLignes) ? data.ventesLignes : [];
        // Une ligne divergente protège aussi son ticket dans cette projection.
        for (const line of projectionLines) if (!lineConfirmed(line)) removed.delete(getLineTransactionId(line));
        const next = { ...data, transactions: data.transactions.filter((row) => !removed.has(getTransactionId(row))) };
        if (Array.isArray(data.ventesLignes)) next.ventesLignes = projectionLines.filter((line) => !removed.has(getLineTransactionId(line)));
        return next;
      };
      compactJsonKey(KEYS.transactionBackup, (rows) => Array.isArray(rows) ? rows.filter((row) => !closedConfirmed(row)) : null);
      compactJsonKey(KEYS.closureSnapshot, (snapshot) => {
        const data = pruneProjection(snapshot?.data);
        return data ? { ...snapshot, data } : null;
      });
      compactJsonKey(KEYS.homeData, (cache) => {
        const payload = cache?.payload;
        if (!payload || typeof payload !== "object") return null;
        const envelopeKey = ["homeData", "home_data", "home"].find((key) => payload[key] && typeof payload[key] === "object");
        const envelope = envelopeKey ? payload[envelopeKey] : payload;
        const tablesKey = ["tables", "coreData", "core_data", "data"].find((key) => envelope[key] && typeof envelope[key] === "object");
        if (!tablesKey) return null;
        const tables = pruneProjection(envelope[tablesKey]);
        if (!tables) return null;
        const nextEnvelope = { ...envelope, [tablesKey]: tables };
        return { ...cache, payload: envelopeKey ? { ...payload, [envelopeKey]: nextEnvelope } : nextEnvelope };
      });
      return finish({
        result: "refreshed",
        removedTransactions,
        removedLines,
        beforeBytesByKey,
        afterBytesByKey: Object.fromEntries(keys.map((key) => [key, keyBytes(key)])),
        removedBytes: Object.values(beforeBytesByKey).some((value) => value === null) || keys.some((key) => keyBytes(key) === null)
          ? null
          : Object.values(beforeBytesByKey).reduce((sum, value) => sum + value, 0) - keys.reduce((sum, key) => sum + keyBytes(key), 0),
        retainedTransactions: next[KEYS.transactions].length,
        retainedLines: next[KEYS.lines].length,
        preservedLegacyTransactions: preservedTransactions.length,
        preservedLegacyLines: preservedLines.length
      });
    } catch (error) {
      console.warn("Actualisation du cache des ventes ignorée", error);
      const quota = isQuotaException(error);
      return finish({ skipped: quota ? "quota" : "error", reason: String(error?.message || error).slice(0, 120) });
    }
  };

  let inFlight = null;
  const run = () => {
    if (inFlight) return inFlight;
    // Récupération locale d'abord : elle fonctionne hors réseau et ne doit
    // jamais attendre getTransactions pour rendre la caisse à nouveau disponible.
    recoverImmediate();
    inFlight = new Promise((resolve) => {
      const start = () => { clean().then(resolve); };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(start, { timeout: 1500 });
      } else {
        window.setTimeout(start, 0);
      }
    }).finally(() => { inFlight = null; });
    return inFlight;
  };

  const writeReserve = () => {
    try {
      const existing = localStorage.getItem(KEYS.criticalReserve);
      if (existing && existing.length >= RESERVE_CHARS) return true;
      localStorage.setItem(KEYS.criticalReserve, "0".repeat(RESERVE_CHARS));
      return localStorage.getItem(KEYS.criticalReserve)?.length >= RESERVE_CHARS;
    } catch { return false; }
  };

  let reserveRecoveryInFlight = false;
  const ensureReserve = () => {
    if (writeReserve()) return true;
    if (reserveRecoveryInFlight) return false;
    reserveRecoveryInFlight = true;
    try {
      const result = recoverImmediate({ rebuildReserve: false });
      return result.removedBytes > 0 && writeReserve();
    } catch { return false; }
    finally { reserveRecoveryInFlight = false; }
  };

  const releaseReserve = () => {
    try {
      if (localStorage.getItem(KEYS.criticalReserve) === null) return false;
      localStorage.removeItem(KEYS.criticalReserve);
      return true;
    } catch { return false; }
  };

  const reportStorageFailure = ({ key = "", stage = "", error = "", recovery = "" } = {}) => {
    const previous = (() => {
      try { return JSON.parse(localStorage.getItem(KEYS.diagnostics) || "null") || {}; }
      catch { return {}; }
    })();
    const snapshot = {
      ...previous,
      version: VERSION,
      last_quota_error_at: new Date().toISOString(),
      quota_key: String(key).slice(0, 80),
      quota_stage: String(stage).slice(0, 80),
      quota_reason: String(error).slice(0, 120),
      recovery_result: String(recovery).slice(0, 80),
      critical_reserve_available: (() => {
        try { return localStorage.getItem(KEYS.criticalReserve)?.length >= RESERVE_CHARS; }
        catch { return false; }
      })(),
      critical_reserve_bytes: (() => {
        try { return localStorage.getItem(KEYS.criticalReserve)?.length >= RESERVE_CHARS ? RESERVE_CHARS * 2 : 0; }
        catch { return 0; }
      })()
    };
    try { localStorage.setItem(KEYS.diagnostics, JSON.stringify(snapshot)); }
    catch { /* Quota may prevent diagnostics; keep this path best-effort. */ }
    return snapshot;
  };

  window.LugdurumSalesCacheCleanup = Object.freeze({
    run,
    filterSalesData,
    filterStockMovements,
    isQuotaException,
    recoverImmediate,
    recoverEmergency,
    canCacheHomeData,
    version: VERSION,
    reportStorageFailure,
    releaseReserve,
    ensureReserve,
    getDiagnostics: () => {
      try {
        const value = JSON.parse(localStorage.getItem(KEYS.diagnostics) || "null");
        if (!value || value.version !== VERSION) return null;
        const reserveAvailable = localStorage.getItem(KEYS.criticalReserve)?.length >= RESERVE_CHARS;
        return {
          ...value,
          critical_reserve_available: Boolean(reserveAvailable),
          critical_reserve_bytes: reserveAvailable ? RESERVE_CHARS * 2 : 0
        };
      } catch { return null; }
    },
    isPartial: () => {
      try { return localStorage.getItem(KEYS.partialMarker) === "1"; } catch { return false; }
    }
  });

  // Prépare la marge locale dès l'ouverture. Si elle manque ou si l'origine
  // est déjà très chargée, la récupération est relancée après les scripts
  // différés afin que l'optimiseur de l'accueil soit lui aussi disponible.
  const initialReserveReady = writeReserve();
  const initialStorageBytes = measureStorage();
  if (!initialReserveReady) recoverImmediate({ rebuildReserve: false });
  if ((!initialReserveReady || (initialStorageBytes !== null && initialStorageBytes > 3 * 1024 * 1024)) &&
      typeof window.setTimeout === "function") {
    window.setTimeout(() => {
      recoverImmediate({ rebuildReserve: false });
      ensureReserve();
    }, 0);
  }
})();
