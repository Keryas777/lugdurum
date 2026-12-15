(() => {
  "use strict";
  const API_ORIGIN = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
  const byId = (id) => document.getElementById(id);
  const number = new Intl.NumberFormat("fr-FR");
  const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const CACHE_PREFIX = "v3:hourly-stats:v1:";
  let snapshot = null;
  let metric = "cents";
  let selectedHour = null;
  let requestSequence = 0;

  const isV3Page = () => {
    const localHosts = new Set(["localhost", "127.0.0.1"]);
    return Boolean(window.LugdurumV3Config &&
      new URLSearchParams(location.search).get("backend") === "v3" &&
      (window.LugdurumV3PreprodHost === true || localHosts.has(String(location.hostname || "").toLowerCase())));
  };
  const idb = () => {
    try { return window.LugdurumStorageV3?.create?.() || null; } catch { return null; }
  };
  const cacheKey = (userId, from, to, type) => CACHE_PREFIX +
    [userId, from || "all", to || "all", type || "all"].map(encodeURIComponent).join(":");
  const isSnapshot = (value, userId, filters) => Boolean(value &&
    value.user_id === String(userId) && value.filters?.from === filters.from &&
    value.filters?.to === filters.to && value.filters?.type === filters.type &&
    Array.isArray(value.bins) && value.bins.length === 24 &&
    value.bins.every((bin, hour) => Number(bin.hour) === hour && Number.isSafeInteger(Number(bin.cents)) && Number.isSafeInteger(Number(bin.count))) &&
    Number.isSafeInteger(Number(value.summary?.cents)) && Number.isSafeInteger(Number(value.summary?.count)) &&
    Number.isSafeInteger(Number(value.summary?.excluded)) && Array.isArray(value.types) &&
    Number.isFinite(Date.parse(String(value.cached_at || ""))));
  const getCached = async (userId, filters) => {
    const storage = idb();
    if (!storage?.get) return null;
    try {
      const row = await storage.get("sync_meta", cacheKey(userId, filters.from, filters.to, filters.type));
      return isSnapshot(row?.value, userId, filters) ? row.value : null;
    } catch { return null; }
  };
  const putCached = async (userId, filters, data) => {
    const storage = idb();
    if (!storage?.putMeta) return;
    const value = { ...data, user_id: String(userId), filters, cached_at: new Date().toISOString() };
    await storage.putMeta(cacheKey(userId, filters.from, filters.to, filters.type), value);
    if (!storage.getAll || !storage.deleteMeta) return;
    try {
      const prefix = CACHE_PREFIX + encodeURIComponent(String(userId)) + ":";
      const rows = (await storage.getAll("sync_meta"))
        .filter(row => String(row?.key || "").startsWith(prefix))
        .sort((a,b) => Date.parse(String(b?.value?.cached_at || "")) - Date.parse(String(a?.value?.cached_at || "")));
      await Promise.all(rows.slice(12).map(row => storage.deleteMeta(row.key)));
    } catch { /* La suppression des anciennes vues reste une optimisation best effort. */ }
  };
  const filters = () => ({
    from: byId("hoursFrom").value || "",
    to: byId("hoursTo").value || "",
    type: byId("hoursType").value || ""
  });
  const showStatus = (message, error = false) => {
    const node = byId("hoursStatus");
    node.textContent = message;
    node.classList.toggle("isError", error);
    node.setAttribute("role", error ? "alert" : "status");
  };
  const interval = hour => hour + "h – " + (hour + 1) + "h";

  function renderTypes(types, selected) {
    const select = byId("hoursType");
    const options = [new Option("Tous les types", "")];
    for (const item of types) {
      const value = String(item.type_evenement || "").trim();
      if (value) options.push(new Option(String(item.label || value), value));
    }
    select.replaceChildren(...options);
    select.value = options.some(option => option.value === selected) ? selected : "";
  }

  function detail(bin, totalCents) {
    const node = byId("hoursDetail");
    node.hidden = !bin;
    node.replaceChildren();
    if (!bin) return;
    const title = document.createElement("strong");
    title.textContent = interval(bin.hour);
    node.append(title);
    for (const text of [
      money.format(bin.cents / 100) + " · " + number.format(bin.count) + " transactions",
      "Panier moyen : " + (bin.count ? money.format(Math.round(bin.cents / bin.count) / 100) : "—"),
      "Part du CA : " + (totalCents ? new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 2 }).format(bin.cents / totalCents) : "—")
    ]) {
      const line = document.createElement("div");
      line.textContent = text;
      node.append(line);
    }
  }

  function drawChart(data) {
    const target = byId("hoursChart");
    target.replaceChildren();
    const active = data.bins.filter(bin => bin.count > 0);
    if (!active.length) {
      target.textContent = "Aucune vente horodatée sur cette période.";
      return;
    }
    const bins = data.bins.slice(active[0].hour, active[active.length - 1].hour + 1);
    const ns = "http://www.w3.org/2000/svg";
    const node = (tag, attrs, value, parent) => {
      const item = document.createElementNS(ns, tag);
      for (const [key, val] of Object.entries(attrs)) item.setAttribute(key, String(val));
      if (value !== undefined) item.textContent = value;
      parent?.append(item);
      return item;
    };
    const width = 360, left = 43, right = 356, baseline = 188, top = 28;
    const value = bin => metric === "cents" ? bin.cents / 100 : bin.count;
    const maximum = Math.max(1, ...bins.map(value));
    const raw = maximum / 5, magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = Math.max(1, ([1, 2, 2.5, 5, 10].find(item => item >= raw / magnitude) || 10) * magnitude);
    const ceiling = Math.ceil(maximum / step) * step;
    const svg = node("svg", { viewBox: "0 0 " + width + " 222", role: "group",
      "aria-label": metric === "cents" ? "Chiffre d’affaires par tranche horaire" : "Transactions par tranche horaire" }, undefined, target);
    const y = number => baseline - (baseline - top) * number / ceiling;
    for (let tick = 0; tick <= Math.round(ceiling / step); tick += 1) {
      const amount = tick * step;
      node("line", { x1: left, x2: right, y1: y(amount), y2: y(amount), stroke: "#d9cdbb", "stroke-dasharray": "3 3" }, undefined, svg);
      node("text", { x: left - 4, y: y(amount) + 3, "text-anchor": "end", "font-size": 9, fill: "#776a59" }, number.format(amount), svg);
    }
    const barWidth = (right - left) / bins.length;
    bins.forEach(bin => {
      const x = left + (bin.hour - bins[0].hour + .5) * barWidth;
      const amount = value(bin);
      const isPeak = bin.hour === data.bestHour;
      const group = node("g", { class: "hoursBar", role: "button", tabindex: 0,
        "aria-label": interval(bin.hour) + ", " + money.format(bin.cents / 100) + ", " + number.format(bin.count) + " transactions",
        "aria-pressed": selectedHour === bin.hour }, undefined, svg);
      node("rect", { x: x - barWidth / 2, y: top, width: barWidth, height: baseline - top + 29, fill: "transparent" }, undefined, group);
      node("rect", { class: "hoursRect", x: x - barWidth * .38, y: y(amount), width: barWidth * .76,
        height: baseline - y(amount), rx: 2, fill: isPeak ? "#3f6f4f" : "#a88f68" }, undefined, group);
      for (const [hour, yy] of [[bin.hour, 201], [bin.hour + 1, 213]]) {
        node("text", { x, y: yy, "text-anchor": "middle", "font-size": bins.length > 17 ? 8 : 10,
          fill: isPeak ? "#3f6f4f" : "#1f1b16", "font-weight": isPeak ? "bold" : "normal" }, hour + "h", group);
      }
      if (isPeak) node("text", { x: Math.min(right - 24, Math.max(left + 24, x)), y: y(amount) - 6,
        "text-anchor": "middle", "font-size": 10, "font-weight": "bold", fill: "#3f6f4f" },
        number.format(Math.round(amount)) + (metric === "cents" ? " €" : ""), group);
      const choose = () => {
        selectedHour = bin.hour;
        target.querySelectorAll(".hoursBar").forEach(item => item.setAttribute("aria-pressed", String(item === group)));
        detail(bin, data.summary.cents);
      };
      group.addEventListener("click", choose);
      group.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(); }
      });
    });
  }

  function render(data, filters, status) {
    snapshot = data;
    const best = data.summary.count
      ? data.bins.reduce((previous, bin) => bin[metric] > previous[metric] ? bin : previous)
      : null;
    data.bestHour = best?.hour ?? null;
    byId("hoursPanel").hidden = false;
    byId("hoursPeriod").textContent = filters.from || filters.to
      ? (filters.from || "Début") + " au " + (filters.to || "Aujourd’hui")
      : "Toutes les dates";
    byId("hoursHeading").textContent = metric === "cents" ? "Chiffre d’affaires par heure" : "Transactions par heure";
    byId("hoursTotal").textContent = metric === "cents" ? money.format(data.summary.cents / 100) : number.format(data.summary.count);
    byId("hoursBest").textContent = best ? interval(best.hour) : "—";
    byId("hoursAverage").textContent = data.summary.count ? money.format(Math.round(data.summary.cents / data.summary.count) / 100) : "—";
    byId("hoursExcluded").textContent = data.summary.excluded
      ? number.format(data.summary.excluded) + " écritures historiques, sans heure exploitable ou avec montant invalide exclues."
      : "Ventes terrain validées et payées uniquement.";
    drawChart(data);
    detail(selectedHour === null ? null : data.bins[selectedHour], data.summary.cents);
    showStatus(status);
  }

  async function loadStats() {
    const auth = window.LugdurumV3Auth;
    const session = auth?.getSession?.();
    const content = byId("v3HoursContent");
    const panel = byId("hoursPanel");
    const refresh = byId("hoursRefresh");
    if (!auth?.isAuthenticated?.() || !session) return;
    if (session.user?.role !== "admin") {
      content.hidden = true;
      panel.hidden = true;
      showStatus("Cette vue statistique est réservée au compte administrateur de préproduction.", true);
      return;
    }
    const currentFilters = filters();
    if (currentFilters.from && currentFilters.to && currentFilters.from > currentFilters.to) {
      panel.hidden = true;
      showStatus("La date de début doit précéder la date de fin.", true);
      return;
    }
    const requestId = ++requestSequence;
    refresh.disabled = true;
    const cached = await getCached(session.user.user_id, currentFilters);
    if (requestId !== requestSequence) return;
    if (session.offline || navigator.onLine === false) {
      if (cached) {
        render(cached, currentFilters, "Cache IndexedDB · actualisé le " +
          new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" }).format(Date.parse(cached.cached_at)) +
          ". Les agrégats peuvent être périmés.");
        renderTypes(cached.types, currentFilters.type);
      } else {
        panel.hidden = true;
        showStatus("Aucun agrégat correspondant n’est en cache sur cet appareil. Reconnecte-toi pour charger cette période.", true);
      }
      refresh.disabled = false;
      return;
    }
    showStatus("Lecture des agrégats dans D1…");
    const params = new URLSearchParams();
    if (currentFilters.from) params.set("from", currentFilters.from);
    if (currentFilters.to) params.set("to", currentFilters.to);
    if (currentFilters.type) params.set("type", currentFilters.type);
    try {
      const token = await auth.getAccessToken();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      let response;
      try {
        response = await fetch(API_ORIGIN + "/api/v3/hourly-sales-stats" + (params.toString() ? "?" + params.toString() : ""), {
          method: "GET", mode: "cors", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
          headers: { accept: "application/json", authorization: "Bearer " + token }, signal: controller.signal
        });
      } finally { clearTimeout(timeout); }
      let payload = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (requestId !== requestSequence) return;
      if (!response.ok || payload?.ok !== true || payload.source !== "d1_aggregate" ||
          payload.bins?.length !== 24 || !payload.summary ||
          !Number.isSafeInteger(Number(payload.summary.cents)) ||
          !Number.isSafeInteger(Number(payload.summary.count)) ||
          !Number.isSafeInteger(Number(payload.summary.excluded))) {
        throw Object.assign(new Error(String(payload?.error || "invalid_response")), { status: response.status });
      }
      const result = {
        bins: payload.bins.map((bin, hour) => ({ hour, cents: Number(bin.cents), count: Number(bin.count) })),
        summary: { cents: Number(payload.summary.cents), count: Number(payload.summary.count), excluded: Number(payload.summary.excluded) },
        types: Array.isArray(payload.types) ? payload.types : []
      };
      if (result.bins.some((bin, hour) => bin.hour !== hour || !Number.isSafeInteger(bin.cents) ||
          bin.cents < 0 || !Number.isSafeInteger(bin.count) || bin.count < 0)) throw new Error("invalid_bins");
      renderTypes(result.types, currentFilters.type);
      selectedHour = null;
      render(result, currentFilters, "Données D1 · agrégats calculés côté serveur. Aucun ticket individuel n’est chargé.");
      try { await putCached(session.user.user_id, currentFilters, result); } catch { /* La lecture réseau reste utilisable si IndexedDB refuse le cache. */ }
    } catch (error) {
      if (requestId !== requestSequence) return;
      if (error.status === 403) showStatus("Cette vue statistique est réservée au compte administrateur de préproduction.", true);
      else if (error.status === 404) showStatus("La route des statistiques horaires doit être publiée sur le Worker de développement.", true);
      else if (cached) {
        render(cached, currentFilters, "Worker indisponible · cache IndexedDB actualisé le " +
          new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" }).format(Date.parse(cached.cached_at)) + ".");
        renderTypes(cached.types, currentFilters.type);
      } else showStatus("Les statistiques horaires sont indisponibles. Vérifie la connexion puis réessaie.", true);
      if (!cached) panel.hidden = true;
    } finally {
      if (requestId === requestSequence) refresh.disabled = false;
    }
  }

  function setPeriod(from, to, type) {
    byId("hoursFrom").value = from;
    byId("hoursTo").value = to;
    if (type !== undefined) byId("hoursType").value = type;
    selectedHour = null;
    void loadStats();
  }

  function init() {
    if (!isV3Page()) {
      byId("hoursOutside").hidden = false;
      return;
    }
    byId("hoursOutside").hidden = true;
    byId("v3HoursContent").hidden = false;
    for (const id of ["hoursFrom", "hoursTo", "hoursType"]) byId(id).addEventListener("change", () => {
      selectedHour = null;
      void loadStats();
    });
    byId("hoursAll").addEventListener("click", () => setPeriod("", "", ""));
    byId("hoursYear").addEventListener("click", () => {
      const year = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric" }).format(new Date());
      setPeriod(year + "-01-01", year + "-12-31", "");
    });
    byId("hoursNoel").addEventListener("click", () => setPeriod("2026-11-28", "2026-12-13", "MARCHE_DE_NOEL"));
    for (const [id, value] of [["hoursRevenue", "cents"], ["hoursTickets", "count"]]) {
      byId(id).addEventListener("click", () => {
        metric = value;
        selectedHour = null;
        byId("hoursRevenue").setAttribute("aria-pressed", String(metric === "cents"));
        byId("hoursTickets").setAttribute("aria-pressed", String(metric === "count"));
        if (snapshot) render(snapshot, filters(), byId("hoursStatus").textContent);
      });
    }
    byId("hoursRefresh").addEventListener("click", () => void loadStats());
    window.addEventListener("lugdurum-v3-auth-change", event => {
      if (event.detail?.authenticated) void loadStats();
      else {
        requestSequence += 1;
        byId("hoursPanel").hidden = true;
        showStatus("Session fermée. Reconnecte-toi pour lire les agrégats horaires.");
      }
    });
    window.addEventListener("online", () => { if (window.LugdurumV3Auth?.isAuthenticated?.()) void loadStats(); });
    showStatus("Connecte-toi pour lire les agrégats horaires depuis D1.");
    if (window.LugdurumV3Auth?.isAuthenticated?.()) void loadStats();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
