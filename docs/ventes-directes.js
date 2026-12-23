(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const api = () => window.LugdurumAPI;
  const model = window.LugdurumDirect;
  const money = n => new Intl.NumberFormat("fr-FR", { style:"currency", currency:"EUR" }).format(n || 0);
  const escape = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const uid = () => "VD_" + (window.crypto?.randomUUID?.() || Date.now() + "_" + Math.random().toString(36).slice(2));
  let remote = { ventes:[], lignes:[], reglements:[] }, selected = "", ready = false, loadError = "", rows = [];
  const users = () => window.LugdurumUsers?.list() || [];
  const name = id => users().find(u => u.user_id === id)?.nom || id || "Vendeur inconnu";
  const actor = () => window.LugdurumUsers?.getCurrent();
  const canEdit = sale => Boolean(actor() && (actor().user_id === sale.user_id || actor().role === "admin"));
  const pending = () => (api()?.getPendingWrites?.() || []).filter(w => ["saveVenteDirecte","saveReglementVenteDirecte","corrigerVenteDirecte"].includes(w.action));
  const merged = () => {
    const data = JSON.parse(JSON.stringify(remote));
    const localIds = new Set();
    pending().forEach(w => {
      const p = w.payload || {};
      if (w.action === "saveVenteDirecte" && p.sale) {
        localIds.add(p.sale.transaction_id);
        if (!data.ventes.some(v => v.transaction_id === p.sale.transaction_id)) {
          data.ventes.push(p.sale); data.lignes.push(...(p.lines || [])); data.reglements.push(...(p.payments || []));
        }
      } else if (w.action === "saveReglementVenteDirecte" && p.payment) {
        localIds.add(p.payment.transaction_id);
        if (!data.reglements.some(r => r.paiement_id === p.payment.paiement_id)) data.reglements.push(p.payment);
      } else if (w.action === "corrigerVenteDirecte" && p.correction) {
        const c = p.correction; localIds.add(c.transaction_id);
        const sale = data.ventes.find(v => v.transaction_id === c.transaction_id);
        if (sale && Number(sale.revision) === Number(c.revision)) Object.assign(sale, {
          date_vente:c.date_vente, client:c.client, note:c.note, total_vente_ttc:c.total_vente_ttc,
          total_catalogue_ttc:c.total_catalogue_ttc ?? sale.total_catalogue_ttc,
          remise_totale: Math.round((Number(c.total_catalogue_ttc ?? sale.total_catalogue_ttc)-Number(c.total_vente_ttc))*100)/100,
          ...(c.lines ? { detail_ticket:c.detail_ticket, lignes_version_id:c.correction_id } : {}),
          revision:Number(sale.revision)+1
        });
        if (sale && c.lines && Number(sale.revision) === Number(c.revision)+1) {
          data.lignes = data.lignes.filter(l => l.transaction_id !== c.transaction_id)
            .concat(c.lines.map(l => ({ ...l, transaction_id:c.transaction_id })));
        }
      }
    });
    return model.summarize(data).map(v => ({ ...v, pending:localIds.has(v.transaction_id) }));
  };
  const status = text => { $("detailStatus").textContent = text; };
  const render = () => {
    rows = merged();
    const start = $("directStart").value, end = $("directEnd").value;
    const seller = $("filterSeller").value, payment = $("filterPayment").value;
    const valid = Boolean(start && end && start <= end);
    $("directPeriodError").hidden = valid;
    $("directPeriodError").textContent = valid ? "" : "Choisis une date de début et une date de fin dans cet ordre.";
    $("directMetrics").hidden = !valid;
    $("directBreakdown").hidden = !valid;
    $("directList").hidden = !valid;
    const period = valid ? rows.filter(v => String(v.date_vente).slice(0,10) >= start && String(v.date_vente).slice(0,10) <= end) : [];
    const list = period.filter(v => (!seller || v.user_id === seller) && (!payment || v.paymentStatus === payment))
      .sort((a,b) => String(b.date_vente).localeCompare(String(a.date_vente)) || String(b.created_at).localeCompare(String(a.created_at)));
    const qty = list.reduce((sum,v) => sum + v.lines.reduce((n,l) => n + Number(l.quantite || 0), 0), 0);
    const total = list.reduce((n,v) => n + Number(v.total_vente_ttc || 0), 0);
    const due = list.reduce((n,v) => n + v.due, 0);
    const metrics = [["Chiffre d’affaires",money(total)],["Transactions",list.length],["Unités vendues",qty],["Reste à régler",money(due)]];
    const sellers = new Map(), methods = new Map();
    const addCents = (map, key, amount) => {
      const cents = Math.round(Number(amount) * 100);
      if (key && Number.isSafeInteger(cents) && cents > 0) map.set(key, (map.get(key) || 0) + cents);
    };
    const modeNames = {ESP:"Espèces",CB:"Carte bancaire",CHQ:"Chèque",VIR:"Virement",SUMUP:"SumUp"};
    const modeAliases = {especes:"ESP",cash:"ESP",cb:"CB",carte:"CB",cheque:"CHQ",chq:"CHQ",vir:"VIR",virement:"VIR",sumup:"SUMUP"};
    const normalizeMode = key => modeAliases[String(key).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")] || String(key).toUpperCase();
    list.forEach(v => {
      addCents(sellers,v.user_id || "",v.total_vente_ttc);
      v.payments.forEach(p => {
        let parts = {};
        try { parts = JSON.parse(p.repartition_json || "{}"); } catch { /* Repli sur le moyen unique. */ }
        if (!parts || typeof parts !== "object" || Array.isArray(parts)) parts = {};
        const entries = Object.entries(parts).filter(([,n]) => Number(n) > 0);
        if (entries.length) entries.forEach(([mode,n]) => addCents(methods,normalizeMode(mode),n));
        else if (p.mode_paiement && p.mode_paiement !== "MIXTE") addCents(methods,normalizeMode(p.mode_paiement),p.montant);
      });
    });
    const percentage = (n, sum) => sum ? n / sum * 100 : 0;
    const percentLabel = n => new Intl.NumberFormat("fr-FR",{maximumFractionDigits:1}).format(n) + " %";
    const paymentStyles = {ESP:["💶","cash"],CB:["💳","card"],CHQ:["🧾","cheque"],VIR:["🏦","transfer"],SUMUP:["💳","card"]};
    const breakdown = (title,entries,isPayment) => {
      const sum = [...entries.values()].reduce((a,b) => a+b,0);
      const items = [...entries].sort((a,b) => b[1]-a[1]).map(([key,cents]) => {
        const pct = percentage(cents,sum), style = paymentStyles[key] || ["●","other"];
        const label = isPayment ? (modeNames[key] || key) : name(key);
        return '<div class="directBreakItem"><div class="directBreakLabel"><span>' +
          (isPayment ? '<span aria-hidden="true">' + style[0] + '</span> ' : '') + escape(label) +
          '</span><strong>' + money(cents/100) + '</strong><span class="directPercent">' + percentLabel(pct) +
          '</span></div><div class="directBar" aria-hidden="true"><div class="directBarFill ' +
          (isPayment ? style[1] : 'seller') + '" style="width:' + pct + '%"></div></div></div>';
      }).join("");
      return "<h3>" + escape(title) + "</h3>" + (sum ? items : "<p>Aucune donnée.</p>");
    };
    $("directBreakdown").innerHTML = breakdown("Chiffre d’affaires par vendeur",sellers,false) +
      breakdown("Règlements reçus par moyen",methods,true);
    $("directMetrics").innerHTML = metrics
      .map(([label,value]) => "<article><span>" + escape(label) + "</span><strong>" + escape(value) + "</strong></article>").join("");
    $("directList").innerHTML = list.length ? list.map(v =>
      '<button class="directRow" data-sale="' + escape(v.transaction_id) + '"><span class="directRowHead"><b>' +
      escape(v.date_vente) + " · " + escape(name(v.user_id)) + "</b><strong>" + money(v.total_vente_ttc) +
      "</strong></span><small>" + escape(v.lines.map(l => l.parfum_code + " ×" + l.quantite + " · " + l.format_cl + " cL").join(" / ")) +
      "</small><small>" + escape(v.client || "") + " · " + escape(v.paymentStatus) + (v.pending ? " · En attente de synchronisation" : "") + "</small></button>"
    ).join("") : "<p>Aucune vente pour cette sélection.</p>";
    const sync = api()?.getSyncState?.() || {};
    const count = Math.max(pending().length, Number(api()?.getPendingWritesCount?.() || sync.pending_count || 0));
    const error = loadError || (count && sync.last_error) || "";
    const synced = navigator.onLine && ready && !count && !sync.is_flushing && !error;
    $("directSync").className = synced ? "directSyncOk" : "directSyncNotice";
    $("directSync").textContent = (error ? "Synchronisation en erreur · " + error :
      !navigator.onLine ? "Hors connexion" : sync.is_flushing ? "Synchronisation en cours" :
      count ? "Synchronisation en attente" : ready ? "✓ Données synchronisées" : "Données locales disponibles") +
      (count ? " · " + count + " écriture(s) en attente" : "");
    if (selected) renderDetail();
  };
  const current = () => rows.find(v => v.transaction_id === selected);
  const renderDetail = () => {
    const v = current();
    if (!v) { $("directDetail").hidden = true; selected = ""; return; }
    $("directDetail").hidden = false;
    $("detailContent").innerHTML = '<div class="saleDetailsTicket"><div class="saleDetailsTicketHead"><strong>' +
      escape(v.date_vente + " · " + name(v.user_id)) + "</strong><strong>" + money(v.total_vente_ttc) +
      "</strong></div><ul class=\"saleDetailsTicketProducts\">" + v.lines.map(l => "<li>" +
      escape(l.parfum_nom + " · " + l.format_cl + " cL ×" + l.quantite) + "</li>").join("") + "</ul><p>" +
      escape(v.client || "") + " · " + escape(v.note || "") + "</p><p>" + escape(v.paymentStatus) +
      " · Reçu " + money(v.paid) + " · Reste " + money(v.due) + "</p>" +
      v.payments.map(p => "<p>" + escape(p.date_paiement + " · " + p.mode_paiement) + " · " + money(p.montant) + "</p>").join("") + "</div>";
    $("addPayment").hidden = !canEdit(v) || v.due <= 0 || v.pending;
    $("editSale").hidden = !canEdit(v) || v.pending;
    $("editProducts").hidden = !canEdit(v) || v.pending || !v.detail_ticket;
  };
  const load = async () => {
    if (navigator.onLine === false || !api()) { ready = false; loadError = ""; render(); return; }
    try {
      loadError = "";
      const data = await api().getVentesDirectes();
      if (!data.ready) { ready = false; loadError = "Module en attente d’activation."; render(); return; }
      remote = data; ready = true; render();
    } catch (error) { ready = false; loadError = error.message || "Chargement impossible."; render(); }
  };
  const open = id => {
    selected = id; $("paymentForm").hidden = true; $("correctionForm").hidden = true;
    status(""); renderDetail(); $("directDetail").scrollIntoView({ block:"start" });
  };
  const queue = async (action, payload) => {
    await api().queueVenteDirecte(action, payload);
    render(); status("Modification conservée sur cet appareil, en attente de synchronisation.");
  };
  const today = model.parisDate();
  $("directStart").value = today.slice(0,7) + "-01";
  $("directEnd").value = today;
  ["directStart","directEnd"].forEach(id => {
    $(id).addEventListener("input",render);
    $(id).addEventListener("change",render);
  });
  ["filterSeller","filterPayment"].forEach(id => $(id).onchange = render);
  users().forEach(u => { const o = document.createElement("option"); o.value=u.user_id; o.textContent=u.nom; $("filterSeller").append(o); });
  $("directList").onclick = e => { const b = e.target.closest("[data-sale]"); if (b) open(b.dataset.sale); };
  $("closeDetail").onclick = () => { selected = ""; $("directDetail").hidden = true; };
  $("addPayment").onclick = () => {
    const f = $("paymentForm"); f.reset(); f.elements.date.value = model.parisDate();
    f.elements.amount.max = current().due; f.hidden = false; $("correctionForm").hidden = true;
  };
  $("editProducts").onclick = () => {
    const v = current();
    if (!v || !canEdit(v) || v.pending) return;
    try {
      sessionStorage.setItem("lugdurum_direct_edit_v1", JSON.stringify(v));
      window.location.href = "./vente-rapide.html?context=direct&edit=" + encodeURIComponent(v.transaction_id);
    } catch { status("Impossible de conserver le ticket sur cet appareil."); }
  };
  $("editSale").onclick = () => {
    const v = current(), f = $("correctionForm"); f.reset(); f.elements.date.value = v.date_vente;
    f.elements.client.value = v.client || ""; f.elements.note.value = v.note || ""; f.elements.total.value = v.total_vente_ttc;
    f.elements.total.min = v.paid; f.elements.total.max = v.total_catalogue_ttc;
    f.hidden = false; $("paymentForm").hidden = true;
  };
  $("paymentForm").onsubmit = async e => {
    e.preventDefault(); const f=e.currentTarget, v=current();
    try {
      if (!v || !canEdit(v)) throw new Error("Accès refusé.");
      const amount=model.cents(f.elements.amount.value);
      if (!amount || amount > model.cents(v.due)) throw new Error("Montant supérieur au reste dû.");
      const mode=f.elements.mode.value, payment=model.payment(uid(),v.transaction_id,f.elements.date.value,mode,
        { [mode]:amount/100 },actor().user_id,"EXTERNE",f.elements.reference.value.trim());
      await queue("saveReglementVenteDirecte",{ payment }); f.hidden=true;
    } catch (error) { status(error.message); }
  };
  $("correctionForm").onsubmit = async e => {
    e.preventDefault(); const f=e.currentTarget, v=current();
    try {
      if (!v || !canEdit(v)) throw new Error("Accès refusé.");
      const total=model.cents(f.elements.total.value);
      if (total < model.cents(v.paid) || total > model.cents(v.total_catalogue_ttc)) throw new Error("Total incompatible avec les règlements ou le catalogue.");
      await queue("corrigerVenteDirecte",{ correction:{ correction_id:uid(), transaction_id:v.transaction_id,
        revision:v.revision, recorded_by:actor().user_id, date_vente:f.elements.date.value, client:f.elements.client.value.trim(),
        note:f.elements.note.value.trim(), total_vente_ttc:total/100, motif:f.elements.reason.value.trim() } }); f.hidden=true;
    } catch (error) { status(error.message); }
  };
  $("shareDetail").onclick = async () => {
    const v=current(); if (!v) return;
    const text="Ticket Lugdurum\n" + v.date_vente + "\n" + v.lines.map(l => l.parfum_nom + " · " + l.format_cl + " cL ×" + l.quantite).join("\n") + "\nTotal " + money(v.total_vente_ttc);
    try { if (navigator.share) await navigator.share({ title:"Ticket Lugdurum", text }); else if (navigator.clipboard) await navigator.clipboard.writeText(text); }
    catch (error) { if (error.name !== "AbortError") status("Partage indisponible."); }
  };
  window.LugdurumUsers?.mount({ button:$("directUser"), nameElement:$("directUserName"), onChange:render });
  window.addEventListener("online", load); window.addEventListener("offline", render);
  window.addEventListener("lugdurum:sync-status", () => { render(); if (!pending().length) void load(); });
  render(); void load();
})();
