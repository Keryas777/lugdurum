(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const api = () => window.LugdurumAPI;
  const model = window.LugdurumDirect;
  const money = n => new Intl.NumberFormat("fr-FR", { style:"currency", currency:"EUR" }).format(n || 0);
  const escape = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const uid = () => "VD_" + (window.crypto?.randomUUID?.() || Date.now() + "_" + Math.random().toString(36).slice(2));
  let remote = { ventes:[], lignes:[], reglements:[] }, selected = "", ready = false, rows = [];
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
    const month = $("directMonth").value, seller = $("filterSeller").value, payment = $("filterPayment").value;
    const period = rows.filter(v => !month || String(v.date_vente).startsWith(month));
    const list = period.filter(v => (!seller || v.user_id === seller) && (!payment || v.paymentStatus === payment))
      .sort((a,b) => String(b.date_vente).localeCompare(String(a.date_vente)) || String(b.created_at).localeCompare(String(a.created_at)));
    const qty = list.reduce((sum,v) => sum + v.lines.reduce((n,l) => n + Number(l.quantite || 0), 0), 0);
    const total = list.reduce((n,v) => n + Number(v.total_vente_ttc || 0), 0);
    const due = list.reduce((n,v) => n + v.due, 0);
    const metrics = [["Chiffre d’affaires",money(total)],["Transactions",list.length],["Unités vendues",qty],["Reste à régler",money(due)]];
    const costsKnown = list.length && list.every(v => v.lines.length && v.lines.every(l => Number(l.cout_unitaire) > 0));
    if (costsKnown) {
      const cost = list.reduce((n,v) => n + v.lines.reduce((a,l) => a + Number(l.cout_unitaire)*Number(l.quantite),0),0);
      metrics.push(["Marge estimée",money(total-cost)]);
    }
    const sellers = new Map(), methods = new Map();
    list.forEach(v => {
      sellers.set(v.user_id,(sellers.get(v.user_id) || 0) + Number(v.total_vente_ttc || 0));
      v.payments.forEach(p => {
        let parts = {};
        try { parts = JSON.parse(p.repartition_json || "{}"); } catch { return; }
        Object.entries(parts).forEach(([mode,n]) => methods.set(mode,(methods.get(mode) || 0) + Number(n || 0)));
      });
    });
    const breakdown = (title,entries,label) => "<h3>" + escape(title) + "</h3>" +
      (entries.size ? [...entries].map(([key,n]) => "<p>" + escape(label(key)) + " · " + money(n) + "</p>").join("") : "<p>Aucune donnée.</p>");
    const modes = {ESP:"Espèces",CB:"Carte bancaire",CHQ:"Chèque",VIR:"Virement"};
    $("directBreakdown").innerHTML = breakdown("Chiffre d’affaires par vendeur",sellers,name) +
      breakdown("Règlements reçus par moyen",methods,key => modes[key] || key);
    $("directMetrics").innerHTML = metrics
      .map(([label,value]) => "<article><span>" + escape(label) + "</span><strong>" + escape(value) + "</strong></article>").join("");
    $("directList").innerHTML = list.length ? list.map(v =>
      '<button class="directRow" data-sale="' + escape(v.transaction_id) + '"><span class="directRowHead"><b>' +
      escape(v.date_vente) + " · " + escape(name(v.user_id)) + "</b><strong>" + money(v.total_vente_ttc) +
      "</strong></span><small>" + escape(v.lines.map(l => l.parfum_code + " ×" + l.quantite + " · " + l.format_cl + " cL").join(" / ")) +
      "</small><small>" + escape(v.client || "") + " · " + escape(v.paymentStatus) + (v.pending ? " · En attente de synchronisation" : "") + "</small></button>"
    ).join("") : "<p>Aucune vente pour cette sélection.</p>";
    $("directSync").textContent = (navigator.onLine ? (ready ? "Données synchronisées" : "Données locales disponibles") : "Hors connexion") +
      (pending().length ? " · " + pending().length + " écriture(s) en attente" : "");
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
    if (navigator.onLine === false || !api()) { ready = false; render(); return; }
    try {
      const data = await api().getVentesDirectes();
      if (!data.ready) { ready = false; render(); $("directSync").textContent = "Module en attente d’activation."; return; }
      remote = data; ready = true; render();
    } catch (error) { ready = false; render(); $("directSync").textContent += " · " + error.message; }
  };
  const open = id => {
    selected = id; $("paymentForm").hidden = true; $("correctionForm").hidden = true;
    status(""); renderDetail(); $("directDetail").scrollIntoView({ block:"start" });
  };
  const queue = async (action, payload) => {
    await api().queueVenteDirecte(action, payload);
    render(); status("Modification conservée sur cet appareil, en attente de synchronisation.");
  };
  const shift = delta => {
    const base = $("directMonth").value || model.parisDate().slice(0,7);
    const [y,m] = base.split("-").map(Number);
    const date = new Date(Date.UTC(y,m-1+delta,1));
    $("directMonth").value = date.toISOString().slice(0,7); render();
  };
  $("directMonth").value = model.parisDate().slice(0,7);
  $("prevMonth").onclick = () => shift(-1); $("nextMonth").onclick = () => shift(1);
  $("allMonths").onclick = () => { $("directMonth").value = ""; render(); };
  ["directMonth","filterSeller","filterPayment"].forEach(id => $(id).onchange = render);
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
