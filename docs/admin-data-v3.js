(() => {
  "use strict";
  const API_HOST = "lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
  const $ = (id) => document.getElementById(id);
  const state = { tables: [], table: "", rows: [], total: 0, offset: 0, limit: 50, current: null, create: false, timer: null };

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }
  function session() {
    const current = window.LugdurumV3Auth?.getSession?.();
    if (!current || current.offline || !navigator.onLine || current.user?.role !== "admin") throw new Error("Une session administrateur en ligne est requise.");
    return current;
  }
  async function request(path, options = {}) {
    const config = window.LugdurumV3Config || {};
    const endpoint = new URL(String(config.apiBaseUrl || ""));
    if (endpoint.protocol !== "https:" || endpoint.hostname !== API_HOST) throw new Error("L’API de préproduction est absente ou invalide.");
    const current = session();
    const token = window.LugdurumV3Auth?.getAccessToken?.();
    if (!token) throw new Error("La session a expiré. Reconnecte-toi.");
    const response = await fetch(endpoint.origin + path, {
      method: options.method || "GET",
      cache: "no-store",
      credentials: "omit",
      headers: { Accept: "application/json", Authorization: "Bearer " + token, ...(options.body ? { "content-type": "application/json" } : {}) },
      ...(options.body ? { body: JSON.stringify(options.body) } : {})
    });
    if (response.status === 401 || response.status === 403) throw new Error("Accès refusé ou session expirée. Reconnecte-toi avec un compte administrateur.");
    if (!response.ok && response.headers.get("content-type")?.includes("text/csv") !== true) {
      let failure = {};
      try { failure = await response.json(); } catch {}
      const messages = {
        revision_conflict: "Cette donnée a changé depuis son ouverture. Actualise-la avant une nouvelle correction.",
        protected_table_requires_business_correction: "Cette table exige une procédure métier de correction dédiée.",
        invalid_change_or_reason: "Vérifie les champs et indique un motif de cinq caractères minimum.",
        record_not_found: "L’enregistrement n’existe plus ou n’est plus disponible."
      };
      const error = new Error(messages[failure.error] || "L’opération a échoué (" + (failure.error || response.status) + ").");
      error.code = failure.error;
      throw error;
    }
    return response;
  }
  async function getJson(path) {
    const response = await request(path);
    const data = await response.json();
    if (!data?.ok) throw new Error(data?.error || "Réponse V3 invalide.");
    return data;
  }
  function status(message, error = false) {
    const el = $("adminStatus");
    if (!el) return;
    el.textContent = message;
    el.dataset.error = error ? "true" : "false";
  }
  function queryParams(extra = {}) {
    const params = new URLSearchParams({ table: state.table, limit: String(state.limit), offset: String(state.offset),
      sort_by: $("adminSort").value || "", sort_dir: $("adminSortDirection").value || "asc" });
    if ($("adminSearch").value.trim()) params.set("q", $("adminSearch").value.trim());
    if ($("adminFilterColumn").value && $("adminFilterValue").value.trim()) {
      params.set("filter_column", $("adminFilterColumn").value);
      params.set("filter_value", $("adminFilterValue").value.trim());
    }
    for (const [key, value] of Object.entries(extra)) params.set(key, String(value));
    return params;
  }
  function renderTableOptions() {
    const select = $("adminTableSelect");
    select.replaceChildren();
    for (const item of state.tables.filter((table) => table.available && table.name !== "admin_data_audit")) {
      const option = document.createElement("option");
      option.value = item.name;
      option.textContent = item.name + " · " + item.count;
      select.append(option);
    }
    if (!state.table || !state.tables.some((table) => table.name === state.table && table.available)) state.table = select.value || "";
    select.value = state.table;
    const meta = state.tables.find((table) => table.name === state.table);
    $("adminTableMeta").textContent = meta
      ? meta.count + " enregistrement(s) · " + (meta.editable_fields ? meta.editable_fields + " champ(s) modifiable(s)" : "lecture seule")
      : "Aucune table disponible.";
    $("adminCreate").hidden = !meta || !meta.editable_fields || !["catalogue", "offres_vente", "inscriptions_evenements", "clients", "listes", "recettes", "ingredients", "matieres_premieres", "objectifs_collectifs"].includes(meta.name);
  }
  function renderColumns(columns) {
    const visible = columns.filter((name) => !String(name).startsWith("_server_"));
    const filter = $("adminFilterColumn");
    const sort = $("adminSort");
    filter.replaceChildren(new Option("Toutes les colonnes", ""));
    sort.replaceChildren();
    for (const column of visible) {
      filter.add(new Option(column, column));
      sort.add(new Option(column, column));
    }
    if (!sort.value && sort.options.length) sort.value = sort.options[0].value;
  }
  function renderRows() {
    const head = $("adminTableHead");
    const body = $("adminTableBody");
    head.replaceChildren();
    body.replaceChildren();
    if (!state.rows.length) {
      body.innerHTML = '<tr><td class="v3AdminEmpty" colspan="8">Aucun enregistrement pour ces critères.</td></tr>';
    } else {
      const columns = state.rows[0] ? Object.keys(state.rows[0]).filter((name) => !String(name).startsWith("_server_")) : [];
      const header = document.createElement("tr");
      for (const column of columns.slice(0, 8)) {
        const th = document.createElement("th");
        th.scope = "col"; th.textContent = column; header.append(th);
      }
      const action = document.createElement("th"); action.textContent = "Détail"; header.append(action);
      head.append(header);
      for (const row of state.rows) {
        const tr = document.createElement("tr");
        for (const column of columns.slice(0, 8)) {
          const td = document.createElement("td");
          td.textContent = String(row[column] ?? "");
          tr.append(td);
        }
        const td = document.createElement("td");
        const button = document.createElement("button");
        button.className = "v3AdminRowButton";
        button.type = "button";
        button.textContent = "Ouvrir";
        button.addEventListener("click", () => openRecord(String(row[state.table === "listes" || state.table === "referentiel" ? "_source_row_number" : (state.tables.find((item) => item.name === state.table)?.key_field || "_source_row_number")] ?? "")));
        td.append(button); tr.append(td); body.append(tr);
      }
    }
    const start = state.total ? state.offset + 1 : 0;
    const end = Math.min(state.total, state.offset + state.rows.length);
    $("adminPageInfo").textContent = start + "–" + end + " sur " + state.total;
    $("adminPrev").disabled = state.offset <= 0;
    $("adminNext").disabled = state.offset + state.rows.length >= state.total;
  }
  async function loadTables() {
    status("Chargement de la liste des tables…");
    const result = await getJson("/api/v3/admin/data/tables");
    state.tables = result.tables || [];
    state.capabilities = result.capabilities || {};
    renderTableOptions();
    await loadRows();
    await loadAudit();
  }
  async function loadRows() {
    if (!state.table) return;
    status("Lecture paginée de " + state.table + "…");
    try {
      const result = await getJson("/api/v3/admin/data/records?" + queryParams());
      state.rows = result.rows || [];
      state.total = Number(result.total) || 0;
      renderColumns(result.columns || []);
      renderRows();
      status(state.total + " enregistrement(s) correspondant aux critères.");
    } catch (error) { status(error.message, true); }
  }
  const relationTables = {
    user_id: ["utilisateurs"], responsable_user_id: ["utilisateurs"], sku_id: ["catalogue"], client_id: ["clients"],
    recette_id: ["recettes"], recette_source_id: ["recettes"], ingredient_id: ["ingredients"], cuvee_id: ["cuvees"],
    matiere_id: ["matieres_premieres"], evenement_id: ["missions_vente"], journee_id: ["journees_vente"],
    stock_mission_id: ["missions_stock"], transaction_id: ["transactions"], commande_id: ["commandes_pro"],
    commande_pro_id: ["commandes_pro"], facture_id: ["documents"], document_id: ["documents"],
    wix_order_id: ["wix_orders"], lot_id: ["matieres_lots"], offre_id: ["offres_vente"],
    inscription_id: ["inscriptions_evenements"]
  };
  const tableRelationOverrides = {
    utilisateurs: { user_id: ["transactions", "frais", "missions_stock", "mouvements_stock"] },
    catalogue: { sku_id: ["ventes_lignes", "mouvements_stock", "commandes_pro_lignes", "wix_order_lines"] },
    inscriptions_evenements: { inscription_id: ["missions_vente"], evenement_id: ["missions_vente"] },
    missions_vente: { mission_id: ["journees_vente"], inscription_id: ["inscriptions_evenements"] },
    journees_vente: { journee_id: ["transactions", "ventes_lignes", "frais", "mouvements_stock", "clotures_journees"], mission_id: ["missions_vente"], stock_mission_id: ["missions_stock"], cloture_id: ["clotures_journees"] },
    missions_stock: { mission_id: ["journees_vente"] },
    mouvements_stock: { transaction_id: ["transactions"], from_journee_id: ["journees_vente"], to_journee_id: ["journees_vente"] },
    transactions: { transaction_id: ["ventes_lignes", "mouvements_stock"] },
    frais: { mission_id: ["missions_vente"] },
    clients: { client_id: ["commandes_pro", "documents"] },
    documents: { document_id: [] },
    commandes_pro: { commande_id: ["commandes_pro_lignes", "documents"] },
    recettes: { recette_id: ["recettes_ingredients", "cuvees"] },
    ingredients: { ingredient_id: ["recettes_ingredients", "cuvees_ingredients_reels"] },
    cuvees: { cuvee_id: ["cuvees_ingredients_reels", "cuvees_matieres_consommees"] },
    matieres_premieres: { matiere_id: ["matieres_lots", "mouvements_matieres", "cuvees_matieres_consommees"] },
    matieres_lots: { lot_id: ["mouvements_matieres", "cuvees_matieres_consommees"] },
    wix_orders: { wix_order_id: ["wix_order_lines"] },
    wix_order_lines: { wix_order_id: ["wix_orders"] },
    offres_vente: { offre_id: ["ventes_lignes"] },
    matieres_lots: { lot_id: ["mouvements_matieres", "cuvees_matieres_consommees"] }
  };
  function renderRelations(record) {
    const target = $("adminRelated");
    target.replaceChildren();
    for (const [field, value] of Object.entries(record)) {
      if (value === null || value === undefined || String(value).trim() === "") continue;
      const targets = tableRelationOverrides[state.table]?.[field] || relationTables[field] || [];
      for (const nextTable of targets) {
        const button = document.createElement("button");
        button.className = "v3AdminRelationButton"; button.type = "button";
        button.textContent = field + " → " + nextTable + " · " + String(value);
        button.addEventListener("click", async () => {
          if (!state.tables.some((item) => item.name === nextTable && item.available)) return;
          state.table = nextTable; state.offset = 0; $("adminTableSelect").value = nextTable;
          $("adminSearch").value = String(value); $("adminFilterColumn").value = ""; $("adminFilterValue").value = "";
          renderTableOptions(); await loadRows(); window.scrollTo({ top: 0, behavior: "smooth" });
        });
        target.append(button);
      }
    }
  }
  function inputType(field) {
    if (/(?:actif|vendable_seul|composable_coffret|dossier_envoye|_fourni)$/.test(field)) return "checkbox";
    if (/(?:date|_on)$/.test(field)) return "date";
    if (/(?:email|mail)$/.test(field)) return "email";
    if (/(?:prix|cout|caution|remise|taux)_/.test(field) || ["prix_ttc", "prix_ht", "cout_revient", "caution", "prix_emplacement"].includes(field)) return "number";
    return "text";
  }
  function renderRecordFields(record, editable, creating) {
    const area = $("adminRecordFields");
    area.replaceChildren();
    const fields = creating ? (state.recordEditable || []) : Object.keys(record).filter((key) => !key.startsWith("_"));
    for (const field of fields) {
      const value = creating ? "" : record[field];
      const isEditable = creating || editable.includes(field);
      const wrapper = document.createElement("label");
      wrapper.className = isEditable ? "v3SaleField" : "v3AdminFieldReadOnly";
      const title = document.createElement("span"); title.textContent = field; wrapper.append(title);
      if (!isEditable) {
        const output = document.createElement("dd"); output.textContent = value === null || value === undefined ? "—" : String(value); wrapper.append(output);
      } else {
        const type = inputType(field);
        if (type === "checkbox") {
          const input = document.createElement("input"); input.type = "checkbox"; input.dataset.field = field;
          input.checked = ["true", "1", "oui", "yes", "x", "actif"].includes(String(value ?? "").toLowerCase());
          wrapper.append(input);
        } else {
          const input = document.createElement(["note", "description", "commentaire", "calendar_payload"].includes(field) || field.endsWith("_json") ? "textarea" : "input");
          if (input.tagName === "INPUT") input.type = type;
          input.className = "v3AdminInput"; input.dataset.field = field;
          input.value = value === null || value === undefined ? "" : String(value);
          if (type === "number") { input.step = "0.01"; input.inputMode = "decimal"; }
          if (field.endsWith("_json")) input.rows = 3;
          wrapper.append(input);
        }
      }
      area.append(wrapper);
    }
  }
  function collectChanges() {
    const changes = {};
    for (const input of $("adminRecordFields").querySelectorAll("[data-field]")) {
      changes[input.dataset.field] = input.type === "checkbox" ? (input.checked ? "TRUE" : "FALSE") : input.value;
    }
    return changes;
  }
  async function openRecord(id) {
    if (!id) return;
    try {
      const params = new URLSearchParams({ table: state.table, id });
      const result = await getJson("/api/v3/admin/data/record?" + params);
      state.current = result;
      state.create = false;
      $("adminRecordPanel").hidden = false;
      $("adminRecordTitle").textContent = state.table + " · " + id;
      $("adminRecordMeta").textContent = "ID technique : " + id + " · révision serveur : " + (result.revision ?? "lecture seule") +
        (result.record.created_at ? " · créé le " + result.record.created_at : "") +
        (result.record.updated_at ? " · modifié le " + result.record.updated_at : "") +
        (result.record._source_row_number ? " · ligne source " + result.record._source_row_number : "");
      const editable = result.editable_fields || [];
      renderRecordFields(result.record, editable, false);
      renderRelations(result.record);
      $("adminReason").value = "";
      $("adminStockAdjustment").hidden = true;
      $("adminOpenStockAdjustment").hidden = !(state.capabilities?.stock_adjustments && state.table === "mouvements_stock" &&
        result.record.stock_mission_id && result.record.journee_id && result.record.sku_id && result.revision);
      $("adminSaveRecord").hidden = editable.length === 0;
      $("adminReason").closest("label").hidden = editable.length === 0;
      $("adminRecordStatus").textContent = editable.length ? "Les champs modifiables sont enregistrés avec contrôle de révision." : "Consultation en lecture seule.";
      $("adminRecordStatus").dataset.error = "false";
      $("adminRecordPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) { status(error.message, true); }
  }
  async function openCreate() {
    const meta = state.tables.find((item) => item.name === state.table);
    const fields = {
      catalogue: ["parfum_code", "parfum_nom", "format_cl", "gamme_tarif", "vendable_seul", "composable_coffret", "cout_revient", "actif", "ordre_affichage", "note"],
      offres_vente: ["libelle", "type_offre", "format_cl", "gamme_tarif", "quantite_bouteilles", "prix_ttc", "prix_ht", "taux_tva", "regime_tva", "actif", "ordre_affichage", "note"],
      inscriptions_evenements: ["nom", "type_evenement", "date_debut", "date_fin", "ville", "lieu", "statut", "contact_nom", "contact_mail", "commentaire"],
      clients: ["type_client", "nom_commercial", "raison_sociale", "email", "telephone", "adresse", "code_postal", "ville", "contact_nom", "statut", "conditions_paiement", "note"],
      listes: ["liste_type", "valeur", "code", "actif", "ordre", "note"],
      recettes: ["nom", "parfum_code", "parfum_nom", "version", "annee_reference", "statut", "description", "volume_reference_l", "fabrication_note"],
      ingredients: ["nom", "categorie", "unite_defaut", "fournisseur_defaut", "cout_unitaire_estime", "actif", "note"],
      matieres_premieres: ["nom", "categorie", "unite_stock", "actif", "note"],
      objectifs_collectifs: ["title", "starts_on", "ends_on", "targets_json", "journee_ids_json", "seller_ids_json", "actif"]
    };
    state.current = { table: state.table, id: "", revision: null, record: {}, editable_fields: fields[state.table] || [] };
    state.recordEditable = fields[state.table] || [];
    state.create = true;
    $("adminOpenStockAdjustment").hidden = true;
    $("adminStockAdjustment").hidden = true;
    $("adminRecordPanel").hidden = false;
    $("adminRecordTitle").textContent = "Créer · " + state.table;
    $("adminRecordMeta").textContent = "L’identifiant est généré par le Worker si la table possède une clé métier.";
    $("adminRelated").replaceChildren();
    renderRecordFields({}, state.recordEditable, true);
    $("adminReason").value = "";
    $("adminSaveRecord").hidden = false;
    $("adminReason").closest("label").hidden = false;
    $("adminRecordStatus").textContent = "Les valeurs seront contrôlées et journalisées avant écriture.";
    $("adminRecordStatus").dataset.error = "false";
    $("adminRecordPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function submitRecord(event) {
    event.preventDefault();
    const reason = $("adminReason").value.trim();
    const changes = collectChanges();
    if (reason.length < 5) { $("adminRecordStatus").textContent = "Indique un motif de cinq caractères minimum."; $("adminRecordStatus").dataset.error = "true"; return; }
    if (!window.confirm("Confirmer l’enregistrement de cette correction pour la table « " + state.table + " » ? Le motif sera conservé dans l’historique administratif.")) return;
    const button = $("adminSaveRecord"); button.disabled = true;
    try {
      const body = { table: state.table, changes, reason, confirmed: true };
      if (state.create) body.operation = "create";
      else { body.record_id = state.current.id; body.base_revision = state.current.revision; }
      const response = await request("/api/v3/admin/data/record", { method: "POST", body });
      const result = await response.json();
      if (!result?.ok) throw new Error(result?.error || "admin_data_write_failed");
      $("adminRecordStatus").textContent = result.message + " Révision " + result.revision + " · journal " + result.audit_id;
      $("adminRecordStatus").dataset.error = "false";
      state.create = false;
      $("adminRecordPanel").hidden = true;
      state.offset = 0;
      await loadTables();
      await loadRows();
    } catch (error) {
      $("adminRecordStatus").textContent = error.message;
      $("adminRecordStatus").dataset.error = "true";
    } finally { button.disabled = false; }
  }
  // Une demande incertaine reste en IndexedDB pour pouvoir rejouer le même identifiant.
  function stockRequestStore(mode, action) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("lugdurum-admin-stock-v3", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("requests");
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error("Stockage local indisponible."));
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("requests", mode);
        let value;
        const req = action(tx.objectStore("requests"));
        req.onsuccess = () => { value = req.result; };
        tx.oncomplete = () => { db.close(); resolve(value); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error("Stockage local indisponible.")); };
      };
    });
  }
  async function openStockAdjustment() {
    const current = state.current;
    if (state.table !== "mouvements_stock" || !current?.id) return;
    const form = $("adminStockAdjustment");
    form.hidden = false;
    $("adminStockStatus").textContent = "";
    $("adminStockDirection").value = "entree";
    $("adminStockQuantity").value = "";
    $("adminStockReason").value = "";
    for (const id of ["adminStockDirection", "adminStockQuantity", "adminStockReason"]) $(id).disabled = false;
    try {
      const saved = await stockRequestStore("readonly", store => store.get(session().user.user_id + ":" + current.id));
      if (saved) {
        $("adminStockDirection").value = saved.direction;
        $("adminStockQuantity").value = saved.quantity;
        $("adminStockReason").value = saved.reason;
        for (const id of ["adminStockDirection", "adminStockQuantity", "adminStockReason"]) $(id).disabled = true;
        $("adminStockStatus").textContent = "Une demande précédente attend sa confirmation. Tu peux la rejouer.";
      }
    } catch { $("adminStockStatus").textContent = "Stockage local indisponible. Correction bloquée."; }
  }
  async function submitStockAdjustment(event) {
    event.preventDefault();
    const current = state.current;
    if (state.table !== "mouvements_stock" || !current?.id || !state.capabilities?.stock_adjustments) return;
    const status = $("adminStockStatus"), button = $("adminSubmitStockAdjustment");
    button.disabled = true;
    try {
      let body = await stockRequestStore("readonly", store => store.get(session().user.user_id + ":" + current.id));
      if (!body) {
        const quantity = Number($("adminStockQuantity").value), reason = $("adminStockReason").value.trim();
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000 || reason.length < 5 || reason.length > 200) {
          throw new Error("Vérifie la quantité et le motif.");
        }
        if (!window.confirm("Confirmer ce mouvement de correction de stock ?")) return;
        body = { operation_id: "admin-stock:" + crypto.randomUUID(), reference_movement_id: current.id,
          expected_revision: current.revision, direction: $("adminStockDirection").value, quantity, reason, confirmed: true };
        await stockRequestStore("readwrite", store => store.add(body, session().user.user_id + ":" + current.id));
      } else if (!window.confirm("Reprendre la demande de correction en attente ?")) return;
      let response;
      try {
        response = await request("/api/v3/admin/data/stock-adjustments", { method: "POST", body });
      } catch (error) {
        if (["stock_reference_conflict", "stock_adjustment_conflict", "invalid_stock_adjustment"].includes(error.code)) {
          await stockRequestStore("readwrite", store => store.delete(session().user.user_id + ":" + current.id));
          for (const id of ["adminStockDirection", "adminStockQuantity", "adminStockReason"]) $(id).disabled = false;
        }
        throw error;
      }
      const result = await response.json();
      if (!result.ok) throw new Error("Correction non confirmée.");
      await stockRequestStore("readwrite", store => store.delete(session().user.user_id + ":" + current.id));
      $("adminStockAdjustment").hidden = true;
      status.textContent = "Correction confirmée · journal " + result.audit_id;
      await loadRows();
      await loadAudit();
    } catch (error) {
      status.textContent = error.message + " Vérifie la demande avant de réessayer.";
    } finally { button.disabled = false; }
  }

  async function loadAudit() {
    try {
      const result = await getJson("/api/v3/admin/data/audit?limit=50&offset=0");
      const body = $("adminAuditBody"); body.replaceChildren();
      for (const row of result.rows || []) {
        const tr = document.createElement("tr");
        for (const field of ["changed_at", "user_id", "table_name", "record_id", "operation", "reason"]) {
          const td = document.createElement("td"); td.textContent = String(row[field] ?? ""); tr.append(td);
        }
        body.append(tr);
      }
      if (!result.rows?.length) body.innerHTML = '<tr><td class="v3AdminEmpty" colspan="6">Aucune modification enregistrée.</td></tr>';
      $("adminAuditMeta").textContent = result.total + " modification(s) journalisée(s).";
    } catch (error) { $("adminAuditMeta").textContent = error.message; }
  }
  async function exportCurrent(table, audit = false) {
    const params = audit ? new URLSearchParams({ table: "admin_data_audit", limit: "5000" }) : queryParams({ limit: 5000 });
    const path = "/api/v3/admin/data/export?" + params;
    try {
      const response = await request(path);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = "lugdurum-" + table + "-export.csv";
      document.body.append(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    } catch (error) { status(error.message, true); }
  }
  function scheduleSearch() {
    clearTimeout(state.timer);
    state.timer = setTimeout(() => { state.offset = 0; void loadRows(); }, 250);
  }
  function bind() {
    $("adminTableSelect").addEventListener("change", async (event) => {
      state.table = event.target.value; state.offset = 0; $("adminSearch").value = ""; $("adminFilterValue").value = "";
      renderTableOptions(); await loadRows();
    });
    $("adminSearch").addEventListener("input", scheduleSearch);
    $("adminFilterColumn").addEventListener("change", scheduleSearch);
    $("adminFilterValue").addEventListener("input", scheduleSearch);
    $("adminSort").addEventListener("change", () => { state.offset = 0; void loadRows(); });
    $("adminSortDirection").addEventListener("change", () => { state.offset = 0; void loadRows(); });
    $("adminPrev").addEventListener("click", () => { state.offset = Math.max(0, state.offset - state.limit); void loadRows(); });
    $("adminNext").addEventListener("click", () => { state.offset += state.limit; void loadRows(); });
    $("adminExport").addEventListener("click", () => void exportCurrent(state.table));
    $("adminExportAudit").addEventListener("click", () => void exportCurrent("admin_data_audit", true));
    $("adminCreate").addEventListener("click", () => void openCreate());
    $("adminRecordForm").addEventListener("submit", (event) => void submitRecord(event));
    $("adminCloseRecord").addEventListener("click", () => { $("adminRecordPanel").hidden = true; });
    $("adminOpenStockAdjustment").addEventListener("click", openStockAdjustment);
    $("adminStockAdjustment").addEventListener("submit", submitStockAdjustment);
    $("adminRefreshTables").addEventListener("click", () => void loadTables().catch((error) => status(error.message, true)));
    $("adminRefreshAudit").addEventListener("click", () => void loadAudit());
    $("adminSwitchAccount").addEventListener("click", () => window.LugdurumV3Auth?.logout?.());
    window.addEventListener("lugdurum-v3-auth-change", () => void refreshAccess());
    window.addEventListener("online", () => void refreshAccess());
    window.addEventListener("offline", () => void refreshAccess());
  }
  async function refreshAccess() {
    const current = window.LugdurumV3Auth?.getSession?.();
    const authorized = Boolean(current && !current.offline && navigator.onLine && current.user?.role === "admin");
    $("adminDenied").hidden = !(current && current.user?.role !== "admin");
    $("adminApp").hidden = !authorized;
    if (authorized) {
      try { await loadTables(); } catch (error) { status(error.message, true); }
    } else if (current?.offline || !navigator.onLine) status("Le module d’administration exige une connexion en ligne.", true);
  }
  document.addEventListener("DOMContentLoaded", () => {
    bind();
    void refreshAccess();
  }, { once: true });
})();
