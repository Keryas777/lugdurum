(() => {
  "use strict";

  const clean = (value) => String(value == null ? "" : value).trim();
  const number = (value) => {
    const normalized = String(value == null ? "" : value).replace(/\u00a0/g, "").replace(/\s/g, "").replace(",", ".");
    if (!normalized) return null;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const round6 = (value) => Math.round((Number(value) + Number.EPSILON) * 1000000) / 1000000;
  const math = Object.freeze({
    number,
    round2,
    round6,
    recipeCost(lines, ingredientMap, rumLiters) {
      const scale = Number(rumLiters);
      if (!Number.isFinite(scale) || scale <= 0) throw new RangeError("Le volume de rhum doit être positif.");
      let total = 0;
      let unknown = 0;
      const details = (Array.isArray(lines) ? lines : []).map((line) => {
        const ingredient = ingredientMap instanceof Map
          ? ingredientMap.get(String(line.ingredient_id || ""))
          : ingredientMap?.[String(line.ingredient_id || "")];
        const quantity = Number(line.quantite_par_litre_rhum) * scale;
        const cost = number(ingredient?.cout_unitaire_estime);
        const sameUnit = clean(line.unite).toLocaleLowerCase() === clean(ingredient?.unite_defaut).toLocaleLowerCase();
        const known = cost !== null && cost >= 0 && sameUnit;
        const lineCost = known ? round2(quantity * cost) : 0;
        if (!known) unknown += 1;
        total += lineCost;
        return { line, ingredient: ingredient || null, quantity, known, lineCost };
      });
      return { total: round2(total), unknown, details };
    },
    bottleCounts(format, bottles50, bottles20) {
      const type = clean(format).toLowerCase();
      const count50 = Math.max(0, Math.floor(Number(bottles50) || 0));
      const count20 = Math.max(0, Math.floor(Number(bottles20) || 0));
      if (type === "mixte" || type === "mixte manuel") {
        if (count50 + count20 < 1) throw new RangeError("Saisis au moins une bouteille pour le format mixte.");
        return { bottles50: count50, bottles20: count20, total: count50 + count20 };
      }
      if (type === "50" || type === "50cl" || type === "50 cl") return { bottles50: count50, bottles20: 0, total: count50 };
      if (type === "20" || type === "20cl" || type === "20 cl") return { bottles50: 0, bottles20: count20, total: count20 };
      throw new TypeError("Format de bouteille inconnu.");
    },
    assertBundleRows(rows, maxRows = 40) {
      if (!Array.isArray(rows) || rows.length < 1 || rows.length > maxRows) {
        throw new RangeError("Le lot doit contenir entre 1 et " + maxRows + " lignes.");
      }
      return rows.length;
    },
    buildCuveeArchiveUpdate(batch, timestamp) {
      const revision = Number(batch?._server_revision);
      if (!Number.isSafeInteger(revision) || revision < 1 || clean(batch?._v3_sync_state) === "pending") {
        throw new Error("La cuvée doit d’abord être confirmée dans D1; son brouillon local est conservé.");
      }
      if (["archivee", "archivée", "archive"].includes(clean(batch?.statut).toLocaleLowerCase())) {
        throw new Error("Cette cuvée est déjà archivée.");
      }
      const closedAt = String(timestamp || "").trim();
      if (!closedAt || !Number.isFinite(Date.parse(closedAt))) throw new TypeError("Date d’archivage invalide.");
      const row = Object.fromEntries(Object.entries(batch)
        .filter(([key]) => key !== "_server_revision" && key !== "_v3_sync_state"));
      return {
        table: "cuvees",
        row: { ...row, statut: "archivee", closed_at: closedAt, updated_at: closedAt },
        expected_revision: revision
      };
    },
    buildMaterialLotArchiveUpdate(lot, timestamp) {
      if (!clean(lot?.lot_id)) throw new TypeError("Identifiant du lot manquant.");
      const revision = Number(lot?._server_revision);
      if (!Number.isSafeInteger(revision) || revision < 1 || clean(lot?._v3_sync_state) === "pending") {
        throw new Error("Le lot doit d’abord être confirmé dans D1; son brouillon local est conservé.");
      }
      if (["archivee", "archivée", "archive"].includes(clean(lot?.statut).toLocaleLowerCase())) {
        throw new Error("Ce lot est déjà archivé.");
      }
      const remaining = number(lot?.quantite_restante);
      if (remaining === null || remaining !== 0) {
        throw new RangeError("Seul un lot épuisé peut être archivé.");
      }
      const archivedAt = String(timestamp || "").trim();
      if (!archivedAt || !Number.isFinite(Date.parse(archivedAt))) throw new TypeError("Date d’archivage invalide.");
      const row = Object.fromEntries(Object.entries(lot)
        .filter(([key]) => key !== "_server_revision" && key !== "_v3_sync_state"));
      return {
        table: "matieres_lots",
        row: { ...row, statut: "archivee", updated_at: archivedAt },
        expected_revision: revision
      };
    }
  });
  globalThis.LugdurumProductionV3Math = math;
  if (typeof module === "object" && module.exports) module.exports = math;

  if (typeof document === "undefined") return;

  (() => {
    const root = document.querySelector("[data-v3-production-page]");
    if (!root) return;
    const config = globalThis.LugdurumV3Config || {};
    const page = root.dataset.v3ProductionPage || "";
    const enabled = config.environment === "development" &&
      config.modules?.production === "v3" &&
      new URLSearchParams(location.search).get("backend") === "v3" &&
      (window.LugdurumV3PreprodHost === true || ["localhost", "127.0.0.1"].includes(String(location.hostname || "").toLowerCase()));
    const q = (selector, base = document) => base.querySelector(selector);
    const qa = (selector, base = document) => Array.from(base.querySelectorAll(selector));
    const nowIso = () => new Date().toISOString();
    const dateIso = () => {
      const date = new Date();
      return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
    };
    const uuid = () => {
      if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
      const bytes = new Uint8Array(16);
      if (!globalThis.crypto?.getRandomValues) throw new Error("Générateur sécurisé indisponible.");
      globalThis.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      const hex = Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
      return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
    };
    const id = (prefix) => prefix + "_" + uuid();
    const escapeHtml = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
    const money = (value) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(value) || 0);
    const qty = (value, digits = 3) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: digits }).format(Number(value) || 0);
    const state = { storage: null, data: {}, mode: "none", loading: false, tempIngredients: [], recipeSource: null, currentRecipe: null };

    const TABLES = {
      recettes: "recettes",
      recettes_ingredients: "recettes_ingredients",
      ingredients: "ingredients",
      cuvees: "cuvees",
      cuvees_ingredients_reels: "cuvees_ingredients_reels",
      matieres_premieres: "matieres_premieres",
      matieres_lots: "matieres_lots",
      cuvees_matieres_consommees: "cuvees_matieres_consommees",
      mouvements_matieres: "mouvements_matieres"
    };
    const TABLES_FOR_PAGE = {
      dashboard: Object.values(TABLES),
      recipes: ["recettes", "recettes_ingredients", "ingredients", "cuvees"],
      cuvees: Object.values(TABLES),
      materials: ["ingredients", "matieres_premieres", "matieres_lots", "mouvements_matieres"]
    };
    const dataFor = (table) => Array.isArray(state.data[table]) ? state.data[table] : [];
    const currentSession = () => globalThis.LugdurumV3Auth?.getSession?.() || null;
    const showStatus = (message, kind) => {
      const node = q("#v3ProductionStatus");
      if (!node) return;
      node.textContent = message || "";
      node.dataset.kind = kind || "info";
      node.setAttribute("role", kind === "error" ? "alert" : "status");
    };
    const setSource = (message) => {
      const node = q("#v3ProductionSource");
      if (node) node.textContent = message || "";
    };
    const sortNewest = (rows, field = "updated_at") => [...rows].sort((a, b) => clean(b[field] || b.created_at).localeCompare(clean(a[field] || a.created_at)));
    const statusLabel = (value) => ({
      brouillon: "Brouillon local",
      en_cours: "En cours",
      archivee: "Archivée",
      archive: "Archive",
      actif: "Actif",
      epuise: "Épuisé"
    })[clean(value)] || clean(value) || "—";

    async function readLocal() {
      const tables = TABLES_FOR_PAGE[page] || [];
      const values = await Promise.all(tables.map((table) => state.storage.getAll(table, { limit: 5000 })));
      state.data = Object.fromEntries(tables.map((table, index) => [table, values[index] || []]));
      state.mode = "local";
    }

    async function readRemote() {
      const tables = TABLES_FOR_PAGE[page] || [];
      const all = Object.fromEntries(tables.map((table) => [table, []]));
      let activeTables = [...tables];
      let cursors = {};
      for (let pageNo = 0; activeTables.length && pageNo < 10; pageNo += 1) {
        const options = { limit: 500, includeRevisions: true };
        if (Object.keys(cursors).length) options.cursor = cursors;
        const result = await globalThis.LugdurumAPI.getCoreDataV3(activeTables, options);
        if (result?.ok !== true) throw new Error("Réponse V3 incomplète.");
        const nextTables = [];
        const nextCursors = {};
        for (const table of activeTables) {
          if (!Array.isArray(result[table])) throw new Error("Réponse V3 incomplète pour " + table + ".");
          all[table].push(...result[table]);
          if (all[table].length > 5000) throw new Error("La table " + table + " dépasse la limite d'aperçu de 5 000 lignes.");
          const paging = result.pagination?.[table] || {};
          if (paging.has_more === true) {
            const cursor = clean(paging.next_cursor);
            if (!cursor) throw new Error("Curseur de pagination V3 absent pour " + table + ".");
            nextTables.push(table);
            nextCursors[table] = cursor;
          }
        }
        activeTables = nextTables;
        cursors = nextCursors;
      }
      if (activeTables.length) throw new Error("Pagination V3 trop longue pour " + activeTables.join(", ") + ".");
      await state.storage.putEntities(all, { preservePending: true });
      await readLocal();
      state.mode = "online";
      globalThis.registerLugdurumV3ProductionServiceWorker?.();
    }

    async function loadData() {
      if (state.loading) return;
      const session = currentSession();
      if (!session) {
        q("#v3ProductionApp").hidden = true;
        q("#v3ProductionDenied").hidden = true;
        setSource("Connecte-toi pour accéder aux données de production.");
        return;
      }
      if (session.user?.role !== "admin") {
        q("#v3ProductionApp").hidden = true;
        q("#v3ProductionDenied").hidden = false;
        setSource("Compte administrateur requis.");
        return;
      }
      state.loading = true;
      q("#v3ProductionDenied").hidden = true;
      q("#v3ProductionApp").hidden = false;
      try {
        state.storage = globalThis.LugdurumStorageV3.create();
        await state.storage.open();
        if (session.offline || navigator.onLine === false) {
          await readLocal();
          setSource("Lecture hors ligne · cache IndexedDB · " + Object.values(state.data).reduce((sum, rows) => sum + rows.length, 0) + " ligne(s).");
        } else {
          setSource("Lecture des données de préproduction…");
          try {
            await readRemote();
            setSource("Lecture Worker/D1 · " + Object.values(state.data).reduce((sum, rows) => sum + rows.length, 0) + " ligne(s) · cache IndexedDB actualisé.");
          } catch (error) {
            if (error?.status === 401 || error?.status === 403) {
              q("#v3ProductionApp").hidden = true;
              q("#v3ProductionDenied").hidden = false;
              setSource("Accès refusé par le Worker.");
              return;
            }
            await readLocal();
            const count = Object.values(state.data).reduce((sum, rows) => sum + rows.length, 0);
            setSource(count
              ? "Worker indisponible · lecture du cache IndexedDB (" + count + " ligne(s))."
              : "Worker indisponible et cache vide · " + (error?.message || "erreur réseau"));
          }
        }
        render();
        const pending = await state.storage.listPendingOperations().catch(() => []);
        const pendingProduction = pending.filter((operation) => operation.type === "production.save" && operation.state !== "confirmed").length;
        if (pendingProduction) showStatus(pendingProduction + " opération(s) de production conservée(s) dans IndexedDB; écriture Worker fermée en préproduction.", "pending");
      } catch (error) {
        showStatus(error?.message || "Ouverture IndexedDB impossible.", "error");
      } finally {
        state.loading = false;
      }
    }

    function render() {
      if (page === "dashboard") renderDashboard();
      if (page === "recipes") renderRecipes();
      if (page === "materials") renderMaterials();
      if (page === "cuvees") renderCuvees();
    }

    function renderDashboard() {
      const recipes = dataFor("recettes");
      const batches = sortNewest(dataFor("cuvees"), "date_lancement");
      const lots = dataFor("matieres_lots").filter((lot) => clean(lot.statut) === "actif");
      const activeValue = lots.reduce((sum, lot) => sum + (Number(lot.quantite_restante) || 0) * (Number(lot.cout_unitaire) || 0), 0);
      const stats = [
        ["Recettes", recipes.length],
        ["Cuvées", batches.length],
        ["Lots actifs", lots.length],
        ["Valeur estimée du stock", money(activeValue)]
      ];
      const target = q("#v3ProductionStats");
      target.innerHTML = stats.map((item) => '<article class="v3pStat"><span>' + escapeHtml(item[0]) + '</span><strong>' + escapeHtml(item[1]) + '</strong></article>').join("");
      const latest = q("#v3ProductionRecent");
      const recent = batches.slice(0, 6);
      latest.innerHTML = recent.length ? recent.map((batch) =>
        '<article class="v3pCard"><div><strong>' + escapeHtml(batch.nom || batch.parfum_nom || "Cuvée") +
        '</strong><p>' + escapeHtml(batch.parfum_nom || "—") + " · " + escapeHtml(batch.annee_production || "—") +
        " · " + escapeHtml(statusLabel(batch.statut)) + '</p></div><span>' + escapeHtml(money(batch.cout_total)) + '</span></article>'
      ).join("") : '<p class="v3pEmpty">Aucune cuvée en cache préproduction.</p>';
      const recipeTarget = q("#v3ProductionRecipeRecent");
      const recentRecipes = sortNewest(recipes).slice(0, 6);
      recipeTarget.innerHTML = recentRecipes.length ? recentRecipes.map((recipe) =>
        '<article class="v3pCard"><div><strong>' + escapeHtml(recipe.nom || recipe.parfum_nom || "Recette") +
        '</strong><p>' + escapeHtml(recipe.parfum_nom || "—") + " · v" + escapeHtml(recipe.version || "1") +
        " · " + escapeHtml(statusLabel(recipe.statut)) + '</p></div><span>' + escapeHtml(recipe.type_recette || "Recette") + '</span></article>'
      ).join("") : '<p class="v3pEmpty">Aucune recette en cache préproduction.</p>';
      const status = q("#v3ProductionMode");
      if (status) status.textContent = state.mode === "online" ? "Source : Worker/D1" : "Source : IndexedDB";
    }

    function ingredientMap() {
      return new Map(dataFor("ingredients").map((item) => [String(item.ingredient_id), item]));
    }

    function recipeLines(recipeId) {
      return dataFor("recettes_ingredients").filter((line) => String(line.recette_id) === String(recipeId))
        .sort((a, b) => (Number(a.ordre_affichage) || 0) - (Number(b.ordre_affichage) || 0));
    }

    function renderRecipes() {
      const term = clean(q("#v3RecipeSearch")?.value).toLocaleLowerCase();
      const rows = sortNewest(dataFor("recettes"), "updated_at").filter((recipe) => {
        const text = [recipe.nom, recipe.parfum_nom, recipe.parfum_code, recipe.version, recipe.statut].join(" ").toLocaleLowerCase();
        return !term || text.includes(term);
      });
      q("#v3RecipeList").innerHTML = rows.length ? rows.map((recipe) => {
        const lines = recipeLines(recipe.recette_id);
        const totalCost = math.recipeCost(lines, ingredientMap(), 1);
        const root = clean(recipe.recette_source_id) || clean(recipe.recette_id);
        return '<article class="v3pCard v3pRecipeCard"><div class="v3pCardMain"><strong>' +
          escapeHtml(recipe.nom || recipe.parfum_nom || "Recette") + '</strong><p>' +
          escapeHtml(recipe.parfum_code || "—") + " · v" + escapeHtml(recipe.version || "1") + " · " +
          escapeHtml(statusLabel(recipe.statut)) + '</p><small>' + lines.length + " ingrédient(s) · coût indicatif " +
          escapeHtml(money(totalCost.total)) + (totalCost.unknown ? " · " + totalCost.unknown + " coût(s) à compléter" : "") +
          '</small></div><button type="button" class="v3SaleButton ghost" data-recipe-version="' +
          escapeHtml(recipe.recette_id) + '">Nouvelle version</button><span hidden data-root-id="' + escapeHtml(root) + '"></span></article>';
      }).join("") : '<p class="v3pEmpty">Aucune recette trouvée. Les recettes créées ici restent dans IndexedDB tant que l’écriture Worker est verrouillée.</p>';
    }

    function ingredientOptions(selected) {
      const list = [...dataFor("ingredients"), ...state.tempIngredients];
      return '<option value="">Choisir un ingrédient…</option>' + list.map((item) =>
        '<option value="' + escapeHtml(item.ingredient_id) + '"' + (String(item.ingredient_id) === String(selected || "") ? " selected" : "") + '>' +
        escapeHtml(item.nom) + (item._localDraft ? " · nouveau" : "") + '</option>'
      ).join("");
    }

    function addRecipeIngredientRow(line = {}) {
      const host = q("#v3RecipeIngredients");
      if (!host) return;
      const row = document.createElement("div");
      row.className = "v3pIngredientRow";
      row.innerHTML = '<label><span>Ingrédient</span><select data-field="ingredient_id">' + ingredientOptions(line.ingredient_id) + '</select></label>' +
        '<label><span>Quantité par litre de rhum</span><input data-field="quantite_par_litre_rhum" type="number" min="0.0001" step="any" value="' + escapeHtml(line.quantite_par_litre_rhum || "") + '" required /></label>' +
        '<label><span>Unité</span><input data-field="unite" maxlength="30" value="' + escapeHtml(line.unite || "") + '" required /></label>' +
        '<label class="v3pCheckbox"><input data-field="obligatoire" type="checkbox"' + (line.obligatoire === false ? "" : " checked") + ' /><span>Obligatoire</span></label>' +
        '<button type="button" class="v3SaleButton ghost" data-remove-ingredient aria-label="Retirer cet ingrédient">Retirer</button>';
      const select = q('[data-field="ingredient_id"]', row);
      select.addEventListener("change", () => {
        const item = [...dataFor("ingredients"), ...state.tempIngredients].find((entry) => String(entry.ingredient_id) === select.value);
        if (item && !q('[data-field="unite"]', row).value) q('[data-field="unite"]', row).value = item.unite_defaut || "";
      });
      row.addEventListener("click", (event) => {
        if (event.target.closest("[data-remove-ingredient]")) row.remove();
      });
      host.append(row);
    }

    function clearRecipeForm() {
      const form = q("#v3RecipeForm");
      if (!form) return;
      form.reset();
      q("#v3RecipeVersion").value = "1";
      q("#v3RecipeYear").value = String(new Date().getFullYear());
      q("#v3RecipeStatus").value = "brouillon";
      q("#v3RecipeSourceId").value = "";
      state.recipeSource = null;
      state.tempIngredients = [];
      q("#v3RecipeIngredients").replaceChildren();
      addRecipeIngredientRow();
      q("#v3RecipeFormTitle").textContent = "Nouvelle recette";
      showStatus("", "");
    }

    function beginRecipeVersion(recipeId) {
      const source = dataFor("recettes").find((item) => String(item.recette_id) === String(recipeId));
      if (!source) return;
      state.recipeSource = source;
      state.tempIngredients = [];
      const form = q("#v3RecipeForm");
      form.reset();
      const set = (key, value) => { const node = q("#v3Recipe" + key); if (node) node.value = value == null ? "" : String(value); };
      set("Name", source.nom);
      set("Code", source.parfum_code);
      set("Flavor", source.parfum_nom);
      set("Version", (Number(source.version) || 1) + 1);
      set("Year", source.annee_reference || new Date().getFullYear());
      set("Type", source.type_recette || "classique");
      set("Description", source.description);
      set("ReferenceVolume", source.volume_reference_l || 1);
      set("Sugar", source.sucre_cible_g_l);
      set("Dilution", source.dilution_cible_pct);
      set("FinalVolume", source.volume_final_cible_l);
      set("Maceration", source.temps_maceration_jours);
      set("SugarNote", source.niveau_sucre_note);
      set("SyrupNote", source.sirop_note);
      set("MakingNote", source.fabrication_note);
      set("TastingNote", source.degustation_note);
      set("Status", "brouillon");
      q("#v3RecipeSourceId").value = clean(source.recette_source_id) || clean(source.recette_id);
      q("#v3RecipeIngredients").replaceChildren();
      recipeLines(source.recette_id).forEach((line) => addRecipeIngredientRow(line));
      if (!recipeLines(source.recette_id).length) addRecipeIngredientRow();
      q("#v3RecipeFormTitle").textContent = "Nouvelle version de " + (source.nom || source.parfum_nom);
      q("#v3RecipeForm").scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function collectRecipeIngredients(recipeId, timestamp) {
      const rows = qa(".v3pIngredientRow", q("#v3RecipeIngredients"));
      const result = [];
      const newIngredients = new Map();
      rows.forEach((row, index) => {
        const ingredientId = clean(q('[data-field="ingredient_id"]', row).value);
        const ingredient = [...dataFor("ingredients"), ...state.tempIngredients].find((item) => String(item.ingredient_id) === ingredientId);
        const name = clean(ingredient?.nom);
        const quantity = number(q('[data-field="quantite_par_litre_rhum"]', row).value);
        const unit = clean(q('[data-field="unite"]', row).value);
        if (!ingredientId || !ingredient || !quantity || quantity <= 0 || !unit) throw new Error("Chaque ingrédient doit avoir une fiche, une quantité et une unité.");
        if (ingredient._localDraft) newIngredients.set(ingredientId, Object.fromEntries(Object.entries(ingredient).filter(([key]) => key !== "_localDraft")));
        result.push({
          recette_ingredient_id: id("RI"),
          recette_id: recipeId,
          ingredient_id: ingredientId,
          nom_ingredient: name,
          categorie: clean(ingredient.categorie),
          quantite_par_litre_rhum: quantity,
          unite: unit,
          ordre_affichage: index + 1,
          obligatoire: q('[data-field="obligatoire"]', row).checked,
          note: "",
          created_at: timestamp,
          updated_at: timestamp
        });
      });
      return { rows: result, ingredients: [...newIngredients.values()] };
    }

    async function saveRecipe(event) {
      event.preventDefault();
      if (state.loading) return;
      const session = currentSession();
      if (!session || session.user?.role !== "admin") return showStatus("Compte administrateur requis.", "error");
      const timestamp = nowIso();
      const recipeId = id("REC");
      const existingIngredients = collectRecipeIngredients(recipeId, timestamp);
      if (!existingIngredients.rows.length) return showStatus("Ajoute au moins un ingrédient à la recette.", "error");
      const versionValue = clean(q("#v3RecipeVersion").value) || "1";
      const sourceRoot = state.recipeSource
        ? (clean(state.recipeSource.recette_source_id) || clean(state.recipeSource.recette_id))
        : "";
      const duplicateVersion = dataFor("recettes").some((item) => {
        const sameRoot = sourceRoot
          ? (clean(item.recette_source_id) || clean(item.recette_id)) === sourceRoot
          : clean(item.parfum_code).toLocaleLowerCase() === clean(q("#v3RecipeCode").value).toLocaleLowerCase();
        return sameRoot && clean(item.version) === versionValue;
      });
      if (duplicateVersion) return showStatus("Cette version existe déjà pour cette recette. Choisis un autre numéro de version.", "error");
      const data = {
        recette_id: recipeId,
        nom: clean(q("#v3RecipeName").value),
        parfum_code: clean(q("#v3RecipeCode").value).toUpperCase(),
        parfum_nom: clean(q("#v3RecipeFlavor").value),
        version: versionValue,
        annee_reference: number(q("#v3RecipeYear").value) || new Date().getFullYear(),
        statut: clean(q("#v3RecipeStatus").value) || "brouillon",
        type_recette: clean(q("#v3RecipeType").value) || "classique",
        description: clean(q("#v3RecipeDescription").value),
        volume_reference_l: number(q("#v3RecipeReferenceVolume").value) || 1,
        sucre_cible_g_l: number(q("#v3RecipeSugar").value),
        dilution_cible_pct: number(q("#v3RecipeDilution").value),
        volume_final_cible_l: number(q("#v3RecipeFinalVolume").value),
        temps_maceration_jours: number(q("#v3RecipeMaceration").value),
        niveau_sucre_note: clean(q("#v3RecipeSugarNote").value),
        sirop_note: clean(q("#v3RecipeSyrupNote").value),
        fabrication_note: clean(q("#v3RecipeMakingNote").value),
        degustation_note: clean(q("#v3RecipeTastingNote").value),
        recette_source_id: clean(q("#v3RecipeSourceId").value),
        created_at: timestamp,
        updated_at: timestamp
      };
      if (!data.nom || !data.parfum_code || !data.parfum_nom) return showStatus("Complète le nom, le code parfum et le nom du parfum.", "error");
      const rows = [
        { table: "recettes", row: data, expected_revision: 0 },
        ...existingIngredients.ingredients.map((ingredient) => ({ table: "ingredients", row: ingredient, expected_revision: 0 })),
        ...existingIngredients.rows.map((row) => ({ table: "recettes_ingredients", row, expected_revision: 0 }))
      ];
      try {
        await saveLocalBundle("recipe", rows);
        clearRecipeForm();
        renderRecipes();
        showStatus("Recette enregistrée dans IndexedDB. Elle reste locale tant que l’écriture serveur V3 n’est pas activée.", "pending");
      } catch (error) {
        showStatus(error?.message || "Enregistrement local impossible.", "error");
      }
    }

    function addTempIngredient() {
      const name = clean(q("#v3NewIngredientName").value);
      const category = clean(q("#v3NewIngredientCategory").value) || "autre";
      const unit = clean(q("#v3NewIngredientUnit").value);
      if (!name || !unit) return showStatus("Indique le nom et l’unité de l’ingrédient.", "error");
      const timestamp = nowIso();
      const item = {
        ingredient_id: id("ING"),
        nom: name,
        categorie: category,
        unite_defaut: unit,
        fournisseur_defaut: clean(q("#v3NewIngredientSupplier").value),
        cout_unitaire_estime: number(q("#v3NewIngredientCost").value),
        actif: true,
        note: clean(q("#v3NewIngredientNote").value),
        created_at: timestamp,
        updated_at: timestamp,
        _localDraft: true
      };
      state.tempIngredients.push(item);
      const rows = qa(".v3pIngredientRow", q("#v3RecipeIngredients"));
      const target = rows.find((row) => !clean(q('[data-field="ingredient_id"]', row).value));
      if (target) {
        const select = q('[data-field="ingredient_id"]', target);
        select.innerHTML = ingredientOptions(item.ingredient_id);
        q('[data-field="unite"]', target).value = item.unite_defaut;
      }
      q("#v3NewIngredientForm").reset();
      showStatus("Ingrédient ajouté au brouillon de recette; il sera conservé avec elle.", "info");
    }

    function renderMaterials() {
      const materials = dataFor("matieres_premieres");
      const lots = sortNewest(dataFor("matieres_lots"), "date_achat");
      const active = lots.filter((lot) => clean(lot.statut) === "actif");
      q("#v3MaterialStats").innerHTML = [
        ["Matières référencées", materials.length],
        ["Lots actifs", active.length],
        ["Valeur restante estimée", money(active.reduce((sum, lot) => sum + (Number(lot.quantite_restante) || 0) * (Number(lot.cout_unitaire) || 0), 0))]
      ].map((item) => '<article class="v3pStat"><span>' + escapeHtml(item[0]) + '</span><strong>' + escapeHtml(item[1]) + '</strong></article>').join("");
      q("#v3MaterialLots").innerHTML = lots.length ? lots.map((lot) => {
        const material = materials.find((item) => String(item.matiere_id) === String(lot.matiere_id));
        const status = clean(lot.statut).toLocaleLowerCase();
        const canArchive = Number(lot.quantite_restante) === 0 &&
          Number.isSafeInteger(Number(lot._server_revision)) && Number(lot._server_revision) >= 1 &&
          clean(lot._v3_sync_state) !== "pending" &&
          !["archivee", "archivée", "archive"].includes(status);
        return '<article class="v3pCard v3pMaterialLotCard"><div><strong>' + escapeHtml(material?.nom || lot.nom_lot || "Lot") + '</strong><p>' +
          escapeHtml(lot.fournisseur || "Fournisseur non précisé") + " · " + escapeHtml(statusLabel(lot.statut)) +
          '</p><small>' + escapeHtml(qty(lot.quantite_restante)) + " " + escapeHtml(lot.unite || "") +
          " restant(s) · " + escapeHtml(money(lot.cout_unitaire)) + " / " + escapeHtml(lot.unite || "") + '</small></div>' +
          '<span>' + escapeHtml(money((Number(lot.quantite_restante) || 0) * (Number(lot.cout_unitaire) || 0))) + '</span>' +
          (canArchive ? '<button type="button" class="v3SaleButton ghost" data-material-lot-archive="' +
            escapeHtml(lot.lot_id) + '">Archiver le lot épuisé</button>' : '') + '</article>';
      }).join("") : '<p class="v3pEmpty">Aucun lot de matière en cache.</p>';
      q("#v3MaterialCatalog").innerHTML = materials.length ? materials.map((item) =>
        '<article class="v3pCard"><div><strong>' + escapeHtml(item.nom) + '</strong><p>' + escapeHtml(item.categorie || "—") +
        " · " + escapeHtml(item.unite_stock || "unité non précisée") + '</p></div><span>' +
        (item.actif === false ? "Inactif" : "Actif") + '</span></article>'
      ).join("") : '<p class="v3pEmpty">Aucune matière référencée.</p>';
    }

    async function saveMaterialLot(event) {
      event.preventDefault();
      const session = currentSession();
      if (!session || session.user?.role !== "admin") return showStatus("Compte administrateur requis.", "error");
      const name = clean(q("#v3MaterialName").value);
      const category = clean(q("#v3MaterialCategory").value);
      const unit = clean(q("#v3MaterialUnit").value);
      const initial = number(q("#v3LotInitialQty").value);
      const totalCost = number(q("#v3LotTotalCost").value);
      if (!name || !category || !unit || !initial || initial <= 0 || totalCost === null || totalCost < 0) {
        return showStatus("Complète le nom, la catégorie, l’unité, la quantité et le coût total du lot.", "error");
      }
      const timestamp = nowIso();
      const existing = dataFor("matieres_premieres").find((item) => clean(item.nom).toLocaleLowerCase() === name.toLocaleLowerCase());
      if (existing && (clean(existing.unite_stock).toLocaleLowerCase() !== unit.toLocaleLowerCase() || clean(existing.categorie).toLocaleLowerCase() !== category.toLocaleLowerCase())) {
        return showStatus("Cette matière existe déjà avec une autre catégorie ou unité. Utilise la fiche existante sans la redéfinir.", "error");
      }
      const materialId = existing?.matiere_id || id("MAT");
      const lotId = id("LOT");
      const unitCost = initial > 0 ? round6(totalCost / initial) : 0;
      const material = existing || {
        matiere_id: materialId,
        nom: name,
        categorie: category,
        unite_stock: unit,
        actif: true,
        note: "",
        created_at: timestamp,
        updated_at: timestamp
      };
      const lot = {
        lot_id: lotId,
        matiere_id: materialId,
        nom_lot: clean(q("#v3LotName").value) || name + " · " + dateIso(),
        categorie: category,
        fournisseur: clean(q("#v3LotSupplier").value),
        date_achat: clean(q("#v3LotDate").value) || dateIso(),
        quantite_initiale: initial,
        quantite_restante: initial,
        unite: unit,
        cout_total: round2(totalCost),
        cout_unitaire: unitCost,
        statut: "actif",
        facture_reference: clean(q("#v3LotInvoice").value),
        note: clean(q("#v3LotNote").value),
        created_at: timestamp,
        updated_at: timestamp
      };
      const movement = {
        mouvement_matiere_id: id("MM"),
        lot_id: lotId,
        matiere_id: materialId,
        type_mouvement: "achat",
        source_type: "achat_lot",
        source_id: lotId,
        quantite: initial,
        unite: unit,
        cout_unitaire_snapshot: unitCost,
        note: "Entrée initiale du lot",
        created_at: timestamp,
        updated_at: timestamp
      };
      const rows = [];
      if (!existing) rows.push({ table: "matieres_premieres", row: material, expected_revision: 0 });
      rows.push({ table: "matieres_lots", row: lot, expected_revision: 0 });
      rows.push({ table: "mouvements_matieres", row: movement, expected_revision: 0 });
      try {
        await saveLocalBundle("materials", rows);
        q("#v3MaterialLotForm").reset();
        q("#v3LotDate").value = dateIso();
        renderMaterials();
        showStatus("Lot et mouvement d’achat enregistrés dans IndexedDB; ils restent locaux tant que l’écriture Worker V3 n’est pas activée.", "pending");
      } catch (error) {
        showStatus(error?.message || "Enregistrement local impossible.", "error");
      }
    }

    async function archiveMaterialLot(lotId) {
      const lot = dataFor("matieres_lots").find((item) => String(item.lot_id) === String(lotId));
      if (!lot) return showStatus("Ce lot n’est plus présent dans le cache courant.", "error");
      let update;
      try { update = math.buildMaterialLotArchiveUpdate(lot, nowIso()); }
      catch (error) { return showStatus(error?.message || "Archivage du lot impossible.", "error"); }
      if (!globalThis.confirm("Archiver le lot épuisé « " + clean(lot.nom_lot || lot.lot_id) + " » ? Il restera dans l’historique.")) return;
      try {
        await saveLocalBundle("materials", [update]);
        renderMaterials();
        showStatus("Archivage ajouté à IndexedDB. La synchronisation Worker reste soumise au gate de préproduction.", "pending");
      } catch (error) {
        showStatus(error?.message || "Archivage local impossible.", "error");
      }
    }

    function confirmedLots() {
      return dataFor("matieres_lots").filter((lot) =>
        clean(lot.statut) === "actif" &&
        Number(lot.quantite_restante) > 0 &&
        Number(lot._server_revision) >= 1 &&
        clean(lot._v3_sync_state) !== "pending"
      );
    }

    function availableRecipeOptions(selected) {
      return '<option value="">Choisir une recette…</option>' + sortNewest(dataFor("recettes"), "updated_at")
        .filter((recipe) => clean(recipe.statut) !== "archivee")
        .map((recipe) => '<option value="' + escapeHtml(recipe.recette_id) + '"' +
          (String(recipe.recette_id) === String(selected || "") ? " selected" : "") + '>' +
          escapeHtml(recipe.nom || recipe.parfum_nom) + " · v" + escapeHtml(recipe.version || "1") + '</option>').join("");
    }

    function renderCuveeIngredientRows() {
      const recipe = dataFor("recettes").find((item) => String(item.recette_id) === String(q("#v3CuveeRecipe")?.value || ""));
      const host = q("#v3CuveeIngredients");
      if (!host) return;
      if (!recipe) {
        host.innerHTML = '<p class="v3pEmpty">Sélectionne une recette pour calculer les quantités.</p>';
        return;
      }
      const lines = recipeLines(recipe.recette_id);
      const ingredients = ingredientMap();
      const rum = number(q("#v3CuveeRumVolume").value) || 0;
      host.innerHTML = lines.map((line, index) => {
        const item = ingredients.get(String(line.ingredient_id));
        const planned = (Number(line.quantite_par_litre_rhum) || 0) * rum;
        return '<div class="v3pCuveeIngredientRow" data-line-id="' + escapeHtml(line.recette_ingredient_id) + '">' +
          '<div><strong>' + escapeHtml(line.nom_ingredient || item?.nom || "Ingrédient") + '</strong><small>' +
          escapeHtml(qty(Number(line.quantite_par_litre_rhum) || 0)) + " " + escapeHtml(line.unite || "") + " / L rhum · prévu " +
          '<span data-planned>' + escapeHtml(qty(planned)) + '</span> ' + escapeHtml(line.unite || "") + '</small></div>' +
          '<label><span>Quantité réelle</span><input data-actual type="number" min="0" step="any" value="' + escapeHtml(planned) + '" required /></label>' +
          '<input type="hidden" data-index value="' + index + '" /></div>';
      }).join("") || '<p class="v3pEmpty">Cette recette ne comporte pas d’ingrédient.</p>';
    }

    function renderGlobalMaterialRows() {
      const host = q("#v3CuveeMaterialRows");
      if (!host) return;
      const lots = confirmedLots();
      const options = '<option value="">Choisir un lot confirmé dans D1…</option>' + lots.map((lot) => {
        const material = dataFor("matieres_premieres").find((item) => String(item.matiere_id) === String(lot.matiere_id));
        return '<option value="' + escapeHtml(lot.lot_id) + '">' +
          escapeHtml(material?.nom || lot.nom_lot) + " · " + escapeHtml(qty(lot.quantite_restante)) + " " +
          escapeHtml(lot.unite) + " disponibles</option>";
      }).join("");
      const row = document.createElement("div");
      row.className = "v3pGlobalRow";
      row.innerHTML = '<label><span>Lot de matière</span><select data-lot>' + options + '</select></label>' +
        '<label><span>Quantité consommée</span><input data-quantity type="number" min="0.0001" step="any" value="" /></label>' +
        '<button type="button" class="v3SaleButton ghost" data-remove-global>Retirer</button>';
      row.addEventListener("click", (event) => { if (event.target.closest("[data-remove-global]")) row.remove(); });
      host.append(row);
    }

    function renderCuvees() {
      const select = q("#v3CuveeRecipe");
      const current = select.value;
      select.innerHTML = availableRecipeOptions(current);
      if (current && !dataFor("recettes").some((recipe) => String(recipe.recette_id) === current)) select.value = "";
      if (select.value) renderCuveeIngredientRows();
      else q("#v3CuveeIngredients").innerHTML = '<p class="v3pEmpty">Sélectionne une recette pour calculer les quantités.</p>';
      q("#v3CuveeDate").value = q("#v3CuveeDate").value || dateIso();
      q("#v3CuveeMode").textContent = confirmedLots().length
        ? confirmedLots().length + " lot(s) confirmés disponibles pour consommation."
        : "Aucun lot confirmé dans D1 : les lots locaux ne sont pas proposés pour éviter les débits concurrents.";
      const latest = sortNewest(dataFor("cuvees"), "date_lancement").slice(0, 8);
      q("#v3CuveeList").innerHTML = latest.length ? latest.map((batch) =>
        '<article class="v3pCard"><div class="v3pCardMain"><strong>' + escapeHtml(batch.nom || batch.parfum_nom) + '</strong><p>' +
        escapeHtml(batch.date_lancement || "—") + " · " + escapeHtml(statusLabel(batch.statut)) +
        '</p><small>' + escapeHtml(money(batch.cout_total)) + '</small></div>' + renderCuveeArchiveAction(batch) + '</article>'
      ).join("") : '<p class="v3pEmpty">Aucune cuvée en cache.</p>';
    }

    function renderCuveeArchiveAction(batch) {
      const status = clean(batch.statut).toLocaleLowerCase();
      if (["archivee", "archivée", "archive"].includes(status)) return '<span class="v3pCuveeArchived">Archivée</span>';
      const revision = Number(batch._server_revision);
      const isConfirmed = Number.isSafeInteger(revision) && revision > 0 && clean(batch._v3_sync_state) !== "pending";
      if (!isConfirmed) {
        return '<small class="v3pCuveeArchiveHint">Archivage après confirmation dans D1</small>';
      }
      return '<button type="button" class="v3SaleButton ghost" data-cuvee-archive="' +
        escapeHtml(batch.cuvee_id) + '">Archiver</button>';
    }

    async function archiveCuvee(cuveeId) {
      const session = currentSession();
      if (!session || session.user?.role !== "admin") return showStatus("Compte administrateur requis.", "error");
      const batch = dataFor("cuvees").find((item) => String(item.cuvee_id) === String(cuveeId));
      if (!batch) return showStatus("Cette cuvée n’est plus disponible dans le cache.", "error");
      let update;
      try { update = math.buildCuveeArchiveUpdate(batch, nowIso()); }
      catch (error) {
        return showStatus(error?.message || "Archivage impossible.", "pending");
      }
      try {
        await saveLocalBundle("cuvee", [update]);
        renderCuvees();
        showStatus("Archivage conservé dans IndexedDB avec la révision D1 " + update.expected_revision + ". Aucun mouvement de matière n’a été rejoué; la synchronisation serveur reste verrouillée.", "pending");
      } catch (error) {
        showStatus(error?.message || "Archivage local impossible.", "error");
      }
    }

    async function saveCuvee(event) {
      event.preventDefault();
      const session = currentSession();
      if (!session || session.user?.role !== "admin") return showStatus("Compte administrateur requis.", "error");
      const recipe = dataFor("recettes").find((item) => String(item.recette_id) === String(q("#v3CuveeRecipe").value));
      if (!recipe) return showStatus("Choisis une recette disponible dans le cache.", "error");
      const rumVolume = number(q("#v3CuveeRumVolume").value);
      if (!rumVolume || rumVolume <= 0) return showStatus("Le volume de rhum doit être supérieur à zéro.", "error");
      const timestamp = nowIso();
      const cuveeId = id("CUV");
      const materialEntries = new Map();
      for (const row of qa(".v3pGlobalRow", q("#v3CuveeMaterialRows"))) {
        const lotId = clean(q("[data-lot]", row).value);
        const quantity = number(q("[data-quantity]", row).value);
        if (!lotId && !quantity) continue;
        if (!lotId || !quantity || quantity <= 0) return showStatus("Chaque consommation de matière doit avoir un lot et une quantité positive.", "error");
        materialEntries.set(lotId, (materialEntries.get(lotId) || 0) + quantity);
      }
      const lots = new Map(confirmedLots().map((lot) => [String(lot.lot_id), lot]));
      let globalCost = 0;
      const consumeRows = [];
      const movementRows = [];
      const lotUpdates = [];
      for (const [lotId, quantity] of materialEntries) {
        const lot = lots.get(lotId);
        if (!lot || quantity > Number(lot.quantite_restante)) return showStatus("Un lot sélectionné n’a plus assez de stock confirmé.", "error");
        const timestampNow = nowIso();
        const material = dataFor("matieres_premieres").find((item) => String(item.matiere_id) === String(lot.matiere_id));
        const unitCost = Number(lot.cout_unitaire) || 0;
        const total = round2(quantity * unitCost);
        globalCost += total;
        const consumeId = id("CM");
        consumeRows.push({
          conso_id: consumeId,
          cuvee_id: cuveeId,
          lot_id: lotId,
          matiere_id: String(lot.matiere_id),
          nom_matiere: clean(material?.nom || lot.nom_lot),
          categorie: clean(lot.categorie),
          quantite_consommee: quantity,
          unite: clean(lot.unite),
          cout_unitaire_snapshot: unitCost,
          cout_total_impute: total,
          note: "",
          created_at: timestamp,
          updated_at: timestamp
        });
        movementRows.push({
          mouvement_matiere_id: id("MM"),
          lot_id: lotId,
          matiere_id: String(lot.matiere_id),
          type_mouvement: "consommation_cuvee",
          source_type: "cuvee",
          source_id: cuveeId,
          quantite: -quantity,
          unite: clean(lot.unite),
          cout_unitaire_snapshot: unitCost,
          note: "Consommation pour " + clean(q("#v3CuveeName").value || recipe.nom || recipe.parfum_nom),
          created_at: timestamp,
          updated_at: timestamp
        });
        const updatedLot = {
          ...Object.fromEntries(Object.entries(lot).filter(([key]) => key !== "_server_revision" && key !== "_v3_sync_state")),
          quantite_restante: round6(Number(lot.quantite_restante) - quantity),
          statut: Number(lot.quantite_restante) - quantity <= 0 ? "epuise" : "actif",
          updated_at: timestampNow
        };
        lotUpdates.push({ table: "matieres_lots", row: updatedLot, expected_revision: Number(lot._server_revision) || 0 });
      }
      const actualRows = [];
      let specificCost = 0;
      const ingredientLookup = ingredientMap();
      for (const row of qa(".v3pCuveeIngredientRow", q("#v3CuveeIngredients"))) {
        const lineId = clean(row.dataset.lineId);
        const line = dataFor("recettes_ingredients").find((item) => String(item.recette_ingredient_id) === lineId);
        if (!line) return showStatus("Une ligne de recette n’est plus disponible.", "error");
        const actual = number(q("[data-actual]", row).value);
        if (actual === null || actual < 0) return showStatus("Les quantités réelles d’ingrédients doivent être positives ou nulles.", "error");
        const ingredient = ingredientLookup.get(String(line.ingredient_id));
        const unitCost = number(ingredient?.cout_unitaire_estime);
        const sameUnit = clean(line.unite).toLocaleLowerCase() === clean(ingredient?.unite_defaut).toLocaleLowerCase();
        const hasCost = unitCost !== null && unitCost >= 0 && sameUnit;
        const costTotal = hasCost ? round2(actual * unitCost) : 0;
        specificCost += costTotal;
        actualRows.push({
          cuvee_ingredient_id: id("CI"),
          cuvee_id: cuveeId,
          ingredient_id: clean(line.ingredient_id),
          nom_ingredient: clean(line.nom_ingredient || ingredient?.nom),
          categorie: clean(line.categorie || ingredient?.categorie),
          quantite_prevue: round6((Number(line.quantite_par_litre_rhum) || 0) * rumVolume),
          quantite_reelle: actual,
          unite: clean(line.unite),
          cout_total_reel: costTotal,
          fournisseur: clean(ingredient?.fournisseur_defaut),
          date_achat: "",
          note: hasCost ? "" : "Coût unitaire manquant ou unité différente; estimation à compléter.",
          created_at: timestamp,
          updated_at: timestamp
        });
      }
      const format = clean(q("#v3CuveeFormat").value).toLowerCase();
      const count50Input = number(q("#v3CuveeBottles50").value) || 0;
      const count20Input = number(q("#v3CuveeBottles20").value) || 0;
      let bottles;
      try { bottles = math.bottleCounts(format, count50Input, count20Input); }
      catch (error) { return showStatus(error.message, "error"); }
      const totalCost = round2(specificCost + globalCost);
      const price50 = number(q("#v3CuveePrice50").value) || 0;
      const price20 = number(q("#v3CuveePrice20").value) || 0;
      const timestampIso = nowIso();
      const finalVolume = number(q("#v3CuveeFinalVolume").value);
      const dilution = number(q("#v3CuveeDilution").value);
      const losses = number(q("#v3CuveeLoss").value) || 0;
      const cuvee = {
        cuvee_id: cuveeId,
        recette_id: String(recipe.recette_id),
        recette_source_id: clean(recipe.recette_source_id) || String(recipe.recette_id),
        nom: clean(q("#v3CuveeName").value) || clean(recipe.nom || recipe.parfum_nom) + " · " + (q("#v3CuveeYear").value || new Date().getFullYear()),
        parfum_code: clean(recipe.parfum_code),
        parfum_nom: clean(recipe.parfum_nom),
        version: clean(recipe.version || "1"),
        annee_production: number(q("#v3CuveeYear").value) || new Date().getFullYear(),
        type_cuvee: clean(q("#v3CuveeType").value) || "nouvelle",
        statut: "brouillon",
        date_lancement: clean(q("#v3CuveeDate").value) || dateIso(),
        date_filtration: "",
        date_mise_bouteille: "",
        volume_rhum_l: rumVolume,
        volume_final_estime_l: finalVolume,
        volume_final_reel_l: finalVolume,
        dilution_pct_estimee: dilution,
        dilution_pct_reelle: dilution,
        pertes_l: losses,
        nombre_bouteilles_50: bottles.bottles50,
        nombre_bouteilles_20: bottles.bottles20,
        nombre_bouteilles_total: bottles.total,
        cout_ingredients_specifiques: round2(specificCost),
        cout_matieres_globales: round2(globalCost),
        cout_total: totalCost,
        cout_unitaire_50_estime: bottles.bottles50 ? round2(totalCost / bottles.bottles50) : 0,
        cout_unitaire_20_estime: bottles.bottles20 ? round2(totalCost / bottles.bottles20) : 0,
        prix_vente_50_ttc: price50,
        prix_vente_20_ttc: price20,
        marge_brute_50_estimee: bottles.bottles50 && price50 ? round2(price50 - totalCost / bottles.bottles50) : 0,
        marge_brute_20_estimee: bottles.bottles20 && price20 ? round2(price20 - totalCost / bottles.bottles20) : 0,
        note_fabrication: clean(q("#v3CuveeMakingNote").value),
        note_degustation: clean(q("#v3CuveeTastingNote").value),
        created_at: timestampIso,
        updated_at: timestampIso,
        closed_at: ""
      };
      if (finalVolume !== null && finalVolume < 0) return showStatus("Le volume final ne peut pas être négatif.", "error");
      const rows = [
        { table: "cuvees", row: cuvee, expected_revision: 0 },
        ...actualRows.map((row) => ({ table: "cuvees_ingredients_reels", row, expected_revision: 0 })),
        ...consumeRows.map((row) => ({ table: "cuvees_matieres_consommees", row, expected_revision: 0 })),
        ...movementRows.map((row) => ({ table: "mouvements_matieres", row, expected_revision: 0 })),
        ...lotUpdates
      ];
      try {
        math.assertBundleRows(rows, 40);
        await saveLocalBundle("cuvee", rows);
        q("#v3CuveeForm").reset();
        q("#v3CuveeYear").value = String(new Date().getFullYear());
        q("#v3CuveeDate").value = dateIso();
        q("#v3CuveeFormat").dispatchEvent(new Event("change"));
        q("#v3CuveeMaterialRows").replaceChildren();
        q("#v3CuveeIngredients").innerHTML = '<p class="v3pEmpty">Sélectionne une recette pour calculer les quantités.</p>';
        await readLocal();
        renderCuvees();
        showStatus("Cuvée et consommations enregistrées atomiquement dans IndexedDB. La synchronisation serveur reste verrouillée.", "pending");
      } catch (error) {
        showStatus(error?.message || "Enregistrement local impossible.", "error");
      }
    }

    async function saveLocalBundle(bundleType, rows) {
      math.assertBundleRows(rows, 40);
      const session = currentSession();
      if (!state.storage || !session || session.user?.role !== "admin") throw new Error("Une session administrateur est requise.");
      const timestamp = nowIso();
      const operation = {
        operation_id: "production:" + uuid(),
        type: "production.save",
        user_id: String(session.user.user_id || ""),
        state: "pending",
        created_at: timestamp,
        next_attempt_at: timestamp,
        attempts: 0,
        last_error: ""
      };
      await state.storage.persistProductionBundle({ bundle_type: bundleType, rows }, operation);
      await readLocal();
    }

    function bind() {
      if (!enabled) {
        q("#v3ProductionLocalError").hidden = false;
        return;
      }
      q("#v3ProductionRefresh").addEventListener("click", loadData);
      q("#v3ProductionDeniedLogout").addEventListener("click", () => globalThis.LugdurumV3Auth.logout());
      q("#v3RecipeSearch")?.addEventListener("input", renderRecipes);
      q("#v3RecipeForm")?.addEventListener("submit", saveRecipe);
      q("#v3RecipeNew")?.addEventListener("click", clearRecipeForm);
      q("#v3AddRecipeIngredient")?.addEventListener("click", () => addRecipeIngredientRow());
      q("#v3NewIngredientSubmit")?.addEventListener("click", addTempIngredient);
      q("#v3RecipeList")?.addEventListener("click", (event) => {
        const button = event.target.closest("[data-recipe-version]");
        if (button) beginRecipeVersion(button.dataset.recipeVersion);
      });
      q("#v3MaterialLotForm")?.addEventListener("submit", saveMaterialLot);
      q("#v3MaterialLots")?.addEventListener("click", (event) => {
        const button = event.target.closest("[data-material-lot-archive]");
        if (button && !button.disabled) archiveMaterialLot(button.dataset.materialLotArchive);
      });
      q("#v3CuveeForm")?.addEventListener("submit", saveCuvee);
      q("#v3CuveeList")?.addEventListener("click", (event) => {
        const button = event.target.closest("[data-cuvee-archive]");
        if (button) archiveCuvee(button.dataset.cuveeArchive);
      });
      q("#v3CuveeRecipe")?.addEventListener("change", renderCuveeIngredientRows);
      q("#v3CuveeRumVolume")?.addEventListener("input", () => {
        const volume = number(q("#v3CuveeRumVolume").value) || 0;
        qa(".v3pCuveeIngredientRow").forEach((row) => {
          const line = dataFor("recettes_ingredients").find((item) => String(item.recette_ingredient_id) === row.dataset.lineId);
          const plan = (Number(line?.quantite_par_litre_rhum) || 0) * volume;
          q("[data-planned]", row).textContent = qty(plan);
        });
      });
      q("#v3CuveeFormat")?.addEventListener("change", () => {
        const format = clean(q("#v3CuveeFormat").value).toLowerCase();
        q("#v3CuveeBottles20").closest("label").hidden = !format.includes("mixte") && !format.includes("20");
        q("#v3CuveeBottles50").closest("label").hidden = !format.includes("mixte") && !format.includes("50");
      });
      q("#v3CuveeAddMaterial")?.addEventListener("click", renderGlobalMaterialRows);
      window.addEventListener("lugdurum-v3-auth-change", (event) => {
        if (event.detail?.authenticated) loadData();
        else {
          q("#v3ProductionApp").hidden = true;
          q("#v3ProductionDenied").hidden = true;
          setSource("Connecte-toi pour charger les données.");
        }
      });
      if (globalThis.LugdurumV3Auth?.isAuthenticated?.()) loadData();
    }

    function start() {
      if (page === "recipes") {
        q("#v3RecipeYear").value = String(new Date().getFullYear());
        q("#v3RecipeVersion").value = "1";
        q("#v3RecipeStatus").value = "brouillon";
        addRecipeIngredientRow();
      }
      if (page === "materials") q("#v3LotDate").value = dateIso();
      if (page === "cuvees") {
        q("#v3CuveeYear").value = String(new Date().getFullYear());
        q("#v3CuveeDate").value = dateIso();
        q("#v3CuveeFormat").dispatchEvent(new Event("change"));
      }
      bind();
      if (page === "cuvees") q("#v3CuveeFormat").dispatchEvent(new Event("change"));
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
  })();
})();
