/* Objectif collectif partagé entre Accueil et Vente. Aucune écriture métier. */
(() => {
  "use strict";
  const qs = selector => document.querySelector(selector);
  const api = () => window.LugdurumAPI || null;
  const V3_COLLECTIVE_GOAL_PREVIEW = Boolean(
    window.LugdurumV3Config?.environment === "development" &&
    window.LugdurumV3Config?.modules?.collectiveGoal === "v3" &&
    new URLSearchParams(window.location.search || "").get("backend") === "v3" &&
    (window.LugdurumV3PreprodHost === true || ["localhost", "127.0.0.1"].includes(String(window.location.hostname || "").toLowerCase()))
  );
  const getPendingWritesCount = () => {
    try { return Number(api()?.getPendingWritesCount?.()) || 0; }
    catch { return 0; }
  };
  let pendingWritesCountFromSyncEvent = null;
  const getCurrentPendingWritesCount = () =>
    pendingWritesCountFromSyncEvent ?? getPendingWritesCount();

  const COLLECTIVE_GOAL = {
    id: "noel-2026",
    targets: [15000, 17500, 20000],
    cacheKey: "lugdurum_collective_goal_cache_v1"
  };
  let initialized = false;
  let canRefresh = () => true;
  let lastPayload = null;
  let collectiveGoalRequest = null;
  let collectiveGoalRefreshPending = false;
  let collectiveGoalTimer = null;
  let lastCollectiveGoalAmount = null;
  let highestCollectiveGoalMilestone = 0;

  const readCollectiveGoalCache = () => {
    if (V3_COLLECTIVE_GOAL_PREVIEW) return null;
    try {
      const raw = localStorage.getItem(COLLECTIVE_GOAL.cacheKey);
      const value = raw ? JSON.parse(raw) : null;
      if (!value || !Number.isFinite(Number(value.amount))) return null;
      highestCollectiveGoalMilestone = Math.max(0, Number(value.milestone) || 0);
      lastCollectiveGoalAmount = Number(value.amount);
      return value;
    } catch {
      return null;
    }
  };

  const collectiveGoalSellerIds = ["U_ANTHONY", "U_JEROME", "U_WILL"];
  const collectiveGoalSellerFormat = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
  const collectiveGoalProgressFormat = new Intl.NumberFormat("fr-FR", {
    style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 2
  });
  const normalizeCollectiveGoalContributions = (value) => {
    if (!value || !collectiveGoalSellerIds.every(id => typeof value[id] === "number" && Number.isFinite(value[id]))) return null;
    return Object.fromEntries(collectiveGoalSellerIds.map(id => [id, value[id]]));
  };
  const normalizeCollectiveGoalTargets = (value) => {
    if (!Array.isArray(value) || !value.length) return null;
    const targets = value.map(Number);
    if (targets.some((target, index) => !Number.isFinite(target) || target <= 0 || (index > 0 && target <= targets[index - 1]))) return null;
    return targets;
  };
  const getV3GoalCacheKey = (userId) =>
    "v3:collective-goal:v1:" + encodeURIComponent(String(userId || "").trim());

  const readV3GoalCache = async () => {
    const userId = String(window.LugdurumV3Auth?.getSession?.()?.user?.user_id || "").trim();
    const storageApi = window.LugdurumStorageV3;
    if (!V3_COLLECTIVE_GOAL_PREVIEW || !userId || typeof storageApi?.create !== "function") return null;
    try {
      const entry = await storageApi.create().get("sync_meta", getV3GoalCacheKey(userId));
      const value = entry?.value;
      const savedAt = Date.parse(String(value?.cached_at || ""));
      const payload = value?.payload;
      if (String(value?.user_id || "") !== userId || !payload ||
          !Number.isFinite(savedAt) || savedAt > Date.now() + 5 * 60 * 1000 ||
          Date.now() - savedAt > 7 * 24 * 60 * 60 * 1000 ||
          !Number.isFinite(Number(payload.amount))) return null;
      return payload;
    } catch { return null; }
  };

  const saveV3GoalCache = async (payload) => {
    const userId = String(window.LugdurumV3Auth?.getSession?.()?.user?.user_id || "").trim();
    const storageApi = window.LugdurumStorageV3;
    if (!V3_COLLECTIVE_GOAL_PREVIEW || !userId || typeof storageApi?.create !== "function") return false;
    const amount = Number(payload?.amount);
    if (!Number.isFinite(amount)) return false;
    const compactPayload = {
      available: true,
      goal_id: COLLECTIVE_GOAL.id,
      amount,
      contributions: normalizeCollectiveGoalContributions(payload.contributions),
      daily_contributions: normalizeCollectiveGoalContributions(payload.daily_contributions),
      daily_date: /^\d{4}-\d{2}-\d{2}$/.test(String(payload.daily_date || "")) ? String(payload.daily_date) : "",
      updated_at: String(payload.updated_at || ""),
      targets: normalizeCollectiveGoalTargets(payload.targets) || [...COLLECTIVE_GOAL.targets]
    };
    try {
      await storageApi.create().putMeta(getV3GoalCacheKey(userId), {
        user_id: userId,
        cached_at: new Date().toISOString(),
        payload: compactPayload
      });
      return true;
    } catch { return false; }
  };

  const saveCollectiveGoalCache = (amount, updatedAt, milestone, contributions, dailyContributions, dailyDate, targets) => {
    if (V3_COLLECTIVE_GOAL_PREVIEW) return;
    try {
      localStorage.setItem(COLLECTIVE_GOAL.cacheKey, JSON.stringify({
        amount: Number(amount) || 0,
        contributions: normalizeCollectiveGoalContributions(contributions),
        daily_contributions: normalizeCollectiveGoalContributions(dailyContributions),
        daily_date: /^\d{4}-\d{2}-\d{2}$/.test(String(dailyDate || "")) ? dailyDate : "",
        updated_at: updatedAt || "",
        milestone: Math.max(highestCollectiveGoalMilestone, milestone || 0),
        targets: normalizeCollectiveGoalTargets(targets)
      }));
    } catch {
      // Le total reste affichable en mémoire si le cache compact ne peut pas être écrit.
    }
  };

  const renderCollectiveGoal = (payload, { cached = false, animate = false } = {}) => {
    const amountNode = qs("#collectiveGoalAmount");
    const fill = qs("#collectiveGoalFill");
    const progress = qs("#collectiveGoalProgress");
    const percentNode = qs("#collectiveGoalPercent");
    const targetNode = qs("#collectiveGoalTarget");
    const indexNode = qs("#collectiveGoalIndex");
    const markerNode = qs("#collectiveGoalMilestones");
    const remainingNode = qs("#collectiveGoalRemaining");
    const syncNode = qs("#collectiveGoalSyncState");
    const panel = qs("#collectiveGoal");
    if (!amountNode || !fill || !progress || !percentNode || !remainingNode || !panel) return;

    const contributions = normalizeCollectiveGoalContributions(payload?.contributions);
    const daily = normalizeCollectiveGoalContributions(payload?.daily_contributions);
    const dateParts = new Intl.DateTimeFormat("fr-CA", { timeZone:"Europe/Paris", year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(new Date());
    const today = ["year","month","day"].map(type=>dateParts.find(part=>part.type===type)?.value||"").join("-");
    const hasCurrentDaily = daily && payload?.daily_date === today;
    const dailyTotalNode = qs("#collectiveGoalDailyTotal");
    if (dailyTotalNode) dailyTotalNode.textContent = hasCurrentDaily
      ? collectiveGoalSellerFormat.format(collectiveGoalSellerIds.reduce((cents, id) => cents + Math.round(daily[id] * 100), 0) / 100)
      : "—";
    collectiveGoalSellerIds.forEach(id => {
      const node = qs("#collectiveGoalSeller_" + id);
      if (node) node.textContent = contributions ? collectiveGoalSellerFormat.format(contributions[id]) : "—";
      const dailyNode = qs("#collectiveGoalDaily_" + id);
      if (dailyNode) dailyNode.textContent = hasCurrentDaily
        ? "(" + collectiveGoalSellerFormat.format(daily[id]) + ")" : "(—)";
    });
    if (contributions) {
      const details = qs("#collectiveGoalDetails");
      if (details) collectiveGoalSellerIds
        .map((id, index) => ({ id, index, amount: contributions[id], row: qs('[data-seller-id="' + id + '"]')?.closest(".collectiveGoalSeller") }))
        .filter(seller => seller.row)
        .sort((a, b) => b.amount - a.amount || a.index - b.index)
        .forEach(seller => details.insertBefore(seller.row, qs("#collectiveGoalTotalDetails")));
    }
    const amount = payload?.amount == null ? NaN : Number(payload.amount);
    if (!Number.isFinite(amount)) {
      amountNode.textContent = "—";
      percentNode.textContent = "—";
      if (targetNode) targetNode.textContent = "—";
      if (indexNode) indexNode.textContent = "Objectif —/—";
      if (markerNode) markerNode.replaceChildren();
      remainingNode.textContent = "Total indisponible";
      progress.setAttribute("aria-valuenow", "0");
      progress.setAttribute("aria-valuemax", "0");
      progress.setAttribute("aria-valuetext", "Total collectif indisponible");
      fill.style.width = "0%";
      progress.querySelectorAll(".collectiveGoalMarker").forEach(marker => marker.remove());
      syncNode.textContent = cached ? "Dernier total connu" : "Serveur indisponible";
      panel.classList.remove("is-pulse", "is-double-shine", "is-halo", "is-complete");
      return;
    }

    const safeAmount = Math.max(0, amount);
    const targets = normalizeCollectiveGoalTargets(payload?.targets) || COLLECTIVE_GOAL.targets;
    const amountText = collectiveGoalProgressFormat.format(safeAmount);
    amountNode.textContent = amountText;
    if (!targets) {
      percentNode.textContent = "—";
      if (targetNode) targetNode.textContent = "—";
      if (indexNode) indexNode.textContent = "Objectifs indisponibles";
      if (markerNode) markerNode.replaceChildren();
      progress.setAttribute("aria-valuenow", "0");
      progress.setAttribute("aria-valuemax", "0");
      progress.setAttribute("aria-valuetext", "Montant cumulé : " + amountText + ". Objectifs indisponibles.");
      fill.style.width = "0%";
      progress.querySelectorAll(".collectiveGoalMarker").forEach(marker => marker.remove());
      remainingNode.textContent = "Montants conservés · objectifs à actualiser";
      syncNode.textContent = cached ? "Dernier total connu" : "Configuration des objectifs indisponible";
      panel.classList.remove("is-pulse", "is-double-shine", "is-halo", "is-complete");
      return;
    }
    let targetIndex = 0;
    while (targetIndex < targets.length - 1 && safeAmount >= targets[targetIndex]) targetIndex += 1;
    const activeTarget = targets[targetIndex];
    const percent = Math.floor(safeAmount / activeTarget * 100);
    const ratio = safeAmount / targets[targets.length - 1];
    const visiblePercent = Math.min(100, ratio * 100);
    const complete = targetIndex === targets.length - 1 && safeAmount >= activeTarget;
    const activeIndex = targetIndex + 1;
    const targetFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
    if (targetNode) targetNode.textContent = targetFormat.format(activeTarget) + " €";
    if (indexNode) indexNode.textContent = `Objectif ${activeIndex}/${targets.length}`;
    percentNode.textContent = `${percent} %`;
    progress.setAttribute("aria-valuenow", String(Math.min(safeAmount, targets[targets.length - 1])));
    progress.setAttribute("aria-valuemax", String(targets[targets.length - 1]));
    progress.setAttribute("aria-valuetext", `${amountText} sur ${targetFormat.format(activeTarget)} € — objectif ${activeIndex}/${targets.length}, ${percent} %`);
    fill.style.width = `${visiblePercent}%`;
    const previousTargets = targets.slice(0, targetIndex);
    if (markerNode) {
      markerNode.replaceChildren(...previousTargets.map(target => {
        const label = document.createElement("span");
        label.className = "collectiveGoalMilestone is-reached";
        label.textContent = targetFormat.format(target) + " €";
        return label;
      }));
      const track = qs("#collectiveGoalProgress");
      if (track) {
        track.querySelectorAll(".collectiveGoalMarker").forEach(marker => marker.remove());
        targets.slice(0, -1).forEach((target, index) => {
          const marker = document.createElement("span");
          marker.className = "collectiveGoalMarker" + (targetIndex > index ? " is-reached" : "");
          marker.dataset.target = String(target);
          marker.setAttribute("aria-hidden", "true");
          marker.style.left = `${target / targets[targets.length - 1] * 100}%`;
          track.appendChild(marker);
        });
      }
    }
    remainingNode.textContent = complete
      ? "Félicitations ! Le dernier objectif est atteint 🎉"
      : `${collectiveGoalProgressFormat.format(activeTarget - safeAmount)} restants`;
    syncNode.textContent = getCurrentPendingWritesCount() > 0
      ? cached ? "Total précédent · ventes à synchroniser" : "Ventes en attente de synchronisation"
      : cached ? "Dernier total connu" : "";

    panel.classList.toggle("is-complete", complete);
    panel.classList.remove("is-pulse", "is-double-shine", "is-halo");

    let milestone = 0;
    if (complete) milestone = 100;
    else if (ratio >= 0.75) milestone = 75;
    else if (ratio >= 0.5) milestone = 50;
    else if (ratio >= 0.25) milestone = 25;

    const crossedMilestone = milestone > highestCollectiveGoalMilestone;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (animate && lastCollectiveGoalAmount !== null && safeAmount > lastCollectiveGoalAmount &&
        crossedMilestone && !reducedMotion) {
      if (milestone === 25) panel.classList.add("is-pulse");
      if (milestone === 50) panel.classList.add("is-double-shine");
      if (milestone === 75) panel.classList.add("is-halo");
      if (milestone === 100) {
        panel.classList.add("is-complete");
        const confetti = qs("#collectiveGoalConfetti");
        if (confetti) {
          confetti.replaceChildren();
          for (let index = 0; index < 12; index += 1) {
            const piece = document.createElement("span");
            piece.setAttribute("aria-hidden", "true");
            piece.style.cssText = "position:absolute;left:" + (5 + Math.random() * 90) +
              "%;top:-3px;width:5px;height:7px;background:hsl(" + Math.floor(Math.random() * 360) +
              " 85% 65%);transform:rotate(" + Math.floor(Math.random() * 180) +
              "deg);animation:collectiveGoalConfetti 1.4s ease-out forwards;";
            confetti.appendChild(piece);
          }
          window.setTimeout(() => confetti.replaceChildren(), 1600);
        }
      }
    }
    highestCollectiveGoalMilestone = Math.max(highestCollectiveGoalMilestone, milestone);

    lastCollectiveGoalAmount = safeAmount;
    lastPayload = payload;
    if (!cached) {
      if (V3_COLLECTIVE_GOAL_PREVIEW) void saveV3GoalCache(payload);
      else saveCollectiveGoalCache(safeAmount, payload.updated_at || "", highestCollectiveGoalMilestone,
        contributions, payload.daily_contributions, payload.daily_date, targets);
    }
  };

  const renderOfflineCollectiveGoal = () => {
    const cached = lastPayload || readCollectiveGoalCache();
    if (cached) renderCollectiveGoal(cached, { cached: true });
  };

  const refreshCollectiveGoal = async ({ force = false } = {}) => {
    if (!initialized || document.visibilityState === "hidden" || !canRefresh()) return;
    const offlineSession = V3_COLLECTIVE_GOAL_PREVIEW &&
      window.LugdurumV3Auth?.getSession?.()?.offline === true;
    if (offlineSession || !navigator.onLine) {
      if (V3_COLLECTIVE_GOAL_PREVIEW) {
        const cached = await readV3GoalCache();
        if (cached) renderCollectiveGoal(cached, { cached: true });
        else renderCollectiveGoal(null);
      } else {
        renderOfflineCollectiveGoal();
      }
      return;
    }
    if (collectiveGoalRequest) {
      if (force) collectiveGoalRefreshPending = true;
      return collectiveGoalRequest;
    }
    if (typeof api()?.getCollectiveGoal !== "function") {
      renderCollectiveGoal(null);
      return;
    }

    collectiveGoalRequest = Promise.resolve().then(() => api().getCollectiveGoal(
      { goal_id: COLLECTIVE_GOAL.id },
      V3_COLLECTIVE_GOAL_PREVIEW ? { backend: "v3" } : {}
    ))
      .then((payload) => {
        const normalized = payload?.goal || payload?.data || payload;
        if (!normalized || normalized.available === false || normalized.amount == null || !Number.isFinite(Number(normalized.amount))) {
          throw new Error("Total collectif invalide.");
        }
        const previous = lastCollectiveGoalAmount;
        renderCollectiveGoal(normalized, {
          animate: previous !== null && Number(normalized.amount) > previous,
          cached: false
        });
      })
      .catch(async () => {
        const cached = lastPayload || (V3_COLLECTIVE_GOAL_PREVIEW
          ? await readV3GoalCache()
          : readCollectiveGoalCache());
        if (cached) renderCollectiveGoal(cached, { cached: true });
        else renderCollectiveGoal(null);
      })
      .finally(() => {
        collectiveGoalRequest = null;
        if (collectiveGoalRefreshPending) {
          collectiveGoalRefreshPending = false;
          refreshCollectiveGoal({ force: true });
        }
      });

    return collectiveGoalRequest;
  };

  const startCollectiveGoalRefresh = () => {
    if (collectiveGoalTimer !== null) window.clearInterval(collectiveGoalTimer);
    collectiveGoalTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshCollectiveGoal();
    }, 30000);
  };

  const initCollectiveGoalSellerModal = () => {
    const overlay = qs("#sellerGoalOverlay"), content = qs("#sellerGoalContent");
    if (!overlay || !content) return;
    const sellers = {
      U_ANTHONY: { name:"Anthony", avatar:"./assets/avatars/anthony.webp" },
      U_JEROME: { name:"Jérôme", avatar:"./assets/avatars/jerome.webp" },
      U_WILL: { name:"William", avatar:"./assets/avatars/william.webp" }
    };
    const collectiveId = "collective";
    const periodControls = overlay.querySelector(".sellerGoalPeriod");
    const avatar = qs("#sellerGoalAvatar");
    let sellerId = "", periodKey = "daily", payload = null, requestSeq = 0, timer = null, opener = null;
    let loading = false, refreshQueued = false;
    const money = value => collectiveGoalSellerFormat.format(Number(value) || 0);
    const escape = value => String(value ?? "").replace(/[&<>\"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
    const loadCollective = async () => {
      // Reuse the production read-only seller endpoint; never show a partial total.
      const ids = Object.keys(sellers);
      const responses = await Promise.all(ids.map(async id => {
        const response = await api().getCollectiveGoalSellerDetails(
          {goal_id:COLLECTIVE_GOAL.id,seller_id:id},
          V3_COLLECTIVE_GOAL_PREVIEW ? { backend: "v3" } : {}
        );
        const data = response?.data || response?.goal || response;
        const total = data?.periods?.total;
        if (data?.available === false || data?.seller_id !== id ||
            (data.goal_id && data.goal_id !== COLLECTIVE_GOAL.id) ||
            !total || !Array.isArray(total.products) ||
            !["revenue","card","cash","other"].every(key => typeof total[key] === "number" && Number.isFinite(total[key])) ||
            ![50,20].every(format => typeof total.bottles?.[format] === "number" && Number.isFinite(total.bottles[format]))) {
          throw new Error("Détail vendeur incomplet.");
        }
        return total;
      }));
      const cents = { revenue:0, card:0, cash:0, other:0 };
      const bottles = { "50":0, "20":0 };
      const products = new Map();
      for (const total of responses) {
        for (const key of Object.keys(cents)) cents[key] += Math.round(total[key] * 100);
        for (const format of [50,20]) bottles[format] += total.bottles[format];
        for (const p of total.products) {
          const format = Number(p.format_cl), code = String(p.code || "").trim();
          const quantity = Number(p.quantity);
          if (![50,20].includes(format) || !code || !Number.isFinite(quantity) || quantity <= 0) throw new Error("Produit invalide.");
          const key = format + "|" + code;
          const previous = products.get(key);
          if (previous) previous.quantity += quantity;
          else products.set(key, { format_cl:format, code, name:String(p.name || code), quantity });
        }
      }
      const moneyTotals = Object.fromEntries(Object.entries(cents).map(([key,value]) => [key,value/100]));
      return { seller_id:collectiveId, periods:{ total:{ ...moneyTotals, bottles, products:[...products.values()] } } };
    };
    const render = () => {
      const model = payload?.periods?.[periodKey];
      if (!model) {
        content.innerHTML = sellerId === collectiveId
          ? '<p class="saleDetailsNotice">Total des trois vendeurs indisponible. Aucun total partiel affiché. Réessayez lorsque la connexion sera rétablie.</p>'
          : '<p class="saleDetailsNotice">Données détaillées indisponibles. Réessayez lorsque la connexion sera rétablie.</p>';
        return;
      }
      const amount = Number(model.revenue) || 0;
      const parts = [50,20].map(format => {
        const products = (model.products || []).filter(p => Number(p.format_cl) === format)
          .sort((a,b) => Number(b.quantity)-Number(a.quantity) || String(a.name).localeCompare(String(b.name),"fr"));
        const rows = products.map(p => '<li class="saleDetailsProductRow"><span class="saleDetailsProductName"><span class="saleDetailsProductCode">'+escape(p.code)+'</span><span>'+escape(p.name)+'</span></span><strong>×'+(Number(p.quantity)||0)+'</strong></li>').join("");
        return '<section class="sellerGoalFormat '+(format===20?'is20':'')+'"><h3><span>'+format+' cL</span><span class="sellerGoalBottleCount">'+(Number(model.bottles?.[String(format)])||0)+' bouteilles</span></h3>'+(rows?'<ul class="saleDetailsList saleDetailsProductList">'+rows+'</ul>':'<p>Aucune bouteille vendue sur cette période.</p>')+'</section>';
      }).join("");
      const periodLabel = periodKey === "daily"
        ? "Journée du " + new Intl.DateTimeFormat("fr-FR", { timeZone:"Europe/Paris", day:"numeric", month:"long", year:"numeric" }).format(new Date(payload.daily_date + "T12:00:00"))
        : sellerId === collectiveId ? "Les 3 vendeurs · Toutes les journées de l’objectif" : "Toutes les journées de l’objectif";
      content.innerHTML = '<p class="saleDetailsSubtitleDate">'+escape(periodLabel)+'</p><p class="sellerGoalRevenueLabel">Chiffre d’affaires encaissé</p><div class="sellerGoalRevenue">'+money(amount)+'</div><div class="sellerGoalPayGrid"><div class="sellerGoalPayCard"><span>Carte bancaire</span><strong>'+money(model.card)+'</strong></div><div class="sellerGoalPayCard"><span>Espèces</span><strong>'+money(model.cash)+'</strong></div></div>'+(Number(model.other)>0?'<p>Autres moyens de paiement : '+money(model.other)+'</p>':'')+(amount===0?'<p class="saleDetailsNotice">Aucune vente enregistrée pour cette période.</p>':'')+parts;
    };
    const load = async () => {
      if (V3_COLLECTIVE_GOAL_PREVIEW && (!canRefresh() ||
          window.LugdurumV3Auth?.getSession?.()?.offline === true)) { payload = null; render(); return; }
      if (!navigator.onLine || !sellerId) { if (!payload) render(); return; }
      if (loading) { refreshQueued = true; return; }
      loading = true;
      const seq = ++requestSeq;
      try {
        const result = sellerId === collectiveId
          ? await loadCollective()
          : await api().getCollectiveGoalSellerDetails(
            {goal_id:COLLECTIVE_GOAL.id,seller_id:sellerId},
            V3_COLLECTIVE_GOAL_PREVIEW ? { backend: "v3" } : {}
          );
        const data = result?.data || result?.goal || result;
        if (seq !== requestSeq || overlay.hidden || data.seller_id !== sellerId) return;
        payload = data; render();
      } catch { if (seq === requestSeq) { payload = null; render(); } }
      finally {
        loading = false;
        if (refreshQueued) {
          refreshQueued = false;
          if (!overlay.hidden && navigator.onLine) load();
        }
      }
    };
    const close = () => { if (overlay.hidden) return; requestSeq++; overlay.hidden=true; document.body.classList.remove("saleDetailsOpen"); if(timer) clearInterval(timer); timer=null; opener?.focus({preventScroll:true}); };
    const open = (id, button) => {
      const collective = id === collectiveId;
      const seller = sellers[id];
      if (!collective && !seller) return;
      sellerId=id; opener=button; periodKey=collective?"total":"daily"; payload=null;
      qs("#sellerGoalName").textContent=collective?"Détail du total des ventes":seller.name;
      avatar.hidden=collective;
      if (collective) avatar.removeAttribute("src"); else avatar.src=seller.avatar;
      if (periodControls) periodControls.hidden=collective;
      overlay.hidden=false; document.body.classList.add("saleDetailsOpen");
      overlay.querySelectorAll("[data-period]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.period===periodKey)));
      content.innerHTML='<p>Chargement des ventes…</p>'; content.scrollTop=0; qs("#sellerGoalClose").focus({preventScroll:true}); load();
      if(timer) clearInterval(timer); timer=setInterval(()=>{if(!overlay.hidden&&document.visibilityState==="visible"&&navigator.onLine) load();},30000);
    };
    document.querySelectorAll(".collectiveGoalSellerBtn").forEach(button => button.addEventListener("click", () => open(button.dataset.sellerId,button)));
    const totalButton=qs("#collectiveGoalTotalDetails");
    totalButton?.addEventListener("click",()=>open(collectiveId,totalButton));
    overlay.querySelector("#sellerGoalClose")?.addEventListener("click",close);
    overlay.addEventListener("click",event=>{if(event.target===overlay)close();});
    overlay.querySelectorAll("[data-period]").forEach(button=>button.addEventListener("click",()=>{
      if(sellerId===collectiveId)return;
      periodKey=button.dataset.period; overlay.querySelectorAll("[data-period]").forEach(b=>b.setAttribute("aria-pressed",String(b===button))); render();
    }));
    document.addEventListener("keydown",event=>{
      if(overlay.hidden)return;
      if(event.key==="Escape"){event.preventDefault();close();return;}
      if(event.key==="Tab"){
        const focusable=[...overlay.querySelectorAll('button:not([disabled]),[href],input:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(node=>!node.closest("[hidden]"));
        if(!focusable.length)return;
        if(event.shiftKey&&document.activeElement===focusable[0]){event.preventDefault();focusable[focusable.length-1].focus();}
        else if(!event.shiftKey&&document.activeElement===focusable[focusable.length-1]){event.preventDefault();focusable[0].focus();}
      }
    });
    window.addEventListener("online",()=>{if(!overlay.hidden)load();});
  };

  const initCollectiveGoal = ({ canRefresh: guard } = {}) => {
    if (initialized || !qs("#collectiveGoal")) return;
    initialized = true;
    if (typeof guard === "function") canRefresh = guard;
    window.addEventListener("offline", () => {
      if (V3_COLLECTIVE_GOAL_PREVIEW) {
        if (lastPayload) renderCollectiveGoal(lastPayload, { cached: true });
        else if (canRefresh()) {
          void readV3GoalCache().then(cached => {
            if (cached) renderCollectiveGoal(cached, { cached: true });
          });
        }
      } else {
        renderOfflineCollectiveGoal();
      }
    });
    window.addEventListener("lugdurum:sync-status", event => {
      const detail = event.detail || {};
      if (!V3_COLLECTIVE_GOAL_PREVIEW) {
        if (!navigator.onLine) {
          renderOfflineCollectiveGoal();
          return;
        }
        // Re-read after successful sales syncs so the V2 goal and seller ranking
        // reflect the transaction that was just accepted by the server.
        if (detail.status === "synced" && (Number(detail.synced_count) > 0 || detail.last_synced_action)) {
          refreshCollectiveGoal({ force: true });
        }
        return;
      }
      const pendingCount = detail.pending_count == null ? NaN : Number(detail.pending_count);
      pendingWritesCountFromSyncEvent = Number.isFinite(pendingCount)
        ? Math.max(0, Math.trunc(pendingCount))
        : null;
      if (lastPayload) renderCollectiveGoal(lastPayload, { cached: !navigator.onLine });
      if (detail.status === "synced" && (detail.synced_count > 0 || detail.last_synced_action)) {
        refreshCollectiveGoal({ force: true });
      }
    });
    const toggle = qs("#collectiveGoalToggle");
    const details = qs("#collectiveGoalDetails");
    if (toggle && details) toggle.addEventListener("click", () => {
      details.hidden = !details.hidden;
      toggle.setAttribute("aria-expanded", String(!details.hidden));
      const chevron = qs("#collectiveGoalChevron");
      if (chevron) chevron.textContent = details.hidden ? "⌄" : "⌃";
    });
    initCollectiveGoalSellerModal();
    const cached = readCollectiveGoalCache();
    if (cached) renderCollectiveGoal(cached, { cached: true });
    else if (!navigator.onLine) renderCollectiveGoal(null);
    refreshCollectiveGoal({ force: true });
    startCollectiveGoalRefresh();
  };

  window.LugdurumCollectiveGoal = {
    init: initCollectiveGoal,
    refresh: refreshCollectiveGoal
  };
})();
