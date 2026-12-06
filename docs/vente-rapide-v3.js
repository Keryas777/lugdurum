(() => {
  "use strict";

  const params = new URLSearchParams(window.location.search || "");
  const config = window.LugdurumV3Config || {};
  const PREVIEW_ENABLED = Boolean(config.environment === "development" &&
    config.modules?.quickSale === "v3" && params.get("backend") === "v3" &&
    ["localhost", "127.0.0.1"].includes(String(window.location.hostname || "").toLowerCase()));
  const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const TEST_TICKET_PREFIX = (userId) => `quick-sale-test:v1:${userId}:`;
  const MAX_TEST_TICKETS_PER_USER = 25;
  const UNIT_20_PRICE_CENTS = 1500;
  const UNIT_20_PE_PRICE_CENTS = 1600;
  const state = {
    userId: "",
    userName: "",
    data: null,
    catalogue: [],
    offers: [],
    items: [],
    formatCl: 50,
    busy: false,
    offline: false,
    hasContext: false
  };
  const qs = (selector) => document.querySelector(selector);
  const text = (selector, value) => { const element = qs(selector); if (element) element.textContent = String(value ?? ""); };
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const toNumber = (value, fallback = 0) => {
    if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
    const raw = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const toCents = (value) => Math.round(toNumber(value, 0) * 100);
  const fromCents = (value) => Number((value / 100).toFixed(2));
  const formatCurrency = (cents) => new Intl.NumberFormat("fr-FR", {
    style: "currency", currency: "EUR"
  }).format((Number(cents) || 0) / 100);
  const normalize = (value) => String(value || "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const isTrue = (value, fallback = false) => {
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    const normalized = normalize(value);
    if (["true", "vrai", "oui", "yes", "1", "actif"].includes(normalized)) return true;
    if (["false", "faux", "non", "no", "0", "inactif"].includes(normalized)) return false;
    return fallback;
  };
  const dateLabel = (value) => {
    const date = String(value || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "date à confirmer";
    return new Intl.DateTimeFormat("fr-FR", {
      timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric"
    }).format(new Date(`${date}T12:00:00`));
  };
  const setStatus = (message, isError = false) => {
    const element = qs("#v3SaleStatus");
    if (!element) return;
    element.textContent = String(message || "");
    element.classList.toggle("error", Boolean(isError));
  };
  const storage = () => window.LugdurumStorageV3?.create?.();
  const cacheKey = (userId, dayId) => `quick-sale:v1:${userId}:${dayId}`;
  const lastContextKey = (userId) => `quick-sale:last-context:v1:${userId}`;

  const productPriceCents = (product, offers) => {
    if (Number(product.format_cl) === 20) {
      return normalize(product.parfum_code) === "pe" ? UNIT_20_PE_PRICE_CENTS : UNIT_20_PRICE_CENTS;
    }
    const offer = offers.find((item) => isTrue(item.actif, false) &&
      normalize(item.type_offre) === "bouteille" && Number(item.format_cl) === Number(product.format_cl) &&
      normalize(item.gamme_tarif) === normalize(product.gamme_tarif));
    return offer ? toCents(offer.prix_ttc) : null;
  };

  const normalizePayload = (payload) => {
    const catalogue = Array.isArray(payload?.catalogue) ? payload.catalogue :
      Array.isArray(payload?.tables?.catalogue) ? payload.tables.catalogue : [];
    const offers = Array.isArray(payload?.offresVente) ? payload.offresVente :
      Array.isArray(payload?.offres_vente) ? payload.offres_vente :
      Array.isArray(payload?.tables?.offresVente) ? payload.tables.offresVente : [];
    const day = payload?.journee || payload?.activeJournee || payload?.active_journee || null;
    const stockMission = payload?.stockMission || payload?.stock_mission || payload?.missionStock || null;
    const linkedDays = Array.isArray(payload?.linkedDays) ? payload.linkedDays :
      Array.isArray(payload?.linked_days) ? payload.linked_days : [];
    return {
      ...payload,
      catalogue: catalogue.filter((product) => product && isTrue(product.actif, false) &&
        isTrue(product.visible_webapp, true) && String(product.sku_id || "").trim()),
      offresVente: offers,
      journee: day,
      stockMission,
      linkedDays,
      resume: payload?.resume || payload?.resume_journee || {},
      hasContext: payload?.context_missing !== true && Boolean(day?.journee_id &&
        day?.stock_mission_id && day?.mission_id && stockMission?.mission_id)
    };
  };

  const rememberSnapshot = async (data, userId) => {
    const dayId = String(data.journee?.journee_id || "").trim();
    const stockId = String(data.stockMission?.mission_id || "").trim();
    if (!data.hasContext || !dayId || !stockId) return;
    const db = storage();
    if (!db?.putMeta) throw new Error("Cache IndexedDB V3 indisponible.");
    const snapshot = {
      schema_version: 1,
      user_id: userId,
      journee_id: dayId,
      stock_mission_id: stockId,
      fetched_at: new Date().toISOString(),
      payload: {
        catalogue: data.catalogue,
        offresVente: data.offresVente,
        journee: data.journee,
        stockMission: data.stockMission,
        linkedDays: data.linkedDays,
        resume: data.resume,
        context_missing: false
      }
    };
    await db.putMeta(cacheKey(userId, dayId), snapshot);
    await db.putMeta(lastContextKey(userId), { user_id: userId, journee_id: dayId, stock_mission_id: stockId });
  };

  const readSnapshot = async (userId) => {
    const db = storage();
    if (!db) return null;
    const requestedDay = String(params.get("journee_id") || "").trim();
    let dayId = requestedDay;
    if (!dayId) {
      const last = await db.get("sync_meta", lastContextKey(userId));
      if (last?.value?.user_id === userId) dayId = String(last.value.journee_id || "").trim();
    }
    if (!dayId) return null;
    const record = await db.get("sync_meta", cacheKey(userId, dayId));
    const snapshot = record?.value;
    const fetchedAt = Date.parse(snapshot?.fetched_at || "");
    if (!snapshot || snapshot.user_id !== userId || snapshot.journee_id !== dayId) return null;
    if (!Number.isFinite(fetchedAt) || Date.now() - fetchedAt > CACHE_TTL_MS) {
      await db.deleteMeta(cacheKey(userId, dayId)).catch(() => {});
      const last = await db.get("sync_meta", lastContextKey(userId)).catch(() => null);
      if (last?.value?.journee_id === dayId) await db.deleteMeta(lastContextKey(userId)).catch(() => {});
      return null;
    }
    if (params.get("stock_mission_id") && snapshot.stock_mission_id !== params.get("stock_mission_id")) return null;
    return normalizePayload(snapshot.payload);
  };

  const loadData = async () => {
    const api = window.LugdurumAPI;
    if (!api || typeof api.getVenteRapideData !== "function") throw new Error("Lecture V3 indisponible.");
    const context = {
      journee_id: String(params.get("journee_id") || "").trim(),
      stock_mission_id: String(params.get("stock_mission_id") || "").trim()
    };
    try {
      const payload = await api.getVenteRapideData(context, { backend: "v3" });
      const data = normalizePayload(payload);
      if (!data.catalogue.length) throw new Error("Le Worker n’a renvoyé aucun produit actif du catalogue.");
      await rememberSnapshot(data, state.userId);
      state.offline = false;
      return data;
    } catch (error) {
      const cached = await readSnapshot(state.userId).catch(() => null);
      if (!cached) throw error;
      state.offline = true;
      return cached;
    }
  };

  const getCurrentPrice = (product) => productPriceCents(product, state.offers);
  const cartTotalCents = () => state.items.reduce((sum, item) => sum + item.unit_price_cents * item.quantity, 0);
  const itemKey = (item) => String(item.sku_id || "");

  const renderCatalog = () => {
    const root = qs("#v3ProductGrid");
    if (!root) return;
    const products = state.catalogue.filter((item) => Number(item.format_cl) === state.formatCl &&
      (isTrue(item.vendable_seul, false) || isTrue(item.composable_coffret, false)))
      .sort((a, b) => toNumber(a.ordre_affichage, 9999) - toNumber(b.ordre_affichage, 9999));
    if (!products.length) {
      root.innerHTML = '<p class="v3SaleMuted">Aucun produit actif pour ce format.</p>';
      return;
    }
    root.innerHTML = products.map((product) => {
      const priceCents = getCurrentPrice(product);
      const priceText = priceCents === null ? "Prix manquant" : formatCurrency(priceCents);
      return `<article class="v3ProductCard">
        <strong>${escapeHtml(product.parfum_code)} · ${escapeHtml(product.parfum_nom || product.parfum_code)}</strong>
        <span>${Number(product.format_cl)} cL · ${priceText}</span>
        <button type="button" data-add-sku="${escapeHtml(product.sku_id)}" aria-label="Ajouter ${escapeHtml(product.parfum_nom || product.parfum_code)}" ${priceCents === null ? "disabled" : ""}>+</button>
      </article>`;
    }).join("");
  };

  const renderCart = () => {
    const root = qs("#v3CartLines");
    if (root) {
      if (!state.items.length) {
        root.innerHTML = '<p class="v3SaleMuted">Aucun produit ajouté.</p>';
      } else {
        root.innerHTML = state.items.map((item) => `<article class="v3CartLine">
          <div class="v3CartLineName"><strong>${escapeHtml(item.parfum_code)} · ${escapeHtml(item.parfum_nom)}</strong><span>${item.format_cl} cL · ${formatCurrency(item.unit_price_cents)} / bouteille</span></div>
          <div class="v3QtyControls" aria-label="Quantité ${escapeHtml(item.parfum_code)}">
            <button type="button" data-quantity="-1" data-item-sku="${escapeHtml(item.sku_id)}" aria-label="Retirer une bouteille">−</button>
            <strong>${item.quantity}</strong>
            <button type="button" data-quantity="1" data-item-sku="${escapeHtml(item.sku_id)}" aria-label="Ajouter une bouteille">+</button>
          </div>
        </article>`).join("");
      }
    }
    const total = cartTotalCents();
    text("#v3CartTotal", formatCurrency(total));
    const saveButton = qs("#v3SaveSale");
    if (saveButton) saveButton.disabled = state.busy || !state.hasContext || !state.items.length || total <= 0;
    renderCatalog();
  };

  const renderData = () => {
    const data = state.data;
    if (!data) return;
    state.catalogue = data.catalogue;
    state.offers = data.offresVente;
    state.hasContext = data.hasContext;
    const day = data.journee || {};
    const stock = data.stockMission || {};
    const date = dateLabel(day.date);
    const dayName = String(day.jour_label || "Journée de vente").trim();
    text("#v3SaleContextTitle", day.mission_id ? `${stock.nom || "Mission de stock"} · ${dayName}` : "Aucune journée de vente disponible");
    text("#v3SaleContextMeta", data.hasContext
      ? `${date} · ${stock.nom || stock.mission_id} · ${Number(data.resume.nb_transactions || 0)} vente(s) confirmée(s) · CA ${formatCurrency(toCents(data.resume.ca_jour_ttc || 0))}${state.offline ? " · cache IndexedDB" : " · Worker en ligne"}`
      : "Aucune journée unique et vendable n’a été résolue. Ouvre cette page depuis l’accueil V3 avec une journée explicite.");
    text("#v3QueueTitle", `Historique de test · ${state.userName || state.userId}`);
    renderCart();
    void refreshTestTicketCount();
  };

  const refreshTestTicketCount = async () => {
    const db = storage();
    if (!db || !state.userId) return;
    const prefix = TEST_TICKET_PREFIX(state.userId);
    const entries = await db.getAll("sync_meta").catch(() => []);
    const now = Date.now();
    let count = 0;
    for (const entry of entries) {
      if (!String(entry?.key || "").startsWith(prefix)) continue;
      const savedAt = Date.parse(entry.value?.saved_at || entry.updated_at || "");
      if (!Number.isFinite(savedAt) || now - savedAt > CACHE_TTL_MS) {
        await db.deleteMeta(entry.key).catch(() => {});
      } else {
        count += 1;
      }
    }
    text("#v3TestTicketCount", `${count} simulation${count === 1 ? "" : "s"} locale${count === 1 ? "" : "s"} conservée${count === 1 ? "" : "s"} sur cet appareil`);
  };

  const loadAndRender = async () => {
    if (!state.userId || !window.LugdurumV3Auth?.isAuthenticated?.()) return;
    text("#v3SaleContextMeta", "Lecture du catalogue, de la journée et du CA depuis le Worker…");
    try {
      state.data = await loadData();
      renderData();
      setStatus(state.offline
        ? "Worker indisponible · données restaurées depuis le cache IndexedDB propre à ce vendeur et à cette journée."
        : "Données V3 chargées. Le panier reste en mémoire jusqu’à sa sauvegarde locale.");
    } catch (error) {
      state.data = null;
      state.hasContext = false;
      state.catalogue = [];
      state.offers = [];
      renderCart();
      text("#v3SaleContextMeta", `Lecture V3 impossible : ${error.message}`);
      setStatus(`Aucune vente ne peut être enregistrée : ${error.message}`, true);
    }
  };

  const addProduct = (skuId) => {
    const product = state.catalogue.find((item) => String(item.sku_id) === skuId);
    if (!product) return;
    const priceCents = getCurrentPrice(product);
    if (!Number.isSafeInteger(priceCents) || priceCents <= 0) {
      setStatus("Le tarif de ce produit est absent ou invalide dans D1.", true);
      return;
    }
    const existing = state.items.find((item) => itemKey(item) === skuId);
    if (existing) existing.quantity += 1;
    else state.items.push({
      sku_id: skuId,
      parfum_code: String(product.parfum_code || ""),
      parfum_nom: String(product.parfum_nom || product.parfum_code || ""),
      format_cl: Number(product.format_cl),
      gamme_tarif: String(product.gamme_tarif || ""),
      offre_id: state.offers.find((offer) => isTrue(offer.actif, false) &&
        normalize(offer.type_offre) === "bouteille" && Number(offer.format_cl) === Number(product.format_cl) &&
        normalize(offer.gamme_tarif) === normalize(product.gamme_tarif))?.offre_id || "",
      unit_price_cents: priceCents,
      quantity: 1
    });
    setStatus("");
    renderCart();
  };

  const updateQuantity = (skuId, delta) => {
    const item = state.items.find((entry) => itemKey(entry) === skuId);
    if (!item) return;
    item.quantity += delta;
    if (item.quantity <= 0) state.items = state.items.filter((entry) => itemKey(entry) !== skuId);
    renderCart();
  };

  const createSaleBundle = () => {
    const data = state.data;
    const day = data?.journee || {};
    const stock = data?.stockMission || {};
    const eventId = String(day.mission_id || "").trim();
    const dayId = String(day.journee_id || "").trim();
    const stockId = String(stock.mission_id || day.stock_mission_id || "").trim();
    if (!state.hasContext || !eventId || !dayId || !stockId) throw new Error("Contexte évènement, journée ou stock manquant.");
    if (!state.userId || !state.items.length) throw new Error("Utilisateur ou panier manquant.");
    const transactionId = `TX_${window.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`}`;
    const createdAt = new Date().toISOString();
    const totalCents = cartTotalCents();
    const paymentMode = qs("#v3QuickSalePayment")?.value === "CHQ" ? "CHQ" : "ESP";
    const source = paymentMode === "CHQ" ? "WEBAPP_CHEQUE" : "WEBAPP_ESPECES";
    const transaction = {
      transaction_id: transactionId,
      date_heure: createdAt,
      mission_id: eventId,
      stock_mission_id: stockId,
      journee_id: dayId,
      user_id: state.userId,
      mode_paiement: paymentMode,
      paiement_provider: "",
      paiement_statut: "SIMULE",
      source,
      source_id: "",
      total_catalogue_ttc: fromCents(totalCents),
      total_catalogue_ht: fromCents(totalCents),
      total_tva: 0,
      total_encaisse_ttc: fromCents(totalCents),
      remise_totale: 0,
      motif_remise: "",
      statut: "test_local",
      note: "Simulation locale V3 · paiement non effectué",
      detail_ticket: JSON.stringify(state.items.map((item) => ({ ...item }))),
      created_at: createdAt,
      updated_at: createdAt,
      sync_status: "test_only"
    };
    const lines = state.items.map((item, index) => {
      const lineId = `${transactionId}_L${String(index + 1).padStart(2, "0")}`;
      const lineCents = item.unit_price_cents * item.quantity;
      return {
        ligne_id: lineId,
        transaction_id: transactionId,
        mission_id: eventId,
        stock_mission_id: stockId,
        journee_id: dayId,
        sku_id: item.sku_id,
        offre_id: item.offre_id,
        parfum_code: item.parfum_code,
        parfum_nom: item.parfum_nom,
        format_cl: item.format_cl,
        gamme_tarif: item.gamme_tarif,
        quantite: item.quantity,
        prix_unitaire_ttc: fromCents(item.unit_price_cents),
        prix_unitaire_ht: fromCents(item.unit_price_cents),
        taux_tva: 0,
        montant_tva_ligne: 0,
        total_catalogue_ligne_ttc: fromCents(lineCents),
        total_catalogue_ligne_ht: fromCents(lineCents),
        cout_unitaire: 0,
        marge_brute_ligne: 0,
        source,
        note: item.offre_id ? `Offre : ${item.offre_id}` : "Bouteille à l’unité",
        created_at: createdAt,
        updated_at: createdAt
      };
    });
    const movements = lines.map((line) => ({
      mouvement_stock_id: `MVT_${line.ligne_id}_VENTE`,
      date_heure: createdAt,
      mission_id: eventId,
      stock_mission_id: stockId,
      journee_id: dayId,
      type_mouvement: "vente",
      sens: "SORTIE",
      sku_id: line.sku_id,
      parfum_code: line.parfum_code,
      parfum_nom: line.parfum_nom,
      format_cl: line.format_cl,
      quantite: line.quantite,
      source,
      source_id: transactionId,
      transaction_id: transactionId,
      ligne_id: line.ligne_id,
      statut: "valide",
      user_id: state.userId,
      created_at: createdAt,
      updated_at: createdAt,
      note: line.note
    }));
    return { transaction, lines, movements };
  };

  const persistTestTicket = async (db, bundle) => {
    const prefix = TEST_TICKET_PREFIX(state.userId);
    const allMetadata = await db.getAll("sync_meta");
    const now = Date.now();
    const existing = [];
    for (const entry of allMetadata) {
      if (!String(entry?.key || "").startsWith(prefix)) continue;
      const savedAt = Date.parse(entry.value?.saved_at || entry.updated_at || "");
      if (!Number.isFinite(savedAt) || now - savedAt > CACHE_TTL_MS) {
        await db.deleteMeta(entry.key);
      } else {
        existing.push({ key: entry.key, savedAt });
      }
    }
    existing.sort((a, b) => a.savedAt - b.savedAt);
    while (existing.length >= MAX_TEST_TICKETS_PER_USER) {
      const oldest = existing.shift();
      await db.deleteMeta(oldest.key);
    }
    const key = `${prefix}${bundle.transaction.transaction_id}`;
    return db.putMeta(key, {
      kind: "quick-sale-test-ticket",
      schema_version: 1,
      user_id: state.userId,
      saved_at: new Date().toISOString(),
      transaction: bundle.transaction,
      lines: bundle.lines,
      movements: bundle.movements
    });
  };

  const saveSaleLocally = async () => {
    if (state.busy) return;
    state.busy = true;
    renderCart();
    try {
      const db = storage();
      if (!db?.putMeta || !db?.getAll || !db?.deleteMeta) throw new Error("IndexedDB V3 indisponible.");
      const bundle = createSaleBundle();
      await persistTestTicket(db, bundle);
      state.items = [];
      renderCart();
      await refreshTestTicketCount();
      setStatus(`Simulation conservée dans les métadonnées de test IndexedDB · ${formatCurrency(toCents(bundle.transaction.total_catalogue_ttc))}. Aucune vente, aucun paiement et aucun envoi au Worker.`);
    } catch (error) {
      setStatus(`Ticket non enregistré : ${error.message}`, true);
    } finally {
      state.busy = false;
      renderCart();
    }
  };

  const handleAuthChange = async (detail = {}) => {
    if (!PREVIEW_ENABLED) return;
    if (!detail.authenticated || !detail.session?.user) {
      document.body.classList.remove("v3QuickSaleReady");
      state.userId = "";
      state.userName = "";
      state.data = null;
      state.catalogue = [];
      state.offers = [];
      state.items = [];
      state.hasContext = false;
      const app = qs("#v3QuickSaleApp");
      if (app) app.hidden = true;
      renderCart();
      setStatus(detail.reason === "expired" ? "Session expirée. Reconnecte-toi." : "Connecte-toi avant de charger le catalogue.", true);
      return;
    }
    state.userId = String(detail.session.user.user_id || "").trim();
    state.userName = String(detail.session.user.nom || state.userId);
    if (!state.userId) {
      setStatus("Le Worker n’a pas renvoyé d’identité utilisateur valide.", true);
      return;
    }
    document.body.classList.add("v3QuickSaleReady");
    const app = qs("#v3QuickSaleApp");
    if (app) app.hidden = false;
    await loadAndRender();
  };

  if (!PREVIEW_ENABLED) {
    document.body.classList.add("v3QuickSaleLocalOnly");
    const app = qs("#v3QuickSaleApp");
    if (app) app.hidden = false;
    const error = qs("#v3LocalOnlyError");
    if (error) error.hidden = false;
  } else {
    window.addEventListener("lugdurum-v3-auth-change", (event) => { void handleAuthChange(event.detail || {}); });
    qs("#v3SaleRefresh")?.addEventListener("click", () => { void loadAndRender(); });
    qs("#v3SaleLogout")?.addEventListener("click", () => window.LugdurumV3Auth?.logout?.());
    qs("#v3SaveSale")?.addEventListener("click", () => { void saveSaleLocally(); });
    qs("#v3ProductGrid")?.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-add-sku]");
      if (button && !button.disabled) addProduct(button.dataset.addSku);
    });
    qs("#v3CartLines")?.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-quantity][data-item-sku]");
      if (button) updateQuantity(button.dataset.itemSku, Number(button.dataset.quantity));
    });
    document.querySelectorAll("[data-format]").forEach((button) => button.addEventListener("click", () => {
      state.formatCl = Number(button.dataset.format) === 20 ? 20 : 50;
      document.querySelectorAll("[data-format]").forEach((tab) => tab.setAttribute("aria-pressed", String(tab === button)));
      renderCatalog();
    }));
    if (window.LugdurumV3Auth?.isAuthenticated?.()) {
      void handleAuthChange({ authenticated: true, session: window.LugdurumV3Auth.getSession() });
    }
  }
})();
