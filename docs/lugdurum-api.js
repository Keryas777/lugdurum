(() => {
  "use strict";

  /*
    Lugdurum API V21 — SYNC ROBUSTE + VENTE RAPIDE SINGLE ACTION + CONTEXTE JOURNÉE

    - Connexion Apps Script / Google Sheets.
    - Lectures GET via JSONP pour éviter les blocages fetch/CORS Apps Script côté PWA.
    - getHomeData(params) transmet :
      user_id / current_user_id,
      selected_type,
      selected_id,
      activeStockMissionId,
      activeJourneeId.
    - Ajout getVenteRapideData() :
      charge catalogue + offres_vente en un seul appel getCoreData,
      sans charger mouvements_stock au démarrage.
    - Ajout saveVenteRapideBundle(payload) :
      écrit transaction + lignes + mouvements_stock en UNE SEULE action Apps Script.
    - Écritures POST avec file d’attente offline officielle : lugdurum_pending_writes.
    - Rejeu automatique au retour réseau, au focus, à la visibilité et au chargement.
    - Nouvelles tentatives autonomes et temporisées jusqu'à vidage de la file, même sans navigation.
    - Rejeu par paquets via batchActions.
    - Nettoyage robuste de la file après succès batch.
    - État données permanent : local / actualisation / en ligne.
    - Compatible avec une pastille déjà présente dans le HTML ou créée dynamiquement.
    - Évite les doublons ventes_lignes quand Apps Script sauvegarde déjà les lignes.
    - Helpers pro, recettes, stock, historique, clôture.
  */

  const API_URL =
    "https://script.google.com/macros/s/AKfycbzPnUPJsS-cdZk15j8J1cp_jSeE4yv0ki-I9mKt6sO9iPTsAsLMyeY7EBt_Uv954NXd/exec";

  // Exact historical versions audited before capability discovery.
  // An explicit declaration always takes precedence, including false.
  const LEGACY_MIXED_BACKEND_VERSIONS = new Set([
    "V18_MIXED_PAYMENT_CAPABILITY",
    "V19_WIX_SITE_SALES",
    "V20_WIX_SITE_SALES_SETTLEMENTS"
  ]);
  const supportsMixedPayment = (response) => {
    if (response?.capabilities !== undefined) {
      return response.capabilities?.mixed_payment === true;
    }
    return LEGACY_MIXED_BACKEND_VERSIONS.has(response?.version);
  };

  // Toute page hébergée sur Pages de préproduction doit rester isolée, y compris
  // les écrans historiques sans configuration V3 propre.
  const PREPROD_PAGES_ROOT = "lugdurum-v3-preprod.pages.dev";
  const pageHost = String(window.location?.hostname || "").toLowerCase();
  const hostSuffix = "." + PREPROD_PAGES_ROOT;
  const hostLabel = pageHost.endsWith(hostSuffix) ? pageHost.slice(0, -hostSuffix.length) : "";
  const IS_PREPROD_PAGES = pageHost === PREPROD_PAGES_ROOT ||
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(hostLabel) ||
    window.LugdurumV3PreprodHost === true;

  const LOCAL_V3_PREVIEW = IS_PREPROD_PAGES || Boolean(
    window.LugdurumV3Config?.environment === "development" &&
    Object.values(window.LugdurumV3Config?.modules || {}).includes("v3") &&
    new URLSearchParams(window.location.search || "").get("backend") === "v3" &&
    (window.LugdurumV3PreprodHost === true || ["localhost", "127.0.0.1"].includes(String(window.location.hostname || "").toLowerCase()))
  );

  const STORAGE_KEYS = {
    pendingWrites: "lugdurum_pending_writes",
    lastSyncState: "lugdurum_last_sync_state",
    legacyPendingTransactions: "lugdurum_pending_transactions",
    dataState: "lugdurum_data_state",

    currentUserId: "lugdurum_current_user_id",

    activeMissionId: "lugdurum_active_mission_id",
    activeStockMissionId: "lugdurum_active_stock_mission_id",
    activeJourneeId: "lugdurum_active_journee_id",
    preparationContext: "lugdurum_preparation_context"
  };

  const SHEET_UPSERT_CONFIG = {
    transactions: {
      sheetKey: "transactions",
      sheetName: "transactions",
      keyField: "transaction_id"
    },
    ventesLignes: {
      sheetKey: "ventesLignes",
      sheetName: "ventes_lignes",
      keyField: "ligne_id"
    },
    ventesSiteWix: {
      sheetKey: "ventesSiteWix",
      sheetName: "ventes_site_wix",
      keyField: "vente_site_id"
    },
    mouvementsStock: {
      sheetKey: "mouvementsStock",
      sheetName: "mouvements_stock",
      keyField: "mouvement_stock_id"
    },

    clients: {
      sheetKey: "clients",
      sheetName: "clients",
      keyField: "client_id"
    },
    commandesPro: {
      sheetKey: "commandesPro",
      sheetName: "commandes_pro",
      keyField: "commande_id"
    },
    commandesLignes: {
      sheetKey: "commandesLignes",
      sheetName: "commandes_lignes",
      keyField: "commande_ligne_id"
    },
    documents: {
      sheetKey: "documents",
      sheetName: "documents",
      keyField: "document_id"
    },
    referentiels: {
      sheetKey: "",
      sheetName: "referentiel",
      keyField: "referentiel_id"
    },

    recettes: {
      sheetKey: "recettes",
      sheetName: "recettes",
      keyField: "recette_id"
    },
    recettesIngredients: {
      sheetKey: "recettesIngredients",
      sheetName: "recettes_ingredients",
      keyField: "recette_ingredient_id"
    },
    ingredients: {
      sheetKey: "ingredients",
      sheetName: "ingredients",
      keyField: "ingredient_id"
    },
    cuvees: {
      sheetKey: "cuvees",
      sheetName: "cuvees",
      keyField: "cuvee_id"
    },
    cuveesIngredientsReels: {
      sheetKey: "cuveesIngredientsReels",
      sheetName: "cuvees_ingredients_reels",
      keyField: "cuvee_ingredient_id"
    },
    matieresPremieres: {
      sheetKey: "matieresPremieres",
      sheetName: "matieres_premieres",
      keyField: "matiere_id"
    },
    matieresLots: {
      sheetKey: "matieresLots",
      sheetName: "matieres_lots",
      keyField: "lot_id"
    },
    cuveesMatieresConsommees: {
      sheetKey: "cuveesMatieresConsommees",
      sheetName: "cuvees_matieres_consommees",
      keyField: "conso_id"
    },
    mouvementsMatieres: {
      sheetKey: "mouvementsMatieres",
      sheetName: "mouvements_matieres",
      keyField: "mouvement_matiere_id"
    }
  };

  const CORE_TABLE_KEY_ALIASES = {
    clients: ["clients"],

    commandesPro: ["commandesPro", "commandes_pro"],
    commandesLignes: [
      "commandesLignes",
      "commandes_lignes",
      "commandesProLignes",
      "commandes_pro_lignes"
    ],

    documents: ["documents"],
    referentiels: ["referentiels", "referentiel"],

    transactions: ["transactions"],
    ventesLignes: ["ventesLignes", "ventes_lignes"],
    ventesSiteWix: ["ventesSiteWix", "ventes_site_wix"],

    catalogue: ["catalogue"],
    offresVente: ["offresVente", "offres_vente"],

    inscriptions: ["inscriptions", "inscriptions_evenements"],
    missions: ["missions", "missions_vente"],
    missionsStock: ["missionsStock", "missions_stock"],
    journees: ["journees", "journees_vente"],
    mouvementsStock: ["mouvementsStock", "mouvements_stock"],
    frais: ["frais"],
    clotures: ["clotures", "clotures_journees"],

    recettes: ["recettes"],
    recettesIngredients: ["recettesIngredients", "recettes_ingredients"],
    ingredients: ["ingredients"],

    cuvees: ["cuvees"],
    cuveesIngredientsReels: [
      "cuveesIngredientsReels",
      "cuvees_ingredients_reels"
    ],

    matieresPremieres: ["matieresPremieres", "matieres_premieres"],
    matieresLots: ["matieresLots", "matieres_lots"],

    cuveesMatieresConsommees: [
      "cuveesMatieresConsommees",
      "cuvees_matieres_consommees"
    ],

    mouvementsMatieres: ["mouvementsMatieres", "mouvements_matieres"]
  };

  const RECETTES_VIEW_ALIASES = {
    dashboard: ["dashboard", "hub", "accueil"],
    historique: ["historique", "history", "recettes", "archives"],
    production: [
      "production",
      "nouvelle_cuvee",
      "nouvelle-cuvee",
      "cuvee",
      "cuvees",
      "atelier"
    ],
    matieres: [
      "matieres",
      "matières",
      "matieres_premieres",
      "matières_premières",
      "matiere",
      "matiere_premiere",
      "stocks_matieres"
    ]
  };

  const FLUSH_BATCH_SIZE = 20;
  const SYNC_RETRY_BASE_MS = 2000;
  const SYNC_RETRY_MAX_MS = 60000;
  const SYNC_OFFLINE_CHECK_MS = 30000;
  const POST_TIMEOUT_MS = 90000;

  const DATA_STATE_LABELS = {
    local: "Données locales",
    refreshing: "Actualisation",
    online: "Données en ligne"
  };

  let isFlushing = false;
  // Le diagnostic complet doit permettre d'inspecter la file avant son rejeu.
  // Le mode vendeur « stockage uniquement » conserve la synchronisation normale.
  const diagnosticQueuePage = /(?:^|\/)diagnostic-sync\.html$/.test(String(window.location?.pathname || "")) &&
    new URLSearchParams(String(window.location?.search || "")).get("storage_only") !== "1";
  let diagnosticQueuePaused = diagnosticQueuePage;
  let flushTimer = null;
  let consecutiveSyncFailures = 0;
  let retryNotBefore = 0;

  // Compare whole normalized words, not substrings (Arnas ≠ Varnasse).
  const normalizeAddressPart = (value) => String(value || "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

  const buildAddressParts = (item = {}) => {
    const [address, city, place] = [item.adresse, item.ville, item.lieu]
      .map((part) => String(part || "").trim());
    const contains = (full, part) => {
      const key = normalizeAddressPart(part);
      return Boolean(key) && ` ${normalizeAddressPart(full)} `.includes(` ${key} `);
    };
    return [
      address,
      city && !contains(address, city) && !contains(place, city) ? city : "",
      place && !contains(address, place) ? place : ""
    ].filter(Boolean);
  };

  const buildWazeUrl = (item = {}) => {
    const query = buildAddressParts(item).join(" ");
    if (!query) return "";
    return `https://waze.com/ul?q=${encodeURIComponent(query)}&navigate=yes`;
  };

  const nowIso = () => new Date().toISOString();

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
      // localStorage peut être indisponible en navigation privée / contexte isolé.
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

  const toArray = (value) => (Array.isArray(value) ? value : []);

  const isOnline = () => navigator.onLine !== false;

  const getTodayIso = () => {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  };

  const normalizeSimpleKey = (value) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/-/g, "_")
      .replace(/\s+/g, "_");

  const resolveRecettesView = (view) => {
    const normalized = normalizeSimpleKey(view || "dashboard");

    for (const [canonical, aliases] of Object.entries(RECETTES_VIEW_ALIASES)) {
      if (
        canonical === normalized ||
        aliases.some((alias) => normalizeSimpleKey(alias) === normalized)
      ) {
        return canonical;
      }
    }

    return normalized || "dashboard";
  };

  const resolveCoreTableKey = (tableName) => {
    const key = String(tableName || "").trim();

    if (!key) return "";

    const normalized = key.toLowerCase();

    for (const [canonicalKey, aliases] of Object.entries(CORE_TABLE_KEY_ALIASES)) {
      if (
        canonicalKey.toLowerCase() === normalized ||
        aliases.some((alias) => String(alias).toLowerCase() === normalized)
      ) {
        return canonicalKey;
      }
    }

    return key;
  };

  const normalizeCoreTablesParam = (tables = []) => {
    const list = Array.isArray(tables)
      ? tables
      : String(tables || "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);

    return [...new Set(list.map(resolveCoreTableKey).filter(Boolean))];
  };

  const getCoreArrayFromResult = (result, tableName) => {
    const canonicalKey = resolveCoreTableKey(tableName);
    const aliases = CORE_TABLE_KEY_ALIASES[canonicalKey] || [canonicalKey];

    for (const key of [canonicalKey, ...aliases]) {
      const value = result?.[key];

      if (Array.isArray(value)) return value;

      if (value && typeof value === "object" && value.ok === false) {
        throw new Error(value.error || `Table getCoreData invalide : ${key}`);
      }
    }

    return [];
  };

  const buildSheetUpsertOperation = ({ sheetKey, sheetName, keyField, data }) => ({
    action: "upsert",
    type: "upsert",

    sheetKey,
    sheet_key: sheetKey,

    sheet: sheetName,
    sheetName,
    sheet_name: sheetName,

    key: keyField,
    keyField,
    key_field: keyField,

    data,
    row: data
  });

  const buildConfiguredUpsertOperation = (configKey, data) => {
    const resolvedKey = resolveCoreTableKey(configKey);
    const config = SHEET_UPSERT_CONFIG[resolvedKey] || SHEET_UPSERT_CONFIG[configKey];

    if (!config) {
      throw new Error(`Configuration batchUpsert inconnue : ${configKey}`);
    }

    return buildSheetUpsertOperation({
      sheetKey: config.sheetKey,
      sheetName: config.sheetName,
      keyField: config.keyField,
      data
    });
  };

  const buildGenericUpsertOperation = (tableName, data) => {
    const resolvedKey = resolveCoreTableKey(tableName);
    const config = SHEET_UPSERT_CONFIG[resolvedKey];

    if (config) {
      return buildConfiguredUpsertOperation(resolvedKey, data);
    }

    const keyField =
      Object.keys(data || {}).find((key) => key.endsWith("_id")) ||
      "id";

    return buildSheetUpsertOperation({
      sheetKey: "",
      sheetName: String(tableName || resolvedKey || "").trim(),
      keyField,
      data
    });
  };

  const getUrlParams = () => {
    try {
      return new URLSearchParams(window.location.search || "");
    } catch {
      return new URLSearchParams();
    }
  };

  const getUrlParam = (key) => {
    const params = getUrlParams();
    return String(params.get(key) || "").trim();
  };

  const inferSelectedTypeFromId = (id) => {
    const value = String(id || "").trim().toUpperCase();

    if (value.startsWith("INS_")) return "inscription";
    if (value.startsWith("EVT_")) return "mission";
    if (value.startsWith("MIS_")) return "mission";

    return "";
  };

  const getSelectedContextFromUrl = () => {
    const selectedType = getUrlParam("selected_type") || getUrlParam("selectedType");
    const selectedId =
      getUrlParam("selected_id") ||
      getUrlParam("selectedId") ||
      getUrlParam("item_id") ||
      getUrlParam("itemId") ||
      getUrlParam("event") ||
      getUrlParam("event_id") ||
      getUrlParam("evenement_id") ||
      getUrlParam("mission_vente_id") ||
      getUrlParam("inscription_id");

    if (selectedId) {
      return {
        selected_type:
          selectedType ||
          (getUrlParam("inscription_id") ? "inscription" : "") ||
          inferSelectedTypeFromId(selectedId),
        selected_id: selectedId
      };
    }

    const missionId = getUrlParam("mission_id");

    if (missionId && !missionId.toUpperCase().startsWith("MST_")) {
      return {
        selected_type: selectedType || inferSelectedTypeFromId(missionId) || "mission",
        selected_id: missionId
      };
    }

    return {
      selected_type: "",
      selected_id: ""
    };
  };

  const getCurrentUserIdFromRuntime = (params = {}) => {
    if (LOCAL_V3_PREVIEW) return "";
    const explicit =
      params.user_id ||
      params.current_user_id ||
      params.currentUserId ||
      params.userId ||
      "";

    if (explicit) return String(explicit).trim();

    const globalUser =
      window.LugdurumCurrentUser ||
      window.currentUser ||
      window.CURRENT_USER ||
      null;

    const globalUserId =
      globalUser?.user_id ||
      globalUser?.id ||
      globalUser?.userId ||
      "";

    if (globalUserId) return String(globalUserId).trim();

    return String(safeLocalGet(STORAGE_KEYS.currentUserId) || "").trim();
  };

  const setCurrentUserId = (userId) => {
    const value = String(userId || "").trim();

    if (LOCAL_V3_PREVIEW) return value;

    if (value) {
      safeLocalSet(STORAGE_KEYS.currentUserId, value);
    }

    return value;
  };

  const ensureDataStateStyle = () => {
    if (!document.head) return;
    if (document.getElementById("lugdurumDataStateStyle")) return;

    const style = document.createElement("style");
    style.id = "lugdurumDataStateStyle";
    style.textContent = `
      .lugdurumDataStateBadge {
        position: fixed;
        left: max(12px, env(safe-area-inset-left));
        bottom: max(12px, env(safe-area-inset-bottom));
        z-index: 9999;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        max-width: calc(100vw - 24px);
        padding: 7px 10px;
        border-radius: 999px;
        font: 700 11px/1.2 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        letter-spacing: 0.01em;
        color: #1f1b16;
        background: rgba(255, 250, 241, 0.92);
        border: 1px solid rgba(31, 27, 22, 0.12);
        box-shadow: 0 10px 30px rgba(31, 27, 22, 0.12);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        pointer-events: none;
      }

      .lugdurumDataStateBadgeDot {
        width: 8px;
        height: 8px;
        flex: 0 0 auto;
        border-radius: 50%;
        background: #b35c3a;
        box-shadow: 0 0 0 4px rgba(179, 92, 58, 0.12);
      }

      .lugdurumDataStateBadgeText {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }

      .lugdurumDataStateBadge.isLocal .lugdurumDataStateBadgeDot,
      .lugdurumDataStateBar.isLocal .lugdurumDataStateBadgeDot {
        background: #b35c3a;
        box-shadow: 0 0 0 4px rgba(179, 92, 58, 0.13);
      }

      .lugdurumDataStateBadge.isRefreshing .lugdurumDataStateBadgeDot,
      .lugdurumDataStateBar.isRefreshing .lugdurumDataStateBadgeDot {
        background: #d8a04f;
        box-shadow: 0 0 0 4px rgba(216, 160, 79, 0.16);
      }

      .lugdurumDataStateBadge.isOnline .lugdurumDataStateBadgeDot,
      .lugdurumDataStateBar.isOnline .lugdurumDataStateBadgeDot {
        background: #3f6f4f;
        box-shadow: 0 0 0 4px rgba(63, 111, 79, 0.15);
      }

      .lugdurumDataStateBadge.isPending .lugdurumDataStateBadgeDot,
      .lugdurumDataStateBar.isPending .lugdurumDataStateBadgeDot,
      .lugdurumDataStateBadge.isOffline .lugdurumDataStateBadgeDot,
      .lugdurumDataStateBar.isOffline .lugdurumDataStateBadgeDot {
        background: #d8a04f;
        box-shadow: 0 0 0 4px rgba(216, 160, 79, 0.18);
      }
    `;

    document.head.appendChild(style);
  };

  const ensureDataStateBadge = () => {
    if (!document.body) return null;

    ensureDataStateStyle();

    let badge = document.getElementById("lugdurumDataStateBadge");

    if (!badge) {
      badge = document.createElement("div");
      badge.id = "lugdurumDataStateBadge";
      badge.className = "lugdurumDataStateBadge isLocal";
      badge.innerHTML = `
        <span class="lugdurumDataStateBadgeDot" aria-hidden="true"></span>
        <span class="lugdurumDataStateBadgeText">Données locales</span>
      `;
      document.body.appendChild(badge);
    }

    if (!badge.querySelector(".lugdurumDataStateBadgeDot")) {
      const dot = document.createElement("span");
      dot.className = "lugdurumDataStateBadgeDot";
      dot.setAttribute("aria-hidden", "true");
      badge.prepend(dot);
    }

    if (!badge.querySelector(".lugdurumDataStateBadgeText")) {
      const text = document.createElement("span");
      text.className = "lugdurumDataStateBadgeText";
      text.textContent = "Données locales";
      badge.appendChild(text);
    }

    badge.setAttribute("aria-live", "polite");
    badge.setAttribute("role", "status");

    return badge;
  };

  const setDataState = (status, details = {}) => {
    const safeStatus = DATA_STATE_LABELS[status] ? status : "local";
    const label = details.label || DATA_STATE_LABELS[safeStatus];
    const message = String(details.message || "").trim();
    const pendingCount = LOCAL_V3_PREVIEW ? 0 : Array.isArray(readJson(STORAGE_KEYS.pendingWrites, []))
      ? readJson(STORAGE_KEYS.pendingWrites, []).length
      : 0;
    const text = safeStatus === "online"
      ? pendingCount > 0 ? `${pendingCount} opération(s) à synchroniser` : "Données en ligne"
      : safeStatus === "refreshing"
        ? isFlushing ? "Synchronisation en cours…" : "Actualisation…"
        : !isOnline()
          ? pendingCount > 0 ? `Mode hors ligne · ${pendingCount} opération(s) en attente` : "Mode hors ligne"
          : pendingCount > 0 ? `${pendingCount} opération(s) à synchroniser` : "Données locales";

    const state = {
      ...details,
      status: safeStatus,
      label,
      message,
      updated_at: nowIso()
    };

    if (!LOCAL_V3_PREVIEW) writeJson(STORAGE_KEYS.dataState, state);

    const render = () => {
      const badge = ensureDataStateBadge();

      if (!badge) return;

      badge.classList.remove("isLocal", "isRefreshing", "isOnline", "isPending", "isOffline");

      if (safeStatus === "online") {
        badge.classList.add("isOnline");
      } else if (safeStatus === "refreshing") {
        badge.classList.add("isRefreshing");
      } else if (!isOnline()) {
        badge.classList.add("isOffline");
      } else if (pendingCount > 0) {
        badge.classList.add("isPending");
      } else {
        badge.classList.add("isLocal");
      }

      badge.dataset.state = safeStatus;

      const textElement =
        badge.querySelector(".lugdurumDataStateBadgeText") ||
        badge.querySelector("[data-data-state-text]");

      if (textElement) {
        textElement.textContent = text;
      }
    };

    if (document.body) {
      render();
    } else {
      document.addEventListener("DOMContentLoaded", render, { once: true });
    }

    window.dispatchEvent(
      new CustomEvent("lugdurum:data-state", {
        detail: state
      })
    );

    return state;
  };

  const getDataState = () =>
    LOCAL_V3_PREVIEW ? {
      status: "local",
      label: DATA_STATE_LABELS.local,
      message: "Aperçu V3 local",
      updated_at: ""
    } : readJson(STORAGE_KEYS.dataState, {
      status: "local",
      label: DATA_STATE_LABELS.local,
      message: "",
      updated_at: ""
    });

  const initDataStateBadge = () => {
    if (LOCAL_V3_PREVIEW) return;
    const saved = getDataState();

    setDataState(saved.status || "local", {
      ...saved,
      message: saved.message || ""
    });
  };

  const markDataRefreshing = (action) => {
    if (!isOnline()) {
      setDataState("local", {
        message: "hors ligne",
        last_action: action || ""
      });
      return;
    }

    setDataState("refreshing", {
      message: action || "lecture API",
      last_action: action || ""
    });
  };

  const markDataOnline = (action, durationMs = 0) => {
    setDataState("online", {
      message: action ? `${action} · ${durationMs} ms API` : "API Sheets",
      last_action: action || "",
      duration_ms: durationMs,
      last_error: ""
    });
  };

  const markDataLocalAfterReadError = (action, error) => {
    const message = isOnline()
      ? `API indisponible (${action})`
      : "hors ligne";

    setDataState("local", {
      message,
      last_action: action || "",
      last_error: error?.message || "Lecture API impossible"
    });
  };

  const buildQueueId = () => {
    const random =
      window.crypto && typeof window.crypto.randomUUID === "function"
        ? window.crypto.randomUUID()
        : Math.random().toString(36).slice(2, 10).toUpperCase();

    return `Q_${Date.now()}_${random}`;
  };

  const getPendingWrites = () => {
    if (LOCAL_V3_PREVIEW) return [];
    const writes = readJson(STORAGE_KEYS.pendingWrites, []);
    return Array.isArray(writes) ? writes : [];
  };

  const getPendingWritesCount = () => getPendingWrites().length;

  const getLegacyPendingTransactions = () => {
    if (LOCAL_V3_PREVIEW) return [];
    const transactions = readJson(STORAGE_KEYS.legacyPendingTransactions, []);
    return Array.isArray(transactions) ? transactions : [];
  };

  const getTransactionId = (transaction) =>
    String(transaction?.transaction_id || transaction?.id || "").trim();

  const getLegacyPendingTransactionsCount = () =>
    getLegacyPendingTransactions().length;

  const buildSyncState = (patch = {}) => {
    const previous = LOCAL_V3_PREVIEW ? {} : readJson(STORAGE_KEYS.lastSyncState, {});

    return {
      ...previous,
      pending_count: getPendingWritesCount(),
      legacy_pending_transactions_count: getLegacyPendingTransactionsCount(),
      online: isOnline(),
      is_flushing: isFlushing,
      updated_at: nowIso(),
      ...patch
    };
  };

  const writeSyncState = (patch = {}) => {
    const next = buildSyncState(patch);

    if (!LOCAL_V3_PREVIEW) writeJson(STORAGE_KEYS.lastSyncState, next);

    window.dispatchEvent(
      new CustomEvent("lugdurum:sync-status", {
        detail: next
      })
    );

    return next;
  };

  // Une vente mise en file est une donnée métier CRITIQUE, pas un cache.
  // Ne jamais annoncer une mise en attente si Safari refuse ou ignore l'écriture.
  const persistPendingWrites = (writes) => {
    if (LOCAL_V3_PREVIEW) {
      const error = new Error("La file métier V3 doit être écrite dans IndexedDB.");
      error.queueable = false;
      throw error;
    }
    const serialized = JSON.stringify(writes);
    try {
      localStorage.setItem(STORAGE_KEYS.pendingWrites, serialized);
      if (localStorage.getItem(STORAGE_KEYS.pendingWrites) !== serialized) {
        throw new Error("Relecture de la file incohérente.");
      }
    } catch (error) {
      console.error("Écriture de la file de ventes refusée par le navigateur.", error);
      window.LugdurumSalesCacheCleanup?.reportStorageFailure?.({
        key: STORAGE_KEYS.pendingWrites,
        stage: "persist-pending-writes",
        error: error?.message || error,
        recovery: "not-attempted"
      });
      const failure = new Error(
        "Sauvegarde locale impossible : file de synchronisation non confirmée. Ne pas effacer les données de l'application."
      );
      failure.name = error?.name || "StorageError";
      failure.cause = error;
      throw failure;
    }
  };

  const setPendingWrites = (writes, patch = {}) => {
    const safeWrites = Array.isArray(writes) ? writes : [];

    persistPendingWrites(safeWrites);

    writeSyncState({
      pending_count: safeWrites.length,
      ...patch
    });
  };

  const getSyncState = () =>
    LOCAL_V3_PREVIEW ? {
      pending_count: 0,
      legacy_pending_transactions_count: 0,
      online: isOnline(),
      is_flushing: false,
      updated_at: ""
    } : readJson(STORAGE_KEYS.lastSyncState, {
      pending_count: getPendingWritesCount(),
      legacy_pending_transactions_count: getLegacyPendingTransactionsCount(),
      online: isOnline(),
      is_flushing: isFlushing,
      updated_at: ""
    });

  // Diagnostic non destructif : ne renvoie jamais le contenu des ventes,
  // les données clients ni les valeurs des autres applications du domaine.
  // Taille indicative en octets UTF-16 (pas une mesure du quota Safari).
  const getLocalStorageDiagnostics = () => {
    try {
      let originBytes = 0;
      let lugdurumBytes = 0;
      const lugdurumKeys = [];

      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key === null) continue;
        const value = localStorage.getItem(key) || "";
        const bytes = (key.length + value.length) * 2;
        originBytes += bytes;

        if (key.startsWith("lugdurum_")) {
          lugdurumBytes += bytes;
          lugdurumKeys.push({ key, estimated_bytes: bytes });
        }
      }

      lugdurumKeys.sort((a, b) => b.estimated_bytes - a.estimated_bytes);
      return {
        available: true,
        estimated_origin_bytes: originBytes,
        estimated_lugdurum_bytes: lugdurumBytes,
        lugdurum_keys_count: lugdurumKeys.length,
        largest_lugdurum_keys: lugdurumKeys.slice(0, 8)
      };
    } catch {
      return {
        available: false,
        estimated_origin_bytes: null,
        estimated_lugdurum_bytes: null,
        lugdurum_keys_count: 0,
        largest_lugdurum_keys: []
      };
    }
  };

  const makeQueueableError = (message) => {
    const error = new Error(message);
    error.queueable = true;
    return error;
  };

  // Les erreurs de verrou ou de disponibilité serveur sont transitoires.
  const isTransientApiError = (message) =>
    /lock timeout|verrou|too many times|too many requests|quota exceeded|service unavailable|temporarily unavailable|internal error|timed?\s*out|délai d.attente|delai d.attente/i.test(String(message || ""));

  const normaliseResponse = (result, action) => {
    if (!result || typeof result !== "object") {
      throw new Error(`Réponse API invalide sur ${action}`);
    }

    if (!result.ok) {
      const error = new Error(result.error || `Erreur API sur ${action}`);
      error.queueable = isTransientApiError(result.error);
      error.api_result = result;
      error.action = action;
      throw error;
    }

    return Object.prototype.hasOwnProperty.call(result, "data")
      ? result.data
      : result;
  };

  const rawPost = async (action, payload = {}) => {
    if (LOCAL_V3_PREVIEW) throw new Error("Écriture V2 désactivée dans la préproduction V3.");
    if (!API_URL) {
      throw new Error("API_URL manquante dans lugdurum-api.js");
    }

    // Safari/iOS peut laisser une requête en suspens : ne pas bloquer toute
    // la file indéfiniment. Les IDs métiers rendent le rejeu idempotent.
    const controller =
      typeof AbortController === "function" ? new AbortController() : null;
    const timeout = controller
      ? window.setTimeout(() => controller.abort(), POST_TIMEOUT_MS)
      : null;

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify({
          action,
          ...payload
        }),
        ...(controller ? { signal: controller.signal } : {})
      });

      if (!response.ok) {
        throw makeQueueableError(`Erreur API HTTP ${response.status}`);
      }

      let result;

      try {
        result = await response.json();
      } catch (error) {
        throw makeQueueableError(
          `Réponse JSON illisible depuis Apps Script : ${error.message}`
        );
      }

      return normaliseResponse(result, action);
    } catch (error) {
      if (typeof error?.queueable === "boolean") {
        throw error;
      }

      throw makeQueueableError(
        error?.name === "AbortError"
          ? `Délai de réponse API dépassé (${POST_TIMEOUT_MS / 1000} s).`
          : `Impossible de joindre Apps Script : ${error?.message || "erreur réseau"}`
      );
    } finally {
      if (timeout !== null) {
        window.clearTimeout(timeout);
      }
    }
  };

  const enqueueWrite = (action, payload = {}, reason = "") => {
    const writes = getPendingWrites();

    const item = {
      id: buildQueueId(),
      action,
      payload,
      created_at: nowIso(),
      updated_at: nowIso(),
      retry_count: 0,
      last_error: reason || ""
    };

    writes.push(item);

    setPendingWrites(writes, {
      status: "queued",
      last_message: `Écriture mise en attente : ${action}`,
      last_error: reason || "",
      last_queued_action: action
    });

    setDataState("local", {
      message: `${writes.length} écriture(s) en attente`,
      last_action: action,
      last_error: reason || ""
    });

    // Une erreur POST ne doit pas attendre un changement de page pour être rejouée.
    scheduleFlush(350);

    return {
      queued: true,
      queue_id: item.id,
      action,
      pending_count: writes.length,
      message: "Écriture conservée localement, à synchroniser."
    };
  };

  const isQuotaFailure = (error) => window.LugdurumSalesCacheCleanup?.isQuotaException?.(error) === true ||
    String(error?.name || "").toLowerCase() === "quotaexceedederror" ||
    String(error?.name || "").toLowerCase() === "ns_error_dom_quota_reached" ||
    Number(error?.code) === 22 || Number(error?.code) === 1014 ||
    (() => {
      const message = String(error?.message || "").toLowerCase();
      return message.includes("quota") && (message.includes("exceed") || message.includes("full"));
    })();

  let storageRecoveryInFlight = null;
  const maintainCriticalStorageReserve = () => {
    try { window.LugdurumSalesCacheCleanup?.ensureReserve?.(); }
    catch { /* La réserve reste toujours best-effort. */ }
  };

  const enqueueWriteWithRecovery = async (action, payload = {}, reason = "") => {
    try {
      const queued = enqueueWrite(action, payload, reason);
      maintainCriticalStorageReserve();
      return queued;
    } catch (error) {
      if (!isQuotaFailure(error) || typeof window.LugdurumSalesCacheCleanup?.run !== "function") throw error;
      const cleanup = window.LugdurumSalesCacheCleanup;
      if (typeof cleanup.recoverImmediate === "function") {
        const immediate = cleanup.recoverImmediate();
        const reserveReleased = cleanup.releaseReserve?.() === true;
        if (immediate?.removedBytes > 0 || immediate?.changedKeys?.length || reserveReleased) {
          try {
            const queued = enqueueWrite(action, payload, reason);
            maintainCriticalStorageReserve();
            cleanup.reportStorageFailure?.({
              key: STORAGE_KEYS.pendingWrites, stage: action,
              error: error?.message || error,
              recovery: reserveReleased ? "reserve-released-retried" : "offline-cache-compacted-retried"
            });
            return queued;
          } catch (retryError) {
            cleanup.reportStorageFailure?.({
              key: STORAGE_KEYS.pendingWrites, stage: action,
              error: retryError?.message || retryError, recovery: "offline-retry-failed"
            });
            if (!isQuotaFailure(retryError)) throw retryError;
            // An online reconciliation can still prove old sales reconstructible.
          }
        }
      }
      if (!storageRecoveryInFlight) {
        storageRecoveryInFlight = cleanup.run()
          .finally(() => { storageRecoveryInFlight = null; });
      }
      const recovered = await storageRecoveryInFlight;
      const reserveReleased = cleanup.releaseReserve?.() === true;
      if (!recovered || (recovered.skipped && !reserveReleased) ||
          (!(recovered.removedBytes > 0) && !reserveReleased)) {
        cleanup.reportStorageFailure?.({
          key: STORAGE_KEYS.pendingWrites, stage: action,
          error: error?.message || error,
          recovery: recovered?.skipped || "no-space-reclaimed"
        });
        throw error;
      }
      try {
        const queued = enqueueWrite(action, payload, reason);
        maintainCriticalStorageReserve();
        cleanup.reportStorageFailure?.({
          key: STORAGE_KEYS.pendingWrites, stage: action,
          error: error?.message || error,
          recovery: reserveReleased ? "reserve-released-retried-rebuilt" : "space-reclaimed-retried-reserve-checked"
        });
        return queued;
      } catch (retryError) {
        cleanup.reportStorageFailure?.({
          key: STORAGE_KEYS.pendingWrites, stage: action,
          error: retryError?.message || retryError, recovery: "retry-failed"
        });
        throw retryError;
      }
    }
  };

  // Encaissement SumUp : sécuriser immédiatement le bundle en local.
  // Aucun POST Google Sheets sur le chemin critique de la caisse.
  // Les IDs fixes assurent le rejeu idempotent lors de la synchronisation.
  const queueSumupSale = (payload = {}) => {
    const transaction = payload.transaction || {};
    const transactionId = getTransactionId(transaction);
    const foreignId = String(transaction.sumup_foreign_tx_id || "").trim();

    if (!transactionId || (transaction.mode_paiement !== "MIXTE" && transactionId !== foreignId) || !foreignId ||
        transaction.paiement_provider !== "SUMUP" ||
        !["CB", "MIXTE"].includes(transaction.mode_paiement) ||
        transaction.statut !== "validee" ||
        transaction.paiement_statut !== "PAYE") {
      throw new Error("Ticket SumUp invalide : sauvegarde locale refusée.");
    }

    const writes = getPendingWrites();
    const existing = writes.find((item) =>
      item.action === "saveVenteRapideBundle" &&
      getTransactionId(item.payload?.transaction) === transactionId
    );

    if (existing) {
      const previous = existing.payload?.transaction || {};
      if (String(previous.sumup_foreign_tx_id || "") !== foreignId ||
          Number(previous.total_encaisse_ttc) !== Number(transaction.total_encaisse_ttc)) {
        throw new Error("Ticket SumUp déjà en file avec un montant incohérent.");
      }
      return {
        queued: true,
        already_queued: true,
        queue_id: existing.id,
        pending_count: writes.length
      };
    }

    const verifyPersisted = (queued) => {
      // Ne JAMAIS fermer le paiement si l'écriture locale n'a pas été relue.
      const persisted = getPendingWrites().some((item) =>
        item.id === queued.queue_id &&
        item.action === "saveVenteRapideBundle" &&
        getTransactionId(item.payload?.transaction) === transactionId
      );
      if (!persisted) {
        throw new Error("Sauvegarde locale impossible sur cet appareil. Le ticket SumUp est conservé.");
      }
      return queued;
    };
    try {
      const queued = enqueueWrite(
        "saveVenteRapideBundle", payload,
        "Encaissement SumUp : synchronisation différée."
      );
      return verifyPersisted(queued);
    } catch (error) {
      if (!isQuotaFailure(error) || typeof window.LugdurumSalesCacheCleanup?.run !== "function") throw error;
      return enqueueWriteWithRecovery(
        "saveVenteRapideBundle", payload,
        "Encaissement SumUp : synchronisation différée."
      ).then(verifyPersisted);
    }
  };

  const removePendingWritesByIds = (queueIds = [], patch = {}) => {
    const ids = new Set(queueIds.filter(Boolean));

    if (ids.size === 0) return getPendingWrites();

    const remaining = getPendingWrites().filter((item) => !ids.has(item.id));

    setPendingWrites(remaining, patch);

    return remaining;
  };

  const updatePendingWritesErrors = (errorsById = {}, patch = {}) => {
    const writes = getPendingWrites().map((item) => {
      const message = errorsById[item.id];

      if (!message) return item;

      return {
        ...item,
        retry_count: Number(item.retry_count || 0) + 1,
        updated_at: nowIso(),
        last_error: message
      };
    });

    setPendingWrites(writes, patch);

    return writes;
  };

  const clearPendingWrites = () => {
    setPendingWrites([], {
      status: "cleared",
      last_message: "File d’attente vidée.",
      last_error: ""
    });

    return {
      ok: true,
      pending_count: 0
    };
  };

  // Suppression explicite d'une seule entrée, sans POST ni modification des caches.
  const discardDiagnosticPendingWrite = (id, expectedSnapshot) => {
    if (!diagnosticQueuePage || !diagnosticQueuePaused || isFlushing) {
      throw new Error("La synchronisation doit être suspendue avant toute suppression.");
    }
    const writes = getPendingWrites();
    const matches = writes.filter(item => item && item.id === id);
    if (!id || matches.length !== 1 || JSON.stringify(matches[0]) !== expectedSnapshot) {
      throw new Error("La file a changé : actualise le diagnostic avant de supprimer.");
    }
    removePendingWritesByIds([id], {
      status: "paused",
      last_message: "Une écriture a été retirée manuellement de la file locale.",
      last_error: ""
    });
    setDataState("local", { message: "Diagnostic : écriture locale retirée." });
    return { ok: true, pending_count: getPendingWritesCount() };
  };

  const clearLegacyPendingTransactions = () => {
    writeJson(STORAGE_KEYS.legacyPendingTransactions, []);

    writeSyncState({
      legacy_pending_transactions_count: 0,
      legacy_pending_transactions_cleaned: true
    });

    return {
      ok: true,
      pending_count: 0
    };
  };

  const reconcileLegacyPendingTransactions = (remoteTransactions = []) => {
    const legacy = getLegacyPendingTransactions();

    if (legacy.length === 0) {
      writeSyncState({
        legacy_pending_transactions_count: 0
      });

      return {
        ok: true,
        cleaned_count: 0,
        pending_count: 0,
        remaining: []
      };
    }

    const remoteIds = new Set(
      toArray(remoteTransactions)
        .map(getTransactionId)
        .filter(Boolean)
    );

    if (remoteIds.size === 0) {
      writeSyncState({
        legacy_pending_transactions_count: legacy.length
      });

      return {
        ok: true,
        cleaned_count: 0,
        pending_count: legacy.length,
        remaining: legacy
      };
    }

    const remaining = legacy.filter((transaction) => {
      const id = getTransactionId(transaction);

      if (!id) return true;

      return !remoteIds.has(id);
    });

    const cleanedCount = legacy.length - remaining.length;

    if (cleanedCount > 0) {
      writeJson(STORAGE_KEYS.legacyPendingTransactions, remaining);
    }

    writeSyncState({
      legacy_pending_transactions_count: remaining.length,
      legacy_pending_transactions_cleaned_count: cleanedCount,
      last_message:
        remaining.length > 0
          ? `${remaining.length} ancienne transaction locale encore non retrouvée dans Sheets.`
          : cleanedCount > 0
            ? "Anciennes transactions locales déjà synchronisées nettoyées."
            : "Aucune ancienne transaction locale à nettoyer."
    });

    return {
      ok: true,
      cleaned_count: cleanedCount,
      pending_count: remaining.length,
      remaining
    };
  };

  const extractBatchResults = (batchResult) => {
    if (Array.isArray(batchResult)) return batchResult;
    if (Array.isArray(batchResult?.results)) return batchResult.results;
    if (Array.isArray(batchResult?.data?.results)) return batchResult.data.results;
    return [];
  };

  const findBatchResultForItem = (results, queuedItem) => {
    // Jamais de déduction à partir de la position : queue_id doit correspondre.
    const matches = results.filter((item) =>
      item && String(item.queue_id || "") === String(queuedItem.id || "")
    );
    if (matches.length !== 1) return null;
    const result = matches[0];
    if (result.action && result.action !== queuedItem.action) return null;
    return result;
  };

  const flushPendingWrites = async () => {
    if (LOCAL_V3_PREVIEW) return { ok: false, blocked: "legacy_v2_queue_disabled_in_v3_preview", pending_count: 0 };
    if (diagnosticQueuePaused) {
      return { ok: false, paused: true, pending_count: getPendingWritesCount() };
    }
    if (isFlushing) {
      return {
        ok: true,
        already_flushing: true,
        pending_count: getPendingWritesCount()
      };
    }

    if (!isOnline()) {
      writeSyncState({
        status: "offline",
        last_message: "Synchronisation impossible : hors ligne."
      });

      setDataState("local", {
        message: "hors ligne"
      });

      return {
        ok: false,
        offline: true,
        pending_count: getPendingWritesCount()
      };
    }

    const initialCount = getPendingWritesCount();

    if (initialCount === 0) {
      writeSyncState({
        status: "idle",
        last_message: "Aucune écriture en attente.",
        last_error: "",
        pending_count: 0
      });

      return {
        ok: true,
        synced_count: 0,
        failed_count: 0,
        pending_count: 0
      };
    }

    isFlushing = true;

    setDataState("refreshing", {
      message: `sync ${initialCount} écriture(s)`
    });

    writeSyncState({
      status: "syncing",
      is_flushing: true,
      last_message: `Synchronisation de ${initialCount} écriture(s)…`,
      last_error: ""
    });

    let syncedCount = 0;
    let failedCount = 0;

    try {
      while (getPendingWritesCount() > 0) {
        const currentWrites = getPendingWrites();
        const batch = currentWrites.slice(0, FLUSH_BATCH_SIZE);

        if (batch.length === 0) break;

        try {
          const containsMixedBundle = batch.some((item) =>
            item.action === "saveVenteRapideBundle" &&
            String(item.payload?.transaction?.mode_paiement || "").toUpperCase() === "MIXTE"
          );
          if (containsMixedBundle) {
            const capability = await requestGet("ping", {}, {
              flushBeforeRead: false,
              schedulePendingFlush: false,
              maintenance: true
            });
            if (!supportsMixedPayment(capability)) {
              try { localStorage.removeItem("lugdurum_mixed_backend_capability_v1"); } catch {}
              const error = new Error("Écriture mixte conservée en attente : le backend ne confirme plus la capacité Mixte.");
              error.queueable = false;
              throw error;
            }
          }
          const batchPayload = {
            actions: batch.map((item) => ({
              queue_id: item.id,
              action: item.action,
              payload: item.payload
            }))
          };

          const batchResult = await rawPost("batchActions", batchPayload);
          const results = extractBatchResults(batchResult);

          if (results.length === 0) {
            throw makeQueueableError("Réponse batchActions vide ou invalide.");
          }

          const okIds = [];
          const errorsById = {};
          batch.forEach((queuedItem) => {
            const result = findBatchResultForItem(results, queuedItem);

            if (!result) {
              failedCount += 1;
              errorsById[queuedItem.id] =
                "Résultat absent dans la réponse batchActions.";
              return;
            }

            if (result.ok) {
              okIds.push(queuedItem.id);
              syncedCount += 1;
              return;
            }

            failedCount += 1;
            errorsById[queuedItem.id] =
              result.error || `Erreur API sur ${queuedItem.action}`;
          });

          // Toutes les actions batchActions sont traitées par Apps Script :
          // conserver les échecs, et acquitter même les succès qui les suivent.
          if (okIds.length > 0) {
            removePendingWritesByIds(okIds, {
              status: "syncing",
              last_message: `${okIds.length} écriture(s) synchronisée(s).`,
              last_error: "",
              synced_count: syncedCount,
              failed_count: failedCount
            });
          }

          if (Object.keys(errorsById).length > 0) {
            const firstFailedId = Object.keys(errorsById)[0];
            const failedItem = batch.find((item) => item.id === firstFailedId);

            updatePendingWritesErrors(errorsById, {
              status: "error",
              last_message: failedItem
                ? `Synchronisation bloquée sur : ${failedItem.action}`
                : "Synchronisation bloquée.",
              last_error: errorsById[firstFailedId] || "Erreur inconnue",
              last_failed_action: failedItem?.action || "",
              synced_count: syncedCount,
              failed_count: failedCount
            });
          }

          if (Object.keys(errorsById).length > 0) break;
        } catch (error) {
          const firstItem = batch[0];

          failedCount += 1;

          if (firstItem) {
            updatePendingWritesErrors(
              {
                [firstItem.id]: error.message || "Erreur inconnue"
              },
              {
                status: "error",
                last_message: `Synchronisation bloquée sur : ${firstItem.action}`,
                last_error: error.message,
                last_failed_action: firstItem.action,
                synced_count: syncedCount,
                failed_count: failedCount
              }
            );
          }

          break;
        }
      }

      const pendingCount = getPendingWritesCount();

      writeSyncState({
        status: pendingCount === 0 ? "synced" : "partial",
        is_flushing: true,
        last_message:
          pendingCount === 0
            ? "Toutes les écritures ont été synchronisées."
            : `${pendingCount} écriture(s) encore en attente.`,
        last_error: pendingCount === 0 ? "" : getSyncState().last_error || "",
        synced_count: syncedCount,
        failed_count: failedCount,
        pending_count: pendingCount
      });

      if (pendingCount === 0) {
        setDataState("online", {
          message: "sync OK"
        });
      } else {
        setDataState("local", {
          message: `${pendingCount} écriture(s) en attente`,
          last_error: getSyncState().last_error || ""
        });
      }

      return {
        ok: pendingCount === 0,
        synced_count: syncedCount,
        failed_count: failedCount,
        pending_count: pendingCount
      };
    } finally {
      isFlushing = false;

      const remaining = getPendingWritesCount();
      let nextRetryAt = "";

      if (remaining === 0) {
        consecutiveSyncFailures = 0;
        retryNotBefore = 0;
      } else if (isOnline()) {
        consecutiveSyncFailures = Math.min(consecutiveSyncFailures + 1, 20);
        const delay = Math.min(
          SYNC_RETRY_MAX_MS,
          SYNC_RETRY_BASE_MS * Math.pow(2, consecutiveSyncFailures - 1)
        );

        retryNotBefore = Date.now() + delay;
        nextRetryAt = new Date(retryNotBefore).toISOString();
        scheduleFlush(delay);
      } else {
        retryNotBefore = 0;
        scheduleFlush(SYNC_OFFLINE_CHECK_MS);
      }

      writeSyncState({
        is_flushing: false,
        pending_count: remaining,
        next_retry_at: nextRetryAt
      });
      if (remaining === 0 && syncedCount > 0) {
        // Une clôture hors ligne désormais confirmée devient éligible.
        // La maintenance utilise des lectures sans flush préalable.
        void window.LugdurumSalesCacheCleanup?.run();
      }
    }
  };

  const scheduleFlush = (delay = 350) => {
    if (LOCAL_V3_PREVIEW || diagnosticQueuePaused) return;
    if (flushTimer !== null) {
      window.clearTimeout(flushTimer);
    }

    const waitMs = Math.max(
      0,
      Number(delay) || 0,
      retryNotBefore - Date.now()
    );

    flushTimer = window.setTimeout(() => {
      flushTimer = null;
      const pending = getPendingWritesCount();

      if (pending === 0) {
        consecutiveSyncFailures = 0;
        retryNotBefore = 0;

        writeSyncState({
          status: "idle",
          last_message: "Aucune écriture en attente.",
          next_retry_at: ""
        });
        return;
      }

      if (!isOnline()) {
        writeSyncState({
          status: "offline",
          last_message: `${pending} écriture(s) en attente : appareil hors ligne.`
        });
        // La reconnexion est également captée via 'online', mais iOS peut
        // ne pas émettre cet événement : revérifier périodiquement.
        scheduleFlush(SYNC_OFFLINE_CHECK_MS);
        return;
      }

      if (!isFlushing) {
        flushPendingWrites().catch((error) => {
          console.warn("Synchronisation Lugdurum impossible.", error);
        });
      }
      // Si une synchronisation est déjà en cours, son 'finally' assurera
      // lui-même la programmation de la tentative suivante.
    }, waitMs);
  };

  const requestGetJsonp = (action, params = {}, timeoutMs = 15000) =>
    new Promise((resolve, reject) => {
      if (LOCAL_V3_PREVIEW) {
        reject(new Error("Lecture V2 désactivée dans l’aperçu V3 local."));
        return;
      }
      if (!API_URL) {
        reject(new Error("API_URL manquante dans lugdurum-api.js"));
        return;
      }

      const callbackName = `__lugdurum_jsonp_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2)}`;

      const url = new URL(API_URL);
      url.searchParams.set("action", action);
      url.searchParams.set("callback", callbackName);
      url.searchParams.set("_", String(Date.now()));

      Object.entries(params || {}).forEach(([key, value]) => {
        if (value === undefined || value === null || value === "") return;

        if (Array.isArray(value)) {
          url.searchParams.set(key, value.join(","));
        } else {
          url.searchParams.set(key, String(value));
        }
      });

      let script = null;
      let timer = null;
      let settled = false;

      const cleanup = () => {
        if (timer) {
          window.clearTimeout(timer);
          timer = null;
        }

        try {
          delete window[callbackName];
        } catch {
          window[callbackName] = undefined;
        }

        if (script && script.parentNode) {
          script.parentNode.removeChild(script);
        }
      };

      const settleResolve = (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };

      const settleReject = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };

      timer = window.setTimeout(() => {
        settleReject(new Error(`Timeout JSONP sur ${action}`));
      }, timeoutMs);

      window[callbackName] = (result) => {
        try {
          settleResolve(normaliseResponse(result, action));
        } catch (error) {
          settleReject(error);
        }
      };

      script = document.createElement("script");
      script.async = true;
      script.src = url.toString();

      script.onerror = () => {
        settleReject(new Error(`Lecture JSONP impossible sur ${action}`));
      };

      document.head.appendChild(script);
    });

  const requestGet = async (action, params = {}, options = {}) => {
    if (LOCAL_V3_PREVIEW) throw new Error("Lecture V2 désactivée dans l’aperçu V3 local.");
    const startedAt = Date.now();
    const flushBeforeRead = options.flushBeforeRead !== false;
    const maintenance = options.maintenance === true;

    if (!maintenance) markDataRefreshing(action);

    try {
      if (flushBeforeRead && getPendingWritesCount() > 0 && isOnline() && !isFlushing) {
        try {
          await flushPendingWrites();
        } catch (error) {
          console.warn("Lecture avant synchronisation complète.", error);
        }
      }

      if (
        !maintenance &&
        !flushBeforeRead &&
        options.schedulePendingFlush !== false &&
        getPendingWritesCount() > 0 &&
        isOnline() &&
        !isFlushing
      ) {
        scheduleFlush(250);
      }

      const data = await requestGetJsonp(
        action,
        params,
        options.timeoutMs || 15000
      );

      if (!maintenance) markDataOnline(action, Date.now() - startedAt);

      return data;
    } catch (error) {
      if (!maintenance) markDataLocalAfterReadError(action, error);
      throw error;
    }
  };

  // Transport V3 explicitement opt-in. Il reste inactif tant qu'une page de
  // préproduction ne fournit pas sa configuration et un fournisseur d'identité.
  // Aucun repli vers Apps Script n'est effectué après une erreur V3.
  const requestCoreDataV3 = async (tables = [], options = {}) => {
    const config = window.LugdurumV3Config || {};
    if (config.environment !== "development") {
      throw new Error("La configuration API V3 de développement est absente ou invalide.");
    }

    let endpoint;
    try {
      endpoint = new URL(String(config.apiBaseUrl || ""));
    } catch {
      throw new Error("URL de l'API V3 de développement invalide.");
    }
    if (endpoint.protocol !== "https:" ||
        endpoint.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        !["", "/"].includes(endpoint.pathname) ||
        endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("L'API V3 doit utiliser une origine Workers HTTPS de développement.");
    }

    const auth = window.LugdurumV3Auth;
    if (!auth || typeof auth.getAccessToken !== "function") {
      throw new Error("Authentification V3 indisponible : aucun fournisseur de jeton.");
    }
    let accessToken = "";
    try {
      accessToken = String(await auth.getAccessToken() || "").trim();
    } catch {
      accessToken = "";
    }
    if (!accessToken) throw new Error("Authentification V3 requise.");

    const startedAt = Date.now();
    const url = new URL("/api/v3/core-data", endpoint.origin);
    const normalizedTables = normalizeCoreTablesParam(tables);
    url.searchParams.set("tables", normalizedTables.join(","));
    const limit = Number(options.limit);
    if (Number.isInteger(limit) && limit > 0) url.searchParams.set("limit", String(limit));
    if (options.cursor !== undefined && options.cursor !== null && options.cursor !== "") {
      url.searchParams.set("cursor", typeof options.cursor === "string"
        ? options.cursor
        : JSON.stringify(options.cursor));
    }
    if (options.includeRevisions === true) url.searchParams.set("include_revisions", "1");

    try {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      const timeout = controller
        ? window.setTimeout(() => controller.abort(), Math.max(1000, Number(options.timeoutMs) || 15000))
        : null;
      let response;
      try {
        response = await fetch(url.toString(), {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${accessToken}`
          },
          ...(controller ? { signal: controller.signal } : {})
        });
      } finally {
        if (timeout !== null) window.clearTimeout(timeout);
      }
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("Réponse JSON V3 invalide.");
      }
      if (!response.ok || result?.ok !== true) {
        const error = new Error(String(result?.error || `Erreur API V3 HTTP ${response.status}`));
        error.status = response.status;
        error.api_result = result;
        error.action = "getCoreData";
        throw error;
      }
      markDataOnline("getCoreData V3", Date.now() - startedAt);
      return result;
    } catch (error) {
      markDataLocalAfterReadError("getCoreData V3", error);
      throw error;
    }
  };

  const getEventPlanDataV3 = async (options = {}) => {
    const startedAt = Date.now();
    const storageApi = window.LugdurumStorageV3;
    if (!storageApi || typeof storageApi.create !== "function") {
      throw new Error("IndexedDB V3 indisponible : LugdurumStorageV3 doit être chargé.");
    }
    const storage = options.storage || storageApi.create(options.storageOptions || {});
    if (typeof storage.putEntities !== "function" || typeof storage.getAll !== "function") {
      throw new Error("Le stockage V3 ne sait pas mettre à jour le cache des plans évènement.");
    }

    const tables = [
      { key: "inscriptions", store: "inscriptions_evenements" },
      { key: "missions", store: "missions_vente" },
      { key: "journees", store: "journees_vente" }
    ];
    const rowsByStore = {};
    await Promise.all(tables.map(async ({ key, store }) => {
      const rows = [];
      let cursor = "";
      let hasMore = true;
      let pages = 0;
      while (hasMore) {
        if (++pages > 10000) throw new Error(`Pagination V3 sans fin pour ${key}.`);
        const page = await requestCoreDataV3([key], {
          ...options,
          cursor,
          includeRevisions: true
        });
        rows.push(...getCoreArrayFromResult(page, key));
        const metadata = page.pagination?.[key] || {};
        hasMore = metadata.has_more === true;
        cursor = hasMore ? String(metadata.next_cursor || "") : "";
        if (hasMore && !cursor) throw new Error(`Curseur V3 absent pour poursuivre ${key}.`);
      }
      if (rows.length > 5000) throw new Error(`La collection ${key} dépasse la limite locale V3 de 5 000 lignes.`);
      rowsByStore[store] = rows;
    }));

    const cache = await storage.putEntities(rowsByStore, { preservePending: true });
    const [inscriptions, missions, journees] = await Promise.all(tables.map(({ store }) =>
      storage.getAll(store, { limit: 5000 })
    ));
    markDataOnline("event plans V3", Date.now() - startedAt);
    return { ok: true, api_mode: "getEventPlanDataV3", cache, inscriptions, missions, journees };
  };

  const closureCacheKey = (userId, dayId, stockId) => {
    const input = [userId, dayId, stockId].join(String.fromCharCode(31));
    let first = 2166136261;
    let second = 0x85ebca6b;
    for (let index = 0; index < input.length; index += 1) {
      const code = input.charCodeAt(index);
      first = Math.imul(first ^ code, 16777619);
      second = Math.imul(second ^ code, 2246822519);
    }
    return "v3:cloture-cache:" + (first >>> 0).toString(16).padStart(8, "0") + (second >>> 0).toString(16).padStart(8, "0");
  };

  const getClotureDataV3 = async (dayIdValue, stockIdValue, options = {}) => {
    const dayId = String(dayIdValue || "").trim();
    const stockId = String(stockIdValue || "").trim();
    if (!dayId || dayId.length > 128 || !stockId || stockId.length > 128) {
      throw new TypeError("Identifiants de journée ou de mission de stock invalides.");
    }
    const auth = window.LugdurumV3Auth;
    const session = auth?.getSession?.();
    const userId = String(session?.user?.user_id || "").trim();
    const storageApi = window.LugdurumStorageV3;
    const storage = userId && storageApi && typeof storageApi.create === "function"
      ? options.storage || storageApi.create(options.storageOptions || {}) : null;
    const cacheEnabled = Boolean(userId && storage && typeof storage.getAll === "function" &&
      typeof storage.putEntities === "function" && typeof storage.get === "function" &&
      typeof storage.putMeta === "function" && typeof storage.deleteMeta === "function");
    const key = cacheEnabled ? closureCacheKey(userId, dayId, stockId) : "";
    const fields = ["missions", "missionsStock", "journees", "transactions", "ventesLignes", "frais", "mouvementsStock", "clotures"];
    const getRows = (value) => Array.isArray(value) ? value.filter((row) => row && typeof row === "object" && !Array.isArray(row)) : [];
    const readCache = async () => {
      const entry = await storage.get("sync_meta", key);
      const value = entry?.value;
      if (!value || String(value.user_id || "") !== userId || String(value.journee_id || "") !== dayId || String(value.stock_mission_id || "") !== stockId) {
        throw new Error("Aucun cache de clôture disponible pour cet utilisateur et ce contexte.");
      }
      const snapshot = value.snapshot;
      if (!snapshot || snapshot.ok !== true || String(snapshot.journee_id || "") !== dayId || String(snapshot.stock_mission_id || "") !== stockId) {
        throw new Error("Le cache de clôture local est incomplet.");
      }
      const day = getRows(snapshot.journees).find((row) => String(row.journee_id || "") === dayId);
      const stock = getRows(snapshot.missionsStock).find((row) => String(row.mission_id || "") === stockId);
      if (!day || !stock || String(day.stock_mission_id || day.mission_stock_id || "") !== stockId) {
        throw new Error("Le cache local ne confirme pas la relation journée / mission de stock.");
      }
      return { ...snapshot, api_mode: "getClotureDataV3-cache", offline: true, cache_fetched_at: String(value.fetched_at || "") };
    };
    const pruneCache = async () => {
      const [entries, pending] = await Promise.all([
        storage.getAll("sync_meta", { limit: 5000 }),
        storage.getAll("pending_operations", { limit: 5000 })
      ]);
      const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const owned = getRows(entries).filter((row) => String(row.key || "").startsWith("v3:cloture-cache:") && String(row.value?.user_id || "") === userId);
      owned.sort((a, b) => String(b.value?.fetched_at || "").localeCompare(String(a.value?.fetched_at || "")));
      const recent = new Set(owned.filter((row) => Date.parse(String(row.value?.fetched_at || "")) >= cutoff).slice(0, 20).map((row) => String(row.key)));
      const pendingKeys = new Set(getRows(pending).filter((operation) => operation.type === "closure.save" && operation.state !== "confirmed" && String(operation.user_id || "") === userId).map((operation) => {
        const closure = operation.payload?.cloture || {};
        return closureCacheKey(userId, String(closure.journee_id || ""), String(closure.stock_mission_id || ""));
      }));
      await Promise.all(owned.filter((row) => !recent.has(String(row.key)) && !pendingKeys.has(String(row.key))).map((row) => storage.deleteMeta(String(row.key))));
    };
    if (session?.offline) {
      if (!cacheEnabled) throw new Error("Le cache IndexedDB de clôture est indisponible.");
      return { ...(await readCache()), cache_error: "offline_session" };
    }
    try {
      const result = await requestV3ReadData("/api/v3/cloture-data", "getClotureData", { journee_id: dayId, stock_mission_id: stockId }, options);
      if (!cacheEnabled) return result;
      const day = getRows(result?.journees).find((row) => String(row.journee_id || "") === dayId);
      const stock = getRows(result?.missionsStock).find((row) => String(row.mission_id || "") === stockId);
      if (result?.ok !== true || result.api_mode !== "getClotureData" || String(result.journee_id || "") !== dayId ||
          String(result.stock_mission_id || "") !== stockId || !day || !stock ||
          String(day.stock_mission_id || day.mission_stock_id || "") !== stockId) {
        throw new Error("Réponse Worker de clôture invalide ou hors contexte.");
      }
      const snapshot = { ok: true, api_mode: "getClotureData", journee_id: dayId, stock_mission_id: stockId };
      fields.forEach((field) => { snapshot[field] = getRows(result[field]); });
      const fetchedAt = new Date().toISOString();
      try {
        await storage.putMeta(key, { user_id: userId, journee_id: dayId, stock_mission_id: stockId, fetched_at: fetchedAt, snapshot });
        await pruneCache();
      } catch (cacheError) {
        result.cache_error = String(cacheError?.message || "Cache IndexedDB indisponible.");
      }
      markDataOnline("getClotureData V3", Number(result.duration_ms) || 0);
      return { ...result, cache_fetched_at: fetchedAt };
    } catch (error) {
      const authenticated = typeof auth?.isAuthenticated === "function" && auth.isAuthenticated();
      const status = Number(error?.status) || 0;
      const networkFailure = !status && /fetch|network|load failed|timeout|abort|internetdisconnected/i.test(String(error?.name || "") + " " + String(error?.message || ""));
      const serverFailure = status >= 500 && !["auth_not_configured", "authentication_unavailable"].includes(String(error?.message || ""));
      const retryable = networkFailure || serverFailure || [408, 425, 429].includes(status) || globalThis.navigator?.onLine === false;
      if (!authenticated || !cacheEnabled || !retryable) throw error;
      const cached = await readCache();
      markDataLocalAfterReadError("getClotureData V3", error);
      return { ...cached, cache_error: String(error?.message || "Worker indisponible.") };
    }
  };

  const getFraisDataV3 = async (stockMissionId, options = {}) => {
    const stockId = String(stockMissionId || "").trim();
    if (!stockId || stockId.length > 128) throw new TypeError("Identifiant de mission de stock invalide.");
    const storageApi = window.LugdurumStorageV3;
    if (!storageApi || typeof storageApi.create !== "function") {
      throw new Error("IndexedDB V3 indisponible : LugdurumStorageV3 doit être chargé.");
    }
    const storage = options.storage || storageApi.create(options.storageOptions || {});
    if (typeof storage.putEntities !== "function" || typeof storage.getAll !== "function") {
      throw new Error("Le stockage V3 ne sait pas mettre à jour le cache des frais.");
    }

    const readCache = async () => {
      const [stockMissions, journees, frais] = await Promise.all([
        storage.getAll("missions_stock", { limit: 5000 }),
        storage.getAll("journees_vente", { limit: 5000 }),
        storage.getAll("frais", { limit: 5000 })
      ]);
      const stockMission = stockMissions.find((row) => String(row.mission_id || "").trim() === stockId);
      const linkedDays = journees.filter((row) => String(row.stock_mission_id || row.mission_stock_id || "").trim() === stockId);
      const linkedFees = frais.filter((row) => {
        const rowStockId = String(row.stock_mission_id || "").trim();
        const rowMissionId = String(row.mission_id || "").trim();
        return rowStockId === stockId || (!rowStockId && rowMissionId === stockId);
      });
      return { stockMission, journees: linkedDays, frais: linkedFees };
    };

    try {
      const result = await requestV3ReadData("/api/v3/frais-data", "getFraisData", {
        stock_mission_id: stockId
      }, options);
      const stockMission = result.stockMission || result.tables?.missionsStock?.[0] || null;
      if (!stockMission || String(stockMission.mission_id || "").trim() !== stockId) {
        throw new Error("Réponse V3 sans mission de stock attendue.");
      }
      const journees = Array.isArray(result.journees) ? result.journees : [];
      const frais = Array.isArray(result.frais) ? result.frais : [];
      const cache = await storage.putEntities({
        missions_stock: [stockMission],
        journees_vente: journees,
        frais
      }, { preservePending: true });
      const cached = await readCache();
      const cachedFees = new Map(cached.frais.map((row) => [String(row.frais_id || ""), row]));
      for (const row of frais) {
        const id = String(row.frais_id || "");
        const local = cachedFees.get(id);
        if (!local || local._v3_sync_state !== "pending") cachedFees.set(id, row);
      }
      const mergedFees = [...cachedFees.values()].sort((a, b) =>
        String(b.date || "").localeCompare(String(a.date || "")) ||
        String(b.created_at || "").localeCompare(String(a.created_at || ""))
      );
      markDataOnline("getFraisData V3", Number(result.duration_ms) || 0);
      return {
        ...result,
        stockMission: cached.stockMission || stockMission,
        journees: cached.journees,
        frais: mergedFees,
        tables: { ...(result.tables || {}), missionsStock: [cached.stockMission || stockMission], journees: cached.journees, frais: mergedFees },
        cache
      };
    } catch (error) {
      const auth = window.LugdurumV3Auth;
      const authenticated = typeof auth?.isAuthenticated === "function" && auth.isAuthenticated();
      const status = Number(error?.status) || 0;
      const networkFailure = !status && /fetch|network|load failed|timeout|abort/i.test(`${error?.name || ""} ${error?.message || ""}`);
      const serverFailure = status >= 500 && !["auth_not_configured", "authentication_unavailable"].includes(String(error?.message || ""));
      if (!authenticated || (status && !serverFailure && ![408, 425, 429].includes(status)) || (!networkFailure && !serverFailure && globalThis.navigator?.onLine !== false)) {
        throw error;
      }
      const cached = await readCache();
      if (!cached.stockMission) throw error;
      markDataLocalAfterReadError("getFraisData V3", error);
      return {
        ok: true,
        api_mode: "getFraisDataV3-cache",
        offline: true,
        stock_mission_id: stockId,
        stockMission: cached.stockMission,
        journees: cached.journees,
        frais: cached.frais,
        tables: { missionsStock: [cached.stockMission], journees: cached.journees, frais: cached.frais },
        cache_error: String(error?.message || "Lecture distante indisponible.")
      };
    }
  };

  const requestQuickSaleDataV3 = async (params = {}, options = {}) => {
    const config = window.LugdurumV3Config || {};
    if (config.environment !== "development") {
      throw new Error("La configuration API V3 de développement est absente ou invalide.");
    }

    let endpoint;
    try {
      endpoint = new URL(String(config.apiBaseUrl || ""));
    } catch {
      throw new Error("URL de l'API V3 de développement invalide.");
    }
    if (endpoint.protocol !== "https:" ||
        endpoint.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        !["", "/"].includes(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("L'API V3 doit utiliser une origine Workers HTTPS de développement.");
    }

    const auth = window.LugdurumV3Auth;
    if (!auth || typeof auth.getAccessToken !== "function") {
      throw new Error("Authentification V3 indisponible : aucun fournisseur de jeton.");
    }
    let accessToken = "";
    try { accessToken = String(await auth.getAccessToken() || "").trim(); } catch { accessToken = ""; }
    if (!accessToken) throw new Error("Authentification V3 requise.");

    const url = new URL("/api/v3/vente-rapide-data", endpoint.origin);
    const contextParams = {
      stock_mission_id: params.stock_mission_id || params.stockMissionId || params.mission_stock_id || params.mission_id,
      journee_id: params.journee_id || params.journeeId || params.active_journee_id,
      transactions_cursor: params.transactions_cursor || params.transactionsCursor
    };
    Object.entries(contextParams).forEach(([key, value]) => {
      const normalized = String(value || "").trim();
      if (normalized) url.searchParams.set(key, normalized);
    });

    const startedAt = Date.now();
    try {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      const timeout = controller
        ? window.setTimeout(() => controller.abort(), Math.max(1000, Number(options.timeoutMs || params.timeoutMs) || 15000))
        : null;
      let response;
      try {
        response = await fetch(url.toString(), {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
          ...(controller ? { signal: controller.signal } : {})
        });
      } finally {
        if (timeout !== null) window.clearTimeout(timeout);
      }
      let result;
      try { result = await response.json(); }
      catch { throw new Error("Réponse JSON V3 invalide."); }
      if (!response.ok || result?.ok !== true) {
        const error = new Error(String(result?.error || `Erreur API V3 HTTP ${response.status}`));
        error.status = response.status;
        error.api_result = result;
        error.action = "getVenteRapideData";
        throw error;
      }
      markDataOnline("getVenteRapideData V3", Date.now() - startedAt);
      return result;
    } catch (error) {
      markDataLocalAfterReadError("getVenteRapideData V3", error);
      throw error;
    }
  };

  const requestV3ReadData = async (path, action, params = {}, options = {}) => {
    const config = window.LugdurumV3Config || {};
    if (config.environment !== "development") {
      throw new Error("La configuration API V3 de développement est absente ou invalide.");
    }
    let endpoint;
    try { endpoint = new URL(String(config.apiBaseUrl || "")); }
    catch { throw new Error("URL de l'API V3 de développement invalide."); }
    if (endpoint.protocol !== "https:" ||
        endpoint.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        !["", "/"].includes(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("L'API V3 doit utiliser une origine Workers HTTPS de développement.");
    }
    const auth = window.LugdurumV3Auth;
    if (!auth || typeof auth.getAccessToken !== "function") {
      throw new Error("Authentification V3 indisponible : aucun fournisseur de jeton.");
    }
    let accessToken = "";
    try { accessToken = String(await auth.getAccessToken() || "").trim(); } catch { accessToken = ""; }
    if (!accessToken) throw new Error("Authentification V3 requise.");

    const url = new URL(path, endpoint.origin);
    const queryKeys = path === "/api/v3/home-data"
      ? ["selected_type", "selected_id", "selected_day_id", "stock_mission_id", "work_context", "manual_day_selection", "preferred_day_selection"]
      : path === "/api/v3/recettes-data"
      ? ["view"]
      : path === "/api/v3/cloture-data"
      ? ["journee_id", "stock_mission_id"]
      : path === "/api/v3/frais-data"
        ? ["stock_mission_id"]
        : path === "/api/v3/admin/wix/import-status"
          ? ["import_id"]
        : path.startsWith("/api/v3/wix-sales/")
          ? ["year", "from", "to", "sku", "limit", "offset"]
        : ["goal_id", "seller_id"];
    for (const key of queryKeys) {
      const value = String(params[key] || "").trim();
      if (value) url.searchParams.set(key, value);
    }
    const startedAt = Date.now();
    try {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      const timeout = controller
        ? window.setTimeout(() => controller.abort(), Math.max(1000, Number(options.timeoutMs) || 15000))
        : null;
      let response;
      try {
        response = await fetch(url.toString(), {
          method: "GET", cache: "no-store", credentials: "omit",
          headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
          ...(controller ? { signal: controller.signal } : {})
        });
      } finally {
        if (timeout !== null) window.clearTimeout(timeout);
      }
      let result;
      try { result = await response.json(); }
      catch { throw new Error("Réponse JSON V3 invalide."); }
      if (response.status === 404 && options.allowNotFound === true) {
        return { ok: false, not_found: true, status: 404 };
      }
      if (!response.ok || result?.ok !== true) {
        const error = new Error(String(result?.error || `Erreur API V3 HTTP ${response.status}`));
        error.status = response.status;
        error.api_result = result;
        error.action = action;
        throw error;
      }
      markDataOnline(`${action} V3`, Date.now() - startedAt);
      return result;
    } catch (error) {
      markDataLocalAfterReadError(`${action} V3`, error);
      throw error;
    }
  };

  const postV3WixCsvImportBatch = async (payload, options = {}) => {
    const config = window.LugdurumV3Config || {};
    if (config.environment !== "development") {
      throw new Error("L’import CSV V3 est limité au Worker de développement.");
    }
    let endpoint;
    try { endpoint = new URL(String(config.apiBaseUrl || "")); }
    catch { throw new Error("URL de l’API V3 de développement invalide."); }
    if (endpoint.protocol !== "https:" || endpoint.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        !["", "/"].includes(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("L’import CSV ne peut utiliser que le Worker de développement Lugdurum.");
    }
    const auth = window.LugdurumV3Auth;
    const session = auth?.getSession?.();
    if (!session || session.offline || session.user?.role !== "admin" || typeof auth.getAccessToken !== "function") {
      throw new Error("Une session administrateur en ligne est requise pour l’import CSV.");
    }
    let accessToken = "";
    try { accessToken = String(await auth.getAccessToken() || "").trim(); } catch { accessToken = ""; }
    if (!accessToken) throw new Error("Authentification V3 requise.");
    const body = JSON.stringify(payload);
    if (new TextEncoder().encode(body).byteLength > 220 * 1024) throw new Error("wix_csv_import_batch_too_large");
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeout = controller
      ? window.setTimeout(() => controller.abort(), Math.max(1000, Number(options.timeoutMs) || 20000))
      : null;
    let response;
    try {
      response = await fetch(new URL("/api/v3/admin/wix/import", endpoint.origin).toString(), {
        method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
        headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body,
        ...(controller ? { signal: controller.signal } : {})
      });
    } finally {
      if (timeout !== null) window.clearTimeout(timeout);
    }
    let result;
    try { result = await response.json(); }
    catch { throw new Error("Réponse JSON V3 invalide."); }
    if (!response.ok || result?.ok !== true) {
      const error = new Error(String(result?.error || `Erreur API V3 HTTP ${response.status}`));
      error.status = response.status;
      error.api_result = result;
      error.action = "importWixCsvBatch";
      throw error;
    }
    return result;
  };

  const afterSuccessfulDirectWrite = (action) => {
    // Un POST direct a réussi : la connexion est probablement rétablie.
    // Ne pas conserver le délai de repli d'une précédente erreur réseau.
    consecutiveSyncFailures = 0;
    retryNotBefore = 0;
    const pendingCount = getPendingWritesCount();

    writeSyncState({
      status: pendingCount > 0 ? "pending" : "synced",
      last_message:
        pendingCount > 0
          ? `${pendingCount} écriture(s) encore en attente.`
          : `Écriture synchronisée : ${action}`,
      last_synced_action: action,
      last_error: "",
      pending_count: pendingCount
    });

    setDataState("online", {
      message:
        pendingCount > 0
          ? `${pendingCount} écriture(s) en attente`
          : `écriture OK · ${action}`,
      last_action: action
    });

    if (pendingCount > 0) {
      scheduleFlush(250);
    }
  };

  const requestPost = async (action, payload = {}, options = {}) => {
    if (LOCAL_V3_PREVIEW) throw new Error("Écriture V2 désactivée dans l’aperçu V3 local.");
    const queueIfUnavailable = options.queueIfUnavailable === true;

    if (queueIfUnavailable && !isOnline()) {
      return enqueueWriteWithRecovery(action, payload, "Appareil hors ligne.");
    }

    try {
      const result = await rawPost(action, payload);

      afterSuccessfulDirectWrite(action);

      return result;
    } catch (error) {
      if (queueIfUnavailable && error.queueable !== false) {
        const queued = await enqueueWriteWithRecovery(action, payload, error.message);
        return {
          ...queued,
          server_uncertain: error.queueable === true
        };
      }

      throw error;
    }
  };

  const WRITE_FEEDBACK_COPY = {
    progressTitle: "Écriture en cours…",
    progressDetail: "Merci de patienter.",
    successTitle: "Enregistrement effectué",
    localTitle: "Enregistré sur cet appareil",
    localDetail: "Les données seront synchronisées au retour de la connexion.",
    uncertainTitle: "Enregistrement non confirmé"
  };

  let writeFeedbackUi = null;
  let activeFeedbackWrites = 0;
  let feedbackFinishFrame = null;
  let feedbackToastTimer = null;
  let feedbackPreviousFocus = null;
  let feedbackShellState = null;
  let feedbackGroupOutcome = null;

  const requestWriteFeedbackFrame = (callback) =>
    typeof window.requestAnimationFrame === "function"
      ? window.requestAnimationFrame(callback)
      : window.setTimeout(() => callback(Date.now()), 0);

  const cancelWriteFeedbackFrame = (frameId) => {
    if (typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(frameId);
    } else {
      window.clearTimeout(frameId);
    }
  };

  const ensureWriteFeedbackUi = () => {
    if (writeFeedbackUi || !document.body) return writeFeedbackUi;

    const overlay = document.createElement("div");
    overlay.className = "lugdurumWriteOverlay";
    overlay.hidden = true;
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = `
      <section class="lugdurumWritePanel" role="dialog" aria-modal="true" aria-labelledby="lugdurumWriteTitle" tabindex="-1">
        <img class="lugdurumWriteLogo" src="./assets/icons/icon-180.png" alt="Logo Lugdurum" />
        <span class="lugdurumWriteSpinner" aria-hidden="true"></span>
        <strong id="lugdurumWriteTitle">${WRITE_FEEDBACK_COPY.progressTitle}</strong>
        <span class="lugdurumWriteDetail">${WRITE_FEEDBACK_COPY.progressDetail}</span>
      </section>
    `;

    const toast = document.createElement("section");
    toast.className = "lugdurumWriteToast";
    toast.hidden = true;
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    toast.innerHTML = `
      <span class="lugdurumWriteToastIcon" aria-hidden="true"></span>
      <span class="lugdurumWriteToastCopy">
        <strong class="lugdurumWriteToastTitle"></strong>
        <span class="lugdurumWriteToastDetail"></span>
        <a class="lugdurumWriteDiagnostic" href="./diagnostic-sync.html" hidden>Vérifier les opérations en attente</a>
      </span>
      <button class="lugdurumWriteToastClose" type="button" aria-label="Fermer le message">×</button>
    `;

    document.body.append(overlay, toast);
    overlay.querySelector(".lugdurumWritePanel")?.addEventListener("click", (event) => event.stopPropagation());
    toast.querySelector(".lugdurumWriteToastClose")?.addEventListener("click", () => {
      toast.hidden = true;
      if (feedbackToastTimer) window.clearTimeout(feedbackToastTimer);
      feedbackToastTimer = null;
    });

    writeFeedbackUi = { overlay, toast, shell: document.querySelector(".appShell") };
    return writeFeedbackUi;
  };

  const showWriteOverlay = () => {
    const ui = ensureWriteFeedbackUi();
    if (!ui) return;

    if (feedbackToastTimer) window.clearTimeout(feedbackToastTimer);
    feedbackToastTimer = null;
    ui.toast.hidden = true;
    if (ui.overlay.hidden) {
      feedbackPreviousFocus = document.activeElement;
      if (ui.shell) {
        feedbackShellState = {
          inert: Boolean(ui.shell.inert),
          ariaBusy: ui.shell.getAttribute("aria-busy")
        };
        ui.shell.inert = true;
        ui.shell.setAttribute("aria-busy", "true");
      }
    }
    ui.overlay.hidden = false;
    ui.overlay.setAttribute("aria-hidden", "false");
    document.body.classList.add("lugdurumWriteIsOpen");
    ui.overlay.querySelector(".lugdurumWritePanel")?.focus({ preventScroll: true });
  };

  const renderWriteToast = (outcome) => {
    const ui = ensureWriteFeedbackUi();
    if (!ui) return;
    const { toast } = ui;
    const title = toast.querySelector(".lugdurumWriteToastTitle");
    const detail = toast.querySelector(".lugdurumWriteToastDetail");
    const diagnostic = toast.querySelector(".lugdurumWriteDiagnostic");
    const icon = toast.querySelector(".lugdurumWriteToastIcon");

    toast.classList.remove("isSuccess", "isLocal", "isWarning", "isError");
    toast.classList.add(outcome.type);
    title.textContent = outcome.title;
    detail.textContent = outcome.detail || "";
    diagnostic.hidden = !outcome.showDiagnostic;
    icon.textContent = outcome.type === "isSuccess" ? "✓" : outcome.type === "isLocal" ? "↻" : "!";
    toast.hidden = false;

    if (feedbackToastTimer) window.clearTimeout(feedbackToastTimer);
    feedbackToastTimer = outcome.sticky ? null : window.setTimeout(() => {
      toast.hidden = true;
      feedbackToastTimer = null;
    }, outcome.type === "isSuccess" ? 2200 : 5200);
  };

  const classifyWriteError = (error) => {
    const message = String(error?.message || "").trim();
    if (error?.localSave === true || /sauvegarde locale impossible|quotaexceeded|storage.*full|stockage.*impossible/i.test(message)) {
      return {
        type: "isError",
        title: "Échec de l’enregistrement local",
        detail: "L’appareil n’a pas confirmé la sauvegarde. Ne ferme pas cette page avant d’avoir contrôlé le diagnostic.",
        showDiagnostic: true,
        sticky: true
      };
    }
    if (/invalide|obligatoire|requis|manquant|format incorrect|validation/i.test(message)) {
      return {
        type: "isWarning",
        title: WRITE_FEEDBACK_COPY.uncertainTitle,
        detail: message || "Vérifie les informations saisies avant de recommencer.",
        showDiagnostic: false,
        sticky: true
      };
    }
    if (error?.api_result || error?.serverRefused === true) {
      return {
        type: "isError",
        title: WRITE_FEEDBACK_COPY.uncertainTitle,
        detail: message ? `Le serveur a refusé cette modification : ${message}` : "Le serveur a refusé cette modification. Vérifie les autorisations.",
        showDiagnostic: false,
        sticky: true
      };
    }
    return {
      type: "isWarning",
      title: WRITE_FEEDBACK_COPY.uncertainTitle,
      detail: message
        ? `${message} Vérifie l’état de l’opération avant de la relancer.`
        : "Le résultat doit être vérifié avant toute nouvelle tentative.",
      showDiagnostic: true,
      sticky: true
    };
  };

  const getWriteOutcome = (result, error) => {
    if (error) return classifyWriteError(error);
    if (result?.queued) {
      if (result.server_uncertain) {
        return {
          type: "isWarning",
          title: WRITE_FEEDBACK_COPY.uncertainTitle,
          detail: "La connexion a été interrompue pendant l’envoi. L’opération est conservée sur cet appareil; vérifie son état avant toute nouvelle tentative.",
          showDiagnostic: true,
          sticky: true
        };
      }
      return {
        type: "isLocal",
        title: WRITE_FEEDBACK_COPY.localTitle,
        detail: WRITE_FEEDBACK_COPY.localDetail,
        showDiagnostic: false,
        sticky: false
      };
    }
    return {
      type: "isSuccess",
      title: WRITE_FEEDBACK_COPY.successTitle,
      detail: "",
      showDiagnostic: false,
      sticky: false
    };
  };

  const prepareWriteFeedbackFallback = () => {
    // Une action bundle inconnue n'est pas un échec métier : le client va
    // essayer le chemin de compatibilité composé d'upserts idempotents.
    feedbackGroupOutcome = {
      type: "isSuccess",
      title: WRITE_FEEDBACK_COPY.successTitle,
      detail: "",
      showDiagnostic: false,
      sticky: false
    };
  };

  const flushWriteFeedbackOutcome = () => {
    feedbackFinishFrame = null;
    if (activeFeedbackWrites > 0 || !feedbackGroupOutcome) return;

    const ui = ensureWriteFeedbackUi();
    if (ui) {
      ui.overlay.hidden = true;
      ui.overlay.setAttribute("aria-hidden", "true");
      document.body.classList.remove("lugdurumWriteIsOpen");
      if (ui.shell) {
        ui.shell.inert = feedbackShellState?.inert || false;
        if (feedbackShellState?.ariaBusy == null) ui.shell.removeAttribute("aria-busy");
        else ui.shell.setAttribute("aria-busy", feedbackShellState.ariaBusy);
      }
      if (feedbackPreviousFocus?.isConnected && typeof feedbackPreviousFocus.focus === "function") {
        feedbackPreviousFocus.focus({ preventScroll: true });
      }
    }

    const outcome = feedbackGroupOutcome;
    feedbackGroupOutcome = null;
    renderWriteToast(outcome);
  };

  const runUserWrite = (operation) => {
    if (typeof operation !== "function") {
      return Promise.reject(new TypeError("Une action d’écriture est requise."));
    }

    if (feedbackFinishFrame !== null) {
      cancelWriteFeedbackFrame(feedbackFinishFrame);
      feedbackFinishFrame = null;
    }
    if (activeFeedbackWrites === 0 && !feedbackGroupOutcome) showWriteOverlay();
    activeFeedbackWrites += 1;

    return Promise.resolve()
      .then(operation)
      .then((result) => {
        const next = getWriteOutcome(result, null);
        const priority = { isSuccess: 0, isLocal: 1, isWarning: 2, isError: 3 };
        if (!feedbackGroupOutcome || priority[next.type] > priority[feedbackGroupOutcome.type]) {
          feedbackGroupOutcome = next;
        }
        return result;
      }, (error) => {
        feedbackGroupOutcome = classifyWriteError(error);
        throw error;
      })
      .finally(() => {
        activeFeedbackWrites = Math.max(0, activeFeedbackWrites - 1);
        if (activeFeedbackWrites === 0 && feedbackFinishFrame === null) {
          feedbackFinishFrame = requestWriteFeedbackFrame(flushWriteFeedbackOutcome);
        }
      });
  };

  const requestQueuedPost = (action, payload = {}) => {
    if (LOCAL_V3_PREVIEW) return Promise.reject(new Error("Écriture V2 désactivée dans l’aperçu V3 local."));
    return runUserWrite(() => requestPost(action, payload, {
      queueIfUnavailable: true
    }));
  };

  const isUnknownPostActionError = (error, action) => {
    const message = String(error?.message || "");

    return (
      message.includes("Action POST inconnue") &&
      message.includes(action)
    );
  };

  const cloneWithoutKeys = (object, keys = []) => {
    const copy = {
      ...(object || {})
    };

    keys.forEach((key) => {
      delete copy[key];
    });

    return copy;
  };

  const getTransactionLines = (transaction) =>
    toArray(transaction?.lignes)
      .filter(Boolean)
      .filter((line) => typeof line === "object");

  const collectTransactionLines = (transactions = []) =>
    toArray(transactions)
      .flatMap(getTransactionLines)
      .filter((line) => String(line.ligne_id || "").trim());

  const getBundleLines = (payload = {}) =>
    [
      ...getTransactionLines(payload.transaction || {}),
      ...toArray(payload.lignes),
      ...toArray(payload.lines),
      ...toArray(payload.ventes_lignes),
      ...toArray(payload.ventesLignes)
    ].filter((line) => line && typeof line === "object");

  const getBundleMouvementsStock = (payload = {}) =>
    [
      ...toArray(payload.mouvements_stock),
      ...toArray(payload.mouvementsStock),
      ...toArray(payload.stock_movements),
      ...toArray(payload.stockMovements),
      ...toArray(payload.movements)
    ].filter((movement) => movement && typeof movement === "object");

  const buildVenteLigneOperations = (lines = []) =>
    toArray(lines)
      .filter((line) => String(line.ligne_id || "").trim())
      .map((line) => buildConfiguredUpsertOperation("ventesLignes", line));

  const buildMouvementStockOperations = (movements = []) =>
    toArray(movements)
      .filter((movement) => String(movement.mouvement_stock_id || "").trim())
      .map((movement) => buildConfiguredUpsertOperation("mouvementsStock", movement));

  const getSavedLinesCount = (result) => {
    if (!result || typeof result !== "object") return 0;

    return Number(
      result.lignes_count ??
      result.lines_count ??
      result.ventes_lignes_count ??
      result.ventesLignes_count ??
      (
        Array.isArray(result.lignes)
          ? result.lignes.length
          : 0
      )
    ) || 0;
  };

  const getSavedMouvementsStockCount = (result) => {
    if (!result || typeof result !== "object") return 0;

    return Number(
      result.mouvements_stock_count ??
      result.mouvementsStock_count ??
      (
        Array.isArray(result.mouvements_stock)
          ? result.mouvements_stock.length
          : 0
      )
    ) || 0;
  };

  const ensureVentesLignes = async (lines = []) => {
    const operations = buildVenteLigneOperations(lines);

    if (operations.length === 0) {
      return {
        ok: true,
        skipped: true,
        lignes_count: 0
      };
    }

    return requestQueuedPost("batchUpsert", {
      operations
    });
  };

  const ensureMouvementsStock = async (movements = []) => {
    const operations = buildMouvementStockOperations(movements);

    if (operations.length === 0) {
      return {
        ok: true,
        skipped: true,
        mouvements_stock_count: 0
      };
    }

    return requestQueuedPost("batchUpsert", {
      operations
    });
  };

  const buildHomeDataParams = (params = {}) => {
    const context = LOCAL_V3_PREVIEW ? {} : readJson(STORAGE_KEYS.preparationContext, {});
    const urlSelected = LOCAL_V3_PREVIEW ? {} : getSelectedContextFromUrl();
    const ignoreLegacyContext = LOCAL_V3_PREVIEW || params.ignore_legacy_context === true || params.work_context === true;

    const userId = getCurrentUserIdFromRuntime(params);

    const selectedId = ignoreLegacyContext ? "" : (
      params.selected_id ||
      params.selectedId ||
      params.item_id ||
      params.itemId ||
      params.event ||
      params.event_id ||
      params.evenement_id ||
      params.mission_vente_id ||
      params.inscription_id ||
      urlSelected.selected_id ||
      ""
    );

    const selectedType = ignoreLegacyContext ? "" : (
      params.selected_type ||
      params.selectedType ||
      params.item_type ||
      params.itemType ||
      urlSelected.selected_type ||
      (params.inscription_id ? "inscription" : "") ||
      inferSelectedTypeFromId(selectedId));

    const activeStockMissionId =
      params.activeStockMissionId ||
      params.stockMissionId ||
      params.stock_mission_id ||
      (ignoreLegacyContext ? "" : (
      getUrlParam("stock_mission_id") ||
      getUrlParam("mission_stock_id") ||
      safeLocalGet(STORAGE_KEYS.activeStockMissionId) ||
      context.stock_mission_id ||
      context.mission_stock_id ||
      context.mission_id ||
      safeLocalGet(STORAGE_KEYS.activeMissionId))) ||
      "";

    const activeJourneeId =
      params.activeJourneeId ||
      params.journeeId ||
      params.journee_id ||
      params.selected_day_id ||
      (ignoreLegacyContext ? "" : (
      getUrlParam("journee_id") ||
      safeLocalGet(STORAGE_KEYS.activeJourneeId) ||
      context.journee_id)) ||
      "";

    return {
      today: params.today || getTodayIso(),

      user_id: userId,
      current_user_id: userId,

      selected_type: selectedType,
      selected_id: selectedId,

      activeStockMissionId,
      stockMissionId: activeStockMissionId,
      stock_mission_id: activeStockMissionId,

      activeJourneeId,
      journeeId: activeJourneeId,
      journee_id: activeJourneeId,
      selected_day_id: activeJourneeId,
      work_context: ignoreLegacyContext,
      ignore_legacy_context: ignoreLegacyContext,
      manual_day_selection: params.manual_day_selection === true ||
        ["true", "1", "oui"].includes(String(params.manual_day_selection || "").trim().toLowerCase()),
      preferred_day_selection: params.preferred_day_selection === true ||
        ["true", "1", "oui"].includes(String(params.preferred_day_selection || "").trim().toLowerCase())
    };
  };

  const getHomeData = (params = {}, options = {}) => {
    if (options.backend === "v3" || params.backend === "v3") {
      const context = buildHomeDataParams(params);
      return requestV3ReadData("/api/v3/home-data", "getHomeData", {
        selected_type: context.selected_type,
        selected_id: context.selected_id,
        selected_day_id: context.selected_day_id,
        stock_mission_id: context.stock_mission_id,
        work_context: context.work_context,
        manual_day_selection: context.manual_day_selection,
        preferred_day_selection: context.preferred_day_selection
      }, options);
    }
    return requestGet("getHomeData", buildHomeDataParams(params), {
      flushBeforeRead: false
    });
  };

  const getVenteRapideData = async (params = {}, options = {}) => {
    if (options.backend === "v3" || params.backend === "v3") {
      return requestQuickSaleDataV3(params, options);
    }
    const result = await requestGet(
      "getCoreData",
      {
        ...params,
        tables: normalizeCoreTablesParam(["catalogue", "offresVente"])
      },
      {
        flushBeforeRead: params.flushBeforeRead === true,
        timeoutMs: params.timeoutMs || 15000
      }
    );

    return {
      api_mode: "getVenteRapideData",
      generated_at: result.generated_at || nowIso(),
      duration_ms: result.duration_ms || 0,
      catalogue: getCoreArrayFromResult(result, "catalogue"),
      offresVente: getCoreArrayFromResult(result, "offresVente"),
      raw: result
    };
  };

  const getRecettesData = (view = "dashboard", params = {}) => {
    const safeView =
      typeof view === "object"
        ? resolveRecettesView(view.view || view.mode || "dashboard")
        : resolveRecettesView(view);

    const extraParams =
      typeof view === "object"
        ? {
            ...view,
            ...params
          }
        : {
            ...params
          };

    return requestGet(
      "getRecettesData",
      {
        ...extraParams,
        view: safeView
      },
      {
        flushBeforeRead: extraParams.flushBeforeRead !== false,
        timeoutMs: extraParams.timeoutMs || 15000
      }
    );
  };

  const getRecettesDashboardData = (params = {}) =>
    getRecettesData("dashboard", params);

  const getRecettesHistoriqueData = (params = {}) =>
    getRecettesData("historique", params);

  const getRecettesProductionData = (params = {}) =>
    getRecettesData("production", params);

  const getRecettesMatieresData = (params = {}) =>
    getRecettesData("matieres", params);

  const saveInscriptionEvenement = (inscription) =>
    requestQueuedPost("upsertInscriptionEvenement", {
      inscription
    });

  const cancelInscriptionEvenement = (inscriptionId) =>
    requestQueuedPost("cancelInscriptionEvenement", {
      inscription_id: inscriptionId
    });

  const saveInscriptionEventBundle = (bundle = {}, options = {}) => options.backend === "v3"
    ? saveInscriptionEventBundleV3(bundle, options)
    : requestQueuedPost("saveInscriptionEventBundle", {
      inscription: bundle.inscription,
      event: bundle.event,
      mission: bundle.mission,
      journees: bundle.journees
    });

  const saveMission = (mission) =>
    requestQueuedPost("upsertMission", {
      mission
    });

  const saveMissionStock = (mission) =>
    requestQueuedPost("upsertMissionStock", {
      mission
    });

  const saveMissionStockBundle = ({ mission, mission_stock, journees }) =>
    requestQueuedPost("saveMissionStockBundle", {
      mission,
      mission_stock,
      journees
    });

  const saveJournee = (journee) =>
    requestQueuedPost("upsertJournee", {
      journee
    });

  const saveMouvementStock = (mouvement) =>
    requestQueuedPost("upsertMouvementStock", {
      mouvement
    });

  const saveStockPreparation = (preparation) => {
    const hasLines =
      Array.isArray(preparation?.lignes) && preparation.lignes.length > 0;

    if (hasLines) {
      return requestQueuedPost("saveStockPreparation", {
        preparation
      });
    }

    return requestQueuedPost("upsertStockPreparation", {
      preparation
    });
  };

  const saveStockPreparationLine = (line) =>
    requestQueuedPost("upsertStockPreparationLine", {
      line
    });

  const saveStockPreparationWithLines = (preparation) =>
    requestQueuedPost("saveStockPreparation", {
      preparation
    });

  const saveTransaction = async (transaction) => {
    const lines = getTransactionLines(transaction);
    const transactionPayload = cloneWithoutKeys(transaction, ["lignes"]);

    const result = await requestQueuedPost("saveTransaction", {
      transaction: {
        ...transactionPayload,
        lignes: lines
      }
    });

    if (lines.length === 0) {
      return result;
    }

    if (result?.queued) {
      return {
        transaction: result,
        queued: true,
        lignes_count: lines.length
      };
    }

    const savedLinesCount = getSavedLinesCount(result);

    if (savedLinesCount > 0) {
      return {
        ...(result && typeof result === "object" ? result : { result }),
        lignes_count: savedLinesCount
      };
    }

    const linesResult = await ensureVentesLignes(lines);

    return {
      transaction: result,
      ventes_lignes_guarantee: linesResult,
      lignes_count: lines.length
    };
  };

  const saveVenteRapideBundleFallback = async (payload = {}) => {
    const movements = getBundleMouvementsStock(payload);
    const results = {
      fallback: true,
      transaction: null,
      mouvements_stock: null,
      journee: null,
      mission_stock: null,
      cloture: null
    };

    if (payload.transaction) {
      results.transaction = await saveTransaction(payload.transaction);
    }

    if (movements.length > 0) {
      results.mouvements_stock = await ensureMouvementsStock(movements);
    }

    if (payload.journee) {
      results.journee = await saveJournee(payload.journee);
    }

    if (payload.mission_stock || payload.missionStock) {
      results.mission_stock = await saveMissionStock(
        payload.mission_stock || payload.missionStock
      );
    }

    if (payload.cloture) {
      results.cloture = await saveCloture(payload.cloture);
    }

    results.lignes_count = getBundleLines(payload).length;
    results.ventes_lignes_count = results.lignes_count;
    results.mouvements_stock_count = movements.length;
    results.mouvementsStock_count = movements.length;

    return results;
  };

  const saveVenteRapideBundle = async (payload = {}) => {
    const lines = getBundleLines(payload);
    const movements = getBundleMouvementsStock(payload);

    try {
      const result = await requestQueuedPost("saveVenteRapideBundle", payload);

      if (result?.queued) {
        return {
          ...(result && typeof result === "object" ? result : { result }),
          lignes_count: lines.length,
          ventes_lignes_count: lines.length,
          mouvements_stock_count: movements.length,
          mouvementsStock_count: movements.length,
          single_action: true
        };
      }

      const savedLinesCount = getSavedLinesCount(result);
      const savedMovementsCount = getSavedMouvementsStockCount(result);
      const acknowledgedTransactionId = String(
        result?.transaction_id || result?.transaction?.transaction_id || ""
      ).trim();

      return {
        ...(result && typeof result === "object" ? result : { result }),
        lignes_count: savedLinesCount || lines.length,
        ventes_lignes_count: savedLinesCount || lines.length,
        mouvements_stock_count: savedMovementsCount || movements.length,
        mouvementsStock_count: savedMovementsCount || movements.length,
        remote_transaction_id: acknowledgedTransactionId,
        remote_lignes_count: savedLinesCount,
        remote_mouvements_stock_count: savedMovementsCount,
        remote_acknowledgement: true,
        single_action: true
      };
    } catch (error) {
      if (String(payload?.transaction?.mode_paiement || "").toUpperCase() === "MIXTE") throw error;
      if (isUnknownPostActionError(error, "saveVenteRapideBundle")) {
        console.warn(
          "saveVenteRapideBundle indisponible côté Apps Script, fallback détaillé utilisé.",
          error
        );

        prepareWriteFeedbackFallback();
        return saveVenteRapideBundleFallback(payload);
      }

      throw error;
    }
  };

  const saveVenteLigne = (line) =>
    requestQueuedPost("batchUpsert", {
      operations: [
        buildConfiguredUpsertOperation("ventesLignes", line)
      ]
    });

  const saveVentesLignes = (lines = []) =>
    ensureVentesLignes(lines);

  const saveFraisV3 = async (frais, options = {}) => {
    const config = window.LugdurumV3Config || {};
    if (config.environment !== "development") {
      throw new Error("La configuration API V3 de développement est absente ou invalide.");
    }
    let endpoint;
    try { endpoint = new URL(String(config.apiBaseUrl || "")); }
    catch { throw new Error("URL de l'API V3 de développement invalide."); }
    if (endpoint.protocol !== "https:" ||
        endpoint.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        !["", "/"].includes(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("L'API V3 doit utiliser une origine Workers HTTPS de développement.");
    }
    if (!frais || typeof frais !== "object" || Array.isArray(frais)) {
      throw new TypeError("Un frais doit être un objet.");
    }
    const storageApi = window.LugdurumStorageV3;
    if (!storageApi || typeof storageApi.create !== "function") {
      throw new Error("IndexedDB V3 indisponible : LugdurumStorageV3 doit être chargé.");
    }
    const storage = options.storage || storageApi.create(options.storageOptions || {});
    if (typeof storage.persistEntityOperation !== "function") {
      throw new Error("Le stockage V3 ne sait pas enregistrer les opérations métier atomiquement.");
    }
    const uuid = window.crypto?.randomUUID?.() || `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const fee = { ...frais };
    if (!String(fee.frais_id || "").trim()) fee.frais_id = `FR_${uuid}`;
    const amount = fee.montant_ttc ?? fee.montant;
    if (amount !== undefined && amount !== null) {
      fee.montant_ttc = amount;
      if (fee.montant === undefined || fee.montant === null) fee.montant = amount;
    }
    const now = new Date().toISOString();
    fee.created_at = fee.created_at || now;
    fee.updated_at = now;
    const expectedRevision = Number(options.expected_revision ?? fee._server_revision ?? 0);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw new TypeError("Révision serveur du frais invalide.");
    }
    const payload = { frais: fee, expected_revision: expectedRevision };
    const operation = {
      operation_id: String(options.operation_id || `fee:${uuid}`),
      type: "fee.upsert",
      payload,
      user_id: "",
      created_at: new Date().toISOString(),
      next_attempt_at: new Date().toISOString()
    };
    const local = await storage.persistEntityOperation("frais", fee, operation);
    if (!local.saved) return { ...local, frais: fee, sync: null };

    const auth = window.LugdurumV3Auth;
    const syncApi = window.LugdurumSyncV3;
    if (!auth || typeof auth.getAccessToken !== "function" || !syncApi || typeof syncApi.create !== "function") {
      return { ...local, frais: fee, sync: { ok: false, blocked: "authentication_required" } };
    }
    const sync = syncApi.create({
      baseUrl: endpoint.origin,
      storage,
      getAccessToken: () => auth.getAccessToken()
    });
    const syncResult = await sync.syncOnce({ limit: 1 });
    return { ...local, frais: fee, sync: syncResult };
  };

  const saveFrais = (frais, options = {}) => options.backend === "v3"
    ? saveFraisV3(frais, options)
    : requestQueuedPost("upsertFrais", { frais });

  const saveClotureBundleV3 = async (bundle, options = {}) => {
    const config = window.LugdurumV3Config || {};
    if (config.environment !== "development") {
      throw new Error("La configuration API V3 de développement est absente ou invalide.");
    }
    let endpoint;
    try { endpoint = new URL(String(config.apiBaseUrl || "")); }
    catch { throw new Error("URL de l'API V3 de développement invalide."); }
    if (endpoint.protocol !== "https:" ||
        endpoint.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        !["", "/"].includes(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("L'API V3 doit utiliser une origine Workers HTTPS de développement.");
    }
    const closure = bundle?.closure || bundle?.cloture || bundle;
    if (!closure || typeof closure !== "object" || Array.isArray(closure)) {
      throw new TypeError("Une clôture V3 complète est requise.");
    }
    const movements = Array.isArray(bundle.movements) ? bundle.movements : [];
    const patch = bundle.patch || {};
    const journee = bundle.journee || patch.updatedJournee || null;
    const missionStock = bundle.mission_stock || bundle.missionStock || patch.updatedMission || null;
    const suppliedRevisions = options.expected_revisions || {};
    const movementRevisions = { ...(suppliedRevisions.movements || {}) };
    for (const movement of movements) {
      if (movement?.mouvement_stock_id && movementRevisions[movement.mouvement_stock_id] === undefined && movement._server_revision !== undefined) {
        movementRevisions[movement.mouvement_stock_id] = Number(movement._server_revision);
      }
    }
    const expectedRevisions = {
      closure: Number(suppliedRevisions.closure ?? closure._server_revision ?? 0),
      journee: journee ? Number(suppliedRevisions.journee ?? journee._server_revision ?? 0) : null,
      mission_stock: missionStock ? Number(suppliedRevisions.mission_stock ?? missionStock._server_revision ?? 0) : null,
      movements: movementRevisions
    };
    const payload = { cloture: closure, movements, journee, mission_stock: missionStock, expected_revisions: expectedRevisions };
    const storageApi = window.LugdurumStorageV3;
    if (!storageApi || typeof storageApi.create !== "function") {
      throw new Error("IndexedDB V3 indisponible : LugdurumStorageV3 doit être chargé.");
    }
    const storage = options.storage || storageApi.create(options.storageOptions || {});
    if (typeof storage.persistClosureBundle !== "function") {
      throw new Error("Le stockage V3 ne sait pas enregistrer un lot de clôture atomiquement.");
    }
    const uuid = window.crypto?.randomUUID?.() || `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const operation = {
      operation_id: String(options.operation_id || `closure:${uuid}`),
      type: "closure.save",
      payload,
      user_id: "",
      created_at: new Date().toISOString(),
      next_attempt_at: new Date().toISOString()
    };
    const local = await storage.persistClosureBundle(payload, operation);
    if (!local.saved) return { ...local, cloture: closure, movements, sync: null };

    const auth = window.LugdurumV3Auth;
    const syncApi = window.LugdurumSyncV3;
    if (!auth || typeof auth.getAccessToken !== "function" || !syncApi || typeof syncApi.create !== "function") {
      return { ...local, cloture: closure, movements, sync: { ok: false, blocked: "authentication_required" } };
    }
    const sync = syncApi.create({
      baseUrl: endpoint.origin,
      storage,
      getAccessToken: () => auth.getAccessToken()
    });
    const syncResult = await sync.syncOnce({ limit: 1 });
    return { ...local, cloture: closure, movements, sync: syncResult };
  };

  const saveCloture = (cloture, options = {}) => options.backend === "v3"
    ? saveClotureBundleV3(cloture, options)
    : requestQueuedPost("saveCloture", { cloture });

  const saveStockPreparationBundleV3 = async (bundle, options = {}) => {
    const config = window.LugdurumV3Config || {};
    if (config.environment !== "development") {
      throw new Error("La configuration API V3 de développement est absente ou invalide.");
    }
    let endpoint;
    try { endpoint = new URL(String(config.apiBaseUrl || "")); }
    catch { throw new Error("URL de l'API V3 de développement invalide."); }
    if (endpoint.protocol !== "https:" ||
        endpoint.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        !["", "/"].includes(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("L'API V3 doit utiliser une origine Workers HTTPS de développement.");
    }
    const missionStock = bundle?.mission_stock || bundle?.missionStock || bundle?.mission;
    if (!missionStock || typeof missionStock !== "object" || Array.isArray(missionStock) || !missionStock.mission_id) {
      throw new TypeError("Une mission de stock complète est requise pour la préparation V3.");
    }
    const movements = Array.isArray(bundle.mouvements) ? bundle.mouvements :
      Array.isArray(bundle.movements) ? bundle.movements : [];
    const days = Array.isArray(bundle.journees) ? bundle.journees :
      Array.isArray(bundle.days) ? bundle.days : [];
    const supplied = options.expected_revisions || bundle.expected_revisions || {};
    const movementRevisions = { ...(supplied.movements || {}) };
    const dayRevisions = { ...(supplied.days || {}) };
    for (const movement of movements) {
      if (movement?.mouvement_stock_id && movementRevisions[movement.mouvement_stock_id] === undefined && movement._server_revision !== undefined) {
        movementRevisions[movement.mouvement_stock_id] = Number(movement._server_revision);
      }
    }
    for (const day of days) {
      if (day?.journee_id && dayRevisions[day.journee_id] === undefined && day._server_revision !== undefined) {
        dayRevisions[day.journee_id] = Number(day._server_revision);
      }
    }
    const expectedRevisions = {
      mission_stock: Number(supplied.mission_stock ?? missionStock._server_revision ?? 0),
      days: dayRevisions,
      movements: movementRevisions
    };
    if (!Number.isSafeInteger(expectedRevisions.mission_stock) || expectedRevisions.mission_stock < 1 ||
        Object.values(dayRevisions).some((revision) => !Number.isSafeInteger(Number(revision)) || Number(revision) < 0) ||
        Object.values(movementRevisions).some((revision) => !Number.isSafeInteger(Number(revision)) || Number(revision) < 0)) {
      throw new TypeError("Révisions serveur invalides pour la préparation V3.");
    }
    const payload = { mission_stock: missionStock, journees: days, mouvements: movements, expected_revisions: expectedRevisions };
    const storageApi = window.LugdurumStorageV3;
    if (!storageApi || typeof storageApi.create !== "function") {
      throw new Error("IndexedDB V3 indisponible : LugdurumStorageV3 doit être chargé.");
    }
    const storage = options.storage || storageApi.create(options.storageOptions || {});
    if (typeof storage.persistStockPreparationBundle !== "function") {
      throw new Error("Le stockage V3 ne sait pas enregistrer atomiquement une préparation de stock.");
    }
    const uuid = window.crypto?.randomUUID?.() || `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const operation = {
      operation_id: String(options.operation_id || `stock-prep:${uuid}`),
      type: "stock-preparation.save",
      payload,
      user_id: "",
      created_at: new Date().toISOString(),
      next_attempt_at: new Date().toISOString()
    };
    const local = await storage.persistStockPreparationBundle(payload, operation);
    if (!local.saved) return { ...local, mission_stock: missionStock, journees: days, mouvements: movements, sync: null };

    const auth = window.LugdurumV3Auth;
    const syncApi = window.LugdurumSyncV3;
    if (!auth || typeof auth.getAccessToken !== "function" || !syncApi || typeof syncApi.create !== "function") {
      return { ...local, mission_stock: missionStock, journees: days, mouvements: movements,
        sync: { ok: false, blocked: "authentication_required" } };
    }
    const sync = syncApi.create({ baseUrl: endpoint.origin, storage, getAccessToken: () => auth.getAccessToken() });
    const syncResult = await sync.syncOnce({ limit: 1 });
    return { ...local, mission_stock: missionStock, journees: days, mouvements: movements, sync: syncResult };
  };

  const saveInscriptionEventBundleV3 = async (bundle, options = {}) => {
    const config = window.LugdurumV3Config || {};
    if (config.environment !== "development") {
      throw new Error("La configuration API V3 de développement est absente ou invalide.");
    }
    let endpoint;
    try { endpoint = new URL(String(config.apiBaseUrl || "")); }
    catch { throw new Error("URL de l'API V3 de développement invalide."); }
    if (endpoint.protocol !== "https:" ||
        endpoint.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        !["", "/"].includes(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("L'API V3 doit utiliser une origine Workers HTTPS de développement.");
    }
    const inscription = bundle?.inscription;
    const event = bundle?.event || bundle?.mission || null;
    const days = Array.isArray(bundle?.journees) ? bundle.journees : [];
    if (!inscription || typeof inscription !== "object" || Array.isArray(inscription)) {
      throw new TypeError("Une inscription complète est requise pour le plan évènement V3.");
    }
    const supplied = options.expected_revisions || bundle.expected_revisions || {};
    const expectedRevisions = {
      inscription: Number(supplied.inscription ?? inscription._server_revision ?? 0),
      mission: event ? Number(supplied.mission ?? event._server_revision ?? 0) : null,
      days: { ...(supplied.days || {}) }
    };
    for (const day of days) {
      if (day?.journee_id && expectedRevisions.days[day.journee_id] === undefined && day._server_revision !== undefined) {
        expectedRevisions.days[day.journee_id] = Number(day._server_revision);
      }
    }
    if (!Number.isSafeInteger(expectedRevisions.inscription) || expectedRevisions.inscription < 0 ||
        (event && (!Number.isSafeInteger(expectedRevisions.mission) || expectedRevisions.mission < 0)) ||
        Object.values(expectedRevisions.days).some((revision) => !Number.isSafeInteger(Number(revision)) || Number(revision) < 0)) {
      throw new TypeError("Révisions serveur invalides pour le plan évènement V3.");
    }
    const payload = { inscription: { ...inscription }, event: event ? { ...event } : null,
      journees: days.map((day) => ({ ...day })), expected_revisions: expectedRevisions };
    const storageApi = window.LugdurumStorageV3;
    if (!storageApi || typeof storageApi.create !== "function") {
      throw new Error("IndexedDB V3 indisponible : LugdurumStorageV3 doit être chargé.");
    }
    const storage = options.storage || storageApi.create(options.storageOptions || {});
    if (typeof storage.persistEventPlanBundle !== "function") {
      throw new Error("Le stockage V3 ne sait pas enregistrer atomiquement le plan évènement.");
    }
    const uuid = window.crypto?.randomUUID?.() || `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const operation = {
      operation_id: String(options.operation_id || `event-plan:${uuid}`),
      type: "event-plan.save",
      payload,
      user_id: "",
      created_at: new Date().toISOString(),
      next_attempt_at: new Date().toISOString()
    };
    const local = await storage.persistEventPlanBundle(payload, operation);
    if (!local.saved) return { ...local, inscription, event, journees: days, sync: null };

    const auth = window.LugdurumV3Auth;
    const syncApi = window.LugdurumSyncV3;
    if (!auth || typeof auth.getAccessToken !== "function" || !syncApi || typeof syncApi.create !== "function") {
      return { ...local, inscription, event, journees: days, sync: { ok: false, blocked: "authentication_required" } };
    }
    const sync = syncApi.create({ baseUrl: endpoint.origin, storage, getAccessToken: () => auth.getAccessToken() });
    const syncResult = await sync.syncOnce({ limit: 1 });
    return { ...local, inscription, event, journees: days, sync: syncResult };
  };

  const saveJourneeHistoriqueBundleFallback = async ({
    mission,
    mission_stock,
    missionStock,
    journee,
    transactions,
    frais
  }) => {
    const safeTransactions = toArray(transactions);
    const safeFrais = toArray(frais);
    const allLines = collectTransactionLines(safeTransactions);

    const results = {
      fallback: true,
      mission: null,
      mission_stock: null,
      journee: null,
      transactions: [],
      ventes_lignes: null,
      frais: []
    };

    if (mission) {
      results.mission = await saveMission(mission);
    }

    if (mission_stock || missionStock) {
      results.mission_stock = await saveMissionStock(mission_stock || missionStock);
    }

    if (journee) {
      results.journee = await saveJournee(journee);
    }

    for (const transaction of safeTransactions) {
      results.transactions.push(await saveTransaction(transaction));
    }

    if (allLines.length > 0) {
      results.ventes_lignes = await ensureVentesLignes(allLines);
    }

    for (const fraisRow of safeFrais) {
      results.frais.push(await saveFrais(fraisRow));
    }

    results.transactions_count = results.transactions.length;
    results.lignes_count = allLines.length;
    results.frais_count = results.frais.length;

    return results;
  };

  const saveJourneeHistoriqueBundle = async ({
    mission,
    mission_stock,
    missionStock,
    journee,
    transactions,
    frais
  }) => {
    const safeTransactions = toArray(transactions);
    const allLines = collectTransactionLines(safeTransactions);

    const payload = {
      mission,
      mission_stock: mission_stock || missionStock,
      journee,
      transactions: safeTransactions,
      frais: toArray(frais)
    };

    try {
      const result = await requestQueuedPost("saveJourneeHistoriqueBundle", payload);

      if (result?.queued) {
        return {
          ...(result && typeof result === "object" ? result : { result }),
          lignes_count: allLines.length
        };
      }

      const savedLinesCount = getSavedLinesCount(result);

      if (allLines.length > 0 && savedLinesCount <= 0) {
        const linesResult = await ensureVentesLignes(allLines);

        return {
          ...(result && typeof result === "object" ? result : { result }),
          ventes_lignes_guarantee: linesResult,
          lignes_count: allLines.length
        };
      }

      return {
        ...(result && typeof result === "object" ? result : { result }),
        lignes_count: savedLinesCount || allLines.length
      };
    } catch (error) {
      if (isUnknownPostActionError(error, "saveJourneeHistoriqueBundle")) {
        console.warn(
          "saveJourneeHistoriqueBundle indisponible côté Apps Script, fallback détaillé utilisé.",
          error
        );

        prepareWriteFeedbackFallback();
        return saveJourneeHistoriqueBundleFallback(payload);
      }

      throw error;
    }
  };

  const batchUpsert = (operations) =>
    requestQueuedPost("batchUpsert", {
      operations
    });

  const getCoreTable = async (tableName, options = {}) => {
    const key = resolveCoreTableKey(tableName);

    if (!key) return [];

    const result = await requestGet(
      "getCoreData",
      {
        tables: [key]
      },
      options
    );

    return getCoreArrayFromResult(result, key);
  };

  const list = (tableName) =>
    getCoreTable(tableName);

  const upsert = (tableName, row) =>
    requestQueuedPost("batchUpsert", {
      operations: [
        buildGenericUpsertOperation(tableName, row)
      ]
    });

  const getClients = () =>
    getCoreTable("clients");

  const getCommandesPro = () =>
    getCoreTable("commandesPro");

  const getCommandesLignes = () =>
    getCoreTable("commandesLignes");

  const getCommandesProLignes = () =>
    getCommandesLignes();

  const getDocuments = () =>
    getCoreTable("documents");

  const getReferentiels = () =>
    getCoreTable("referentiels");

  const getReferentiel = () =>
    getReferentiels();

  const saveClient = (client) =>
    requestQueuedPost("batchUpsert", {
      operations: [
        buildConfiguredUpsertOperation("clients", client)
      ]
    });

  const saveCommandePro = (commande) =>
    requestQueuedPost("batchUpsert", {
      operations: [
        buildConfiguredUpsertOperation("commandesPro", commande)
      ]
    });

  const saveCommandeLigne = (ligne) =>
    requestQueuedPost("batchUpsert", {
      operations: [
        buildConfiguredUpsertOperation("commandesLignes", ligne)
      ]
    });

  const saveCommandeProLigne = (ligne) =>
    saveCommandeLigne(ligne);

  const saveCommandeLignes = (lignes = []) =>
    requestQueuedPost("batchUpsert", {
      operations: toArray(lignes).map((ligne) =>
        buildConfiguredUpsertOperation("commandesLignes", ligne)
      )
    });

  const saveCommandeProLignes = (lignes = []) =>
    saveCommandeLignes(lignes);

  const saveDocument = (documentRow) =>
    requestQueuedPost("batchUpsert", {
      operations: [
        buildConfiguredUpsertOperation("documents", documentRow)
      ]
    });

  const saveReferentiel = (referentiel) =>
    requestQueuedPost("batchUpsert", {
      operations: [
        buildConfiguredUpsertOperation("referentiels", referentiel)
      ]
    });

  const getRecettes = () =>
    getCoreTable("recettes");

  const getRecettesIngredients = () =>
    getCoreTable("recettesIngredients");

  const getIngredients = () =>
    getCoreTable("ingredients");

  const getCuvees = () =>
    getCoreTable("cuvees");

  const getCuveesIngredientsReels = () =>
    getCoreTable("cuveesIngredientsReels");

  const getMatieresPremieres = () =>
    getCoreTable("matieresPremieres");

  const getMatieresLots = () =>
    getCoreTable("matieresLots");

  const getCuveesMatieresConsommees = () =>
    getCoreTable("cuveesMatieresConsommees");

  const getMouvementsMatieres = () =>
    getCoreTable("mouvementsMatieres");

  const saveRecette = (recette) =>
    requestQueuedPost("upsertRecette", {
      recette
    });

  const saveRecetteIngredient = (recetteIngredient) =>
    requestQueuedPost("upsertRecetteIngredient", {
      recette_ingredient: recetteIngredient
    });

  const saveRecetteIngredients = (rows = []) =>
    requestQueuedPost("batchUpsert", {
      operations: toArray(rows).map((row) =>
        buildConfiguredUpsertOperation("recettesIngredients", row)
      )
    });

  const saveIngredient = (ingredient) =>
    requestQueuedPost("upsertIngredient", {
      ingredient
    });

  const saveCuvee = (cuvee) =>
    requestQueuedPost("upsertCuvee", {
      cuvee
    });

  const saveCuveeIngredientReel = (cuveeIngredientReel) =>
    requestQueuedPost("upsertCuveeIngredientReel", {
      cuvee_ingredient_reel: cuveeIngredientReel
    });

  const saveCuveeIngredientsReels = (rows = []) =>
    requestQueuedPost("batchUpsert", {
      operations: toArray(rows).map((row) =>
        buildConfiguredUpsertOperation("cuveesIngredientsReels", row)
      )
    });

  const saveMatierePremiere = (matiere) =>
    requestQueuedPost("upsertMatierePremiere", {
      matiere
    });

  const saveMatiereLot = (lot) =>
    requestQueuedPost("upsertMatiereLot", {
      lot
    });

  const saveCuveeMatiereConsommee = (conso) =>
    requestQueuedPost("upsertCuveeMatiereConsommee", {
      conso
    });

  const saveCuveesMatieresConsommees = (rows = []) =>
    requestQueuedPost("batchUpsert", {
      operations: toArray(rows).map((row) =>
        buildConfiguredUpsertOperation("cuveesMatieresConsommees", row)
      )
    });

  const saveMouvementMatiere = (mouvement) =>
    requestQueuedPost("upsertMouvementMatiere", {
      mouvement
    });

  const saveMouvementsMatieres = (rows = []) =>
    requestQueuedPost("batchUpsert", {
      operations: toArray(rows).map((row) =>
        buildConfiguredUpsertOperation("mouvementsMatieres", row)
      )
    });

  const saveCuveeProductionBundleFallback = async (payload = {}) => {
    const cuvee =
      payload.cuvee ||
      payload["cuvée"] ||
      payload.batch ||
      null;

    const ingredientsReels =
      toArray(payload.ingredients_reels).length
        ? toArray(payload.ingredients_reels)
        : toArray(payload.cuvees_ingredients_reels).length
          ? toArray(payload.cuvees_ingredients_reels)
          : toArray(payload.ingredients);

    const matieresConsommees =
      toArray(payload.matieres_consommees).length
        ? toArray(payload.matieres_consommees)
        : toArray(payload.cuvees_matieres_consommees).length
          ? toArray(payload.cuvees_matieres_consommees)
          : toArray(payload.consommations);

    const mouvementsMatieres =
      toArray(payload.mouvements_matieres).length
        ? toArray(payload.mouvements_matieres)
        : toArray(payload.mouvements);

    const matieresLots =
      toArray(payload.matieres_lots).length
        ? toArray(payload.matieres_lots)
        : toArray(payload.lots);

    const results = {
      fallback: true,
      cuvee: null,
      ingredients_reels: [],
      matieres_consommees: [],
      mouvements_matieres: [],
      matieres_lots: [],
      ingredients_reels_count: 0,
      matieres_consommees_count: 0,
      mouvements_matieres_count: 0,
      matieres_lots_count: 0
    };

    if (cuvee) {
      results.cuvee = await saveCuvee(cuvee);
    }

    if (ingredientsReels.length > 0) {
      results.ingredients_reels = await saveCuveeIngredientsReels(ingredientsReels);
      results.ingredients_reels_count = ingredientsReels.length;
    }

    if (matieresConsommees.length > 0) {
      results.matieres_consommees = await saveCuveesMatieresConsommees(matieresConsommees);
      results.matieres_consommees_count = matieresConsommees.length;
    }

    if (mouvementsMatieres.length > 0) {
      results.mouvements_matieres = await saveMouvementsMatieres(mouvementsMatieres);
      results.mouvements_matieres_count = mouvementsMatieres.length;
    }

    if (matieresLots.length > 0) {
      results.matieres_lots = await requestQueuedPost("batchUpsert", {
        operations: matieresLots.map((lot) =>
          buildConfiguredUpsertOperation("matieresLots", lot)
        )
      });
      results.matieres_lots_count = matieresLots.length;
    }

    return results;
  };

  const saveCuveeProductionBundle = async (payload = {}) => {
    try {
      return await requestQueuedPost("saveCuveeProductionBundle", payload);
    } catch (error) {
      if (
        isUnknownPostActionError(error, "saveCuveeProductionBundle") ||
        isUnknownPostActionError(error, "saveRecetteProductionBundle") ||
        isUnknownPostActionError(error, "saveCuveeBundle")
      ) {
        console.warn(
          "saveCuveeProductionBundle indisponible côté Apps Script, fallback détaillé utilisé.",
          error
        );

        prepareWriteFeedbackFallback();
        return saveCuveeProductionBundleFallback(payload);
      }

      throw error;
    }
  };

  const saveRecetteProductionBundle = saveCuveeProductionBundle;
  const saveCuveeBundle = saveCuveeProductionBundle;

  const post = (action, payload = {}) =>
    requestQueuedPost(action, payload);

  const request = (action, payload = {}) =>
    requestQueuedPost(action, payload);

  const call = (action, payload = {}) =>
    requestQueuedPost(action, payload);

  const queueAction = (action, payload = {}) =>
    requestQueuedPost(action, payload);

  const enqueueAction = (action, payload = {}) =>
    requestQueuedPost(action, payload);

  window.LugdurumDataState = {
    set: setDataState,
    get: getDataState
  };

  window.LugdurumAPI = {
    supportsMixedPayment,
    buildAddressParts,
    buildWazeUrl,

    ping() {
      return requestGet("ping", {}, { flushBeforeRead: false });
    },

    postPing() {
      return requestPost("ping");
    },

    getSpreadsheetInfo() {
      return requestGet("getSpreadsheetInfo", {}, { flushBeforeRead: false });
    },

    post,
    postImmediate(action, payload = {}) {
      return requestPost(action, payload, { queueIfUnavailable: false });
    },
    request,
    call,
    runUserWrite,
    showWriteResult(result) {
      renderWriteToast(getWriteOutcome(result, null));
      return result;
    },
    queueAction,
    enqueueAction,

    list,
    upsert,

    setCurrentUserId,
    getCurrentUserId: () => getCurrentUserIdFromRuntime(),

    getHomeData,
    getCollectiveGoal(params = {}, options = {}) {
      if (options.backend === "v3" || params.backend === "v3") {
        return requestV3ReadData("/api/v3/collective-goal", "getCollectiveGoal", {
          goal_id: params.goal_id || params.goalId || ""
        }, options);
      }
      return requestGet(
        "getCollectiveGoal",
        { goal_id: params.goal_id || "" },
        { ...options, flushBeforeRead: false, schedulePendingFlush: false, timeoutMs: options.timeoutMs || 10000 }
      );
    },
    getCollectiveGoalSellerDetails(params = {}, options = {}) {
      if (options.backend === "v3" || params.backend === "v3") {
        return requestV3ReadData("/api/v3/collective-goal/seller-details", "getCollectiveGoalSellerDetails", {
          goal_id: params.goal_id || params.goalId || "",
          seller_id: params.seller_id || params.sellerId || ""
        }, options);
      }
      return requestGet(
        "getCollectiveGoalSellerDetails",
        {
          goal_id: params.goal_id || "",
          seller_id: params.seller_id || ""
        },
        { ...options, flushBeforeRead: false, schedulePendingFlush: false, timeoutMs: options.timeoutMs || 15000 }
      );
    },
    getWixSalesSummary(params = {}, options = {}) {
      return requestV3ReadData("/api/v3/wix-sales/summary", "getWixSalesSummary", params, options);
    },
    getWixSalesOrders(params = {}, options = {}) {
      return requestV3ReadData("/api/v3/wix-sales/orders", "getWixSalesOrders", params, options);
    },
    getWixProductDetails(params = {}, options = {}) {
      return requestV3ReadData("/api/v3/wix-sales/product-details", "getWixProductDetails", params, options);
    },
    getWixSyncDiagnostics(options = {}) {
      return requestV3ReadData("/api/v3/admin/wix/sync-status", "getWixSyncDiagnostics", {}, options);
    },
    getWixCsvImportStatus(importId, options = {}) {
      const session = window.LugdurumV3Auth?.getSession?.();
      const id = String(importId || "").trim();
      if (!session || session.offline || session.user?.role !== "admin" || !/^WIXCSV_[a-f0-9]{64}$/.test(id)) {
        return Promise.reject(new Error("Session administrateur en ligne ou identifiant d’import invalide."));
      }
      return requestV3ReadData("/api/v3/admin/wix/import-status", "getWixCsvImportStatus", { import_id: id }, {
        ...options, allowNotFound: true
      });
    },
    importWixCsvBatch(payload, options = {}) {
      return postV3WixCsvImportBatch(payload, options);
    },
    getVenteRapideData,

    getRecettesData,
    getRecettesDashboardData,
    getRecettesHistoriqueData,
    getRecettesProductionData,
    getRecettesMatieresData,

    getCoreData(tables = [], options = {}) {
      if (options.backend === "v3") return requestCoreDataV3(tables, options);
      return requestGet(
        "getCoreData",
        {
          tables: normalizeCoreTablesParam(tables)
        },
        options
      );
    },

    getRecettesDataV3(view = "dashboard", options = {}) {
      return requestV3ReadData("/api/v3/recettes-data", "getRecettesData", { view }, options);
    },

    getCoreDataV3(tables = [], options = {}) {
      return requestCoreDataV3(tables, options);
    },

    getEventPlanDataV3(options = {}) {
      return getEventPlanDataV3(options);
    },

    // Lecture ciblée de la clôture, à utiliser en priorité après déploiement
    // de la version Apps Script correspondant à cette webapp.
    getClotureData(context = {}, options = {}) {
      const journee_id = context.journee_id || context.journeeId || "";
      const stock_mission_id = context.stock_mission_id || context.stockMissionId || "";
      if (options.backend === "v3" || context.backend === "v3") {
        return getClotureDataV3(journee_id, stock_mission_id, options);
      }
      return requestGet(
        "getClotureData",
        { journee_id, stock_mission_id },
        { flushBeforeRead: false, timeoutMs: 45000, ...options }
      );
    },

    getFraisData(context = {}, options = {}) {
      const stock_mission_id = context.stock_mission_id || context.stockMissionId || context.mission_id || "";
      if (options.backend === "v3" || context.backend === "v3") {
        return getFraisDataV3(stock_mission_id, options);
      }
      return Promise.all([this.getMissionsStock(), this.getJournees(), this.getFrais()]).then(([
        missionsStock, journees, frais
      ]) => ({
        ok: true,
        api_mode: "getFraisData",
        stock_mission_id,
        tables: { missionsStock, journees, frais },
        stockMission: missionsStock.find((row) => String(row.mission_id || "") === String(stock_mission_id)) || null,
        journees,
        frais
      }));
    },

    getCoreTable,

    getClients,
    getCommandesPro,
    getCommandesLignes,
    getCommandesProLignes,
    getDocuments,
    getReferentiels,
    getReferentiel,

    saveClient,
    saveCommandePro,
    saveCommandeLigne,
    saveCommandeProLigne,
    saveCommandeLignes,
    saveCommandeProLignes,
    saveDocument,
    saveReferentiel,

    getCatalogue() {
      return requestGet("getCatalogue");
    },

    getOffresVente() {
      return requestGet("getOffresVente");
    },

    getInscriptionsEvenements() {
      return requestGet("getInscriptionsEvenements");
    },

    getInscriptions() {
      return requestGet("getInscriptionsEvenements");
    },

    saveInscriptionEvenement,
    cancelInscriptionEvenement,
    saveInscriptionEventBundle,

    getMissions() {
      return requestGet("getMissions");
    },

    saveMission,

    getMissionsStock(options = {}) {
      return requestGet("getMissionsStock", {}, options.maintenance ? { ...options, flushBeforeRead: false } : options);
    },

    saveMissionStock,
    saveMissionStockBundle,

    getJournees(options = {}) {
      return requestGet("getJournees", {}, options.maintenance ? { ...options, flushBeforeRead: false } : options);
    },

    getJourneesVente() {
      return requestGet("getJournees");
    },

    saveJournee,

    getMouvementsStock() {
      return requestGet("getMouvementsStock");
    },

    saveMouvementStock,

    getStockPreparations() {
      return requestGet("getStockPreparations");
    },

    getStockPreparationLines() {
      return requestGet("getStockPreparationLines");
    },

    getStockPreparationLignes() {
      return requestGet("getStockPreparationLines");
    },

    saveStockPreparation,
    saveStockPreparationLine,
    saveStockPreparationWithLines,
    saveStockPreparationBundleV3,

    // Vérification SumUp : lecture serveur seule, jamais de clé API dans la PWA.
    verifySumupPayment({ foreignTxId, amount, currency = "EUR" } = {}) {
      return requestGet(
        "getSumupPaymentStatus",
        { foreign_tx_id: foreignTxId, amount, currency },
        { flushBeforeRead: false, timeoutMs: 10000 }
      );
    },

    getTransactions(options = {}) {
      return requestGet("getTransactions", {}, options.maintenance ? { ...options, flushBeforeRead: false } : options);
    },

    getVentesLignes(options = {}) {
      return requestGet("getVentesLignes", {}, options.maintenance ? { ...options, flushBeforeRead: false } : options);
    },

    saveTransaction,
    saveVenteRapideBundle,
    queueSumupSale,
    queueVerifiedSumupSale: queueSumupSale,
    saveVenteLigne,
    saveVentesLignes,

    getFrais() {
      return requestGet("getFrais");
    },

    saveFrais,
    saveFraisV3,
    saveClotureBundleV3,

    getClotures() {
      return requestGet("getClotures");
    },

    getCloturesJournees() {
      return requestGet("getCloturesJournees");
    },

    saveCloture,

    saveJourneeHistoriqueBundle,

    getRecettes,
    getRecettesIngredients,
    getIngredients,
    getCuvees,
    getCuveesIngredientsReels,
    getMatieresPremieres,
    getMatieresLots,
    getCuveesMatieresConsommees,
    getMouvementsMatieres,

    saveRecette,
    saveRecetteIngredient,
    saveRecetteIngredients,
    saveIngredient,
    saveCuvee,
    saveCuveeIngredientReel,
    saveCuveeIngredientsReels,
    saveMatierePremiere,
    saveMatiereLot,
    saveCuveeMatiereConsommee,
    saveCuveesMatieresConsommees,
    saveMouvementMatiere,
    saveMouvementsMatieres,
    saveCuveeProductionBundle,
    saveRecetteProductionBundle,
    saveCuveeBundle,

    batchUpsert,
    ensureVentesLignes,
    ensureMouvementsStock,

    getPendingWrites,
    getPendingWritesCount,
    getSyncState,
    getLocalStorageDiagnostics,
    flushPendingWrites,
    clearPendingWrites,
    isDiagnosticQueuePaused: () => diagnosticQueuePaused,
    discardDiagnosticPendingWrite,

    getLegacyPendingTransactions,
    getLegacyPendingTransactionsCount,
    reconcileLegacyPendingTransactions,
    clearLegacyPendingTransactions,

    isOnline
  };

  window.addEventListener("online", () => {
    if (LOCAL_V3_PREVIEW) return;
    consecutiveSyncFailures = 0;
    retryNotBefore = 0;

    writeSyncState({
      status: "online",
      last_message: "Connexion retrouvée."
    });

    setDataState("refreshing", {
      message: "connexion retrouvée"
    });

    scheduleFlush(250);
  });

  window.addEventListener("offline", () => {
    if (LOCAL_V3_PREVIEW) return;
    writeSyncState({
      status: "offline",
      last_message: "Connexion perdue. Les prochaines écritures seront gardées localement."
    });

    setDataState("local", {
      message: "hors ligne"
    });
  });

  window.addEventListener("focus", () => {
    if (LOCAL_V3_PREVIEW) return;
    scheduleFlush(450);
  });

  document.addEventListener("visibilitychange", () => {
    if (LOCAL_V3_PREVIEW) return;
    if (document.visibilityState === "visible") {
      scheduleFlush(450);
    }
  });

  if (!LOCAL_V3_PREVIEW) {
    initDataStateBadge();
    writeSyncState({
      status: getPendingWritesCount() > 0 ? "pending" : "idle",
      last_message:
        getPendingWritesCount() > 0
          ? `${getPendingWritesCount()} écriture(s) en attente.`
          : "Aucune écriture en attente.",
      last_error: getPendingWritesCount() > 0 ? getSyncState().last_error || "" : ""
    });
    scheduleFlush(900);
  }
})();
