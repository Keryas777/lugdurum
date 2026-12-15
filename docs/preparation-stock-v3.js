(() => {
  "use strict";
  const params = new URLSearchParams(location.search);
  const hosts = new Set(["localhost", "127.0.0.1"]);
  const config = window.LugdurumV3Config || {};
  const previewEnabled = (window.LugdurumV3PreprodHost === true || hosts.has(String(location.hostname || "").toLowerCase())) && params.get("backend") === "v3" &&
    config.environment === "development" && config.modules?.stockPreparation === "v3";
  const byId = (id) => document.getElementById(id);
  const auth = () => window.LugdurumV3Auth || null;
  const api = () => window.LugdurumAPI || null;
  const storageApi = () => window.LugdurumStorageV3 || null;
  const state = {
    storage: null, user: null, online: false, loading: false, saving: false,
    catalogue: [], missionsStock: [], days: [], events: [], movements: [],
    quantities: new Map(), selectedDays: new Set(), mode: "prepare"
  };
  const nodes = {
    authPanel: byId("v3AuthPanel"), localError: byId("v3StockPrepLocalError"),
    denied: byId("v3StockPrepDenied"), app: byId("v3StockPrepApp"),
    missionSelect: byId("v3StockMissionSelect"), missionName: byId("v3StockMissionName"),
    missionNameField: byId("v3StockMissionNameField"), missionSummary: byId("v3StockMissionSummary"),
    days: byId("v3StockDays"), products: byId("v3StockPrepProducts"),
    productsTitle: byId("v3StockPrepProductsTitle"), modeHelp: byId("v3StockPrepModeHelp"),
    quantityPanel: byId("v3StockPrepQuantitiesPanel"), note: byId("v3StockPrepNote"),
    source: byId("v3StockPrepSource"), status: byId("v3StockPrepStatus"),
    total: byId("v3StockPrepTotal"), total50: byId("v3StockPrepTotal50"), total20: byId("v3StockPrepTotal20"),
    saveDraft: byId("v3StockPrepSaveDraft"), validate: byId("v3StockPrepValidate"),
    carry: byId("v3StockPrepCarry"), restock: byId("v3StockPrepRestock"),
    logout: byId("v3StockPrepLogout"), deniedLogout: byId("v3StockPrepDeniedLogout"),
    refresh: byId("v3StockPrepRefresh")
  };
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const num = (value, fallback = 0) => {
    const parsed = Number(String(value ?? "").trim().replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const bool = (value, fallback = false) => {
    if (value === true || value === false) return value;
    const text = String(value ?? "").trim().toLowerCase();
    if (!text) return fallback;
    return ["true", "vrai", "oui", "yes", "1", "x", "actif"].includes(text);
  };
  const isoToday = () => new Date().toISOString();
  const newId = () => globalThis.crypto?.randomUUID?.() ||
    (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
  const status = (message, kind = "") => {
    nodes.status.textContent = message || "";
    nodes.status.className = "v3StockPrepStatus" + (kind ? " " + kind : "");
  };
  const userId = () => String(state.user?.user_id || state.user?.userId || "");
  const userRole = () => String(state.user?.role || "");
  const currentMissionId = () => String(nodes.missionSelect.value || "");
  const newMissionSelected = () => currentMissionId() === "__new__";
  const selectedMission = () => state.missionsStock.find((row) => String(row.mission_id) === currentMissionId()) || null;
  const statusToken = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const isClosed = (row) => ["cloture", "cloturee", "annule", "annulee"].includes(statusToken(row?.statut)) || Boolean(String(row?.closed_at || "").trim());
  const eventForDay = (day) => state.events.find((row) => String(row.mission_id || "") === String(day?.mission_id || "")) || null;
  const dayStockId = (day) => String(day?.stock_mission_id || day?.mission_stock_id || "").trim();
  const dateLabel = (value) => {
    const date = String(value || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Date inconnue";
    return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })
      .format(new Date(date + "T12:00:00"));
  };
  const getRevision = (row, label) => {
    const value = Number(row?._server_revision);
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Révision D1 absente ou invalide pour " + label + ".");
    return value;
  };
  const coreAliases = {
    catalogue: ["catalogue"],
    missionsStock: ["missionsStock", "missions_stock"],
    journees: ["journees", "journees_vente"],
    missions: ["missions", "missions_vente"],
    mouvementsStock: ["mouvementsStock", "mouvements_stock"]
  };
  const coreRows = (response, key) => {
    const value = (coreAliases[key] || [key]).map((name) => response?.[name]).find(Array.isArray);
    if (value) return value;
    for (const name of coreAliases[key] || [key]) {
      if (response?.[name]?.ok === false) throw new Error(response[name].error || "Lecture Worker refusée pour " + name + ".");
    }
    return [];
  };
  const fetchTable = async (key) => {
    const rows = [];
    let cursor = "";
    let hasMore = true;
    let pages = 0;
    while (hasMore) {
      if (++pages > 10000) throw new Error("Pagination V3 trop longue pour " + key + ".");
      const response = await api().getCoreDataV3([key], { cursor, limit: 500, includeRevisions: true });
      if (response?.ok !== true) throw new Error("Réponse Worker invalide pour " + key + ".");
      rows.push(...coreRows(response, key));
      if (rows.length > 5000) throw new Error("La table " + key + " dépasse la limite de cache V3.");
      const pagination = response.pagination?.[key] ||
        response.pagination?.[(coreAliases[key] || [key])[1]] || {};
      hasMore = pagination.has_more === true;
      cursor = hasMore ? String(pagination.next_cursor || "") : "";
      if (hasMore && !cursor) throw new Error("Curseur de pagination absent pour " + key + ".");
    }
    return rows;
  };
  const readCache = async () => {
    const stores = ["catalogue", "missions_stock", "journees_vente", "missions_vente", "mouvements_stock"];
    const values = await Promise.all(stores.map((store) => state.storage.getAll(store, { limit: 5000 })));
    const result = Object.fromEntries(stores.map((store, index) => [store, values[index]]));
    return {
      catalogue: result.catalogue, missionsStock: result.missions_stock,
      days: result.journees_vente, events: result.missions_vente, movements: result.mouvements_stock,
      hasRows: stores.some((store) => result[store].length > 0)
    };
  };
  const applyCache = (cache) => {
    state.catalogue = cache.catalogue || [];
    state.missionsStock = cache.missionsStock || [];
    state.days = cache.days || [];
    state.events = cache.events || [];
    state.movements = cache.movements || [];
  };
  const mergePendingRows = (remoteRows, localRows, keyField) => {
    const merged = new Map();
    (remoteRows || []).forEach((row) => {
      const key = String(row?.[keyField] || "").trim();
      if (key) merged.set(key, row);
    });
    (localRows || []).filter((row) => row?._v3_sync_state === "pending").forEach((row) => {
      const key = String(row?.[keyField] || "").trim();
      if (key) merged.set(key, row);
    });
    return [...merged.values()];
  };
  const readRemote = async () => {
    const definitions = [
      ["catalogue", "catalogue"], ["missionsStock", "missions_stock"],
      ["journees", "journees_vente"], ["missions", "missions_vente"],
      ["mouvementsStock", "mouvements_stock"]
    ];
    const values = await Promise.all(definitions.map(([key]) => fetchTable(key)));
    const rowsByStore = Object.fromEntries(definitions.map(([key, store], index) => [store, values[index]]));
    await state.storage.putEntities(rowsByStore, { preservePending: true });
    const cached = await readCache();
    return {
      catalogue: rowsByStore.catalogue,
      missionsStock: mergePendingRows(rowsByStore.missions_stock, cached.missionsStock, "mission_id"),
      days: mergePendingRows(rowsByStore.journees_vente, cached.days, "journee_id"),
      events: mergePendingRows(rowsByStore.missions_vente, cached.events, "mission_id"),
      movements: mergePendingRows(rowsByStore.mouvements_stock, cached.movements, "mouvement_stock_id")
    };
  };
  const getOpenMissions = () => state.missionsStock.filter((row) => !isClosed(row))
    .sort((a, b) => String(a.date_debut || "").localeCompare(String(b.date_debut || "")));
  const currentPendingOperation = async (missionId) => {
    const operations = await state.storage.getAll("pending_operations", { limit: 5000 });
    return operations.find((operation) => operation.type === "stock-preparation.save" &&
      String(operation.payload?.mission_stock?.mission_id || "") === missionId &&
      (operation.state === "pending" ||
       (operation.state === "needs_intervention" && operation.last_error === "business_write_disabled"))) || null;
  };
  const getLinkedDays = (missionId) => state.days.filter((day) => dayStockId(day) === missionId && !isClosed(day));
  const resetSelection = () => {
    state.selectedDays = new Set();
    if (newMissionSelected()) {
      const routeEventId = String(params.get("event_mission_id") || "").trim();
      const routeDay = String(params.get("journee_id") || "");
      if (routeEventId) {
        state.days
          .filter((day) => String(day.mission_id || "") === routeEventId && !dayStockId(day) && !isClosed(day))
          .forEach((day) => state.selectedDays.add(String(day.journee_id)));
      } else if (routeDay && state.days.some((day) => String(day.journee_id) === routeDay && !dayStockId(day) && !isClosed(day))) {
        state.selectedDays.add(routeDay);
      }
    } else {
      getLinkedDays(currentMissionId()).forEach((day) => state.selectedDays.add(String(day.journee_id)));
      const routeDay = String(params.get("journee_id") || "");
      const routeStock = String(params.get("stock_mission_id") || params.get("mission_stock_id") || "");
      const row = state.days.find((day) => String(day.journee_id) === routeDay);
      if (row && !isClosed(row) && (!dayStockId(row) || dayStockId(row) === currentMissionId()) &&
          (!routeStock || routeStock === currentMissionId())) state.selectedDays.add(routeDay);
    }
    renderDays();
  };
  const renderMissions = (preferredId = "") => {
    const current = preferredId || currentMissionId();
    const options = ['<option value="__new__">Créer une nouvelle mission de stock</option>'];
    getOpenMissions().forEach((row) => {
      const label = (row.nom || row.mission_id) + " · " + (dateLabel(row.date_debut) || "");
      options.push('<option value="' + esc(row.mission_id) + '">' + esc(label) + '</option>');
    });
    nodes.missionSelect.innerHTML = options.join("");
    const preferred = getOpenMissions().some((row) => String(row.mission_id) === current) ? current : "";
    nodes.missionSelect.value = preferred || "__new__";
    nodes.missionNameField.hidden = !newMissionSelected();
    renderMissionSummary();
  };
  const renderMissionSummary = () => {
    const mission = selectedMission();
    if (!mission) {
      nodes.missionNameField.hidden = false;
      nodes.missionSummary.textContent = "Une mission de stock pourra couvrir les journées sélectionnées, y compris celles de plusieurs évènements.";
      return;
    }
    nodes.missionNameField.hidden = true;
    const linked = getLinkedDays(mission.mission_id).length;
    const total = Number(mission.total_bouteilles_preparees) || 0;
    nodes.missionSummary.textContent = (mission.nom || mission.mission_id) + " · " + linked + " journée(s) liée(s) · " +
      total + " bouteille(s) initialement préparée(s)" + (mission._v3_sync_state === "pending" ? " · opération locale en attente" : "");
  };
  const renderDays = () => {
    const missionId = newMissionSelected() ? "" : currentMissionId();
    const candidates = state.days.filter((day) => !isClosed(day))
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    if (!candidates.length) {
      nodes.days.innerHTML = '<p class="v3SaleMuted">Aucune journée ouverte disponible.</p>';
      return;
    }
    nodes.days.innerHTML = candidates.map((day) => {
      const id = String(day.journee_id || "");
      const linked = dayStockId(day);
      const unavailable = Boolean(linked && linked !== missionId);
      const lockedPending = day._v3_sync_state === "pending" && day._v3_operation_id;
      const checked = state.selectedDays.has(id) || lockedPending;
      const event = eventForDay(day);
      const eventLabel = event ? String(event.nom || event.mission_id) : "Évènement d’origine " + String(day.mission_id || "inconnu");
      const city = event?.ville ? " · " + event.ville : "";
      const statusLabel = day.statut ? " · " + String(day.statut) : "";
      return '<label class="v3StockDayOption' + ((unavailable || lockedPending) ? " isUnavailable" : "") + '">' +
        '<input type="checkbox" data-v3-stock-day="' + esc(id) + '"' +
        (checked ? " checked" : "") + ((unavailable || lockedPending) ? " disabled" : "") + ' />' +
        '<span><strong>' + esc(dateLabel(day.date)) + '</strong><small>' + esc(eventLabel + city + statusLabel) + '</small></span></label>';
    }).join("");
    nodes.days.querySelectorAll("[data-v3-stock-day]").forEach((input) => {
      input.addEventListener("change", () => {
        const id = String(input.dataset.v3StockDay || "");
        if (input.checked) state.selectedDays.add(id); else state.selectedDays.delete(id);
        renderMissionSummary();
      });
    });
  };
  const getProducts = () => state.catalogue.map((row, index) => ({ ...row, _index: index }))
    .filter((row) => bool(row.actif, false) && bool(row.visible_webapp, true) &&
      [20, 50].includes(num(row.format_cl)) && (bool(row.vendable_seul, false) || bool(row.composable_coffret, false)))
    .sort((a, b) => num(a.ordre_affichage, 1000 + a._index) - num(b.ordre_affichage, 1000 + b._index) ||
      String(a.parfum_code || "").localeCompare(String(b.parfum_code || "")) || num(b.format_cl) - num(a.format_cl));
  const missionMovements = (missionId, types = ["PREPARATION"]) => state.movements.filter((row) =>
    String(row.stock_mission_id || row.mission_id || "") === missionId &&
    types.includes(String(row.type_mouvement || "").toUpperCase()));
  const hydratePreparation = () => {
    state.quantities = new Map();
    if (state.mode !== "prepare" || newMissionSelected()) return;
    missionMovements(currentMissionId()).filter((row) => !["annule", "annulee"].includes(statusToken(row.statut)))
      .forEach((row) => state.quantities.set(String(row.sku_id), Math.max(0, Math.floor(num(row.quantite)))));
  };
  const renderProducts = () => {
    const products = getProducts();
    if (state.mode === "carry") {
      nodes.quantityPanel.hidden = true;
      return;
    }
    nodes.quantityPanel.hidden = false;
    nodes.productsTitle.textContent = state.mode === "restock" ? "Quantités à réapprovisionner" : "Quantités à emporter";
    if (!products.length) {
      nodes.products.innerHTML = '<p class="v3SaleMuted">Le catalogue actif ne contient aucun produit 20 cL ou 50 cL.</p>';
      updateTotals();
      return;
    }
    nodes.products.innerHTML = products.map((product) => {
      const sku = String(product.sku_id || "");
      const quantity = Math.max(0, Math.floor(num(state.quantities.get(sku))));
      return '<label class="v3StockPrepProduct"><span><strong>' + esc(product.parfum_nom || product.parfum_code || sku) +
        '</strong><small>' + esc(product.parfum_code || "") + ' · ' + esc(product.format_cl) + ' cL · SKU ' + esc(sku) +
        '</small></span><input type="number" min="0" max="100000" step="1" inputmode="numeric" data-v3-stock-qty="' +
        esc(sku) + '" value="' + (quantity > 0 ? String(quantity) : "") + '" placeholder="0" /></label>';
    }).join("");
    nodes.products.querySelectorAll("[data-v3-stock-qty]").forEach((input) => {
      input.addEventListener("input", () => {
        const quantity = Math.max(0, Math.min(100000, Math.floor(num(input.value))));
        const sku = String(input.dataset.v3StockQty || "");
        if (quantity > 0) state.quantities.set(sku, quantity); else state.quantities.delete(sku);
        updateTotals();
      });
    });
    updateTotals();
  };
  const updateTotals = () => {
    const products = getProducts();
    let total = 0, total50 = 0, total20 = 0;
    products.forEach((product) => {
      const quantity = Math.max(0, Math.floor(num(state.quantities.get(String(product.sku_id)))));
      total += quantity;
      if (num(product.format_cl) === 50) total50 += quantity;
      if (num(product.format_cl) === 20) total20 += quantity;
    });
    nodes.total.textContent = String(total);
    nodes.total50.textContent = String(total50);
    nodes.total20.textContent = String(total20);
  };
  const renderModes = () => {
    const mission = selectedMission();
    const started = statusToken(mission?.statut) === "en_cours" ||
      (mission && getLinkedDays(mission.mission_id).some((day) => statusToken(day.statut) === "en_cours"));
    const prepared = Boolean(mission) &&
      (bool(mission.stock_prepare, false) || ["pret", "en_cours"].includes(statusToken(mission.statut)));
    nodes.modeHelp.textContent = state.mode === "prepare"
      ? "La préparation initiale peut être corrigée avant le démarrage. Après le démarrage, utilise Réapprovisionner."
      : state.mode === "carry"
        ? "Les journées choisies rejoignent la mission existante; aucun mouvement de stock supplémentaire n’est créé."
        : "Choisis une seule journée ouverte pour rattacher le réapprovisionnement au bon jour.";
    nodes.saveDraft.hidden = state.mode !== "prepare";
    nodes.validate.hidden = state.mode !== "prepare";
    nodes.carry.hidden = state.mode !== "carry";
    nodes.restock.hidden = state.mode !== "restock";
    nodes.saveDraft.disabled = state.saving || started;
    nodes.validate.disabled = state.saving || started;
    nodes.carry.disabled = state.saving || !mission;
    nodes.restock.disabled = state.saving || !prepared;
    renderProducts();
  };
  const renderMissionState = () => {
    const mission = selectedMission();
    const isNew = !mission;
    nodes.missionNameField.hidden = !isNew;
    const active = statusToken(mission?.statut) === "en_cours" ||
      (mission && getLinkedDays(mission.mission_id).some((day) => statusToken(day.statut) === "en_cours"));
    const prepared = bool(mission?.stock_prepare, false) || ["pret", "en_cours"].includes(statusToken(mission?.statut));
    document.querySelectorAll("[data-v3-stock-mode='prepare']").forEach((button) => {
      button.disabled = active;
      button.title = active ? "La préparation initiale ne peut plus être modifiée après le démarrage." : "";
    });
    document.querySelectorAll("[data-v3-stock-mode='restock']").forEach((button) => {
      button.disabled = !prepared || isNew;
      button.title = (!prepared || isNew) ? "Valide d’abord la préparation initiale." : "";
    });
    document.querySelectorAll("[data-v3-stock-mode='carry']").forEach((button) => {
      button.disabled = isNew;
      button.title = isNew ? "Choisis une mission existante pour conserver son stock." : "";
    });
    renderMissionSummary();
    renderDays();
    renderModes();
  };
  const render = () => {
    renderMissionSummary();
    renderDays();
    renderModes();
    renderMissionState();
  };
  const allRowsForMission = (missionId) => state.days.filter((day) => dayStockId(day) === missionId);
  const minDate = (values) => values.map((value) => String(value || "").slice(0, 10))
    .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)).sort()[0] || "";
  const maxDate = (values) => values.map((value) => String(value || "").slice(0, 10))
    .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)).sort().at(-1) || "";
  const mergeRows = (rows, updates, key) => {
    const map = new Map(rows.map((row) => [String(row[key]), row]));
    updates.forEach((row) => map.set(String(row[key]), row));
    return [...map.values()];
  };
  const makeMissionRow = (missionId, existing, dayRows, action, totals, now) => {
    const allLinked = new Map(allRowsForMission(missionId).map((day) => [String(day.journee_id), day]));
    dayRows.forEach((day) => allLinked.set(String(day.journee_id), day));
    const dates = [...allLinked.values()].map((day) => day.date);
    const prepared = action === "validate" || (existing && bool(existing.stock_prepare, false));
    const statusValue = action === "validate"
      ? (statusToken(existing?.statut) === "en_cours" ? existing.statut : "pret")
      : action === "draft"
        ? (existing?.statut || "stock_a_preparer")
        : (existing?.statut || "pret");
    const restock = action === "restock";
    return {
      ...(existing || {}),
      mission_id: missionId,
      nom: isNewMissionName(missionId, existing),
      date_debut: minDate([existing?.date_debut, ...dates]) || String(existing?.date_debut || ""),
      date_fin: maxDate([existing?.date_fin, ...dates]) || String(existing?.date_fin || ""),
      statut: statusValue,
      stock_prepare: prepared,
      responsable_user_id: String(existing?.responsable_user_id || userId()),
      journees_count: allLinked.size,
      total_bouteilles_preparees: restock
        ? (Number(existing?.total_bouteilles_preparees) || 0) + totals.total
        : action === "carry" ? (Number(existing?.total_bouteilles_preparees) || 0) : totals.total,
      total_50cl_prepare: restock
        ? (Number(existing?.total_50cl_prepare) || 0) + totals.total50
        : action === "carry" ? (Number(existing?.total_50cl_prepare) || 0) : totals.total50,
      total_20cl_prepare: restock
        ? (Number(existing?.total_20cl_prepare) || 0) + totals.total20
        : action === "carry" ? (Number(existing?.total_20cl_prepare) || 0) : totals.total20,
      parfums_prepare_count: action === "carry"
        ? (Number(existing?.parfums_prepare_count) || 0)
        : Math.max(Number(existing?.parfums_prepare_count) || 0, totals.flavours),
      note: String(nodes.note.value || "").trim() || String(existing?.note || ""),
      source: existing?.source || "WEBAPP_V3",
      updated_at: now,
      created_at: existing?.created_at || now,
      _server_revision: existing ? getRevision(existing, "mission stock") : 0
    };
  };
  const isNewMissionName = (missionId, existing) => {
    if (existing) return String(existing.nom || missionId);
    const entered = String(nodes.missionName.value || "").trim();
    return entered || "Stock partagé Lugdurum";
  };
  const setButtonsBusy = (busy) => {
    state.saving = busy;
    [nodes.saveDraft, nodes.validate, nodes.carry, nodes.restock, nodes.refresh].filter(Boolean)
      .forEach((button) => { button.disabled = busy; });
  };
  const selectSelectedDayRows = (missionId) => {
    const ids = [...state.selectedDays];
    const rows = ids.map((id) => state.days.find((day) => String(day.journee_id) === id)).filter(Boolean);
    if (!rows.length) throw new Error("Sélectionne au moins une journée ouverte.");
    if (rows.some((day) => isClosed(day) || (dayStockId(day) && dayStockId(day) !== missionId))) {
      throw new Error("Une journée sélectionnée est clôturée ou déjà associée à une autre mission.");
    }
    rows.forEach((day) => getRevision(day, "journée " + day.journee_id));
    return rows;
  };
  const computeTotals = () => {
    const products = getProducts();
    let total = 0, total50 = 0, total20 = 0;
    const flavours = new Set();
    products.forEach((product) => {
      const quantity = Math.max(0, Math.floor(num(state.quantities.get(String(product.sku_id)))));
      if (!quantity) return;
      total += quantity;
      flavours.add(String(product.parfum_code || ""));
      if (num(product.format_cl) === 50) total50 += quantity;
      if (num(product.format_cl) === 20) total20 += quantity;
    });
    return { total, total50, total20, flavours: flavours.size };
  };
  const movementBase = (missionId, dayId, product, quantity, type, movementId, existing, now, movementStatus) => ({
    mouvement_stock_id: movementId,
    date_heure: existing?.date_heure || now,
    mission_id: missionId,
    stock_mission_id: missionId,
    journee_id: dayId,
    type_mouvement: type,
    sens: "ENTREE",
    sku_id: String(product.sku_id),
    parfum_code: String(product.parfum_code || ""),
    parfum_nom: String(product.parfum_nom || product.parfum_code || ""),
    format_cl: num(product.format_cl),
    quantite: quantity,
    source: type === "PREPARATION" ? "PREPARATION_STOCK" : "REAPPROVISIONNEMENT_STOCK",
    statut: movementStatus,
    note: String(nodes.note.value || "").trim(),
    user_id: userId(),
    created_at: existing?.created_at || now,
    updated_at: now,
    _server_revision: existing ? getRevision(existing, "mouvement " + movementId) : 0
  });
  const currentOperationId = async (missionId) => {
    const pending = await currentPendingOperation(missionId);
    return pending?.operation_id || ("stock-prep:" + missionId + ":" + newId());
  };
  const buildMovementRows = (missionId, dayId, action, now, operationId) => {
    const existingPreparation = missionMovements(missionId, ["PREPARATION"]);
    const activeBySku = new Map();
    const cancelledBySku = new Map();
    existingPreparation.forEach((row) => {
      const sku = String(row.sku_id || "");
      if (!sku) return;
      if (["annule", "annulee"].includes(statusToken(row.statut))) {
        if (!cancelledBySku.has(sku)) cancelledBySku.set(sku, row);
      } else if (!activeBySku.has(sku)) {
        activeBySku.set(sku, row);
      }
    });
    cancelledBySku.forEach((row, sku) => {
      if (!activeBySku.has(sku)) activeBySku.set(sku, row);
    });
    const result = [];
    if (action === "carry") {
      return state.movements.filter((row) => String(row.stock_mission_id || row.mission_id || "") === missionId &&
        row._v3_sync_state === "pending" && row._v3_operation_id === operationId);
    }
    getProducts().forEach((product) => {
      const quantity = Math.max(0, Math.floor(num(state.quantities.get(String(product.sku_id)))));
      if (!quantity) return;
      if (action === "restock") {
        result.push(movementBase(missionId, dayId, product, quantity, "REAPPROVISIONNEMENT",
          "MVT_" + missionId + "_" + product.sku_id + "_REAPPRO_" + newId(), null, now, "valide"));
        return;
      }
      const existing = activeBySku.get(String(product.sku_id));
      const movementId = existing?.mouvement_stock_id || ("MVT_" + missionId + "_" + product.sku_id + "_PREPARATION");
      result.push(movementBase(missionId, dayId, product, quantity, "PREPARATION", movementId, existing, now,
        action === "validate" ? "valide" : "brouillon"));
    });
    if (action === "draft" || action === "validate") {
      const selectedSkus = new Set(getProducts().filter((product) => num(state.quantities.get(String(product.sku_id))) > 0)
        .map((product) => String(product.sku_id)));
      const activeIdBySku = new Map();
      existingPreparation.filter((row) => !["annule", "annulee"].includes(statusToken(row.statut)))
        .forEach((row) => {
          const sku = String(row.sku_id || "");
          if (sku && !activeIdBySku.has(sku)) activeIdBySku.set(sku, String(row.mouvement_stock_id));
        });
      const pendingById = new Set(result.map((row) => row.mouvement_stock_id));
      existingPreparation.filter((row) => !["annule", "annulee"].includes(statusToken(row.statut)) &&
        (!selectedSkus.has(String(row.sku_id)) ||
          activeIdBySku.get(String(row.sku_id)) !== String(row.mouvement_stock_id)))
        .forEach((row) => {
          if (pendingById.has(row.mouvement_stock_id)) return;
          result.push({ ...row, quantite: 0, statut: "annule", note: String(nodes.note.value || row.note || ""),
            updated_at: now, _server_revision: getRevision(row, "mouvement " + row.mouvement_stock_id) });
        });
      const pendingMoves = state.movements.filter((row) => row._v3_sync_state === "pending" &&
        row._v3_operation_id === operationId && String(row.stock_mission_id || row.mission_id || "") === missionId);
      pendingMoves.forEach((row) => {
        if (!pendingById.has(String(row.mouvement_stock_id))) result.push(row);
      });
    }
    return result;
  };
  const saveBundle = async (action) => {
    if (state.saving) return;
    setButtonsBusy(true);
    status(action === "carry" ? "Association des journées dans IndexedDB…" :
      action === "restock" ? "Enregistrement du réapprovisionnement dans IndexedDB…" : "Enregistrement dans IndexedDB…");
    try {
      const existing = selectedMission();
      const isNew = !existing;
      if (isNew && action !== "draft" && action !== "validate") throw new Error("Crée d’abord la mission et sa préparation initiale.");
      if (existing && isClosed(existing)) throw new Error("Cette mission de stock est clôturée ou annulée.");
      const missionStarted = Boolean(existing) &&
        (statusToken(existing.statut) === "en_cours" ||
          allRowsForMission(String(existing.mission_id)).some((day) => statusToken(day.statut) === "en_cours"));
      if ((action === "draft" || action === "validate") && missionStarted) {
        throw new Error("La préparation initiale ne peut plus être modifiée après le démarrage; utilise Réapprovisionner.");
      }
      const missionId = existing ? String(existing.mission_id) : ("STK_V3_" + newId());
      const dayRows = selectSelectedDayRows(missionId);
      if (action === "carry" && isNew) throw new Error("Choisis une mission existante pour conserver le stock.");
      if (action === "restock" && dayRows.length !== 1) {
        throw new Error("Choisis une seule journée pour rattacher le réapprovisionnement au bon jour.");
      }
      if (action === "restock" && (!existing || !(bool(existing.stock_prepare, false) || ["pret", "en_cours"].includes(statusToken(existing.statut))))) {
        throw new Error("Valide la préparation initiale avant le réapprovisionnement.");
      }
      const totals = computeTotals();
      if ((action === "draft" || action === "validate" || action === "restock") && totals.total <= 0) {
        throw new Error("Indique une quantité positive avant d’enregistrer.");
      }
      const pending = await currentPendingOperation(missionId);
      const operationId = pending?.operation_id || ("stock-prep:" + missionId + ":" + newId());
      const now = isoToday();
      const missionRow = makeMissionRow(missionId, existing, dayRows, action, totals, now);
      const finalDayRows = dayRows.map((day) => ({
        ...day, stock_mission_id: missionId,
        statut: action === "validate"
          ? (statusToken(day.statut) === "en_cours" ? day.statut : "pret")
          : String(day.statut || "prevu"),
        updated_at: now,
        _server_revision: getRevision(day, "journée " + day.journee_id)
      }));
      const targetDay = action === "restock"
        ? dayRows[0]
        : [...dayRows].sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")))[0];
      const movementRows = buildMovementRows(missionId, String(targetDay?.journee_id || ""), action, now, operationId);
      const expected = {
        mission_stock: existing ? getRevision(existing, "mission stock") : 0,
        days: Object.fromEntries(finalDayRows.map((day) => [day.journee_id, getRevision(day, "journée " + day.journee_id)])),
        movements: Object.fromEntries(movementRows.map((row) => [row.mouvement_stock_id, getRevision(row, "mouvement " + row.mouvement_stock_id)]))
      };
      const bundle = {
        mission_stock: { ...missionRow, _server_revision: expected.mission_stock },
        journees: finalDayRows,
        mouvements: movementRows,
        expected_revisions: expected
      };
      const operation = {
        operation_id: operationId,
        type: "stock-preparation.save",
        user_id: userId(),
        state: "pending",
        payload: bundle
      };
      const saved = await state.storage.persistStockPreparationBundle(bundle, operation);
      if (saved.saved) {
        const cache = await readCache();
        applyCache(cache);
        if (state.mode === "prepare") hydratePreparation();
        renderMissions(missionId);
        renderMissionState();
        const operationCount = (await state.storage.getAll("pending_operations", { limit: 5000 })).filter((row) =>
          row.type === "stock-preparation.save" && row.state !== "confirmed").length;
        status((saved.coalesced ? "Modification locale regroupée" : "Modification locale enregistrée") +
          " · " + operationCount + " opération(s) en attente. D1 n’a pas confirmé cette écriture.", "isSuccess");
      } else {
        status("Cette opération est déjà enregistrée localement; D1 n’a pas confirmé la préparation.", "isSuccess");
      }
      state.quantities = new Map();
      if (state.mode === "prepare") hydratePreparation(); else renderProducts();
      renderMissionState();
    } catch (error) {
      status(error?.name === "ConflictError" ? "Conflit de révision locale : actualise les données avant de réessayer. " + error.message : error.message, "isError");
    } finally {
      setButtonsBusy(false);
      renderMissionState();
    }
  };
  const loadData = async () => {
    if (state.loading) return;
    const current = auth()?.getSession?.();
    state.user = current?.user || null;
    if (!current || userRole() !== "admin") {
      nodes.app.hidden = true;
      nodes.denied.hidden = Boolean(current) ? false : true;
      if (!current) nodes.authPanel.hidden = false;
      return;
    }
    nodes.denied.hidden = true;
    nodes.app.hidden = true;
    state.loading = true;
    status("");
    try {
      const storage = storageApi();
      if (!storage?.create) throw new Error("IndexedDB V3 indisponible.");
      state.storage = storage.create();
      const cached = await readCache();
      if (cached.hasRows) applyCache(cached);
      try {
        const fresh = await readRemote();
        applyCache(fresh);
        state.online = true;
        nodes.source.textContent = "Worker/D1 lu · catalogue et journées actualisés · cache IndexedDB conservé.";
        window.registerLugdurumV3StockPreparationServiceWorker?.();
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) throw error;
        if (!cached.hasRows) throw error;
        applyCache(cached);
        state.online = false;
        nodes.source.textContent = "Worker indisponible · données IndexedDB du compte administrateur affichées.";
      }
      nodes.app.hidden = false;
      const routeMissionId = String(params.get("stock_mission_id") || params.get("mission_stock_id") || "");
      const routeDayId = String(params.get("journee_id") || "");
      const routeDay = state.days.find((day) => String(day.journee_id) === routeDayId);
      const suggestedMission = routeMissionId || dayStockId(routeDay);
      renderMissions(suggestedMission);
      resetSelection();
      hydratePreparation();
      renderMissionState();
      if (!state.catalogue.length) status("Le catalogue V3 ne contient aucun produit chargé.", "isError");
    } catch (error) {
      nodes.app.hidden = true;
      if (error?.status === 401 || error?.status === 403) {
        nodes.denied.hidden = false;
        status("Accès refusé par le Worker. Aucune donnée locale n’a été affichée.", "isError");
      } else {
        nodes.authPanel.hidden = false;
        status("Préparation V3 indisponible : " + String(error?.message || error), "isError");
      }
    } finally {
      state.loading = false;
    }
  };
  const setMode = (mode) => {
    state.mode = mode;
    const routeDayId = String(params.get("journee_id") || "");
    const routeDay = state.days.find((day) => String(day.journee_id) === routeDayId);
    if (mode === "carry") {
      // Carry links only newly chosen days; days already linked to this stock need no second association.
      state.selectedDays = new Set([...state.selectedDays].filter((id) => {
        const day = state.days.find((row) => String(row.journee_id) === id);
        return day && !isClosed(day) && !dayStockId(day);
      }));
    } else if (mode === "restock") {
      const validRouteDay = routeDay && !isClosed(routeDay) &&
        (!dayStockId(routeDay) || dayStockId(routeDay) === currentMissionId());
      if (validRouteDay) state.selectedDays = new Set([routeDayId]);
      else if (state.selectedDays.size !== 1) state.selectedDays.clear();
    }
    if (mode === "prepare") hydratePreparation(); else state.quantities = new Map();
    document.querySelectorAll("[data-v3-stock-mode]").forEach((button) =>
      button.classList.toggle("isActive", button.dataset.v3StockMode === mode));
    renderMissionState();
  };
  const logout = async () => {
    await auth()?.logout?.();
    state.user = null;
    nodes.app.hidden = true;
    nodes.denied.hidden = true;
    nodes.authPanel.hidden = false;
    status("");
  };
  if (!previewEnabled) {
    nodes.authPanel.hidden = true;
    nodes.localError.hidden = false;
    return;
  }
  nodes.missionSelect.addEventListener("change", () => {
    state.selectedDays.clear();
    state.quantities.clear();
    renderMissionState();
    resetSelection();
    hydratePreparation();
    renderProducts();
  });
  document.querySelectorAll("[data-v3-stock-mode]").forEach((button) =>
    button.addEventListener("click", () => setMode(button.dataset.v3StockMode)));
  nodes.saveDraft.addEventListener("click", () => saveBundle("draft"));
  nodes.validate.addEventListener("click", () => saveBundle("validate"));
  nodes.carry.addEventListener("click", () => saveBundle("carry"));
  nodes.restock.addEventListener("click", () => saveBundle("restock"));
  nodes.logout.addEventListener("click", logout);
  nodes.deniedLogout.addEventListener("click", logout);
  window.addEventListener("lugdurum-v3-auth-change", () => {
    if (auth()?.getSession?.()) loadData();
    else {
      nodes.app.hidden = true;
      nodes.authPanel.hidden = false;
    }
  });
  window.addEventListener("online", () => { if (auth()?.getSession?.()) loadData(); });
  loadData();
})();