(() => {
  "use strict";

  const params = new URLSearchParams(window.location.search || "");
  const config = window.LugdurumV3Config || {};
  const PREVIEW_ENABLED = Boolean(config.environment === "development" &&
    config.modules?.quickSale === "v3" && params.get("backend") === "v3" &&
    (window.LugdurumV3PreprodHost === true || ["localhost", "127.0.0.1"].includes(String(window.location.hostname || "").toLowerCase())));
  const SYNC_ENABLED = Boolean(PREVIEW_ENABLED && config.modules?.quickSaleSync === "v3" &&
    params.get("sync") === "v3");
  const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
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
    productMode: "unit",
    boxSize: 3,
    draftBox: [],
    busy: false,
    syncingSales: false,
    syncRetryTimer: 0,
    offline: false,
    hasContext: false,
    paymentAttempt: null,
    paymentCancellation: null,
    paymentRequestBusy: false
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

  const findBoxOffer = (size = state.boxSize) => state.offers.find((offer) =>
    isTrue(offer.actif, false) && normalize(offer.type_offre) === "coffret" &&
    Number(offer.format_cl) === 20 && Number(offer.quantite_bouteilles) === Number(size)
  ) || null;

  const getBoxPricing = (composition, size = state.boxSize, offer = findBoxOffer(size)) => {
    if (!offer || !Array.isArray(composition) || composition.length !== Number(size)) return null;
    const baseCents = toCents(offer.prix_ttc);
    const supplementCents = toCents(offer.supplement_unitaire_ttc || 0);
    if (!Number.isSafeInteger(baseCents) || baseCents <= 0 || supplementCents < 0) return null;
    const supplementCode = normalize(offer.supplement_parfum_code);
    const supplementCount = supplementCode
      ? composition.filter((product) => normalize(product.parfum_code) === supplementCode).length : 0;
    const totalCents = baseCents + supplementCents * supplementCount;
    if (!Number.isSafeInteger(totalCents) || totalCents <= 0) return null;
    return { offer, baseCents, supplementCents, supplementCount, totalCents };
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
      stock_by_sku: payload?.stock_by_sku && typeof payload.stock_by_sku === "object"
        ? payload.stock_by_sku : {},
      stock_preview_available: payload?.stock_preview_available === true,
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
        stock_by_sku: data.stock_by_sku,
        stock_preview_available: data.stock_preview_available,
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
  const itemKey = (item) => String(item?.item_id || item?.sku_id || "");
  const formatPriceInput = (cents) => (Number(cents || 0) / 100).toFixed(2).replace(".", ",");

  const parsePaymentCents = (value) => {
    const raw = String(value ?? "").trim().replace(",", ".");
    if (!raw) return { valid: true, cents: 0 };
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return { valid: false, cents: 0 };
    const [euros, fraction = ""] = raw.split(".");
    const cents = Number(euros) * 100 + Number(fraction.padEnd(2, "0"));
    return { valid: Number.isSafeInteger(cents), cents: Number.isSafeInteger(cents) ? cents : 0 };
  };

  const getDiscountDetails = (grossCents = cartTotalCents()) => {
    const parsed = parsePaymentCents(qs("#v3SaleDiscount")?.value);
    if (!parsed.valid) return { valid: false, discountCents: 0, netCents: grossCents,
      error: "Saisis une remise en euros avec au plus deux décimales." };
    if (parsed.cents < 0 || (parsed.cents >= grossCents && parsed.cents > 0)) {
      return { valid: false, discountCents: parsed.cents, netCents: grossCents,
        error: "La remise doit être positive et inférieure au sous-total." };
    }
    return { valid: true, discountCents: parsed.cents, netCents: grossCents - parsed.cents, error: "" };
  };

  const getPaymentDetails = (totalCents = cartTotalCents()) => {
    const selected = qs("#v3QuickSalePayment")?.value || "ESP";
    const confirmedExternalCard = qs("#v3ExternalPaymentConfirmed")?.checked === true;
    const note = confirmedExternalCard ? "CB externe déjà encaissée" : "";
    if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
      return { valid: false, error: "Total de vente invalide." };
    }
    if (totalCents === 0) {
      return { valid: true, mode: "ESP", source: "WEBAPP_ESPECES", provider: "",
        cashCents: 0, chequeCents: 0, cardCents: 0, note: "" };
    }

    if (selected === "SUMUP") {
      return { valid: true, mode: "CB", source: "SUMUP", provider: "SUMUP",
        cashCents: 0, chequeCents: 0, cardCents: totalCents,
        note: state.paymentAttempt?.state === "verified" ? "Paiement SumUp vérifié" : "Tentative SumUp en attente" };
    }

    if (selected === "MIXTE") {
      const cash = parsePaymentCents(qs("#v3MixedCash")?.value);
      const cheque = parsePaymentCents(qs("#v3MixedCheque")?.value);
      const card = parsePaymentCents(qs("#v3MixedCard")?.value);
      const sumupCard = qs("#v3MixedSumup")?.checked === true;
      if (!cash.valid || !cheque.valid || !card.valid) {
        return { valid: false, error: "Saisis chaque montant en euros, avec au plus deux décimales." };
      }
      const parts = [cash.cents, cheque.cents, card.cents];
      if (parts.some((amount) => amount < 0) || parts.reduce((sum, amount) => sum + amount, 0) !== totalCents) {
        return { valid: false, error: "La répartition doit être égale au total de la vente." };
      }
      if (parts.filter((amount) => amount > 0).length < 2) {
        return { valid: false, error: "Un paiement mixte doit contenir au moins deux moyens de paiement." };
      }
      if (card.cents > 0 && !sumupCard && !note) {
        return { valid: false, error: "Confirme la CB déjà encaissée sur le terminal externe." };
      }
      const provider = card.cents > 0 ? (sumupCard ? "SUMUP" : "EXTERNE") : "";
      return { valid: true, mode: "MIXTE", source: "WEBAPP_MIXTE",
        provider, cashCents: cash.cents, chequeCents: cheque.cents, cardCents: card.cents,
        note: provider === "SUMUP" ? "Paiement mixte : part CB à vérifier par SumUp" : note };
    }

    if (selected === "CB_EXT") {
      if (!note) return { valid: false, error: "Confirme la CB déjà encaissée sur le terminal externe." };
      return { valid: true, mode: "CB", source: "WEBAPP_CB_MANUEL", provider: "EXTERNE",
        cashCents: 0, chequeCents: 0, cardCents: totalCents, note };
    }

    if (selected === "CHQ") {
      return { valid: true, mode: "CHQ", source: "WEBAPP_CHEQUE", provider: "",
        cashCents: 0, chequeCents: totalCents, cardCents: 0, note: "" };
    }
    return { valid: true, mode: "ESP", source: "WEBAPP_ESPECES", provider: "",
      cashCents: totalCents, chequeCents: 0, cardCents: 0, note: "" };
  };

  const renderCatalog = () => {
    const root = qs("#v3ProductGrid");
    const unitTabs = qs("#v3ProductModeTabs");
    const sizeTabs = qs("#v3BoxSizeTabs");
    const inBoxMode = state.formatCl === 20 && state.productMode === "box";
    if (unitTabs) unitTabs.hidden = state.formatCl !== 20;
    if (sizeTabs) sizeTabs.hidden = !inBoxMode;
    document.querySelectorAll("[data-product-mode]").forEach((button) =>
      button.setAttribute("aria-pressed", String(button.dataset.productMode === state.productMode)));
    document.querySelectorAll("[data-box-size]").forEach((button) => {
      const size = Number(button.dataset.boxSize);
      button.setAttribute("aria-pressed", String(size === state.boxSize));
      button.disabled = !findBoxOffer(size);
    });
    if (!root) return;
    const products = state.catalogue.filter((item) => Number(item.format_cl) === state.formatCl &&
      isTrue(inBoxMode ? item.composable_coffret : item.vendable_seul, false))
      .sort((a, b) => toNumber(a.ordre_affichage, 9999) - toNumber(b.ordre_affichage, 9999));
    if (!products.length) {
      root.innerHTML = '<p class="v3SaleMuted">' +
        (inBoxMode ? "Aucun produit composable pour ce format." : "Aucun produit actif pour ce format.") +
        "</p>";
      renderBoxComposer();
      return;
    }
    root.innerHTML = products.map((product) => {
      const priceCents = inBoxMode ? null : getCurrentPrice(product);
      const priceText = inBoxMode ? "À composer dans le coffret"
        : priceCents === null ? "Prix manquant" : formatCurrency(priceCents);
      const stockValue = state.data?.stock_by_sku?.[String(product.sku_id || "")];
      const stockQuantity = stockValue === null || stockValue === undefined || stockValue === ""
        ? null : Number(stockValue);
      const stockText = Number.isFinite(stockQuantity)
        ? stockQuantity + " bouteille" + (stockQuantity === 1 ? "" : "s")
        : "indisponible";
      const stockLabel = state.offline ? "Dernier stock lu" : "Stock indicatif";
      const button = inBoxMode
        ? '<button type="button" data-add-box-sku="' + escapeHtml(product.sku_id) +
          '" aria-label="Ajouter ' + escapeHtml(product.parfum_nom || product.parfum_code) +
          ' à la composition">+</button>'
        : '<button type="button" data-add-sku="' + escapeHtml(product.sku_id) +
          '" aria-label="Ajouter ' + escapeHtml(product.parfum_nom || product.parfum_code) +
          '" ' + (priceCents === null ? "disabled" : "") + '>+</button>';
      const selectedCount = state.draftBox.filter((item) => item.sku_id === product.sku_id).length;
      return '<article class="v3ProductCard">' +
        '<strong>' + escapeHtml(product.parfum_code) + ' · ' +
        escapeHtml(product.parfum_nom || product.parfum_code) + '</strong>' +
        '<span>' + Number(product.format_cl) + ' cL · ' + priceText +
        (inBoxMode && selectedCount ? ' · ×' + selectedCount : '') + '</span>' +
        '<small class="v3ProductStock">' + stockLabel + ' : ' + escapeHtml(stockText) + '</small>' +
        button + '</article>';
    }).join("");
    renderBoxComposer();
  };

  const renderBoxComposer = () => {
    const composer = qs("#v3BoxComposer");
    const enabled = state.formatCl === 20 && state.productMode === "box";
    if (composer) composer.hidden = !enabled;
    if (!enabled) return;
    const offer = findBoxOffer(state.boxSize);
    const pricing = getBoxPricing(state.draftBox, state.boxSize, offer);
    const progress = qs("#v3BoxProgress");
    if (progress) progress.textContent = "Composition : " + state.draftBox.length + " / " + state.boxSize + " bouteilles de 20 cL";
    const price = qs("#v3BoxPrice");
    if (price) price.textContent = pricing
      ? "Prix du coffret : " + formatCurrency(pricing.totalCents)
      : offer ? "Complète la composition pour afficher le prix."
        : "Aucune offre de coffret active pour ce format et cette quantité.";
    const info = qs("#v3BoxOfferInfo");
    if (info) info.textContent = offer
      ? String(offer.libelle || offer.offre_id) + " · base " + formatCurrency(toCents(offer.prix_ttc)) +
        (toCents(offer.supplement_unitaire_ttc || 0) > 0
          ? " · supplément " + normalize(offer.supplement_parfum_code).toUpperCase() +
            " : " + formatCurrency(toCents(offer.supplement_unitaire_ttc)) + " par bouteille"
          : "")
      : "L’offre est chargée depuis le catalogue D1.";
    const draft = qs("#v3BoxDraft");
    if (draft) draft.innerHTML = state.draftBox.length
      ? state.draftBox.map((item, index) => '<button class="v3BoxDraftChip" type="button" ' +
          'data-remove-box-index="' + index + '" aria-label="Retirer ' +
          escapeHtml(item.parfum_nom || item.parfum_code) + ' de la composition">' +
          escapeHtml(item.parfum_code) + ' · ' + escapeHtml(item.parfum_nom || item.parfum_code) +
          ' <span>×</span></button>').join("")
      : '<p class="v3SaleMuted">Choisis ' + state.boxSize + ' bouteilles pour composer le coffret.</p>';
    const add = qs("#v3AddBox");
    if (add) add.disabled = state.busy || state.draftBox.length !== state.boxSize || !pricing;
  };

  const renderCart = () => {
    const root = qs("#v3CartLines");
    if (root) {
      if (!state.items.length) {
        root.innerHTML = '<p class="v3SaleMuted">Aucun produit ajouté.</p>';
      } else {
        root.innerHTML = state.items.map((item) => {
          const key = escapeHtml(itemKey(item));
          if (item.type === "box") {
            const composition = item.composition.map((product) =>
              escapeHtml(product.parfum_code || product.parfum_nom || product.sku_id)).join(" · ");
            return '<article class="v3CartLine"><div class="v3CartLineName"><strong>' +
              escapeHtml(item.offre_libelle) + '</strong><span>Composition : ' + composition +
              '</span><span>20 cL · ' + formatCurrency(item.unit_price_cents) +
              ' / coffret</span></div><div class="v3QtyControls" aria-label="Quantité coffret">' +
              '<button type="button" data-quantity="-1" data-item-key="' + key +
              '" aria-label="Retirer ce coffret">−</button><strong>1</strong>' +
              '<button type="button" data-quantity="1" data-item-key="' + key +
              '" aria-label="Ajouter un coffret identique">+</button></div></article>';
          }
          const isGift = item.is_gift === true;
          const priceDisplay = isGift
            ? '<span class="v3GiftPrice">Cadeau · 0 €</span>'
            : Number(item.format_cl) === 20
              ? '<label class="v3CartEditablePrice"><span>Prix unitaire (€)</span>' +
                '<input type="text" inputmode="decimal" autocomplete="off" data-unit-price-sku="' +
                escapeHtml(item.sku_id) + '" aria-label="Prix unitaire ' +
                escapeHtml(item.parfum_code) + '" value="' + formatPriceInput(item.unit_price_cents) + '" /></label>'
              : '<span>' + item.format_cl + ' cL · ' +
                formatCurrency(item.unit_price_cents) + ' / bouteille</span>';
          const giftButton = Number(item.format_cl) === 20 && !isGift
            ? '<button type="button" class="v3GiftButton" data-gift-sku="' +
              escapeHtml(item.sku_id) + '" aria-label="Offrir une bouteille ' +
              escapeHtml(item.parfum_code) + ' de 20 cL">Offrir 1 bouteille</button>'
            : "";
          const quantityButtons = '<button type="button" data-quantity="-1" data-item-key="' +
            key + '" data-item-sku="' + escapeHtml(item.sku_id) +
            '" aria-label="Retirer une bouteille">−</button><strong>' + item.quantity +
            '</strong><button type="button" data-quantity="1" data-item-key="' + key +
            '" data-item-sku="' + escapeHtml(item.sku_id) +
            '" aria-label="Ajouter une bouteille"' + (isGift ? " disabled" : "") + '>+</button>';
          return '<article class="v3CartLine"><div class="v3CartLineName"><strong>' +
            (isGift ? "🎁 " : "") + escapeHtml(item.parfum_code) + ' · ' +
            escapeHtml(item.parfum_nom) + '</strong>' + priceDisplay + giftButton +
            '</div><div class="v3QtyControls" aria-label="Quantité ' +
            escapeHtml(item.parfum_code) + '">' + quantityButtons + '</div></article>';
        }).join("");
      }
    }
    const grossTotal = cartTotalCents();
    const discount = getDiscountDetails(grossTotal);
    const total = discount.netCents;
    text("#v3GrossTotal", formatCurrency(grossTotal));
    text("#v3CartTotal", formatCurrency(total));
    const payment = getPaymentDetails(total);
    const paymentValid = discount.valid && payment.valid;
    const paymentErrorMessage = !discount.valid ? discount.error : !payment.valid ? payment.error : "";
    const selectedPayment = qs("#v3QuickSalePayment")?.value || "ESP";
    const mixedCash = parsePaymentCents(qs("#v3MixedCash")?.value);
    const mixedCheque = parsePaymentCents(qs("#v3MixedCheque")?.value);
    const mixedCard = parsePaymentCents(qs("#v3MixedCard")?.value);
    const summary = qs("#v3PaymentSummary");
    if (summary) {
      const discountText = discount.discountCents > 0
        ? "Remise " + formatCurrency(discount.discountCents) + " · " : "";
      summary.textContent = total <= 0 ? "Ajoute des produits payants pour afficher la répartition."
        : selectedPayment === "MIXTE"
          ? discountText + "Répartition : espèces " + formatCurrency(mixedCash.cents || 0) +
            " · chèque " + formatCurrency(mixedCheque.cents || 0) +
            " · CB " + formatCurrency(mixedCard.cents || 0)
          : selectedPayment === "CB_EXT"
            ? discountText + "CB externe : " + formatCurrency(total)
            : selectedPayment === "SUMUP"
              ? discountText + (state.paymentAttempt?.state === "verified"
                ? "SumUp vérifié : " + formatCurrency(total)
                : "SumUp à vérifier : " + formatCurrency(total))
              : discountText + "À encaisser : " + formatCurrency(total);
    }
    const paymentError = qs("#v3PaymentError");
    if (paymentError) {
      paymentError.hidden = !state.items.length || paymentValid;
      paymentError.textContent = paymentValid ? "" : paymentErrorMessage;
    }
    const saveButton = qs("#v3SaveSale");
    if (saveButton) saveButton.disabled = state.busy || state.paymentRequestBusy || !state.hasContext ||
      !state.items.length || total <= 0 || !paymentValid ||
      (payment.provider === "SUMUP" && state.paymentAttempt?.state !== "verified");
    const mixedFields = qs("#v3MixedPaymentFields");
    if (mixedFields) mixedFields.hidden = qs("#v3QuickSalePayment")?.value !== "MIXTE";
    const externalField = qs("#v3ExternalPaymentField");
    const mixedSumup = qs("#v3MixedSumup");
    const mixedSumupField = qs("#v3MixedSumupField");
    if (mixedSumupField) mixedSumupField.hidden = selectedPayment !== "MIXTE";
    const hasExternalCard = selectedPayment === "CB_EXT" ||
      (selectedPayment === "MIXTE" && mixedCard.valid && mixedCard.cents > 0 && mixedSumup?.checked !== true);
    if (externalField) externalField.hidden = !hasExternalCard;
    renderCatalog();
    renderSumupControls();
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
    text("#v3QueueTitle", `File de ventes V3 · ${state.userName || state.userId}`);
    renderCart();
    void refreshPendingSaleCount();
  };

  const readSaleOperations = async (db = storage()) => {
    if (!db || !state.userId) return [];
    const operations = await db.getAll("pending_operations").catch(() => []);
    return operations.filter((operation) =>
      String(operation?.user_id || "") === state.userId &&
      String(operation?.type || "") === "sale.create"
    );
  };

  const setSaleSyncStatus = (message, isError = false) => {
    const element = qs("#v3PendingSaleSyncStatus");
    if (!element) return;
    element.textContent = String(message || "");
    element.classList.toggle("error", Boolean(isError));
  };

  const refreshPendingSaleCount = async () => {
    const operations = await readSaleOperations();
    const unconfirmed = operations.filter((operation) => String(operation?.state || "") !== "confirmed");
    const blocked = unconfirmed.filter((operation) => ["needs_intervention", "conflict"].includes(String(operation?.state || "")));
    text("#v3PendingSaleCount", unconfirmed.length
      ? `${unconfirmed.length} vente locale${unconfirmed.length === 1 ? "" : "s"} en attente${blocked.length ? ` · ${blocked.length} à traiter` : ""}`
      : "Aucune vente locale en attente de synchronisation.");
    const ready = unconfirmed.some((operation) => ["pending", "retry", "syncing"].includes(String(operation?.state || "")));
    const retryableGate = unconfirmed.some((operation) =>
      String(operation?.state || "") === "needs_intervention" &&
      String(operation?.last_error || "") === "sale_write_disabled"
    );
    const syncButton = qs("#v3SaleSyncButton");
    if (syncButton) {
      syncButton.hidden = !SYNC_ENABLED;
      syncButton.disabled = !SYNC_ENABLED || state.syncingSales || !ready;
    }
    const retryButton = qs("#v3SaleSyncRetry");
    if (retryButton) {
      retryButton.hidden = !SYNC_ENABLED || !retryableGate;
      retryButton.disabled = !SYNC_ENABLED || state.syncingSales || !retryableGate;
    }
    if (!SYNC_ENABLED) {
      setSaleSyncStatus("La synchronisation n’est pas activée dans cette vue.");
    } else if (retryableGate) {
      setSaleSyncStatus("Le Worker de développement garde les écritures verrouillées. La vente reste conservée localement.");
    } else if (blocked.length) {
      setSaleSyncStatus("Une vente requiert une vérification avant tout nouvel envoi.", true);
    }
  };

  const validateSaleSyncEndpoint = () => {
    if (config.environment !== "development") throw new Error("Le Worker de développement n’est pas configuré.");
    let endpoint;
    try { endpoint = new URL(String(config.apiBaseUrl || "")); }
    catch { throw new Error("URL du Worker V3 invalide."); }
    if (endpoint.protocol !== "https:" ||
        endpoint.hostname !== "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        !["", "/"].includes(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("La synchronisation doit utiliser le Worker Lugdurum de développement.");
    }
    return endpoint;
  };

  const scheduleSaleRetry = (operationIds, nextAttemptAt) => {
    const nextAt = Date.parse(nextAttemptAt || "");
    if (!Number.isFinite(nextAt)) return;
    if (state.syncRetryTimer) window.clearTimeout(state.syncRetryTimer);
    state.syncRetryTimer = window.setTimeout(() => {
      state.syncRetryTimer = 0;
      void syncPendingSales({ operationIds });
    }, Math.max(1000, nextAt - Date.now()));
  };

  const syncPendingSales = async (options = {}) => {
    if (!SYNC_ENABLED || state.syncingSales) return;
    const auth = window.LugdurumV3Auth;
    if (!auth?.isAuthenticated?.() || !auth?.getAccessToken) {
      setSaleSyncStatus("Reconnecte-toi pour envoyer les ventes locales.", true);
      return;
    }
    const db = storage();
    if (!db?.getAll || !db?.updateOperation || !window.LugdurumSyncV3?.create) {
      setSaleSyncStatus("Le stockage ou le synchroniseur V3 est indisponible.", true);
      return;
    }
    const requestedIds = new Set((Array.isArray(options.operationIds) ? options.operationIds : [])
      .map((value) => String(value || "").trim()).filter(Boolean));
    let operations = await readSaleOperations(db);
    if (requestedIds.size) operations = operations.filter((operation) => requestedIds.has(String(operation.operation_id || "")));

    if (options.retryWriteDisabled === true) {
      const now = new Date().toISOString();
      const blocked = operations.filter((operation) =>
        String(operation.state || "") === "needs_intervention" &&
        String(operation.last_error || "") === "sale_write_disabled"
      );
      for (const operation of blocked) {
        await db.updateOperation(operation.operation_id, {
          state: "pending",
          next_attempt_at: now,
          last_error: "",
          needs_intervention_at: "",
          claimed_by: "",
          lease_until: ""
        });
      }
      operations = await readSaleOperations(db);
      if (requestedIds.size) operations = operations.filter((operation) => requestedIds.has(String(operation.operation_id || "")));
    }

    const nowMs = Date.now();
    const eligible = operations.filter((operation) => {
      const currentState = String(operation.state || "");
      if (currentState === "pending") return true;
      if (currentState !== "retry") return false;
      const nextAttempt = Date.parse(operation.next_attempt_at || "");
      return !Number.isFinite(nextAttempt) || nextAttempt <= nowMs;
    });
    const futureRetries = operations.filter((operation) => String(operation.state || "") === "retry")
      .map((operation) => ({ operation_id: operation.operation_id, next_attempt_at: Date.parse(operation.next_attempt_at || "") }))
      .filter((operation) => Number.isFinite(operation.next_attempt_at) && operation.next_attempt_at > nowMs);
    if (!eligible.length) {
      await refreshPendingSaleCount();
      if (futureRetries.length) {
        const nextAttempt = Math.min(...futureRetries.map((operation) => operation.next_attempt_at));
        scheduleSaleRetry(futureRetries.map((operation) => operation.operation_id), new Date(nextAttempt).toISOString());
        setSaleSyncStatus("Nouvelle tentative programmée; la vente reste en attente.");
      } else if (!operations.some((operation) => ["needs_intervention", "conflict"].includes(String(operation.state || "")))) {
        setSaleSyncStatus(operations.some((operation) => String(operation.state || "") === "confirmed")
          ? "Aucune vente locale en attente."
          : "Aucune vente prête à être envoyée.");
      }
      return;
    }

    let endpoint;
    try { endpoint = validateSaleSyncEndpoint(); }
    catch (error) {
      setSaleSyncStatus(error.message, true);
      return;
    }

    state.syncingSales = true;
    await refreshPendingSaleCount();
    setSaleSyncStatus("Envoi des ventes sélectionnées au Worker de développement…");
    try {
      const sync = window.LugdurumSyncV3.create({
        baseUrl: endpoint.origin,
        storage: db,
        getAccessToken: () => auth.getAccessToken()
      });
      const result = await sync.syncOnce({
        limit: Math.min(100, eligible.length),
        operationIds: eligible.map((operation) => operation.operation_id),
        operationTypes: ["sale.create"]
      });
      const firstIssue = result.results?.find((item) => item.state === "needs_intervention" || item.state === "conflict");
      if (firstIssue?.error === "sale_write_disabled") {
        setSaleSyncStatus("Le Worker de développement garde les écritures verrouillées. La vente reste conservée localement.");
      } else if (firstIssue?.error === "stock_conflict") {
        setSaleSyncStatus("Le Worker signale un conflit de stock. La vente reste locale et doit être vérifiée.", true);
      } else if (result.blocked) {
        setSaleSyncStatus("La synchronisation est bloquée : reconnecte-toi puis réessaie.", true);
      } else if (result.processed > 0) {
        setSaleSyncStatus(`${result.processed} vente${result.processed === 1 ? "" : "s"} confirmée${result.processed === 1 ? "" : "s"} par le Worker.`);
      } else if (result.retried > 0) {
        setSaleSyncStatus("Le Worker est injoignable. La vente reste conservée et sera réessayée.");
        const retryResults = (result.results || []).filter((item) => item.state === "retry" && item.next_attempt_at);
        if (retryResults.length) {
          const nextAt = Math.min(...retryResults.map((item) => Date.parse(item.next_attempt_at)).filter(Number.isFinite));
          if (Number.isFinite(nextAt)) scheduleSaleRetry(retryResults.map((item) => item.operation_id), new Date(nextAt).toISOString());
        }
      } else if (result.deferred > 0) {
        setSaleSyncStatus("La nouvelle tentative est programmée; la vente reste en attente.");
      } else if (firstIssue) {
        setSaleSyncStatus("Une vente requiert une vérification avant tout nouvel envoi.", true);
      } else {
        setSaleSyncStatus("Aucune confirmation reçue; les ventes restent sur cet appareil.", true);
      }
    } catch (error) {
      setSaleSyncStatus(`Synchronisation impossible : ${error.message}. La vente reste conservée localement.`, true);
    } finally {
      state.syncingSales = false;
      await refreshPendingSaleCount();
    }
  };

  const loadAndRender = async () => {
    if (!state.userId || !window.LugdurumV3Auth?.isAuthenticated?.()) return;
    text("#v3SaleContextMeta", "Lecture du catalogue, de la journée et du CA depuis le Worker…");
    try {
      state.data = await loadData();
      renderData();
      await restorePendingSumupAttempt();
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
    const bottleOffer = Number(product.format_cl) === 20 ? null : state.offers.find((offer) =>
      isTrue(offer.actif, false) && normalize(offer.type_offre) === "bouteille" &&
      Number(offer.format_cl) === Number(product.format_cl) &&
      normalize(offer.gamme_tarif) === normalize(product.gamme_tarif)
    ) || null;
    const existing = state.items.find((item) => itemKey(item) === skuId);
    if (existing) existing.quantity += 1;
    else state.items.push({
      sku_id: skuId,
      parfum_code: String(product.parfum_code || ""),
      parfum_nom: String(product.parfum_nom || product.parfum_code || ""),
      format_cl: Number(product.format_cl),
      gamme_tarif: String(product.gamme_tarif || ""),
      conditionnement: Number(product.format_cl) === 20 ? "BOTTLE_20" : "BOTTLE_50",
      offre_id: String(bottleOffer?.offre_id || ""),
      offre_libelle: Number(product.format_cl) === 20 ? "20 cL à l’unité" : String(bottleOffer?.libelle || ""),
      unit_price_cents: priceCents,
      quantity: 1
    });
    setStatus("");
    renderCart();
  };

  const addBoxProduct = (skuId) => {
    if (state.draftBox.length >= state.boxSize) return;
    const product = state.catalogue.find((item) => String(item.sku_id) === String(skuId));
    if (!product || Number(product.format_cl) !== 20 || !isTrue(product.composable_coffret, false)) return;
    state.draftBox.push({
      sku_id: String(product.sku_id),
      parfum_code: String(product.parfum_code || ""),
      parfum_nom: String(product.parfum_nom || product.parfum_code || ""),
      format_cl: 20
    });
    setStatus("");
    renderCart();
  };

  const addBoxToCart = () => {
    const pricing = getBoxPricing(state.draftBox, state.boxSize);
    if (!pricing) {
      setStatus("Choisis la composition complète et vérifie l’offre active du coffret.", true);
      return;
    }
    const itemId = "BOX_" + (window.crypto?.randomUUID?.() ||
      Date.now() + "_" + Math.random().toString(36).slice(2, 10));
    state.items.push({
      item_id: itemId,
      type: "box",
      offre_id: String(pricing.offer.offre_id),
      offre_libelle: String(pricing.offer.libelle || ("Coffret " + state.boxSize + " ×20 cL")),
      conditionnement: "BOX_" + state.boxSize + "_20",
      format_cl: 20,
      box_size: state.boxSize,
      composition: state.draftBox.map((product) => ({ ...product })),
      unit_price_cents: pricing.totalCents,
      quantity: 1
    });
    state.draftBox = [];
    setStatus(String(pricing.offer.libelle || "Coffret") + " ajouté au panier.");
    renderCart();
  };

  const offerOneBottle = (skuId) => {
    const paid = state.items.find((item) => item.type !== "box" && !item.is_gift &&
      String(item.sku_id) === String(skuId) && Number(item.format_cl) === 20 && item.quantity > 0);
    if (!paid) {
      setStatus("Ajoute d’abord une bouteille 20 cL payante de ce parfum.", true);
      return;
    }
    paid.quantity -= 1;
    if (paid.quantity <= 0) state.items = state.items.filter((item) => item !== paid);
    const gift = state.items.find((item) => item.is_gift === true && String(item.sku_id) === String(skuId));
    if (gift) gift.quantity += 1;
    else state.items.push({
      item_id: "GIFT_" + (window.crypto?.randomUUID?.() ||
        Date.now() + "_" + Math.random().toString(36).slice(2, 10)),
      type: "bottle",
      is_gift: true,
      conditionnement: "BOTTLE_20",
      offre_libelle: "Bouteille 20 cL offerte",
      sku_id: String(paid.sku_id),
      parfum_code: String(paid.parfum_code || ""),
      parfum_nom: String(paid.parfum_nom || paid.parfum_code || ""),
      format_cl: 20,
      gamme_tarif: String(paid.gamme_tarif || ""),
      offre_id: "",
      unit_price_cents: 0,
      quantity: 1,
      note: "Cadeau · bouteille 20 cL offerte (0 €)"
    });
    setStatus("Une bouteille de 20 cL offerte; elle reste décomptée du stock.");
    renderCart();
  };

  const updateQuantity = (itemKeyValue, delta) => {
    const item = state.items.find((entry) => itemKey(entry) === String(itemKeyValue));
    if (!item) return;
    if (item.type === "box") {
      if (delta > 0) state.items.push({
        ...item,
        item_id: "BOX_" + (window.crypto?.randomUUID?.() ||
          Date.now() + "_" + Math.random().toString(36).slice(2, 10)),
        composition: item.composition.map((product) => ({ ...product }))
      });
      else state.items = state.items.filter((entry) => itemKey(entry) !== String(itemKeyValue));
      renderCart();
      return;
    }
    if (item.is_gift && delta > 0) return;
    item.quantity += delta;
    if (item.quantity <= 0) state.items = state.items.filter((entry) => itemKey(entry) !== String(itemKeyValue));
    renderCart();
  };

  const createSaleBundle = (sumup = {}) => {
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
    const catalogueTotalCents = cartTotalCents();
    const discount = getDiscountDetails(catalogueTotalCents);
    if (!discount.valid) throw new Error(discount.error);
    const totalCents = discount.netCents;
    const payment = getPaymentDetails(totalCents);
    if (!payment.valid) throw new Error(payment.error || "Répartition du paiement invalide.");
    const paymentMode = payment.mode;
    const source = payment.source;
    const transaction = {
      transaction_id: transactionId,
      date_heure: createdAt,
      mission_id: eventId,
      stock_mission_id: stockId,
      journee_id: dayId,
      user_id: state.userId,
      mode_paiement: paymentMode,
      paiement_provider: payment.provider,
      ...(payment.provider === "SUMUP" ? { sumup_foreign_tx_id: String(sumup.foreignTxId || "") } : {}),
      paiement_statut: "PAYE",
      montant_esp: fromCents(payment.cashCents),
      montant_chq: fromCents(payment.chequeCents),
      montant_cb: fromCents(payment.cardCents),
      source,
      source_id: "",
      total_catalogue_ttc: fromCents(catalogueTotalCents),
      total_catalogue_ht: fromCents(catalogueTotalCents),
      total_tva: 0,
      total_encaisse_ttc: fromCents(totalCents),
      remise_totale: fromCents(discount.discountCents),
      motif_remise: discount.discountCents > 0 ? "Remise manuelle" : "",
      statut: "valide",
      note: payment.note,
      detail_ticket: JSON.stringify(state.items.map((item) => ({ ...item }))),
      created_at: createdAt,
      updated_at: createdAt,
      sync_status: "pending"
    };
    const saleComponents = [];
    state.items.forEach((item) => {
      if (item.type !== "box") {
        saleComponents.push({ ...item });
        return;
      }
      const offer = state.offers.find((candidate) =>
        String(candidate.offre_id || "") === String(item.offre_id || "") &&
        isTrue(candidate.actif, false) && normalize(candidate.type_offre) === "coffret"
      );
      const pricing = getBoxPricing(item.composition, item.box_size, offer);
      if (!offer || !pricing || pricing.totalCents !== item.unit_price_cents) {
        throw new Error("L’offre du coffret a changé ou sa composition est invalide. Recompose-le avant l’enregistrement.");
      }
      const basePerBottle = Math.floor(pricing.baseCents / item.box_size);
      const baseRemainder = pricing.baseCents % item.box_size;
      const supplementCode = normalize(offer.supplement_parfum_code);
      const compositionLabel = item.composition.map((product) => product.parfum_code).join(" ");
      item.composition.forEach((component, index) => {
        const product = state.catalogue.find((candidate) =>
          String(candidate.sku_id) === String(component.sku_id) &&
          Number(candidate.format_cl) === 20 && isTrue(candidate.composable_coffret, false)
        );
        if (!product) throw new Error("Un composant du coffret n’est plus vendable pour la composition.");
        const supplement = supplementCode && normalize(product.parfum_code) === supplementCode
          ? pricing.supplementCents : 0;
        saleComponents.push({
          sku_id: String(product.sku_id),
          parfum_code: String(product.parfum_code || ""),
          parfum_nom: String(product.parfum_nom || product.parfum_code || ""),
          format_cl: 20,
          gamme_tarif: String(product.gamme_tarif || ""),
          quantity: 1,
          unit_price_cents: basePerBottle + (index < baseRemainder ? 1 : 0) + supplement,
          offre_id: String(offer.offre_id),
          offre_libelle: String(offer.libelle || item.offre_libelle),
          conditionnement: "BOX_" + item.box_size + "_20",
          note: String(offer.libelle || item.offre_libelle) + " · " + compositionLabel
        });
      });
    });
    const lines = saleComponents.map((item, index) => {
      const lineId = transactionId + "_L" + String(index + 1).padStart(2, "0");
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
        conditionnement: String(item.conditionnement || (Number(item.format_cl) === 20 ? "BOTTLE_20" : "BOTTLE_50")),
        offre_libelle: String(item.offre_libelle || (item.offre_id ? "Offre : " + item.offre_id : "")),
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
        note: item.note || (item.is_gift ? "Cadeau · bouteille 20 cL offerte (0 €)" :
          item.offre_id ? "Offre : " + item.offre_id : "Bouteille à l’unité"),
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
    const operation = {
      operation_id: `OP_${window.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`}`,
      type: "sale.create",
      user_id: state.userId,
      created_at: createdAt,
      next_attempt_at: createdAt
    };
    const bundle = { transaction, lines, movements, operation };
    if (payment.provider === "SUMUP") bundle.payment_attempt_id = String(sumup.paymentAttemptId || "");
    return bundle;
  };

  const activeSumupAttempt = () => {
    const attempt = state.paymentAttempt;
    return attempt && ["pending", "verified"].includes(String(attempt.state || "")) ? attempt : null;
  };

  const setSumupStatus = (message, isError = false) => {
    const element = qs("#v3SumupStatus");
    if (!element) return;
    element.textContent = String(message || "");
    element.classList.toggle("isError", Boolean(isError));
  };

  const renderSumupControls = () => {
    const selected = qs("#v3QuickSalePayment")?.value || "ESP";
    const attempt = state.paymentAttempt;
    const activeAttempt = activeSumupAttempt();
    const mixedSumupSelected = selected === "MIXTE" && qs("#v3MixedSumup")?.checked === true;
    const sumupSelected = selected === "SUMUP" || mixedSumupSelected;
    const rejectedMixed = attempt?.state === "rejected" && attempt.payment_mode === "MIXTE";
    const cancellation = state.paymentCancellation;
    const hasCancellation = Boolean(cancellation);
    const panel = qs("#v3SumupPanel");
    const start = qs("#v3SumupStart");
    const resume = qs("#v3SumupReturn");
    const refundField = qs("#v3SumupRefundField");
    const refundConfirm = qs("#v3SumupRefundConfirmed");
    const cancelButton = qs("#v3SumupCancel");
    const retryButton = qs("#v3SumupCancelRetry");
    if (panel) panel.hidden = !sumupSelected && !attempt;
    if (start) {
      start.hidden = !sumupSelected || attempt?.state === "verified" || attempt?.state === "rejected" ||
        Boolean(attempt?.server_registered);
      start.disabled = state.paymentRequestBusy || state.busy || !state.hasContext ||
        !state.items.length || cartTotalCents() <= 0;
      start.textContent = activeAttempt
        ? "Reprendre l’enregistrement de la tentative"
        : "Créer la tentative V3 (sans terminal)";
    }
    if (resume) {
      resume.hidden = !(attempt?.state === "pending" && attempt.server_registered);
      resume.disabled = state.paymentRequestBusy || state.busy;
    }
    if (refundField) refundField.hidden = !rejectedMixed || hasCancellation;
    if (cancelButton) {
      cancelButton.hidden = !rejectedMixed || hasCancellation;
      cancelButton.disabled = state.paymentRequestBusy || state.busy || refundConfirm?.checked !== true;
    }
    if (retryButton) {
      retryButton.hidden = !rejectedMixed || !hasCancellation || cancellation?.state === "confirmed";
      retryButton.disabled = state.paymentRequestBusy || state.busy;
    }
    const status = qs("#v3SumupCancelStatus");
    if (status && rejectedMixed) {
      status.textContent = hasCancellation
        ? (cancellation.state === "confirmed"
          ? "Remboursement et annulation confirmés par le Worker. Le journal est conservé dans IndexedDB."
          : "Remboursement confirmé localement. Le journal durable attend sa confirmation par le Worker.")
        : "Après le refus SumUp confirmé, rends les espèces/chèques avant de confirmer l’annulation.";
    } else if (status) status.textContent = "";
    const locked = Boolean((attempt && ["pending", "verified", "rejected"].includes(attempt.state)) ||
      state.paymentRequestBusy);
    const selectors = "#v3SaleDiscount, #v3QuickSalePayment, #v3MixedCash, #v3MixedCheque, " +
      "#v3MixedCard, #v3MixedSumup, #v3ExternalPaymentConfirmed, [data-product-mode], [data-box-size], [data-format], " +
      "#v3ProductGrid [data-add-sku], #v3ProductGrid [data-add-box-sku], " +
      "#v3CartLines [data-quantity], #v3CartLines [data-gift-sku], #v3CartLines [data-unit-price-sku]";
    document.querySelectorAll(selectors).forEach((element) => {
      if (locked) element.disabled = true;
      else if (element.matches("#v3SaleDiscount, #v3QuickSalePayment, #v3MixedCash, #v3MixedCheque, " +
        "#v3MixedCard, #v3MixedSumup, #v3ExternalPaymentConfirmed, [data-product-mode], [data-box-size], [data-format]")) {
        element.disabled = false;
      }
    });
  };

  const paymentApiUrl = (route) => {
    let parsed;
    try { parsed = new URL(String(config.apiBaseUrl || "")); }
    catch { throw new Error("URL du Worker de développement invalide."); }
    if (parsed.protocol !== "https:" ||
        parsed.origin !== "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev" ||
        (parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash) {
      throw new Error("Le parcours de paiement doit utiliser le Worker Lugdurum de développement.");
    }
    return parsed.origin + "/api/v3/payments/" + route;
  };

  const postPaymentApi = async (route, payload) => {
    const token = await window.LugdurumV3Auth?.getAccessToken?.();
    if (!token) throw new Error("Session expirée. Reconnecte-toi avant de reprendre le paiement.");
    const response = await window.fetch(paymentApiUrl(route), {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      cache: "no-store",
      body: JSON.stringify(payload)
    });
    let body = {};
    try { body = await response.json(); } catch {}
    if (!response.ok || body?.ok !== true) {
      const code = String(body?.error || "payment_worker_unavailable");
      const messages = {
        payment_attempt_write_disabled: "Le Worker garde la création de tentative verrouillée. Aucun paiement n’a été initié.",
        sumup_verification_disabled: "La vérification SumUp reste verrouillée côté Worker. Aucune vente n’est enregistrée.",
        payment_context_not_valid: "Le Worker refuse le contexte de cette tentative. Vérifie la journée et la mission de stock.",
        payment_attempt_expired: "La tentative a expiré. Recommence avec un nouveau panier.",
        payment_attempt_conflict: "Le Worker signale un conflit sur cette tentative. Aucune vente n’est enregistrée."
      };
      const error = new Error(messages[code] || "Le Worker n’a pas confirmé l’opération (" + code + ").");
      error.code = code;
      throw error;
    }
    return body;
  };

  const paymentAttemptPayload = (attempt) => ({
    attempt_id: attempt.attempt_id,
    transaction_id: attempt.transaction_id,
    foreign_tx_id: attempt.foreign_tx_id,
    user_id: attempt.user_id,
    mission_id: attempt.mission_id,
    journee_id: attempt.journee_id,
    stock_mission_id: attempt.stock_mission_id,
    amount_cents: attempt.amount_cents,
    payment_mode: attempt.payment_mode,
    sale_total_cents: attempt.sale_total_cents,
    cash_cents: attempt.cash_cents,
    cheque_cents: attempt.cheque_cents,
    currency: attempt.currency
  });

  const registerSumupAttempt = async () => {
    const attempt = activeSumupAttempt();
    if (!attempt || state.paymentRequestBusy) return;
    if (attempt.server_registered) {
      setSumupStatus("Tentative déjà enregistrée côté Worker. La reprise reste disponible sur cet appareil.");
      renderSumupControls();
      return;
    }
    state.paymentRequestBusy = true;
    renderCart();
    setSumupStatus("Enregistrement de la tentative auprès du Worker de développement… aucun terminal ne s’ouvre.");
    try {
      const response = await postPaymentApi("attempts", paymentAttemptPayload(attempt));
      if (String(response.attempt_id || "") !== attempt.attempt_id) {
        throw new Error("Le Worker a renvoyé une tentative différente. La vente reste bloquée.");
      }
      const db = storage();
      state.paymentAttempt = await db.updatePaymentAttempt(attempt.attempt_id, {
        server_registered: true,
        registration_state: "registered",
        server_state: String(response.status || "pending"),
        expires_at: String(response.expires_at || ""),
        registration_error: ""
      });
      setSumupStatus("Tentative conservée dans IndexedDB et enregistrée auprès du Worker. Tu peux maintenant simuler le retour.");
    } catch (error) {
      const db = storage();
      await db.updatePaymentAttempt(attempt.attempt_id, {
        registration_state: "retry",
        registration_error: String(error.code || "worker_unavailable")
      }).catch(() => {});
      const refreshed = await db.getAll("payment_attempts").catch(() => []);
      state.paymentAttempt = refreshed.find((row) => row.attempt_id === attempt.attempt_id) || attempt;
      setSumupStatus(error.message || "Enregistrement impossible. La tentative locale reste récupérable.", true);
    } finally {
      state.paymentRequestBusy = false;
      renderCart();
    }
  };

  const startSumupAttempt = async () => {
    if (state.busy || state.paymentRequestBusy) return;
    const existing = activeSumupAttempt();
    if (existing) {
      await registerSumupAttempt();
      return;
    }
    const selectedPayment = qs("#v3QuickSalePayment")?.value || "ESP";
    const mixedSumupSelected = selectedPayment === "MIXTE" && qs("#v3MixedSumup")?.checked === true;
    if (selectedPayment !== "SUMUP" && !mixedSumupSelected) {
      setSumupStatus("Sélectionne SumUp avant de préparer une tentative.", true);
      return;
    }
    const payment = getPaymentDetails(cartTotalCents());
    if (!state.hasContext || !state.items.length || !payment.valid || payment.provider !== "SUMUP") {
      setSumupStatus(payment.error || "Ajoute un panier valide et charge une journée avant de préparer le paiement.", true);
      return;
    }
    if (payment.cardCents > 1000000) {
      setSumupStatus("Le montant SumUp dépasse le plafond technique de 10 000 €. Aucun paiement n’a été préparé.", true);
      return;
    }
    const db = storage();
    if (!db?.persistPaymentAttempt || !db?.updatePaymentAttempt || !db?.getAll) {
      setSumupStatus("Le stockage des tentatives IndexedDB est indisponible.", true);
      return;
    }
    const uuid = window.crypto?.randomUUID?.();
    if (!uuid) {
      setSumupStatus("La génération sécurisée d’identifiants est indisponible sur cet appareil.", true);
      return;
    }
    state.paymentRequestBusy = true;
    renderCart();
    try {
      const attemptId = "PAY_" + uuid;
      const foreignTxId = "LUG_" + String(Date.now()).padStart(13, "0") + "_" + uuid.toUpperCase();
      const saleDraft = createSaleBundle({ paymentAttemptId: attemptId, foreignTxId });
      saleDraft.transaction.paiement_statut = "EN_ATTENTE";
      saleDraft.transaction.note = "Tentative SumUp en attente de vérification";
      saleDraft.cart_items = JSON.parse(JSON.stringify(state.items));
      saleDraft.discount_cents = getDiscountDetails(cartTotalCents()).discountCents;
      const createdAt = new Date().toISOString();
      const attempt = {
        attempt_id: attemptId,
        transaction_id: saleDraft.transaction.transaction_id,
        foreign_tx_id: foreignTxId,
        user_id: state.userId,
        mission_id: saleDraft.transaction.mission_id,
        journee_id: saleDraft.transaction.journee_id,
        stock_mission_id: saleDraft.transaction.stock_mission_id,
        amount_cents: payment.cardCents,
        payment_mode: payment.mode,
        sale_total_cents: payment.cashCents + payment.chequeCents + payment.cardCents,
        cash_cents: payment.cashCents,
        cheque_cents: payment.chequeCents,
        currency: "EUR",
        state: "pending",
        created_at: createdAt,
        updated_at: createdAt,
        server_registered: false,
        registration_state: "local",
        sale_draft: saleDraft
      };
      const result = await db.persistPaymentAttempt(attempt);
      if (!result.saved && !result.idempotent) throw new Error("La tentative n’a pas été conservée localement.");
      state.paymentAttempt = attempt;
      state.paymentRequestBusy = false;
      setSumupStatus("Tentative protégée dans IndexedDB. Enregistrement auprès du Worker en cours…");
      await registerSumupAttempt();
    } catch (error) {
      setSumupStatus("Tentative non préparée : " + String(error.message || error), true);
    } finally {
      state.paymentRequestBusy = false;
      renderCart();
    }
  };

  const resumeSumupAttempt = async () => {
    const attempt = activeSumupAttempt();
    if (!attempt || attempt.state !== "pending" || !attempt.server_registered || state.paymentRequestBusy) return;
    state.paymentRequestBusy = true;
    renderCart();
    setSumupStatus("Vérification de la tentative auprès du Worker… le résultat reste simulé dans ce test.");
    try {
      const response = await postPaymentApi("verify", { attempt_id: attempt.attempt_id });
      if (response.verified === true && response.state === "verified" &&
          response.status === "SUCCESSFUL" && response.foreign_tx_id === attempt.foreign_tx_id &&
          String(response.attempt_id || "") === attempt.attempt_id) {
        const draft = JSON.parse(JSON.stringify(attempt.sale_draft || {}));
        if (!draft.transaction || !Array.isArray(draft.lines) ||
            draft.transaction.transaction_id !== attempt.transaction_id ||
            draft.transaction.sumup_foreign_tx_id !== attempt.foreign_tx_id) {
          throw new Error("Le panier associé à la tentative est incomplet. Aucune vente n’est enregistrée.");
        }
        draft.transaction.paiement_statut = "PAYE";
        draft.transaction.note = "Paiement SumUp vérifié";
        const db = storage();
        state.paymentAttempt = await db.updatePaymentAttempt(attempt.attempt_id, {
          state: "verified",
          server_state: "verified",
          sumup_status: "SUCCESSFUL",
          verified_at: new Date().toISOString(),
          sale_draft: draft
        });
        setSumupStatus("Paiement vérifié par le Worker. Le panier peut être enregistré sur cet appareil.");
      } else {
        const status = String(response.status || response.error || "PENDING").toUpperCase();
        const terminal = new Set(["MISMATCH", "REFUNDED", "CHARGEBACK", "CHARGE_BACK",
          "CANCELLED", "FAILED", "NON_COLLECTION"]).has(status);
        const db = storage();
        state.paymentAttempt = await db.updatePaymentAttempt(attempt.attempt_id, {
          state: terminal ? "rejected" : "pending",
          server_state: terminal ? "rejected" : "pending",
          sumup_status: status,
          verification_error: terminal ? status : ""
        });
        setSumupStatus(terminal
          ? "Le Worker a refusé le paiement (" + status + "). Aucun ticket n’est enregistré; prépare une nouvelle tentative après vérification."
          : "Le Worker n’a pas encore confirmé le paiement (" + status + "). La tentative reste disponible pour une nouvelle vérification.", terminal);
      }
    } catch (error) {
      setSumupStatus(error.message || "Vérification indisponible. La tentative reste conservée et pourra être reprise.", true);
    } finally {
      state.paymentRequestBusy = false;
      renderCart();
    }
  };

  const cancelMixedSumupAfterRefund = async (retry = false) => {
    const attempt = state.paymentAttempt;
    if (state.busy || state.paymentRequestBusy || !attempt || attempt.state !== "rejected" ||
        attempt.payment_mode !== "MIXTE") return;
    const db = storage();
    if (!db?.persistPaymentCancellation || !db?.get || !db?.updateOperation ||
        !window.LugdurumSyncV3?.create) {
      setSumupStatus("Le journal IndexedDB ou le synchroniseur V3 est indisponible.", true);
      return;
    }
    const refundConfirmed = qs("#v3SumupRefundConfirmed")?.checked === true;
    if (!state.paymentCancellation && !refundConfirmed) {
      setSumupStatus("Confirme d’abord que les espèces/chèques ont été rendus au client.", true);
      return;
    }
    state.paymentRequestBusy = true;
    renderCart();
    try {
      let cancellation = state.paymentCancellation;
      if (!cancellation) {
        const cancellationId = "CAN_" + attempt.attempt_id;
        const operationId = "OP_" + cancellationId;
        const saved = await db.persistPaymentCancellation({
          cancellation_id: cancellationId, operation_id: operationId,
          attempt_id: attempt.attempt_id, user_id: state.userId,
          refund_confirmed: true, created_at: new Date().toISOString()
        });
        if (!saved.saved && !saved.idempotent) throw new Error("Le journal de remboursement n’a pas été conservé.");
        cancellation = await db.get("payment_cancellations", cancellationId);
        state.paymentCancellation = cancellation;
      }
      const operation = await db.get("pending_operations", cancellation.operation_id);
      if (!operation) throw new Error("L’opération durable du journal est introuvable.");
      if (retry || ["needs_intervention", "conflict", "retry"].includes(String(operation.state || ""))) {
        await db.updateOperation(operation.operation_id, {
          state: "pending", next_attempt_at: new Date().toISOString(),
          claimed_by: "", lease_until: "", last_error: ""
        });
      }
      const endpoint = validateSaleSyncEndpoint();
      const sync = window.LugdurumSyncV3.create({
        baseUrl: endpoint.origin, storage: db,
        getAccessToken: () => window.LugdurumV3Auth.getAccessToken()
      });
      await sync.syncOnce({
        limit: 1, operationIds: [cancellation.operation_id],
        operationTypes: ["payment.cancel"]
      });
      cancellation = await db.get("payment_cancellations", cancellation.cancellation_id);
      state.paymentCancellation = cancellation;
      if (cancellation?.state === "confirmed") {
        state.paymentAttempt = null;
        state.paymentCancellation = null;
        state.items = [];
        ["#v3MixedCash", "#v3MixedCheque", "#v3MixedCard"].forEach((selector) => {
          const input = qs(selector);
          if (input) input.value = "";
        });
        const refundInput = qs("#v3SumupRefundConfirmed");
        if (refundInput) refundInput.checked = false;
        const mixedSumup = qs("#v3MixedSumup");
        if (mixedSumup) mixedSumup.checked = false;
        const paymentMode = qs("#v3QuickSalePayment");
        if (paymentMode) paymentMode.value = "ESP";
        setSumupStatus("Le refus SumUp est rapproché; le remboursement espèces/chèque et l’annulation sont journalisés.");
        setStatus("Paiement mixte annulé après remboursement confirmé · journal reçu par le Worker.");
      } else {
        const operationAfter = await db.get("pending_operations", cancellation.operation_id);
        const error = String(operationAfter?.last_error || "worker_unavailable");
        setSumupStatus("Le remboursement est conservé dans IndexedDB. La confirmation Worker reste à reprendre (" + error + ").", true);
      }
    } catch (error) {
      setSumupStatus("Le journal de remboursement reste local et récupérable : " + String(error.message || error), true);
    } finally {
      state.paymentRequestBusy = false;
      renderCart();
    }
  };

  const restorePendingSumupAttempt = async () => {
    if (!state.data || !state.userId) return;
    const db = storage();
    if (!db?.getAll || !db?.updatePaymentAttempt) return;
    const day = state.data.journee || {};
    const stock = state.data.stockMission || {};
    const dayId = String(day.journee_id || "");
    const missionId = String(day.mission_id || "");
    const stockId = String(stock.mission_id || day.stock_mission_id || "");
    if (!dayId || !missionId || !stockId) return;
    const rows = await db.getAll("payment_attempts").catch(() => []);
    const cancellationRows = await db.getAll("payment_cancellations").catch(() => []);
    const matchingCancellations = cancellationRows.filter((row) => row.user_id === state.userId &&
      row.journee_id === dayId && row.mission_id === missionId && row.stock_mission_id === stockId &&
      row.state !== "confirmed");
    const matching = rows.filter((row) => row.user_id === state.userId && row.journee_id === dayId &&
      row.mission_id === missionId && row.stock_mission_id === stockId &&
      (["pending", "verified"].includes(String(row.state || "")) ||
       (row.state === "rejected" && row.payment_mode === "MIXTE" && row.cancellation_state !== "confirmed")))
      .sort((a, b) => Date.parse(b.created_at || "") - Date.parse(a.created_at || ""));
    let attempt = null;
    for (const row of matching) {
      const deadline = Date.parse(row.expires_at || "") ||
        (Date.parse(row.created_at || "") + 30 * 60 * 1000);
      if (row.state === "verified" || (row.state === "rejected" && row.payment_mode === "MIXTE") || deadline > Date.now()) {
        attempt = row;
        break;
      }
      await db.updatePaymentAttempt(row.attempt_id, {
        state: "rejected",
        server_state: "expired",
        verification_error: "payment_attempt_expired"
      }).catch(() => {});
    }
    if (!attempt) return;
    const draft = attempt.sale_draft;
    if (!draft || !Array.isArray(draft.cart_items) || !draft.transaction ||
        draft.transaction.transaction_id !== attempt.transaction_id) {
      setSumupStatus("Tentative retrouvée, mais son panier est incomplet. Aucune vente n’est enregistrée.", true);
      return;
    }
    state.paymentAttempt = attempt;
    state.paymentCancellation = matchingCancellations.find((row) => row.attempt_id === attempt.attempt_id) || null;
    state.items = JSON.parse(JSON.stringify(draft.cart_items));
    const discount = qs("#v3SaleDiscount");
    if (discount) discount.value = formatPriceInput(Number(draft.discount_cents || 0));
    const paymentMode = qs("#v3QuickSalePayment");
    const mixed = String(draft.transaction.mode_paiement || "").toUpperCase() === "MIXTE";
    if (paymentMode) paymentMode.value = mixed ? "MIXTE" : "SUMUP";
    const mixedSumup = qs("#v3MixedSumup");
    if (mixedSumup) mixedSumup.checked = mixed && String(draft.transaction.paiement_provider || "").toUpperCase() === "SUMUP";
    if (mixed) {
      const cash = qs("#v3MixedCash");
      const cheque = qs("#v3MixedCheque");
      const card = qs("#v3MixedCard");
      if (cash) cash.value = formatPriceInput(toCents(draft.transaction.montant_esp || 0));
      if (cheque) cheque.value = formatPriceInput(toCents(draft.transaction.montant_chq || 0));
      if (card) card.value = formatPriceInput(toCents(draft.transaction.montant_cb || 0));
    }
    renderCart();
    setSumupStatus(attempt.state === "verified"
      ? "Tentative vérifiée récupérée depuis IndexedDB. Enregistre la vente pour terminer."
      : attempt.state === "rejected"
        ? "Tentative refusée récupérée depuis IndexedDB. Reprends le journal de remboursement."
        : attempt.server_registered
          ? "Tentative SumUp récupérée depuis IndexedDB. Simule le retour pour reprendre la vérification."
          : "Tentative SumUp récupérée depuis IndexedDB. Reprends son enregistrement Worker.");
  };

  const saveSaleLocally = async () => {
    if (state.busy) return;
    state.busy = true;
    renderCart();
    try {
      const db = storage();
      if (!db?.persistSaleBundle || !db?.getAll) throw new Error("IndexedDB V3 indisponible.");
      let bundle;
      const currentPayment = getPaymentDetails(getDiscountDetails(cartTotalCents()).netCents);
      if (currentPayment.provider === "SUMUP") {
        const attempt = state.paymentAttempt;
        if (!attempt || attempt.state !== "verified" || !attempt.sale_draft) {
          throw new Error("La tentative SumUp doit être vérifiée avant l’enregistrement de la vente.");
        }
        bundle = JSON.parse(JSON.stringify(attempt.sale_draft));
        bundle.payment_attempt_id = attempt.attempt_id;
      } else {
        bundle = createSaleBundle();
      }
      const result = await db.persistSaleBundle(bundle);
      if (!result.saved && !result.idempotent) throw new Error("La vente n’a pas été conservée.");
      state.items = [];
      const wasSumup = bundle.transaction.paiement_provider === "SUMUP";
      state.paymentAttempt = null;
      if (wasSumup && qs("#v3QuickSalePayment")) qs("#v3QuickSalePayment").value = "ESP";
      const discountInput = qs("#v3SaleDiscount");
      if (discountInput) discountInput.value = "0";
      ["#v3MixedCash", "#v3MixedCheque", "#v3MixedCard"].forEach((selector) => {
        const input = qs(selector);
        if (input) input.value = "";
      });
      const externalConfirmation = qs("#v3ExternalPaymentConfirmed");
      if (externalConfirmation) externalConfirmation.checked = false;
      const mixedSumup = qs("#v3MixedSumup");
      if (mixedSumup) mixedSumup.checked = false;
      state.paymentCancellation = null;
      renderCart();
      await refreshPendingSaleCount();
      setStatus(`Vente enregistrée sur cet appareil · ${formatCurrency(toCents(bundle.transaction.total_catalogue_ttc))} · en attente de synchronisation.`);
      if (SYNC_ENABLED) void syncPendingSales({ operationIds: [bundle.operation.operation_id] });
    } catch (error) {
      setStatus(`Vente non enregistrée : ${error.message}`, true);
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
      state.draftBox = [];
      state.paymentAttempt = null;
      state.paymentCancellation = null;
      state.paymentRequestBusy = false;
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
    if (SYNC_ENABLED) void syncPendingSales();
  };

  if (!PREVIEW_ENABLED) {
    document.body.classList.add("v3QuickSaleLocalOnly");
    const app = qs("#v3QuickSaleApp");
    if (app) app.hidden = false;
    const error = qs("#v3LocalOnlyError");
    if (error) error.hidden = false;
  } else {
    setSaleSyncStatus(SYNC_ENABLED
      ? "La synchronisation V3 est activée pour cet essai local."
      : "La synchronisation n’est pas activée dans cette vue.");
    window.addEventListener("lugdurum-v3-auth-change", (event) => { void handleAuthChange(event.detail || {}); });
    qs("#v3SaleRefresh")?.addEventListener("click", () => { void loadAndRender(); });
    qs("#v3QuickSalePayment")?.addEventListener("change", () => renderCart());
    qs("#v3SumupStart")?.addEventListener("click", () => { void startSumupAttempt(); });
    qs("#v3SumupReturn")?.addEventListener("click", () => { void resumeSumupAttempt(); });
    qs("#v3SumupCancel")?.addEventListener("click", () => { void cancelMixedSumupAfterRefund(false); });
    qs("#v3SumupCancelRetry")?.addEventListener("click", () => { void cancelMixedSumupAfterRefund(true); });
    qs("#v3SaleDiscount")?.addEventListener("input", () => renderCart());
    document.querySelectorAll("[data-v3-payment-input]").forEach((input) =>
      input.addEventListener("input", () => renderCart()));
    qs("#v3SaleLogout")?.addEventListener("click", () => window.LugdurumV3Auth?.logout?.());
    qs("#v3SaveSale")?.addEventListener("click", () => { void saveSaleLocally(); });
    qs("#v3SaleSyncButton")?.addEventListener("click", () => { void syncPendingSales(); });
    qs("#v3SaleSyncRetry")?.addEventListener("click", () => { void syncPendingSales({ retryWriteDisabled: true }); });
    window.addEventListener("online", () => { if (SYNC_ENABLED) void syncPendingSales(); });
    qs("#v3ProductGrid")?.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-add-sku]");
      if (button && !button.disabled) addProduct(button.dataset.addSku);
    });
    qs("#v3CartLines")?.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-quantity][data-item-key]");
      if (button) updateQuantity(button.dataset.itemKey, Number(button.dataset.quantity));
    });
    qs("#v3CartLines")?.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-gift-sku]");
      if (button) offerOneBottle(button.dataset.giftSku);
    });
    qs("#v3ProductGrid")?.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-add-box-sku]");
      if (button) addBoxProduct(button.dataset.addBoxSku);
    });
    qs("#v3BoxDraft")?.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-remove-box-index]");
      if (!button) return;
      state.draftBox.splice(Number(button.dataset.removeBoxIndex), 1);
      renderCart();
    });
    qs("#v3AddBox")?.addEventListener("click", addBoxToCart);
    document.querySelectorAll("[data-product-mode]").forEach((button) =>
      button.addEventListener("click", () => {
        state.productMode = button.dataset.productMode === "box" ? "box" : "unit";
        state.draftBox = [];
        renderCart();
      }));
    document.querySelectorAll("[data-box-size]").forEach((button) =>
      button.addEventListener("click", () => {
        const size = Number(button.dataset.boxSize);
        if (![3, 6].includes(size) || !findBoxOffer(size)) return;
        state.boxSize = size;
        state.draftBox = [];
        renderCart();
      }));
    qs("#v3CartLines")?.addEventListener("change", (event) => {
      const input = event.target?.closest?.("[data-unit-price-sku]");
      if (!input) return;
      const item = state.items.find((entry) => itemKey(entry) === input.dataset.unitPriceSku);
      if (!item || item.is_gift) return;
      const parsed = parsePaymentCents(input.value);
      if (!parsed.valid || parsed.cents <= 0) {
        setStatus("Le prix unitaire doit être supérieur à zéro et comporter au plus deux décimales.", true);
        renderCart();
        return;
      }
      item.unit_price_cents = parsed.cents;
      setStatus("");
      renderCart();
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
