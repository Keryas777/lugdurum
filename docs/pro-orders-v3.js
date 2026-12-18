(() => {
  'use strict';

  const config = window.LugdurumV3Config || {};
  const enabled = config.environment === 'development' &&
    config.modules?.proOrders === 'v3' &&
    new URLSearchParams(location.search).get('backend') === 'v3' &&
    (window.LugdurumV3PreprodHost === true || ['localhost', '127.0.0.1'].includes(String(location.hostname || '').toLowerCase()));
  const q = (selector) => document.querySelector(selector);
  const state = { storage: null, clients: [], products: [], referentials: {}, operations: [], documents: [], orders: [], orderLines: [], orderPage: 0, lineModels: [], busy: false };
  const clean = (value) => String(value == null ? '' : value).trim();
  const nowIso = () => new Date().toISOString();
  const randomUuid = () => {
    if (typeof window.crypto?.randomUUID === 'function') return window.crypto.randomUUID();
    if (typeof window.crypto?.getRandomValues !== 'function') throw new Error('Générateur d’identifiants sécurisé indisponible.');
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  };
  const currentSession = () => window.LugdurumV3Auth?.getSession?.() || null;
  const setText = (selector, value) => { const node = q(selector); if (node) node.textContent = value || ''; };
  const setMessage = (message, kind) => {
    const node = q('#v3ProFormStatus');
    if (!node) return;
    node.textContent = message || '';
    node.dataset.kind = kind || '';
  };
  const moneyCents = (value) => {
    let text = clean(value).replace(/\s/g, '');
    if (text.includes(',') && !text.includes('.')) text = text.replace(',', '.');
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)) return null;
    const parts = text.split('.');
    const cents = Number(parts[0]) * 100 + Number((parts[1] || '').padEnd(2, '0'));
    return Number.isSafeInteger(cents) ? cents : null;
  };
  const moneyString = (cents) => (cents / 100).toFixed(2);
  const formatMoney = (cents) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cents / 100);
  const localDate = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const clientName = (row) => clean(row.nom_commercial || row.raison_sociale || row.client_id);
  const productName = (row) => {
    const name = clean(row.parfum_nom || row.nom || row.libelle || row.sku_id);
    const format = Number(row.format_cl);
    return name + (Number.isFinite(format) && format > 0 ? ' · ' + format + ' cL' : '') + ' · ' + row.sku_id;
  };
  const isActive = (row) => row.actif !== false && String(row.actif || '').toLowerCase() !== 'false' &&
    String(row.statut || '').toLowerCase() !== 'inactif';
  const isSyncedClient = (row) => Number(row._server_revision) >= 1 && row._v3_sync_state !== 'pending';

  const REFERENTIAL_KEYS = Object.freeze([
    'client_type', 'client_statut', 'commande_type_operation', 'commande_statut',
    'paiement_statut', 'document_type', 'document_statut'
  ]);
  const REFERENTIAL_FALLBACKS = Object.freeze({
    client_type: ['caviste', 'epicerie_fine', 'restaurant', 'gite', 'revendeur', 'autre'],
    client_statut: ['client_actif', 'prospect', 'contacte', 'interesse', 'a_relancer', 'client_inactif'],
    commande_type_operation: ['commande_ferme', 'depot_initial', 'reassort_depot', 'regularisation_depot'],
    paiement_statut: ['paye', 'partiel', 'non_paye']
  });
  const REFERENTIAL_LABELS = Object.freeze({
    caviste: 'Caviste', epicerie_fine: 'Épicerie fine', restaurant: 'Restaurant',
    gite: 'Gîte / boutique locale', revendeur: 'Revendeur', autre: 'Autre',
    client_actif: 'Client actif', prospect: 'Prospect', contacte: 'Contacté',
    interesse: 'Intéressé', a_relancer: 'À relancer', client_inactif: 'Client inactif',
    commande_ferme: 'Commande ferme', depot_initial: 'Dépôt initial déjà facturé',
    reassort_depot: 'Réassort de dépôt déjà facturé',
    regularisation_depot: 'Régularisation de dépôt déjà facturée',
    paye: 'Payé', partiel: 'Partiellement payé', non_paye: 'Non payé',
    a_regler: 'À régler', attente: 'En attente'
  });
  const REFERENTIAL_ALLOWED = Object.freeze({
    commande_type_operation: new Set(['commande_ferme', 'depot_initial', 'reassort_depot', 'regularisation_depot']),
    pro_paiement: new Set(['paye', 'partiel', 'non_paye'])
  });
  const referentialEntities = (rows) => {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    return REFERENTIAL_KEYS.map((key) => ({
      key,
      values: Array.from(new Set(rows.map((row) => String(row?.[key] ?? '').trim()).filter(Boolean)))
    }));
  };
  const referentialsFromEntities = (rows) => Object.fromEntries((rows || [])
    .filter((row) => row && typeof row.key === 'string' && Array.isArray(row.values))
    .map((row) => [row.key, Array.from(new Set(row.values.map((value) => String(value ?? '').trim()).filter(Boolean)))]));
  const referenceLabel = (value) => REFERENTIAL_LABELS[value] ||
    String(value).replace(/_/g, ' ').replace(/^./, (letter) => letter.toLocaleUpperCase('fr-FR'));
  const referenceChoices = (key, allowed) => {
    const source = state.referentials[key]?.length ? state.referentials[key] : REFERENTIAL_FALLBACKS[key] || [];
    const filtered = allowed ? source.filter((value) => allowed.has(value)) : source;
    return filtered.length ? filtered : (REFERENTIAL_FALLBACKS[key] || []);
  };
  const setReferenceOptions = (select, values) => {
    if (!select) return;
    const current = String(select.value || '');
    const options = Array.from(new Set((values || []).map((value) => String(value ?? '').trim()).filter(Boolean)));
    const selected = options.includes(current) ? current : options[0] || '';
    select.replaceChildren();
    for (const value of options) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = referenceLabel(value);
      select.append(option);
    }
    select.value = selected;
  };
  const renderReferenceOptions = () => {
    setReferenceOptions(q('#proActivityClientType'), referenceChoices('client_type'));
    setReferenceOptions(q('#proActivityClientStatus'), referenceChoices('client_statut'));
    setReferenceOptions(q('#proType'), referenceChoices('commande_type_operation', REFERENTIAL_ALLOWED.commande_type_operation));
    setReferenceOptions(q('#proPaymentStatus'), referenceChoices('paiement_statut', REFERENTIAL_ALLOWED.pro_paiement));
    setReferenceOptions(q('#proActivityPaymentStatus'), ['a_regler', 'paye', 'attente']);
  };

  const refreshLocalState = async () => {
    const [clients, products, operations, documents, orders, orderLines, referentials] = await Promise.all([
      state.storage.getAll('clients', { limit: 5000 }),
      state.storage.getAll('catalogue', { limit: 5000 }),
      state.storage.getAll('pending_operations', { limit: 5000 }),
      state.storage.getAll('documents', { limit: 5000 }),
      state.storage.getAll('commandes_pro', { limit: 5000 }),
      state.storage.getAll('commandes_pro_lignes', { limit: 5000 }),
      state.storage.getAll('referentiel', { limit: 100 })
    ]);
    state.clients = clients || [];
    state.products = products || [];
    state.operations = operations || [];
    state.documents = documents || [];
    state.orders = orders || [];
    state.orderLines = orderLines || [];
    state.referentials = referentialsFromEntities(referentials);
    renderReferenceOptions();
    renderClientOptions();
    renderLines();
    renderPending();
    renderOrders();
    window.dispatchEvent(new CustomEvent('lugdurum-v3-pro-orders-data-ready'));
  };

  const readRemoteTable = async (table, rowLimit = 10000) => {
    const rows = [];
    let cursor = '';
    for (let page = 0; page < 20; page += 1) {
      const options = { backend: 'v3', includeRevisions: true, limit: 500 };
      if (cursor) options.cursor = { [table]: cursor };
      const result = await window.LugdurumAPI.getCoreData([table], options);
      if (result?.ok !== true || !Array.isArray(result[table])) throw new Error('Réponse V3 incomplète pour ' + table + '.');
      rows.push(...result[table]);
      if (rows.length > rowLimit) throw new Error('La table ' + table + ' dépasse la limite de ' + rowLimit.toLocaleString('fr-FR') + ' lignes de ce module.');
      const pageInfo = result.pagination?.[table] || {};
      if (pageInfo.has_more !== true) return rows;
      cursor = String(pageInfo.next_cursor || '');
      if (!cursor) throw new Error('Curseur de pagination V3 absent pour ' + table + '.');
      if (page === 19) throw new Error('Pagination V3 trop longue pour ' + table + '.');
    }
    return rows;
  };

  const readLocal = async (message) => {
    await refreshLocalState();
    setText('#v3ProSource', message || (state.clients.length || state.products.length
      ? 'Cache IndexedDB · clients, catalogue et saisies disponibles hors ligne.'
      : 'Mode hors ligne · aucun client ni catalogue en cache.'));
  };

  const loadData = async () => {
    const session = currentSession();
    if (!session) return;
    const isAdmin = session.user?.role === 'admin';
    q('#v3ProOrdersApp').hidden = !isAdmin;
    q('#v3ProAccessDenied').hidden = isAdmin;
    if (!isAdmin) {
      setText('#v3ProSource', 'Accès administrateur requis.');
      return;
    }
    if (session.offline || navigator.onLine === false) {
      await readLocal();
      return;
    }
    setText('#v3ProSource', 'Lecture des clients, du catalogue et des commandes depuis D1…');
    try {
      const [clients, products, orders, orderLines, documents, referentialRows] = await Promise.all([
        readRemoteTable('clients'),
        readRemoteTable('catalogue'),
        readRemoteTable('commandesPro', 5000),
        readRemoteTable('commandesLignes', 5000),
        readRemoteTable('documents', 5000),
        readRemoteTable('referentiels', 1000).catch(() => [])
      ]);
      await state.storage.putEntities({ clients, catalogue: products, commandes_pro: orders,
        commandes_pro_lignes: orderLines, documents, referentiel: referentialEntities(referentialRows) }, { preservePending: true });
      state.orderPage = 0;
      await refreshLocalState();
      setText('#v3ProSource', clients.length + ' client(s), ' + products.length + ' référence(s) et ' +
        orders.length + ' commande(s) chargés depuis D1 · cache IndexedDB actualisé.');
      window.registerLugdurumV3ProOrdersServiceWorker?.();
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        q('#v3ProOrdersApp').hidden = true;
        q('#v3ProAccessDenied').hidden = false;
        setText('#v3ProSource', 'Accès refusé par le Worker.');
        return;
      }
      const cachedClients = await state.storage.getAll('clients', { limit: 5000 }).catch(() => []);
      const cachedProducts = await state.storage.getAll('catalogue', { limit: 5000 }).catch(() => []);
      if (cachedClients.length && cachedProducts.length) {
        await readLocal('Worker indisponible · affichage du cache IndexedDB. Aucune donnée distante n’a remplacé un cache incomplet.');
      } else {
        await refreshLocalState();
        setText('#v3ProSource', 'Lecture V3 non disponible : ' + (error?.message || 'erreur réseau') + '. Aucun repli vers V2.');
      }
    }
  };

  function renderClientOptions() {
    const select = q('#proClient');
    const prior = select.value;
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = state.clients.some(isSyncedClient) ? 'Choisir un client' : 'Aucun client synchronisé disponible';
    select.append(placeholder);
    state.clients.filter(isSyncedClient).sort((a, b) => clientName(a).localeCompare(clientName(b), 'fr'))
      .forEach((client) => {
        const option = document.createElement('option');
        option.value = String(client.client_id);
        option.textContent = clientName(client) + (client.ville ? ' · ' + client.ville : '');
        select.append(option);
      });
    if (prior && Array.from(select.options).some((option) => option.value === prior)) select.value = prior;
  }

  const addField = (row, labelText, control, className) => {
    const label = document.createElement('label');
    label.className = 'v3SaleField' + (className ? ' ' + className : '');
    const caption = document.createElement('span');
    caption.textContent = labelText;
    label.append(caption, control);
    row.append(label);
  };

  function renderLines() {
    const host = q('#proLines');
    host.replaceChildren();
    state.lineModels.forEach((model, index) => {
      const row = document.createElement('div');
      row.className = 'v3ProLine';
      row.dataset.lineIndex = String(index);
      const product = document.createElement('select');
      product.className = 'proSku';
      product.dataset.field = 'sku';
      product.setAttribute('aria-label', 'Produit pour la ligne ' + (index + 1));
      const empty = document.createElement('option');
      empty.value = '';
      empty.textContent = 'Choisir une référence';
      product.append(empty);
      state.products.filter(isActive).sort((a, b) => productName(a).localeCompare(productName(b), 'fr')).forEach((item) => {
        const option = document.createElement('option');
        option.value = String(item.sku_id || '');
        option.textContent = productName(item);
        product.append(option);
      });
      product.value = model.sku || '';
      addField(row, 'Produit', product, 'v3ProLineProduct');

      const quantity = document.createElement('input');
      quantity.type = 'number';
      quantity.min = '1';
      quantity.max = '100000';
      quantity.step = '1';
      quantity.inputMode = 'numeric';
      quantity.required = true;
      quantity.className = 'proQuantity';
      quantity.dataset.field = 'quantity';
      quantity.setAttribute('aria-label', 'Quantité pour la ligne ' + (index + 1));
      quantity.value = model.quantity || '1';
      addField(row, 'Qté facturée', quantity);

      const price = document.createElement('input');
      price.type = 'number';
      price.min = '0';
      price.max = '100000';
      price.step = '0.01';
      price.inputMode = 'decimal';
      price.required = true;
      price.className = 'proUnitPrice';
      price.dataset.field = 'price';
      price.setAttribute('aria-label', 'Prix unitaire TTC pour la ligne ' + (index + 1));
      price.value = model.price || '';
      addField(row, 'Prix unit. TTC', price);

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'v3ProRemove';
      remove.dataset.action = 'remove';
      remove.textContent = 'Retirer';
      remove.setAttribute('aria-label', 'Retirer la ligne ' + (index + 1));
      remove.hidden = state.lineModels.length <= 1;
      row.append(remove);

      const total = document.createElement('div');
      total.className = 'v3ProLineTotal';
      total.append(document.createTextNode('Montant ligne'));
      const amount = document.createElement('strong');
      amount.dataset.lineAmount = '';
      amount.textContent = formatMoney(0);
      total.append(amount);
      row.append(total);
      host.append(row);
    });
    updateTotals();
  }

  function updateTotals() {
    let total = 0;
    const rows = Array.from(q('#proLines').querySelectorAll('.v3ProLine'));
    rows.forEach((row, index) => {
      const model = state.lineModels[index] || {};
      const quantity = Number(model.quantity);
      const unitCents = moneyCents(model.price);
      const lineCents = Number.isSafeInteger(quantity) && quantity > 0 && Number.isSafeInteger(unitCents)
        ? quantity * unitCents : null;
      if (Number.isSafeInteger(lineCents)) total += lineCents;
      const output = row.querySelector('[data-line-amount]');
      if (output) output.textContent = Number.isSafeInteger(lineCents) ? formatMoney(lineCents) : '—';
    });
    setText('#proTotal', formatMoney(total));
  }

  function renderPending() {
    const host = q('#proPending');
    host.replaceChildren();
    const rows = state.operations.filter((operation) => operation.type === 'pro-order.save' &&
      !['confirmed', 'resolved', 'superseded'].includes(String(operation.state || '')))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'v3ProEmpty';
      empty.textContent = 'Aucune saisie locale.';
      host.append(empty);
      return;
    }
    rows.slice(0, 50).forEach((operation) => {
      const card = document.createElement('article');
      card.className = 'v3ProPendingCard';
      const title = document.createElement('strong');
      title.textContent = clean(operation.payload?.document?.numero_document || operation.payload?.commande?.commande_id || 'Facture sans numéro');
      const detail = document.createElement('p');
      const date = clean(operation.payload?.commande?.date_commande);
      const client = state.clients.find((row) => String(row.client_id) === String(operation.payload?.commande?.client_id));
      detail.textContent = (client ? clientName(client) + ' · ' : '') + date + ' · ' + formatMoney(moneyCents(operation.payload?.commande?.montant_total_ttc) || 0);
      const status = document.createElement('p');
      status.dataset.state = String(operation.state || 'pending');
      const error = clean(operation.last_error);
      const currentRevision = Number(operation.conflict_details?.current_revision);
      status.textContent = operation.state === 'conflict'
        ? (error === 'pro_order_client_revision_conflict'
          ? 'Conflit de révision client' + (Number.isSafeInteger(currentRevision) ? ' · D1 indique la révision ' + currentRevision : '') + ' · aucune nouvelle tentative automatique'
          : 'Conflit à arbitrer · ' + (error || 'réponse 409') + ' · aucune nouvelle tentative automatique')
        : operation.state === 'needs_intervention'
          ? 'À vérifier · ' + (error || 'synchronisation non confirmée')
          : operation.state === 'retry' ? 'En attente d’une nouvelle tentative'
            : 'En attente de synchronisation · non confirmée dans D1';
      card.append(title, detail, status);
      if (operation.state === 'conflict' && error === 'pro_order_client_revision_conflict') {
        const actions = document.createElement('div');
        actions.className = 'v3ProPendingActions';
        const rebase = document.createElement('button');
        rebase.type = 'button';
        rebase.className = 'v3SaleButton ghost';
        rebase.dataset.action = 'rebase-client-revision';
        rebase.dataset.operationId = String(operation.operation_id || '');
        rebase.disabled = state.busy;
        rebase.textContent = 'Relire le client dans D1 et reprendre';
        actions.append(rebase);
        card.append(actions);
      }
      host.append(card);
    });
  }

  function renderOrders() {
    const host = q('#proOrderList');
    if (!host) return;
    host.replaceChildren();
    const pageSize = 10;
    const query = clean(q('#proOrderSearch')?.value).toLocaleLowerCase('fr-FR');
    const filter = q('#proOrderStatusFilter')?.value || 'all';
    const normalStatus = (value) => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/\s+/g, '_');
    const byId = new Map();
    (state.orders || []).forEach((row) => {
      const id = clean(row.commande_id);
      if (id) byId.set(id, row);
    });
    let rows = Array.from(byId.values());
    if (filter === 'active') rows = rows.filter((row) => !['facturee', 'annulee', 'annule', 'terminee', 'termine'].includes(normalStatus(row.statut)));
    else if (filter !== 'all') rows = rows.filter((row) => normalStatus(row.statut) === filter);
    if (query) rows = rows.filter((row) => {
      const client = (state.clients || []).find((item) => String(item.client_id) === String(row.client_id));
      const lines = (state.orderLines || []).filter((line) => String(line.commande_id) === String(row.commande_id));
      const documents = (state.documents || []).filter((doc) => String(doc.commande_id) === String(row.commande_id));
      const haystack = [
        row.commande_id, row.client_id, row.type_operation, row.date_commande,
        row.date_livraison_prevue, row.statut, row.paiement_statut, row.mode_paiement,
        row.note, client ? clientName(client) : '',
        ...lines.map((line) => {
          const product = (state.products || []).find((item) => String(item.sku_id) === String(line.sku_id));
          return [line.sku_id, product ? productName(product) : '', line.note].join(' ');
        }),
        ...documents.map((doc) => [doc.numero_document, doc.type_document, doc.statut].join(' '))
      ].join(' ').toLocaleLowerCase('fr-FR');
      return haystack.includes(query);
    });
    rows.sort((a, b) => String(b.date_commande || '').localeCompare(String(a.date_commande || '')) ||
      String(b.commande_id || '').localeCompare(String(a.commande_id || '')));
    const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
    state.orderPage = Math.min(Math.max(0, state.orderPage), pageCount - 1);
    const pageRows = rows.slice(state.orderPage * pageSize, (state.orderPage + 1) * pageSize);
    q('#proOrderPage').textContent = 'Page ' + (state.orderPage + 1) + ' sur ' + pageCount + ' · ' + rows.length + ' commande(s)';
    q('#proOrderPrev').disabled = state.orderPage <= 0;
    q('#proOrderNext').disabled = state.orderPage >= pageCount - 1;
    if (!pageRows.length) {
      const empty = document.createElement('p');
      empty.className = 'v3ProEmpty';
      empty.textContent = rows.length ? 'Aucune commande sur cette page.' : (query || filter !== 'all'
        ? 'Aucun résultat pour ces filtres.' : 'Aucune commande professionnelle dans le cache.');
      host.append(empty);
      return;
    }
    const quantity = (value) => {
      const n = Number(value);
      return Number.isFinite(n) ? new Intl.NumberFormat('fr-FR').format(n) : '0';
    };
    const displayStatus = (value) => clean(value).replace(/_/g, ' ') || 'État non renseigné';
    pageRows.forEach((order) => {
      const card = document.createElement('article');
      card.className = 'v3ProOrderCard';
      const top = document.createElement('div');
      top.className = 'v3ProOrderTop';
      const identity = document.createElement('div');
      const title = document.createElement('strong');
      const client = (state.clients || []).find((row) => String(row.client_id) === String(order.client_id));
      title.textContent = client ? clientName(client) : clean(order.client_id || 'Client non renseigné');
      const meta = document.createElement('span');
      meta.className = 'v3ProOrderMeta';
      meta.textContent = [clean(order.commande_id), clean(order.date_commande), displayStatus(order.type_operation)].filter(Boolean).join(' · ');
      identity.append(title, meta);
      const badge = document.createElement('span');
      badge.className = 'v3ProOrderStatus';
      badge.dataset.status = normalStatus(order.statut);
      badge.textContent = displayStatus(order.statut);
      if (order._v3_sync_state === 'pending') {
        const local = document.createElement('span');
        local.className = 'v3ProLocalBadge';
        local.textContent = 'Local · non synchronisée';
        badge.append(document.createTextNode(' · '), local);
      }
      top.append(identity, badge);
      const total = document.createElement('div');
      total.className = 'v3ProOrderTotal';
      const totalLabel = document.createElement('span');
      totalLabel.textContent = 'Montant commande';
      const totalValue = moneyCents(order.montant_total_ttc);
      const amount = document.createElement('strong');
      amount.textContent = totalValue === null ? 'Montant à vérifier' : formatMoney(totalValue);
      total.append(totalLabel, amount);
      const payment = document.createElement('p');
      payment.className = 'v3ProOrderMeta';
      payment.textContent = 'Règlement : ' + displayStatus(order.paiement_statut) +
        (order.mode_paiement ? ' · ' + displayStatus(order.mode_paiement) : '') +
        (order.date_livraison_prevue ? ' · Livraison prévue : ' + order.date_livraison_prevue : '');
      const lineHost = document.createElement('div');
      lineHost.className = 'v3ProOrderLines';
      const lines = (state.orderLines || []).filter((line) => String(line.commande_id) === String(order.commande_id));
      if (lines.length) {
        lines.forEach((line) => {
          const lineCard = document.createElement('div');
          lineCard.className = 'v3ProOrderLine';
          const product = (state.products || []).find((row) => String(row.sku_id) === String(line.sku_id));
          const lineName = document.createElement('strong');
          lineName.textContent = (product ? productName(product) : clean(line.sku_id || 'Produit')) +
            ' · commandée ' + quantity(line.quantite);
          const counts = document.createElement('span');
          counts.textContent = 'Déposées : ' + quantity(line.quantite_deposee) +
            ' · vendues : ' + quantity(line.quantite_vendue) +
            ' · reprises : ' + quantity(line.quantite_reprise) +
            ' · facturées : ' + quantity(line.quantite_facturee);
          lineCard.append(lineName, counts);
          lineHost.append(lineCard);
        });
      } else {
        const none = document.createElement('span');
        none.textContent = 'Aucune ligne synchronisée.';
        lineHost.append(none);
      }
      const docHost = document.createElement('p');
      docHost.className = 'v3ProOrderMeta';
      const docs = (state.documents || []).filter((doc) => String(doc.commande_id) === String(order.commande_id));
      docHost.textContent = docs.length
        ? docs.map((doc) => displayStatus(doc.type_document) + ' ' + clean(doc.numero_document || 'sans numéro') +
          ' · ' + displayStatus(doc.statut)).join(' · ')
        : 'Aucun document associé.';
      card.append(top, total, payment, lineHost, docHost);
      host.append(card);
    });
  }

  const checkDuplicateInvoice = (number) => {
    const key = clean(number).toLocaleUpperCase('fr-FR');
    const saved = state.documents.some((row) => clean(row.numero_document).toLocaleUpperCase('fr-FR') === key);
    const pending = state.operations.some((operation) => operation.type === 'pro-order.save' && operation.state !== 'confirmed' &&
      clean(operation.payload?.document?.numero_document).toLocaleUpperCase('fr-FR') === key);
    if (saved || pending) throw new Error('Ce numéro de facture existe déjà dans le cache local.');
  };

  const resetForm = (preserveMessage = false) => {
    const status = q('#v3ProFormStatus');
    const priorMessage = status?.textContent || '';
    const priorKind = status?.dataset.kind || '';
    q('#v3ProOrderForm').reset();
    q('#proOrderDate').value = localDate();
    q('#proInvoiceDate').value = localDate();
    q('#proDueDate').value = '';
    state.lineModels = [{ sku: '', quantity: '1', price: '' }];
    renderLines();
    if (preserveMessage) setMessage(priorMessage, priorKind);
    else setMessage('', '');
  };

  const syncOne = async (operationId) => {
    const sync = window.LugdurumSyncV3.create({
      storage: state.storage,
      baseUrl: config.apiBaseUrl,
      getAccessToken: () => window.LugdurumV3Auth.getAccessToken()
    });
    return sync.syncOnce({ operationId });
  };

  const resolveProOrderClientConflict = async (operationId, button) => {
    if (state.busy) return;
    state.busy = true;
    button.disabled = true;
    q('#proSave').disabled = true;
    try {
      const session = currentSession();
      if (!session || session.user?.role !== 'admin') throw new Error('Une session administrateur est requise.');
      if (session.offline || navigator.onLine === false) {
        throw new Error('Une connexion est nécessaire pour relire le client courant dans D1.');
      }
      const operation = await state.storage.get('pending_operations', operationId);
      if (!operation || operation.type !== 'pro-order.save' || operation.state !== 'conflict' ||
          operation.last_error !== 'pro_order_client_revision_conflict') {
        throw new Error('Ce conflit n’est plus disponible pour arbitrage.');
      }
      const clientId = String(operation.payload?.commande?.client_id || '').trim();
      const priorRevision = Number(operation.payload?.expected_revisions?.client);
      if (!clientId || !Number.isSafeInteger(priorRevision) || priorRevision < 1) {
        throw new Error('La commande ou sa révision client attendue est invalide.');
      }
      setMessage('Relecture du client courant dans D1…', 'pending');
      const remoteClients = await readRemoteTable('clients');
      const remoteClient = remoteClients.find((row) => String(row.client_id || '') === clientId);
      if (!remoteClient) throw new Error('Le client est introuvable dans D1. La commande reste en conflit.');
      const remoteRevision = Number(remoteClient._server_revision);
      if (!Number.isSafeInteger(remoteRevision) || remoteRevision <= priorRevision) {
        throw new Error('La révision relue dans D1 n’a pas avancé. La commande reste en conflit.');
      }
      const cachedClient = await state.storage.get('clients', clientId);
      if (cachedClient?._v3_sync_state === 'pending') {
        throw new Error('Le client a aussi des changements locaux en attente. Synchronise-les avant de reprendre la commande.');
      }
      const now = nowIso();
      const newOperationId = 'op:pro-order:' + randomUuid();
      const resolved = await state.storage.resolveProOrderClientConflict(operationId, remoteClient, {
        operation_id: newOperationId, type: 'pro-order.save',
        user_id: String(session.user.user_id || ''), state: 'pending',
        attempts: 0, created_at: now, next_attempt_at: now
      });
      await refreshLocalState();
      setMessage('Nouvelle opération créée avec la révision ' + resolved.remote_revision +
        ' de D1. Vérification ponctuelle du Worker…', 'pending');
      const syncResult = await syncOne(resolved.operation_id);
      const result = syncResult.results?.find((row) => row.operation_id === resolved.operation_id);
      await refreshLocalState();
      if (result?.state === 'confirmed') {
        setMessage('Commande confirmée par le Worker et enregistrée dans D1.', 'success');
      } else if (result?.state === 'conflict') {
        setMessage('D1 a de nouveau changé pendant la reprise. La commande reste en conflit et attend un nouvel arbitrage explicite.', 'pending');
      } else if (result?.state === 'needs_intervention') {
        setMessage('Le Worker n’a pas confirmé la nouvelle opération (' + (result.error || 'à vérifier') +
          '). La saisie reste dans IndexedDB.', 'pending');
      } else {
        setMessage('Nouvelle opération conservée dans IndexedDB; aucune confirmation D1 reçue.', 'pending');
      }
    } catch (error) {
      setMessage(error?.message || 'Impossible d’arbitrer ce conflit.', 'error');
      try { await refreshLocalState(); } catch {}
    } finally {
      state.busy = false;
      q('#proSave').disabled = false;
    }
  };

  const saveOrder = async () => {
    const session = currentSession();
    if (!session || session.user?.role !== 'admin') throw new Error('Une session administrateur est requise.');
    const client = state.clients.find((row) => String(row.client_id) === String(q('#proClient').value));
    if (!client || !isSyncedClient(client)) throw new Error('Choisis un client déjà confirmé dans D1.');
    const clientRevision = Number(client._server_revision);
    if (!Number.isSafeInteger(clientRevision) || clientRevision < 1) throw new Error('Révision serveur du client manquante.');
    const invoiceNumber = clean(q('#proInvoiceNumber').value);
    if (!invoiceNumber) throw new Error('Le numéro de la facture déjà émise est obligatoire.');
    checkDuplicateInvoice(invoiceNumber);
    const orderDate = q('#proOrderDate').value;
    const invoiceDate = q('#proInvoiceDate').value;
    const dueDate = q('#proDueDate').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(orderDate) || !/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate) ||
        (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate))) throw new Error('Vérifie les dates de commande et de facture.');
    const lineTime = nowIso();
    const commandeId = 'CP_HIST_' + randomUuid().replace(/-/g, '').toUpperCase();
    const documentId = 'DOC_HIST_' + randomUuid().replace(/-/g, '').toUpperCase();
    const lines = [];
    let totalCents = 0;
    state.lineModels.forEach((model, index) => {
      const product = state.products.find((row) => String(row.sku_id) === String(model.sku || ''));
      const quantity = Number(model.quantity);
      const unitCents = moneyCents(model.price);
      if (!product || !String(product.sku_id || '').trim()) throw new Error('Choisis un produit sur chaque ligne.');
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) throw new Error('La quantité facturée doit être un entier positif.');
      if (!Number.isSafeInteger(unitCents) || unitCents < 0) throw new Error('Saisis un prix unitaire valide au centime.');
      const lineCents = unitCents * quantity;
      if (!Number.isSafeInteger(lineCents)) throw new Error('Montant de ligne trop élevé.');
      totalCents += lineCents;
      const lineId = commandeId + '_L' + String(index + 1).padStart(3, '0');
      lines.push({
        commande_ligne_id: lineId, commande_id: commandeId, sku_id: String(product.sku_id),
        quantite: quantity, quantite_deposee: '', quantite_vendue: '', quantite_reprise: '',
        quantite_facturee: quantity, prix_unitaire_ttc: moneyString(unitCents),
        prix_unitaire_ht: moneyString(unitCents), taux_tva: '0',
        total_ligne_ttc: moneyString(lineCents), total_ligne_ht: moneyString(lineCents),
        note: '', created_at: lineTime, updated_at: lineTime
      });
    });
    if (totalCents <= 0) throw new Error('Le total facturé doit être supérieur à 0 €.');
    const paymentStatus = q('#proPaymentStatus').value;
    const invoiceStatus = paymentStatus === 'paye' ? 'payee' : 'facture_creee';
    const commande = {
      commande_id: commandeId, client_id: String(client.client_id),
      type_operation: q('#proType').value, date_commande: orderDate,
      date_livraison_prevue: q('#proDeliveryDate').value || '', statut: 'facturee',
      montant_total_ttc: moneyString(totalCents), montant_total_ht: moneyString(totalCents),
      taux_tva: '0', montant_tva: '0', mode_paiement: q('#proPaymentMethod').value,
      paiement_statut: paymentStatus, note: clean(q('#proNote').value),
      created_at: lineTime, updated_at: lineTime
    };
    const documentRow = {
      document_id: documentId, type_document: 'facture', client_id: String(client.client_id),
      commande_id: commandeId, numero_document: invoiceNumber, date_document: invoiceDate,
      date_echeance: dueDate || '', statut: invoiceStatus, prestataire: 'historique',
      prestataire_document_id: '', pdf_url: '', montant_ttc: moneyString(totalCents),
      montant_ht: moneyString(totalCents), taux_tva: '0', montant_tva: '0',
      email_envoye_at: '', prestataire_payload_json: '{"source":"SAISIE_HISTORIQUE_PRO","facture_emise_par_lugdurum_v3":false}',
      note: 'Référence d’une facture déjà émise; aucune facture n’est créée par Lugdurum V3.',
      created_at: lineTime, updated_at: lineTime
    };
    const operationId = 'op:pro-order:' + randomUuid();
    const operation = {
      operation_id: operationId, type: 'pro-order.save',
      user_id: String(session.user.user_id || ''), state: 'pending',
      attempts: 0, created_at: lineTime, next_attempt_at: lineTime
    };
    await state.storage.persistProOrderBundle({
      commande, lignes: lines, document: documentRow,
      expected_revisions: { client: clientRevision }
    }, operation);
    await refreshLocalState();
    if (session.offline || navigator.onLine === false) {
      setMessage('Commande et référence de facture enregistrées ensemble dans IndexedDB. Synchronisation en attente du retour en ligne.', 'pending');
      resetForm(true);
      return;
    }
    try {
      const syncResult = await syncOne(operationId);
      const result = syncResult.results?.find((row) => row.operation_id === operationId);
      await refreshLocalState();
      if (result?.state === 'confirmed') {
        setMessage('Commande historique confirmée par le Worker et enregistrée dans D1.', 'success');
      } else if (result?.state === 'conflict') {
        const message = result.error === 'pro_order_client_revision_conflict'
          ? 'Conflit de révision client'
          : 'Conflit de synchronisation';
        setMessage('Saisie conservée dans IndexedDB. ' + message + ' (' + (result.error || 'HTTP 409') +
          '); aucune confirmation D1 et aucune nouvelle tentative automatique.', 'pending');
      } else if (result?.state === 'needs_intervention') {
        setMessage('Saisie conservée dans IndexedDB. Synchronisation refusée (' + (result.error || 'à vérifier') + ') ; aucune confirmation D1.', 'pending');
      } else {
        setMessage('Saisie conservée dans IndexedDB. Synchronisation non confirmée; état : ' + (result?.state || syncResult.blocked || 'à vérifier') + '.', 'pending');
      }
    } catch (error) {
      await refreshLocalState();
      setMessage('Saisie conservée dans IndexedDB. Synchronisation non confirmée : ' + (error?.message || 'erreur réseau') + '.', 'pending');
    }
    resetForm(true);
  };

  const bind = () => {
    if (!enabled) {
      q('#v3ProLocalOnlyError').hidden = false;
      q('#v3AuthPanel').hidden = true;
      return;
    }
    if (!window.LugdurumStorageV3?.create) {
      setText('#v3ProSource', 'IndexedDB V3 indisponible.');
      return;
    }
    state.storage = window.LugdurumStorageV3.create();
    state.lineModels = [{ sku: '', quantity: '1', price: '' }];
    q('#proOrderDate').value = localDate();
    q('#proInvoiceDate').value = localDate();
    renderLines();
    q('#v3ProRefresh').addEventListener('click', loadData);
    q('#proPending').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action="rebase-client-revision"]');
      if (!button) return;
      resolveProOrderClientConflict(button.dataset.operationId, button);
    });
    window.addEventListener('lugdurum-v3-pro-activity-saved', refreshLocalState);
    q('#proOrderSearch').addEventListener('input', () => { state.orderPage = 0; renderOrders(); });
    q('#proOrderStatusFilter').addEventListener('change', () => { state.orderPage = 0; renderOrders(); });
    q('#proOrderPrev').addEventListener('click', () => { state.orderPage = Math.max(0, state.orderPage - 1); renderOrders(); });
    q('#proOrderNext').addEventListener('click', () => { state.orderPage += 1; renderOrders(); });
    q('#proAddLine').addEventListener('click', () => {
      if (state.lineModels.length >= 100) return;
      state.lineModels.push({ sku: '', quantity: '1', price: '' });
      renderLines();
    });
    q('#proLines').addEventListener('input', (event) => {
      const control = event.target.closest('[data-field]');
      const row = control?.closest('[data-line-index]');
      if (!control || !row) return;
      state.lineModels[Number(row.dataset.lineIndex)][control.dataset.field === 'quantity' ? 'quantity'
        : control.dataset.field === 'price' ? 'price' : 'sku'] = control.value;
      updateTotals();
    });
    q('#proLines').addEventListener('change', (event) => {
      const control = event.target.closest('[data-field]');
      const row = control?.closest('[data-line-index]');
      if (!control || !row) return;
      state.lineModels[Number(row.dataset.lineIndex)][control.dataset.field === 'quantity' ? 'quantity'
        : control.dataset.field === 'price' ? 'price' : 'sku'] = control.value;
      updateTotals();
    });
    q('#proLines').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action="remove"]');
      const row = button?.closest('[data-line-index]');
      if (!row || state.lineModels.length <= 1) return;
      state.lineModels.splice(Number(row.dataset.lineIndex), 1);
      renderLines();
    });
    q('#proPaymentStatus').addEventListener('change', () => {
      q('#proInvoiceStatus').value = q('#proPaymentStatus').value === 'paye' ? 'Payée' : 'Émise, règlement à suivre';
    });
    q('#proReset').addEventListener('click', () => setMessage('', ''));
    q('#v3ProOrderForm').addEventListener('reset', () => {
      window.setTimeout(() => {
        q('#proOrderDate').value = localDate();
        q('#proInvoiceDate').value = localDate();
        q('#proInvoiceStatus').value = 'Payée';
        state.lineModels = [{ sku: '', quantity: '1', price: '' }];
        renderLines();
      }, 0);
    });
    q('#v3ProOrderForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (state.busy) return;
      state.busy = true;
      q('#proSave').disabled = true;
      setMessage('Enregistrement atomique dans IndexedDB…', '');
      try {
        await saveOrder();
      } catch (error) {
        setMessage(error?.message || 'Enregistrement local impossible.', 'error');
      } finally {
        state.busy = false;
        q('#proSave').disabled = false;
        renderPending();
      }
    });
    q('#v3ProDeniedLogout').addEventListener('click', () => window.LugdurumV3Auth.logout());
    window.addEventListener('lugdurum-v3-auth-change', (event) => {
      if (event.detail?.authenticated) loadData();
      else {
        q('#v3ProOrdersApp').hidden = true;
        q('#v3ProAccessDenied').hidden = true;
        setText('#v3ProSource', 'Connecte-toi pour charger les clients et le catalogue.');
      }
    });
    if (window.LugdurumV3Auth?.isAuthenticated?.()) loadData();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();
})();