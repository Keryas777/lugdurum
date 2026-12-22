(() => {
  "use strict";

  /*
    Vente rapide V22 :
    - Catalogue + offres chargés en une seule lecture réseau quand possible :
      LugdurumAPI.getVenteRapideData() si disponible,
      sinon LugdurumAPI.getCoreData(["catalogue", "offresVente"]),
      sinon fallback legacy getCatalogue() + getOffresVente().
    - Ne charge plus mouvements_stock au démarrage.
    - La journée partagée est vérifiée en priorité via missionsStock + journees.
    - Les transactions / le CA partagés sont lus ensuite en arrière-plan :
      l'historique des tickets ne bloque plus l'ouverture de la caisse.
    - CA jour affiché en haut :
      calculé uniquement depuis l’onglet transactions lu par réseau,
      jamais depuis lugdurum_transactions_backup ni cache local.
    - Total ticket affiché dans le panier.
    - Enregistrement optimisé :
      transaction + ventes_lignes + mouvements_stock via saveVenteRapideBundle
      quand disponible côté API / Apps Script.
    - Fallback conservé :
      saveTransaction(), puis batchUpsert() des mouvements_stock.
    - Aucun fallback de test :
      aucune vente possible sans mission_id + journee_id.
    - La file d’attente offline est gérée dans lugdurum-api.js.
    - SumUp V1 :
      - CB → bouton “Encaisser avec SumUp”.
      - Ouverture app SumUp via Payment Switch.
      - Retour manuel → popup de confirmation.
      - Ticket enregistré seulement après confirmation verte.
  */

  // Un seul écran commercial pour les deux contextes. Une tentative bancaire
  // conserve son contexte même après un retour depuis une autre URL.
  const readContextRecord = (key) => {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; }
  };
  const pendingContext = readContextRecord("lugdurum_pending_sumup_ticket")?.transaction ||
    readContextRecord("lugdurum_critical_sale_attempt")?.transaction ||
    readContextRecord("lugdurum_mixed_payment_partial")?.transaction;
  const requestedDirect = new URLSearchParams(window.location.search).get("context") === "direct";
  const direct = pendingContext ? pendingContext.source === "VENTE_DIRECTE" : requestedDirect;
  if (requestedDirect && pendingContext && !direct) {
    window.location.replace("./vente-rapide.html");
    return;
  }
  if (direct && !requestedDirect) {
    window.location.replace("./vente-rapide.html?context=direct");
    return;
  }
  const directEl = (id) => document.getElementById(id);
  const directDraftKey = "lugdurum_direct_draft_v1";
  const editId = direct ? new URLSearchParams(window.location.search).get("edit") : null;
  let directEdit = null;
  if (editId) {
    try {
      const snapshot = JSON.parse(sessionStorage.getItem("lugdurum_direct_edit_v1") || "null");
      if (snapshot?.transaction_id === editId) directEdit = snapshot;
    } catch { /* Le ticket doit être rouvert depuis l’historique. */ }
  }
  let directInitialized = false;
  const directMeta = () => ({
    date: directEl("directDate").value,
    seller: directEl("directSeller").value,
    actor: window.LugdurumUsers?.getUserId() || "",
    client: directEl("directClient").value.trim(),
    note: directEl("directNote").value.trim(),
    recording: directEl("directRecording").value,
    paymentDate: directEl("directPaymentDate").value,
    partialAmount: directEl("directPartialAmount").value,
    partialMode: directEl("directPartialMode").value
  });
  const applyDirectMeta = (meta = {}) => {
    const fields = { date:"directDate", client:"directClient", note:"directNote", recording:"directRecording",
      paymentDate:"directPaymentDate", partialAmount:"directPartialAmount", partialMode:"directPartialMode" };
    Object.keys(fields).forEach(key => { if (meta[key] != null) directEl(fields[key]).value = meta[key]; });
    if (meta.seller) directEl("directSeller").value = meta.seller;
  };
  const updateDirectFields = () => {
    if (!direct) return;
    const mode = directEl("directRecording").value;
    directEl("directPaymentDateLabel").hidden = !["recorded","partial"].includes(mode);
    directEl("directPartialAmountLabel").hidden = mode !== "partial";
    directEl("directPartialModeLabel").hidden = mode !== "partial";
    const paymentBlock = document.querySelector(".paymentBlock");
    if (paymentBlock) paymentBlock.hidden = ["unpaid","partial"].includes(mode);
    directEl("directConnection").textContent = editId ? "Les règlements reçus sont conservés." : navigator.onLine === false
      ? "Hors connexion · paiement SumUp indisponible."
      : "Connexion disponible · synchronisation automatique.";
  };
  const saveDirectDraft = () => {
    if (!direct || !directInitialized || editId) return;
    try {
      if (!state.ticketItems.length && !state.draftPack.length) { localStorage.removeItem(directDraftKey); return; }
      const value = JSON.stringify({ items:state.ticketItems, pack:state.draftPack, mode:state.selectedMode,
        payment:state.paymentMode, amount:els.amountPaidInput.value, edited:state.amountManuallyEdited, meta:directMeta() });
      localStorage.setItem(directDraftKey, value);
      if (localStorage.getItem(directDraftKey) !== value) throw new Error("Relecture impossible");
    } catch (error) {
      setStatus("Panier non sauvegardé sur cet appareil : " + error.message, "isError");
    }
  };

  const EMPTY_JOURNEE_ACTIVE = {
    journee_id: "",
    mission_id: "",
    label: "Aucune journée active",
    date_label: "Retourne dans Missions ou Préparation stock pour démarrer une journée.",
    user_id: "",
    vendeur: "",
    event_id: "",
    stock_mission_id: "",
    can_sell: false,
    read_only: false
  };

  const SHEETS = {
    mouvementsStock: "mouvements_stock"
  };

  const MOVEMENT_TYPE = {
    VENTE: "vente"
  };

  const MOVEMENT_SENS = {
    SORTIE: "SORTIE"
  };

  const SUMUP_CONFIG = {
    affiliateKey: "sup_afk_XKnrqZNyKlv6T1c29eBSYdrco9uwKz0j",
    currency: "EUR",
    titlePrefix: "Lugdurum",
    callbackEnabled: false,
    // Verification SumUp commune a tous les vendeurs, avec confirmation
    // manuelle en secours si le paiement n'est pas confirme par l'API.
    verificationEnabled: true,
    // Après une réponse NOT_FOUND/PENDING, ne pas ajouter presque 2 s
    // d'attente alors que SumUp peut publier la transaction entre-temps.
    verificationRetryMs: 600,
    verificationMaxAttempts: 5
  };

  const SALE_MODES = {
    BOTTLE_50: {
      label: "50 cL",
      kind: "bottle",
      format_cl: 50
    },
    BOTTLE_20: {
      label: "20 cL",
      kind: "bottle",
      format_cl: 20
    },
    BOX_3_20: {
      label: "Coffret 3×20 cL",
      kind: "box",
      format_cl: 20,
      box_size: 3,
      offer_id: "COFFRET_3_20"
    },
    BOX_6_20: {
      label: "Coffret 6×20 cL",
      kind: "box",
      format_cl: 20,
      box_size: 6,
      offer_id: "COFFRET_6_20"
    }
  };

  const CORE_ALIASES = {
    catalogue: ["catalogue"],
    offresVente: ["offresVente", "offres_vente"],
    missionsStock: ["missionsStock", "missions_stock"],
    missions: ["missions", "missions_vente"],
    journees: ["journees", "journees_vente"],
    transactions: ["transactions"]
  };

  const STORAGE_KEYS = {
    preparationContext: "lugdurum_preparation_context",
    activeMissionId: "lugdurum_active_mission_id",
    activeStockMissionId: "lugdurum_active_stock_mission_id",
    activeJourneeId: "lugdurum_active_journee_id",
    lastTicket: "lugdurum_last_ticket",
    localTransactionsBackup: "lugdurum_transactions_backup",
    catalogueCache: "lugdurum_catalogue_cache",
    offresVenteCache: "lugdurum_offres_vente_cache",
    salesContextCache: "lugdurum_sale_context_cache_v1",
    stockSummaryCache: "lugdurum_sales_stock_snapshot_v1",
    mouvementsStock: "lugdurum_mouvements_stock",
    sumupPending: "lugdurum_pending_sumup_ticket",
    saleAttempt: "lugdurum_critical_sale_attempt",
    mixedPaymentPartial: "lugdurum_mixed_payment_partial",
    mixedBackendCapability: "lugdurum_mixed_backend_capability_v1",
    sumupAffiliateKey: "lugdurum_sumup_affiliate_key"
  };

  const state = {
    selectedMode: "BOTTLE_50",
    paymentMode: "ESP",
    mixedPayment: null,
    ticketItems: [],
    draftPack: [],
    amountManuallyEdited: false,
    catalogue: [],
    offresVente: [],
    missionsStock: [],
    journees: [],
    mouvementsStock: [],
    dataLoaded: false,
    contextLoaded: false,
    catalogueSource: "loading",
    pendingProductRefresh: false,
    pendingCatalogueUpdate: null,
    saveInProgress: false,
    failedTicket: null,
    lastQueuedSumupId: "",
    deferredLoadForSumup: false,
    sumupManualBlocked: false,
    journeeActive: { ...EMPTY_JOURNEE_ACTIVE },
    sharedStock: null,
    stockSummary: {
      isLoading: false, isLoaded: false, total: 0, total50: 0, total20: 0,
      source: "", fromCache: false, lastLoadedAt: "", lastError: ""
    },
    dayTransactions: [],
    eventTransactions: [],
    detailsScope: "day",
    daySummary: {
      isLoading: false,
      isLoaded: false,
      revenue: 0,
      tickets: 0,
      eventRevenue: null,
      eventTickets: null,
      lastLoadedAt: "",
      lastError: ""
    }
  };

  const els = {
    productGrid: document.getElementById("productGrid"),
    ticketLines: document.getElementById("ticketLines"),
    ticketTotal: document.getElementById("ticketTotal"),
    ticketPanelTotal: document.getElementById("ticketPanelTotal"),
    dayRevenueTotal: document.getElementById("dayRevenueTotal"),
    dayTicketCount: document.getElementById("dayTicketCount"),
    eventRevenueStrip: document.getElementById("eventRevenueStrip"),
    eventRevenueTotal: document.getElementById("eventRevenueTotal"),
    eventRevenueStatus: document.getElementById("eventRevenueStatus"),
    openDayDetailsBtn: document.getElementById("openDayDetailsBtn"),
    dayDetailsKicker: document.getElementById("dayDetailsKicker"),
    dayDetailsTitle: document.getElementById("dayDetailsTitle"),
    dayDetailsOverlay: document.getElementById("dayDetailsOverlay"),
    dayDetailsContent: document.getElementById("dayDetailsContent"),
    closeDayDetailsBtn: document.getElementById("closeDayDetailsBtn"),
    stockPreparedTotal: document.getElementById("stockPreparedTotal"),
    stockTravelTitle: document.getElementById("stockTravelTitle"),
    stockPreparedBreakdown: document.getElementById("stockPreparedBreakdown"),
    refreshDaySummaryBtn: document.getElementById("refreshDaySummaryBtn"),
    saleSummaryTitle: document.getElementById("saleSummaryTitle"),
    saleSellerBtn: document.getElementById("saleSellerBtn"),
    saleSellerName: document.getElementById("saleSellerName"),
    missionMeta: document.querySelector(".saleSummary .missionMeta"),
    packComposer: document.getElementById("packComposer"),
    packProgressLabel: document.getElementById("packProgressLabel"),
    packPricePreview: document.getElementById("packPricePreview"),
    packProgressBar: document.getElementById("packProgressBar"),
    draftPackList: document.getElementById("draftPackList"),
    clearDraftPackBtn: document.getElementById("clearDraftPackBtn"),
    addPackBtn: document.getElementById("addPackBtn"),
    clearTicketBtn: document.getElementById("clearTicketBtn"),
    undoBtn: document.getElementById("undoBtn"),
    saveTicketBtn: document.getElementById("saveTicketBtn"),
    externalCbBtn: document.getElementById("externalCbBtn"),
    externalCbOverlay: document.getElementById("externalCbOverlay"),
    externalCbAmount: document.getElementById("externalCbAmount"),
    externalCbConfirmBtn: document.getElementById("externalCbConfirmBtn"),
    externalCbCancelBtn: document.getElementById("externalCbCancelBtn"),
    externalCbStatus: document.getElementById("externalCbStatus"),
    amountPaidInput: document.getElementById("amountPaidInput"),
    saveStatus: document.getElementById("saveStatus"),

    sumupConfirmOverlay: document.getElementById("sumupConfirmOverlay"),
    sumupConfirmTitle: document.getElementById("sumupConfirmTitle"),
    sumupConfirmText: document.getElementById("sumupConfirmText"),
    sumupSuccessHero: document.getElementById("sumupSuccessHero"),
    sumupPendingActions: document.getElementById("sumupPendingActions"),
    sumupSuccessActions: document.getElementById("sumupSuccessActions"),
    sumupContinueBtn: document.getElementById("sumupContinueBtn"),
    sumupPendingAmount: document.getElementById("sumupPendingAmount"),
    sumupPendingReference: document.getElementById("sumupPendingReference"),
    sumupConfirmSuccessBtn: document.getElementById("sumupConfirmSuccessBtn"),
    sumupConfirmFailBtn: document.getElementById("sumupConfirmFailBtn"),
    sumupReturnBtn: document.getElementById("sumupReturnBtn"),
    sumupRecoverStorageBtn: document.getElementById("sumupRecoverStorageBtn"),
    mixedPaymentOverlay: document.getElementById("mixedPaymentOverlay"),
    mixedPaymentTotal: document.getElementById("mixedPaymentTotal"),
    mixedCashInput: document.getElementById("mixedCashInput"),
    mixedChequeInput: document.getElementById("mixedChequeInput"),
    mixedCardAmount: document.getElementById("mixedCardAmount"),
    mixedCardOverrideInput: document.getElementById("mixedCardOverrideInput"),
    mixedDiscountRecap: document.getElementById("mixedDiscountRecap"),
    mixedPaymentRemaining: document.getElementById("mixedPaymentRemaining"),
    mixedExternalCb: document.getElementById("mixedExternalCb"),
    mixedPaymentConfirmBtn: document.getElementById("mixedPaymentConfirmBtn"),
    mixedPaymentCancelBtn: document.getElementById("mixedPaymentCancelBtn"),
    mixedPaymentCancelPartialBtn: document.getElementById("mixedPaymentCancelPartialBtn"),
    mixedPartialAlert: document.getElementById("mixedPartialAlert"),
    mixedResumeBtn: document.getElementById("mixedResumeBtn"),
    mixedPaymentStatus: document.getElementById("mixedPaymentStatus")
  };

  const api = () => window.LugdurumAPI || null;
  const hasApi = () => Boolean(api());
  const ensureMixedBackendCapability = async () => {
    if (direct) return true;
    const cached = readJson(STORAGE_KEYS.mixedBackendCapability, null);
    const cachedOk = api()?.supportsMixedPayment?.(cached) === true;
    if (navigator.onLine === false) {
      if (cachedOk) return true;
      throw new Error("Paiement mixte bloqué hors ligne : la compatibilité Apps Script doit d’abord être confirmée en ligne.");
    }
    try {
      if (!api() || typeof api().ping !== "function") throw new Error("Réponse de compatibilité Apps Script absente.");
      const response = await api().ping();
      if (api()?.supportsMixedPayment?.(response) !== true) {
        try { localStorage.removeItem(STORAGE_KEYS.mixedBackendCapability); } catch {}
        throw new Error("Paiement mixte bloqué : Apps Script n’annonce pas la capacité requise.");
      }
      writeCriticalJson(STORAGE_KEYS.mixedBackendCapability, {
        version: response?.version,
        capabilities: { mixed_payment: true },
        confirmed_at: new Date().toISOString()
      });
      return true;
    } catch (error) {
      if (String(error?.message || "").includes("n’annonce pas")) throw error;
      if (cachedOk) return true;
      throw new Error("Paiement mixte bloqué : impossible de confirmer la compatibilité Apps Script. " + (error?.message || ""));
    }
  };

  const readJson = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback));
    } catch {
      return fallback;
    }
  };

  const writeJson = (key, value) => {
    localStorage.setItem(key, JSON.stringify(value));
  };

  const writeCriticalJson = (key, value) => {
    const serialized = JSON.stringify(value);
    localStorage.setItem(key, serialized);
    if (localStorage.getItem(key) !== serialized) {
      throw new Error(`Relecture locale incohérente : ${key}`);
    }
    return true;
  };

  const formatCurrency = (value) =>
    new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: value % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    }).format(value || 0);

  const formatAmount = (value) =>
    Math.round((toNumber(value, 0) + Number.EPSILON) * 100) / 100;

  const formatAmountInput = (value) =>
    (Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2);

  const moneyToCents = (value) => {
    const normalized = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
    if (!normalized) return 0;
    if (!/^\d+(?:\.\d{0,2})?$/.test(normalized)) return null;
    const [whole, fraction = ""] = normalized.split(".");
    const cents = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
    return Number.isSafeInteger(cents) ? cents : null;
  };

  const centsToAmount = (cents) => Math.round(Number(cents) || 0) / 100;

  const escapeHtml = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  const escapeAttr = (value) =>
    escapeHtml(value).replaceAll("`", "&#096;");

  const normalizeKey = (value) =>
    String(value ?? "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[-\s]+/g, "_")
      .replace(/[^a-z0-9_]/g, "");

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

  const toBoolean = (value, fallback = false) => {
    if (value === true) return true;
    if (value === false) return false;
    if (typeof value === "number") return value !== 0;

    const normalized = String(value ?? "")
      .trim()
      .toLowerCase();

    if (!normalized) return fallback;

    if (["true", "vrai", "oui", "yes", "1", "x", "actif"].includes(normalized)) return true;
    if (["false", "faux", "non", "no", "0", "inactif"].includes(normalized)) return false;

    return fallback;
  };

  const parseLocalDate = (value) => {
    if (!value) return null;

    const [year, month, day] = String(value).split("-").map(Number);

    if (!year || !month || !day) return null;

    return new Date(year, month - 1, day);
  };

  const formatDisplayDateLong = (isoDate) => {
    const date = parseLocalDate(isoDate);

    if (!date) return "date non définie";

    return new Intl.DateTimeFormat("fr-FR", {
      weekday: "long",
      day: "2-digit",
      month: "long",
      year: "numeric"
    }).format(date);
  };

  const normalizeProduct = (rawProduct, index) => {
    const parfumCode = String(rawProduct.parfum_code || "")
      .trim()
      .toUpperCase();

    const formatCl = toNumber(rawProduct.format_cl, 0);

    const hasVisibleWebappColumn = Object.prototype.hasOwnProperty.call(
      rawProduct,
      "visible_webapp"
    );

    return {
      sku_id: String(rawProduct.sku_id || `${parfumCode}_${formatCl}`).trim(),
      parfum_code: parfumCode,
      parfum_nom: String(rawProduct.parfum_nom || parfumCode).trim(),
      format_cl: formatCl,
      gamme_tarif: String(rawProduct.gamme_tarif || "").trim(),
      vendable_seul: toBoolean(rawProduct.vendable_seul, false),
      composable_coffret: toBoolean(rawProduct.composable_coffret, false),
      cout_revient: toNumber(rawProduct.cout_revient, 0),
      actif: toBoolean(rawProduct.actif, false),
      visible_webapp: hasVisibleWebappColumn
        ? toBoolean(rawProduct.visible_webapp, true)
        : true,
      ordre_affichage: toNumber(rawProduct.ordre_affichage, 1000 + index),
      note: String(rawProduct.note || "").trim(),
      image_src: String(rawProduct.image_src || "").trim()
    };
  };

  const normalizeOffer = (rawOffer, index) => {
    const typeOffre = String(rawOffer.type_offre || "")
      .trim()
      .toLowerCase();

    const supplementCode = String(rawOffer.supplement_parfum_code || "")
      .trim()
      .toUpperCase();

    return {
      offre_id: String(rawOffer.offre_id || "").trim(),
      libelle: String(rawOffer.libelle || rawOffer.offre_id || "").trim(),
      type_offre: typeOffre,
      format_cl: toNumber(rawOffer.format_cl, 0),
      gamme_tarif: String(rawOffer.gamme_tarif || "").trim(),
      quantite_bouteilles: toNumber(rawOffer.quantite_bouteilles, 0),
      prix_ttc: toNumber(rawOffer.prix_ttc, 0),
      prix_ht: toNumber(rawOffer.prix_ht, toNumber(rawOffer.prix_ttc, 0)),
      taux_tva: toNumber(rawOffer.taux_tva, 0),
      regime_tva: String(rawOffer.regime_tva || "").trim(),
      actif: toBoolean(rawOffer.actif, false),
      ordre_affichage: toNumber(rawOffer.ordre_affichage, 1000 + index),
      supplement_parfum_code: supplementCode,
      supplement_unitaire_ttc: toNumber(rawOffer.supplement_unitaire_ttc, 0),
      note: String(rawOffer.note || "").trim()
    };
  };

  const readCachedArray = (key) => {
    const value = readJson(key, []);
    return Array.isArray(value) ? value : [];
  };

  const writeCachedArray = (key, value) => {
    writeJson(key, value);
  };

  const getCoreArray = (result, tableKey) => {
    const aliases = CORE_ALIASES[tableKey] || [tableKey];
    const sources = [
      result,
      result?.tables,
      result?.data,
      result?.data?.tables
    ].filter(Boolean);

    for (const source of sources) {
      for (const alias of aliases) {
        if (Array.isArray(source[alias])) return source[alias];
      }
    }

    return [];
  };

  const setStatus = (message, type = "") => {
    if (!els.saveStatus) return;

    els.saveStatus.textContent = message;
    els.saveStatus.className = "saveStatus";
    if (els.mixedPaymentStatus && !els.mixedPaymentOverlay?.hidden) {
      els.mixedPaymentStatus.textContent = message;
      els.mixedPaymentStatus.className = "saveStatus" + (type ? " " + type : "");
    }

    if (type) {
      els.saveStatus.classList.add(type);
    }
  };

  const activeDayIsToday = () => {
    const day = state.journees.find((item) =>
      String(item.journee_id || "") === String(state.journeeActive?.journee_id || "")
    );
    return Boolean(day && String(day.date || "").slice(0, 10) ===
      (window.LugdurumDayContext?.parisDateIso() || new Date().toISOString().slice(0, 10)));
  };

  const hasActiveSalesContext = () => direct ? Boolean(state.journeeActive.can_sell) :
    Boolean(
      String(state.journeeActive?.mission_id || "").trim() &&
      String(state.journeeActive?.journee_id || "").trim() &&
      state.journeeActive?.can_sell === true &&
      (activeDayIsToday() || (() => {
        const partial = getStoredMixedPartial();
        return Boolean(partial && String(partial.journee_id) === String(state.journeeActive.journee_id) &&
          String(partial.stock_mission_id) === String(state.journeeActive.mission_id) &&
          String(partial.user_id) === String(state.journeeActive.user_id));
      })())
    );

  const transactionHasValidContext = (transaction) =>
    transaction?.source === "VENTE_DIRECTE" ? Boolean(transaction.user_id && transaction.direct_meta?.actor) : Boolean(
      String(transaction?.mission_id || "").trim() &&
      String(transaction?.journee_id || "").trim() &&
      String(transaction?.stock_mission_id || "").trim()
    );

  const showMissingContextStatus = () => {
    setStatus(
      "Aucune journée active. Retourne dans Missions ou Préparation stock avant d’encaisser.",
      "isError"
    );
  };

  const hasSelectedSeller = () =>
    Boolean(String(state.journeeActive?.user_id || "").trim());

  const showMissingSellerStatus = () => {
    setStatus("Choisis d'abord le vendeur sur cet appareil avant d'enregistrer ou d'encaisser un ticket.", "isError");
  };

  const syncAmountPaidInput = (total) => {
    if (state.amountManuallyEdited) return;
    els.amountPaidInput.value = total > 0 ? formatAmountInput(total) : "";
  };

  const getMode = () => SALE_MODES[state.selectedMode];

  const isBoxMode = () => getMode().kind === "box";

  const getProductImageSrc = (product) =>
    product.image_src || `./assets/parfums/${product.parfum_code.toLowerCase()}.webp`;

  const getActiveOffers = () =>
    state.offresVente.filter((offer) => offer.actif);

  // Tarifs terrain des 20 cL à l'unité. Indépendants des prix de coffrets
  // et des offres Google Sheets ; restent modifiables dans chaque ticket.
  const UNIT_20_PRICE_TTC = 15;
  const UNIT_20_PE_PRICE_TTC = 16;
  const getUnit20PriceTtc = (product) =>
    normalizeKey(product?.parfum_code) === "pe"
      ? UNIT_20_PE_PRICE_TTC
      : UNIT_20_PRICE_TTC;

  const findBottleOfferForProduct = (product) => {
    const productGamme = normalizeKey(product.gamme_tarif);

    return getActiveOffers().find((offer) => {
      return (
        offer.type_offre === "bouteille" &&
        offer.format_cl === product.format_cl &&
        normalizeKey(offer.gamme_tarif) === productGamme
      );
    });
  };

  const findBoxOfferForMode = (mode = getMode()) => {
    const byId = getActiveOffers().find((offer) => offer.offre_id === mode.offer_id);

    if (byId) return byId;

    return getActiveOffers().find((offer) => {
      return (
        offer.type_offre === "coffret" &&
        offer.format_cl === mode.format_cl &&
        offer.quantite_bouteilles === mode.box_size
      );
    });
  };

  const getSupplementCount = (composition, offer) => {
    if (!offer || !offer.supplement_parfum_code) return 0;

    return composition.filter(
      (item) => item.parfum_code === offer.supplement_parfum_code
    ).length;
  };

  const getPackPricing = (composition, mode = getMode()) => {
    const offer = findBoxOfferForMode(mode);

    if (!offer) {
      return {
        offer: null,
        basePriceTtc: 0,
        basePriceHt: 0,
        supplementCount: 0,
        supplementTotalTtc: 0,
        supplementUnitTtc: 0,
        totalTtc: 0,
        totalHt: 0
      };
    }

    const supplementCount = getSupplementCount(composition, offer);
    const supplementTotalTtc = supplementCount * offer.supplement_unitaire_ttc;

    return {
      offer,
      basePriceTtc: offer.prix_ttc,
      basePriceHt: offer.prix_ht,
      supplementCount,
      supplementTotalTtc,
      supplementUnitTtc: offer.supplement_unitaire_ttc,
      totalTtc: offer.prix_ttc + supplementTotalTtc,
      totalHt: offer.prix_ht + supplementTotalTtc
    };
  };

  const getItemTotal = (item) => {
    if (item.type === "bottle") return item.quantite * item.prix_unitaire_ttc;
    if (item.type === "box") return item.prix_ttc;
    return 0;
  };

  // Additionner des centimes évite les résidus binaires (29,99 + 33,99).
  const getTicketTotal = () => centsToAmount(state.ticketItems.reduce((sum, item) => {
    const unit = item.type === "bottle" ? item.prix_unitaire_ttc : getItemTotal(item);
    const quantity = item.type === "bottle" ? item.quantite : 1;
    return sum + Math.round((Number(unit) || 0) * 100) * quantity;
  }, 0));

  const getEnteredTotalCents = () => {
    const value = els.amountPaidInput.value.trim();
    return moneyToCents(value === "" ? getTicketTotal() : value);
  };

  const getStoredMixedPartial = () => {
    const record = readJson(STORAGE_KEYS.mixedPaymentPartial, null);
    const transaction = record?.transaction;
    return transaction?.mode_paiement === "MIXTE" && transaction?.transaction_id
      ? transaction : null;
  };

  const hasReceivedMixedTender = () => {
    const partial = getStoredMixedPartial();
    return Boolean(partial || (state.mixedPayment?.transactionId &&
      (state.mixedPayment.cashCents > 0 || state.mixedPayment.chequeCents > 0)));
  };

  const blockMixedPartialEdit = () => {
    if (!hasReceivedMixedTender()) return false;
    setStatus("Paiement mixte partiel non résolu : panier, prix, quantités, vendeur et journée sont verrouillés. Termine le règlement ou rembourse effectivement les sommes reçues.", "isError");
    return true;
  };

  const isSameMixedPartialContext = (transaction) => {
    const partial = getStoredMixedPartial();
    return Boolean(partial && transaction &&
      String(partial.transaction_id) === String(transaction.transaction_id) &&
      String(partial.journee_id) === String(transaction.journee_id) &&
      String(partial.stock_mission_id) === String(transaction.stock_mission_id) &&
      String(partial.mission_id) === String(transaction.mission_id) &&
      String(partial.user_id) === String(transaction.user_id));
  };

  const hasUnpricedBottle = () => state.ticketItems.some((item) =>
    item.type === "bottle" && !Number.isFinite(item.prix_unitaire_ttc)
  );

  const getTransactionId = (transaction) =>
    String(transaction?.transaction_id || transaction?.id || "").trim();

  const isInvalidTransactionForDaySummary = (transaction) => {
    const status = normalizeKey(transaction?.statut);
    const paymentStatus = normalizeKey(transaction?.paiement_statut);

    return (
      status.includes("annule") ||
      status.includes("refuse") ||
      status.includes("rembourse") ||
      status.includes("attente") ||
      paymentStatus.includes("annule") ||
      paymentStatus.includes("refuse") ||
      paymentStatus.includes("rembourse") ||
      paymentStatus.includes("lance")
    );
  };

  const getTransactionAmount = (transaction) =>
    toNumber(
      transaction?.total_encaisse_ttc ??
      transaction?.total_encaisse ??
      transaction?.total_catalogue_ttc ??
      transaction?.total_catalogue,
      0
    );

  const computeDaySummaryFromTransactions = (transactions = []) => {
    const journeeId = String(state.journeeActive?.journee_id || "").trim();

    if (!journeeId) {
      return {
        revenue: 0,
        tickets: 0,
        transactions: []
      };
    }

    const byId = new Map();

    transactions
      .filter((transaction) => String(transaction?.journee_id || "").trim() === journeeId)
      .filter((transaction) => !isInvalidTransactionForDaySummary(transaction))
      .forEach((transaction, index) => {
        const id = getTransactionId(transaction) || `TX_INDEX_${index}`;
        byId.set(id, transaction);
      });

    const validTransactions = [...byId.values()];

    return {
      revenue: validTransactions.reduce(
        (sum, transaction) => sum + getTransactionAmount(transaction),
        0
      ),
      tickets: validTransactions.length,
      transactions: validTransactions
    };
  };

  // Journées de l'événement d'origine, indépendamment de la mission de stock.
  const getEventDays = () => {
    const currentId = String(state.journeeActive?.journee_id || "").trim();
    const day = state.journees.find((d) => String(d.journee_id || "").trim() === currentId);
    const eventId = String(day?.mission_id || "").trim();
    if (!eventId) return [];
    return state.journees
      .filter((d) => String(d.mission_id || "").trim() === eventId &&
        !normalizeKey(d.statut).includes("annule"))
      .filter((d) => String(d.journee_id || "").trim())
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) ||
        String(a.jour_label || "").localeCompare(String(b.jour_label || ""), "fr"));
  };

  const computeEventSummaryFromTransactions = (transactions = []) => {
    const days = getEventDays();
    if (!days.length) return { revenue: null, tickets: null, transactions: [] };
    const ids = new Set(days.map((d) => String(d.journee_id).trim()));
    const byId = new Map();
    transactions
      .filter((tx) => ids.has(String(tx?.journee_id || "").trim()))
      .filter((tx) => !isInvalidTransactionForDaySummary(tx))
      .forEach((tx, index) =>
        byId.set(getTransactionId(tx) || `TX_INDEX_${index}`, tx));
    const valid = [...byId.values()];
    return {
      revenue: valid.reduce((sum, tx) => sum + getTransactionAmount(tx), 0),
      tickets: valid.length,
      transactions: valid
    };
  };

  const setDaySummaryFromTransactions = (transactions = []) => {
    const summary = computeDaySummaryFromTransactions(transactions);
    const eventSummary = computeEventSummaryFromTransactions(transactions);
    // Exactement les mêmes tickets que le CA : jamais de cache local ou de doublons.
    state.dayTransactions = summary.transactions;
    state.eventTransactions = eventSummary.transactions;

    state.daySummary = {
      isLoading: false,
      isLoaded: true,
      revenue: summary.revenue,
      tickets: summary.tickets,
      eventRevenue: eventSummary.revenue,
      eventTickets: eventSummary.tickets,
      lastLoadedAt: new Date().toISOString(),
      lastError: ""
    };

    renderDaySummary();

    return state.daySummary;
  };

  const renderDaySummary = () => {
    if (els.eventRevenueStrip) {
      els.eventRevenueStrip.hidden = !hasActiveSalesContext();
      els.eventRevenueStrip.disabled = !hasActiveSalesContext() ||
        (state.daySummary.isLoaded && state.daySummary.eventRevenue == null);
    }
    if (els.eventRevenueTotal) {
      const summary = state.daySummary;
      els.eventRevenueTotal.textContent = !hasActiveSalesContext()
        ? "—"
        : summary.isLoading && !summary.isLoaded
          ? "…"
          : summary.isLoaded && summary.eventRevenue != null
            ? formatCurrency(summary.eventRevenue)
            : "—";
      if (els.eventRevenueStatus) {
        els.eventRevenueStatus.textContent = summary.lastError
          ? "Réseau indisponible · total non actualisé"
          : summary.isLoading && !summary.isLoaded
            ? "Lecture du cumul partagé…"
            : summary.eventRevenue == null
              ? "Cumul indisponible sans lien d'évènement"
              : `${summary.eventTickets} ticket${summary.eventTickets > 1 ? "s" : ""} · Détail`;
      }
    }
    // Rien à calculer ni à dessiner tant que la fenêtre est fermée.
    if (els.dayDetailsOverlay && !els.dayDetailsOverlay.hidden) renderDayDetails();
    if (!els.dayRevenueTotal || !els.dayTicketCount) return;
    if (els.openDayDetailsBtn) els.openDayDetailsBtn.disabled = !hasActiveSalesContext();

    if (!hasActiveSalesContext()) {
      els.dayRevenueTotal.textContent = "—";
      els.dayTicketCount.textContent = "aucune journée";
      return;
    }

    if (state.daySummary.isLoading && !state.daySummary.isLoaded) {
      els.dayRevenueTotal.textContent = "…";
      els.dayTicketCount.textContent = "lecture réseau";
      return;
    }

    if (state.daySummary.lastError && !state.daySummary.isLoaded) {
      els.dayRevenueTotal.textContent = "—";
      els.dayTicketCount.textContent = "réseau indisponible";
      return;
    }

    els.dayRevenueTotal.textContent = formatCurrency(state.daySummary.revenue);
    els.dayTicketCount.textContent =
      `${state.daySummary.tickets} ticket${state.daySummary.tickets > 1 ? "s" : ""}`;
  };

  const loadTransactionsFromNetwork = async () => {
    if (!hasApi()) {
      throw new Error("lugdurum-api.js n’est pas chargé.");
    }

    if (typeof api().getCoreData === "function") {
      const result = await api().getCoreData(["transactions"]);
      return getCoreArray(result, "transactions");
    }

    if (typeof api().getTransactions === "function") {
      const transactions = await api().getTransactions();
      return Array.isArray(transactions) ? transactions : [];
    }

    throw new Error("Aucune méthode de lecture transactions disponible.");
  };

  let currentSummaryRequest = 0;

  const loadDaySummaryFromNetwork = async ({ silent = false } = {}) => {
    if (!hasActiveSalesContext()) {
      state.daySummary = {
        ...state.daySummary,
        isLoading: false,
        isLoaded: false,
        revenue: 0,
        tickets: 0,
        lastError: "Aucune journée active."
      };
      state.dayTransactions = [];
      state.eventTransactions = [];
      renderDaySummary();
      return state.daySummary;
    }

    const requestId = ++currentSummaryRequest;
    const journeeId = state.journeeActive.journee_id;
    if (els.refreshDaySummaryBtn) els.refreshDaySummaryBtn.disabled = true;
    state.daySummary = {
      ...state.daySummary,
      isLoading: true,
      lastError: ""
    };

    renderDaySummary();

    try {
      const transactions = await loadTransactionsFromNetwork();
      if (requestId !== currentSummaryRequest || journeeId !== state.journeeActive.journee_id) {
        return state.daySummary;
      }
      return setDaySummaryFromTransactions(transactions);
    } catch (error) {
      if (requestId !== currentSummaryRequest || journeeId !== state.journeeActive.journee_id) {
        return state.daySummary;
      }
      state.daySummary = {
        ...state.daySummary,
        isLoading: false,
        lastError: error.message || "Lecture réseau impossible."
      };

      renderDaySummary();

      if (!silent) {
        setStatus(`Résumé journée non actualisé : ${state.daySummary.lastError}`, "isError");
      }

      return state.daySummary;
    } finally {
      if (els.refreshDaySummaryBtn) els.refreshDaySummaryBtn.disabled = false;
    }
  };

  // La lecture complète des statistiques ne doit jamais bloquer le ticket suivant.
  // L'objectif est consultatif : jamais attendu par un encaissement.
  const canRefreshSaleGoal = () => !state.saveInProgress && !getPendingSumup() && !state.deferredLoadForSumup;
  let saleGoalTimer = null;
  const scheduleSaleGoalRefresh = () => {
    if (saleGoalTimer) window.clearTimeout(saleGoalTimer);
    saleGoalTimer = window.setTimeout(() => {
      saleGoalTimer = null;
      if (canRefreshSaleGoal()) window.LugdurumCollectiveGoal?.refresh({ force: true });
    }, 700);
  };
  let summaryRefreshTimer = null;
  const refreshDaySummaryAfterSale = () => {
    scheduleSaleGoalRefresh();
    if (summaryRefreshTimer) window.clearTimeout(summaryRefreshTimer);
    summaryRefreshTimer = window.setTimeout(() => {
      summaryRefreshTimer = null;
      loadDaySummaryFromNetwork({ silent: true }).catch(console.warn);
      loadStockSummaryFromNetwork().catch(console.warn);
    }, 700);
  };


  // Détail consultatif. On réutilise detail_ticket (panier conservé dans
  // transactions) : pas de lecture ventes_lignes supplémentaire à l'ouverture.
  const readTicketItems = (transaction) => {
    let detail = transaction?.detail_ticket;
    if (typeof detail === "string") {
      try { detail = JSON.parse(detail); }
      catch (_error) { return []; }
    }
    if (Array.isArray(detail)) return detail;
    if (Array.isArray(detail?.items)) return detail.items;
    if (Array.isArray(detail?.ticketItems)) return detail.ticketItems;
    return [];
  };

  const getSellerLabel = (transaction) => {
    const id = String(transaction?.user_id || "").trim();
    if (!id) return "Vendeur non renseigné";
    const user = window.LugdurumUsers?.list()?.find((item) => item.user_id === id);
    if (user?.nom) return user.nom;
    // Certains historiques utilisent cet ancien identifiant.
    if (id === "U_ANTHO") return "Anthony";
    return id;
  };

  const getPaymentLabel = (transaction) => {
    const mode = String(transaction?.mode_paiement || "").trim().toUpperCase();
    if (mode === "MIXTE" && window.LugdurumPayment) {
      const breakdown = window.LugdurumPayment.getBreakdown(transaction);
      const parts = [["ESP", "Espèces"], ["CB", "CB"], ["CHQ", "Chèque"]]
        .filter(([key]) => breakdown[key] > 0)
        .map(([key, label]) => `${label} ${formatCurrency(breakdown[key] / 100)}`);
      return parts.length ? `Mixte · ${parts.join(" · ")}` : "Mixte";
    }
    return ({ ESP: "Espèces", CB: "CB", CHQ: "Chèque", MIXTE: "Mixte" }[mode] ||
      String(transaction?.mode_paiement || "Paiement non renseigné"));
  };

  const getTicketTime = (transaction) => {
    const raw = transaction?.date_heure || transaction?.created_at || "";
    const date = new Date(raw);
    return Number.isNaN(date.getTime())
      ? "Heure non renseignée"
      : new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(date);
  };

  const getSoldItemDetails = (item) => {
    if (!item || typeof item !== "object") return { html: "", products: [] };
    const isBox = item.type === "box" || Array.isArray(item.composition);
    if (isBox) {
      const composition = Array.isArray(item.composition) ? item.composition : [];
      const size = toNumber(item.box_size, composition.length);
      const format = toNumber(item.format_cl, 20);
      const label = String(item.label || ("Coffret " + size + "×" + format + " cL"));
      const products = composition.map((p) => {
        const code = typeof p === "string" ? p : String(p?.parfum_code || "").trim();
        const name = typeof p === "string" ? p : String(p?.parfum_nom || code || p?.sku_id || "").trim();
        return { code, name, format, qty: 1 };
      }).filter((p) => p.name);
      const compositionText = products.length
        ? products.map((p) => p.name).join(", ")
        : "Composition non renseignée";
      return {
        html: "<strong>1 × " + escapeHtml(label) + "</strong> <span>· " +
          escapeHtml(compositionText) + "</span>",
        products
      };
    }

    const sku = String(item.sku_id || "").trim();
    const catalogueProduct = sku ? findProductBySku(sku) : null;
    const name = String(item.parfum_nom || catalogueProduct?.parfum_nom ||
      item.parfum_code || sku || "Produit").trim();
    const code = String(item.parfum_code || catalogueProduct?.parfum_code || sku).trim();
    const format = toNumber(item.format_cl, catalogueProduct?.format_cl || 0);
    const qty = Math.max(0, Math.trunc(toNumber(item.quantite, 1)));
    if (!qty) return { html: "", products: [] };
    return {
      html: "<strong>" + qty + " × " + escapeHtml(name) +
        (format ? " · " + format + " cL" : "") + "</strong>",
      products: [{ code, name, format, qty }]
    };
  };

  const renderDayDetails = () => {
    if (!els.dayDetailsContent || els.dayDetailsOverlay?.hidden) return;
    const content = els.dayDetailsContent;
    const previousScroll = content.scrollTop;
    const isEvent = state.detailsScope === "event";
    const journeeId = String(state.journeeActive?.journee_id || "").trim();
    const transactions = (isEvent ? state.eventTransactions : state.dayTransactions)
      .filter((tx) => isEvent || String(tx?.journee_id || "").trim() === journeeId)
      .slice()
      .sort((a, b) => String(b.date_heure || b.created_at || "")
        .localeCompare(String(a.date_heure || a.created_at || "")));
    const sellers = new Map();
    const payments = new Map([
      ["ESP", { label: "Espèces", count: 0, amount: 0 }],
      ["CB", { label: "CB", count: 0, amount: 0 }],
      ["CHQ", { label: "Chèque", count: 0, amount: 0 }]
    ]);
    const products = new Map();
    let detailedTickets = 0;
    let bottleCount = 0;

    const ticketRows = transactions.map((tx, index) => {
      const seller = getSellerLabel(tx);
      const sellerKey = String(tx.user_id || "").trim() || "inconnu";
      const prior = sellers.get(sellerKey) || { label: seller, count: 0, amount: 0 };
      prior.count += 1;
      prior.amount += getTransactionAmount(tx);
      sellers.set(sellerKey, prior);

      if (String(tx.mode_paiement || "").trim().toUpperCase() === "MIXTE" && window.LugdurumPayment) {
        const breakdown = window.LugdurumPayment.getBreakdown(tx);
        [["ESP", breakdown.ESP], ["CB", breakdown.CB], ["CHQ", breakdown.CHQ]].forEach(([key, cents]) => {
          if (cents <= 0) return;
          const payment = payments.get(key) || { label: getPaymentLabel(tx), count: 0, amount: 0 };
          payment.count += 1;
          payment.amount += cents / 100;
          payments.set(key, payment);
        });
      } else {
        const key = String(tx.mode_paiement || "").trim().toUpperCase() || "NON_RENSEIGNE";
        const payment = payments.get(key) || { label: getPaymentLabel(tx), count: 0, amount: 0 };
        payment.count += 1;
        payment.amount += getTransactionAmount(tx);
        payments.set(key, payment);
      }

      const items = readTicketItems(tx);
      if (items.length) detailedTickets += 1;
      const itemDetails = items.map(getSoldItemDetails);
      itemDetails.forEach((item) => {
        item.products.forEach((product) => {
          const key = [product.code || product.name, product.format].join("|");
          const existing = products.get(key) || { ...product, qty: 0 };
          existing.qty += product.qty;
          products.set(key, existing);
          bottleCount += product.qty;
        });
      });

      const lines = itemDetails.filter((item) => item.html)
        .map((item) => "<li>" + item.html + "</li>").join("");
      return '<li class="saleDetailsTicket">' +
        '<div class="saleDetailsTicketHead"><strong>Ticket ' + (index + 1) +
        ' · ' + escapeHtml(getTicketTime(tx)) + '</strong><strong>' +
        formatCurrency(getTransactionAmount(tx)) + '</strong></div>' +
        '<p class="saleDetailsTicketMeta">' + escapeHtml(seller) + ' · ' +
        escapeHtml(getPaymentLabel(tx)) + '</p>' +
        (lines
          ? '<ul class="saleDetailsTicketProducts">' + lines + '</ul>'
          : '<p class="saleDetailsProductHint">Détail des produits indisponible pour ce ticket.</p>') +
        '</li>';
    });
    const ticketsHtml = ticketRows.join("");

    const paymentsHtml = [...payments.values()].map((p) =>
      '<div class="saleDetailsPaymentStat"><small>' + escapeHtml(p.label) +
      ' · ' + p.count + ' ticket' + (p.count > 1 ? 's' : '') +
      '</small><strong>' + formatCurrency(p.amount) + '</strong></div>').join("");

    const sellersHtml = [...sellers.values()]
      .sort((a, b) => b.amount - a.amount)
      .map((seller) => '<li><span>' + escapeHtml(seller.label) +
        ' <small>· ' + seller.count + ' ticket' + (seller.count > 1 ? 's' : '') +
        '</small></span><strong>' + formatCurrency(seller.amount) + '</strong></li>').join("");

    // Séparer réellement les formats : 50 cL puis 20 cL, sans mélanger
    // les parfums et en conservant les quantités calculées depuis les tickets.
    const productsByFormat = new Map();
    products.forEach((product) => {
      const format = toNumber(product.format, 0);
      if (!productsByFormat.has(format)) productsByFormat.set(format, []);
      productsByFormat.get(format).push(product);
    });

    const sortedFormats = [...productsByFormat.keys()].sort((a, b) => {
      const priority = (format) => format === 50 ? 0 : format === 20 ? 1 : 2;
      return priority(a) - priority(b) || b - a;
    });

    const productsHtml = sortedFormats.map((format) => {
      const formatLabel = format > 0 ? format + " cL" : "Format non renseigné";
      const formatClass = format === 50 ? " is50cl" : format === 20 ? " is20cl" : "";
      const rows = productsByFormat.get(format)
        .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, "fr"))
        .map((product) => {
          const code = String(product.code || "").trim();
          return '<li class="saleDetailsProductRow"><span class="saleDetailsProductName">' +
            (code ? '<span class="saleDetailsProductCode">' + escapeHtml(code) + '</span>' : '') +
            '<span>' + escapeHtml(product.name) + '</span></span>' +
            '<strong>×' + product.qty + '</strong></li>';
        }).join("");

      return '<div class="saleDetailsFormatGroup' + formatClass + '">' +
        '<h4 class="saleDetailsFormatTitle">' + escapeHtml(formatLabel) + '</h4>' +
        '<ul class="saleDetailsList saleDetailsProductList">' + rows + '</ul></div>';
    }).join("");

    // Tickets de l'événement regroupés par J1/J2/J3, avec sous-total par jour.
    const eventDaysHtml = isEvent ? getEventDays().map((day) => {
      const id = String(day.journee_id || "").trim();
      const rows = [];
      let revenue = 0;
      transactions.forEach((tx, index) => {
        if (String(tx?.journee_id || "").trim() !== id) return;
        rows.push(ticketRows[index]);
        revenue += getTransactionAmount(tx);
      });
      const date = day.date ? formatDisplayDateLong(day.date) : "";
      return '<div class="saleDetailsDayGroup">' +
        '<div class="saleDetailsDayHeader"><div><h4>' +
        escapeHtml(day.jour_label || "Journée") + '</h4>' +
        (date ? '<small>' + escapeHtml(date) + '</small>' : '') + '</div>' +
        '<div><strong>' + formatCurrency(revenue) + '</strong><small>' +
        rows.length + ' ticket' + (rows.length > 1 ? 's' : '') + '</small></div></div>' +
        (rows.length ? '<ol class="saleDetailsTickets">' + rows.join("") + '</ol>' :
          '<p class="saleDetailsProductHint">Aucune vente validée sur cette journée.</p>') +
        '</div>';
    }).join("") : "";

    const status = state.daySummary;
    // Le message technique n'est utile que pendant une lecture ou en cas d'erreur.
    const notice = status.isLoading
      ? 'Actualisation du CA partagé en cours…'
      : status.lastError
        ? (status.isLoaded ? 'Réseau indisponible : dernière lecture affichée, chiffres potentiellement incomplets.'
          : 'Impossible de récupérer les tickets depuis Google Sheets.')
        : status.isLoaded ? '' : 'Lecture des tickets partagés en cours…';
    const noticeClass = status.lastError ? " isError" : "";
    const loaded = status.isLoaded;
    const noTickets = loaded && transactions.length === 0;
    const detailRevenue = isEvent ? status.eventRevenue : status.revenue;
    const eventName = String(state.journeeActive.label || "Événement")
      .replace(/\s+[—-]\s*J\d+\s*$/i, "");

    content.innerHTML =
      '<div class="saleDetailsSections">' +
      '<div class="saleDetailsSubtitle">' +
      '<span class="saleDetailsSubtitleEvent">' +
      escapeHtml(isEvent ? eventName : (state.journeeActive.label || "Journée")) + '</span>' +
      (!isEvent && state.journeeActive.date_label
        ? '<span class="saleDetailsSubtitleDate">' + escapeHtml(state.journeeActive.date_label) + '</span>'
        : '') + '</div>' +
      (notice ? '<p class="saleDetailsNotice' + noticeClass + '">' + escapeHtml(notice) + '</p>' : '') +
      (loaded
        ? '<div class="saleDetailsStatGrid">' +
          '<div class="saleDetailsStat"><small>' +
          (isEvent ? 'CA événement' : 'CA partagé') + '</small><strong>' +
          formatCurrency(detailRevenue) + '</strong></div>' +
          '<div class="saleDetailsStat"><small>Tickets</small><strong>' +
          transactions.length + '</strong></div>' +
          '<div class="saleDetailsStat"><small>Bouteilles détaillées</small><strong>' +
          bottleCount + '</strong></div></div>' +
          '<section class="saleDetailsSection"><h3>Par moyen de paiement</h3>' +
          '<div class="saleDetailsPaymentGrid">' + paymentsHtml + '</div></section>' +
          (noTickets
            ? '<p class="saleDetailsNotice">Aucune vente validée pour ' +
              (isEvent ? 'cet événement' : 'cette journée') + '.</p>'
            : '<section class="saleDetailsSection"><h3>Par vendeur</h3><ul class="saleDetailsList">' +
              sellersHtml + '</ul></section>' +
              '<section class="saleDetailsSection"><h3>Produits vendus</h3>' +
              (productsHtml
                ? '<div class="saleDetailsFormats">' + productsHtml + '</div>'
                : '<p class="saleDetailsProductHint">Aucun détail produit disponible.</p>') +
              (detailedTickets < transactions.length
                ? '<p class="saleDetailsProductHint">Détail disponible sur ' +
                  detailedTickets + ' ticket(s) sur ' + transactions.length +
                  ' : les quantités de produits peuvent être incomplètes.</p>'
                : '') + '</section>' +
              '<section class="saleDetailsSection"><h3>Tickets (' + transactions.length +
              ')</h3>' + (isEvent
                ? '<div class="saleDetailsDayGroups">' + eventDaysHtml + '</div>'
                : '<ol class="saleDetailsTickets">' + ticketsHtml + '</ol>') +
              '</section>')
        : '') + '</div>';
    content.scrollTop = previousScroll;
  };

  const openDetails = (scope = "day") => {
    if (!els.dayDetailsOverlay || !hasActiveSalesContext()) return;
    if (scope === "event" && state.daySummary.isLoaded &&
        state.daySummary.eventRevenue == null) return;
    state.detailsScope = scope;
    if (els.dayDetailsKicker) els.dayDetailsKicker.textContent =
      scope === "event" ? "CA événement cumulé" : "CA jour partagé";
    if (els.dayDetailsTitle) els.dayDetailsTitle.textContent =
      scope === "event" ? "Ventes de l'événement" : "Ventes de la journée";
    els.dayDetailsOverlay.hidden = false;
    document.body.classList.add("saleDetailsOpen");
    renderDayDetails();
    els.closeDayDetailsBtn?.focus({ preventScroll: true });
    const lastRead = Date.parse(state.daySummary.lastLoadedAt || "");
    const outdated = !Number.isFinite(lastRead) || Date.now() - lastRead > 15000;
    if (outdated && !state.daySummary.isLoading &&
        !state.saveInProgress && !getPendingSumup()) {
      loadDaySummaryFromNetwork({ silent: true }).catch(console.warn);
    }
  };

  const closeDayDetails = () => {
    if (!els.dayDetailsOverlay || els.dayDetailsOverlay.hidden) return;
    els.dayDetailsOverlay.hidden = true;
    document.body.classList.remove("saleDetailsOpen");
    (state.detailsScope === "event" ? els.eventRevenueStrip : els.openDayDetailsBtn)
      ?.focus({ preventScroll: true });
  };

  const getVisibleProducts = () => {
    const mode = getMode();

    return state.catalogue
      .filter((product) => product.actif)
      .filter((product) => product.visible_webapp !== false)
      .filter((product) => product.format_cl === mode.format_cl)
      .filter((product) => {
        if (isBoxMode()) return product.composable_coffret;
        if (mode.format_cl === 20) return product.vendable_seul || product.composable_coffret;
        return product.vendable_seul;
      })
      .sort((a, b) => {
        const byOrder = a.ordre_affichage - b.ordre_affichage;
        if (byOrder !== 0) return byOrder;
        return String(a.parfum_code).localeCompare(String(b.parfum_code));
      });
  };

  const findProductBySku = (skuId) =>
    state.catalogue.find((product) => product.sku_id === skuId);

  const getDraftCounts = () => {
    return state.draftPack.reduce((map, product) => {
      map.set(product.parfum_code, (map.get(product.parfum_code) || 0) + 1);
      return map;
    }, new Map());
  };

  const getDraftProductByCode = (parfumCode) =>
    state.draftPack.find((product) => product.parfum_code === parfumCode) ||
    state.catalogue.find(
      (product) => product.parfum_code === parfumCode && product.format_cl === 20
    );

  const removeOneDraftProduct = (parfumCode) => {
    if (blockMixedPartialEdit()) return;
    for (let i = state.draftPack.length - 1; i >= 0; i -= 1) {
      if (state.draftPack[i].parfum_code === parfumCode) {
        state.draftPack.splice(i, 1);
        break;
      }
    }

    setStatus("");
    renderAll();
  };

  const getTicketBottleQty = (skuId) => {
    return state.ticketItems
      .filter((item) => item.type === "bottle" && item.sku_id === skuId)
      .reduce((sum, item) => sum + item.quantite, 0);
  };

  // Calcul du stock DISPONIBLE de la journée, à partir des mouvements partagés
  // Sheets. Un REPORT_CLOTURE est un snapshot d'entrée pour J2 : ne jamais
  // additionner les PREPARATION de J1 à ce report (double comptabilisation).
  const calculateAvailableStock = (movements, stockMissionId, journee, linkedDays = []) => {
    const missionId = String(stockMissionId || "").trim();
    const journeeId = String(journee?.journee_id || "").trim();
    if (!missionId || !journeeId) return null;

    const active = new Map();
    (Array.isArray(movements) ? movements : []).forEach((movement, index) => {
      if (!movement || typeof movement !== "object") return;
      const linkedMission = String(
        movement.stock_mission_id || movement.mission_stock_id || movement.mission_id || ""
      ).trim();
      if (linkedMission !== missionId) return;
      const statut = normalizeKey(movement.statut || "");
      if (["annule", "annulee", "refuse", "refusee", "brouillon"].includes(statut)) return;
      const movementId = String(movement.mouvement_stock_id || "").trim() || `INDEX_${index}`;
      active.set(movementId, movement);
    });

    const rows = [...active.values()];
    const kind = (movement) => normalizeKey(movement.type_mouvement || movement.type || "");
    const movementDay = (movement) => String(
      movement.to_journee_id || movement.journee_destination_id || movement.journee_id || ""
    ).trim();
    const sameDay = (movement) => movementDay(movement) === journeeId;
    const isReport = (movement) => ["report_cloture", "report", "stock_report"].includes(kind(movement));
    const reports = rows.filter((movement) => sameDay(movement) && isReport(movement));

    const days = (Array.isArray(linkedDays) ? linkedDays : [])
      .filter((day) => String(day.stock_mission_id || day.mission_stock_id || "").trim() === missionId)
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    const firstDayId = String(days[0]?.journee_id || "").trim();
    const firstDay = firstDayId === journeeId;
    const opening = reports.length > 0
      ? reports
      : firstDay
        ? rows.filter((movement) =>
            kind(movement) === "preparation" &&
            (!String(movement.journee_id || "").trim() || sameDay(movement))
          )
        : [];

    // Une J2 sans report ne peut pas reprendre automatiquement le stock initial.
    if (!opening.length) return null;

    const quantities = new Map();
    const apply = (movement, sign) => {
      const sku = String(movement.sku_id || "").trim();
      if (!sku) return;
      const quantity = toNumber(movement.quantite, 0);
      const format = toNumber(movement.format_cl, sku.endsWith("_50") ? 50 : sku.endsWith("_20") ? 20 : 0);
      const current = quantities.get(sku) || { format_cl: format, quantity: 0 };
      current.quantity += sign * quantity;
      if (!current.format_cl) current.format_cl = format;
      quantities.set(sku, current);
    };

    opening.forEach((movement) => apply(movement, 1));

    rows.filter((movement) => sameDay(movement) && !isReport(movement))
      .forEach((movement) => {
        const type = kind(movement);
        // CLOTURE_COMPTE est un inventaire, jamais un mouvement de +/-.
        if (type === "preparation" || type === "cloture_compte") return;
        const sens = normalizeKey(movement.sens || "");
        if (type === "vente" || sens === "sortie" ||
            ["perte", "casse", "sortie_stock"].includes(type)) {
          apply(movement, -1);
        } else if (sens === "entree" ||
            ["reappro", "reapprovisionnement", "entree_stock"].includes(type)) {
          apply(movement, 1);
        }
      });

    let total = 0, total50 = 0, total20 = 0;
    for (const row of quantities.values()) {
      total += row.quantity;
      if (row.format_cl === 50) total50 += row.quantity;
      if (row.format_cl === 20) total20 += row.quantity;
    }
    return {
      total, total50, total20,
      source: reports.length ? "report_cloture" : "preparation",
      isLoaded: true
    };
  };

  const showStockSummary = () => {
    const summary = state.stockSummary;
    if (els.stockTravelTitle) els.stockTravelTitle.textContent = "Stock disponible";
    if (els.stockPreparedTotal) {
      els.stockPreparedTotal.textContent = summary.isLoaded
        ? String(summary.total)
        : summary.isLoading ? "…" : "—";
    }
    if (els.stockPreparedBreakdown) {
      els.stockPreparedBreakdown.textContent = summary.isLoaded
        ? `${summary.total50} × 50 cL · ${summary.total20} × 20 cL${summary.fromCache ? " · cache local" : ""}`
        : summary.isLoading
          ? "Actualisation du stock commun…"
          : summary.lastError || "Stock de la journée non confirmé";
    }
  };

  const renderContext = () => {
    if (els.saleSummaryTitle) {
      els.saleSummaryTitle.textContent = state.journeeActive.label || "Aucune journée active";
    }
    if (els.missionMeta) {
      els.missionMeta.textContent = state.journeeActive.date_label || "date non définie";
    }
    renderDaySummary();
    showStockSummary();
  };

  const restoreStockSummaryCache = () => {
    const cached = readJson(STORAGE_KEYS.stockSummaryCache, null);
    if (String(cached?.journee_id || "") !== String(state.journeeActive.journee_id || "") ||
        String(cached?.stock_mission_id || "") !== String(state.journeeActive.mission_id || "") ||
        !cached?.isLoaded) return false;
    state.stockSummary = {
      isLoading: false, isLoaded: true, total: toNumber(cached.total, 0),
      total50: toNumber(cached.total50, 0), total20: toNumber(cached.total20, 0),
      source: cached.source || "", fromCache: true,
      lastLoadedAt: cached.lastLoadedAt || "", lastError: ""
    };
    return true;
  };

  let currentStockRequest = 0;
  const loadStockSummaryFromNetwork = async () => {
    if (!hasActiveSalesContext() || !hasApi()) return null;
    const requestId = ++currentStockRequest;
    const missionId = String(state.journeeActive.mission_id || "");
    const dayId = String(state.journeeActive.journee_id || "");
    state.stockSummary = { ...state.stockSummary, isLoading: true, lastError: "" };
    showStockSummary();
    try {
      let movements;
      if (typeof api().getCoreData === "function") {
        const result = await api().getCoreData(["mouvementsStock"], { flushBeforeRead: false });
        movements = getCoreArray(result, "mouvementsStock");
      } else if (typeof api().getMouvementsStock === "function") {
        movements = await api().getMouvementsStock();
      } else {
        throw new Error("Lecture des mouvements de stock indisponible");
      }
      if (requestId !== currentStockRequest ||
          missionId !== state.journeeActive.mission_id ||
          dayId !== state.journeeActive.journee_id) return null;

      const journee = state.journees.find((day) => String(day.journee_id || "") === dayId);
      const calculated = calculateAvailableStock(movements, missionId, journee, state.journees);
      if (!calculated) {
        state.stockSummary = {
          ...state.stockSummary, isLoading: false, isLoaded: false,
          lastError: "Report de stock non retrouvé pour cette journée"
        };
      } else {
        const saved = {
          ...calculated, lastLoadedAt: new Date().toISOString(),
          stock_mission_id: missionId, journee_id: dayId
        };
        state.stockSummary = {
          ...calculated, isLoading: false, fromCache: false,
          lastLoadedAt: saved.lastLoadedAt, lastError: ""
        };
        writeJson(STORAGE_KEYS.stockSummaryCache, saved);
      }
      showStockSummary();
      return state.stockSummary;
    } catch (error) {
      if (requestId !== currentStockRequest ||
          missionId !== state.journeeActive.mission_id ||
          dayId !== state.journeeActive.journee_id) return null;
      state.stockSummary = {
        ...state.stockSummary, isLoading: false,
        fromCache: state.stockSummary.isLoaded,
        lastError: error.message || "Stock indisponible hors ligne"
      };
      showStockSummary();
      return null;
    }
  };

  const renderModes = () => {
    const boxMode = isBoxMode();
    const catalogTitle = document.getElementById("catalogTitle");
    const catalogKicker = document.getElementById("catalogKicker");
    if (catalogTitle) catalogTitle.textContent = boxMode ? "Composez votre coffret" : "Ajouter un parfum";
    if (catalogKicker) catalogKicker.hidden = boxMode;
    document.querySelectorAll(".saleModeBtn").forEach((button) => {
      const isActive = button.dataset.saleMode === state.selectedMode;
      button.classList.toggle("isActive", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    });
  };

  // Les images hors écran ne doivent pas ralentir les premiers produits.
  // Les tuiles (texte et prix) restent immédiatement utilisables.
  let productImageObserver = null;
  const revealProductImage = (button) => {
    const src = button.dataset.imageSrc;
    if (!src) return;
    const safeUrl = src.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    button.style.setProperty("--product-bg", `url("${safeUrl}")`);
    delete button.dataset.imageSrc;
  };

  const observeProductImages = () => {
    if (productImageObserver) productImageObserver.disconnect();

    const buttons = els.productGrid.querySelectorAll(".productBtn[data-image-src]");
    if (!("IntersectionObserver" in window)) {
      buttons.forEach(revealProductImage);
      return;
    }

    productImageObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        revealProductImage(entry.target);
        productImageObserver.unobserve(entry.target);
      });
    }, { rootMargin: "350px 0px", threshold: 0 });

    buttons.forEach((button) => productImageObserver.observe(button));
  };

  const renderProducts = () => {
    const draftCounts = getDraftCounts();
    const lightTextCodes = ["MV", "PE"];
    const longNameCodes = ["LP"];
    const visibleProducts = getVisibleProducts();

    if (!state.dataLoaded && state.catalogue.length === 0) {
      els.productGrid.innerHTML =
        `<p class="emptyTicket">Chargement du catalogue...</p>`;
      return;
    }

    if (visibleProducts.length === 0) {
      els.productGrid.innerHTML =
        `<p class="emptyTicket">Aucun parfum actif pour ce format.</p>`;
      return;
    }

    els.productGrid.innerHTML = visibleProducts
      .map((product) => {
        const qty = isBoxMode()
          ? draftCounts.get(product.parfum_code) || 0
          : getTicketBottleQty(product.sku_id);

        const offer = isBoxMode() ? null : findBottleOfferForProduct(product);
        const unit20Price = !isBoxMode() && product.format_cl === 20
          ? getUnit20PriceTtc(product) : null;
        const missingPrice = !isBoxMode() && !offer && unit20Price === null;

        const meta = isBoxMode()
          ? `${product.format_cl} cL · dans le coffret`
          : unit20Price !== null
            ? `${product.format_cl} cL · ${formatCurrency(unit20Price)}`
            : !offer
              ? `${product.format_cl} cL · prix à saisir au ticket`
              : `${product.format_cl} cL · ${formatCurrency(offer.prix_ttc)}`;

        const buttonClasses = [
          "productBtn",
          qty > 0 ? "hasQty" : "",
          missingPrice ? "hasMissingPrice" : "",
          lightTextCodes.includes(product.parfum_code) ? "isLightText" : "",
          longNameCodes.includes(product.parfum_code) ? "isLongName" : ""
        ]
          .filter(Boolean)
          .join(" ");

        return `
          <button
            class="${buttonClasses}"
            type="button"
            data-sku="${escapeAttr(product.sku_id)}"
            data-parfum="${escapeAttr(product.parfum_code)}"
            data-image-src="${escapeAttr(getProductImageSrc(product))}"
          >
            <span class="productCode">${escapeHtml(product.parfum_code)}</span>
            <span class="productName">${escapeHtml(product.parfum_nom)}</span>
            <span class="productMeta">${escapeHtml(meta)}</span>
            <strong class="productQty" aria-hidden="${qty > 0 ? "false" : "true"}">
              ${qty > 0 ? `×${qty}` : "×0"}
            </strong>
          </button>
        `;
      })
      .join("");
    observeProductImages();
  };

  const updateProductQuantities = () => {
    const draftCounts = getDraftCounts();

    document.querySelectorAll(".productBtn[data-sku]").forEach((button) => {
      const product = findProductBySku(button.dataset.sku);
      if (!product) return;

      const qty = isBoxMode()
        ? draftCounts.get(product.parfum_code) || 0
        : getTicketBottleQty(product.sku_id);

      button.classList.toggle("hasQty", qty > 0);

      const badge = button.querySelector(".productQty");
      if (!badge) return;

      badge.textContent = qty > 0 ? `×${qty}` : "×0";
      badge.setAttribute("aria-hidden", qty > 0 ? "false" : "true");
    });
  };

  const renderPackComposer = () => {
    const mode = getMode();

    if (!isBoxMode()) {
      els.packComposer.hidden = true;
      return;
    }

    els.packComposer.hidden = false;

    const current = state.draftPack.length;
    const max = mode.box_size;
    const pricing = getPackPricing(state.draftPack, mode);
    const offer = pricing.offer;

    els.packProgressLabel.textContent = `${current} / ${max} parfums`;
    els.packPricePreview.textContent = offer
      ? formatCurrency(pricing.totalTtc)
      : "Offre manquante";
    els.packProgressBar.max = max;
    els.packProgressBar.value = current;
    els.addPackBtn.disabled = current !== max || !offer;

    if (current === 0) {
      els.draftPackList.innerHTML =
        `<p class="emptyTicket">Choisis les ${max} parfums du coffret.</p>`;
      return;
    }

    const counts = getDraftCounts();
    const lines = [...counts.entries()]
      .map(([code, qty]) => {
        const product = getDraftProductByCode(code);

        return {
          parfum_code: code,
          parfum_nom: product ? product.parfum_nom : code,
          ordre_affichage: product ? product.ordre_affichage : 9999,
          qty
        };
      })
      .sort((a, b) => a.ordre_affichage - b.ordre_affichage);

    els.draftPackList.innerHTML = `
      <div class="draftChips">
        ${lines
          .map((line) => `
            <button
              class="draftChip"
              type="button"
              data-remove-draft-code="${escapeAttr(line.parfum_code)}"
              aria-label="Retirer un ${escapeAttr(line.parfum_code)} du coffret"
              title="Toucher pour retirer"
            >
              ${escapeHtml(line.parfum_code)}${line.qty > 1 ? ` ×${line.qty}` : ""}
            </button>
          `)
          .join("")}
      </div>
      <p class="packHint">
        ${
          !offer
            ? "Offre de coffret introuvable dans le Sheet."
            : pricing.supplementCount > 0
              ? `Supplément ${escapeHtml(offer.supplement_parfum_code)} appliqué : +${formatCurrency(pricing.supplementTotalTtc)}`
              : offer.supplement_parfum_code
                ? `Aucun supplément ${escapeHtml(offer.supplement_parfum_code)} pour ce coffret.`
                : "Aucun supplément pour ce coffret."
        }
      </p>
    `;
  };

  const renderCart = () => {
    const total = getTicketTotal();

    if (els.ticketTotal) {
      els.ticketTotal.textContent = formatCurrency(total);
    }

    if (els.ticketPanelTotal) {
      els.ticketPanelTotal.textContent = formatCurrency(total);
    }

    if (state.ticketItems.length === 0) {
      els.ticketLines.innerHTML = `<p class="emptyTicket">Aucun produit ajouté.</p>`;
      els.amountPaidInput.value = "";
      state.amountManuallyEdited = false;
      return;
    }

    syncAmountPaidInput(total);

    els.ticketLines.innerHTML = state.ticketItems
      .map((item) => {
        if (item.type === "box") {
          const counts = item.composition.reduce((map, product) => {
            map.set(product.parfum_code, (map.get(product.parfum_code) || 0) + 1);
            return map;
          }, new Map());

          const chips = [...counts.entries()]
            .map(
              ([code, qty]) =>
                `<span class="ticketChip">${escapeHtml(code)}${qty > 1 ? ` ×${qty}` : ""}</span>`
            )
            .join("");

          return `
            <article class="ticketLine ticketLineBox">
              <div>
                <strong>${escapeHtml(item.label)}</strong>
                <span>${chips}</span>
              </div>

              <button class="removeLineBtn" type="button" data-remove-item="${escapeAttr(item.item_id)}">
                Retirer
              </button>

              ${editId ? '<label class="bottlePriceEditor">Prix du coffret (€)<input type="number" min="0" step="0.01" inputmode="decimal" data-box-price="' + escapeAttr(item.item_id) + '" value="' + formatAmountInput(item.prix_ttc) + '"></label>' : ""}
              <strong class="lineTotal">${formatCurrency(item.prix_ttc)}</strong>
            </article>
          `;
        }


        const missingUnitPrice = !Number.isFinite(item.prix_unitaire_ttc);
        const lineTotal = missingUnitPrice ? 0 : item.quantite * item.prix_unitaire_ttc;
        const priceControls = item.format_cl !== 20 && !editId ? "" : item.offert && !editId
          ? '<div class="bottlePriceRow"><span class="bottleGiftMark">Cadeau · 0 €</span></div>'
          : '<div class="bottlePriceRow">' +
            '<label class="bottlePriceEditor">Prix unitaire (€)' +
            '<input type="number" inputmode="decimal" min="0" step="0.01" ' +
            'aria-label="Prix unitaire ' + escapeAttr(item.format_cl) + ' cL ' + escapeAttr(item.parfum_code) +
            '" data-item-price="' + escapeAttr(item.item_id) +
            '" value="' + (missingUnitPrice ? "" : formatAmountInput(item.prix_unitaire_ttc)) +
            '" placeholder="À définir" /></label></div>';
        const giftButton = item.format_cl === 20 && !item.offert ? `
          <button class="giftBottleBtn" type="button"
            data-gift-item="${escapeAttr(item.item_id)}"
            aria-label="Offrir une bouteille ${escapeAttr(item.parfum_code)} 20 cL">
            <span class="giftBottleIcon" aria-hidden="true">🎁</span>
            <span>Offrir 1 bouteille</span>
          </button>
        ` : "";

        return `
          <article class="ticketLine">
            <div>
              <strong>${escapeHtml(item.parfum_code)} ${escapeHtml(item.format_cl)} cL</strong>
              <span>${escapeHtml(item.parfum_nom)} · ${item.offert ? "Offert" : missingUnitPrice ? "Prix à renseigner" : formatCurrency(item.prix_unitaire_ttc)}</span>
              ${priceControls}
            </div>

            <div class="qtyControls" aria-label="Quantité ${escapeAttr(item.parfum_code)}">
              <button type="button" data-action="decrement" data-item="${escapeAttr(item.item_id)}">−</button>
              <span>${item.quantite}</span>
              <button type="button" data-action="increment" data-item="${escapeAttr(item.item_id)}">+</button>
            </div>

            ${giftButton}
            <strong class="lineTotal">${formatCurrency(lineTotal)}</strong>
          </article>
        `;
      })
      .join("");
  };

  const renderPayment = () => {
    const partial = getStoredMixedPartial();
    const pending = getPendingSumup();
    if (els.mixedResumeBtn) {
      const waitingMixed = pending?.transaction?.mode_paiement === "MIXTE";
      els.mixedResumeBtn.hidden = !partial && !waitingMixed;
      els.mixedResumeBtn.disabled = state.saveInProgress;
      els.mixedResumeBtn.textContent = waitingMixed ? "Résoudre la CB SumUp en attente" : "Reprendre le paiement mixte / modifier la CB";
    }
    if (els.mixedPartialAlert) {
      els.mixedPartialAlert.hidden = !partial;
      if (partial) {
        let planned = {};
        try { planned = JSON.parse(partial.paiement_repartition_prevue_json || "{}"); } catch { planned = {}; }
        const received = moneyToCents(partial.montant_esp || 0) + moneyToCents(partial.montant_chq || 0);
        const remainingCard = moneyToCents(planned.cb ?? partial.montant_cb ?? 0);
        els.mixedPartialAlert.textContent = `Paiement mixte non résolu · ${formatCurrency(centsToAmount(received))} déjà reçus, ${formatCurrency(centsToAmount(remainingCard))} de CB à régler. Panier et contexte verrouillés. Journée ${partial.journee_id}.`;
      }
    }
    document.querySelectorAll(".paymentBtn").forEach((button) => {
      button.classList.toggle("isActive", button.dataset.payment === state.paymentMode);
      button.disabled = Boolean(partial) && button.dataset.payment !== "MIXTE";
    });

    const isCb = state.paymentMode === "CB" || (state.paymentMode === "MIXTE" && (state.mixedPayment?.cbCents || 0) > 0);

    els.saveTicketBtn.textContent = state.paymentMode === "MIXTE"
      ? (state.mixedPayment ? (isCb ? "Encaisser la partie CB" : "Enregistrer le paiement mixte") : "Répartir le paiement")
      : isCb
      ? "Encaisser avec SumUp"
      : "Enregistrer le ticket";

    els.saveTicketBtn.classList.toggle("isSumupButton", isCb);

    if (state.saveInProgress) els.saveTicketBtn.textContent = "Enregistrement…";
    // Un ancien contexte local ne suffit pas pour encaisser pendant
    // la vérification en cours (notamment au passage J1 → J2).
    els.saveTicketBtn.disabled =
      !state.contextLoaded || !hasActiveSalesContext() || !hasSelectedSeller() ||
      state.journeeActive?.can_sell !== true || hasUnpricedBottle() || state.saveInProgress || Boolean(getPendingSumup());
    if (direct) {
      const mode = directEl("directRecording").value;
      els.saveTicketBtn.disabled = !state.contextLoaded || !hasSelectedSeller() ||
        hasUnpricedBottle() || state.saveInProgress || Boolean(getPendingSumup());
      if (["unpaid","partial","recorded"].includes(mode)) {
        els.saveTicketBtn.textContent = mode === "unpaid" ? "Enregistrer la vente à régler" :
          mode === "partial" ? "Enregistrer le règlement partiel" : "Enregistrer le règlement reçu";
        els.saveTicketBtn.classList.remove("isSumupButton");
      }
      if (editId) {
        els.saveTicketBtn.textContent = "Enregistrer la correction";
        els.saveTicketBtn.classList.remove("isSumupButton");
        els.saveTicketBtn.disabled = els.saveTicketBtn.disabled || !directEdit;
      }
      if (els.externalCbBtn) els.externalCbBtn.hidden = !!editId || !isCb || mode !== "live";
      directEl("directFields").inert = Boolean(state.failedTicket || state.saveInProgress || getPendingSumup() || hasReceivedMixedTender());
    }
    const amountOverride = document.querySelector(".amountOverride");
    if (amountOverride) amountOverride.hidden = state.paymentMode === "MIXTE";
    if (els.externalCbBtn) {
      els.externalCbBtn.hidden = !isCb;
      els.externalCbBtn.disabled =
        !state.contextLoaded || !hasActiveSalesContext() || !hasSelectedSeller() ||
        state.journeeActive?.can_sell !== true || hasUnpricedBottle() || state.saveInProgress || Boolean(getPendingSumup());
    }
    if (els.externalCbConfirmBtn) els.externalCbConfirmBtn.disabled = state.saveInProgress;
    if (els.externalCbCancelBtn) els.externalCbCancelBtn.disabled = state.saveInProgress;
    els.amountPaidInput.disabled = state.saveInProgress;
    if (els.sumupConfirmSuccessBtn) els.sumupConfirmSuccessBtn.disabled = state.saveInProgress || state.sumupManualBlocked;
    if (els.sumupConfirmFailBtn) els.sumupConfirmFailBtn.disabled = state.saveInProgress;
    if (els.sumupReturnBtn) els.sumupReturnBtn.disabled = state.saveInProgress;
    if (els.sumupRecoverStorageBtn) els.sumupRecoverStorageBtn.disabled = state.saveInProgress;
  };

  const updateMixedPaymentPreview = () => {
    const catalogueCents = moneyToCents(formatAmountInput(getTicketTotal()));
    const cashCents = moneyToCents(els.mixedCashInput?.value);
    const chequeCents = moneyToCents(els.mixedChequeInput?.value);
    const override = els.mixedCardOverrideInput;
    const manualCard = Boolean(override?.value.trim());
    const enteredCardCents = manualCard ? moneyToCents(override.value) : null;
    const validInputs = [catalogueCents, cashCents, chequeCents].every(Number.isSafeInteger) &&
      cashCents >= 0 && chequeCents >= 0 && !override?.validity.badInput &&
      (!manualCard || (Number.isSafeInteger(enteredCardCents) && enteredCardCents >= 0));
    const totalCents = validInputs && manualCard ? cashCents + chequeCents + enteredCardCents : catalogueCents;
    const split = validInputs && window.LugdurumPayment
      ? window.LugdurumPayment.validateSplit(totalCents, cashCents, chequeCents)
      : { cbCents: -1, valid: false, methods: 0 };
    const cbCents = split.cbCents;
    const withinCatalogue = Number.isSafeInteger(totalCents) && totalCents <= catalogueCents;
    if (els.mixedPaymentTotal) els.mixedPaymentTotal.textContent = formatCurrency(centsToAmount(catalogueCents));
    if (els.mixedCardAmount) els.mixedCardAmount.textContent = cbCents >= 0 ? formatCurrency(centsToAmount(cbCents)) : "—";
    if (els.mixedDiscountRecap) {
      els.mixedDiscountRecap.hidden = !validInputs || !withinCatalogue || !manualCard;
      els.mixedDiscountRecap.textContent = `Total à encaisser : ${formatCurrency(centsToAmount(totalCents))} · Remise : ${formatCurrency(centsToAmount(catalogueCents - totalCents))}`;
    }
    const complete = validInputs && withinCatalogue && cbCents >= 0 && cashCents + chequeCents + cbCents === totalCents;
    const methods = split.methods;
    if (els.mixedPaymentRemaining) {
      els.mixedPaymentRemaining.textContent = !validInputs ? "Saisis des montants valides (maximum 2 décimales)."
        : !withinCatalogue || cbCents < 0 ? "Les montants dépassent le total du panier."
          : methods < 2 ? "Sélectionne au moins deux moyens de paiement."
            : `Reste à répartir : ${formatCurrency(centsToAmount(totalCents - cashCents - chequeCents - cbCents))}`;
    }
    if (els.mixedPaymentConfirmBtn) els.mixedPaymentConfirmBtn.disabled = !complete || !split.valid || state.saveInProgress || Boolean(getPendingSumup());
    return { totalCents, cashCents, chequeCents, cbCents, valid: complete && split.valid };
  };

  const mixedHasUncertainSale = () => {
    const id = state.mixedPayment?.transactionId;
    return Boolean(id && (state.failedTicket?.transaction?.transaction_id === id ||
      readJson(STORAGE_KEYS.saleAttempt, null)?.transaction?.transaction_id === id));
  };

  const openMixedPayment = () => {
    if (!els.mixedPaymentOverlay) return;
    const pending = getPendingSumup();
    if (pending) {
      checkPendingSumup();
      return;
    }
    if (mixedHasUncertainSale()) {
      setStatus("Un enregistrement de vente reste à confirmer. Réessaie sans modifier le montant pour conserver le même ticket.", "isError");
      return;
    }
    const partial = getStoredMixedPartial();
    if (partial && state.mixedPayment?.transactionId !== partial.transaction_id) restoreTicketFromTransaction(partial);
    if (partial) state.paymentMode = "MIXTE";
    const previous = state.mixedPayment;
    if (els.mixedPaymentStatus) els.mixedPaymentStatus.textContent = "";
    els.mixedPaymentTotal.textContent = formatCurrency(getTicketTotal());
    els.mixedCashInput.value = previous ? formatAmountInput(centsToAmount(previous.cashCents)) : "";
    els.mixedChequeInput.value = previous ? formatAmountInput(centsToAmount(previous.chequeCents)) : "";
    if (els.mixedCardOverrideInput) els.mixedCardOverrideInput.value = previous ? formatAmountInput(centsToAmount(previous.cbCents)) : "";
    els.mixedCashInput.readOnly = Boolean(previous?.transactionId);
    els.mixedChequeInput.readOnly = Boolean(previous?.transactionId);
    els.mixedExternalCb.checked = Boolean(previous?.externalCb);
    if (els.mixedPaymentCancelBtn) els.mixedPaymentCancelBtn.textContent = previous?.transactionId ? "Fermer sans annuler le paiement" : "Annuler";
    if (els.mixedPaymentCancelPartialBtn) {
      els.mixedPaymentCancelPartialBtn.hidden = !previous?.transactionId || !(previous.cashCents > 0 || previous.chequeCents > 0);
    }
    els.mixedPaymentOverlay.hidden = false;
    updateMixedPaymentPreview();
  };

  const renderAll = ({ refreshProducts = false, deferProductRefresh = false } = {}) => {
    // Ne jamais changer les prix du catalogue au milieu d'un ticket.
    // Le nouveau catalogue sera appliqué seulement après ce ticket.
    if (state.pendingCatalogueUpdate &&
        state.ticketItems.length === 0 &&
        state.draftPack.length === 0 &&
        !state.saveInProgress) {
      state.catalogue = state.pendingCatalogueUpdate.catalogue;
      state.offresVente = state.pendingCatalogueUpdate.offresVente;
      lastTilesSignature = state.pendingCatalogueUpdate.signature;
      state.pendingCatalogueUpdate = null;
      state.pendingProductRefresh = true;
    }
    renderContext();
    renderModes();
    renderPackComposer();

    const mayRefreshInBackground = state.ticketItems.length === 0 && state.draftPack.length === 0;
    if (refreshProducts && deferProductRefresh && !mayRefreshInBackground) {
      state.pendingProductRefresh = true;
    }

    if ((refreshProducts && (!deferProductRefresh || mayRefreshInBackground)) ||
        (state.pendingProductRefresh && mayRefreshInBackground) ||
        els.productGrid.children.length === 0) {
      state.pendingProductRefresh = false;
      renderProducts();
    } else {
      updateProductQuantities();
    }

    renderCart();
    renderPayment();
    saveDirectDraft();
  };

  const addBottle = (product) => {
    if (blockMixedPartialEdit()) return;
    const offer = findBottleOfferForProduct(product);
    const unit20Price = product.format_cl === 20 ? getUnit20PriceTtc(product) : null;

    if (!offer && product.format_cl !== 20) {
      setStatus(
        `Aucune offre de vente trouvée pour ${product.parfum_code} ${product.format_cl} cL / gamme ${product.gamme_tarif || "non renseignée"}.`,
        "isError"
      );
      return;
    }

    const existing = state.ticketItems.find(
      (item) => item.type === "bottle" && item.sku_id === product.sku_id && !item.offert
    );

    if (existing) {
      existing.quantite += 1;
    } else {
      state.ticketItems.push({
        item_id: `ITEM_${Date.now()}_${Math.random().toString(16).slice(2)}`,
        type: "bottle",
        offre_id: unit20Price !== null ? "" : offer?.offre_id || "",
        offre_libelle: unit20Price !== null ? "20 cL à l’unité" : offer?.libelle || "",
        sku_id: product.sku_id,
        parfum_code: product.parfum_code,
        parfum_nom: product.parfum_nom,
        format_cl: product.format_cl,
        gamme_tarif: product.gamme_tarif,
        quantite: 1,
        offert: false,
        prix_unitaire_ttc: unit20Price !== null ? unit20Price : offer?.prix_ttc ?? null,
        prix_unitaire_ht: unit20Price !== null ? unit20Price : offer?.prix_ht ?? null,
        taux_tva: offer?.taux_tva || 0,
        regime_tva: offer?.regime_tva || "franchise_base"
      });
    }
  };

  const addProductToDraftPack = (product) => {
    if (blockMixedPartialEdit()) return;
    const mode = getMode();

    if (state.draftPack.length >= mode.box_size) {
      setStatus("Le coffret est complet. Ajoute-le au ticket ou vide la composition.", "isError");
      return;
    }

    state.draftPack.push({ ...product });
  };

  const addPackToTicket = () => {
    if (blockMixedPartialEdit()) return;
    const mode = getMode();

    if (!isBoxMode() || state.draftPack.length !== mode.box_size) return;

    const composition = state.draftPack.map((product) => ({ ...product }));
    const pricing = getPackPricing(composition, mode);

    if (!pricing.offer) {
      setStatus("Impossible d’ajouter le coffret : offre de vente introuvable.", "isError");
      return;
    }

    state.ticketItems.push({
      item_id: `BOX_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      type: "box",
      offre_id: pricing.offer.offre_id,
      label: pricing.offer.libelle || mode.label,
      conditionnement: state.selectedMode,
      format_cl: mode.format_cl,
      box_size: mode.box_size,
      prix_ttc: pricing.totalTtc,
      prix_ht: pricing.totalHt,
      base_price: pricing.basePriceTtc,
      base_price_ht: pricing.basePriceHt,
      taux_tva: pricing.offer.taux_tva,
      regime_tva: pricing.offer.regime_tva,
      supplement_parfum_code: pricing.offer.supplement_parfum_code,
      supplement_unitaire_ttc: pricing.offer.supplement_unitaire_ttc,
      supplement_ttc: pricing.supplementTotalTtc,
      composition
    });

    state.draftPack = [];
    setStatus(`${pricing.offer.libelle || mode.label} ajouté au ticket.`, "isSuccess");
    renderAll();
  };


  const setBottleUnitPrice = (itemId, inputValue) => {
    if (blockMixedPartialEdit()) return;
    const item = state.ticketItems.find((line) => line.item_id === itemId);
    if (!item || item.type !== "bottle" || (item.format_cl !== 20 && !editId) || (item.offert && !editId)) return;

    const rawPrice = String(inputValue ?? "").trim().replace(",", ".");
    const price = rawPrice ? Number(rawPrice) : null;
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      setStatus("Saisis un prix unitaire valide (0 € ou plus).", "isError");
      return;
    }

    item.prix_unitaire_ttc = price === null ? null : formatAmount(price);
    item.prix_unitaire_ht = item.prix_unitaire_ttc;
    item.offre_id = "";
    item.offre_libelle = item.format_cl + " cL à l’unité · prix saisi";
    item.offert = item.prix_unitaire_ttc === 0;
    setStatus(item.offert ? "Bouteille 20 cL à 0 € : cadeau enregistré." : "");
    renderAll();
  };

  const offerOneBottle = (itemId) => {
    if (blockMixedPartialEdit()) return;
    const item = state.ticketItems.find((line) => line.item_id === itemId);
    if (!item || item.type !== "bottle" || (item.format_cl !== 20 && !editId) || (item.offert && !editId)) return;

    const gift = state.ticketItems.find((line) =>
      line.type === "bottle" && line.sku_id === item.sku_id && line.offert
    );
    if (gift) {
      gift.quantite += 1;
    } else {
      state.ticketItems.push({
        ...item,
        item_id: "GIFT_" + Date.now() + "_" + Math.random().toString(16).slice(2),
        quantite: 1,
        offert: true,
        offre_id: "",
        offre_libelle: "Bouteille 20 cL offerte",
        prix_unitaire_ttc: 0,
        prix_unitaire_ht: 0
      });
    }

    item.quantite -= 1;
    if (item.quantite <= 0) {
      state.ticketItems = state.ticketItems.filter((line) => line.item_id !== itemId);
    }
    setStatus("Une bouteille de 20 cL offerte : stock décompté, montant 0 €.", "isSuccess");
    renderAll();
  };

  const changeBottleQty = (itemId, delta) => {
    if (blockMixedPartialEdit()) return;
    const item = state.ticketItems.find((line) => line.item_id === itemId);
    if (!item || item.type !== "bottle") return;

    item.quantite += delta;

    if (item.quantite <= 0) {
      state.ticketItems = state.ticketItems.filter((line) => line.item_id !== itemId);
    }
  };

  const removeTicketItem = (itemId) => {
    if (blockMixedPartialEdit()) return;
    state.ticketItems = state.ticketItems.filter((item) => item.item_id !== itemId);
  };

  const clearTicket = () => {
    if (blockMixedPartialEdit()) return;
    state.ticketItems = [];
    state.draftPack = [];
    state.mixedPayment = null;
    els.amountPaidInput.value = "";
    state.amountManuallyEdited = false;
    setStatus("");
    renderAll();
  };

  const undoLast = () => {
    if (blockMixedPartialEdit()) return;
    if (state.draftPack.length > 0) {
      state.draftPack.pop();
    } else {
      state.ticketItems.pop();
    }

    setStatus("");
    renderAll();
  };

  const saveLocalTransactionBackup = (transaction) => {
    const backup = readCachedArray(STORAGE_KEYS.localTransactionsBackup);
    const id = String(transaction?.transaction_id || "").trim();
    // Une reprise après retour SumUp ne doit pas empiler des copies du ticket.
    const next = backup.filter((item) =>
      String(item?.transaction_id || "").trim() !== id
    );
    next.push(transaction);
    writeJson(STORAGE_KEYS.localTransactionsBackup, next);
    writeJson(STORAGE_KEYS.lastTicket, transaction);
  };

  const removeConfirmedTransactionBackup = (transactionId) => {
    const id = String(transactionId || "").trim();
    if (!id) return;
    const backup = readCachedArray(STORAGE_KEYS.localTransactionsBackup);
    const next = backup.filter((item) => String(item?.transaction_id || "").trim() !== id);
    if (next.length !== backup.length) writeJson(STORAGE_KEYS.localTransactionsBackup, next);
  };

  const upsertLocalMouvementsStock = (movements) => {
    if (!Array.isArray(movements) || movements.length === 0) return;

    const current = readCachedArray(STORAGE_KEYS.mouvementsStock);
    const byId = new Map();

    current.forEach((movement) => {
      const id = String(movement.mouvement_stock_id || "").trim();
      if (id) byId.set(id, movement);
    });

    movements.forEach((movement) => {
      const id = String(movement.mouvement_stock_id || "").trim();
      if (id) byId.set(id, movement);
    });

    const next = [...byId.values()];
    const filtered = window.LugdurumSalesCacheCleanup?.filterStockMovements?.({
      movements: next,
      stockMissions: state.missionsStock,
      days: state.journees,
      // L'absence d'une opération dans la file et le lien explicite vers une
      // mission terminée sont requis avant de compacter l'ancien cache.
      serverConfirmed: true
    });
    if (!filtered) return;
    state.mouvementsStock = filtered;
    writeCachedArray(STORAGE_KEYS.mouvementsStock, filtered);
  };

  const getSourceForPayment = ({ provider = "" } = {}) => {
    if (state.paymentMode === "MIXTE") return provider === "SUMUP" ? "WEBAPP_MIXTE_SUMUP" : "WEBAPP_MIXTE";
    if (state.paymentMode === "VIR") return "WEBAPP_VIREMENT";
    if (state.paymentMode === "ESP") return "WEBAPP_ESPECES";
    if (state.paymentMode === "CHQ") return "WEBAPP_CHEQUE";
    if (state.paymentMode === "CB" && provider === "SUMUP") return "SUMUP";
    if (state.paymentMode === "CB") return "WEBAPP_CB_MANUEL";
    return "MANUEL";
  };

  const buildSaleLines = (transactionId, { provider = "" } = {}) => {
    const lines = [];
    const createdAt = new Date().toISOString();

    state.ticketItems.forEach((item) => {
      if (item.type === "bottle") {
        lines.push({
          ligne_id: `${transactionId}_L${String(lines.length + 1).padStart(2, "0")}`,
          transaction_id: transactionId,
          mission_id: state.journeeActive.event_id || "",
          stock_mission_id: state.journeeActive.mission_id,
          journee_id: state.journeeActive.journee_id,
          sku_id: item.sku_id,
          parfum_code: item.parfum_code,
          parfum_nom: item.parfum_nom,
          format_cl: item.format_cl,
          quantite: item.quantite,
          prix_unitaire_ttc: item.prix_unitaire_ttc,
          prix_unitaire_ht: item.prix_unitaire_ht,
          taux_tva: item.taux_tva || 0,
          montant_tva_ligne: 0,
          total_catalogue_ligne_ttc: formatAmount(item.quantite * item.prix_unitaire_ttc),
          total_catalogue_ligne_ht: formatAmount(item.quantite * item.prix_unitaire_ht),
          cout_unitaire: 0,
          marge_brute_ligne: 0,
          source: getSourceForPayment({ provider }),
          note: item.offert
            ? "Cadeau · bouteille 20 cL offerte (0 €)"
            : item.offre_id ? `Offre : ${item.offre_id}` : "Bouteille à l’unité · prix saisi",
          created_at: createdAt,
          updated_at: createdAt
        });
        return;
      }

      if (item.type === "box") {
        const counts = item.composition.reduce((map, product) => {
          const current = map.get(product.sku_id) || {
            product,
            qty: 0
          };

          current.qty += 1;
          map.set(product.sku_id, current);
          return map;
        }, new Map());

        const supplementCode = item.supplement_parfum_code || "";
        const supplementCount = supplementCode
          ? item.composition.filter((product) => product.parfum_code === supplementCode).length
          : 0;

        const baseUnitPriceTtc = item.base_price / item.box_size;
        const baseUnitPriceHt = item.base_price_ht / item.box_size;

        const surchargePerSupplement =
          supplementCount > 0 ? item.supplement_ttc / supplementCount : 0;

        [...counts.values()].forEach(({ product, qty }) => {
          const hasSupplement = product.parfum_code === supplementCode;
          const unitPriceTtc = baseUnitPriceTtc + (hasSupplement ? surchargePerSupplement : 0);
          const unitPriceHt = baseUnitPriceHt + (hasSupplement ? surchargePerSupplement : 0);

          const totalLineTtc = unitPriceTtc * qty;
          const totalLineHt = unitPriceHt * qty;

          lines.push({
            ligne_id: `${transactionId}_L${String(lines.length + 1).padStart(2, "0")}`,
            transaction_id: transactionId,
            mission_id: state.journeeActive.event_id || "",
            stock_mission_id: state.journeeActive.mission_id,
            journee_id: state.journeeActive.journee_id,
            sku_id: product.sku_id,
            parfum_code: product.parfum_code,
            parfum_nom: product.parfum_nom,
            format_cl: product.format_cl,
            quantite: qty,
            prix_unitaire_ttc: formatAmount(unitPriceTtc),
            prix_unitaire_ht: formatAmount(unitPriceHt),
            taux_tva: item.taux_tva || 0,
            montant_tva_ligne: 0,
            total_catalogue_ligne_ttc: formatAmount(totalLineTtc),
            total_catalogue_ligne_ht: formatAmount(totalLineHt),
            cout_unitaire: 0,
            marge_brute_ligne: 0,
            source: getSourceForPayment({ provider }),
            note: `${item.label} · ${item.composition.map((p) => p.parfum_code).join(" ")}`,
            created_at: createdAt,
            updated_at: createdAt
          });
        });
      }
    });

    return lines;
  };

  const buildStockMovementId = (line) =>
    `MVT_${line.ligne_id}_VENTE`;

  const buildStockMovementsFromTransaction = (transaction) => {
    const lines = Array.isArray(transaction?.lignes) ? transaction.lignes : [];
    const now = new Date().toISOString();

    return lines
      .filter((line) => toNumber(line.quantite, 0) > 0)
      .map((line) => ({
        mouvement_stock_id: buildStockMovementId(line),
        date_heure: transaction.date_heure || now,
        mission_id: transaction.mission_id,
        stock_mission_id: transaction.stock_mission_id || transaction.mission_id,
        journee_id: transaction.journee_id,
        type_mouvement: MOVEMENT_TYPE.VENTE,
        sens: MOVEMENT_SENS.SORTIE,
        sku_id: line.sku_id,
        parfum_code: line.parfum_code || "",
        parfum_nom: line.parfum_nom || "",
        format_cl: line.format_cl || "",
        quantite: toNumber(line.quantite, 0),
        source: transaction.source || getSourceForPayment(),
        source_id: transaction.transaction_id,
        transaction_id: transaction.transaction_id,
        ligne_id: line.ligne_id,
        statut: transaction.statut === "validee" ? "valide" : transaction.statut,
        note: line.note || "",
        user_id: transaction.user_id,
        created_at: line.created_at || now,
        updated_at: now
      }));
  };

  const buildBatchOperation = ({ sheet, sheetKey, keyField, row }) => ({
    action: "upsert",
    type: "upsert",

    sheetKey,
    sheet_key: sheetKey,

    sheet,
    sheet_name: sheet,
    sheetName: sheet,

    key: keyField,
    key_field: keyField,
    keyField,

    row,
    data: row
  });

  const saveStockMovementsToApi = async (movements) => {
    if (!Array.isArray(movements) || movements.length === 0) {
      return {
        skipped: true,
        mouvements_count: 0
      };
    }

    if (!hasApi()) {
      throw new Error("lugdurum-api.js n’est pas chargé.");
    }

    if (typeof api().batchUpsert !== "function") {
      throw new Error("LugdurumAPI.batchUpsert() est indisponible pour écrire les mouvements de stock.");
    }

    const operations = movements.map((movement) =>
      buildBatchOperation({
        sheet: SHEETS.mouvementsStock,
        sheetKey: "mouvementsStock",
        keyField: "mouvement_stock_id",
        row: movement
      })
    );

    const result = await api().batchUpsert(operations);
    try {
      upsertLocalMouvementsStock(movements);
      return result;
    } catch (cacheError) {
      console.warn("Mouvements stock confirmés par l’API ; cache local indisponible.", cacheError);
      return { result, local_cache_error: cacheError?.message || "Écriture locale refusée" };
    }
  };

  const createLocalTransactionId = () => {
    const unique = window.crypto && typeof window.crypto.randomUUID === "function"
      ? window.crypto.randomUUID()
      : Math.random().toString(36).slice(2, 12);
    return `TX_${Date.now()}_${unique}`;
  };

  const buildTransaction = ({
    provider = "",
    paymentStatus = "PAYE",
    status = "validee",
    foreignTxId = ""
  } = {}) => {
    const mixed = state.paymentMode === "MIXTE" ? state.mixedPayment : null;
    const originalMixed = mixed?.originalTransaction || null;
    const transactionId = mixed?.transactionId || foreignTxId || createLocalTransactionId();
    const totalCatalogue = originalMixed ? toNumber(originalMixed.total_catalogue_ttc, getTicketTotal()) : getTicketTotal();
    const enteredCents = getEnteredTotalCents();
    if (enteredCents === null) throw new Error("Montant de vente invalide.");
    const totalEncaisse = centsToAmount(enteredCents);
    const plannedOrPaid = mixed ? {
      especes: centsToAmount(mixed.cashCents),
      cheque: centsToAmount(mixed.chequeCents),
      cb: centsToAmount(mixed.cbCents)
    } : null;
    const mixedActualCents = mixed
      ? mixed.cashCents + mixed.chequeCents + (paymentStatus === "PAYE" ? mixed.cbCents : 0)
      : 0;
    const actualTotal = mixed ? centsToAmount(mixedActualCents) : totalEncaisse;

    const createdAt = new Date().toISOString();

    const transaction = {
      ...(originalMixed || {}),
      transaction_id: transactionId,
      date_heure: originalMixed?.date_heure || createdAt,
      mission_id: originalMixed?.mission_id || state.journeeActive.event_id || "",
      stock_mission_id: originalMixed?.stock_mission_id || state.journeeActive.mission_id,
      journee_id: originalMixed?.journee_id || state.journeeActive.journee_id,
      user_id: originalMixed?.user_id || state.journeeActive.user_id,
      mode_paiement: state.paymentMode,
      paiement_provider: provider,
      paiement_statut: paymentStatus,
      sumup_foreign_tx_id: provider === "SUMUP" ? foreignTxId : "",
      source: direct ? "VENTE_DIRECTE" : getSourceForPayment({ provider }),
      ...(direct ? { direct_meta: directMeta() } : {}),
      source_id: provider === "SUMUP" ? foreignTxId : "",
      total_catalogue_ttc: formatAmount(totalCatalogue),
      total_catalogue_ht: formatAmount(totalCatalogue),
      total_tva: 0,
      total_encaisse_ttc: formatAmount(actualTotal),
      montant_esp: mixed ? plannedOrPaid.especes : undefined,
      montant_cb: mixed ? (paymentStatus === "PAYE" ? plannedOrPaid.cb : 0) : undefined,
      montant_chq: mixed ? plannedOrPaid.cheque : undefined,
      paiement_repartition_prevue_json: mixed ? JSON.stringify(plannedOrPaid) : "",
      remise_totale: formatAmount(totalCatalogue - actualTotal),
      motif_remise: totalCatalogue !== actualTotal ? "Montant encaissé modifié" : "",
      statut: status,
      note: "",
      detail_ticket: JSON.stringify(state.ticketItems),
      created_at: originalMixed?.created_at || createdAt,
      updated_at: createdAt,
      lignes: []
    };

    transaction.lignes = Array.isArray(originalMixed?.lignes) && originalMixed.lignes.length
      ? originalMixed.lignes
      : buildSaleLines(transactionId, { provider });
    if (direct) {
      transaction.lignes = transaction.lignes.map(line => {
        const cost = Number(findProductBySku(line.sku_id)?.cout_revient || 0);
        return { ...line, cout_unitaire:cost || "",
          marge_brute_ligne:cost ? Math.round((Number(line.total_catalogue_ligne_ttc || 0)-cost*Number(line.quantite))*100)/100 : "" };
      });
      // Un coffret réparti entre plusieurs parfums peut arrondir chaque ligne.
      // Rattacher le centime résiduel à la dernière ligne conserve le total du panier.
      const lines = transaction.lignes;
      if (lines.length) {
        const sum = lines.reduce((n,l) => n + Math.round(Number(l.total_catalogue_ligne_ttc || 0)*100),0);
        const delta = Math.round(totalCatalogue*100) - sum;
        const last = lines[lines.length-1];
        last.total_catalogue_ligne_ttc = (Math.round(Number(last.total_catalogue_ligne_ttc || 0)*100)+delta)/100;
        if (last.cout_unitaire) last.marge_brute_ligne = Math.round((last.total_catalogue_ligne_ttc-last.cout_unitaire*last.quantite)*100)/100;
      }
    }

    return transaction;
  };

  const saveVenteRapideBundleToApi = async (transaction, movements) => {
    const payload = {
      transaction,
      mouvements_stock: movements,
      mouvementsStock: movements
    };

    if (typeof api().saveVenteRapideBundle === "function") {
      return api().saveVenteRapideBundle(payload);
    }

    if (typeof api().post === "function") {
      return api().post("saveVenteRapideBundle", payload);
    }

    throw new Error("saveVenteRapideBundle indisponible.");
  };

  const assertCompleteRemoteBundle = (result, transaction, movements) => {
    if (result?.queued || result?.remote_acknowledgement !== true) return;
    const expectedLines = Array.isArray(transaction?.lignes) ? transaction.lignes.length : 0;
    const expectedMovements = Array.isArray(movements) ? movements.length : 0;
    if (String(result.remote_transaction_id || "") !== String(transaction?.transaction_id || "") ||
        Number(result.remote_lignes_count) !== expectedLines ||
        Number(result.remote_mouvements_stock_count) !== expectedMovements) {
      const error = new Error("Réponse serveur incomplète : transaction, lignes ou mouvements non tous confirmés. Le ticket reste conservé pour une reprise avec les mêmes identifiants.");
      error.server_uncertain = true;
      throw error;
    }
  };

  const saveTransactionToApi = async (transaction) => {
    if (transaction.source === "VENTE_DIRECTE") {
      const payload = window.LugdurumDirect.bundle(transaction, transaction.direct_meta);
      return { transaction: await api().queueVenteDirecte("saveVenteDirecte", payload), direct: true };
    }
    if (transaction?.mode_paiement === "MIXTE") await ensureMixedBackendCapability();
    const pendingSumup = getPendingSumup();
    const confirmingSavedSumup = Boolean(
      pendingSumup?.transaction?.transaction_id &&
      String(pendingSumup.transaction.transaction_id) === String(transaction?.transaction_id || "")
    );
    const confirmingMixedPartial = transaction?.mode_paiement === "MIXTE" && isSameMixedPartialContext(transaction);
    if (!direct && !confirmingSavedSumup && !confirmingMixedPartial && !activeDayIsToday()) {
      throw new Error("Vente bloquée : la journée active ne correspond plus à la date française. Le ticket reste conservé.");
    }
    if (!confirmingSavedSumup && state.journeeActive?.can_sell !== true) {
      throw new Error("Vente bloquée : vendeur non autorisé, journée en consultation ou stock non associé.");
    }
    if (!transactionHasValidContext(transaction)) {
      throw new Error("Transaction bloquée : mission_id ou journee_id manquant.");
    }

    if (!hasApi()) {
      throw new Error("lugdurum-api.js n’est pas chargé.");
    }

    const movements = buildStockMovementsFromTransaction(transaction);

    if (transaction.statut === "validee") {
      try {
        const result = await saveVenteRapideBundleToApi(transaction, movements);
        assertCompleteRemoteBundle(result, transaction, movements);
        const remotelyConfirmed = result?.queued !== true && result?.remote_acknowledgement === true &&
          String(result?.remote_transaction_id || "") === String(transaction.transaction_id || "") &&
          Number(result?.remote_lignes_count) === (Array.isArray(transaction.lignes) ? transaction.lignes.length : 0) &&
          Number(result?.remote_mouvements_stock_count) === movements.length;

        let localCacheError = "";
        try { upsertLocalMouvementsStock(movements); }
        catch (error) { localCacheError = error?.message || "Cache mouvements indisponible"; }
        try {
          if (remotelyConfirmed) removeConfirmedTransactionBackup(transaction.transaction_id);
          else saveLocalTransactionBackup(transaction);
        }
        catch (error) { localCacheError = [localCacheError, error?.message || "Cache transaction indisponible"].filter(Boolean).join(" · "); }

        return {
          transaction: result,
          mouvements_stock_count: movements.length,
          bundle: true,
          local_cache_error: localCacheError
        };
      } catch (error) {
        const message = String(error?.message || "");

        if (transaction?.mode_paiement === "MIXTE") throw error;
        if (
          !message.includes("Action POST inconnue") &&
          !message.includes("saveVenteRapideBundle indisponible")
        ) {
          throw error;
        }

        console.warn(
          "saveVenteRapideBundle indisponible, fallback saveTransaction + batchUpsert utilisé.",
          error
        );
      }
    }

    if (typeof api().saveTransaction !== "function") {
      throw new Error("LugdurumAPI.saveTransaction() est indisponible.");
    }

    const result = await api().saveTransaction(transaction);

    let movementResult = null;
    if (transaction.statut === "validee") {
      movementResult = await saveStockMovementsToApi(movements);
    }

    let localCacheError = movementResult?.local_cache_error || "";
    try { saveLocalTransactionBackup(transaction); }
    catch (error) { localCacheError = [localCacheError, error?.message || "Cache transaction indisponible"].filter(Boolean).join(" · "); }

    return {
      transaction: result,
      mouvements_stock_count: movements.length,
      bundle: false,
      local_cache_error: localCacheError
    };
  };

  const getSumupAffiliateKey = () => {
    return (
      localStorage.getItem(STORAGE_KEYS.sumupAffiliateKey) ||
      SUMUP_CONFIG.affiliateKey ||
      ""
    ).trim();
  };

  const buildForeignTxId = () => {
    // Conserver le format deja utilise par SumUp tant que la verification
    // automatique n'est pas activee. Evite de changer le Payment Switch
    // historique simplement en livrant le pilote desactive.
    if (!SUMUP_CONFIG.verificationEnabled ||
        !window.crypto || typeof window.crypto.randomUUID !== "function") {
      return `LUG_${Date.now()}_${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    }

    // Seul le mode de verification API emploie la reference UUID longue.
    return `LUG_${Date.now()}_${window.crypto.randomUUID().toUpperCase()}`;
  };

  const buildCallbackUrl = (status, foreignTxId) => {
    const url = new URL(window.location.href);
    url.searchParams.set("sumup_callback", status);
    url.searchParams.set("foreign_tx_id", foreignTxId);
    return url.toString();
  };

  const buildSumupUrl = (transaction, foreignTxId) => {
    const affiliateKey = getSumupAffiliateKey();
    const params = new URLSearchParams();

    let mixedPlanned = {};
    if (transaction.mode_paiement === "MIXTE") {
      try { mixedPlanned = JSON.parse(transaction.paiement_repartition_prevue_json || "{}"); } catch { mixedPlanned = {}; }
    }
    const sumupAmount = transaction.mode_paiement === "MIXTE"
      ? toNumber(mixedPlanned.cb, toNumber(transaction.montant_cb, 0))
      : toNumber(transaction.total_encaisse_ttc, 0);
    params.set("amount", formatAmountInput(sumupAmount));
    params.set("currency", SUMUP_CONFIG.currency);
    params.set("affiliate-key", affiliateKey);
    params.set("title", `${SUMUP_CONFIG.titlePrefix} - Ticket`);
    params.set("foreign-tx-id", foreignTxId);

    if (SUMUP_CONFIG.callbackEnabled) {
      params.set("callbacksuccess", buildCallbackUrl("success", foreignTxId));
      params.set("callbackfail", buildCallbackUrl("failed", foreignTxId));
    }

    return `sumupmerchant://pay/1.0?${params.toString()}`;
  };

  const getPendingSumup = () => {
    const value = readJson(STORAGE_KEYS.sumupPending, null);
    return value && typeof value === "object" ? value : null;
  };

  const setPendingSumup = (payload) => {
    const serialized = JSON.stringify(payload);
    try {
      localStorage.setItem(STORAGE_KEYS.sumupPending, serialized);
      return localStorage.getItem(STORAGE_KEYS.sumupPending) === serialized;
    } catch (error) {
      error.storageKey = STORAGE_KEYS.sumupPending;
      if (isQuotaStorageError(error)) {
        window.LugdurumSalesCacheCleanup?.reportStorageFailure?.({
          key: STORAGE_KEYS.sumupPending, stage: "sumup-prelaunch-pending",
          error: error?.message || error, recovery: "will-attempt"
        });
      }
      throw error;
    }
  };

  const isQuotaStorageError = (error) =>
    window.LugdurumSalesCacheCleanup?.isQuotaException?.(error) === true ||
    String(error?.name || "").toLowerCase() === "quotaexceedederror" ||
    String(error?.name || "").toLowerCase() === "ns_error_dom_quota_reached" ||
    Number(error?.code) === 22 || Number(error?.code) === 1014 ||
    (() => {
      const message = String(error?.message || "").toLowerCase();
      return message.includes("quota") && (message.includes("exceed") || message.includes("full"));
    })();

  const persistPendingSumup = (payload) => {
    try {
      const saved = setPendingSumup(payload);
      try { window.LugdurumSalesCacheCleanup?.ensureReserve?.(); } catch { /* Best effort. */ }
      return saved;
    } catch (error) {
      const quota = isQuotaStorageError(error);
      const cleanup = window.LugdurumSalesCacheCleanup;
      if (!quota || typeof cleanup?.recoverImmediate !== "function") throw error;
      const recovered = cleanup.recoverImmediate();
      const reserveReleased = cleanup.releaseReserve?.() === true;
      const reclaimed = Boolean(recovered?.removedBytes > 0 || recovered?.changedKeys?.length);
      if (!reclaimed && !reserveReleased) {
        cleanup.reportStorageFailure?.({
          key: STORAGE_KEYS.sumupPending, stage: "sumup-prelaunch-pending",
          error: error?.message || error, recovery: recovered?.reason || "no-safe-space-reclaimed"
        });
        throw error;
      }
      try {
        const saved = setPendingSumup(payload);
        if (!saved || localStorage.getItem(STORAGE_KEYS.sumupPending) !== JSON.stringify(payload)) {
          throw new Error("Relecture de la tentative SumUp incohérente.");
        }
        try { cleanup.ensureReserve?.(); } catch { /* The ticket stays durable if reserve rebuild is still impossible. */ }
        cleanup.reportStorageFailure?.({
          key: STORAGE_KEYS.sumupPending, stage: "sumup-prelaunch-pending",
          error: error?.message || error,
          recovery: reserveReleased ? "reserve-released-retried" : "cache-compacted-retried"
        });
        return true;
      } catch (retryError) {
        cleanup.reportStorageFailure?.({
          key: STORAGE_KEYS.sumupPending, stage: "sumup-prelaunch-pending",
          error: retryError?.message || retryError, recovery: "retry-failed"
        });
        throw retryError;
      }
    }
  };

  const persistCriticalSaleAttempt = async (record) => {
    const write = () => {
      const serialized = JSON.stringify(record);
      localStorage.setItem(STORAGE_KEYS.saleAttempt, serialized);
      return localStorage.getItem(STORAGE_KEYS.saleAttempt) === serialized;
    };
    try {
      if (!write()) throw new Error("Relecture de la tentative de vente incohérente.");
      return true;
    } catch (error) {
      const quota = isQuotaStorageError(error);
      if (quota) {
        window.LugdurumSalesCacheCleanup?.reportStorageFailure?.({
          key: STORAGE_KEYS.saleAttempt, stage: "sale-before-api-write",
          error: error?.message || error, recovery: "will-attempt"
        });
      }
      const cleanup = window.LugdurumSalesCacheCleanup;
      if (!quota || typeof cleanup?.recoverImmediate !== "function") throw error;
      const recovered = cleanup.recoverImmediate();
      const reserveReleased = cleanup.releaseReserve?.() === true;
      if (!(recovered?.removedBytes > 0 || recovered?.changedKeys?.length) && !reserveReleased) throw error;
      try {
        const saved = write();
        cleanup.ensureReserve?.();
        cleanup.reportStorageFailure?.({
          key: STORAGE_KEYS.saleAttempt, stage: "sale-before-api-write",
          error: error?.message || error,
          recovery: saved ? reserveReleased ? "reserve-released-and-retried" : "space-reclaimed-and-retried" : "retry-readback-failed"
        });
        if (!saved) throw new Error("Relecture de la tentative de vente incohérente.");
        return true;
      } catch (retryError) {
        cleanup.reportStorageFailure?.({
          key: STORAGE_KEYS.saleAttempt, stage: "sale-before-api-write",
          error: retryError?.message || retryError, recovery: "retry-failed"
        });
        throw retryError;
      }
    }
  };

  const restoreCriticalSaleAttempt = () => {
    if (getPendingSumup()) return false;
    const record = readJson(STORAGE_KEYS.saleAttempt, null);
    if (!record?.transaction?.transaction_id) return false;
    const detail = record.transaction.detail_ticket;
    if (!Array.isArray(detail) && typeof detail !== "string") return false;
    restoreTicketFromTransaction(record.transaction);
    state.failedTicket = { fingerprint: record.fingerprint || "", transaction: record.transaction };
    setStatus("Une vente précédente reste à confirmer. Le ticket et son identifiant ont été restaurés : réessaie sans modifier le panier.", "isError");
    return true;
  };

  const clearPendingSumup = () => {
    try { localStorage.removeItem(STORAGE_KEYS.sumupPending); }
    catch (error) { console.warn("Le paiement SumUp est durablement en file ; marqueur local conservé.", error); }
    resetSumupVerification();
  };

  const showSumupConfirm = (pending, message = "") => {
    if (!pending || !pending.transaction || !els.sumupConfirmOverlay) return;

    els.sumupConfirmOverlay.classList.remove("isConfirmed", "isApiVerified");
    if (els.sumupConfirmTitle) els.sumupConfirmTitle.textContent = "Paiement SumUp en cours";
    if (els.sumupSuccessHero) els.sumupSuccessHero.hidden = true;
    if (els.sumupPendingActions) els.sumupPendingActions.hidden = false;
    if (els.sumupSuccessActions) els.sumupSuccessActions.hidden = true;

    if (els.sumupConfirmSuccessBtn) {
      els.sumupConfirmSuccessBtn.textContent = "Confirmer manuellement";
      els.sumupConfirmSuccessBtn.disabled = state.saveInProgress || state.sumupManualBlocked;
    }

    let sumupAmount = pending.transaction.total_encaisse_ttc;
    if (pending.transaction.mode_paiement === "MIXTE") {
      try { sumupAmount = JSON.parse(pending.transaction.paiement_repartition_prevue_json || "{}").cb; } catch { sumupAmount = pending.transaction.montant_cb; }
    }
    els.sumupPendingAmount.textContent = formatCurrency(sumupAmount);
    els.sumupPendingReference.textContent =
      pending.foreign_tx_id ? `Réf. ${pending.foreign_tx_id}` : "Référence SumUp en attente";

    els.sumupConfirmText.textContent =
      message ||
      "Vérification SumUp en cours. Si le paiement est bien confirmé dans SumUp, la confirmation manuelle reste possible.";

    els.sumupConfirmOverlay.hidden = false;
  };

  // L'API SumUp prouve le paiement ; Google Sheets peut encore être
  // en attente. Ne jamais confondre ces deux validations.
  const showSumupSuccess = (transaction, { apiVerified = false, pendingCount = 0 } = {}) => {
    if (!els.sumupConfirmOverlay) return;

    els.sumupConfirmOverlay.classList.add("isConfirmed");
    els.sumupConfirmOverlay.classList.toggle("isApiVerified", apiVerified);
    if (els.sumupConfirmTitle) {
      els.sumupConfirmTitle.textContent = apiVerified
        ? "PAIEMENT VALIDÉ !"
        : "Paiement confirmé";
    }
    if (els.sumupSuccessHero) els.sumupSuccessHero.hidden = false;
    if (els.sumupPendingActions) els.sumupPendingActions.hidden = true;
    if (els.sumupSuccessActions) els.sumupSuccessActions.hidden = false;

    els.sumupPendingAmount.textContent = formatCurrency(transaction.total_encaisse_ttc);
    els.sumupPendingReference.textContent = `Réf. ${transaction.transaction_id}`;
    els.sumupConfirmText.textContent = apiVerified
      ? "Paiement vérifié par SumUp. Ticket sauvegardé sur cet appareil." +
        (pendingCount ? " Synchronisation Google Sheets en cours." : " Synchronisation Google Sheets terminée.")
      : "Paiement confirmé manuellement dans Lugdurum." +
        (pendingCount ? " Synchronisation Google Sheets en cours." : " Ticket enregistré dans Google Sheets.");
    els.sumupConfirmOverlay.hidden = false;
  };

  const hideSumupConfirm = () => {
    if (els.sumupConfirmOverlay) {
      els.sumupConfirmOverlay.hidden = true;
    }
  };

  const restoreTicketFromTransaction = (transaction) => {
    try {
      state.ticketItems = Array.isArray(transaction.detail_ticket)
        ? transaction.detail_ticket
        : JSON.parse(transaction.detail_ticket || "[]");
    } catch {
      state.ticketItems = [];
    }

    state.draftPack = [];
    state.paymentMode = transaction.mode_paiement || "CB";
    if (state.paymentMode === "MIXTE") {
      let planned = {};
      try { planned = JSON.parse(transaction.paiement_repartition_prevue_json || "{}"); } catch { planned = {}; }
      state.mixedPayment = {
        cashCents: moneyToCents(planned.especes ?? transaction.montant_esp ?? 0) || 0,
        cbCents: moneyToCents(planned.cb ?? transaction.montant_cb ?? 0) || 0,
        chequeCents: moneyToCents(planned.cheque ?? transaction.montant_chq ?? 0) || 0,
        externalCb: transaction.paiement_provider === "EXTERNE",
        transactionId: transaction.transaction_id,
        originalTransaction: { ...transaction }
      };
    } else state.mixedPayment = null;
    state.amountManuallyEdited = true;
    els.amountPaidInput.value = formatAmountInput(transaction.total_encaisse_ttc || 0);
  };

  let sumupVerificationTimer = null;
  let sumupVerificationPromise = null;
  let sumupVerificationAttempts = 0;
  let sumupVerificationCurrentId = "";
  let sumupVerificationStopped = false;
  let sumupVerificationStartedAt = 0;

  const resetSumupVerification = () => {
    if (sumupVerificationTimer) window.clearTimeout(sumupVerificationTimer);
    sumupVerificationTimer = null;
    sumupVerificationAttempts = 0;
    sumupVerificationCurrentId = "";
    sumupVerificationStopped = false;
    sumupVerificationStartedAt = 0;
  };

  const scheduleSumupVerification = (delayMs = SUMUP_CONFIG.verificationRetryMs) => {
    if (sumupVerificationTimer || sumupVerificationStopped ||
        sumupVerificationAttempts >= SUMUP_CONFIG.verificationMaxAttempts) return;
    sumupVerificationTimer = window.setTimeout(() => {
      sumupVerificationTimer = null;
      verifyPendingSumup();
    }, Math.max(350, Math.min(3000, delayMs)));
  };

  const verifyPendingSumup = async () => {
    if (!SUMUP_CONFIG.verificationEnabled || state.saveInProgress ||
        navigator.onLine === false ||
        document.visibilityState === "hidden" ||
        !hasApi() || typeof api().verifySumupPayment !== "function") return;
    if (sumupVerificationPromise || sumupVerificationStopped) return;

    const pending = getPendingSumup();
    if (!pending?.transaction || !pending.foreign_tx_id) return;
    if (!/^LUG_[0-9]{13}_[0-9A-F]{8}-[0-9A-F-]{27}$/.test(pending.foreign_tx_id)) {
      showSumupConfirm(pending, "Ancienne référence SumUp : utilise la confirmation manuelle.");
      return;
    }

    if (sumupVerificationCurrentId !== pending.foreign_tx_id) {
      resetSumupVerification();
      sumupVerificationCurrentId = pending.foreign_tx_id;
    }
    if (sumupVerificationAttempts >= SUMUP_CONFIG.verificationMaxAttempts) return;

    sumupVerificationAttempts++;
    const expectedId = pending.foreign_tx_id;
    const requestStartedAt = Date.now();
    if (!sumupVerificationStartedAt) sumupVerificationStartedAt = requestStartedAt;
    showSumupConfirm(pending, "Vérification du paiement auprès de SumUp… (" +
      sumupVerificationAttempts + "/" + SUMUP_CONFIG.verificationMaxAttempts +
      "). La confirmation manuelle reste disponible.");

    let expectedAmount = pending.transaction.total_encaisse_ttc;
    if (pending.transaction.mode_paiement === "MIXTE") {
      try { expectedAmount = JSON.parse(pending.transaction.paiement_repartition_prevue_json || "{}").cb; } catch { expectedAmount = pending.transaction.montant_cb; }
    }
    sumupVerificationPromise = api().verifySumupPayment({
      foreignTxId: expectedId,
      amount: expectedAmount,
      currency: SUMUP_CONFIG.currency
    });

    try {
      const result = await sumupVerificationPromise;
      const requestMs = Date.now() - requestStartedAt;
      const timing = result?.timing || null;
      const sumupMs = Number(timing?.sumup_fetch_ms);
      const backendMs = Number(timing?.apps_script_ms);
      const backendTiming = timing && timing.sumup_fetch_ms !== null &&
        Number.isFinite(sumupMs) && Number.isFinite(backendMs)
          ? " (SumUp " + (sumupMs / 1000).toFixed(1).replace(".", ",") +
            " s, Apps Script " + (backendMs / 1000).toFixed(1).replace(".", ",") + " s)"
          : "";
      const current = getPendingSumup();
      if (!current || current.foreign_tx_id !== expectedId || state.saveInProgress || sumupVerificationStopped) return;

      if (result?.verified === true && result?.status === "SUCCESSFUL" &&
          result?.foreign_tx_id === expectedId) {
        sumupVerificationStopped = true;
        showSumupConfirm(current, "Paiement confirmé par SumUp. Enregistrement du ticket…");
        await confirmSumupSuccess(result);
        return;
      }

      const status = String(result?.status || "").toUpperCase();
      if (status === "MISMATCH") {
        sumupVerificationStopped = true;
        state.sumupManualBlocked = true;
        showSumupConfirm(current, "Attention : montant, devise, compte ou référence incohérents. " +
          "Aucun ticket automatique créé. Vérifie dans SumUp avant toute confirmation.");
      } else if (["FAILED", "CANCELLED", "REFUNDED", "CHARGEBACK"].includes(status)) {
        sumupVerificationStopped = true;
        state.sumupManualBlocked = true;
        current.sumup_resolution_status = status;
        current.sumup_resolved_at = new Date().toISOString();
        setPendingSumup(current);
        showSumupConfirm(current, "SumUp signale : " + status +
          ". Aucune vente automatique enregistrée.");
      } else if (["UNSUPPORTED_ID", "INVALID_REQUEST", "NOT_CONFIGURED", "NOT_AUTHORIZED"].includes(status)) {
        sumupVerificationStopped = true;
        showSumupConfirm(current, "Vérification impossible avec cette référence ; " +
          "confirmation manuelle disponible.");
      } else if (sumupVerificationAttempts < SUMUP_CONFIG.verificationMaxAttempts) {
        const notIndexed = status === "NOT_FOUND";
        const awaiting = status === "PENDING" || status === "IN_PROGRESS";
        const reason = notIndexed
          ? "Transaction encore absente de l'API SumUp"
          : awaiting
            ? "Paiement encore en attente dans l'API SumUp"
            : "Réponse de vérification SumUp : " + (status || "INCONNU");
        showSumupConfirm(
          current,
          reason + " (tentative " + sumupVerificationAttempts + "/" +
          SUMUP_CONFIG.verificationMaxAttempts + ", " +
          (requestMs / 1000).toFixed(1).replace(".", ",") +
          " s)" + backendTiming + ". Nouvelle tentative automatique… Tu peux confirmer manuellement si SumUp affiche déjà le règlement comme validé."
        );
        // Retenter vite après NOT_FOUND (indexation retardée), un peu plus
        // prudemment après erreur du serveur. Ne jamais valider sans SUCCESSFUL.
        scheduleSumupVerification(
          notIndexed || awaiting ? SUMUP_CONFIG.verificationRetryMs : 1100
        );
      } else {
        showSumupConfirm(
          current,
          "Vérification automatique terminée sans succès (dernier statut : " +
          (status || "INCONNU") + ", en " +
          ((Date.now() - sumupVerificationStartedAt) / 1000).toFixed(1).replace(".", ",") +
          " s)" + backendTiming + ". Vérifie le résultat dans SumUp avant toute confirmation manuelle."
        );
      }
    } catch (error) {
      const current = getPendingSumup();
      if (current?.foreign_tx_id === expectedId && !sumupVerificationStopped) {
        const requestMs = Date.now() - requestStartedAt;
        const hasRetry = sumupVerificationAttempts < SUMUP_CONFIG.verificationMaxAttempts;
        showSumupConfirm(
          current,
          "Vérification SumUp momentanément indisponible (" +
          String(error?.message || "réseau") + ", tentative " +
          sumupVerificationAttempts + "/" + SUMUP_CONFIG.verificationMaxAttempts +
          ", " + (requestMs / 1000).toFixed(1).replace(".", ",") + " s)." +
          (hasRetry ? " Nouvelle tentative automatique…" : " Dernière tentative terminée.") +
          " Si SumUp confirme le paiement, tu peux le valider manuellement."
        );
        if (hasRetry) scheduleSumupVerification(900);
      }
    } finally {
      sumupVerificationPromise = null;
    }
  };

  const checkPendingSumup = (message = "") => {
    const pending = getPendingSumup();
    if (!pending) return;
    showSumupConfirm(pending, message);
    if (SUMUP_CONFIG.verificationEnabled && !message) {
      verifyPendingSumup();
    }
  };

  const handleSumupCallbackParams = () => {
    const url = new URL(window.location.href);
    const callbackStatus =
      url.searchParams.get("sumup_callback") ||
      url.searchParams.get("smp-status") ||
      "";

    const foreignTxId =
      url.searchParams.get("foreign_tx_id") ||
      url.searchParams.get("foreign-tx-id") ||
      "";

    if (!callbackStatus) return;

    const pending = getPendingSumup();

    if (pending) {
      pending.callback_status = callbackStatus;
      pending.callback_foreign_tx_id = foreignTxId;
      pending.updated_at = new Date().toISOString();
      setPendingSumup(pending);

      if (callbackStatus === "success") {
        showSumupConfirm(
          pending,
          "SumUp indique un paiement réussi. Confirme pour enregistrer le ticket dans Lugdurum."
        );
      } else {
        showSumupConfirm(
          pending,
          "SumUp indique un paiement non validé. Tu peux annuler ou retourner dans SumUp."
        );
      }
    }

    url.searchParams.delete("sumup_callback");
    url.searchParams.delete("smp-status");
    url.searchParams.delete("foreign_tx_id");
    url.searchParams.delete("foreign-tx-id");

    window.history.replaceState({}, document.title, url.toString());
  };

  const launchSumupPayment = () => {
    if (direct && navigator.onLine === false) { setStatus("SumUp nécessite une connexion. Aucun paiement lancé.", "isError"); return false; }
    if (!hasActiveSalesContext()) {
      showMissingContextStatus();
      return;
    }
    if (!hasSelectedSeller()) {
      showMissingSellerStatus();
      return;
    }

    if (state.ticketItems.length === 0) {
      setStatus("Ajoute au moins un produit avant d’encaisser.", "isError");
      return;
    }
    if (hasUnpricedBottle()) {
      setStatus("Renseigne le prix de chaque 20 cL ou utilise « Offrir 1 ».", "isError");
      return;
    }

    if (state.draftPack.length > 0) {
      setStatus("Tu as un coffret en cours non ajouté au ticket.", "isError");
      return;
    }
    if (getTicketTotal() <= 0) {
      setStatus("Ticket à 0 € : pas de paiement SumUp à lancer. Sélectionne Espèces pour enregistrer le cadeau.", "isError");
      return;
    }

    const affiliateKey = getSumupAffiliateKey();

    if (!affiliateKey) {
      setStatus(
        "Clé SumUp manquante. Renseigne SUMUP_CONFIG.affiliateKey dans vente-rapide.js.",
        "isError"
      );
      return;
    }

    resetSumupVerification();
    state.sumupManualBlocked = false;
    const foreignTxId = buildForeignTxId();
    if (state.paymentMode === "MIXTE" && !state.mixedPayment?.transactionId) {
      state.mixedPayment.transactionId = createLocalTransactionId();
    }
    const transaction = buildTransaction({
      provider: "SUMUP",
      paymentStatus: state.paymentMode === "MIXTE" ? "PARTIELLEMENT_PAYE" : "SUMUP_LANCE",
      status: "paiement_en_attente",
      foreignTxId
    });

    const sumupUrl = buildSumupUrl(transaction, foreignTxId);

    const pending = {
      foreign_tx_id: foreignTxId,
      sumup_url: sumupUrl,
      transaction,
      ticket_fingerprint: getTicketFingerprint(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    state.saveInProgress = true;
    renderPayment();
    setStatus("Sécurisation du ticket avant l’ouverture de SumUp…", "isSuccess");

    const reportLaunchFailure = (error) => {
      setStatus(
        `SumUp n’a pas été ouvert : impossible de sauvegarder la tentative sur cet appareil (${error?.message || "stockage indisponible"}). La vente n’a pas été lancée ; conserve le panier et réessaie après récupération d’espace.`,
        "isError"
      );
      state.saveInProgress = false;
      renderPayment();
      return false;
    };

    let persisted;
    try {
      persisted = persistPendingSumup(pending);
    } catch (error) {
      return reportLaunchFailure(error);
    }

    if (persisted && typeof persisted.then === "function") {
      // La récupération effectue des lectures réseau : l'activation Safari peut
      // expirer. Le ticket est conservé, puis l'utilisateur ouvre SumUp avec
      // le bouton explicite du dialogue, dans un nouveau geste utilisateur.
      return persisted.then((saved) => {
        if (!saved) throw new Error("La tentative SumUp n’a pas été relue après sauvegarde.");
        setStatus(
          "Ticket sécurisé après récupération d’espace. Appuie sur « Retourner dans SumUp » pour ouvrir le terminal.",
          "isSuccess"
        );
        showSumupConfirm(
          pending,
          "Le ticket et sa référence sont conservés. Appuie sur « Retourner dans SumUp » pour ouvrir SumUp."
        );
        return true;
      }).catch(reportLaunchFailure).finally(() => {
        state.saveInProgress = false;
        renderPayment();
      });
    }

    if (!persisted) return reportLaunchFailure(new Error("La tentative SumUp n’a pas été relue après sauvegarde."));
    setStatus(
      SUMUP_CONFIG.verificationEnabled
        ? "Ouverture de SumUp… Contrôle API pilote actif sur cet appareil. Confirmation manuelle toujours possible. Si SumUp ne s’ouvre pas, utilise « Retourner dans SumUp »."
        : "Ouverture de SumUp… Confirme le paiement au retour. Si SumUp ne s’ouvre pas, utilise « Retourner dans SumUp ».",
      "isSuccess"
    );
    showSumupConfirm(pending);
    try {
      // Chemin nominal entièrement synchrone après la sauvegarde locale :
      // l'URL externe part dans le même geste utilisateur que le clic.
      window.location.href = sumupUrl;
    } catch (error) {
      setStatus(
        `SumUp n’a pas été ouvert : ${error?.message || "navigation refusée"}. La tentative reste conservée ; appuie sur « Retourner dans SumUp ».`,
        "isError"
      );
    }
    state.saveInProgress = false;
    renderPayment();
    return true;
  }

  const confirmSumupSuccess = async (verification = null) => {
    if (state.saveInProgress) return;
    const pending = getPendingSumup();

    if (!pending || !pending.transaction) {
      hideSumupConfirm();
      return;
    }

    const isApiVerified = verification?.verified === true &&
      verification?.status === "SUCCESSFUL" &&
      verification?.foreign_tx_id === pending.foreign_tx_id;
    if (!isApiVerified && state.sumupManualBlocked) {
      showSumupConfirm(
        pending,
        "SumUp a signalé un refus ou une incohérence. Impossible de confirmer manuellement ce paiement : vérifie dans SumUp."
      );
      return;
    }
    const transaction = {
      ...pending.transaction,
      statut: "validee",
      paiement_statut: "PAYE",
      updated_at: new Date().toISOString(),
      note: [
        pending.transaction.note || "",
        pending.callback_status ? `Retour SumUp : ${pending.callback_status}` : "",
        isApiVerified
          ? `Vérifié par API SumUp · ${String(verification.transaction_code || "")}`
          : "Paiement confirmé manuellement dans Lugdurum"
      ].filter(Boolean).join("\n")
    };
    if (transaction.mode_paiement === "MIXTE") {
      let planned = {};
      try { planned = JSON.parse(transaction.paiement_repartition_prevue_json || "{}"); } catch { planned = {}; }
      transaction.montant_esp = toNumber(planned.especes, 0);
      transaction.montant_cb = toNumber(planned.cb, 0);
      transaction.montant_chq = toNumber(planned.cheque, 0);
      transaction.total_encaisse_ttc = centsToAmount(
        moneyToCents(planned.especes || 0) + moneyToCents(planned.cb || 0) + moneyToCents(planned.cheque || 0)
      );
      transaction.remise_totale = formatAmount(toNumber(transaction.total_catalogue_ttc, transaction.total_encaisse_ttc) - transaction.total_encaisse_ttc);
      transaction.motif_remise = transaction.remise_totale !== 0 ? "Montant encaissé modifié" : "";
      delete transaction.paiement_repartition_prevue_json;
    }

    if (!transactionHasValidContext(transaction)) {
      setStatus(
        "Paiement non enregistré : mission ou journée manquante. Le ticket est conservé dans la popup SumUp.",
        "isError"
      );
      return;
    }

    // Le premier chemin (manuel ou API) verrouille avant tout appel réseau.
    // Une réponse API concurrente ne doit jamais lancer un deuxième ticket.
    sumupVerificationStopped = true;
    if (sumupVerificationTimer) window.clearTimeout(sumupVerificationTimer);
    sumupVerificationTimer = null;
    state.saveInProgress = true;
    renderPayment();
    showSumupConfirm(pending, isApiVerified
      ? "Paiement vérifié par SumUp. Sécurisation du ticket…"
      : "Confirmation manuelle : enregistrement du ticket…");

    try {
      // Preuve API OU confirmation manuelle explicite : même sauvegarde
      // locale immédiate. Jamais de POST de 90 s pendant l'encaissement.
      // La synchronisation réseau se fera en arrière-plan, avec les mêmes IDs.
      if (transaction.source !== "VENTE_DIRECTE" && typeof api()?.queueSumupSale !== "function") {
        throw new Error("Module de sauvegarde SumUp indisponible. Recharge la page sans effacer les données.");
      }
      const movements = transaction.source === "VENTE_DIRECTE" ? [] : buildStockMovementsFromTransaction(transaction);
      const result = transaction.source === "VENTE_DIRECTE"
        ? await api().queueVenteDirecte("saveVenteDirecte", window.LugdurumDirect.bundle(transaction, transaction.direct_meta))
        : await api().queueSumupSale({ transaction, mouvements_stock: movements });
      if (!result?.queued) {
        throw new Error("Le ticket n'a pas pu être conservé localement.");
      }
      // Le bundle est maintenant sauvegardé durablement dans la file locale.
      // Libérer le ticket AVANT les caches secondaires (éventuellement saturés).
      clearPendingSumup();
      if (transaction.mode_paiement === "MIXTE") {
        try { localStorage.removeItem(STORAGE_KEYS.mixedPaymentPartial); } catch { /* Le bundle final reste enregistré. */ }
      }
      state.lastQueuedSumupId = transaction.transaction_id;
      try { api().showWriteResult?.(result); }
      catch (error) { console.warn("Vente SumUp conservée ; retour visuel de synchronisation indisponible.", error); }

      try {
        if (!direct) upsertLocalMouvementsStock(movements);
      } catch (cacheError) {
        console.warn("Cache stock SumUp indisponible ; bundle conservé dans la file.", cacheError);
      }
      try {
        if (!direct) saveLocalTransactionBackup(transaction);
      } catch (cacheError) {
        console.warn("Cache transaction SumUp indisponible ; bundle conservé dans la file.", cacheError);
      }

      const pendingCount = hasApi() && typeof api().getPendingWritesCount === "function"
        ? api().getPendingWritesCount()
        : 0;

      showSumupSuccess(transaction, { apiVerified: isApiVerified, pendingCount });

      setStatus(
        `Paiement ${isApiVerified ? "vérifié par SumUp" : "confirmé manuellement"} · ticket sauvegardé sur cet appareil · ${pendingCount > 0 ? "synchronisation Sheets en attente" : "synchronisation Sheets terminée"} · ${formatCurrency(transaction.total_encaisse_ttc)}`,
        pendingCount > 0 ? "isError" : "isSuccess"
      );

      if (direct) showDirectConfirmation(transaction);
      state.ticketItems = [];
      state.draftPack = [];
      state.mixedPayment = null;
      els.amountPaidInput.value = "";
      state.amountManuallyEdited = false;
      renderAll();
      if (!pendingCount) refreshDaySummaryAfterSale();
      if (state.deferredLoadForSumup) schedulePostSumupDataLoad();
    } catch (error) {
      const current = getPendingSumup();
      if (current) {
        showSumupConfirm(current, "Paiement reçu dans SumUp, mais la sauvegarde locale n'est pas confirmée : " +
          error.message + " Ne relance pas le paiement. Conserve cette fenêtre et réessaie la confirmation.");
        if (els.sumupRecoverStorageBtn) els.sumupRecoverStorageBtn.hidden = false;
      }
      setStatus(`Paiement SumUp encaissé, sauvegarde incertaine : ${error.message}`, "isError");
    } finally {
      state.saveInProgress = false;
      if (state.pendingCatalogueUpdate &&
          state.ticketItems.length === 0 && state.draftPack.length === 0) {
        renderAll();
      } else {
        renderPayment();
      }
    }
  };

  const confirmSumupFailure = () => {
    if (state.saveInProgress) return;
    const pending = getPendingSumup();

    if (pending?.transaction?.mode_paiement === "MIXTE") {
      const verifiedFailure = ["FAILED", "CANCELLED", "REFUNDED", "CHARGEBACK"].includes(
        String(pending.sumup_resolution_status || "").toUpperCase()
      );
      if (!verifiedFailure && !window.confirm(
        "N’ouvre pas une nouvelle tentative tant que tu n’as pas vérifié dans SumUp que le débit précédent est refusé ou annulé. Confirme que le statut de cette tentative est bien résolu et qu’aucun débit n’est encore en attente."
      )) return;
      if (!verifiedFailure) {
        pending.sumup_resolution_status = "MANUELLEMENT_VERIFIE_REFUSE_OU_ANNULE";
        pending.sumup_resolved_at = new Date().toISOString();
      }
    }

    if (pending?.transaction) {
      restoreTicketFromTransaction(pending.transaction);
    }

    if (pending?.transaction?.mode_paiement === "MIXTE") {
      try {
        writeCriticalJson(STORAGE_KEYS.mixedPaymentPartial, {
          transaction: { ...pending.transaction, statut: "paiement_en_attente", paiement_statut: "PARTIELLEMENT_PAYE", montant_cb: 0 },
          sumup_resolution_status: pending.sumup_resolution_status || "MANUELLEMENT_VERIFIE_REFUSE_OU_ANNULE",
          sumup_resolved_at: pending.sumup_resolved_at || new Date().toISOString(),
          saved_at: new Date().toISOString()
        });
      } catch (error) {
        const message = "La tentative CB reste conservée : impossible de sécuriser la reprise locale. Ne ferme pas cette page et réessaie.";
        setStatus(message, "isError");
        showSumupConfirm(pending, message);
        return;
      }
    }
    clearPendingSumup();
    state.sumupManualBlocked = false;
    hideSumupConfirm();

    setStatus(
      "Paiement CB non validé. La répartition et les sommes déjà reçues sont conservées pour reprise ou annulation explicite.",
      "isError"
    );
    if (state.deferredLoadForSumup) schedulePostSumupDataLoad();

    renderAll({ refreshProducts: true });
    if (pending?.transaction?.mode_paiement === "MIXTE" && !getPendingSumup()) openMixedPayment();
  };

  const cancelMixedPartialAfterRefund = () => {
    if (getPendingSumup()) {
      setStatus("Une tentative SumUp reste à résoudre. Vérifie son résultat avant d'annuler le paiement mixte.", "isError");
      return false;
    }
    const transaction = readJson(STORAGE_KEYS.mixedPaymentPartial, null)?.transaction || null;
    if (!transaction || !window.confirm("Confirme que toutes les sommes espèces/chèque ont déjà été effectivement rendues au client. Si le remboursement est seulement prévu ou en cours, annule cette confirmation : le paiement restera bloqué et la journée ne pourra pas être clôturée.")) return false;
    try {
      const key = "lugdurum_mixed_payment_cancellations";
      const currentJournal = localStorage.getItem(key);
      const cancellations = currentJournal === null ? [] : JSON.parse(currentJournal);
      if (!Array.isArray(cancellations)) throw new Error("Le journal des annulations est illisible.");
      if (!cancellations.some((item) => String(item?.transaction_id || item?.transaction?.transaction_id || "") === String(transaction.transaction_id))) {
        cancellations.push({ transaction_id: transaction.transaction_id, statut: "ANNULATION_APRES_ENCAISSEMENT", remboursement_effectue: true, rapprochement_statut: "A_RAPPROCHER", montant_esp: transaction.montant_esp, montant_chq: transaction.montant_chq, montant_cb: 0, total_catalogue_ttc: transaction.total_catalogue_ttc, date_heure: new Date().toISOString(), transaction });
      }
      writeCriticalJson(key, cancellations);
      localStorage.removeItem(STORAGE_KEYS.mixedPaymentPartial);
      localStorage.removeItem(STORAGE_KEYS.saleAttempt);
      els.mixedPaymentOverlay.hidden = true;
      state.ticketItems = [];
      state.draftPack = [];
      state.mixedPayment = null;
      state.paymentMode = "ESP";
      renderAll();
      setStatus("Annulation conservée localement pour rapprochement. Vérifie que le remboursement des espèces/chèques a bien été effectué.", "isError");
      return true;
    } catch (error) {
      setStatus(`Annulation non sécurisée : ${error.message}. Ne ferme pas la page et ne supprime pas le paiement en attente.`, "isError");
      return false;
    }
  };

  const reopenSumup = () => {
    if (state.saveInProgress) return;
    const pending = getPendingSumup();

    if (!pending?.sumup_url) {
      setStatus("Aucun paiement SumUp en attente.", "isError");
      hideSumupConfirm();
      return;
    }

    window.location.href = pending.sumup_url;
  };

  // CB encaissee sur un autre telephone (Tap to Pay / autre terminal).
  // Ne pas initier de paiement bancaire ni attribuer une verification SumUp.
  const showExternalCbConfirm = () => {
    if (state.saveInProgress || (state.paymentMode !== "CB" && !(state.paymentMode === "MIXTE" && state.mixedPayment?.externalCb))) return;
    if (!hasActiveSalesContext()) {
      showMissingContextStatus();
      return;
    }
    if (!state.ticketItems.length) {
      setStatus("Ajoute au moins un produit avant d'enregistrer cette CB.", "isError");
      return;
    }
    if (hasUnpricedBottle()) {
      setStatus("Renseigne le prix de chaque 20 cL ou offre la bouteille avant de continuer.", "isError");
      return;
    }
    if (state.draftPack.length) {
      setStatus("Termine ou vide le coffret en cours avant d'enregistrer cette CB.", "isError");
      return;
    }
    if (getPendingSumup()) {
      setStatus(
        "Un paiement SumUp est encore en attente sur ce telephone. Termine ou annule d'abord cette tentative pour eviter une vente en double.",
        "isError"
      );
      return;
    }
    if (!els.externalCbOverlay) return;

    const enteredCents = getEnteredTotalCents();
    if (enteredCents === null) {
      setStatus("Montant de vente invalide.", "isError");
      return;
    }
    const total = state.paymentMode === "MIXTE" && state.mixedPayment
      ? centsToAmount(state.mixedPayment.cbCents) : centsToAmount(enteredCents);
    els.externalCbAmount.textContent = formatCurrency(total);
    els.externalCbStatus.textContent = "";
    els.externalCbOverlay.hidden = false;
  };

  const closeExternalCbConfirm = () => {
    if (state.saveInProgress || !els.externalCbOverlay) return;
    els.externalCbOverlay.hidden = true;
  };

  const confirmExternalCbSale = async () => {
    if (state.saveInProgress || !els.externalCbOverlay || els.externalCbOverlay.hidden) return;
    if ((state.paymentMode !== "CB" && state.paymentMode !== "MIXTE") || getPendingSumup()) return;
    const saved = await saveTicket({ externalCb: true });
    if (saved) {
      els.externalCbOverlay.hidden = true;
    } else if (els.externalCbStatus) {
      els.externalCbStatus.textContent =
        "Enregistrement non confirme. Ne ressaisis pas la vente ailleurs : reessaie ici avec le meme ticket.";
    }
  };

  const getTicketFingerprint = () => JSON.stringify({
    mission_id: state.journeeActive.mission_id,
    journee_id: state.journeeActive.journee_id,
    ...(direct ? { direct: directMeta() } : {}),
    payment: state.paymentMode,
    amount: els.amountPaidInput.value,
    items: state.ticketItems
  });

  const saveDirectCorrection = async () => {
    if (!directEdit || !window.LugdurumUsers?.getUserId()) throw new Error("Rouvre le ticket depuis l’historique.");
    const actor = window.LugdurumUsers.getUserId();
    const reason = directEl("directReason").value.trim();
    if (!reason || !state.ticketItems.length) throw new Error("Ajoute un produit et le motif de correction.");
    const total = getEnteredTotalCents();
    const catalog = moneyToCents(getTicketTotal());
    if (total === null || catalog === null || total > catalog ||
        total < moneyToCents(directEdit.paid || 0)) throw new Error("Total incompatible avec le panier ou les règlements reçus.");
    const tx = buildTransaction();
    const correction = {
      correction_id: directEdit.correction_id || ("C_" + (window.crypto?.randomUUID?.() || Date.now() + "_" + Math.random().toString(36).slice(2))),
      transaction_id: editId, revision: directEdit.revision, recorded_by: actor,
      date_vente: directEl("directDate").value, client: directEl("directClient").value.trim(),
      note: directEl("directNote").value.trim(), motif: reason,
      total_vente_ttc: total / 100, total_catalogue_ttc: catalog / 100,
      detail_ticket: tx.detail_ticket, lines: tx.lignes.map((line, index) => ({
        ...line, transaction_id: editId, revision: Number(directEdit.revision) + 1
      }))
    };
    correction.lines = correction.lines.map((line, index) => ({
      ...line, ligne_id: correction.correction_id + "_L" + String(index + 1).padStart(3, "0")
    }));
    directEdit.correction_id = correction.correction_id;
    sessionStorage.setItem("lugdurum_direct_edit_v1", JSON.stringify(directEdit));
    state.saveInProgress = true;
    try {
      await api().queueVenteDirecte("corrigerVenteDirecte", { correction });
      sessionStorage.removeItem("lugdurum_direct_edit_v1");
      window.location.href = "./ventes-directes.html";
    } finally { state.saveInProgress = false; }
  };

  const saveTicket = async ({ externalCb = false } = {}) => {
    if (state.saveInProgress) return false;
    if (getPendingSumup()) {
      setStatus("Une tentative SumUp est toujours en attente. Confirme son résultat avant de créer une autre transaction.", "isError");
      return false;
    }
    if (!state.contextLoaded) {
      setStatus("Vérification de la journée en cours. Attends la confirmation avant d'encaisser.", "isError");
      return false;
    }
    if (!hasActiveSalesContext()) {
      showMissingContextStatus();
      return false;
    }
    if (!hasSelectedSeller()) {
      showMissingSellerStatus();
      return false;
    }

    if (hasUnpricedBottle()) {
      setStatus("Renseigne le prix de chaque 20 cL ou utilise « Offrir 1 ».", "isError");
      return false;
    }

    if (getEnteredTotalCents() === null) {
      setStatus("Montant de vente invalide.", "isError");
      return false;
    }

    if (editId) {
      try { await saveDirectCorrection(); return true; }
      catch (error) { setStatus(error.message, "isError"); return false; }
    }

    if (direct) {
      try {
        const meta = directMeta();
        if (!meta.date || !meta.seller || !meta.actor || (["recorded","partial"].includes(meta.recording) && !meta.paymentDate)) {
          throw new Error("Renseigne la date et le vendeur.");
        }
        const total = getEnteredTotalCents();
        const catalogue = moneyToCents(getTicketTotal());
        if (total === null || catalogue === null || total > catalogue) throw new Error("Montant de vente invalide.");
        if (meta.recording === "partial") {
          const paid = moneyToCents(meta.partialAmount);
          if (!paid || paid >= total) throw new Error("Le montant partiel doit être inférieur au total de vente.");
        }
      } catch (error) { setStatus(error.message, "isError"); return false; }
      const recording = directEl("directRecording").value;
      if (recording === "recorded" && state.paymentMode === "CB" && !externalCb) {
        showExternalCbConfirm(); return false;
      }
    }
    if (state.paymentMode === "MIXTE" && !state.mixedPayment) {
      openMixedPayment();
      return false;
    }
    if (state.paymentMode === "CB" && !externalCb) {
      launchSumupPayment();
      return false;
    }
    if (direct && directEl("directRecording").value === "recorded" &&
        state.paymentMode === "MIXTE" && state.mixedPayment?.cbCents > 0 && !externalCb) {
      state.mixedPayment.externalCb = true;
      showExternalCbConfirm(); return false;
    }
    if (state.paymentMode === "MIXTE" && state.mixedPayment?.cbCents > 0 && !externalCb) {
      launchSumupPayment();
      return false;
    }
    if (externalCb && ((state.paymentMode !== "CB" && state.paymentMode !== "MIXTE") || getPendingSumup())) {
      setStatus("Paiement CB externe impossible : mode incorrect ou tentative SumUp encore en attente.", "isError");
      return false;
    }

    if (state.ticketItems.length === 0) {
      setStatus("Ajoute au moins un produit avant d’enregistrer.", "isError");
      return;
    }

    if (state.draftPack.length > 0) {
      setStatus("Tu as un coffret en cours non ajouté au ticket.", "isError");
      return;
    }

    const fingerprint = getTicketFingerprint();
    const storedAttempt = readJson(STORAGE_KEYS.saleAttempt, null);
    if (storedAttempt?.transaction?.transaction_id && storedAttempt.fingerprint !== fingerprint) {
      setStatus("Une vente précédente reste à confirmer. Ne modifie pas ce panier et réessaie avec le ticket restauré pour éviter un doublon.", "isError");
      return false;
    }
    const transaction = externalCb && state.paymentMode === "MIXTE"
      ? buildTransaction({ provider: "EXTERNE", paymentStatus: "PAYE", status: "validee" })
      : state.failedTicket?.fingerprint === fingerprint
      ? state.failedTicket.transaction
      : storedAttempt?.fingerprint === fingerprint
        ? storedAttempt.transaction
        : buildTransaction({
          provider: externalCb ? "EXTERNE" : "",
          paymentStatus: "PAYE",
          status: "validee"
        });

    if (transaction.mode_paiement === "MIXTE" && transaction.paiement_statut === "PAYE") {
      delete transaction.paiement_repartition_prevue_json;
    }

    // Une CB externe est declaree par le vendeur, jamais verifiee par l'API SumUp.
    if (externalCb && transaction.paiement_provider === "EXTERNE") {
      transaction.note = "CB encaissee sur un autre appareil / Tap to Pay, confirmee manuellement dans Lugdurum.";
    }

    // Une tentative rejouée sur le même panier garde son transaction_id.
    state.failedTicket = { fingerprint, transaction };
    state.saveInProgress = true;
    renderPayment();

    try {
      await persistCriticalSaleAttempt({ fingerprint, transaction, saved_at: new Date().toISOString() });
      const saveResult = await saveTransactionToApi(transaction);

      state.failedTicket = null;
      try { localStorage.removeItem(STORAGE_KEYS.saleAttempt); }
      catch (error) {
        console.warn("Vente confirmée ; marqueur local conservé temporairement.", error);
      }
      const pendingCount = hasApi() && typeof api().getPendingWritesCount === "function"
        ? api().getPendingWritesCount()
        : 0;

      const cacheWarning = saveResult?.local_cache_error
        ? " · cache secondaire non actualisé, données serveur conservées"
        : "";
      setStatus(
        direct ? "Vente conservée sur cet appareil · synchronisation en attente." : (pendingCount > 0
          ? `${externalCb ? "CB externe déclarée" : "Ticket"} · ticket et stock en attente de synchronisation · ${formatCurrency(transaction.total_encaisse_ttc)}`
          : `${externalCb ? "CB externe enregistrée (sans SumUp sur cet appareil)" : "Ticket enregistré"} · sortie de stock enregistrée · ${formatCurrency(transaction.total_encaisse_ttc)}`) + cacheWarning,
        pendingCount > 0 || saveResult?.local_cache_error ? "isError" : "isSuccess"
      );

      if (direct) showDirectConfirmation(transaction);
      state.ticketItems = [];
      state.draftPack = [];
      state.mixedPayment = null;
      try { localStorage.removeItem(STORAGE_KEYS.mixedPaymentPartial); } catch { /* Le ticket final reste sauvegardé. */ }
      els.amountPaidInput.value = "";
      state.amountManuallyEdited = false;
      renderAll();
      refreshDaySummaryAfterSale();
      return true;
    } catch (error) {
      setStatus(`Enregistrement incertain : ${error.message}. Réessaie SANS modifier le panier pour conserver le même ID et éviter un doublon.`, "isError");
      return false;
    } finally {
      state.saveInProgress = false;
      if (state.pendingCatalogueUpdate &&
          state.ticketItems.length === 0 && state.draftPack.length === 0) {
        renderAll();
      } else {
        renderPayment();
      }
    }
  };

  const loadRemoteContextBundle = async () => {
    if (!hasApi()) {
      throw new Error("lugdurum-api.js n’est pas chargé.");
    }

    if (typeof api().getVenteRapideContextData === "function") {
      const result = await api().getVenteRapideContextData({
        stock_mission_id: state.journeeActive.mission_id,
        journee_id: state.journeeActive.journee_id
      });

      return {
        missionsStock: getCoreArray(result, "missionsStock"),
        journees: getCoreArray(result, "journees"),
        transactions: getCoreArray(result, "transactions")
      };
    }

    if (typeof api().getCoreData === "function") {
      // La recherche de la journée ne doit pas attendre la lecture de
      // toutes les transactions historiques de la société.
      const result = await api().getCoreData([
        "missionsStock",
        "journees", "missions"
      ], { flushBeforeRead: true });

      return {
        missionsStock: getCoreArray(result, "missionsStock"),
        journees: getCoreArray(result, "journees"),
        events: getCoreArray(result, "missions")
      };
    }

    const [missionsStock, journees] = await Promise.all([
      typeof api().getMissionsStock === "function"
        ? api().getMissionsStock()
        : Promise.resolve([]),
      typeof api().getJournees === "function"
        ? api().getJournees()
        : Promise.resolve([])
    ]);

    return {
      missionsStock: Array.isArray(missionsStock) ? missionsStock : [],
      journees: Array.isArray(journees) ? journees : []
    };
  };

  // Les identifiants locaux sont propres à chaque iPhone. La relation
  // journees_vente.stock_mission_id est la source de vérité pour deux vendeurs.
  const selectSharedSalesContext = (
    missionsStock,
    journees,
    { stockMissionId = "", journeeId = "", explicitUrl = false, userId = "" } = {}
  ) => {
    const ignore = (item) => {
      const status = normalizeKey(item?.statut || "");
      return status.includes("annule") || status.includes("clotur") ||
        status.includes("clôtur");
    };
    const missions = (missionsStock || []).filter((mission) =>
      !ignore(mission) && String(mission.mission_id || "").trim()
    );
    const byId = new Map(missions.map((mission) => [String(mission.mission_id).trim(), mission]));
    const choices = (journees || [])
      .filter((day) => !ignore(day))
      .map((day) => {
        const linkedId = String(day.stock_mission_id || day.mission_stock_id || "").trim();
        const mission = byId.get(linkedId);
        if (!mission) return null;
        return { mission, journee: day };
      })
      .filter(Boolean);

    const selectionPool = choices.filter((choice) =>
      window.LugdurumDayContext?.isOpen(choice.journee) &&
      window.LugdurumDayContext?.isAuthorized(choice.journee, userId));
    const today = window.LugdurumDayContext?.parisDateIso() || new Date().toISOString().slice(0, 10);
    const isToday = (choice) => String(choice.journee.date || "").slice(0, 10) === today;
    const requestedDay = String(journeeId || "").trim();
    const requestedStock = String(stockMissionId || "").trim();

    // Un lien explicite depuis l'accueil l'emporte sur l'ancien cache.
    if (explicitUrl && requestedDay) {
      const matched = selectionPool.find((choice) => choice.journee.journee_id === requestedDay);
      // Si la journée demandée n’a pas de stock associé, rester bloqué sur ce
      // contexte. Ne jamais basculer silencieusement vers une autre journée du jour.
      return matched && (!requestedStock || String(matched.mission.mission_id) === requestedStock) ? matched : null;
    }

    if (requestedDay) {
      const matched = selectionPool.find((choice) => choice.journee.journee_id === requestedDay);
      if (matched && isToday(matched)) return matched;
    }

    const todayChoices = selectionPool.filter(isToday);
    const inProgress = todayChoices.filter((choice) => normalizeKey(choice.journee.statut) === "en_cours");
    if (inProgress.length === 1) return inProgress[0];
    if (todayChoices.length === 1) return todayChoices[0];

    // Plusieurs événements en parallèle : ne surtout pas choisir au hasard.
    return null;
  };

  // Un cache ne peut servir au mode hors ligne que si la journée est
  // explicitement datée d'AUJOURD'HUI. Ne jamais réutiliser J1 sur J2.
  const eventLabelForDay = (day, events = []) => {
    const id = String(day?.mission_id || day?.evenement_id || "").trim();
    const home = readJson("lugdurum_home_data_cache", null);
    const candidates = [...events, ...readCachedArray("lugdurum_evenements"), ...getCoreArray(home, "missions"), ...(Array.isArray(home?.data?.events) ? home.data.events : []), ...(Array.isArray(home?.events) ? home.events : [])];
    const event = candidates.find((item) => String(item.mission_id || item.evenement_id || "").trim() === id);
    return [event?.nom || event?.name || day?.nom || "Évènement", day?.jour_label || ""].filter(Boolean).join(" — ");
  };

  const restoreTodayContextFromCache = ({ stockMissionId = "", journeeId = "", explicitUrl = false, consultationOnly = false } = {}) => {
    const mixedPartial = getStoredMixedPartial();
    if (mixedPartial) {
      stockMissionId = mixedPartial.stock_mission_id || "";
      journeeId = mixedPartial.journee_id || "";
      explicitUrl = true;
      state.journeeActive.user_id = mixedPartial.user_id || state.journeeActive.user_id;
    }
    const cache = readJson(STORAGE_KEYS.salesContextCache, null);
    const sources = [
      {
        missionsStock: readCachedArray("lugdurum_missions_stock"),
        journees: readCachedArray("lugdurum_journees")
      },
      cache
    ];
    const now = new Date();
    const today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0")
    ].join("-");

    for (const source of sources) {
      if (!Array.isArray(source?.missionsStock) || !Array.isArray(source?.journees)) continue;
      let choice = selectSharedSalesContext(source.missionsStock, source.journees, {
        stockMissionId, journeeId, explicitUrl,
        userId: state.journeeActive.user_id
      });
      if (!mixedPartial && explicitUrl && journeeId &&
          String(choice?.journee?.date || "").slice(0, 10) !== today) {
        // Un contexte explicite absent, futur ou périmé reste bloqué. Le cache
        // ne doit jamais le remplacer par une autre journée du jour.
        continue;
      }
      // Un lien conservé vers J1 ne doit pas imposer J1 le lendemain.
      if (!mixedPartial && String(choice?.journee?.date || "").slice(0, 10) !== today) {
        choice = selectSharedSalesContext(source.missionsStock, source.journees, {
          stockMissionId, journeeId: "", explicitUrl: false,
          userId: state.journeeActive.user_id
        });
      }
      if (!choice) continue;
      if (mixedPartial && (String(choice.journee.journee_id || "") !== String(mixedPartial.journee_id || "") ||
          String(choice.mission.mission_id || "") !== String(mixedPartial.stock_mission_id || ""))) continue;
      if (!mixedPartial && String(choice.journee.date || "").slice(0, 10) !== today) continue;

      const resolvedStockId = String(choice.mission.mission_id).trim();
      const resolvedDayId = String(choice.journee.journee_id).trim();
      state.missionsStock = source.missionsStock;
      state.journees = source.journees;
      state.sharedStock = choice.mission;
      state.journeeActive = {
        ...state.journeeActive,
        mission_id: resolvedStockId,
        stock_mission_id: resolvedStockId,
        event_id: String(choice.journee.mission_id || ""),
        journee_id: resolvedDayId,
        can_sell: !consultationOnly && (Boolean(mixedPartial) || window.LugdurumDayContext?.canSell(choice.journee, state.journeeActive.user_id, choice.mission).allowed === true),
        read_only: consultationOnly || (!mixedPartial && window.LugdurumDayContext?.canSell(choice.journee, state.journeeActive.user_id, choice.mission).allowed !== true),
        label: eventLabelForDay(choice.journee, source.events || []),
        date_label: mixedPartial ? formatDisplayDateLong(choice.journee.date) + " · paiement partiel à reprendre hors ligne" : formatDisplayDateLong(choice.journee.date) + " · hors ligne"
      };
      restoreStockSummaryCache();
      state.daySummary = {
        ...state.daySummary,
        isLoading: false,
        isLoaded: false,
        lastError: "CA partagé indisponible hors ligne."
      };
      if (!state.journeeActive.read_only) {
        localStorage.setItem(STORAGE_KEYS.activeMissionId, resolvedStockId);
        localStorage.setItem(STORAGE_KEYS.activeStockMissionId, resolvedStockId);
        localStorage.setItem(STORAGE_KEYS.activeJourneeId, resolvedDayId);
        writeJson(STORAGE_KEYS.preparationContext, {
          mission_id: resolvedStockId,
          stock_mission_id: resolvedStockId,
          journee_id: resolvedDayId,
          step: "vente_rapide",
          source: "cache_hors_ligne",
          updated_at: new Date().toISOString()
        });
      }
      setStatus("Mode hors ligne : journée du jour retrouvée localement. Les tickets resteront en attente de synchronisation.", "isError");
      return true;
    }
    state.journeeActive = {
      ...state.journeeActive,
      mission_id: "",
      journee_id: "",
      label: "Journée non vérifiée",
      date_label: "Aucune journée du jour trouvée localement : connexion nécessaire."
    };
    state.sharedStock = null;
    state.daySummary = {
      ...state.daySummary,
      isLoading: false,
      isLoaded: false,
      lastError: "Aucune journée du jour disponible hors ligne."
    };
    setStatus("Vente bloquée : impossible de vérifier la journée du jour sans connexion.", "isError");
    return false;
  };

  const compactSaleContextBundle = (bundle) => {
    if (!bundle || !Array.isArray(bundle.missionsStock) || !Array.isArray(bundle.journees)) return null;
    const terminalStatuses = ["cloture", "cloturee", "termine", "terminee", "annule", "annulee", "refuse", "refusee", "rembourse", "remboursee"];
    const normalizeStatus = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const pendingMissions = new Set();
    const pendingDays = new Set();
    try {
      const pending = JSON.parse(localStorage.getItem("lugdurum_pending_writes") || "[]");
      if (!Array.isArray(pending)) return null;
      const addContext = (row) => {
        if (!row || typeof row !== "object") return;
        const missionId = String(row.stock_mission_id || row.mission_stock_id || row.mission_id || "").trim();
        const dayId = String(row.journee_id || "").trim();
        if (missionId) pendingMissions.add(missionId);
        if (dayId) pendingDays.add(dayId);
      };
      for (const write of pending) {
        const payload = write?.payload || {};
        addContext(payload.transaction);
        for (const operation of payload.operations || []) addContext(operation?.row || operation?.data);
      }
      const sumup = JSON.parse(localStorage.getItem("lugdurum_pending_sumup_ticket") || "null");
      addContext(sumup?.transaction);
    } catch { return null; }

    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
    const dayDate = (day) => String(day?.date || day?.date_journee || day?.date_debut || "").slice(0, 10);
    const futureMissionIds = new Set(bundle.journees.filter((day) => !dayDate(day) || dayDate(day) >= today)
      .map((day) => String(day?.stock_mission_id || day?.mission_stock_id || "").trim()).filter(Boolean));
    const missions = bundle.missionsStock.filter((mission) => {
      const id = String(mission?.mission_id || mission?.stock_mission_id || "").trim();
      return !terminalStatuses.includes(normalizeStatus(mission?.statut || mission?.status)) ||
        pendingMissions.has(id) || futureMissionIds.has(id);
    });
    const activeIds = new Set(missions.map((mission) => String(mission?.mission_id || mission?.stock_mission_id || "").trim()).filter(Boolean));
    const days = bundle.journees.filter((day) => {
      const id = String(day?.journee_id || day?.day_id || day?.id || "").trim();
      const date = dayDate(day);
      const missionId = String(day?.stock_mission_id || day?.mission_stock_id || "").trim();
      return !date || date >= today || activeIds.has(missionId) || pendingDays.has(id) || pendingMissions.has(missionId);
    });
    const eventIds = new Set(days.map((day) => String(day?.mission_id || day?.evenement_id || "").trim()).filter(Boolean));
    const events = Array.isArray(bundle.events) ? bundle.events.filter((event) => {
      const id = String(event?.mission_id || event?.evenement_id || "").trim();
      return !id || eventIds.has(id);
    }) : [];
    return { ...bundle, missionsStock: missions, journees: days, events };
  };

  let contextRequestVersion = 0;
  const loadContext = async () => {
    if (direct) {
      const meta = directMeta();
      state.journeeActive = { ...EMPTY_JOURNEE_ACTIVE, user_id:meta.seller, can_sell:Boolean(meta.actor && meta.seller) };
      state.contextLoaded = true;
      restoreCriticalSaleAttempt();
      renderAll();
      return;
    }
    const requestVersion = ++contextRequestVersion;
    state.contextLoaded = false;
    const mixedPartial = getStoredMixedPartial();
    const context = readJson(STORAGE_KEYS.preparationContext, null);
    const url = new URLSearchParams(window.location.search || "");
    const urlStockId = url.get("stock_mission_id") || "";
    const urlJourneeId = url.get("journee_id") || "";
    const consultationOnly = url.get("consult") === "1";
    const stockMissionId = mixedPartial?.stock_mission_id || urlStockId ||
      context?.stock_mission_id || context?.mission_id ||
      localStorage.getItem(STORAGE_KEYS.activeStockMissionId) ||
      localStorage.getItem(STORAGE_KEYS.activeMissionId) || "";
    const journeeId = mixedPartial?.journee_id || urlJourneeId ||
      context?.journee_id || localStorage.getItem(STORAGE_KEYS.activeJourneeId) || "";
    const currentUserId = mixedPartial?.user_id || window.LugdurumUsers?.getUserId() ||
      (hasApi() && typeof api().getCurrentUserId === "function"
        ? api().getCurrentUserId() : "");

    state.journeeActive = {
      ...EMPTY_JOURNEE_ACTIVE,
      user_id: currentUserId || EMPTY_JOURNEE_ACTIVE.user_id,
      mission_id: stockMissionId,
      journee_id: journeeId,
      label: stockMissionId && journeeId ? "Journée active" : "Recherche de la journée partagée…",
      date_label: stockMissionId && journeeId ? "Contexte local, vérification réseau…" : "Recherche dans Google Sheets…"
    };
    state.daySummary = {
      ...state.daySummary, isLoading: true, isLoaded: false,
      revenue: 0, tickets: 0, eventRevenue: null, eventTickets: null, lastError: ""
    };
    state.stockSummary = {
      isLoading: false, isLoaded: false, total: 0, total50: 0, total20: 0,
      source: "", fromCache: false, lastLoadedAt: "", lastError: ""
    };
    renderAll();

    // Sans réseau, ne pas attendre le timeout JSONP de 15 secondes pour
    // accéder à la caisse. Le cache n'est utilisé que pour la date locale.
    if (navigator.onLine === false) {
      restoreTodayContextFromCache({
        stockMissionId,
        journeeId,
        explicitUrl: Boolean(mixedPartial || urlStockId || urlJourneeId),
        consultationOnly
      });
      state.contextLoaded = true;
      restoreCriticalSaleAttempt();
      renderAll();
      return;
    }

    try {
      // Même sans aucune information locale : lire les journées communes.
      const remote = await loadRemoteContextBundle();
      // Une ancienne lecture ne doit pas écraser un contexte rafraîchi
      // après retour réseau (iOS/PWA peut reprendre deux requêtes).
      if (requestVersion !== contextRequestVersion) return;
      state.missionsStock = remote.missionsStock;
      state.journees = remote.journees;
      // Snapshot dédié, sans historique des transactions et sans écraser
      // les caches métiers de Préparation stock / Clôture.
      const salesContext = compactSaleContextBundle({
        missionsStock: remote.missionsStock,
        journees: remote.journees,
        events: remote.events || [],
        savedAt: new Date().toISOString()
      });
      if (salesContext) writeJson(STORAGE_KEYS.salesContextCache, salesContext);

      const selected = selectSharedSalesContext(
        state.missionsStock, state.journees,
        {
          stockMissionId,
          journeeId,
          explicitUrl: Boolean(mixedPartial || urlStockId || urlJourneeId),
          userId: currentUserId
        }
      );

      if (!selected) {
        state.journeeActive = {
          ...state.journeeActive, mission_id: "", journee_id: "",
          label: "Journée non sélectionnée",
          date_label: "Sélectionne ta journée sur l'accueil, puis ouvre Journée de vente."
        };
        state.sharedStock = null;
        state.dayTransactions = [];
        state.eventTransactions = [];
        state.daySummary = {
          ...state.daySummary, isLoading: false, isLoaded: false,
          revenue: 0, tickets: 0, eventRevenue: null, eventTickets: null,
          lastError: "Aucune journée partagée unique pour aujourd'hui."
        };
        setStatus(
          "Plusieurs journées possibles ou aucune journée aujourd'hui. Choisis l'événement sur l'accueil.",
          "isError"
        );
        return;
      }

      const mission = selected.mission;
      const journee = selected.journee;
      const resolvedStockId = String(mission.mission_id).trim();
      const resolvedDayId = String(journee.journee_id).trim();
      state.sharedStock = mission;
      state.journeeActive = {
        ...state.journeeActive,
        mission_id: resolvedStockId,
        stock_mission_id: resolvedStockId,
        event_id: String(journee.mission_id || ""),
        journee_id: resolvedDayId,
        can_sell: !consultationOnly && (Boolean(mixedPartial &&
          String(mixedPartial.journee_id) === resolvedDayId &&
          String(mixedPartial.stock_mission_id) === resolvedStockId &&
          String(mixedPartial.user_id) === String(currentUserId)) ||
          window.LugdurumDayContext?.canSell(journee, currentUserId, mission).allowed === true),
        read_only: consultationOnly || (!mixedPartial && window.LugdurumDayContext?.canSell(journee, currentUserId, mission).allowed !== true),
        label: eventLabelForDay(journee, remote.events || []),
        date_label: journee.date ? formatDisplayDateLong(journee.date) : ""
      };

      // Une consultation via URL ne remplace jamais le contexte local utilisé par les ventes.
      if (!state.journeeActive.read_only) {
        localStorage.setItem(STORAGE_KEYS.activeMissionId, resolvedStockId);
        localStorage.setItem(STORAGE_KEYS.activeStockMissionId, resolvedStockId);
        localStorage.setItem(STORAGE_KEYS.activeJourneeId, resolvedDayId);
        writeJson(STORAGE_KEYS.preparationContext, {
        mission_id: resolvedStockId,
        stock_mission_id: resolvedStockId,
        journee_id: resolvedDayId,
        step: "vente_rapide",
          updated_at: new Date().toISOString()
        });
      }

      // Les deux lectures restent indépendantes et ne bloquent jamais la caisse.
      restoreStockSummaryCache();
      void loadDaySummaryFromNetwork({ silent: true });
      void loadStockSummaryFromNetwork();
      setStatus(state.journeeActive.can_sell
        ? ""
        : "Consultation ou vente bloquée : vérifie la date, l’affectation et la mission de stock.",
        state.journeeActive.can_sell ? "" : "isError");
    } catch (error) {
      if (requestVersion !== contextRequestVersion) return;
      console.warn("Contexte partagé non chargé depuis Sheets.", error);
      // Réseau déclaré disponible mais requête en échec : même repli
      // local strict que dans le mode hors ligne explicite.
      restoreTodayContextFromCache({
        stockMissionId,
        journeeId,
        explicitUrl: Boolean(mixedPartial || urlStockId || urlJourneeId)
      });
    } finally {
      if (requestVersion === contextRequestVersion) {
        state.contextLoaded = true;
        restoreCriticalSaleAttempt();
        renderAll();
      }
    }
  };

  const loadVenteRapideData = async () => {
    if (!hasApi()) {
      throw new Error("lugdurum-api.js n’est pas chargé.");
    }

    if (typeof api().getVenteRapideData === "function") {
      const result = await api().getVenteRapideData();

      return {
        catalogueRows: getCoreArray(result, "catalogue"),
        offresRows: getCoreArray(result, "offresVente")
      };
    }

    if (typeof api().getCoreData === "function") {
      const result = await api().getCoreData([
        "catalogue",
        "offresVente"
      ]);

      return {
        catalogueRows: getCoreArray(result, "catalogue"),
        offresRows: getCoreArray(result, "offresVente")
      };
    }

    if (
      typeof api().getCatalogue !== "function" ||
      typeof api().getOffresVente !== "function"
    ) {
      throw new Error("Méthodes catalogue / offres introuvables dans lugdurum-api.js.");
    }

    const [catalogueRows, offresRows] = await Promise.all([
      api().getCatalogue(),
      api().getOffresVente()
    ]);

    return {
      catalogueRows: Array.isArray(catalogueRows) ? catalogueRows : [],
      offresRows: Array.isArray(offresRows) ? offresRows : []
    };
  };

  // Signature de l'affichage : recharger les mêmes offres ne remplace pas les
  // boutons (important pour éviter de perdre un tap pendant la synchronisation).
  const getTilesSignature = (catalogue = state.catalogue, offresVente = state.offresVente) => JSON.stringify([
    catalogue.map((product) => [
      product.sku_id, product.parfum_nom, product.format_cl, product.actif,
      product.visible_webapp, product.vendable_seul, product.composable_coffret,
      product.ordre_affichage, product.gamme_tarif, product.image_src
    ]),
    offresVente.map((offer) => [
      offer.offre_id, offer.actif, offer.type_offre, offer.format_cl,
      offer.gamme_tarif, offer.prix_ttc, offer.prix_ht, offer.quantite_bouteilles
    ])
  ]);
  let lastTilesSignature = "";

  // Affichage instantané depuis les dernières données connues, sans requête.
  // Les caches ne sont JAMAIS utilisés pour dédupliquer les ventes : les tickets
  // conservent leur transaction_id et leur file d'attente API indépendants.
  const hydrateCatalogueFromCache = () => {
    const catalogueRows = readCachedArray(STORAGE_KEYS.catalogueCache);
    const offresRows = readCachedArray(STORAGE_KEYS.offresVenteCache);
    if (!catalogueRows.length || !offresRows.length) return false;

    state.catalogue = catalogueRows
      .map((row, index) => normalizeProduct(row, index))
      .filter((product) => product.sku_id && product.parfum_code && product.format_cl);
    state.offresVente = offresRows
      .map((row, index) => normalizeOffer(row, index))
      .filter((offer) => offer.offre_id && offer.type_offre && offer.format_cl);
    if (!state.catalogue.length || !state.offresVente.length) return false;

    state.dataLoaded = true;
    state.catalogueSource = "cache";
    lastTilesSignature = getTilesSignature();
    renderAll({ refreshProducts: true });
    setStatus("Produits disponibles (cache local) · vérification des tarifs en cours.");
    return true;
  };

  const loadData = async () => {
    if (state.catalogue.length === 0) renderProducts();

    try {
      const { catalogueRows, offresRows } = await loadVenteRapideData();

      const catalogue = catalogueRows
        .map((row, index) => normalizeProduct(row, index))
        .filter((product) => product.sku_id && product.parfum_code && product.format_cl);
      const offresVente = offresRows
        .map((row, index) => normalizeOffer(row, index))
        .filter((offer) => offer.offre_id && offer.type_offre && offer.format_cl);

      const signature = getTilesSignature(catalogue, offresVente);
      const tilesChanged = signature !== lastTilesSignature;
      const hasActiveTicket = state.ticketItems.length > 0 ||
        state.draftPack.length > 0 || state.saveInProgress;

      state.mouvementsStock = [];
      state.dataLoaded = true;
      state.catalogueSource = "online";

      if (tilesChanged && hasActiveTicket && state.catalogue.length > 0) {
        // Ne pas afficher un prix cache tout en utilisant un prix réseau différent.
        state.pendingCatalogueUpdate = { catalogue, offresVente, signature };
      } else {
        state.catalogue = catalogue;
        state.offresVente = offresVente;
        lastTilesSignature = signature;
        state.pendingCatalogueUpdate = null;
      }

      writeCachedArray(STORAGE_KEYS.catalogueCache, catalogue);
      writeCachedArray(STORAGE_KEYS.offresVenteCache, offresVente);

      if (offresVente.length === 0) {
        setStatus("Catalogue chargé, mais aucune offre de vente active trouvée.", "isError");
      } else if (state.pendingCatalogueUpdate) {
        setStatus("Tarifs mis à jour : ils seront appliqués après le ticket en cours.");
      } else if (hasActiveSalesContext()) {
        setStatus("");
      }

      renderAll({ refreshProducts: tilesChanged && !state.pendingCatalogueUpdate, deferProductRefresh: true });
    } catch (error) {
      const cachedCatalogue = readCachedArray(STORAGE_KEYS.catalogueCache);
      const cachedOffres = readCachedArray(STORAGE_KEYS.offresVenteCache);

      if (cachedCatalogue.length > 0 || cachedOffres.length > 0) {
        state.catalogue = cachedCatalogue.map((row, index) => normalizeProduct(row, index));
        state.offresVente = cachedOffres.map((row, index) => normalizeOffer(row, index));
        state.mouvementsStock = [];
        state.dataLoaded = true;
        state.catalogueSource = "cache";

        setStatus(
          "Connexion catalogue indisponible · produits et tarifs du cache local.",
          "isError"
        );
        renderAll({ refreshProducts: state.pendingProductRefresh });
        return;
      }

      state.dataLoaded = true;
      state.catalogueSource = "error";
      state.catalogue = [];
      state.offresVente = [];
      state.mouvementsStock = [];

      setStatus(`Impossible de charger les données : ${error.message}`, "isError");
      renderAll({ refreshProducts: true });
    }
  };

  document.addEventListener("click", (event) => {
    if (state.saveInProgress) return;
    const draftRemoveButton = event.target.closest("[data-remove-draft-code]");
    if (draftRemoveButton) {
      removeOneDraftProduct(draftRemoveButton.dataset.removeDraftCode);
      return;
    }

    const modeButton = event.target.closest(".saleModeBtn");
    if (modeButton) {
      if (blockMixedPartialEdit()) return;
      state.selectedMode = modeButton.dataset.saleMode;
      state.draftPack = [];
      setStatus("");
      renderAll({ refreshProducts: true });
      return;
    }

    const productButton = event.target.closest(".productBtn");
    if (productButton) {
      const product = findProductBySku(productButton.dataset.sku);
      if (!product) return;

      if (isBoxMode()) {
        addProductToDraftPack(product);
      } else {
        addBottle(product);
      }

      renderAll();
      return;
    }

    const paymentButton = event.target.closest(".paymentBtn");
    if (paymentButton) {
      if (hasReceivedMixedTender() && paymentButton.dataset.payment !== "MIXTE") {
        blockMixedPartialEdit();
        return;
      }
      if (getPendingSumup() && paymentButton.dataset.payment !== state.paymentMode) {
        setStatus("Une tentative SumUp est en cours. Confirme son résultat avant de changer de paiement.", "isError");
        return;
      }
      if (state.mixedPayment?.transactionId && paymentButton.dataset.payment !== "MIXTE") {
        setStatus("Ce paiement mixte contient déjà des sommes encaissées. Termine la CB ou utilise l’annulation explicite.", "isError");
        return;
      }
      state.paymentMode = paymentButton.dataset.payment;
      if (state.paymentMode !== "MIXTE") state.mixedPayment = null;
      setStatus("");
      renderPayment();
      if (state.paymentMode === "MIXTE") openMixedPayment();
      return;
    }

    const giftButton = event.target.closest("[data-gift-item]");
    if (giftButton) {
      offerOneBottle(giftButton.dataset.giftItem);
      return;
    }

    const qtyButton = event.target.closest("[data-action][data-item]");
    if (qtyButton) {
      const delta = qtyButton.dataset.action === "increment" ? 1 : -1;
      changeBottleQty(qtyButton.dataset.item, delta);
      setStatus("");
      renderAll();
      return;
    }

    const removeButton = event.target.closest("[data-remove-item]");
    if (removeButton) {
      removeTicketItem(removeButton.dataset.removeItem);
      setStatus("");
      renderAll();
    }
  });

  document.addEventListener("change", (event) => {
    const boxInput = event.target.closest("[data-box-price]");
    if (boxInput && editId && !state.saveInProgress) {
      const item = state.ticketItems.find(i => i.item_id === boxInput.dataset.boxPrice);
      const price = moneyToCents(boxInput.value);
      if (!item || price === null) { setStatus("Prix de coffret invalide.", "isError"); return; }
      const ratio = Number(item.prix_ttc) ? Number(item.prix_ht) / Number(item.prix_ttc) : 1;
      const total = price / 100;
      if (total < Number(item.supplement_ttc || 0)) { item.supplement_ttc = 0; item.supplement_parfum_code = ""; }
      item.prix_ttc = total; item.prix_ht = formatAmount(total * ratio);
      item.base_price = formatAmount(total - Number(item.supplement_ttc || 0));
      item.base_price_ht = formatAmount(item.prix_ht - Number(item.supplement_ttc || 0) * ratio);
      renderAll(); return;
    }
    const priceInput = event.target.closest("[data-item-price]");
    if (!priceInput || state.saveInProgress) return;
    setBottleUnitPrice(priceInput.dataset.itemPrice, priceInput.value);
  });

  els.amountPaidInput.addEventListener("input", () => {
    state.amountManuallyEdited = els.amountPaidInput.value.trim() !== "";
    if (direct) saveDirectDraft();
  });

  [els.mixedCashInput, els.mixedChequeInput].forEach((input) => {
    input?.addEventListener("focus", () => {
      if (!input.readOnly && !input.disabled && input.value !== "" && moneyToCents(input.value) === 0) {
        input.value = "";
        updateMixedPaymentPreview();
      }
    });
    input?.addEventListener("input", updateMixedPaymentPreview);
  });
  els.mixedCardOverrideInput?.addEventListener("input", updateMixedPaymentPreview);
  els.mixedPaymentCancelBtn?.addEventListener("click", () => {
    if (hasReceivedMixedTender()) {
      els.mixedPaymentOverlay.hidden = true;
      return;
    }
    els.mixedPaymentOverlay.hidden = true;
    state.paymentMode = "ESP";
    state.mixedPayment = null;
    renderPayment();
  });
  els.mixedPaymentCancelPartialBtn?.addEventListener("click", cancelMixedPartialAfterRefund);
  els.mixedResumeBtn?.addEventListener("click", () => {
    if (!state.saveInProgress) openMixedPayment();
  });
  els.mixedPaymentConfirmBtn?.addEventListener("click", async () => {
    if (!state.contextLoaded || !hasActiveSalesContext() || !hasSelectedSeller() || state.journeeActive?.can_sell !== true) {
      setStatus("La journée de vente doit être vérifiée avant de reprendre l’encaissement. Le paiement partiel est conservé.", "isError");
      return;
    }
    try { await ensureMixedBackendCapability(); }
    catch (error) { setStatus(error.message, "isError"); return; }
    if (state.saveInProgress || getPendingSumup() || mixedHasUncertainSale()) {
      setStatus("Un encaissement reste à confirmer. Vérifie son résultat avant de modifier la répartition.", "isError");
      return;
    }
    const split = updateMixedPaymentPreview();
    if (!split.valid) return;
    const previous = state.mixedPayment;
    const partialRecord = readJson(STORAGE_KEYS.mixedPaymentPartial, null);
    let originalTransaction = previous?.originalTransaction;
    if (partialRecord?.transaction) {
      const partial = partialRecord.transaction;
      const terminalStatuses = ["FAILED", "CANCELLED", "REFUNDED", "CHARGEBACK", "MANUELLEMENT_VERIFIE_REFUSE_OU_ANNULE"];
      if (!previous?.transactionId || previous.transactionId !== partial.transaction_id ||
          !terminalStatuses.includes(String(partialRecord.sumup_resolution_status || "").toUpperCase()) ||
          moneyToCents(partial.montant_esp || 0) !== split.cashCents ||
          moneyToCents(partial.montant_chq || 0) !== split.chequeCents) {
        setStatus("Paiement partiel non résolu ou sommes déjà reçues incohérentes : aucune modification autorisée.", "isError");
        return;
      }
      const updated = {
        ...partial,
        paiement_repartition_prevue_json: JSON.stringify({
          especes: centsToAmount(split.cashCents),
          cheque: centsToAmount(split.chequeCents),
          cb: centsToAmount(split.cbCents)
        }),
        updated_at: new Date().toISOString()
      };
      try {
        writeCriticalJson(STORAGE_KEYS.mixedPaymentPartial, { ...partialRecord, transaction: updated });
      } catch (error) {
        setStatus("Impossible de conserver la nouvelle répartition : " + error.message, "isError");
        return;
      }
      originalTransaction = updated;
    }
    state.mixedPayment = {
      cashCents: split.cashCents,
      chequeCents: split.chequeCents,
      cbCents: split.cbCents,
      externalCb: Boolean(els.mixedExternalCb?.checked),
      transactionId: previous?.transactionId || createLocalTransactionId(),
      originalTransaction
    };
    els.mixedPaymentOverlay.hidden = true;
    renderPayment();
    if (state.mixedPayment.externalCb && split.cbCents > 0) {
      showExternalCbConfirm();
      return;
    }
    await saveTicket();
  });

  els.clearDraftPackBtn.addEventListener("click", () => {
    if (state.saveInProgress || blockMixedPartialEdit()) return;
    state.draftPack = [];
    setStatus("");
    renderAll();
  });

  els.addPackBtn.addEventListener("click", () => { if (!state.saveInProgress) addPackToTicket(); });
  els.clearTicketBtn.addEventListener("click", () => {
    if (state.saveInProgress || getPendingSumup()) return;
    clearTicket();
  });
  els.undoBtn.addEventListener("click", () => {
    if (state.saveInProgress || getPendingSumup()) return;
    undoLast();
  });
  els.saveTicketBtn.addEventListener("click", () => {
    if (state.paymentMode === "MIXTE" && !getPendingSumup()) {
      if (state.mixedPayment?.externalCb && mixedHasUncertainSale()) {
        showExternalCbConfirm();
        return;
      }
      if (getStoredMixedPartial() && !mixedHasUncertainSale()) {
        openMixedPayment();
        return;
      }
      if (state.mixedPayment?.externalCb) {
        showExternalCbConfirm();
        return;
      }
    }
    saveTicket();
  });
  els.openDayDetailsBtn?.addEventListener("click", () => openDetails("day"));
  els.eventRevenueStrip?.addEventListener("click", () => openDetails("event"));
  els.closeDayDetailsBtn?.addEventListener("click", closeDayDetails);
  els.dayDetailsOverlay?.addEventListener("click", (event) => {
    if (event.target === els.dayDetailsOverlay) closeDayDetails();
  });
  document.addEventListener("keydown", (event) => {
    if (els.dayDetailsOverlay?.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeDayDetails();
    }
    if (event.key === "Tab" && els.closeDayDetailsBtn) {
      // Une seule action dans cette modale : conserver le focus sur Fermer.
      event.preventDefault();
      els.closeDayDetailsBtn.focus();
    }
  });
  els.refreshDaySummaryBtn?.addEventListener("click", () => {
    if (state.saveInProgress || getPendingSumup()) return;
    loadContext().catch(console.warn);
    scheduleSaleGoalRefresh();
  });
  els.externalCbBtn?.addEventListener("click", showExternalCbConfirm);
  els.externalCbConfirmBtn?.addEventListener("click", confirmExternalCbSale);
  els.externalCbCancelBtn?.addEventListener("click", closeExternalCbConfirm);

  if (els.sumupConfirmSuccessBtn) {
    els.sumupConfirmSuccessBtn.addEventListener("click", () => {
      confirmSumupSuccess();
    });
  }

  if (els.sumupConfirmFailBtn) {
    els.sumupConfirmFailBtn.addEventListener("click", confirmSumupFailure);
  }

  if (els.sumupReturnBtn) {
    els.sumupReturnBtn.addEventListener("click", reopenSumup);
  }
  els.sumupRecoverStorageBtn?.addEventListener("click", async () => {
    if (state.saveInProgress || !getPendingSumup()) return;
    const cleanup = window.LugdurumSalesCacheCleanup;
    state.saveInProgress = true;
    renderPayment();
    try {
      let result = cleanup?.recoverEmergency?.();
      if (!result) throw new Error("Outil de récupération indisponible.");
      if (!result.critical_reserve_available && navigator.onLine === true && typeof cleanup.run === "function") {
        els.sumupConfirmText.textContent = "Comparaison des ventes avec Sheets…";
        await cleanup.run();
        result = cleanup.recoverEmergency();
      }
      const pending = getPendingSumup();
      if (pending) showSumupConfirm(pending, result.critical_reserve_available
        ? "Espace récupéré. Si ce paiement a déjà été enregistré sur un autre appareil, ne confirme pas une seconde fois. Sinon, vérifie le paiement puis confirme manuellement."
        : "Marge de stockage toujours insuffisante. Le ticket reste conservé. Ne relance pas le paiement.");
    } catch (error) {
      const pending = getPendingSumup();
      if (pending) showSumupConfirm(pending, "Récupération interrompue : " + error.message + ". Ne relance pas le paiement.");
    } finally {
      state.saveInProgress = false;
      renderPayment();
    }
  });
  if (els.sumupContinueBtn) {
    els.sumupContinueBtn.addEventListener("click", () => {
      if (!state.saveInProgress) hideSumupConfirm();
    });
  }

  // Sur iOS, focus et visibilitychange arrivent souvent ensemble au retour
  // de SumUp. Une seule lecture des transactions suffit.
  let resumeSummaryTimer = null;
  const refreshSummaryOnResume = () => {
    // Une date métier différente invalide le contexte actif, sauf si un ticket
    // est en cours : le panier reste intact et aucune vente n'est réaffectée.
    const activeDay = state.journees.find((item) =>
      String(item.journee_id || "") === String(state.journeeActive?.journee_id || "")
    );
    const todayParis = window.LugdurumDayContext?.parisDateIso();
    if (activeDay && todayParis && String(activeDay.date || "").slice(0, 10) !== todayParis) {
      if (state.ticketItems.length || state.draftPack.length || state.saveInProgress || getPendingSumup()) {
        setStatus("La date a changé. Ton ticket est conservé ; termine ou annule-le avant d’ouvrir la journée du jour.", "isError");
      } else {
        loadContext().catch(console.warn);
      }
      return;
    }
    // Vérification du paiement prioritaire : ne pas lancer une lecture
    // de toutes les transactions au même moment qu'un retour SumUp.
    if (!hasActiveSalesContext() || getPendingSumup() || state.saveInProgress) return;
    if (resumeSummaryTimer) window.clearTimeout(resumeSummaryTimer);
    resumeSummaryTimer = window.setTimeout(() => {
      resumeSummaryTimer = null;
      loadDaySummaryFromNetwork({ silent: true }).catch(console.warn);
      loadStockSummaryFromNetwork().catch(console.warn);
    }, 350);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    checkPendingSumup();
    refreshSummaryOnResume();
    scheduleSaleGoalRefresh();
  });

  window.addEventListener("focus", () => {
    checkPendingSumup();
    refreshSummaryOnResume();
  });

  // Au retour du réseau, revérifier la journée seulement si aucun panier,
  // paiement SumUp ou enregistrement n'est en cours.
  window.addEventListener("online", () => {
    scheduleSaleGoalRefresh();
    if (state.ticketItems.length || state.draftPack.length ||
        state.saveInProgress || getPendingSumup()) return;
    loadContext();
  });

  window.LugdurumUsers?.mount({
    button: els.saleSellerBtn,
    nameElement: els.saleSellerName,
    canChange() {
      return !state.saveInProgress && !getPendingSumup() && !state.failedTicket && !hasReceivedMixedTender();
    },
    onBlocked() {
      if (hasReceivedMixedTender()) blockMixedPartialEdit();
      else setStatus("Termine ou annule le paiement en cours avant de changer de vendeur.", "isError");
    },
    onChange(user) {
      if (direct) {
        fillDirectSellers();
        state.journeeActive.user_id = directEl("directSeller").value;
        state.journeeActive.can_sell = Boolean(user && state.journeeActive.user_id);
        renderAll(); return;
      }
      if (blockMixedPartialEdit()) return;
      state.journeeActive.user_id = user.user_id;
      state.journeeActive.vendeur = user.nom;
      const day = state.journees.find((item) => String(item.journee_id || "") === String(state.journeeActive.journee_id || ""));
      const stock = state.missionsStock.find((item) => String(item.mission_id || "") === String(state.journeeActive.mission_id || ""));
      const permission = window.LugdurumDayContext?.canSell(day, user.user_id, stock);
      state.journeeActive.can_sell = permission?.allowed === true;
      state.journeeActive.read_only = permission?.allowed !== true;
      setStatus(permission?.allowed
        ? "Vendeur actif sur cet appareil : " + user.nom
        : "Consultation uniquement : " + (permission?.reason === "stock_missing" ? "mission de stock non associée." : "ce vendeur n’est pas autorisé sur cette journée."), permission?.allowed ? "isSuccess" : "isError");
      renderPayment();
    }
  });
  // Pas de requête utilisateurs bloquante au démarrage des ventes.

  // Le CA est commun aux deux vendeurs, pas aux caches de leurs téléphones.
  // Réseau seulement en avant-plan et sans concurrence avec SumUp / sync.
  window.setInterval?.(() => {
    if (document.visibilityState === "hidden" ||
        state.daySummary.isLoading || state.saveInProgress ||
        getPendingSumup() || !hasActiveSalesContext()) return;
    loadDaySummaryFromNetwork({ silent: true }).catch(console.warn);
    loadStockSummaryFromNetwork().catch(console.warn);
  }, 90000);

  window.addEventListener("lugdurum:sync-status", (event) => {
    const detail = event.detail || {};
    const pendingCount = Number(detail.pending_count || 0);
    if (detail.status === "synced" && (detail.synced_count > 0 || detail.last_synced_action)) scheduleSaleGoalRefresh();

    if (state.lastQueuedSumupId) {
      if (pendingCount === 0 && ["synced", "idle"].includes(detail.status)) {
        state.lastQueuedSumupId = "";
        setStatus("Ticket SumUp et sorties de stock synchronisés avec Google Sheets.", "isSuccess");
        refreshDaySummaryAfterSale();
      } else if (detail.status === "error") {
        setStatus(
          `Paiement SumUp confirmé, mais synchronisation en erreur (${pendingCount} en attente). Conserve les données locales et consulte le diagnostic synchro.`,
          "isError"
        );
      }
      return;
    }

    if (pendingCount > 0 && state.ticketItems.length === 0 && !getPendingSumup()) {
      setStatus(`${pendingCount} écriture(s) en attente de synchronisation.`, "isError");
    }
  });

  // Une PWA relancée au retour de SumUp ne doit pas concurrencer la
  // vérification du paiement avec getCoreData (parfois plusieurs secondes).
  let postSumupLoadTimer = null;
  const schedulePostSumupDataLoad = () => {
    if (!state.deferredLoadForSumup || postSumupLoadTimer) return;
    state.deferredLoadForSumup = false;
    postSumupLoadTimer = window.setTimeout(() => {
      postSumupLoadTimer = null;
      loadContext();
      loadData();
      scheduleSaleGoalRefresh();
    }, 2500);
  };

  handleSumupCallbackParams();
  if (!hydrateCatalogueFromCache()) renderAll();

  function fillDirectSellers() {
    const actor = window.LugdurumUsers?.getCurrent();
    const select = directEl("directSeller");
    const previous = select.value;
    const users = (window.LugdurumUsers?.list() || []).filter(u => actor && (actor.role === "admin" || u.user_id === actor.user_id));
    select.replaceChildren(...users.map(u => {
      const option = document.createElement("option"); option.value = u.user_id; option.textContent = u.nom; return option;
    }));
    select.value = users.some(u => u.user_id === previous) ? previous : actor?.user_id || "";
    select.disabled = users.length < 2;
  }
  function showDirectConfirmation(tx) {
    const panel = directEl("directConfirmation");
    if (!panel) return;
    const copy = directEl("directConfirmedTicket");
    copy.innerHTML = els.ticketLines.innerHTML;
    copy.querySelectorAll("button,input").forEach(el => { el.disabled = true; });
    directEl("directConfirmedTotal").textContent = formatCurrency(tx.total_encaisse_ttc);
    panel.hidden = false;
    panel.scrollIntoView({ block:"start" });
    directEl("directShare").onclick = async () => {
      const text = window.LugdurumDirect.summarize({ ventes:[{ ...tx, total_vente_ttc:tx.total_encaisse_ttc }], lignes:tx.lignes }).length
        ? "Ticket Lugdurum\n" + (tx.lignes || []).map(l => l.parfum_nom + " · " + l.format_cl + " cL × " + l.quantite).join("\n") +
          "\nTotal : " + formatCurrency(tx.total_encaisse_ttc) : "";
      try { if (navigator.share) await navigator.share({ title:"Ticket Lugdurum", text }); else if (navigator.clipboard) await navigator.clipboard.writeText(text); }
      catch (error) { if (error.name !== "AbortError") setStatus("Partage indisponible.", "isError"); }
    };
  }
  if (direct) {
    document.body.classList.add("page-direct");
    const transfer = document.createElement("button");
    transfer.className = "paymentBtn"; transfer.type = "button";
    transfer.dataset.payment = "VIR"; transfer.textContent = "Virement";
    document.querySelector(".paymentTabs").appendChild(transfer);
    directEl("directFields").hidden = false;
    directEl("salePageTitle").textContent = "Vente directe";
    document.querySelector(".saleTopbar .backBtn").href = "./ventes-directes.html";
    directEl("directDate").value = window.LugdurumDirect.parisDate();
    directEl("directPaymentDate").value = window.LugdurumDirect.parisDate();
    directEl("amountPaidLabel").textContent = "Total de vente après remise";
    directEl("externalCbDescription").textContent = "Le ticket sera enregistré comme CB externe.";
    fillDirectSellers();
    if (editId) {
      directEl("salePageTitle").textContent = "Correction de vente directe";
      directEl("directReasonLabel").hidden = false;
      directEl("directRecordingLabel").hidden = true;
      directEl("directSeller").disabled = true;
      document.querySelector(".paymentBlock").hidden = true;
      directEl("directConnection").textContent = "Les règlements reçus sont conservés.";
      if (directEdit && !pendingContext) {
        restoreTicketFromTransaction({ detail_ticket:directEdit.detail_ticket,
          total_encaisse_ttc:directEdit.total_vente_ttc, mode_paiement:"ESP" });
        applyDirectMeta({ date:directEdit.date_vente, seller:directEdit.user_id,
          client:directEdit.client, note:directEdit.note, recording:"unpaid" });
        state.amountManuallyEdited = Number(directEdit.total_vente_ttc) !== Number(directEdit.total_catalogue_ttc);
      } else setStatus("Rouvre le ticket depuis l’historique.", "isError");
    }
    const draft = readContextRecord(directDraftKey);
    if (draft && !pendingContext && !editId) {
      state.ticketItems = Array.isArray(draft.items) ? draft.items : [];
      state.draftPack = Array.isArray(draft.pack) ? draft.pack : [];
      if (SALE_MODES[draft.mode]) state.selectedMode = draft.mode;
      state.paymentMode = draft.payment === "MIXTE" ? "ESP" : draft.payment || "ESP";
      applyDirectMeta(draft.meta);
      state.amountManuallyEdited = Boolean(draft.edited);
      els.amountPaidInput.value = draft.amount || "";
    } else if (pendingContext?.direct_meta) applyDirectMeta(pendingContext.direct_meta);
    updateDirectFields();
    directInitialized = true;
    directEl("directFields").addEventListener("input", () => {
      if (state.failedTicket || getPendingSumup() || hasReceivedMixedTender()) return;
      updateDirectFields();
      if (["unpaid","partial"].includes(directEl("directRecording").value)) {
        state.paymentMode = "ESP"; state.mixedPayment = null;
      }
      state.journeeActive.user_id = directEl("directSeller").value;
      state.journeeActive.can_sell = Boolean(directMeta().actor && directMeta().seller);
      renderPayment(); saveDirectDraft();
    });
    directEl("directNext").addEventListener("click", () => {
      directEl("directConfirmation").hidden = true;
      directEl("directRecording").value = "live";
      directEl("directClient").value = ""; directEl("directNote").value = "";
      state.paymentMode = "ESP"; updateDirectFields(); renderAll();
      directEl("directFields").scrollIntoView({ block:"start" });
    });
    window.addEventListener("offline", updateDirectFields);
    window.addEventListener("online", updateDirectFields);
    directEl("directFields").addEventListener("change", () => {
      if (directEl("directRecording").value === "recorded" && state.paymentMode === "MIXTE") state.mixedPayment = null;
    });
  }
  const waitingSumup = getPendingSumup();
  if (waitingSumup?.transaction) {
    // Contexte local fiable du ticket sauvegardé AVANT d'ouvrir SumUp.
    // Aucun chargement des transactions Sheets avant vérification.
    state.deferredLoadForSumup = true;
    const transaction = waitingSumup.transaction;
    if (direct || transaction.mode_paiement === "MIXTE") restoreTicketFromTransaction(transaction);
    state.journeeActive = {
      ...state.journeeActive,
      mission_id: transaction.stock_mission_id || transaction.mission_id || "",
      journee_id: transaction.journee_id || "",
      user_id: transaction.user_id || state.journeeActive.user_id,
      label: "Journée active",
      date_label: "Contexte local chargé"
    };
    renderAll();
    checkPendingSumup();
  } else {
    const mixedPartial = readJson(STORAGE_KEYS.mixedPaymentPartial, null);
    if (mixedPartial?.transaction?.mode_paiement === "MIXTE") {
      const transaction = mixedPartial.transaction;
      restoreTicketFromTransaction(transaction);
      state.journeeActive = {
        ...state.journeeActive,
        mission_id: transaction.stock_mission_id || transaction.mission_id || "",
        journee_id: transaction.journee_id || "",
        user_id: transaction.user_id || state.journeeActive.user_id,
        label: "Reprise d’un paiement mixte",
        date_label: "Sommes espèces/chèque déjà conservées ; seule la CB reste à régler."
      };
    }
    loadContext();
    loadData();
    checkPendingSumup();
  }
  window.LugdurumCollectiveGoal?.init({ canRefresh: canRefreshSaleGoal });
})();
