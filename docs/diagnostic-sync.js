(() => {
  "use strict";

  /*
    Diagnostic synchro V1 :
    - Page outil pour traiter les anciens résidus locaux : lugdurum_pending_transactions.
    - Ne touche pas aux caches métier ni aux données Sheets.
    - Lit les transactions locales legacy.
    - Compare avec les transactions distantes via LugdurumAPI.getTransactions().
    - Permet de :
      1) nettoyer les résidus déjà présents dans Sheets ;
      2) réenvoyer une sélection via LugdurumAPI.saveTransaction() ;
      3) supprimer localement une sélection ;
      4) vider uniquement le stockage legacy après confirmation.
  */

  const STORAGE_KEYS = {
    legacyPendingTransactions: "lugdurum_pending_transactions"
  };

  const state = {
    source: "loading",
    remoteLoaded: false,
    remoteError: "",
    legacyTransactions: [],
    remoteTransactions: [],
    remoteIds: new Set(),
    selectedKeys: new Set(),
    officialQueueCount: 0,
    isBusy: false
  };

  const els = {
    legacyCount: document.getElementById("legacyCount"),
    alreadyRemoteCount: document.getElementById("alreadyRemoteCount"),
    toReviewCount: document.getElementById("toReviewCount"),
    officialQueueCount: document.getElementById("officialQueueCount"),
    storageSummary: document.getElementById("storageDiagnosticSummary"),
    storageKeys: document.getElementById("storageDiagnosticKeys"),
    salesCacheDiagnostic: document.getElementById("salesCacheDiagnostic"),
    runtimeDisplayMode: document.getElementById("runtimeDisplayMode"),
    runtimeIosStandalone: document.getElementById("runtimeIosStandalone"),
    runtimeScriptVersions: document.getElementById("runtimeScriptVersions"),
    runtimeCleanupVersion: document.getElementById("runtimeCleanupVersion"),
    runtimeServiceWorker: document.getElementById("runtimeServiceWorker"),
    freeStorage: document.getElementById("freeStorageBtn"),
    storageRecoveryStatus: document.getElementById("storageRecoveryStatus"),
    status: document.getElementById("diagnosticStatus"),
    list: document.getElementById("legacyTransactionsList"),

    refresh: document.getElementById("refreshDiagnosticBtn"),
    cleanSynced: document.getElementById("cleanSyncedBtn"),
    sendSelected: document.getElementById("sendSelectedBtn"),
    deleteSelected: document.getElementById("deleteSelectedBtn"),
    clearAll: document.getElementById("clearAllLegacyBtn"),
    toggleSelectAll: document.getElementById("toggleSelectAllBtn")
  };

  const api = () => window.LugdurumAPI || null;
  const hasApi = () => Boolean(api());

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
      return true;
    } catch {
      return false;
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
    const written = safeLocalSet(key, JSON.stringify(value));

    if (!written) {
      throw new Error("Impossible d’écrire dans localStorage sur cet appareil.");
    }
  };

  const toArray = (value) => (Array.isArray(value) ? value : []);

  const escapeHtml = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  const escapeAttr = (value) => escapeHtml(value).replaceAll("`", "&#096;");

  const normalizeText = (value) =>
    String(value ?? "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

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

  const formatCurrency = (value) => {
    const amount = Math.round((toNumber(value, 0) + Number.EPSILON) * 100) / 100;

    return new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    }).format(amount);
  };

  const formatShortDateTime = (value) => {
    if (!value) return "";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 16);

    return new Intl.DateTimeFormat("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  };

  const setText = (element, value) => {
    if (element) element.textContent = value;
  };

  const setStatus = (message, type = "") => {
    if (!els.status) return;

    els.status.textContent = message;
    els.status.className = "diagnosticStatus";

    if (type) {
      els.status.classList.add(type);
    }
  };

  const setBusy = (busy) => {
    state.isBusy = busy;

    [
      els.refresh,
      els.cleanSynced,
      els.sendSelected,
      els.deleteSelected,
      els.clearAll,
      els.toggleSelectAll
    ].forEach((button) => {
      if (button) button.disabled = busy;
    });
  };

  const setDataState = (status, message = "") => {
    if (!window.LugdurumDataState || typeof window.LugdurumDataState.set !== "function") return;

    window.LugdurumDataState.set(status, {
      message
    });
  };

  const waitForApi = (timeoutMs = 2500) =>
    new Promise((resolve) => {
      if (hasApi()) {
        resolve(true);
        return;
      }

      const startedAt = Date.now();

      const tick = () => {
        if (hasApi()) {
          resolve(true);
          return;
        }

        if (Date.now() - startedAt >= timeoutMs) {
          resolve(false);
          return;
        }

        window.setTimeout(tick, 50);
      };

      tick();
    });

  const getLegacyTransactions = () => {
    const value = readJson(STORAGE_KEYS.legacyPendingTransactions, []);
    return Array.isArray(value) ? value : [];
  };

  const setLegacyTransactions = (transactions) => {
    writeJson(STORAGE_KEYS.legacyPendingTransactions, toArray(transactions));
    dispatchSyncStatus();
  };

  const getTransactionId = (transaction) =>
    String(transaction?.transaction_id || transaction?.id || "").trim();

  const getJourneeId = (transaction) =>
    String(transaction?.journee_id || transaction?.day_id || "").trim();

  const getTransactionDate = (transaction) =>
    String(
      transaction?.date_heure ||
      transaction?.date ||
      transaction?.created_at ||
      transaction?.updated_at ||
      ""
    ).trim();

  const getTransactionAmount = (transaction) =>
    toNumber(
      transaction?.total_encaisse_ttc ??
      transaction?.total_encaisse ??
      transaction?.total_catalogue_ttc ??
      transaction?.total_catalogue ??
      transaction?.montant ??
      transaction?.amount,
      0
    );

  const getPaymentLabel = (transaction) => {
    const raw = String(
      transaction?.mode_paiement ||
      transaction?.paiement_provider ||
      transaction?.payment_mode ||
      transaction?.source ||
      ""
    ).trim();

    const key = raw.toUpperCase();

    const labels = {
      ESP: "Espèces",
      ESPECES: "Espèces",
      "ESPÈCES": "Espèces",
      CB: "CB",
      SUMUP: "SumUp",
      CHQ: "Chèque",
      CHEQUE: "Chèque",
      "CHÈQUE": "Chèque",
      WEBAPP_ESPECES: "Espèces",
      WEBAPP_CHEQUE: "Chèque",
      WEBAPP_CB_MANUEL: "CB manuel",
      HISTORIQUE: "Historique",
      MANUEL: "Manuel"
    };

    return labels[key] || raw || "Mode inconnu";
  };

  const parseDetailTicket = (transaction) => {
    const raw = transaction?.detail_ticket;

    if (Array.isArray(raw)) return raw;
    if (typeof raw !== "string" || !raw.trim()) return [];

    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const getLinesCount = (transaction) => {
    if (Array.isArray(transaction?.lignes)) return transaction.lignes.length;
    if (Array.isArray(transaction?.lines)) return transaction.lines.length;

    const ticket = parseDetailTicket(transaction);

    return ticket.reduce((sum, item) => {
      if (item?.type === "box" && Array.isArray(item.composition)) {
        return sum + item.composition.length;
      }

      return sum + 1;
    }, 0);
  };

  const getTransactionSignature = (transaction) => [
    getTransactionDate(transaction),
    getJourneeId(transaction),
    getTransactionAmount(transaction),
    getPaymentLabel(transaction),
    getLinesCount(transaction)
  ].join("|");

  const simpleHash = (value) => {
    const text = String(value || "");
    let hash = 0;

    for (let index = 0; index < text.length; index += 1) {
      hash = ((hash << 5) - hash) + text.charCodeAt(index);
      hash |= 0;
    }

    return Math.abs(hash).toString(36).toUpperCase();
  };

  const getLocalKey = (transaction, index) => {
    const id = getTransactionId(transaction);

    if (id) return `id:${id}`;

    return `sig:${simpleHash(getTransactionSignature(transaction))}:${index}`;
  };

  const getRemoteIds = (transactions) =>
    new Set(
      toArray(transactions)
        .map(getTransactionId)
        .filter(Boolean)
    );

  const getOfficialQueueCount = () => {
    if (hasApi() && typeof api().getPendingWritesCount === "function") {
      return toNumber(api().getPendingWritesCount(), 0);
    }

    return 0;
  };

  const getClassForItem = (transaction) => {
    const id = getTransactionId(transaction);

    if (!id) return "noId";
    if (state.remoteIds.has(id)) return "synced";

    return "unsynced";
  };

  const getStatusInfo = (transaction) => {
    const itemClass = getClassForItem(transaction);

    if (itemClass === "synced") {
      return {
        className: "isSynced",
        label: "Déjà dans Sheets"
      };
    }

    if (itemClass === "noId") {
      return {
        className: "isWarning",
        label: "Sans transaction_id"
      };
    }

    if (!state.remoteLoaded) {
      return {
        className: "isUnknown",
        label: "Comparaison non faite"
      };
    }

    return {
      className: "isUnsynced",
      label: "À réenvoyer ou supprimer"
    };
  };

  const getSelectedItems = () =>
    state.legacyTransactions
      .map((transaction, index) => ({
        transaction,
        index,
        key: getLocalKey(transaction, index)
      }))
      .filter((item) => state.selectedKeys.has(item.key));

  const removeLegacyTransactionsByKeys = (keys) => {
    const keySet = new Set(keys);
    const current = getLegacyTransactions();

    const remaining = current.filter((transaction, index) => {
      const key = getLocalKey(transaction, index);
      return !keySet.has(key);
    });

    setLegacyTransactions(remaining);
    state.legacyTransactions = remaining;
    state.selectedKeys.clear();

    return current.length - remaining.length;
  };

  const removeAllLegacyTransactions = () => {
    const count = getLegacyTransactions().length;

    setLegacyTransactions([]);
    state.legacyTransactions = [];
    state.selectedKeys.clear();

    return count;
  };

  const dispatchSyncStatus = () => {
    window.dispatchEvent(
      new CustomEvent("lugdurum:sync-status", {
        detail: {
          pending_count: getOfficialQueueCount(),
          legacy_pending_transactions_count: getLegacyTransactions().length,
          updated_at: new Date().toISOString()
        }
      })
    );
  };

  const renderStorageDiagnostics = () => {
    if (!els.storageSummary) return;
    const diagnostic = hasApi() && typeof api().getLocalStorageDiagnostics === "function"
      ? api().getLocalStorageDiagnostics()
      : null;
    if (!diagnostic || !diagnostic.available) {
      setText(els.storageSummary, "Impossible de mesurer le stockage local sur cet appareil.");
      if (els.storageKeys) els.storageKeys.innerHTML = "";
      return;
    }

    const formatSize = (bytes) => `${(bytes / 1024).toFixed(1).replace(".", ",")} Kio`;
    setText(
      els.storageSummary,
      `Lugdurum : ${formatSize(diagnostic.estimated_lugdurum_bytes)} · ` +
      `Ensemble des sites de cette origine : ${formatSize(diagnostic.estimated_origin_bytes)}`
    );
    if (els.storageKeys) {
      els.storageKeys.innerHTML = diagnostic.largest_lugdurum_keys
        .map(({ key, estimated_bytes }) =>
          `<li><code>${escapeHtml(key)}</code> : ${formatSize(estimated_bytes)}</li>`
        )
        .join("");
    }

    if (els.salesCacheDiagnostic) {
      const cleanup = window.LugdurumSalesCacheCleanup?.getDiagnostics?.() || null;
      const safeGetSize = (key) => {
        try {
          const value = localStorage.getItem(key);
          return value === null ? 0 : (key.length + value.length) * 2;
        } catch { return null; }
      };
      const formatOptional = (bytes) => Number.isFinite(bytes) ? formatSize(bytes) : "indisponible";
      const txBytes = safeGetSize("lugdurum_transactions_cache");
      const lineBytes = safeGetSize("lugdurum_ventes_lignes_cache");
      const pendingCount = hasApi() && typeof api().getPendingWritesCount === "function"
        ? api().getPendingWritesCount() : "indisponible";
      const criticalReserveBytes = safeGetSize("lugdurum_critical_storage_reserve");
      const formatKeyBreakdown = (map) => map && typeof map === "object"
        ? Object.entries(map).map(([key, bytes]) => `${key} ${formatOptional(bytes)}`).join(", ")
        : "indisponible";
      const sumBreakdown = (map) => map && Object.values(map).every((value) => Number.isFinite(value))
        ? Object.values(map).reduce((sum, value) => sum + value, 0)
        : null;
      const pendingSumupBytes = safeGetSize("lugdurum_pending_sumup_ticket");
      const pendingSumup = pendingSumupBytes === null ? "indisponible" : pendingSumupBytes > 0 ? "oui" : "non";
      const saleAttemptBytes = safeGetSize("lugdurum_critical_sale_attempt");
      const saleAttempt = saleAttemptBytes === null ? "indisponible" : saleAttemptBytes > 0 ? "oui" : "non";
      const readCriticalJson = (key, fallback) => {
        try {
          const raw = localStorage.getItem(key);
          return raw === null ? fallback : JSON.parse(raw);
        } catch { return null; }
      };
      const mixedPartial = readCriticalJson("lugdurum_mixed_payment_partial", null);
      const mixedPartialBytes = safeGetSize("lugdurum_mixed_payment_partial");
      const mixedCancellationRows = readCriticalJson("lugdurum_mixed_payment_cancellations", []);
      const mixedPartialDiagnostic = mixedPartial === null
        ? (mixedPartialBytes === null ? "indisponible" : mixedPartialBytes > 0 ? "illisible" : "aucun")
        : mixedPartial?.transaction?.transaction_id
          ? `${mixedPartial.transaction.transaction_id} · journée ${mixedPartial.transaction.journee_id || "inconnue"} · vendeur ${mixedPartial.transaction.user_id || "inconnu"} · statut ${mixedPartial.transaction.paiement_statut || "inconnu"} · espèces ${mixedPartial.transaction.montant_esp ?? 0} · chèque ${mixedPartial.transaction.montant_chq ?? 0} · CB réellement encaissée ${mixedPartial.transaction.montant_cb ?? 0}`
          : "structure invalide";
      const mixedCancellationsDiagnostic = Array.isArray(mixedCancellationRows)
        ? mixedCancellationRows.filter((row) => row?.rapprochement_statut === "A_RAPPROCHER" || row?.remboursement_effectue !== true)
          .map((row) => `${row.transaction_id || row.transaction?.transaction_id || "ID inconnu"} (${row.remboursement_effectue === true ? "remboursement confirmé" : "remboursement à vérifier"})`)
        : ["journal illisible"];
      const summary = cleanup
        ? [
            `Moteur ${cleanup.version || "inconnu"}`,
            `tentative ${cleanup.attempted_at || "inconnue"}`,
            `résultat ${cleanup.result || (cleanup.skipped ? `ignoré (${cleanup.skipped})` : "inconnu")}`,
            cleanup.reason ? `motif ${String(cleanup.reason).slice(0, 100)}` : "",
            `missions éligibles ${cleanup.eligibleMissions ?? "n/d"}`,
            `transactions retirées ${cleanup.removedTransactions ?? 0}`,
            `lignes retirées ${cleanup.removedLines ?? 0}`,
            `avant ${formatOptional(sumBreakdown(cleanup.beforeBytesByKey))}`,
            `après ${formatOptional(sumBreakdown(cleanup.afterBytesByKey))}`,
            `gain net mesuré pendant l'opération ${formatOptional(cleanup.removedBytes)}`,
            `gain par clé : ${formatKeyBreakdown(Object.fromEntries(Object.keys(cleanup.beforeBytesByKey || {}).map((key) => [key, Number.isFinite(cleanup.beforeBytesByKey?.[key]) && Number.isFinite(cleanup.afterBytesByKey?.[key]) ? cleanup.beforeBytesByKey[key] - cleanup.afterBytesByKey[key] : null])))}`,
            `réserve critique ${cleanup.critical_reserve_available ? formatOptional(cleanup.critical_reserve_bytes || 0) : "absente"}`,
            cleanup.last_quota_error_at ? `dernier quota ${cleanup.last_quota_error_at} · clé ${cleanup.quota_key || "inconnue"} · étape ${cleanup.quota_stage || "inconnue"} · récupération ${cleanup.recovery_result || "inconnue"}` : "aucune exception de quota journalisée",
            `caches ciblés : transactions ${formatOptional(txBytes)} · lignes ${formatOptional(lineBytes)} · mouvements ${formatOptional(safeGetSize("lugdurum_mouvements_stock"))} · copie secondaire ${formatOptional(safeGetSize("lugdurum_mouvements_stock_cache"))}`,
            `écritures critiques en attente ${pendingCount} · tentative de vente incertaine ${saleAttempt} · paiement SumUp en attente ${pendingSumup}`,
            `paiement mixte partiel ${mixedPartialDiagnostic} · annulations à rapprocher ${mixedCancellationsDiagnostic.length ? mixedCancellationsDiagnostic.join(", ") : "aucune"}`
          ].filter(Boolean).join(" · ")
        : `Moteur ${window.LugdurumSalesCacheCleanup?.version || "indisponible"} · aucune tentative enregistrée · réserve critique ${criticalReserveBytes === null ? "indisponible" : criticalReserveBytes > 0 ? formatOptional(criticalReserveBytes) : "absente"} · caches ciblés : transactions ${formatOptional(txBytes)} · lignes ${formatOptional(lineBytes)} · mouvements ${formatOptional(safeGetSize("lugdurum_mouvements_stock"))} · copie secondaire ${formatOptional(safeGetSize("lugdurum_mouvements_stock_cache"))} · écritures critiques en attente ${pendingCount} · tentative de vente incertaine ${saleAttempt} · paiement SumUp en attente ${pendingSumup} · paiement mixte partiel ${mixedPartialDiagnostic} · annulations à rapprocher ${mixedCancellationsDiagnostic.length ? mixedCancellationsDiagnostic.join(", ") : "aucune"}`;
      setText(els.salesCacheDiagnostic, summary);
    }
  };

  const formatStorageAmount = (bytes) => {
    if (!Number.isFinite(bytes)) return "indisponible";
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mio`;
    return `${(bytes / 1024).toFixed(1).replace(".", ",")} Kio`;
  };

  const freeStorageSpace = async () => {
    if (!els.freeStorage) return;
    els.freeStorage.disabled = true;
    setText(els.storageRecoveryStatus, "Récupération des caches locaux…");
    try {
      const cleanup = window.LugdurumSalesCacheCleanup;
      let result = cleanup?.recoverEmergency?.() || cleanup?.recoverImmediate?.();
      if (!result) throw new Error("Le moteur de récupération n’est pas chargé.");
      if (navigator.onLine === true && typeof cleanup?.run === "function") {
        setText(els.storageRecoveryStatus, "Comparaison des ventes avec Sheets…");
        const before = result.beforeBytes;
        const verified = await cleanup.run();
        const retry = cleanup.recoverEmergency?.() || cleanup.recoverImmediate();
        result = { ...retry, removedBytes: Number.isFinite(before) && Number.isFinite(retry.afterBytes)
          ? Math.max(0, before - retry.afterBytes) : retry.removedBytes,
          salesVerificationSkipped: verified?.skipped && verified.skipped !== "empty-cache" };
      }
      const writes = Number.isFinite(result.pendingWrites)
        ? result.pendingWrites > 0
          ? `${result.pendingWrites} écriture(s) en attente conservée(s)`
          : "aucune écriture en attente détectée"
        : "état des écritures indéterminé ; les caches ambigus ont été conservés";
      const reserve = result.critical_reserve_available
        ? "réserve critique disponible"
        : "réserve critique indisponible";
      setText(
        els.storageRecoveryStatus,
        `${formatStorageAmount(result.removedBytes)} libéré — stockage restant : ${formatStorageAmount(result.afterBytes)} — ${writes} — ${reserve}.${result.salesVerificationSkipped ? " Vérification Sheets incomplète : ventes incertaines conservées." : ""}`
      );
      renderStorageDiagnostics();
    } catch (error) {
      setText(els.storageRecoveryStatus, `Récupération interrompue : ${error?.message || "erreur de stockage"}.`);
    } finally {
      els.freeStorage.disabled = false;
    }
  };

  const getScriptReference = (filename, loaded) => {
    const script = Array.from(document.scripts).find((item) => {
      if (!item.src) return false;
      try { return new URL(item.src, window.location.href).pathname.endsWith(`/${filename}`); }
      catch { return false; }
    });
    if (!script) return `${filename} : absent`;
    const version = new URL(script.src, window.location.href).searchParams.get("v");
    const status = loaded ? "chargé" : "balise présente, global indisponible";
    return `${filename} (${status}${version ? ` · référence ?v=${version}` : " · sans référence ?v"})`;
  };

  const renderRuntimeDiagnostics = async () => {
    const standaloneMedia = Boolean(window.matchMedia?.("(display-mode: standalone)").matches);
    const iosStandalone = typeof navigator.standalone === "boolean" ? navigator.standalone : null;
    const standalone = standaloneMedia || iosStandalone === true;
    setText(els.runtimeDisplayMode, standalone ? "PWA autonome" : "Navigateur");
    setText(els.runtimeIosStandalone, iosStandalone === null ? "Non détectable sur ce navigateur" : iosStandalone ? "Oui" : "Non");

    const cleanup = window.LugdurumSalesCacheCleanup || null;
    const scripts = [
      getScriptReference("lugdurum-api.js", hasApi()),
      getScriptReference("sales-cache-cleanup.js", Boolean(cleanup)),
      getScriptReference("pwa.js", Boolean(window.LugdurumDataState)),
      getScriptReference("diagnostic-sync.js", true)
    ];
    setText(els.runtimeScriptVersions, scripts.join(" · "));
    setText(els.runtimeCleanupVersion, cleanup?.version || "Indisponible");

    if (!els.runtimeServiceWorker) return;
    if (!("serviceWorker" in navigator)) {
      setText(els.runtimeServiceWorker, "Non pris en charge");
      return;
    }
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const worker = registration?.active || registration?.waiting || registration?.installing || null;
      if (!worker) {
        setText(els.runtimeServiceWorker, "Aucun worker actif détecté");
        return;
      }
      const workerUrl = new URL(worker.scriptURL, window.location.href);
      const version = workerUrl.searchParams.get("v");
      setText(els.runtimeServiceWorker, `${version || "Version URL indisponible"} · ${worker.state}`);
    } catch {
      setText(els.runtimeServiceWorker, "État indisponible");
    }
  };

  const loadLocal = () => {
    state.legacyTransactions = getLegacyTransactions();
    state.officialQueueCount = getOfficialQueueCount();
    renderStorageDiagnostics();
  };

  const loadRemote = async () => {
    const ready = await waitForApi();

    if (!ready || !hasApi()) {
      throw new Error("lugdurum-api.js n’est pas chargé.");
    }

    if (typeof api().getTransactions !== "function") {
      throw new Error("LugdurumAPI.getTransactions() est indisponible.");
    }

    setDataState("refreshing", "diagnostic synchro");

    const transactions = await api().getTransactions();

    state.remoteTransactions = toArray(transactions);
    state.remoteIds = getRemoteIds(state.remoteTransactions);
    state.remoteLoaded = true;
    state.remoteError = "";
    state.officialQueueCount = getOfficialQueueCount();

    const time = new Intl.DateTimeFormat("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date());

    setDataState("online", time);
  };

  const getCounts = () => {
    const legacy = state.legacyTransactions;
    const alreadyRemote = legacy.filter((transaction) => {
      const id = getTransactionId(transaction);
      return id && state.remoteIds.has(id);
    }).length;

    const noId = legacy.filter((transaction) => !getTransactionId(transaction)).length;
    const toReview = state.remoteLoaded
      ? legacy.length - alreadyRemote
      : legacy.length;

    return {
      legacy: legacy.length,
      alreadyRemote,
      toReview,
      noId,
      officialQueue: state.officialQueueCount
    };
  };

  const renderKpis = () => {
    const counts = getCounts();

    setText(els.legacyCount, String(counts.legacy));
    setText(els.alreadyRemoteCount, state.remoteLoaded ? String(counts.alreadyRemote) : "—");
    setText(els.toReviewCount, String(counts.toReview));
    setText(els.officialQueueCount, String(counts.officialQueue));
  };

  const renderStatus = () => {
    if (state.isBusy) return;

    const counts = getCounts();

    if (state.remoteError) {
      setStatus(
        `Lecture Sheets impossible. Résidus locaux affichés uniquement : ${state.remoteError}`,
        "isError"
      );
      return;
    }

    if (!state.remoteLoaded) {
      setStatus("Comparaison Sheets non effectuée.", "isWarning");
      return;
    }

    if (counts.legacy === 0) {
      setStatus("Aucun résidu legacy détecté sur cet appareil.", "isSuccess");
      return;
    }

    if (counts.alreadyRemote > 0) {
      setStatus(
        `${counts.alreadyRemote} transaction(s) locale(s) déjà retrouvée(s) dans Sheets. Tu peux les nettoyer.`,
        "isSuccess"
      );
      return;
    }

    setStatus(
      `${counts.legacy} transaction(s) locale(s) à vérifier. Rien n’est supprimé automatiquement.`,
      "isWarning"
    );
  };

  const renderEmpty = () => {
    if (!els.list) return;

    els.list.innerHTML = `
      <p class="diagnosticEmpty">
        Aucun résidu dans <code>lugdurum_pending_transactions</code> sur cet appareil.
      </p>
    `;
  };

  const renderTransactionCard = (transaction, index) => {
    const key = getLocalKey(transaction, index);
    const id = getTransactionId(transaction);
    const journeeId = getJourneeId(transaction);
    const amount = getTransactionAmount(transaction);
    const statusInfo = getStatusInfo(transaction);
    const selected = state.selectedKeys.has(key);
    const date = getTransactionDate(transaction);
    const linesCount = getLinesCount(transaction);

    return `
      <article class="legacyTransactionCard ${escapeAttr(statusInfo.className)}">
        <label class="legacySelect">
          <input type="checkbox" data-select-legacy="${escapeAttr(key)}" ${selected ? "checked" : ""} />
          <span aria-hidden="true"></span>
        </label>

        <div class="legacyMain">
          <div class="legacyHeader">
            <div>
              <strong>${escapeHtml(id || "Transaction sans ID")}</strong>
              <span>${escapeHtml(statusInfo.label)}</span>
            </div>
            <strong class="legacyAmount">${escapeHtml(formatCurrency(amount))}</strong>
          </div>

          <div class="legacyMeta">
            <span>${escapeHtml(getPaymentLabel(transaction))}</span>
            <span>${escapeHtml(date ? formatShortDateTime(date) : "Date inconnue")}</span>
            <span>${escapeHtml(journeeId || "Journée inconnue")}</span>
            <span>${escapeHtml(`${linesCount} ligne${linesCount > 1 ? "s" : ""}`)}</span>
          </div>
        </div>
      </article>
    `;
  };

  const renderList = () => {
    if (!els.list) return;

    if (state.legacyTransactions.length === 0) {
      renderEmpty();
      return;
    }

    els.list.innerHTML = state.legacyTransactions
      .map(renderTransactionCard)
      .join("");
  };

  const renderButtons = () => {
    const counts = getCounts();
    const selectedCount = state.selectedKeys.size;

    if (els.cleanSynced) {
      els.cleanSynced.disabled = state.isBusy || !state.remoteLoaded || counts.alreadyRemote === 0;
    }

    if (els.sendSelected) {
      els.sendSelected.disabled = state.isBusy || selectedCount === 0;
    }

    if (els.deleteSelected) {
      els.deleteSelected.disabled = state.isBusy || selectedCount === 0;
    }

    if (els.clearAll) {
      els.clearAll.disabled = state.isBusy || counts.legacy === 0;
    }

    if (els.toggleSelectAll) {
      els.toggleSelectAll.disabled = state.isBusy || counts.legacy === 0;
      els.toggleSelectAll.textContent = selectedCount === counts.legacy && counts.legacy > 0
        ? "Tout désélectionner"
        : "Tout sélectionner";
    }
  };

  const renderOfficialQueue = () => {
    const list = document.getElementById("officialQueueList");
    const mode = document.getElementById("officialQueueMode");
    const status = document.getElementById("officialQueueStatus");
    if (!list || !mode || !status) return;
    list.replaceChildren();
    const client = api();
    if (typeof client?.getPendingWrites !== "function" ||
        typeof client?.discardDiagnosticPendingWrite !== "function") {
      mode.textContent = "Diagnostic API indisponible : aucune suppression possible.";
      return;
    }
    const paused = client.isDiagnosticQueuePaused?.() === true;
    const writes = client.getPendingWrites();
    state.officialQueueCount = writes.length;
    renderKpis();
    mode.textContent = paused
      ? "Synchronisation suspendue sur cet écran · " + writes.length + " opération(s)."
      : "Synchronisation non suspendue : suppression désactivée.";
    if (!writes.length) {
      list.textContent = "Aucune opération API en attente sur cet appareil.";
      return;
    }
    for (const item of writes) {
      if (!item || typeof item !== "object") continue;
      const snapshot = JSON.stringify(item);
      const card = document.createElement("article");
      card.className = "legacyTransactionCard";
      const heading = document.createElement("h3");
      heading.textContent = String(item.action || "Action inconnue");
      const summary = document.createElement("p");
      const tx = item.payload?.transaction;
      summary.textContent = [
        item.id, item.created_at, tx?.transaction_id, tx?.journee_id,
        tx?.total_encaisse_ttc != null ? String(tx.total_encaisse_ttc) + " €" : "",
        tx?.paiement_statut, "Tentatives : " + String(item.retry_count || 0),
        "Dernière erreur : " + String(item.last_error || "aucune enregistrée")
      ].filter(Boolean).join(" · ");
      const details = document.createElement("details");
      const label = document.createElement("summary");
      label.textContent = "Afficher le contenu complet";
      const pre = document.createElement("pre");
      pre.style.whiteSpace = "pre-wrap";
      pre.style.overflowWrap = "anywhere";
      pre.textContent = JSON.stringify(item, null, 2);
      details.append(label, pre);
      const discard = document.createElement("button");
      discard.type = "button";
      discard.className = "diagnosticBtn isDanger";
      discard.textContent = "Supprimer cette opération locale";
      discard.disabled = !paused || typeof item.id !== "string" || !item.id;
      discard.addEventListener("click", () => {
        if (!window.confirm("As-tu vérifié que cette opération ne doit pas être envoyée ? Sa suppression est définitive pour la file locale. Aucun paiement ne sera annulé.")) return;
        try {
          client.discardDiagnosticPendingWrite(item.id, snapshot);
          status.textContent = "Opération retirée de la file locale : " + item.id;
        } catch (error) {
          status.textContent = error.message || "Suppression impossible.";
        }
        renderOfficialQueue();
      });
      card.append(heading, summary, details, discard);
      list.append(card);
    }
  };

  const render = () => {
    renderOfficialQueue();
    renderKpis();
    renderList();
    renderButtons();
    renderStatus();
  };

  const refresh = async () => {
    setBusy(true);
    setStatus("Lecture locale et comparaison Sheets…");

    try {
      loadLocal();
      await loadRemote();
      setStatus("Comparaison terminée.", "isSuccess");
    } catch (error) {
      state.remoteLoaded = false;
      state.remoteError = error.message || "Erreur inconnue";
      loadLocal();
      setDataState("local", "diagnostic hors ligne");
    } finally {
      setBusy(false);
      render();
    }
  };

  const cleanSynced = () => {
    if (!state.remoteLoaded) {
      setStatus("Impossible de nettoyer automatiquement sans comparaison Sheets.", "isError");
      return;
    }

    const keys = state.legacyTransactions
      .map((transaction, index) => ({
        key: getLocalKey(transaction, index),
        id: getTransactionId(transaction)
      }))
      .filter((item) => item.id && state.remoteIds.has(item.id))
      .map((item) => item.key);

    if (keys.length === 0) {
      setStatus("Aucune transaction locale déjà présente dans Sheets à nettoyer.", "isWarning");
      return;
    }

    const removedCount = removeLegacyTransactionsByKeys(keys);

    setStatus(`${removedCount} transaction(s) locale(s) déjà synchronisée(s) nettoyée(s).`, "isSuccess");
    render();
  };

  const sendSelected = async () => {
    const selectedItems = getSelectedItems();

    if (selectedItems.length === 0) {
      setStatus("Aucune transaction sélectionnée.", "isWarning");
      return;
    }

    if (!hasApi() || typeof api().saveTransaction !== "function") {
      setStatus("Impossible de réenvoyer : LugdurumAPI.saveTransaction() est indisponible.", "isError");
      return;
    }

    setBusy(true);
    setStatus(`Réenvoi de ${selectedItems.length} transaction(s)…`);

    const removeKeys = [];
    const failures = [];
    let sentCount = 0;
    let queuedCount = 0;
    let skippedCount = 0;

    try {
      for (const item of selectedItems) {
        const id = getTransactionId(item.transaction);

        if (!id) {
          failures.push("Transaction sans ID ignorée.");
          continue;
        }

        if (state.remoteLoaded && state.remoteIds.has(id)) {
          removeKeys.push(item.key);
          skippedCount += 1;
          continue;
        }

        try {
          const result = await api().saveTransaction(item.transaction);

          removeKeys.push(item.key);

          if (result?.queued) {
            queuedCount += 1;
          } else {
            sentCount += 1;
          }
        } catch (error) {
          failures.push(`${id} : ${error.message || "erreur inconnue"}`);
        }
      }

      if (removeKeys.length > 0) {
        removeLegacyTransactionsByKeys(removeKeys);
      }

      state.officialQueueCount = getOfficialQueueCount();

      const parts = [];
      if (sentCount > 0) parts.push(`${sentCount} envoyée(s)`);
      if (queuedCount > 0) parts.push(`${queuedCount} transférée(s) dans la file API`);
      if (skippedCount > 0) parts.push(`${skippedCount} déjà présente(s) dans Sheets`);

      if (failures.length > 0) {
        setStatus(
          `${parts.join(" · ") || "Aucun envoi terminé"}. Erreurs : ${failures.slice(0, 3).join(" / ")}`,
          "isError"
        );
      } else {
        setStatus(parts.join(" · ") || "Aucune transaction réenvoyée.", "isSuccess");
      }
    } finally {
      setBusy(false);
      render();
    }
  };

  const deleteSelected = () => {
    const selectedItems = getSelectedItems();

    if (selectedItems.length === 0) {
      setStatus("Aucune transaction sélectionnée.", "isWarning");
      return;
    }

    const ok = window.confirm(
      `Supprimer localement ${selectedItems.length} transaction(s) legacy ?\n\nCette action ne supprime rien dans Sheets.`
    );

    if (!ok) return;

    const removedCount = removeLegacyTransactionsByKeys(selectedItems.map((item) => item.key));

    setStatus(`${removedCount} transaction(s) supprimée(s) localement.`, "isSuccess");
    render();
  };

  const clearAll = () => {
    const count = state.legacyTransactions.length;

    if (count === 0) {
      setStatus("Aucun résidu à vider.", "isWarning");
      return;
    }

    const ok = window.confirm(
      `Vider les ${count} transaction(s) legacy de cet appareil ?\n\nÀ utiliser seulement si tu es sûr qu’il s’agit de vieux résidus ou de données déjà traitées.`
    );

    if (!ok) return;

    const removedCount = removeAllLegacyTransactions();

    setStatus(`${removedCount} transaction(s) legacy supprimée(s) localement.`, "isSuccess");
    render();
  };

  const toggleSelectAll = () => {
    if (state.legacyTransactions.length === 0) return;

    const allKeys = state.legacyTransactions.map(getLocalKey);
    const allSelected = allKeys.every((key) => state.selectedKeys.has(key));

    state.selectedKeys.clear();

    if (!allSelected) {
      allKeys.forEach((key) => state.selectedKeys.add(key));
    }

    render();
  };

  const bindEvents = () => {
    els.freeStorage?.addEventListener("click", freeStorageSpace);
    els.refresh?.addEventListener("click", refresh);
    document.getElementById("refreshOfficialQueueBtn")?.addEventListener("click", renderOfficialQueue);
    els.cleanSynced?.addEventListener("click", cleanSynced);
    els.sendSelected?.addEventListener("click", sendSelected);
    els.deleteSelected?.addEventListener("click", deleteSelected);
    els.clearAll?.addEventListener("click", clearAll);
    els.toggleSelectAll?.addEventListener("click", toggleSelectAll);

    document.addEventListener("change", (event) => {
      const checkbox = event.target.closest("[data-select-legacy]");
      if (!checkbox) return;

      const key = checkbox.dataset.selectLegacy || "";

      if (!key) return;

      if (checkbox.checked) {
        state.selectedKeys.add(key);
      } else {
        state.selectedKeys.delete(key);
      }

      renderButtons();
    });
  };

  const init = async () => {
    const storageOnly = new URLSearchParams(window.location.search).get("storage_only") === "1";
    if (storageOnly) {
      document.body.classList.add("storageRecoveryOnly");
      const title = document.getElementById("diagnosticPageTitle");
      const subtitle = document.getElementById("diagnosticPageSubtitle");
      if (title) title.textContent = "Libérer de l’espace";
      if (subtitle) subtitle.textContent = "Récupérer les caches locaux reconstructibles en préservant les ventes et opérations en attente.";
      els.freeStorage?.addEventListener("click", freeStorageSpace);
      setText(els.storageRecoveryStatus, "Aucune donnée critique ne sera supprimée.");
      renderStorageDiagnostics();
      return;
    }

    bindEvents();
    loadLocal();
    render();
    void renderRuntimeDiagnostics();
    await refresh();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
