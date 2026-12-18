(() => {
  "use strict";

  const API_ORIGIN = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
  const byId = (id) => document.getElementById(id);
  const countFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
  const moneyFormat = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const channelLabels = { MARCHES: "Marchés", CAVISTES: "Cavistes", WIX: "Ventes internet" };
  let filters = { year: "ALL", channel: "ALL", format: "ALL", search: "" };
  let loadSequence = 0;
  let detailSequence = 0;
  let searchTimer = null;
  let selectedProduct = null;
  let detailOffset = 0;

  const setStatus = (message, isError = false) => {
    const node = byId("productStatsNotice");
    node.textContent = message;
    node.classList.toggle("isError", isError);
    node.setAttribute("role", isError ? "alert" : "status");
  };

  const money = (cents) => moneyFormat.format((Number(cents) || 0) / 100);
  const number = (value) => countFormat.format(Number(value) || 0);
  const element = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = String(value);
    return node;
  };

  function isV3Page() {
    const localHosts = new Set(["localhost", "127.0.0.1"]);
    return Boolean(window.LugdurumV3Config && new URLSearchParams(location.search).get("backend") === "v3" &&
      (window.LugdurumV3PreprodHost === true || localHosts.has(String(location.hostname || "").toLowerCase())));
  }

  function syncButtonStates() {
    document.querySelectorAll("[data-channel]").forEach((button) => {
      const active = button.dataset.channel === filters.channel;
      button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll("[data-format]").forEach((button) => {
      const active = button.dataset.format === filters.format;
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function syncPeriodControls() {
    const allYears = filters.year === "ALL";
    byId("productFrom").disabled = !allYears;
    byId("productTo").disabled = !allYears;
    if (!allYears) {
      byId("productFrom").value = "";
      byId("productTo").value = "";
    }
  }

  function buildQuery({ includeSearch = true } = {}) {
    const params = new URLSearchParams();
    params.set("year", filters.year);
    params.set("channel", filters.channel);
    params.set("format", filters.format);
    if (filters.year === "ALL") {
      if (byId("productFrom").value) params.set("from", byId("productFrom").value);
      if (byId("productTo").value) params.set("to", byId("productTo").value);
    }
    if (includeSearch && filters.search) params.set("search", filters.search);
    return params;
  }

  async function getJson(path) {
    const auth = window.LugdurumV3Auth;
    if (!auth?.isAuthenticated?.() || auth.getSession()?.offline) throw new Error("offline_or_session_missing");
    const token = await auth.getAccessToken();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    let response;
    try {
      response = await fetch(API_ORIGIN + path, {
        method: "GET", mode: "cors", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        headers: { accept: "application/json", authorization: "Bearer " + token }, signal: controller.signal
      });
    } finally {
      clearTimeout(timeoutId);
    }
    let payload = null;
    try { payload = await response.json(); } catch { /* The finite error state below covers invalid JSON. */ }
    if (!response.ok || payload?.ok !== true) {
      const error = new Error(String(payload?.error || "request_failed"));
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function setEmpty(node, message) {
    node.replaceChildren(element("p", "v3ProductEmpty", message));
  }

  function renderYears(years) {
    const select = byId("productYear");
    const previous = filters.year;
    const options = [new Option("Toutes les années", "ALL"), ...years.map((year) => new Option(year, year))];
    select.replaceChildren(...options);
    const currentYear = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric" }).format(new Date());
    filters.year = previous !== "ALL" && years.includes(previous) ? previous :
      (years.includes(currentYear) ? currentYear : (years[0] || "ALL"));
    select.value = filters.year;
    syncPeriodControls();
  }

  function renderFormats(formats) {
    const root = byId("productFormatSummary");
    root.replaceChildren();
    if (!formats.length) {
      setEmpty(root, "Aucune vente produit sur cette période.");
      return;
    }
    formats.forEach((row) => {
      const card = element("article", "v3ProductFormatCard");
      const format = Number(String(row.format_cl || "").replace(",", "."));
      card.append(element("span", "", format === 50 ? "Bouteilles 50 cL" : format === 20 ? "20 cL / coffrets" : (row.format_cl ? `${row.format_cl} cL` : "Autres formats")));
      card.append(element("strong", "", `${number(row.quantite)} unité${Number(row.quantite) === 1 ? "" : "s"}`));
      card.append(element("small", "", money(row.ca_cents)));
      root.append(card);
    });
  }

  function renderProducts(products, summary) {
    byId("productTotalQty").textContent = number(summary.quantite);
    byId("productTotalRevenue").textContent = money(summary.ca_cents);
    byId("productReferenceCount").textContent = number(summary.reference_count);
    byId("productTopProduct").textContent = products.length ? (products[0].parfum_nom || products[0].parfum_code || products[0].sku_id) : "—";
    renderFormats(summary.formats || []);
    const root = byId("productRows");
    root.replaceChildren();
    if (!products.length) {
      setEmpty(root, "Aucune vente produit ne correspond aux filtres sélectionnés.");
      return;
    }
    const groups = [
      { format: 50, title: "Bouteilles 50 cL", eyebrow: "Bouteilles" },
      { format: 20, title: "20 cL / coffrets", eyebrow: "Petits formats et coffrets" },
      { format: 0, title: "Autres formats", eyebrow: "Références spécifiques" }
    ].map((group) => ({ ...group, products: products.filter((product) => {
      const format = Number(String(product.format_cl || "0").replace(",", "."));
      return group.format === 0 ? ![20, 50].includes(format) : format === group.format;
    }) })).filter((group) => group.products.length);

    let rank = 0;
    groups.forEach((group) => {
      const panel = element("section", "productVisualGroup");
      const header = element("div", "productVisualGroupHeader");
      const heading = element("div", "");
      heading.append(element("p", "sectionEyebrow", group.eyebrow));
      heading.append(element("h2", "", group.title));
      const total = element("div", "productGroupTotals");
      total.append(element("strong", "", number(group.products.reduce((sum, product) => sum + Number(product.quantite || 0), 0))));
      total.append(element("span", "", "unités"));
      header.append(heading, total);
      const list = element("div", "productVisualList");
      const maxQty = Math.max(...group.products.map((product) => Number(product.quantite) || 0), 0);
      group.products.forEach((product) => {
        rank += 1;
        const code = String(product.parfum_code || "").trim();
        const imageUrl = /^[a-z0-9_-]{1,60}$/i.test(code) ? `./assets/parfums/${encodeURIComponent(code.toLowerCase())}.webp` : "";
        const button = element("button", `productVisualRow${imageUrl ? " hasImage" : ""}`);
        button.type = "button";
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-label", `${product.parfum_nom || product.parfum_code || product.sku_id}, ${number(product.quantite)} unités vendues, détail`);
        button.dataset.productKey = product.sku_id;
        button.dataset.productFormat = product.format_cl || "0";
        if (imageUrl) button.style.setProperty("--product-image", `url("${imageUrl}")`);
        const media = element("span", "productVisualMedia");
        media.setAttribute("aria-hidden", "true");
        const medal = element("span", "productVisualRank", rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`);
        media.append(medal);
        const main = element("span", "productVisualMain");
        const title = element("span", "productVisualTitle");
        title.append(element("strong", "", product.parfum_code || product.sku_id));
        title.append(element("span", "", product.parfum_nom || product.sku_id));
        const bar = element("span", "productVisualBar");
        bar.setAttribute("aria-hidden", "true");
        const progress = element("span", "");
        progress.style.width = `${maxQty ? Math.max(4, Math.min(100, Math.round((Number(product.quantite || 0) / maxQty) * 100))) : 0}%`;
        bar.append(progress);
        const footer = element("span", "productVisualFooter");
        footer.append(element("span", "productVisualRevenue", money(product.ca_cents)));
        main.append(title, bar, footer);
        const quantity = element("strong", "productVisualQty", number(product.quantite));
        button.append(media, main, quantity);
        button.addEventListener("click", () => openDetails(product));
        list.append(button);
      });
      panel.append(header, list);
      root.append(panel);
    });
  }

  async function loadStats() {
    if (!window.LugdurumV3Auth?.isAuthenticated?.()) {
      setStatus("Connecte-toi avec le compte administrateur de préproduction pour consulter les agrégats.");
      return;
    }
    const session = window.LugdurumV3Auth.getSession();
    if (session?.user?.role !== "admin") {
      setStatus("Cette vue statistique est réservée au compte administrateur de préproduction.", true);
      return;
    }
    if (session.offline) {
      setStatus("Les statistiques sont calculées par D1 et ne sont pas disponibles hors ligne. Aucune lecture des historiques locaux n’est lancée.", true);
      return;
    }
    const requestId = ++loadSequence;
    const refresh = byId("productRefresh");
    refresh.disabled = true;
    setStatus("Calcul des agrégats dans D1…");
    try {
      const payload = await getJson("/api/v3/product-stats?" + buildQuery().toString());
      if (requestId !== loadSequence) return;
      if (payload.period?.year === null && filters.year !== "ALL") return;
      const previousYear = filters.year;
      if (Array.isArray(payload.years)) renderYears(payload.years);
      if (filters.year !== previousYear) {
        void loadStats();
        return;
      }
      renderProducts(payload.products || [], payload.summary || { quantite: 0, ca_cents: 0, reference_count: 0, formats: [] });
      const notices = ["Agrégats calculés dans D1. Les lignes de tickets et les données client ne sont pas téléchargées."];
      if (!payload.wix_available) notices.push("Les tables Wix ne sont pas disponibles dans le schéma D1 courant ; les canaux terrain et cavistes restent consultables.");
      if (payload.summary?.products_truncated) notices.push("La liste est limitée aux 500 premières références ; affine la recherche pour trouver un produit.");
      setStatus(notices.join(" "));
    } catch (error) {
      if (requestId !== loadSequence) return;
      const message = error.status === 403 ? "Cette vue statistique est réservée au compte administrateur de préproduction." :
        error.status === 404 ? "Le Worker de développement n’a pas encore cette route statistique. Le paquet V3 local est prêt, mais le Worker doit recevoir ce jalon avant la lecture distante." :
        error.message === "offline_or_session_missing" ? "Session absente ou hors ligne. Reconnecte-toi au Worker de développement." :
        "Les statistiques produits sont temporairement indisponibles. Réessaie après vérification du Worker et de D1.";
      setEmpty(byId("productRows"), message);
      setStatus(message, true);
    } finally {
      if (requestId === loadSequence) refresh.disabled = false;
    }
  }

  function detailQuery(product, offset) {
    const params = buildQuery({ includeSearch: false });
    params.set("sku", product.sku_id);
    params.set("sku_format", product.format_cl || "0");
    params.set("limit", "50");
    params.set("offset", String(offset));
    return params;
  }

  function formatDate(value) {
    const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : "Date non renseignée";
  }

  function appendDetailRows(rows) {
    const content = byId("productDetailsContent");
    rows.forEach((row) => {
      const article = element("article", "v3ProductDetailRow");
      const event = element("div", "");
      const eventLabel = row.channel === "MARCHES" ? (row.event_name || (row.event_id ? `Évènement (${row.event_id})` : "Évènement non identifié")) :
        (channelLabels[row.channel] || "Canal inconnu");
      event.append(element("strong", "", eventLabel));
      event.append(element("span", "", `${formatDate(row.date)} · ${channelLabels[row.channel] || row.channel}`));
      const numbers = element("div", "v3ProductDetailNumbers");
      numbers.append(element("strong", "", number(row.quantite)));
      numbers.append(element("span", "", money(row.ca_cents)));
      article.append(event, numbers);
      content.append(article);
    });
  }

  async function loadDetails({ append = false } = {}) {
    if (!selectedProduct) return;
    const requestId = ++detailSequence;
    const more = byId("productDetailsMore");
    more.disabled = true;
    if (!append) {
      detailOffset = 0;
      more.hidden = true;
      setEmpty(byId("productDetailsContent"), "Lecture de l’agrégat produit dans D1…");
    }
    try {
      const payload = await getJson("/api/v3/product-stats/details?" + detailQuery(selectedProduct, detailOffset).toString());
      if (requestId !== detailSequence || !byId("productDetailsDialog").open) return;
      const content = byId("productDetailsContent");
      if (!append) {
        content.replaceChildren();
        const summary = element("div", "v3ProductDetailSummary");
        const quantity = element("article", "");
        quantity.append(element("span", "", "Unités vendues"), element("strong", "", number(payload.summary?.quantite)));
        const revenue = element("article", "");
        revenue.append(element("span", "", "CA produits"), element("strong", "", money(payload.summary?.ca_cents)));
        summary.append(quantity, revenue);
        content.append(summary);
      }
      if (!payload.rows?.length && !append) content.append(element("p", "", "Aucun détail sur cette période."));
      appendDetailRows(payload.rows || []);
      detailOffset = payload.page?.next_offset ?? detailOffset;
      more.hidden = !payload.page?.has_more;
      if (payload.page?.has_more) more.dataset.nextOffset = String(payload.page.next_offset);
      more.setAttribute("aria-label", payload.page?.has_more ? "Afficher les journées suivantes" : "Toutes les journées sont affichées");
    } catch (error) {
      if (requestId !== detailSequence) return;
      const message = error.status === 404 ? "La route de détail statistique doit être publiée sur le Worker de développement avant ce parcours." :
        "Le détail des ventes est indisponible. Ferme la fenêtre et réessaie.";
      if (!append) setEmpty(byId("productDetailsContent"), message);
      else byId("productDetailsContent").append(element("p", "v3ProductStatsNotice isError", message));
      more.hidden = true;
    } finally {
      if (requestId === detailSequence) more.disabled = false;
    }
  }

  function openDetails(product) {
    selectedProduct = product;
    byId("productDetailsTitle").textContent = `${product.parfum_nom || product.parfum_code || product.sku_id} · ${product.format_cl || "format non renseigné"} cL`;
    byId("productDetailsDialog").showModal();
    byId("productDetailsContent").scrollTop = 0;
    void loadDetails();
  }

  function bindFilters() {
    byId("productYear").addEventListener("change", () => {
      filters.year = byId("productYear").value;
      syncPeriodControls();
      void loadStats();
    });
    ["productFrom", "productTo"].forEach((id) => byId(id).addEventListener("change", () => void loadStats()));
    document.querySelectorAll("[data-channel]").forEach((button) => button.addEventListener("click", () => {
      filters.channel = button.dataset.channel;
      syncButtonStates();
      void loadStats();
    }));
    document.querySelectorAll("[data-format]").forEach((button) => button.addEventListener("click", () => {
      filters.format = button.dataset.format;
      syncButtonStates();
      void loadStats();
    }));
    byId("productSearch").addEventListener("input", () => {
      filters.search = byId("productSearch").value.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => void loadStats(), 280);
    });
    byId("productRefresh").addEventListener("click", () => void loadStats());
    byId("productDetailsClose").addEventListener("click", () => byId("productDetailsDialog").close());
    byId("productDetailsMore").addEventListener("click", () => void loadDetails({ append: true }));
    byId("productDetailsDialog").addEventListener("close", () => { selectedProduct = null; detailSequence += 1; });
  }

  if (!isV3Page()) {
    byId("productStatsOutside").hidden = false;
    return;
  }
  byId("productStatsOutside").hidden = true;
  byId("v3ProductStatsContent").hidden = false;
  bindFilters();
  syncButtonStates();
  window.addEventListener("lugdurum-v3-auth-change", (event) => {
    if (event.detail?.authenticated) void loadStats();
    else {
      loadSequence += 1;
      setStatus("Session fermée. Reconnecte-toi pour charger les agrégats produits.");
    }
  });
  window.addEventListener("online", () => { if (window.LugdurumV3Auth?.isAuthenticated?.()) void loadStats(); });
  setStatus("Connecte-toi pour charger les agrégats produits depuis D1.");
  if (window.LugdurumV3Auth?.isAuthenticated?.()) void loadStats();
})();
