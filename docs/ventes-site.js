(() => {
  "use strict";

  const TABLE_KEY = "ventesSiteWix";
  const els = {
    notice: document.getElementById("websiteSalesNotice"),
    period: document.getElementById("websiteSalesPeriod"),
    summaryTitle: document.getElementById("websiteSalesSummaryTitle"),
    summaryCaption: document.getElementById("websiteSalesSummaryCaption"),
    revenue: document.getElementById("websiteSalesRevenue"),
    orders: document.getElementById("websiteSalesOrders"),
    items: document.getElementById("websiteSalesItems"),
    shipping: document.getElementById("websiteSalesShipping"),
    boxtal: document.getElementById("websiteSalesBoxtal"),
    table: document.getElementById("websiteSalesTable")
  };
  const state = { data: [], period: "all" };

  const escapeHtml = (value) => String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
  const normalizeText = (value) => String(value ?? "")
    .trim().toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
  const currency = (value) => new Intl.NumberFormat("fr-FR", {
    style: "currency", currency: "EUR", maximumFractionDigits: 2
  }).format(Number(value) || 0);
  const setNotice = (message, type = "") => {
    els.notice.textContent = message;
    els.notice.className = "websiteSalesNotice" + (type ? " " + type : "");
  };
  const fullyPaidStatus = (value) => [
    "paid", "payé", "payee", "paye", "completed", "complete", "paid in full"
  ].includes(normalizeText(value));
  const paidStatus = (value) => fullyPaidStatus(value) || [
    "partially refunded", "partially_refunded", "partiellement rembourse"
  ].includes(normalizeText(value));
  const yearOf = (row) => {
    const year = Number(String(row.date_commande || "").slice(0, 4));
    return Number.isFinite(year) && year > 1900 ? year : null;
  };
  const addressFromRow = (row) => [
    row.adresse_livraison_ligne1,
    row.adresse_livraison_ligne2,
    [row.code_postal_livraison, row.ville_livraison].filter(Boolean).join(" "),
    row.pays_livraison
  ].filter(Boolean).join(", ");

  const getPaidOrders = (selectedPeriod) => {
    const orders = new Map();
    state.data.forEach((row) => {
      if (String(row.devise || "EUR").toUpperCase() !== "EUR") return;
      const rowYear = yearOf(row);
      if (selectedPeriod !== "all" && rowYear !== Number(selectedPeriod)) return;
      const id = String(row.commande_wix_id || "").trim();
      if (!id) return;
      const total = Number(row.montant_total_ttc) || 0;
      const paidRaw = row.montant_regle_ttc;
      const paid = paidRaw !== "" && paidRaw !== null && paidRaw !== undefined
        ? (Number(paidRaw) || 0)
        : (paidStatus(row.statut_paiement) ? total : 0);
      const paymentState = normalizeText(row.statut_paiement);
      let refunded = Number(row.montant_rembourse_ttc) || 0;
      const partialRefund = ["partially refunded", "partiellement rembourse"].includes(paymentState);
      const fullRefund = ["refunded", "fully refunded", "rembourse", "remboursee", "entierement rembourse"].includes(paymentState);
      if (fullRefund && refunded <= 0) refunded = paid;
      if (partialRefund && refunded <= 0) return;
      const net = Math.max(0, paid - refunded);
      if (net <= 0) return;
      if (!orders.has(id)) {
        orders.set(id, {
          id, number: row.numero_commande || id, date: row.date_commande || "",
          total, net, items: 0,
          shipping: row.frais_port_client_ttc === "" || row.frais_port_client_ttc == null ? null : Number(row.frais_port_client_ttc) || 0,
          boxtal: row.cout_expedition_boxtal_ttc === "" || row.cout_expedition_boxtal_ttc == null ? null : Number(row.cout_expedition_boxtal_ttc) || 0,
          paymentMethod: row.mode_reglement || "",
          customer: [row.client_prenom, row.client_nom].filter(Boolean).join(" "),
          address: addressFromRow(row)
        });
      }
      const quantity = Number(String(row.quantite ?? "").replace(",", "."));
      if (Number.isFinite(quantity)) orders.get(id).items += quantity;
    });
    return [...orders.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  };

  const renderData = () => {
    const years = [...new Set(state.data.map(yearOf).filter(Boolean))].sort((a, b) => b - a);
    const previous = state.period;
    els.period.innerHTML = '<option value="all">Depuis le début</option>' +
      years.map(year => '<option value="' + year + '">' + year + '</option>').join("");
    state.period = previous === "all" || years.includes(Number(previous)) ? previous : "all";
    els.period.value = state.period;
    const allTime = state.period === "all";
    els.summaryTitle.textContent = allTime
      ? "Résumé — depuis le début de l’historique"
      : "Résumé — année " + state.period;
    els.summaryCaption.textContent = allTime
      ? "Toutes les ventes du site enregistrées dans Lugdurum."
      : "Ventes du site enregistrées pour l’année " + state.period + ".";
    const orders = getPaidOrders(state.period);
    els.revenue.textContent = currency(orders.reduce((sum, order) => sum + order.net, 0));
    els.orders.textContent = String(orders.length);
    els.items.textContent = String(orders.reduce((sum, order) => sum + order.items, 0));
    const shippingRows = orders.filter(order => order.shipping !== null);
    const boxtalRows = orders.filter(order => order.boxtal !== null);
    els.shipping.textContent = shippingRows.length
      ? currency(shippingRows.reduce((sum, order) => sum + order.shipping, 0)) : "—";
    els.boxtal.textContent = boxtalRows.length
      ? currency(boxtalRows.reduce((sum, order) => sum + order.boxtal, 0)) : "—";
    const visibleOrders = orders.slice(0, 100);
    els.table.innerHTML = visibleOrders.length
      ? '<table><thead><tr><th>Date / commande</th><th>Client / livraison</th><th>Articles</th><th>Payé net remboursements</th><th>Port client</th><th>Boxtal</th><th>Total commande</th></tr></thead><tbody>' +
        visibleOrders.map(order => '<tr><td>' +
          escapeHtml(order.date ? new Intl.DateTimeFormat("fr-FR").format(new Date(order.date)) : "—") +
          '<br>' + escapeHtml(order.number) + '</td><td>' +
          escapeHtml(order.customer || "—") + '<br>' + escapeHtml(order.address || "Adresse non renseignée") +
          '</td><td>' + escapeHtml(order.items || "—") + '</td><td>' +
          escapeHtml(currency(order.net)) + (order.paymentMethod ? '<br>' + escapeHtml(order.paymentMethod) : "") +
          '</td><td>' + escapeHtml(order.shipping === null ? "—" : currency(order.shipping)) +
          '</td><td>' + escapeHtml(order.boxtal === null ? "—" : currency(order.boxtal)) +
          '</td><td>' + escapeHtml(currency(order.total)) + "</td></tr>").join("") +
        "</tbody></table>"
      : '<p class="websiteSalesEmpty">Aucune commande avec règlement sur cette période.</p>';
  };

  const loadData = async () => {
    const api = window.LugdurumAPI;
    if (!api?.getCoreTable) throw new Error("LugdurumAPI est indisponible.");
    state.data = await api.getCoreTable(TABLE_KEY);
    renderData();
    setNotice("Historique des ventes Wix chargé.");
  };
  els.period.addEventListener("change", () => {
    state.period = els.period.value || "all";
    renderData();
  });
  loadData().catch(error => {
    els.table.innerHTML = '<p class="websiteSalesEmpty">L’historique n’est pas accessible.</p>';
    setNotice("Lecture impossible : " + String(error?.message || error), "isError");
  });
})();
