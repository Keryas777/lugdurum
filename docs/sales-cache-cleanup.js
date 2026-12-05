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
    mixedPaymentCancellations: "lugdurum_mixed_payment_cancellations"
  };
  const VERSION = "5-protect-mixed-payment-records";
  const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const RESERVE_CHARS = 16 * 1024;

  const asId = (value) => String(value ?? "").trim();
  const normalizeStatus = (value) => String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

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

  const filterSalesData = ({ transactions = [], lines = [], stockMissions = [], days = [], pendingIds, now = Date.now() } = {}) => {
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
    const safePendingIds = pendingIds instanceof Set ? pendingIds : getPendingTransactionIds(window.LugdurumAPI);
    if (safePendingIds === null) return null;
    const dayById = new Map(days.map((day) => [asId(day?.journee_id || day?.day_id || day?.id), day]));
    const knownMissionIds = new Set(stockMissions.map((mission) => asId(mission?.mission_id || mission?.stock_mission_id)).filter(Boolean));
    const missionById = new Map(stockMissions.map((mission) => [asId(mission?.mission_id || mission?.stock_mission_id), mission]));
    const activeMissionIds = new Set(stockMissions.filter((mission) => {
      const status = normalizeStatus(mission?.statut || mission?.status);
      return !["cloture", "cloturee", "termine", "terminee", "annule", "annulee", "refuse", "refusee", "rembourse", "remboursee"].includes(status);
    }).map((mission) => asId(mission?.mission_id || mission?.stock_mission_id)).filter(Boolean));
    const selectedTransactions = transactions.filter((row) => {
      const id = getTransactionId(row);
      if (id && safePendingIds.has(id)) return true;
      const stockMissionId = getStockMissionId(row) || getStockMissionId(dayById.get(asId(row?.journee_id)));
      if (stockMissionId && activeMissionIds.has(stockMissionId)) return true;
      if (stockMissionId && !knownMissionIds.has(stockMissionId)) return true;
      const timestamp = getTransactionDate(row, dayById);
      if (timestamp !== null) return now - timestamp <= CACHE_MAX_AGE_MS;
      // Quand Sheets confirme la transaction et sa mission est terminée,
      // l'entrée du cache reconstructible peut être remplacée même si une
      // réponse legacy n'expose pas de date. Les liens inconnus restent conservés.
      const mission = stockMissionId ? missionById.get(stockMissionId) : null;
      const status = normalizeStatus(mission?.statut || mission?.status);
      if (mission && ["cloture", "cloturee", "termine", "terminee", "annule", "annulee", "refuse", "refusee", "rembourse", "remboursee"].includes(status)) return false;
      return true;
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
            const id = getTransactionId(row) || getLineTransactionId(row);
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

  const clean = async () => {
    const startedAt = new Date().toISOString();
    const diagnostic = { version: VERSION, attempted_at: startedAt, result: "running", reason: "" };
    const finish = (result) => {
      const reserveReady = result.skipped ? false : ensureReserve();
      const snapshot = {
        ...diagnostic, ...result,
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
    let previous;
    let previousPartial = null;
    let beforeBytesByKey = null;
    let criticalPaymentSnapshots = null;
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
      beforeBytesByKey = Object.fromEntries(keys.map((key) => [key, keyBytes(key)]));
      if (keys.every((key) => previous[key].value.length === 0)) {
        return finish({ skipped: "empty-cache" });
      }
      previousPartial = localStorage.getItem(KEYS.partialMarker);
      const api = window.LugdurumAPI;
      const pendingBeforeRead = getPendingTransactionIds(api);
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

      const pendingIds = getPendingTransactionIds(api);
      if (pendingIds === null) return finish({ skipped: "writes-uncertain" });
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
        ...previous[KEYS.transactions].value.filter((row) => !getTransactionId(row) || !remoteTransactionIds.has(getTransactionId(row))),
        ...previous[KEYS.legacyTransactions].value.filter((row) =>
          !hasReliableReconstruction(row, "transaction", dayById) || !remoteTransactionIds.has(getTransactionId(row))
        )
      ]).filter((row) => !filteredTransactionJson.has(JSON.stringify(row)));
      const uncertainTransactionIds = new Set(preservedTransactions.map(getTransactionId).filter(Boolean));
      const remoteLineById = new Map(lines.map((line) => [getLineId(line), line]));
      const filteredLineJson = new Set(filtered.lines.map((row) => JSON.stringify(row)));
      const preservedLines = dedupeExactRows([
        ...previous[KEYS.lines].value.filter((row) =>
          !getLineId(row) || uncertainTransactionIds.has(getLineTransactionId(row)) || !remoteLineIds.has(getLineId(row))
        ),
        ...previous[KEYS.legacyLines].value.filter((row) =>
          !hasReliableReconstruction(row, "line") ||
          uncertainTransactionIds.has(getLineTransactionId(row)) ||
          !remoteLineIds.has(getLineId(row))
        )
      ]).filter((row) => !filteredLineJson.has(JSON.stringify(row)));
      const nextTransactions = [...filtered.transactions, ...preservedTransactions];
      const retainedIds = new Set(nextTransactions.map(getTransactionId).filter(Boolean));
      const next = {
        [KEYS.transactions]: nextTransactions,
        [KEYS.lines]: [
          ...filtered.lines.filter((line) => Boolean(getLineId(line) && getLineTransactionId(line) && retainedIds.has(getLineTransactionId(line)))),
          ...preservedLines
        ]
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
      const pendingBeforeWrite = getPendingTransactionIds(api);
      if (pendingBeforeWrite === null) return finish({ skipped: "writes-pending-or-uncertain" });
      for (const id of pendingBeforeWrite) {
        if (!pendingIds.has(id)) {
          const local = [...keys.flatMap((key) => readArray(key).value), ...readArray(KEYS.legacyPendingTransactions).value]
            .find((row) => getTransactionId(row) === id);
          if (local && !next[KEYS.transactions].some((row) => getTransactionId(row) === id)) {
            next[KEYS.transactions].push(local);
          }
        }
      }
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
        for (const [key, raw] of Object.entries(criticalPaymentSnapshots)) {
          if (localStorage.getItem(key) !== raw) {
            if (raw === null) localStorage.removeItem(key);
            else localStorage.setItem(key, raw);
            if (localStorage.getItem(key) !== raw) throw new Error(`Restauration critique impossible : ${key}`);
          }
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
        try {
          for (const [key, raw] of Object.entries(criticalPaymentSnapshots)) {
            if (raw === null) localStorage.removeItem(key);
            else localStorage.setItem(key, raw);
            if (localStorage.getItem(key) !== raw) throw new Error(`Restauration critique impossible : ${key}`);
          }
        } catch (criticalError) {
          error.mixed_payment_restore_error = String(criticalError?.message || criticalError);
        }
        throw error;
      }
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
      const quota = error?.name === "QuotaExceededError" || error?.code === 22;
      return finish({ skipped: quota ? "quota" : "error", reason: String(error?.message || error).slice(0, 120) });
    }
  };

  let inFlight = null;
  const run = () => {
    if (inFlight) return inFlight;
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

  const ensureReserve = () => {
    try {
      const existing = localStorage.getItem(KEYS.criticalReserve);
      if (existing && existing.length >= RESERVE_CHARS) return true;
      localStorage.setItem(KEYS.criticalReserve, "0".repeat(RESERVE_CHARS));
      return localStorage.getItem(KEYS.criticalReserve)?.length >= RESERVE_CHARS;
    } catch { return false; }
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

  // Prépare la marge locale dès l'ouverture, même si les caches sont vides.
  // Si le quota est déjà atteint, l'échec est absorbé sans toucher aux ventes.
  ensureReserve();
})();
