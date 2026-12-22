(() => {
  "use strict";

  /*
    Stats produits V9 :
    - API Google Sheets prioritaire.
    - Chargement via getCoreData() si disponible, sinon getters séparés.
    - Cache/localStorage uniquement si l’API est indisponible.
    - Analyse ventes_lignes pour les ventes marchés.
    - Fallback depuis detail_ticket pour les transactions sans lignes.
    - Analyse commandes_lignes + commandes_pro pour les ventes cavistes / pro.
    - Fusionne toutes les lignes dans une source normalisée commune.
    - Filtre par année.
    - Filtre lieu de vente :
      - ALL = marchés + cavistes
      - MARCHES = ventes terrain
      - CAVISTES = commandes pro / cavistes
    - Filtre format en chips :
      - ALL
      - 50
      - 20
    - Année statistique marchés via journees_vente.date.
    - Année statistique cavistes via date_livraison_prevue || date_commande || created_at.
    - Sépare :
      50 cL = bouteilles vendues
      20 cL = compositions / coffrets
    - Rendu visuel cohérent :
      médailles top 3, barre de progression partout, quantité toujours à droite.
    - SKU masqué dans l’interface.
    - Tuiles plus aérées.
    - Visuel parfum en fond avec effet verre dépoli / verre brossé.
    - Utilise ./assets/parfums/{code}.webp.
  */

  const CACHE_KEYS = {
    transactions: "lugdurum_transactions_cache",
    ventesLignes: "lugdurum_ventes_lignes_cache",
    catalogue: "lugdurum_catalogue_cache",
    journees: "lugdurum_journees_cache",
    commandesPro: "lugdurum_commandes_pro_cache",
    commandesLignes: "lugdurum_commandes_lignes_cache"
  };

  const LEGACY_KEYS = {
    transactions: [
      "lugdurum_transactions_cache",
      "lugdurum_transactions",
      "lugdurum_transactions_backup",
      "lugdurum_pending_transactions"
    ],
    ventesLignes: [
      "lugdurum_ventes_lignes_cache",
      "lugdurum_ventes_lignes"
    ],
    catalogue: [
      "lugdurum_catalogue_cache"
    ],
    journees: [
      "lugdurum_journees_cache",
      "lugdurum_journees"
    ],
    commandesPro: [
      "lugdurum_commandes_pro_cache",
      "lugdurum_commandes_pro"
    ],
    commandesLignes: [
      "lugdurum_commandes_lignes_cache",
      "lugdurum_commandes_lignes"
    ]
  };

  const CORE_TABLES = [
    "transactions",
    "ventesLignes",
    "catalogue",
    "journees",
    "missions",
    "commandesPro",
    "commandesLignes",
    "ventesSiteWix"
  ];

  const SALES_CHANNELS = {
    ALL: "ALL",
    MARCHES: "MARCHES",
    CAVISTES: "CAVISTES",
    WIX: "WIX",
    DIRECT: "DIRECT"
  };

  const CURRENT_YEAR = String(new Date().getFullYear());

  const state = {
    source: "loading",
    apiMode: "",
    loadError: "",
    directSales: { ventes:[], lignes:[], reglements:[] },
    transactions: [],
    lignes: [],
    catalogue: [],
    journees: [],
    missions: [],
    commandesPro: [],
    commandesLignes: [],
    ventesSiteWix: [],
    filters: {
      year: "AUTO",
      salesChannel: SALES_CHANNELS.ALL,
      format: "ALL",
      search: ""
    }
  };

  const els = {
    year: document.getElementById("productYearSelect"),
    salesChannelChips: Array.from(document.querySelectorAll("[data-sales-channel-filter]")),
    formatChips: Array.from(document.querySelectorAll("[data-format-filter]")),
    search: document.getElementById("productSearchInput"),

    bottles: document.getElementById("productTotalQty"),
    revenue: document.getElementById("productTotalRevenue"),
    topProduct: document.getElementById("productTopProduct"),
    references: document.getElementById("productCount"),

    formatList: document.getElementById("productFormatBreakdown"),
    list: document.getElementById("productCards"),
    status: document.getElementById("statsProductsStatus"),
    detailDialog: document.getElementById("productDetailsDialog"),
    detailTitle: document.getElementById("productDetailsTitle"),
    detailContent: document.getElementById("productDetailsContent"),
    detailClose: document.getElementById("productDetailsClose")
  };

  const api = () => window.LugdurumAPI || null;
  const hasApi = () => Boolean(api());

  const waitForApi = (timeoutMs = 1800) =>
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

  const readJsonNullable = (key) => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? null : JSON.parse(raw);
    } catch {
      return null;
    }
  };

  const readFirstArray = (keys) => {
    for (const key of keys) {
      const value = readJsonNullable(key);
      if (Array.isArray(value)) return value;
    }

    return [];
  };

  const writeJson = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Cache non critique.
    }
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

  const formatAmount = (value) =>
    Math.round((toNumber(value, 0) + Number.EPSILON) * 100) / 100;

  const formatCurrency = (value) => {
    const amount = formatAmount(value);

    return new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    }).format(amount);
  };

  const getYearFromDate = (value) => {
    const text = String(value || "").slice(0, 10);
    const match = text.match(/^(\d{4})-/) || text.match(/^(\d{4})/);
    return match ? match[1] : "";
  };

  const setText = (element, value) => {
    if (element) element.textContent = value;
  };

  const setStatus = (message, type = "") => {
    if (!els.status) return;

    els.status.textContent = message;
    els.status.className = "statsStatus statsProductsStatus";

    if (type) els.status.classList.add(type);
  };

  const isInvalidStatus = (value) => {
    const status = normalizeText(value);

    return [
      "annule",
      "annulee",
      "annulé",
      "annulée",
      "refuse",
      "refusee",
      "refusé",
      "refusée",
      "rembourse",
      "remboursee",
      "remboursé",
      "remboursée"
    ].includes(status);
  };

  const isValidStatus = (item) => {
    const status =
      item?.statut ??
      item?.statut_commande ??
      item?.commande_statut ??
      item?.paiement_statut ??
      "validee";

    return !isInvalidStatus(status) &&
      !(String(item?.mode_paiement || "").toUpperCase() === "MIXTE" && window.LugdurumPayment?.isPartial(item));
  };

  const getTransactionId = (transaction) =>
    String(transaction?.transaction_id || transaction?.id || "").trim();

  const getJourneeId = (journee) =>
    String(journee?.journee_id || "").trim();

  const getCommandeId = (commande) =>
    String(
      commande?.commande_id ||
      commande?.commande_pro_id ||
      commande?.id ||
      ""
    ).trim();

  const getCommandeIdFromLine = (line) =>
    String(
      line?.commande_id ||
      line?.commande_pro_id ||
      line?.order_id ||
      ""
    ).trim();

  const getTransactionAmount = (transaction) =>
    toNumber(
      transaction?.total_encaisse_ttc ??
      transaction?.total_encaisse ??
      transaction?.total_catalogue_ttc ??
      transaction?.total_catalogue,
      0
    );

  const parseDetailTicket = (transaction) => {
    const raw = transaction?.detail_ticket;

    if (Array.isArray(raw)) return raw;
    if (typeof raw !== "string" || !raw.trim()) return [];

    try {
      const value = JSON.parse(raw);
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  };

  const parseSku = (skuId) => {
    const text = String(skuId || "").trim();
    const parts = text.split("_");

    const maybeFormat = parts
      .map((part) => toNumber(part, 0))
      .find((number) => number === 50 || number === 20);

    return {
      parfum_code: String(parts[0] || "").toUpperCase(),
      format_cl: maybeFormat || 0
    };
  };

  const getParfumImageUrl = (product) => {
    const code = String(product?.parfum_code || "")
      .trim()
      .toLowerCase();

    if (!code || code === "?") return "";

    return `./assets/parfums/${code}.webp`;
  };

  const getProductImageFromCatalogue = (item) => {
    if (!item || typeof item !== "object") return "";

    return String(
      item.tuile_url ||
      item.tile_url ||
      item.visuel_url ||
      item.image_url ||
      item.image ||
      item.background_url ||
      item.background ||
      item.asset_url ||
      item.photo_url ||
      item.photo ||
      item.image_src ||
      ""
    ).trim();
  };

  const getProductImageUrl = (product, catalogueItem = null) =>
    getProductImageFromCatalogue(catalogueItem) ||
    String(product?.image_url || product?.image_src || "").trim() ||
    getParfumImageUrl(product);

  const getCatalogueBySku = () =>
    state.catalogue.reduce((map, item) => {
      const skuId = String(item?.sku_id || "").trim();
      if (skuId) map.set(skuId, item);
      return map;
    }, new Map());

  const getCatalogueByParfumCode = () =>
    state.catalogue.reduce((map, item) => {
      const code = String(item?.parfum_code || "").trim().toUpperCase();
      const current = map.get(code);

      if (!code) return map;

      if (!current || getProductImageFromCatalogue(item)) {
        map.set(code, item);
      }

      return map;
    }, new Map());

  const getJourneeById = () =>
    state.journees.reduce((map, journee) => {
      const id = getJourneeId(journee);
      if (id) map.set(id, journee);
      return map;
    }, new Map());

  const getTransactionById = () =>
    state.transactions.reduce((map, transaction) => {
      const id = getTransactionId(transaction);

      if (id && isValidStatus(transaction)) {
        map.set(id, transaction);
      }

      return map;
    }, new Map());

  const getCommandeById = () =>
    state.commandesPro.reduce((map, commande) => {
      const id = getCommandeId(commande);

      if (id && isValidStatus(commande)) {
        map.set(id, commande);
      }

      return map;
    }, new Map());

  const getBusinessDate = (rawLine, transaction, journeeMap) => {
    const lineJourneeId = String(rawLine?.journee_id || "").trim();
    const transactionJourneeId = String(transaction?.journee_id || "").trim();

    const journee =
      journeeMap.get(lineJourneeId) ||
      journeeMap.get(transactionJourneeId) ||
      null;

    return (
      journee?.date ||
      journee?.date_journee ||
      journee?.date_debut ||
      rawLine?.date_vente ||
      rawLine?.date ||
      transaction?.date_vente ||
      transaction?.date ||
      transaction?.date_heure ||
      rawLine?.date_heure ||
      transaction?.created_at ||
      rawLine?.created_at ||
      ""
    );
  };

  const getCommandeBusinessDate = (rawLine, commande) =>
    rawLine?.date_livraison_prevue ||
    commande?.date_livraison_prevue ||
    rawLine?.date_commande ||
    commande?.date_commande ||
    rawLine?.date ||
    commande?.date ||
    rawLine?.date_heure ||
    commande?.date_heure ||
    rawLine?.created_at ||
    commande?.created_at ||
    "";

  const normalizeLine = (rawLine, transactionMap, catalogueMap, journeeMap) => {
    const transactionId = String(rawLine?.transaction_id || rawLine?.transactionId || "").trim();
    const transaction = transactionMap.get(transactionId) || null;

    const skuId = String(rawLine?.sku_id || rawLine?.sku || "").trim();
    const catalogueItem = catalogueMap.get(skuId) || null;
    const parsedSku = parseSku(skuId);

    const quantity = toNumber(rawLine?.quantite ?? rawLine?.qty ?? rawLine?.quantity, 0);
    const unitPrice = toNumber(rawLine?.prix_unitaire_ttc ?? rawLine?.unit_price ?? rawLine?.prix, 0);

    const lineTotal = toNumber(
      rawLine?.total_catalogue_ligne_ttc ??
      rawLine?.total_ligne_ttc ??
      rawLine?.total_ttc ??
      rawLine?.ca,
      quantity * unitPrice
    );

    const businessDate = getBusinessDate(rawLine, transaction, journeeMap);
    const businessYear = getYearFromDate(businessDate);

    const normalized = {
      ligne_id: String(rawLine?.ligne_id || "").trim(),
      transaction_id: transactionId,
      commande_id: "",
      mission_id: rawLine?.mission_id || transaction?.mission_id || "",
      journee_id: rawLine?.journee_id || transaction?.journee_id || "",
      business_date: businessDate,
      business_year: businessYear,
      sales_channel: SALES_CHANNELS.MARCHES,
      sales_channel_label: "Marchés",
      sku_id: skuId,
      parfum_code: String(
        rawLine?.parfum_code ||
        catalogueItem?.parfum_code ||
        parsedSku.parfum_code ||
        "?"
      ).toUpperCase(),
      parfum_nom: String(
        rawLine?.parfum_nom ||
        catalogueItem?.parfum_nom ||
        rawLine?.nom ||
        parsedSku.parfum_code ||
        "Produit"
      ).trim(),
      format_cl: toNumber(
        rawLine?.format_cl,
        toNumber(catalogueItem?.format_cl, parsedSku.format_cl)
      ),
      quantite: quantity,
      total_ttc: lineTotal,
      image_url: "",
      source: rawLine?.source || transaction?.source || "",
      statut: rawLine?.statut || transaction?.statut || "valide"
    };

    normalized.image_url = getProductImageUrl(normalized, catalogueItem);

    return normalized;
  };

  const normalizeCommandeLine = (rawLine, commandeMap, catalogueMap) => {
    const commandeId = getCommandeIdFromLine(rawLine);
    const commande = commandeMap.get(commandeId) || null;

    if (commandeId && commandeMap.size > 0 && !commande) return null;
    if (commande && !isValidStatus(commande)) return null;

    const skuId = String(rawLine?.sku_id || rawLine?.sku || "").trim();
    const catalogueItem = catalogueMap.get(skuId) || null;
    const parsedSku = parseSku(skuId);

    const quantity = toNumber(rawLine?.quantite ?? rawLine?.qty ?? rawLine?.quantity, 0);
    const unitPrice = toNumber(
      rawLine?.prix_unitaire_ttc ??
      rawLine?.prix_unitaire ??
      rawLine?.unit_price ??
      rawLine?.prix,
      0
    );

    const lineTotal = toNumber(
      rawLine?.total_ligne_ttc ??
      rawLine?.total_catalogue_ligne_ttc ??
      rawLine?.montant_ligne_ttc ??
      rawLine?.total_ttc ??
      rawLine?.ca,
      quantity * unitPrice
    );

    const businessDate = getCommandeBusinessDate(rawLine, commande);
    const businessYear = getYearFromDate(businessDate);

    const normalized = {
      ligne_id: String(rawLine?.ligne_id || rawLine?.commande_ligne_id || "").trim(),
      transaction_id: "",
      commande_id: commandeId,
      mission_id: "",
      journee_id: "",
      business_date: businessDate,
      business_year: businessYear,
      sales_channel: SALES_CHANNELS.CAVISTES,
      sales_channel_label: "Cavistes",
      sku_id: skuId,
      parfum_code: String(
        rawLine?.parfum_code ||
        catalogueItem?.parfum_code ||
        parsedSku.parfum_code ||
        "?"
      ).toUpperCase(),
      parfum_nom: String(
        rawLine?.parfum_nom ||
        catalogueItem?.parfum_nom ||
        rawLine?.nom ||
        rawLine?.libelle ||
        parsedSku.parfum_code ||
        "Produit"
      ).trim(),
      format_cl: toNumber(
        rawLine?.format_cl,
        toNumber(catalogueItem?.format_cl, parsedSku.format_cl)
      ),
      quantite: quantity,
      total_ttc: lineTotal,
      image_url: "",
      source: rawLine?.source || commande?.source || "COMMANDE_PRO",
      statut: rawLine?.statut || commande?.statut || "valide"
    };

    normalized.image_url = getProductImageUrl(normalized, catalogueItem);

    return normalized;
  };

  const pushGenericTicketLine = (lines, transaction, item) => {
    const transactionId = getTransactionId(transaction);
    const quantity = toNumber(item?.quantite ?? item?.qty ?? item?.quantity, 0);

    if (!item?.sku_id || quantity <= 0) return;

    const unitPrice = toNumber(item?.prix_unitaire_ttc ?? item?.unit_price ?? item?.prix, 0);

    lines.push({
      ligne_id: item.ligne_id || "",
      transaction_id: transactionId,
      mission_id: item.mission_id || transaction.mission_id || "",
      journee_id: item.journee_id || transaction.journee_id || "",
      date_heure: transaction.date_heure || transaction.created_at || "",
      sku_id: item.sku_id,
      parfum_code: item.parfum_code || "",
      parfum_nom: item.parfum_nom || "",
      format_cl: item.format_cl || "",
      quantite: quantity,
      total_catalogue_ligne_ttc: toNumber(
        item.total_catalogue_ligne_ttc ??
        item.total_ligne_ttc ??
        item.total_ttc,
        quantity * unitPrice
      ),
      source: item.source || transaction.source || "DETAIL_TICKET",
      statut: item.statut || "valide"
    });
  };

  const buildLinesFromTransactions = (skipTransactionIds = new Set()) => {
    const lines = [];

    state.transactions
      .filter(isValidStatus)
      .forEach((transaction) => {
        const transactionId = getTransactionId(transaction);

        if (transactionId && skipTransactionIds.has(transactionId)) return;

        const ticket = parseDetailTicket(transaction);
        const transactionTotal = getTransactionAmount(transaction);

        ticket.forEach((item) => {
          if (item?.type === "bottle") {
            const quantity = toNumber(item.quantite ?? item.qty ?? item.quantity, 0);
            const unitPrice = toNumber(item.prix_unitaire_ttc ?? item.unit_price ?? item.prix, 0);

            if (!item.sku_id || quantity <= 0) return;

            lines.push({
              ligne_id: item.ligne_id || "",
              transaction_id: transactionId,
              mission_id: transaction.mission_id || "",
              journee_id: transaction.journee_id || "",
              date_heure: transaction.date_heure || transaction.created_at || "",
              sku_id: item.sku_id,
              parfum_code: item.parfum_code,
              parfum_nom: item.parfum_nom,
              format_cl: item.format_cl,
              quantite: quantity,
              total_catalogue_ligne_ttc: toNumber(
                item.total_catalogue_ligne_ttc ?? item.total_ttc,
                quantity * unitPrice
              ),
              source: transaction.source || "DETAIL_TICKET",
              statut: "valide"
            });

            return;
          }

          if (item?.type === "box" && Array.isArray(item.composition)) {
            const boxTotal = toNumber(item.prix_ttc, transactionTotal);
            const unitShare = item.composition.length > 0 ? boxTotal / item.composition.length : 0;

            item.composition.forEach((product) => {
              if (!product?.sku_id) return;

              lines.push({
                ligne_id: product.ligne_id || "",
                transaction_id: transactionId,
                mission_id: transaction.mission_id || "",
                journee_id: transaction.journee_id || "",
                date_heure: transaction.date_heure || transaction.created_at || "",
                sku_id: product.sku_id,
                parfum_code: product.parfum_code,
                parfum_nom: product.parfum_nom,
                format_cl: product.format_cl || item.format_cl || 20,
                quantite: 1,
                total_catalogue_ligne_ttc: unitShare,
                source: transaction.source || "COFFRET",
                statut: "valide"
              });
            });

            return;
          }

          pushGenericTicketLine(lines, transaction, item);
        });
      });

    return lines;
  };

  const dedupeSheetLines = (lines) => {
    const map = new Map();
    const withoutId = [];

    lines.forEach((line) => {
      const id = String(line?.ligne_id || line?.commande_ligne_id || "").trim();

      if (!id) {
        withoutId.push(line);
        return;
      }

      const existing = map.get(id);

      if (!existing) {
        map.set(id, line);
        return;
      }

      const existingUpdated = String(existing.updated_at || existing.created_at || "");
      const lineUpdated = String(line.updated_at || line.created_at || "");

      if (lineUpdated >= existingUpdated) {
        map.set(id, line);
      }
    });

    return [...map.values(), ...withoutId];
  };

  const getBaseLines = () => {
    const validSheetLines = dedupeSheetLines(state.lignes.filter(isValidStatus));

    const transactionIdsWithSheetLines = new Set(
      validSheetLines
        .map((line) => String(line.transaction_id || "").trim())
        .filter(Boolean)
    );

    return [
      ...validSheetLines,
      ...buildLinesFromTransactions(transactionIdsWithSheetLines)
    ];
  };

  const getNormalizedMarketLines = () => {
    const transactionMap = getTransactionById();
    const catalogueMap = getCatalogueBySku();
    const journeeMap = getJourneeById();

    return getBaseLines()
      .filter(isValidStatus)
      .map((line) => normalizeLine(line, transactionMap, catalogueMap, journeeMap))
      .filter((line) => line.quantite > 0)
      .filter((line) => line.sku_id || line.parfum_code)
      .filter((line) => {
        if (!line.transaction_id) return true;

        const transaction = transactionMap.get(line.transaction_id);

        return !transaction || isValidStatus(transaction);
      });
  };

  const getNormalizedCommandeLines = () => {
    const commandeMap = getCommandeById();
    const catalogueMap = getCatalogueBySku();

    return dedupeSheetLines(state.commandesLignes.filter(isValidStatus))
      .map((line) => normalizeCommandeLine(line, commandeMap, catalogueMap))
      .filter(Boolean)
      .filter((line) => line.quantite > 0)
      .filter((line) => line.sku_id || line.parfum_code);
  };

  const isWixOrderEligible = (row) => {
    const orderStatus = normalizeText(row?.statut_commande);
    const paymentStatus = normalizeText(row?.statut_paiement);
    if (["canceled", "cancelled", "annule", "annulee"].includes(orderStatus)) return false;
    if (["refunded", "fully refunded", "fully_refunded", "rembourse", "remboursee", "entierement rembourse"].includes(paymentStatus)) return false;
    const paid = toNumber(row?.montant_regle_ttc, 0);
    const refunded = toNumber(row?.montant_rembourse_ttc, 0);
    return paid - refunded > 0 && (
      ["paid", "partially refunded", "partially_refunded", "partiellement rembourse"].includes(paymentStatus) ||
      (!paymentStatus && paid > 0)
    );
  };

  const compactProductName = (value) =>
    normalizeText(value).replace(/[^a-z0-9]/g, "");

  const getWixBoxOptions = (rawOptions) => {
    const text = String(rawOptions || "").trim();
    if (!text) return [];
    return text.split("|").map(part => part.trim()).filter(Boolean).map(part => {
      const colon = part.indexOf(":");
      return (colon >= 0 ? part.slice(colon + 1) : part).trim();
    }).filter(Boolean);
  };

  const getCatalogProductForWixOption = (option, catalogueMap) => {
    const target = compactProductName(option);
    if (!target) return null;
    const canonicalTarget = target.startsWith("clementinecorse")
      ? target.replace("clementinecorse", "clementine")
      : target;
    const candidates = [...catalogueMap.values()].filter(item =>
      compactProductName(item?.parfum_nom) === canonicalTarget
    );
    const matched = candidates.find(item => toNumber(item?.format_cl, 0) === 20) ||
      candidates.find(item => String(item?.sku_id || "").includes("_20")) ||
      candidates[0];
    if (matched) return matched;
    if (canonicalTarget === "vanille") {
      return {
        sku_id: "WIX_UNMAPPED_VANILLE_20",
        parfum_code: "VANILLE",
        parfum_nom: "Vanille (référence à confirmer)",
        format_cl: 20
      };
    }
    return null;
  };

  const getNormalizedWixLines = () => {
    const catalogueMap = getCatalogueBySku();
    const byOrder = new Map();
    state.ventesSiteWix.forEach(row => {
      const orderId = String(row?.commande_wix_id || "").trim();
      if (!orderId || !isWixOrderEligible(row)) return;
      if (!byOrder.has(orderId)) byOrder.set(orderId, []);
      byOrder.get(orderId).push(row);
    });
    const lines = [];
    byOrder.forEach(orderLines => {
      orderLines.forEach(rawLine => {
        const quantity = toNumber(rawLine?.quantite, 0);
        if (quantity <= 0) return;
        const date = rawLine?.date_commande || "";
        const year = getYearFromDate(date);
        const sourceSku = String(rawLine?.sku || "").trim();
        if (sourceSku) {
          const catalogueItem = catalogueMap.get(sourceSku) || null;
          const parsed = parseSku(sourceSku);
          const unresolvedPremium = !catalogueItem && sourceSku.toUpperCase() === "VANIPREM500";
          const product = {
            ligne_id: String(rawLine?.vente_site_id || ""),
            transaction_id: "",
            commande_id: String(rawLine?.commande_wix_id || ""),
            mission_id: "",
            journee_id: "",
            business_date: date,
            business_year: year,
            sales_channel: SALES_CHANNELS.WIX,
            sales_channel_label: "Site web",
            sku_id: sourceSku,
            parfum_code: String(catalogueItem?.parfum_code || (unresolvedPremium ? "VANIPREM" : parsed.parfum_code) || "?").toUpperCase(),
            parfum_nom: String(catalogueItem?.parfum_nom || (unresolvedPremium ? "Vanille Premium (référence Wix à rapprocher)" : rawLine?.produit || parsed.parfum_code || "Produit")).trim(),
            format_cl: toNumber(catalogueItem?.format_cl, unresolvedPremium ? 50 : parsed.format_cl),
            quantite: quantity,
            total_ttc: toNumber(rawLine?.montant_ligne_ttc, 0),
            image_url: "",
            source: "WIX",
            statut: "valide"
          };
          if (product.format_cl > 0 && product.parfum_code !== "?") {
            product.image_url = getProductImageUrl(product, catalogueItem);
            lines.push(product);
          }
          return;
        }
        if (String(rawLine?.sku_wix || "").trim().toUpperCase() !== "COFFRE3X20") return;
        const options = getWixBoxOptions(rawLine?.options_produit_wix);
        if (!options.length) {
          const product = {
            ligne_id: String(rawLine?.vente_site_id || "") + "_COMPOSITION",
            transaction_id: "",
            commande_id: String(rawLine?.commande_wix_id || ""),
            mission_id: "",
            journee_id: "",
            business_date: date,
            business_year: year,
            sales_channel: SALES_CHANNELS.WIX,
            sales_channel_label: "Site web",
            sku_id: "WIX_COFFRET_COMPOSITION_A_CONFIRMER",
            parfum_code: "COFFRET",
            parfum_nom: "Coffret 3 × 20 cL (parfums non renseignés)",
            format_cl: 20,
            quantite: quantity * 3,
            total_ttc: toNumber(rawLine?.montant_ligne_ttc, 0),
            image_url: "",
            source: "WIX_COFFRET",
            statut: "valide"
          };
          lines.push(product);
          return;
        }
        const amountPerBottle = toNumber(rawLine?.montant_ligne_ttc, 0) / options.length;
        options.forEach(option => {
          const catalogueItem = getCatalogProductForWixOption(option, catalogueMap);
          if (!catalogueItem) return;
          const parsed = parseSku(catalogueItem.sku_id);
          const product = {
            ligne_id: String(rawLine?.vente_site_id || "") + "_" + parsed.parfum_code,
            transaction_id: "",
            commande_id: String(rawLine?.commande_wix_id || ""),
            mission_id: "",
            journee_id: "",
            business_date: date,
            business_year: year,
            sales_channel: SALES_CHANNELS.WIX,
            sales_channel_label: "Site web",
            sku_id: String(catalogueItem.sku_id || ""),
            parfum_code: String(catalogueItem.parfum_code || parsed.parfum_code || "?").toUpperCase(),
            parfum_nom: String(catalogueItem.parfum_nom || option).trim(),
            format_cl: 20,
            quantite,
            total_ttc: amountPerBottle,
            image_url: "",
            source: "WIX_COFFRET",
            statut: "valide"
          };
          product.image_url = getProductImageUrl(product, catalogueItem);
          lines.push(product);
        });
      });
    });
    return lines;
  };

  const getNormalizedDirectLines = () => {
    const sales = new Map(state.directSales.ventes.map(v => [v.transaction_id, v]));
    const catalogue = getCatalogueBySku(), days = getJourneeById();
    const groups = new Map();
    state.directSales.lignes.forEach(line => {
      if (!sales.has(line.transaction_id)) return;
      if (!groups.has(line.transaction_id)) groups.set(line.transaction_id, []);
      groups.get(line.transaction_id).push(line);
    });
    const output = [];
    groups.forEach((lines, id) => {
      const sale = sales.get(id);
      const weights = lines.map(l => Math.round(Number(l.total_catalogue_ligne_ttc || 0) * 100));
      const sum = weights.reduce((a,b) => a+b, 0), total = Math.round(Number(sale.total_vente_ttc || 0)*100);
      let allocated = 0;
      lines.forEach((line,i) => {
        const cents = i === lines.length-1 ? total-allocated : sum ? Math.floor(total*weights[i]/sum) : 0;
        allocated += cents;
        const normalized = normalizeLine({ ...line, date_vente:sale.date_vente,
          total_catalogue_ligne_ttc:cents/100 }, sales, catalogue, days);
        output.push({ ...normalized, sales_channel:SALES_CHANNELS.DIRECT, sales_channel_label:"Ventes directes" });
      });
    });
    return output;
  };

  const getNormalizedLines = () => [
    ...getNormalizedMarketLines(),
    ...getNormalizedCommandeLines(),
    ...getNormalizedWixLines(),
    ...getNormalizedDirectLines()
  ];

  const getAvailableYears = () => {
    const years = new Set();

    getNormalizedLines().forEach((line) => {
      if (line.business_year) years.add(line.business_year);
    });

    return [...years].sort((a, b) => b.localeCompare(a));
  };

  const syncYearFilter = () => {
    if (!els.year) return;

    const previous = state.filters.year;
    const years = getAvailableYears();

    els.year.innerHTML = `
      <option value="ALL">Toutes</option>
      ${years.map((year) => `<option value="${escapeAttr(year)}">${escapeHtml(year)}</option>`).join("")}
    `;

    if (previous === "AUTO") {
      state.filters.year = years.includes(CURRENT_YEAR) ? CURRENT_YEAR : "ALL";
      els.year.value = state.filters.year;
      return;
    }

    if (previous === "ALL" || years.includes(previous)) {
      els.year.value = previous;
      return;
    }

    state.filters.year = years.includes(CURRENT_YEAR) ? CURRENT_YEAR : "ALL";
    els.year.value = state.filters.year;
  };

  const getFilteredLines = () => {
    const query = normalizeText(state.filters.search);

    return getNormalizedLines()
      .filter((line) => state.filters.year === "ALL" || line.business_year === state.filters.year)
      .filter((line) => state.filters.salesChannel === SALES_CHANNELS.ALL || line.sales_channel === state.filters.salesChannel)
      .filter((line) => state.filters.format === "ALL" || String(line.format_cl) === String(state.filters.format))
      .filter((line) => {
        if (!query) return true;

        return normalizeText(`${line.parfum_code} ${line.parfum_nom} ${line.sku_id}`).includes(query);
      });
  };

  const productKey = (line) => line.sku_id || `${line.parfum_code}_${line.format_cl}`;

  const computeByProduct = (lines = getFilteredLines()) => {
    const catalogueByCode = getCatalogueByParfumCode();
    const map = new Map();

    lines.forEach((line) => {
      const key = productKey(line);
      const catalogueFallback = catalogueByCode.get(line.parfum_code) || null;

      const current = map.get(key) || {
        sku_id: key,
        parfum_code: line.parfum_code,
        parfum_nom: line.parfum_nom,
        format_cl: line.format_cl,
        quantite: 0,
        ca: 0,
        image_url: getProductImageUrl(line, catalogueFallback)
      };

      current.quantite += toNumber(line.quantite, 0);
      current.ca += toNumber(line.total_ttc, 0);

      if (!current.image_url) {
        current.image_url = getProductImageUrl(line, catalogueFallback);
      }

      map.set(key, current);
    });

    return [...map.values()].sort((a, b) => {
      const byQty = b.quantite - a.quantite;
      if (byQty !== 0) return byQty;

      const byCa = b.ca - a.ca;
      if (byCa !== 0) return byCa;

      return String(a.parfum_code).localeCompare(String(b.parfum_code));
    });
  };

  const computeByFormat = () => {
    const map = new Map();

    getFilteredLines().forEach((line) => {
      const key = line.format_cl || "?";
      const current = map.get(key) || {
        format_cl: key,
        quantite: 0,
        ca: 0
      };

      current.quantite += toNumber(line.quantite, 0);
      current.ca += toNumber(line.total_ttc, 0);

      map.set(key, current);
    });

    return [...map.values()].sort(
      (a, b) => toNumber(b.format_cl, 0) - toNumber(a.format_cl, 0)
    );
  };

  const splitProducts = () => {
    const lines = getFilteredLines();

    return {
      bottles50: computeByProduct(lines.filter((line) => toNumber(line.format_cl, 0) === 50)),
      boxes20: computeByProduct(lines.filter((line) => toNumber(line.format_cl, 0) === 20)),
      other: computeByProduct(lines.filter((line) => ![50, 20].includes(toNumber(line.format_cl, 0))))
    };
  };

  const getPercent = (value, max) => {
    if (!max) return 0;
    return Math.max(4, Math.min(100, Math.round((value / max) * 100)));
  };

  const getRankLabel = (rank) => {
    if (rank === 1) return "🥇";
    if (rank === 2) return "🥈";
    if (rank === 3) return "🥉";
    return `#${rank}`;
  };

  const getImageStyle = (url) => {
    if (!url) return "";
    return ` style="--product-image: url('${escapeAttr(url)}');"`;
  };

  const getSalesChannelLabel = () => {
    if (state.filters.salesChannel === SALES_CHANNELS.MARCHES) return "Marchés";
    if (state.filters.salesChannel === SALES_CHANNELS.CAVISTES) return "Cavistes";
    if (state.filters.salesChannel === SALES_CHANNELS.WIX) return "Site web";
    if (state.filters.salesChannel === SALES_CHANNELS.DIRECT) return "Ventes directes";
    return "Marchés + cavistes + site web";
  };

  const renderLoading = () => {
    if (els.year) {
      els.year.innerHTML = `<option value="ALL">Chargement…</option>`;
    }

    setText(els.bottles, "—");
    setText(els.revenue, "—");
    setText(els.topProduct, "—");
    setText(els.references, "—");

    if (els.formatList) {
      els.formatList.innerHTML = `<p class="statsEmpty">Chargement…</p>`;
    }

    if (els.list) {
      els.list.innerHTML = `<p class="statsEmpty">Chargement…</p>`;
    }

    setStatus("Chargement…");
  };

  const renderChipState = () => {
    els.salesChannelChips.forEach((button) => {
      const isActive = button.dataset.salesChannelFilter === state.filters.salesChannel;
      button.classList.toggle("isActive", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    });

    els.formatChips.forEach((button) => {
      const isActive = button.dataset.formatFilter === state.filters.format;
      button.classList.toggle("isActive", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    });
  };

  const renderFormatSummary = (formats) => {
    if (!els.formatList) return;

    els.formatList.innerHTML = formats.length
      ? formats.map((item) => {
          const format = toNumber(item.format_cl, 0);
          const label =
            format === 50
              ? "Bouteilles"
              : format === 20
                ? "20 cL / coffrets"
                : "Autres formats";

          return `
            <article class="productFormatCard">
              <span>${escapeHtml(label)}</span>
              <strong>${escapeHtml(String(item.format_cl))} cL</strong>
              <em>${escapeHtml(String(item.quantite))} vendu${item.quantite > 1 ? "s" : ""}</em>
              <small>${escapeHtml(formatCurrency(item.ca))}</small>
            </article>
          `;
        }).join("")
      : `<p class="statsEmpty">Aucune vente produit sur cette période.</p>`;
  };

  const renderProductRow = (product, maxQty, rank) => {
    const percent = getPercent(product.quantite, maxQty);
    const imageUrl = getProductImageUrl(product);
    const hasImage = Boolean(imageUrl);

    return `
      <button type="button" class="productVisualRow ${hasImage ? "hasImage" : ""}" data-product-key="${escapeAttr(product.sku_id)}" data-product-format="${escapeAttr(product.format_cl)}" aria-haspopup="dialog"${getImageStyle(imageUrl)}>
        <span class="productVisualMedia" aria-hidden="true">
          <span class="productVisualRank">${escapeHtml(getRankLabel(rank))}</span>
        </span>

        <span class="productVisualMain">
          <span class="productVisualTitle">
            <strong>${escapeHtml(product.parfum_code)}</strong>
            <span>${escapeHtml(product.parfum_nom || product.parfum_code)}</span>
          </span>

          <span class="productVisualBar" aria-hidden="true">
            <span style="width: ${percent}%"></span>
          </span>

          <span class="productVisualFooter">
            <span class="productVisualRevenue">${escapeHtml(formatCurrency(product.ca))}</span>
          </span>
        </span>

        <strong class="productVisualQty">${escapeHtml(String(product.quantite))}</strong>
      </button>
    `;
  };

  // Match exactly the same SKU, format and filtered lines as the selected tile.
  // A stock mission can cover several events: only a sales-day link or a known
  // sales mission may identify an event. Never use a stock mission as its name.
  const buildProductBreakdown = (lines, journeeMap, missionMap) => {
    const groups = new Map();
    lines.forEach((line) => {
      const dayId = String(line.journee_id || "").trim();
      const day = journeeMap.get(dayId);
      const date = String(line.business_date || "").slice(0, 10);
      let eventId = "";
      let label = "Cavistes / commandes pro";
      let identity = "CAVISTES";
      if (line.sales_channel === SALES_CHANNELS.MARCHES) {
        const dayEventId = String(day?.mission_id || "").trim();
        const rawMissionId = String(line.mission_id || "").trim();
        eventId = dayEventId || (missionMap.has(rawMissionId) ? rawMissionId : "");
        const mission = missionMap.get(eventId);
        label = String(mission?.nom || mission?.evenement || mission?.libelle || "").trim()
          || (eventId ? `Évènement non renseigné (${eventId})` : "Évènement non identifié");
        identity = eventId || dayId || "INCONNU";
      }
      const key = JSON.stringify([line.sales_channel, date, identity]);
      const current = groups.get(key) || { date, label, channel: line.sales_channel, quantite: 0 };
      current.quantite += toNumber(line.quantite, 0);
      groups.set(key, current);
    });
    return [...groups.values()].sort((a, b) =>
      b.date.localeCompare(a.date) || a.label.localeCompare(b.label, "fr")
    );
  };

  const formatDetailDate = (date) => {
    const match = String(date || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : "Date non renseignée";
  };

  let detailTrigger = null;

  const openProductDetails = (button) => {
    const lines = getFilteredLines().filter((line) =>
      productKey(line) === button.dataset.productKey &&
      String(line.format_cl) === button.dataset.productFormat
    );
    const product = computeByProduct(lines)[0];
    if (!product || !els.detailDialog || els.detailDialog.open) return;

    const missionMap = new Map(state.missions.map((mission) => [
      String(mission?.mission_id || mission?.evenement_id || "").trim(), mission
    ]).filter(([id]) => id));
    const groups = buildProductBreakdown(lines, getJourneeById(), missionMap);
    const format = product.format_cl ? `${product.format_cl} cL` : "Format non renseigné";
    const year = state.filters.year === "ALL" ? "Toutes les années" : state.filters.year;
    setText(els.detailTitle, `${product.parfum_nom || product.parfum_code} · ${format}`);
    els.detailContent.innerHTML = `
      <p class="productDetailsScope">${escapeHtml(year)} · ${escapeHtml(getSalesChannelLabel())}</p>
      ${state.source === "local" ? '<p class="productDetailsScope" role="status">Données locales : historique potentiellement incomplet.</p>' : ""}
      <div class="productKpis productDetailsKpis">
        <article><span>Bouteilles vendues</span><strong>${escapeHtml(product.quantite)}</strong></article>
        <article><span>CA produits</span><strong>${escapeHtml(formatCurrency(product.ca))}</strong></article>
      </div>
      <div class="productDetailsRows">
        ${groups.map((group) => `
          <article class="productDetailsRow">
            <div class="productDetailsEvent">
              <strong>${escapeHtml(group.label)}</strong>
              <span>${escapeHtml(formatDetailDate(group.date))}</span>
            </div>
            <strong class="productDetailsQuantity" aria-label="${escapeAttr(group.quantite)} bouteilles">${escapeHtml(group.quantite)}</strong>
          </article>`).join("")}
      </div>`;
    detailTrigger = button;
    els.detailDialog.showModal();
    els.detailContent.scrollTop = 0;
  };

  const renderProductGroup = ({ title, subtitle, products, empty }) => {
    if (!products.length) {
      return `
        <section class="productVisualGroup">
          <div class="productVisualGroupHeader">
            <div>
              <p class="sectionEyebrow">${escapeHtml(subtitle)}</p>
              <h2>${escapeHtml(title)}</h2>
            </div>
          </div>

          <p class="statsEmpty">${escapeHtml(empty)}</p>
        </section>
      `;
    }

    const maxQty = Math.max(...products.map((product) => product.quantite), 0);
    const totalQty = products.reduce((sum, product) => sum + product.quantite, 0);
    const totalCa = products.reduce((sum, product) => sum + product.ca, 0);

    return `
      <section class="productVisualGroup">
        <div class="productVisualGroupHeader">
          <div>
            <p class="sectionEyebrow">${escapeHtml(subtitle)}</p>
            <h2>${escapeHtml(title)}</h2>
          </div>

          <div class="productGroupTotals">
            <strong>${escapeHtml(String(totalQty))}</strong>
            <span>${escapeHtml(formatCurrency(totalCa))}</span>
          </div>
        </div>

        <div class="productVisualList">
          ${products.map((product, index) => renderProductRow(product, maxQty, index + 1)).join("")}
        </div>
      </section>
    `;
  };

  const renderProducts = () => {
    if (!els.list) return;

    const groups = splitProducts();
    const channelLabel = getSalesChannelLabel();

    const html = [
      renderProductGroup({
        title: "Bouteilles 50 cL",
        subtitle: channelLabel,
        products: groups.bottles50,
        empty: "Aucune bouteille 50 cL vendue sur cette période."
      }),
      renderProductGroup({
        title: "20 cL / coffrets",
        subtitle: channelLabel,
        products: groups.boxes20,
        empty: "Aucune composition 20 cL vendue sur cette période."
      })
    ];

    if (groups.other.length > 0) {
      html.push(
        renderProductGroup({
          title: "Autres formats",
          subtitle: "À vérifier",
          products: groups.other,
          empty: "Aucun autre format."
        })
      );
    }

    els.list.innerHTML = html.join("");
  };

  const render = () => {
    syncYearFilter();
    renderChipState();

    const normalizedLines = getNormalizedLines();
    const products = computeByProduct();
    const formats = computeByFormat();

    const totalQty = products.reduce((sum, product) => sum + product.quantite, 0);
    const totalCa = products.reduce((sum, product) => sum + product.ca, 0);
    const top = products[0] || null;

    setText(els.bottles, String(totalQty));
    setText(els.revenue, formatCurrency(totalCa));
    setText(els.topProduct, top ? `${top.parfum_code} · ${top.quantite}` : "—");
    setText(els.references, String(products.length));

    renderFormatSummary(formats);
    renderProducts();

    if (state.source === "api" && normalizedLines.length === 0) {
      setStatus(
        `Données chargées, mais aucune ligne produit exploitable. Transactions : ${state.transactions.length} · ventes_lignes : ${state.lignes.length} · commandes_pro : ${state.commandesPro.length} · commandes_lignes : ${state.commandesLignes.length}`,
        "isError"
      );
      return;
    }

    if (state.source === "local") {
      setStatus(
        `API indisponible. Données locales affichées : ${state.loadError}`,
        "isError"
      );
      return;
    }

    setStatus("");
  };

  const normalizeCoreArray = (coreData, keys) => {
    const keyList = Array.isArray(keys) ? keys : [keys];

    for (const key of keyList) {
      const value = coreData?.[key];

      if (Array.isArray(value)) return value;

      if (value && typeof value === "object" && value.ok === false) {
        throw new Error(value.error || `Table coreData invalide : ${key}`);
      }
    }

    return [];
  };

  const callArray = async (fnName) => {
    if (!hasApi() || typeof api()[fnName] !== "function") {
      throw new Error(`Fonction API indisponible : ${fnName}`);
    }

    const result = await api()[fnName]();
    return Array.isArray(result) ? result : [];
  };

  const optionalCallArray = async (fnName) => {
    if (!hasApi() || typeof api()[fnName] !== "function") return [];

    try {
      const result = await api()[fnName]();
      return Array.isArray(result) ? result : [];
    } catch {
      return [];
    }
  };

  const optionalCoreTable = async (tableKey) => {
    if (!hasApi() || typeof api().getCoreTable !== "function") return [];
    try {
      const result = await api().getCoreTable(tableKey);
      return Array.isArray(result) ? result : [];
    } catch {
      return [];
    }
  };

  const loadRemoteWithCoreData = async () => {
    if (!hasApi() || typeof api().getCoreData !== "function") {
      throw new Error("LugdurumAPI.getCoreData() est indisponible.");
    }

    const coreData = await api().getCoreData(CORE_TABLES);

    if (!coreData || typeof coreData !== "object" || Array.isArray(coreData)) {
      throw new Error("Réponse getCoreData invalide.");
    }

    return {
      transactions: normalizeCoreArray(coreData, "transactions"),
      lignes: normalizeCoreArray(coreData, ["ventesLignes", "ventes_lignes"]),
      catalogue: normalizeCoreArray(coreData, "catalogue"),
      journees: normalizeCoreArray(coreData, ["journees", "journees_vente"]),
      missions: normalizeCoreArray(coreData, ["missions", "missions_vente"]),
      commandesPro: normalizeCoreArray(coreData, ["commandesPro", "commandes_pro"]),
      commandesLignes: normalizeCoreArray(coreData, ["commandesLignes", "commandes_lignes"]),
      ventesSiteWix: normalizeCoreArray(coreData, ["ventesSiteWix", "ventes_site_wix"])
    };
  };

  const loadRemoteWithSeparateCalls = async () => {
    const [
      transactions,
      lignes,
      catalogue,
      journees,
      missions,
      commandesPro,
      commandesLignes,
      ventesSiteWix
    ] = await Promise.all([
      callArray("getTransactions"),
      callArray("getVentesLignes"),
      callArray("getCatalogue"),
      callArray("getJournees"),
      optionalCallArray("getMissions"),
      optionalCallArray("getCommandesPro"),
      optionalCallArray("getCommandesLignes"),
      optionalCallArray("getVentesSiteWix").then(rows => rows.length ? rows : optionalCoreTable("ventesSiteWix"))
    ]);

    return {
      transactions,
      lignes,
      catalogue,
      journees,
      missions,
      commandesPro,
      commandesLignes,
      ventesSiteWix
    };
  };

  const loadRemote = async () => {
    const ready = await waitForApi();

    if (!ready) {
      throw new Error("lugdurum-api.js n’est pas chargé.");
    }

    let data;

    try {
      data = await loadRemoteWithCoreData();
      state.apiMode = "getCoreData";
    } catch (coreError) {
      try {
        data = await loadRemoteWithSeparateCalls();
        state.apiMode = `getters séparés après échec getCoreData : ${coreError.message}`;
      } catch (separateError) {
        throw new Error(
          `getCoreData : ${coreError.message} · getters séparés : ${separateError.message}`
        );
      }
    }

    state.transactions = data.transactions;
    state.lignes = data.lignes;
    state.catalogue = data.catalogue;
    state.journees = data.journees;
    state.missions = data.missions;
    state.commandesPro = data.commandesPro;
    state.commandesLignes = data.commandesLignes;
    state.ventesSiteWix = data.ventesSiteWix || [];
    state.source = "api";
    state.loadError = "";

    writeJson(CACHE_KEYS.catalogue, state.catalogue);
    writeJson(CACHE_KEYS.journees, state.journees);
    writeJson(CACHE_KEYS.commandesPro, state.commandesPro);
    writeJson(CACHE_KEYS.commandesLignes, state.commandesLignes);
  };

  const loadLocalFallback = (error) => {
    const partialSalesCache = window.LugdurumSalesCacheCleanup?.isPartial() === true;
    state.transactions = partialSalesCache ? [] : readFirstArray(LEGACY_KEYS.transactions);
    state.lignes = partialSalesCache ? [] : readFirstArray(LEGACY_KEYS.ventesLignes);
    state.catalogue = readFirstArray(LEGACY_KEYS.catalogue);
    state.journees = readFirstArray(LEGACY_KEYS.journees);
    state.missions = readFirstArray(["lugdurum_missions_vente_cache", "lugdurum_missions_cache", "lugdurum_missions_vente"]);
    state.commandesPro = readFirstArray(LEGACY_KEYS.commandesPro);
    state.commandesLignes = readFirstArray(LEGACY_KEYS.commandesLignes);
    state.ventesSiteWix = [];
    state.source = "local";
    state.apiMode = "cache";
    state.loadError = partialSalesCache
      ? "Historique complet indisponible hors ligne : le cache des ventes est partiel."
      : error?.message || "Lecture données impossible.";
  };

  const bindEvents = () => {
    els.list?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-product-key]");
      if (button && els.list.contains(button)) openProductDetails(button);
    });
    els.detailClose?.addEventListener("click", () => els.detailDialog.close());
    els.detailDialog?.addEventListener("click", (event) => {
      if (event.target !== els.detailDialog) return;
      const rect = els.detailDialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) {
        els.detailDialog.close();
      }
    });
    els.detailDialog?.addEventListener("close", () => {
      detailTrigger?.focus({ preventScroll: true });
      detailTrigger = null;
    });

    if (els.year) {
      els.year.addEventListener("change", () => {
        state.filters.year = els.year.value || "ALL";
        render();
      });
    }

    els.salesChannelChips.forEach((button) => {
      button.addEventListener("click", () => {
        state.filters.salesChannel = button.dataset.salesChannelFilter || SALES_CHANNELS.ALL;
        render();
      });
    });

    els.formatChips.forEach((button) => {
      button.addEventListener("click", () => {
        state.filters.format = button.dataset.formatFilter || "ALL";
        render();
      });
    });

    if (els.search) {
      els.search.addEventListener("input", () => {
        state.filters.search = els.search.value || "";
        render();
      });
    }
  };

  const init = async () => {
    bindEvents();
    renderLoading();

    try {
      await loadRemote();
    } catch (error) {
      loadLocalFallback(error);
    }

    render();
    if (typeof api()?.getVentesDirectes === "function") {
      api().getVentesDirectes().then(data => { state.directSales = data; render(); })
        .catch(() => setStatus("Ventes directes indisponibles pour le moment.", "isError"));
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
