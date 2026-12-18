(() => {
  'use strict';

  const q = (selector) => document.querySelector(selector);
  const state = { year: 'ALL', offset: 0, limit: 50, more: false, busy: false, loading: false, diagnosticsBusy: false };
  const currency = (cents) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
    .format((Number(cents) || 0) / 100);
  const clean = (value) => String(value == null ? '' : value).trim();
  const formatDate = (value) => {
    const raw = clean(value);
    const date = new Date(raw);
    return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('fr-FR').format(date) : '—';
  };
  const setStatus = (message, error = false) => {
    const node = q('#v3WebsiteSalesStatus');
    node.textContent = message;
    node.classList.toggle('isError', error);
    node.setAttribute('role', error ? 'alert' : 'status');
  };
  const params = () => state.year === 'ALL' ? {} : { year: state.year };
  const summaryNodes = {
    revenue: q('#v3WebsiteSalesRevenue'), orders: q('#v3WebsiteSalesOrderCount'),
    items: q('#v3WebsiteSalesItems'), unmapped: q('#v3WebsiteSalesUnmapped'),
    shipping: q('#v3WebsiteSalesShipping'), boxtal: q('#v3WebsiteSalesBoxtal')
  };


  const formatTimestamp = (value) => {
    const date = new Date(String(value || ''));
    return Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(date)
      : 'jamais';
  };

  const renderDiagnostics = (result) => {
    const sync = result.sync;
    const inbox = result.webhook_inbox || {};
    const imports = result.imports;
    q('#v3WixSyncState').textContent = sync
      ? `${formatTimestamp(sync.last_success_at)} · ${Number(sync.orders_seen) || 0} commande(s), ${Number(sync.pages_completed) || 0} page(s)${sync.last_error_code ? ` · erreur ${clean(sync.last_error_code)}` : ''}`
      : 'Aucune récupération lancée';
    q('#v3WixWebhookState').textContent = result.schema_ready
      ? `${Number(inbox.pending) || 0} en attente · ${Number(inbox.processing) || 0} en cours · ${Number(inbox.retry) || 0} à reprendre · ${Number(inbox.rejected) || 0} rejeté(s)`
      : 'Schéma Wix indisponible';
    q('#v3WixImportState').textContent = imports
      ? `${clean(imports.state)} · ${Number(imports.received_batches) || 0}/${Number(imports.batch_count) || 0} lot(s) · ${Number(imports.source_row_count) || 0} ligne(s)`
      : 'Aucun import commencé';
    const gates = result.gates || {};
    const open = Object.entries({ sync: 'récupération API', csv_import: 'import CSV', webhook: 'réception webhook', webhook_process: 'traitement webhook' })
      .filter(([key]) => gates[key] === true).map(([, label]) => label);
    q('#v3WixGateState').textContent = `D1 ${result.schema_ready ? '0009 prête' : 'à préparer'} · ${Number(result.orders?.order_count) || 0} commande(s) · ${Number(result.orders?.lines_to_review) || 0} ligne(s) à rapprocher · ${open.length ? `gates ouverts : ${open.join(', ')}` : 'tous les gates restent fermés'}`;
    q('#v3WixDiagnosticsStatus').textContent = 'Diagnostic actualisé. Aucune commande ni donnée client n’est incluse dans cette réponse.';
    q('#v3WixDiagnosticsStatus').classList.remove('isError');
  };

  const loadDiagnostics = async () => {
    if (state.diagnosticsBusy) return;
    state.diagnosticsBusy = true;
    const button = q('#v3WixDiagnosticsRefresh');
    button.disabled = true;
    q('#v3WixDiagnosticsStatus').textContent = 'Lecture du diagnostic…';
    try {
      const result = await window.LugdurumAPI.getWixSyncDiagnostics();
      renderDiagnostics(result);
    } catch (error) {
      q('#v3WixDiagnosticsStatus').textContent = `Diagnostic indisponible : ${String(error?.message || error)}`;
      q('#v3WixDiagnosticsStatus').classList.add('isError');
    } finally {
      state.diagnosticsBusy = false;
      button.disabled = false;
    }
  };

  const buildAddress = (customer = {}) => [
    customer.adresse_ligne1, customer.adresse_ligne2,
    [customer.code_postal, customer.ville].filter(Boolean).join(' '), customer.pays
  ].map(clean).filter(Boolean).join(', ');

  const renderOrders = (orders, append) => {
    const host = q('#v3WebsiteSalesOrders');
    if (!append) host.replaceChildren();
    if (!orders.length && !append) {
      const empty = document.createElement('p');
      empty.textContent = 'Aucune commande avec règlement sur cette période.';
      host.append(empty);
      return;
    }
    for (const order of orders) {
      const card = document.createElement('article');
      card.className = 'v3WebsiteSalesOrder';
      const head = document.createElement('div');
      head.className = 'v3WebsiteSalesOrderHead';
      const orderLabel = document.createElement('div');
      const number = document.createElement('strong');
      number.textContent = clean(order.numero_commande) || clean(order.wix_order_id);
      const date = document.createElement('div');
      date.className = 'v3WebsiteSalesMuted';
      date.textContent = formatDate(order.date_commande);
      orderLabel.append(number, date);
      const paid = document.createElement('strong');
      paid.textContent = currency(order.montant_net_cents);
      head.append(orderLabel, paid);
      card.append(head);

      const list = document.createElement('ul');
      list.className = 'v3WebsiteSalesOrderLines';
      for (const line of order.lignes || []) {
        const row = document.createElement('li');
        const label = document.createElement('span');
        const options = clean(line.product_options);
        label.textContent = `${Number(line.quantity) || 0} × ${clean(line.product_name) || clean(line.sku) || 'Article à rapprocher'}${options ? ` · ${options}` : ''}`;
        const amount = document.createElement('strong');
        amount.textContent = currency(line.line_total_cents);
        row.append(label, amount);
        if (line.mapping_status !== 'mapped') {
          const warning = document.createElement('small');
          warning.className = 'v3WebsiteSalesUnmappedTag';
          warning.textContent = 'Référence à rapprocher';
          row.append(warning);
        }
        list.append(row);
      }
      card.append(list);

      const meta = document.createElement('div');
      meta.className = 'v3WebsiteSalesMeta';
      const addMeta = (labelText, valueText) => {
        const cell = document.createElement('div');
        const label = document.createElement('span'); label.textContent = labelText;
        const value = document.createElement('strong'); value.textContent = valueText;
        cell.append(label, value); meta.append(cell);
      };
      addMeta('Statut de commande', clean(order.statut_commande) || '—');
      addMeta('Statut du paiement', clean(order.statut_paiement) || '—');
      addMeta('Statut de livraison', clean(order.statut_livraison) || '—');
      addMeta('Total de commande', currency(order.montant_total_cents));
      addMeta('Total des produits', currency(order.montant_produits_cents));
      addMeta('Remise', currency(order.remise_cents));
      addMeta('TVA', currency(order.tva_cents));
      addMeta('Montant réglé', currency(order.montant_regle_cents));
      addMeta('Montant remboursé', currency(order.montant_rembourse_cents));
      addMeta('Payé net remboursements', currency(order.montant_net_cents));
      addMeta('Port facturé', order.port_client_cents == null ? '—' : currency(order.port_client_cents));
      addMeta('Coût Boxtal', order.cout_boxtal_cents == null ? '—' : currency(order.cout_boxtal_cents));
      addMeta('Règlement', clean(order.moyen_reglement) || '—');
      card.append(meta);

      const customer = order.client || {};
      const address = buildAddress(customer);
      if (clean(customer.prenom) || clean(customer.nom) || address) {
        const details = document.createElement('details');
        details.className = 'v3WebsiteSalesCustomer';
        const summary = document.createElement('summary'); summary.textContent = 'Client et livraison';
        const text = document.createElement('p');
        text.textContent = [clean(`${customer.prenom || ''} ${customer.nom || ''}`), address].filter(Boolean).join(' · ') || 'Coordonnées absentes';
        details.append(summary, text); card.append(details);
      }
      host.append(card);
    }
  };

  const renderProducts = (products) => {
    const host = q('#v3WebsiteSalesProducts');
    host.replaceChildren();
    if (!products.length) {
      const empty = document.createElement('p'); empty.textContent = 'Aucun produit rapproché pour cette période.'; host.append(empty); return;
    }
    for (const product of products) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'v3WebsiteSalesProduct'; button.dataset.sku = clean(product.sku_id);
      const copy = document.createElement('span'); copy.textContent = clean(product.parfum_nom) || 'Produit sans nom';
      const meta = document.createElement('small');
      meta.textContent = `${clean(product.parfum_code)} · ${clean(product.format_cl)} cL · ${Number(product.commandes) || 0} commande(s)`;
      copy.append(meta);
      const amount = document.createElement('strong');
      amount.textContent = `${Number(product.quantite) || 0} · ${currency(product.ca_cents)}`;
      button.append(copy, amount); host.append(button);
    }
  };

  const openProductDetails = async (skuId) => {
    const overlay = q('#v3WebsiteSalesProductDialog');
    const rowsHost = q('#v3WebsiteSalesProductDialogRows');
    rowsHost.textContent = 'Chargement du détail…';
    overlay.hidden = false;
    q('#v3WebsiteSalesProductClose').focus();
    try {
      const result = await window.LugdurumAPI.getWixProductDetails({ ...params(), sku: skuId, limit: 100, offset: 0 });
      const product = result.product || {};
      q('#v3WebsiteSalesProductDialogTitle').textContent = clean(product.parfum_nom) || 'Détail des ventes';
      q('#v3WebsiteSalesProductDialogSummary').textContent = `${Number(result.summary?.quantite) || 0} unité(s) · ${currency(result.summary?.ca_cents)} · ${Number(result.summary?.commandes) || 0} commande(s) · période ${state.year === 'ALL' ? 'complète' : state.year}`;
      rowsHost.replaceChildren();
      for (const row of result.rows || []) {
        const detail = document.createElement('article'); detail.className = 'v3WebsiteSalesProductDetail';
        const order = document.createElement('strong'); order.textContent = clean(row.numero_commande) || clean(row.wix_order_id);
        const amount = document.createElement('strong'); amount.textContent = currency(row.montant_ligne_cents);
        const meta = document.createElement('small'); meta.textContent = `${formatDate(row.date_commande)} · ${Number(row.quantite) || 0} unité(s) · ${clean(row.statut_paiement) || 'paiement non renseigné'}`;
        detail.append(order, amount, meta); rowsHost.append(detail);
      }
      if (!result.rows?.length) rowsHost.textContent = 'Aucune ligne détaillée sur cette période.';
    } catch (error) {
      rowsHost.textContent = 'Détail indisponible : ' + String(error?.message || error);
    }
  };

  const closeProductDetails = () => {
    q('#v3WebsiteSalesProductDialog').hidden = true;
    q('#v3WebsiteSalesProducts').querySelector('button')?.focus();
  };

  const loadOrders = async (append = false) => {
    if (state.busy) return;
    state.busy = true;
    q('#v3WebsiteSalesMore').disabled = true;
    try {
      const result = await window.LugdurumAPI.getWixSalesOrders({ ...params(), limit: state.limit, offset: append ? state.offset : 0 });
      renderOrders(result.orders || [], append);
      state.offset = (append ? state.offset : 0) + (result.orders || []).length;
      state.more = result.page?.has_more === true;
      q('#v3WebsiteSalesMore').hidden = !state.more;
      setStatus(`${state.offset} commande(s) affichée(s). Coordonnées consultées en ligne, sans cache hors ligne.`);
    } finally {
      state.busy = false;
      q('#v3WebsiteSalesMore').disabled = false;
    }
  };

  const load = async () => {
    if (state.loading) return;
    state.loading = true;
    if (!navigator.onLine || window.LugdurumV3Auth?.getSession?.()?.offline) {
      setStatus('Une connexion et une session en ligne sont nécessaires pour consulter les commandes Wix.', true);
      state.loading = false;
      return;
    }
    try {
      setStatus('Lecture des agrégats Wix…');
      const allTime = await window.LugdurumAPI.getWixSalesSummary();
      const years = [...new Set((allTime.months || []).map((item) => String(item.month || '').slice(0, 4)).filter((year) => /^\d{4}$/.test(year)))].sort().reverse();
      const select = q('#v3WebsiteSalesPeriod');
      const selected = state.year;
      select.replaceChildren(new Option('Depuis le début', 'ALL'));
      for (const year of years) select.add(new Option(year, year));
      state.year = selected === 'ALL' || years.includes(selected) ? selected : 'ALL';
      select.value = state.year;
      const summary = state.year === 'ALL' ? allTime : await window.LugdurumAPI.getWixSalesSummary({ year: state.year });
      const values = summary.summary || {};
      summaryNodes.revenue.textContent = currency(values.net_paid_cents);
      summaryNodes.orders.textContent = String(Number(values.order_count) || 0);
      summaryNodes.items.textContent = String(Number(values.item_quantity) || 0);
      summaryNodes.unmapped.textContent = String(Number(values.unmapped_line_count) || 0);
      summaryNodes.shipping.textContent = Number(values.customer_shipping_orders) > 0 ? currency(values.customer_shipping_cents) : '—';
      summaryNodes.boxtal.textContent = Number(values.boxtal_shipping_orders) > 0 ? currency(values.boxtal_shipping_cost_cents) : '—';
      renderProducts(summary.products || []);
      await loadOrders(false);
    } finally { state.loading = false; }
  };

  const applyAuth = (session) => {
    const user = session?.user;
    const admin = Boolean(user && user.role === 'admin' && !session.offline);
    q('#v3WebsiteSalesApp').hidden = !admin;
    q('#v3WebsiteSalesDenied').hidden = !user || admin;
    q('#v3WebsiteSalesUnavailable').hidden = true;
    if (admin) {
      loadDiagnostics();
      load().catch((error) => {
      q('#v3WebsiteSalesOrders').textContent = 'Lecture impossible. La page ne bascule pas sur les données V2.';
      setStatus('Lecture Wix indisponible : ' + String(error?.message || error), true);
      });
    } else {
      q('#v3WebsiteSalesOrders').textContent = 'Connexion administrateur requise.';
      if (session?.offline) setStatus('Le cache hors ligne ne contient pas les coordonnées de commandes Wix.', true);
    }
  };

  const bind = () => {
    if (!window.LugdurumV3Config || window.LugdurumV3Config.modules?.wixSales !== 'v3') {
      q('#v3WebsiteSalesUnavailable').hidden = false;
      q('#v3AuthPanel').hidden = true;
      return;
    }
    q('#v3WebsiteSalesApp').hidden = true;
    q('#v3WebsiteSalesDeniedLogout').addEventListener('click', () => window.LugdurumV3Auth?.logout?.());
    q('#v3WixDiagnosticsRefresh').addEventListener('click', loadDiagnostics);
    q('#v3WebsiteSalesProducts').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-sku]');
      if (button) openProductDetails(button.dataset.sku);
    });
    q('#v3WebsiteSalesProductClose').addEventListener('click', closeProductDetails);
    q('#v3WebsiteSalesProductDialog').addEventListener('click', (event) => {
      if (event.target === q('#v3WebsiteSalesProductDialog')) closeProductDetails();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !q('#v3WebsiteSalesProductDialog').hidden) closeProductDetails();
    });
    q('#v3WebsiteSalesPeriod').addEventListener('change', () => {
      state.year = q('#v3WebsiteSalesPeriod').value || 'ALL';
      state.offset = 0;
      load().catch((error) => setStatus('Lecture Wix indisponible : ' + String(error?.message || error), true));
    });
    q('#v3WebsiteSalesMore').addEventListener('click', () => loadOrders(true).catch((error) => setStatus('Chargement impossible : ' + String(error?.message || error), true)));
    window.addEventListener('lugdurum-v3-auth-change', (event) => applyAuth(event.detail?.session || null));
    if (window.LugdurumV3Auth?.isAuthenticated?.()) applyAuth(window.LugdurumV3Auth.getSession());
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();
})();
