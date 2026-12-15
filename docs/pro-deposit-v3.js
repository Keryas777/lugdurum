(() => {
  'use strict';

  const config = window.LugdurumV3Config || {};
  const enabled = config.environment === 'development' &&
    config.modules?.proOrders === 'v3' &&
    new URLSearchParams(location.search).get('backend') === 'v3' &&
    (window.LugdurumV3PreprodHost === true || ['localhost', '127.0.0.1'].includes(String(location.hostname || '').toLowerCase()));
  const q = (selector) => document.querySelector(selector);
  const state = {
    storage: null, clients: [], products: [], offers: [], orders: [], orderLines: [],
    inputs: Object.create(null), global20Deposits: Object.create(null), operations: [], mode20: 'global', newClientMode: false, newClientDraftId: '', newClientDraftSignature: '', amountTouched: false, busy: false
  };
  const clean = (value) => String(value == null ? '' : value).trim();
  const nowIso = () => new Date().toISOString();
  const currentSession = () => window.LugdurumV3Auth?.getSession?.() || null;
  const randomUuid = () => {
    if (typeof window.crypto?.randomUUID === 'function') return window.crypto.randomUUID();
    if (typeof window.crypto?.getRandomValues !== 'function') throw new Error('Générateur d’identifiants sécurisé indisponible.');
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  };
  const localDate = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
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
  const clientName = (row) => clean(row?.nom_commercial || row?.raison_sociale || row?.client_id);
  const productName = (row) => {
    const code = clean(row?.parfum_code);
    const name = clean(row?.parfum_nom || row?.nom || row?.libelle || row?.sku_id);
    const format = Number(row?.format_cl);
    return [code, name, Number.isFinite(format) && format > 0 ? format + ' cL' : '', clean(row?.sku_id)]
      .filter(Boolean).join(' · ');
  };
  const truthy = (value) => value === true || ['1', 'true', 'oui', 'yes'].includes(String(value || '').trim().toLowerCase());
  const isSyncedClient = (row) => Number(row?._server_revision) >= 1 && row?._v3_sync_state !== 'pending';
  const normalizeKey = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const setStatus = (message, kind) => {
    const node = q('#v3ProActivityStatus');
    if (!node) return;
    node.textContent = message || '';
    node.dataset.kind = kind || '';
  };

  const loadSnapshot = async () => {
    const session = currentSession();
    if (!enabled || !session || session.user?.role !== 'admin' || !state.storage) return;
    try {
      const [clients, products, offers, orders, orderLines, operations] = await Promise.all([
        state.storage.getAll('clients', { limit: 5000 }),
        state.storage.getAll('catalogue', { limit: 5000 }),
        state.storage.getAll('offres_vente', { limit: 1000 }),
        state.storage.getAll('commandes_pro', { limit: 5000 }),
        state.storage.getAll('commandes_pro_lignes', { limit: 10000 }),
        state.storage.getAll('pending_operations', { limit: 5000 })
      ]);
      state.clients = clients || [];
      state.products = products || [];
      state.offers = offers || [];
      state.orders = orders || [];
      state.orderLines = orderLines || [];
      state.operations = operations || [];
      if (!state.offers.length && navigator.onLine !== false && !state.offersLoaded) {
        state.offersLoaded = true;
        try {
          const result = await window.LugdurumAPI.getCoreData(['offresVente'], {
            backend: 'v3', includeRevisions: true, limit: 500
          });
          const remoteOffers = Array.isArray(result?.offresVente) ? result.offresVente : [];
          if (result?.ok === true) {
            await state.storage.putEntities({ offres_vente: remoteOffers }, { preservePending: true });
            state.offers = remoteOffers;
          }
        } catch {}
      }
      renderClients();
      renderPendingActivity();
      renderLines();
      renderTotals();
    } catch (error) {
      setStatus('Lecture du cache professionnel indisponible : ' + (error?.message || 'erreur IndexedDB') + '.', 'error');
    }
  };

  const renderClients = () => {
    const select = q('#proActivityClient');
    if (!select) return;
    const prior = select.value;
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    const available = state.clients.filter(isSyncedClient).sort((a, b) => clientName(a).localeCompare(clientName(b), 'fr'));
    placeholder.textContent = available.length ? 'Choisir un client synchronisé' : 'Aucun client synchronisé en cache';
    select.append(placeholder);
    available.forEach((client) => {
      const option = document.createElement('option');
      option.value = String(client.client_id);
      option.textContent = clientName(client) + (client.ville ? ' · ' + client.ville : '');
      select.append(option);
    });
    if (prior && Array.from(select.options).some((option) => option.value === prior)) select.value = prior;
    select.disabled = state.newClientMode;
    select.required = !state.newClientMode;
    const toggle = q('#proActivityNewClientToggle');
    if (toggle) {
      toggle.textContent = state.newClientMode ? 'Choisir un client synchronisé' : 'Créer un nouveau client';
      toggle.setAttribute('aria-expanded', String(state.newClientMode));
    }
    const panel = q('#proActivityNewClientPanel');
    if (panel) panel.hidden = !state.newClientMode;
    const commercialName = q('#proActivityClientCommercialName');
    if (commercialName) commercialName.required = state.newClientMode;
  };

  const clientDraft = () => {
    const commercial = clean(q('#proActivityClientCommercialName')?.value);
    const legal = clean(q('#proActivityClientLegalName')?.value);
    const name = commercial || legal;
    const rawSiret = clean(q('#proActivityClientSiret')?.value);
    if (!name) return null;
    const signature = [
      rawSiret.replace(/\D/g, ''),
      commercial.toLocaleLowerCase('fr-FR'),
      legal.toLocaleLowerCase('fr-FR')
    ].join('|');
    if (!state.newClientDraftId || state.newClientDraftSignature !== signature) {
      state.newClientDraftId = 'CLI_' + randomUuid();
      state.newClientDraftSignature = signature;
    }
    const timestamp = nowIso();
    return {
      client_id: state.newClientDraftId,
      type_client: clean(q('#proActivityClientType')?.value || 'caviste'),
      nom_commercial: commercial || legal,
      raison_sociale: legal,
      siren: clean(q('#proActivityClientSiren')?.value),
      siret: rawSiret,
      email: clean(q('#proActivityClientEmail')?.value),
      telephone: clean(q('#proActivityClientPhone')?.value),
      adresse: clean(q('#proActivityClientAddress')?.value),
      code_postal: clean(q('#proActivityClientZip')?.value),
      ville: clean(q('#proActivityClientCity')?.value),
      contact_nom: clean(q('#proActivityClientContact')?.value),
      statut: clean(q('#proActivityClientStatus')?.value || 'client_actif'),
      conditions_paiement: clean(q('#proActivityClientPaymentTerms')?.value),
      remise_habituelle: clean(q('#proActivityClientDiscount')?.value),
      source_contact: clean(q('#proActivityClientSource')?.value),
      note: clean(q('#proActivityClientNote')?.value),
      created_at: timestamp,
      updated_at: timestamp
    };
  };
  const selectedClientId = () => state.newClientMode
    ? (clientDraft()?.client_id || '__NEW_CLIENT__') : clean(q('#proActivityClient')?.value);
  const clientOrders = () => {
    const id = selectedClientId();
    const validIds = new Set(state.orders.filter((order) => String(order.client_id) === id &&
      !['annule', 'annulee', 'refuse', 'refusee'].includes(normalizeKey(order.statut || order.paiement_statut || 'valide')))
      .map((order) => String(order.commande_id)));
    return state.orderLines.filter((line) => validIds.has(String(line.commande_id)));
  };
  const stockBySku = () => {
    const stock = new Map();
    clientOrders().forEach((line) => {
      const sku = String(line.sku_id || '');
      stock.set(sku, (stock.get(sku) || 0) + Number(line.quantite_deposee || 0) -
        Number(line.quantite_vendue || 0) - Number(line.quantite_reprise || 0));
    });
    return stock;
  };
  const availableFor = (sku, stock) => {
    if (sku === 'VIRT_20CL_MIXTE') {
      const sku20 = new Set(state.products.filter((p) => Number(p.format_cl) === 20).map((p) => String(p.sku_id)));
      let sum = Number(stock.get(sku) || 0);
      sku20.forEach((id) => { sum += Number(stock.get(id) || 0); });
      return Math.max(0, Math.floor(sum));
    }
    return Math.max(0, Math.floor(Number(stock.get(sku) || 0)));
  };
  const isAvailableProduct = (product) => {
    const format = Number(product?.format_cl);
    return (format === 20 || format === 50) &&
      (truthy(product.vendable_seul) || truthy(product.composable_coffret)) &&
      product.sku_id && String(product.actif).toLowerCase() !== 'false';
  };
  const modeProducts = () => {
    const products = state.products.filter(isAvailableProduct).map((product) =>
      state.mode20 === 'global' && Number(product.format_cl) === 20
        ? { ...product, globalDepositOnly: true } : product);
    if (state.mode20 === 'global') {
      const has20 = state.products.some((product) => isAvailableProduct(product) && Number(product.format_cl) === 20) ||
        state.orders.some((order) => state.orderLines.some((line) => line.commande_id === order.commande_id && Number(line.format_cl) === 20));
      if (has20) products.push({ sku_id: 'VIRT_20CL_MIXTE', parfum_code: '20 cL', parfum_nom: 'Mixte · sans détail parfum', format_cl: 20, virtual: true });
    }
    const unique = new Map(products.map((product) => [String(product.sku_id), product]));
    return Array.from(unique.values())
      .sort((a, b) => Number(a.format_cl) - Number(b.format_cl) || productName(a).localeCompare(productName(b), 'fr'));
  };
  const visibleProducts = () => {
    const search = clean(q('#proActivitySearch')?.value).toLocaleLowerCase('fr-FR');
    return modeProducts().filter((product) => !search ||
      productName(product).toLocaleLowerCase('fr-FR').includes(search));
  };

  const createNumberInput = (sku, field, label, maxValue, defaultValue = '') => {
    const wrapper = document.createElement('label');
    wrapper.className = 'v3ActivityQuantity';
    const caption = document.createElement('span');
    caption.textContent = label;
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.step = '1';
    input.inputMode = 'numeric';
    input.max = String(Math.max(0, maxValue));
    const model = state.inputs[sku] || {};
    input.value = Object.prototype.hasOwnProperty.call(model, field)
      ? String(model[field] == null ? '' : model[field]) : String(defaultValue || '');
    input.dataset.sku = sku;
    input.dataset.field = field;
    input.setAttribute('aria-label', label + ' — ' + sku);
    wrapper.append(caption, input);
    return wrapper;
  };

  const createGlobal20DepositInput = (sku) => {
    const wrapper = document.createElement('label');
    wrapper.className = 'v3ActivityQuantity';
    const caption = document.createElement('span');
    caption.textContent = 'Réassorti';
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.step = '1';
    input.inputMode = 'numeric';
    input.max = '100000';
    input.value = String(state.global20Deposits[sku] || '');
    input.dataset.globalSku = sku;
    input.setAttribute('aria-label', 'Réassorti — ' + sku);
    wrapper.append(caption, input);
    return wrapper;
  };

  const renderLines = () => {
    const host = q('#proActivityLines');
    if (!host) return;
    host.replaceChildren();
    const stock = stockBySku();
    const products = visibleProducts();
    if (!selectedClientId()) {
      const empty = document.createElement('p');
      empty.className = 'v3ProEmpty';
      empty.textContent = 'Choisis un client pour consulter son stock disponible.';
      host.append(empty);
      return;
    }
    if (!products.length) {
      const empty = document.createElement('p');
      empty.className = 'v3ProEmpty';
      empty.textContent = 'Aucun produit correspondant dans le cache catalogue.';
      host.append(empty);
      return;
    }
    products.forEach((product) => {
      const sku = String(product.sku_id);
      const card = document.createElement('article');
      card.className = 'v3ActivityRow';
      if (product.globalDepositOnly) card.classList.add('v3ActivityDepositOnly');
      card.dataset.sku = sku;
      const head = document.createElement('div');
      head.className = 'v3ActivityRowHead';
      const title = document.createElement('strong');
      title.textContent = productName(product);
      const stockNote = document.createElement('span');
      const available = availableFor(sku, stock);
      stockNote.textContent = product.globalDepositOnly
        ? 'Réassort saisi par parfum · le stock 20 cL reste suivi globalement'
        : 'Stock actuel estimé : ' + available;
      const soldPreview = document.createElement('span');
      soldPreview.dataset.soldPreview = sku;
      soldPreview.textContent = 'Vendu calculé : 0';
      head.append(title, stockNote);
      if (!product.globalDepositOnly) head.append(soldPreview);
      const quantities = document.createElement('div');
      quantities.className = 'v3ActivityQuantities';
      if (product.globalDepositOnly) {
        quantities.append(createGlobal20DepositInput(sku));
      } else {
        const defaultStock = available > 0 ? String(available) : '';
        quantities.append(
          createNumberInput(sku, 'expected', 'Attendu', 100000, defaultStock),
          createNumberInput(sku, 'remaining', 'Restant', 100000, defaultStock),
          createNumberInput(sku, 'returned', 'Repris', 100000),
          ...(!product.virtual ? [createNumberInput(sku, 'deposit', 'Réassorti', 100000)] : [])
        );
      }
      card.append(head, quantities);
      host.append(card);
    });
    renderTotals();
  };

  const activeOffer = (offer) => truthy(offer?.actif) && normalizeKey(offer?.statut || '') !== 'inactif';
  const estimatedUnitCents = (product) => {
    const format = Number(product?.format_cl);
    let offer = null;
    if (format === 50 && product?.virtual !== true) {
      const gamme = normalizeKey(product.gamme_tarif);
      offer = state.offers.find((row) => activeOffer(row) && normalizeKey(row.type_offre) === 'bouteille' &&
        Number(row.format_cl) === 50 && normalizeKey(row.gamme_tarif) === gamme) || null;
      return offer ? moneyCents(offer.prix_ttc) || 0 : 0;
    }
    if (format === 20) {
      offer = state.offers.find((row) => row.offre_id === 'COFFRET_3_20' && activeOffer(row)) ||
        state.offers.find((row) => row.offre_id === 'COFFRET_6_20' && activeOffer(row)) ||
        state.offers.find((row) => activeOffer(row) && normalizeKey(row.type_offre) === 'coffret' && Number(row.format_cl) === 20) || null;
      const total = offer ? moneyCents(offer.prix_ttc) : null;
      const quantity = Number(offer?.quantite_bouteilles);
      return total !== null && Number.isSafeInteger(quantity) && quantity > 0 ? Math.round(total / quantity) : 0;
    }
    return 0;
  };

  const calculate = () => {
    const stock = stockBySku();
    const allProducts = modeProducts();
    const products = new Map(allProducts.filter((product) => !product.globalDepositOnly)
      .map((product) => [String(product.sku_id), product]));
    const lines = [];
    let soldTotal = 0, depositTotal = 0, returnTotal = 0, estimateCents = 0;
    for (const [sku, model] of Object.entries(state.inputs)) {
      if (!products.has(sku)) continue;
      const expectedRaw = clean(model.expected);
      const remainingRaw = clean(model.remaining);
      const depositRaw = clean(model.deposit);
      const returnedRaw = clean(model.returned);
      const inputs = [expectedRaw, remainingRaw, depositRaw, returnedRaw];
      if (!inputs.every((value) => value === '' || /^\d+$/.test(value))) {
        return { ok: false, error: 'Saisis des quantités entières positives ou nulles.' };
      }
      const available = availableFor(sku, stock);
      const expected = Object.prototype.hasOwnProperty.call(model, 'expected')
        ? Number(expectedRaw || 0) : available;
      const remaining = Object.prototype.hasOwnProperty.call(model, 'remaining')
        ? Number(remainingRaw || 0) : available;
      const sold = Math.max(0, expected - remaining);
      const deposit = Number(depositRaw || 0);
      const returned = Number(returnedRaw || 0);
      if (returned > remaining) {
        return { ok: false, error: 'La reprise dépasse le stock restant pour ' + sku + '.' };
      }
      if (sold + returned > available) {
        return { ok: false, error: 'Ventes et reprises dépassent le stock client connu pour ' + sku + '.' };
      }
      if (sold + deposit + returned <= 0) continue;
      const product = products.get(sku);
      const unitCents = estimatedUnitCents(product);
      const estimatedLineCents = sold * unitCents;
      soldTotal += sold; depositTotal += deposit; returnTotal += returned;
      estimateCents += estimatedLineCents;
      lines.push({ sku, product, sold, deposit, returned, estimatedLineCents });
    }

    if (state.mode20 === 'global') {
      const products20 = state.products.filter((product) => isAvailableProduct(product) && Number(product.format_cl) === 20);
      for (const [sku, raw] of Object.entries(state.global20Deposits)) {
        const value = clean(raw);
        if (value === '' || value === '0') continue;
        if (!/^\d+$/.test(value)) return { ok: false, error: 'Saisis des quantités de réassort entières.' };
        const deposit = Number(value);
        if (!deposit) continue;
        const product = products20.find((row) => String(row.sku_id) === sku);
        if (!product) return { ok: false, error: 'Un parfum 20 cL du réassort n’est plus présent dans le catalogue.' };
        depositTotal += deposit;
        lines.push({ sku, product, sold: 0, deposit, returned: 0, estimatedLineCents: 0 });
      }
    }

    if (soldTotal + depositTotal <= 0) return { ok: false, error: 'Aucune vente ni aucun réassort à enregistrer.' };
    if (q('#proActivityType')?.value === 'depot_vente_reappro' && (soldTotal > 0 || returnTotal > 0)) {
      return { ok: false, error: 'Un réassort seul ne peut contenir ni ventes ni reprises.' };
    }
    const amountField = q('#proActivityInvoiceAmount');
    if (!state.amountTouched) amountField.value = estimateCents > 0 ? moneyString(estimateCents) : '';
    const amountCents = soldTotal > 0 ? moneyCents(amountField.value) : 0;
    if (soldTotal > 0 && (!Number.isSafeInteger(amountCents) || amountCents <= 0)) {
      return { ok: false, error: 'Saisis un montant à facturer supérieur à 0 €.' };
    }
    if (!soldTotal && amountField.value.trim()) amountField.value = '0.00';
    return { ok: true, lines, soldTotal, depositTotal, returnTotal, estimateCents, amountCents: amountCents || 0 };
  };

  const renderTotals = () => {
    const result = calculate();
    const estimate = result.ok ? result.estimateCents : 0;
    q('#proActivityEstimate').textContent = formatMoney(estimate);
    q('#proActivitySoldSummary').textContent = result.ok ? String(result.soldTotal) : '—';
    q('#proActivityDepositSummary').textContent = result.ok ? String(result.depositTotal) : '—';
    q('#proActivityReturnSummary').textContent = result.ok ? String(result.returnTotal) : '—';
    const soldBySku = new Map(result.ok ? result.lines.map((line) => [String(line.sku), line.sold]) : []);
    q('#proActivityLines')?.querySelectorAll('[data-sold-preview]').forEach((node) => {
      node.textContent = 'Vendu calculé : ' + String(soldBySku.get(node.dataset.soldPreview) || 0);
    });
    const status = q('#v3ProActivityStatus');
    if (status && !state.busy && !status.dataset.kind) {
      const hasModelInput = Object.values(state.inputs).some((model) =>
        Object.values(model || {}).some((value) => clean(value) !== ''));
      const hasGlobal20Deposit = Object.values(state.global20Deposits).some((value) => clean(value) !== '');
      status.textContent = result.ok || (!hasModelInput && !hasGlobal20Deposit) ? '' : result.error;
    }
  };

  const distributeInvoice = (lines, amountCents) => {
    const sold = lines.filter((line) => line.sold > 0);
    if (!sold.length) return lines.map((line) => ({ ...line, billedCents: 0 }));
    const estimated = sold.reduce((sum, line) => sum + line.estimatedLineCents, 0);
    const totalSold = sold.reduce((sum, line) => sum + line.sold, 0);
    let distributed = 0;
    const values = new Map();
    sold.forEach((line, index) => {
      const cents = index === sold.length - 1 ? amountCents - distributed :
        estimated > 0 ? Math.round(amountCents * line.estimatedLineCents / estimated) :
          Math.round(amountCents * line.sold / totalSold);
      values.set(line.sku, cents);
      distributed += cents;
    });
    return lines.map((line) => ({ ...line, billedCents: values.get(line.sku) || 0 }));
  };

  const syncOne = async (operationId) => {
    const sync = window.LugdurumSyncV3.create({
      storage: state.storage,
      baseUrl: config.apiBaseUrl,
      getAccessToken: () => window.LugdurumV3Auth.getAccessToken()
    });
    return sync.syncOnce({ operationId });
  };

  const renderPendingActivity = () => {
    const host = q('#proActivityPending');
    if (!host) return;
    host.replaceChildren();
    const rows = state.operations.filter((operation) => operation.type === 'pro-order.activity' &&
      operation.state !== 'confirmed' && operation.state !== 'superseded')
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    rows.slice(0, 30).forEach((operation) => {
      const card = document.createElement('article');
      card.className = 'v3ProActivityPendingCard';
      const command = operation.payload?.commande || {};
      const client = state.clients.find((row) => String(row.client_id) === String(command.client_id));
      const conflict = operation.state === 'conflict';
      const revisionConflict = conflict && operation.last_error === 'pro_order_client_revision_conflict';
      const title = document.createElement('strong');
      title.textContent = clientName(client || { client_id: command.client_id }) + ' · ' + clean(command.date_commande);
      const detail = document.createElement('p');
      detail.textContent = 'Vendu ' + (operation.payload?.lignes || []).reduce((sum, line) => sum + Number(line.quantite_vendue || 0), 0) +
        ' · Réassorti ' + (operation.payload?.lignes || []).reduce((sum, line) => sum + Number(line.quantite_deposee || 0), 0) +
        ' · Non confirmé dans D1';
      const status = document.createElement('p');
      status.dataset.state = operation.state;
      if (conflict) {
        const revision = Number(operation.conflict_details?.current_revision);
        status.dataset.state = 'conflict';
        status.textContent = revisionConflict
          ? 'Conflit de révision client · D1 indique la révision ' +
            (Number.isSafeInteger(revision) ? revision : 'plus récente') +
            ' · aucune nouvelle tentative automatique.'
          : 'Conflit · aucune nouvelle tentative automatique (' +
            (clean(operation.last_error) || 'révision modifiée') + ').';
      } else {
        status.textContent = operation.state === 'needs_intervention'
          ? 'À reprendre · ' + (clean(operation.last_error) || 'synchronisation en attente')
          : operation.state === 'retry' ? 'Nouvelle tentative disponible' : 'En attente de synchronisation';
      }
      card.append(title, detail, status);
      if (operation.depends_on_operation_id) {
        const clientPending = state.operations.find((row) => row.operation_id === operation.depends_on_operation_id &&
          row.type === 'client.upsert' && row.state !== 'confirmed');
        if (clientPending) {
          const dependency = document.createElement('p');
          dependency.textContent = 'La fiche client doit être confirmée avant le dépôt.';
          card.append(dependency);
        }
      }
      if (revisionConflict) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'v3SaleButton ghost';
        button.dataset.rebaseActivity = operation.operation_id;
        button.textContent = 'Relire le client dans D1 et reprendre';
        button.disabled = state.busy || navigator.onLine === false || Boolean(currentSession()?.offline);
        card.append(button);
      } else if (!conflict) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'v3SaleButton ghost';
        button.dataset.retryActivity = operation.operation_id;
        button.textContent = operation.depends_on_operation_id ? 'Confirmer le client puis réessayer' : 'Réessayer';
        button.disabled = state.busy || navigator.onLine === false || Boolean(currentSession()?.offline);
        card.append(button);
      }
      host.append(card);
    });
  };

  const readRemoteClientsForConflict = async () => {
    const rows = [];
    let cursor = '';
    for (let page = 0; page < 20; page += 1) {
      const options = { backend: 'v3', includeRevisions: true, limit: 500 };
      if (cursor) options.cursor = { clients: cursor };
      const result = await window.LugdurumAPI.getCoreData(['clients'], options);
      if (result?.ok !== true || !Array.isArray(result.clients)) {
        throw new Error('Réponse V3 incomplète pendant la relecture des clients.');
      }
      rows.push(...result.clients);
      if (rows.length > 5000) throw new Error('La table clients dépasse la limite de relecture de ce module.');
      const pageInfo = result.pagination?.clients || {};
      if (pageInfo.has_more !== true) return rows;
      cursor = String(pageInfo.next_cursor || '');
      if (!cursor) throw new Error('Curseur de pagination V3 absent pour les clients.');
      if (page === 19) throw new Error('Pagination V3 trop longue pour les clients.');
    }
    return rows;
  };

  const rebaseActivityClientConflict = async (operationId) => {
    if (state.busy) return;
    state.busy = true;
    q('#proActivitySave').disabled = true;
    try {
      const session = currentSession();
      if (!session || session.user?.role !== 'admin') throw new Error('Une session administrateur est requise.');
      if (session.offline || navigator.onLine === false) {
        throw new Error('Une connexion est nécessaire pour relire le client courant dans D1.');
      }
      const operation = await state.storage.get('pending_operations', operationId);
      if (!operation || operation.type !== 'pro-order.activity' || operation.state !== 'conflict' ||
          operation.last_error !== 'pro_order_client_revision_conflict') {
        throw new Error('Ce conflit de dépôt n’est plus disponible pour arbitrage.');
      }
      const clientId = String(operation.payload?.commande?.client_id || '').trim();
      const priorRevision = Number(operation.payload?.expected_revisions?.client);
      if (!clientId || !Number.isSafeInteger(priorRevision) || priorRevision < 1) {
        throw new Error('Le dépôt ou sa révision client attendue est invalide.');
      }
      setStatus('Relecture du client courant dans D1…', 'pending');
      const remoteClients = await readRemoteClientsForConflict();
      const remoteClient = remoteClients.find((row) => String(row.client_id || '') === clientId);
      if (!remoteClient) throw new Error('Le client est introuvable dans D1. Le dépôt reste en conflit.');
      const remoteRevision = Number(remoteClient._server_revision);
      if (!Number.isSafeInteger(remoteRevision) || remoteRevision <= priorRevision) {
        throw new Error('La révision relue dans D1 n’a pas avancé. Le dépôt reste en conflit.');
      }
      const cachedClient = await state.storage.get('clients', clientId);
      if (cachedClient?._v3_sync_state === 'pending') {
        throw new Error('Le client a aussi des changements locaux en attente. Synchronise-les avant de reprendre le dépôt.');
      }
      const now = nowIso();
      const newOperationId = 'op:pro-order-activity:' + randomUuid();
      const resolved = await state.storage.resolveProOrderClientConflict(operationId, remoteClient, {
        operation_id: newOperationId, type: 'pro-order.activity',
        user_id: String(session.user.user_id || ''), state: 'pending',
        attempts: 0, created_at: now, next_attempt_at: now
      });
      await loadSnapshot();
      setStatus('Nouvelle opération de dépôt créée avec la révision ' + resolved.remote_revision +
        ' de D1. Vérification ponctuelle du Worker…', 'pending');
      const syncResult = await syncOne(resolved.operation_id);
      const result = syncResult.results?.find((row) => row.operation_id === resolved.operation_id);
      await loadSnapshot();
      if (result?.state === 'confirmed') setStatus('Opération confirmée par le Worker.', 'success');
      else if (result?.state === 'conflict') {
        setStatus('D1 a de nouveau changé pendant la reprise. Le dépôt reste en conflit et attend un nouvel arbitrage explicite.', 'pending');
      } else if (result?.state === 'needs_intervention') {
        setStatus('Le Worker n’a pas confirmé la nouvelle opération (' + (result.error || 'à vérifier') +
          '). Le dépôt reste dans IndexedDB.', 'pending');
      } else {
        setStatus('Nouvelle opération conservée dans IndexedDB; aucune confirmation D1 reçue.', 'pending');
      }
    } catch (error) {
      setStatus(error?.message || 'Impossible d’arbitrer ce conflit.', 'error');
      try { await loadSnapshot(); } catch {}
    } finally {
      state.busy = false;
      q('#proActivitySave').disabled = false;
      try {
        await loadSnapshot();
      } catch {}
    }
  };

  const retryActivity = async (operationId) => {
    const session = currentSession();
    if (!session || session.user?.role !== 'admin') throw new Error('Une session administrateur est requise.');
    if (session.offline || navigator.onLine === false) {
      setStatus('Reconnecte-toi pour reprendre la synchronisation.', 'pending');
      return;
    }
    const operation = await state.storage.get('pending_operations', operationId);
    if (!operation || operation.type !== 'pro-order.activity') throw new Error('Opération de dépôt inconnue.');
    const clientId = String(operation.payload?.commande?.client_id || '');
    if (operation.depends_on_operation_id) {
      let client = await state.storage.get('clients', clientId);
      if (!isSyncedClient(client)) {
        const clientOperation = await state.storage.get('pending_operations', operation.depends_on_operation_id);
        if (clientOperation && clientOperation.type === 'client.upsert' && clientOperation.state !== 'confirmed') {
          await state.storage.updateOperation(clientOperation.operation_id, {
            state: 'pending', last_error: '', needs_intervention_at: '', claimed_by: '', lease_until: '', next_attempt_at: nowIso()
          });
          await syncOne(clientOperation.operation_id);
          client = await state.storage.get('clients', clientId);
        }
      }
      if (!isSyncedClient(client)) {
        setStatus('Le client n’est pas encore confirmé dans D1. Le dépôt reste conservé dans IndexedDB.', 'pending');
        await loadSnapshot();
        return;
      }
    }
    await state.storage.updateOperation(operationId, {
      state: 'pending', last_error: '', needs_intervention_at: '', claimed_by: '', lease_until: '', next_attempt_at: nowIso()
    });
    const result = await syncOne(operationId);
    const item = result.results?.find((row) => row.operation_id === operationId);
    await loadSnapshot();
    if (item?.state === 'confirmed') setStatus('Opération confirmée par le Worker.', 'success');
    else setStatus('Opération gardée dans IndexedDB; non confirmée dans D1' +
      (clean(item?.error) ? ' (' + clean(item.error) + ')' : '') + '.', 'pending');
  };

  const save = async () => {
    const session = currentSession();
    if (!session || session.user?.role !== 'admin') throw new Error('Une session administrateur est requise.');
    let client = null, clientOperationId = '', clientPending = false, newClientDraft = null;
    if (state.newClientMode) {
      const draft = clientDraft();
      if (!clean(q('#proActivityClientCommercialName')?.value) || !draft?.nom_commercial) {
        throw new Error('Indique le nom commercial du nouveau client.');
      }
      const siretDigits = draft.siret.replace(/\D/g, '');
      const existingBySiret = siretDigits
        ? state.clients.find((row) => String(row.siret || '').replace(/\D/g, '') === siretDigits) : null;
      const existingById = state.clients.find((row) => String(row.client_id) === draft.client_id);
      const existing = existingBySiret || existingById;
      client = existing || draft;
      if (existing && isSyncedClient(existing)) {
        state.newClientMode = false;
        q('#proActivityClient').value = String(existing.client_id);
        renderClients();
      } else if (existing) {
        const pendingClientOperation = state.operations.find((row) => row.type === 'client.upsert' &&
          String(row.payload?.client?.client_id) === String(existing.client_id) && row.state !== 'confirmed');
        if (!pendingClientOperation) {
          throw new Error('La fiche client existe en attente, mais son opération de synchronisation est introuvable.');
        }
        clientOperationId = String(pendingClientOperation.operation_id);
        clientPending = true;
      } else {
        newClientDraft = draft;
      }
    } else {
      client = state.clients.find((row) => String(row.client_id) === selectedClientId());
      if (!client || !isSyncedClient(client)) {
        throw new Error('Choisis un client déjà confirmé dans D1, ou crée sa fiche dans ce formulaire.');
      }
    }
    if (!client) throw new Error('Choisis un client ou renseigne le nouveau client.');
    const orderDate = clean(q('#proActivityDate').value);
    const deliveryDate = clean(q('#proActivityDeliveryDate').value || orderDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(orderDate) || !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) {
      throw new Error('Vérifie les dates de l’opération.');
    }
    const result = calculate();
    if (!result.ok) throw new Error(result.error);
    if (newClientDraft) {
      const operationId = 'client:' + newClientDraft.client_id + ':' + randomUuid();
      const clientTimestamp = nowIso();
      const safeClient = { ...newClientDraft, updated_at: clientTimestamp };
      const clientOperation = {
        operation_id: operationId, type: 'client.upsert',
        payload: { client: safeClient, expected_revision: 0 },
        user_id: String(session.user.user_id || ''), state: 'pending', attempts: 0,
        created_at: clientTimestamp, next_attempt_at: clientTimestamp
      };
      await state.storage.persistEntityOperation('clients', safeClient, clientOperation);
      client = { ...safeClient, _server_revision: 0, _v3_sync_state: 'pending' };
      clientOperationId = operationId;
      clientPending = true;
      state.clients.push(client);
      state.operations.push(clientOperation);
    }
    const clientRevision = Number(client._server_revision || 0);
    if (clientRevision < 1 && !clientOperationId) {
      throw new Error('Le client doit être confirmé dans D1 avant la synchronisation du dépôt.');
    }
    const timestamp = nowIso();
    const uuid = randomUuid().replace(/-/g, '').toUpperCase();
    const orderId = 'CP_DEPOT_' + orderDate.replace(/-/g, '') + '_' + uuid;
    const documentId = 'DOC_' + orderId;
    const billed = distributeInvoice(result.lines, result.amountCents);
    const orderStatus = result.soldTotal > 0 ? 'a_facturer' : 'stock_mis_a_jour';
    const order = {
      commande_id: orderId, client_id: String(client.client_id),
      type_operation: q('#proActivityType').value, date_commande: orderDate,
      date_livraison_prevue: deliveryDate, statut: orderStatus,
      montant_total_ttc: moneyString(result.amountCents), montant_total_ht: moneyString(result.amountCents),
      taux_tva: '0', montant_tva: '0', mode_paiement: q('#proActivityPaymentMode').value,
      paiement_statut: q('#proActivityPaymentStatus').value,
      note: [
        clean(q('#proActivityNote').value),
        state.mode20 === 'global' && result.soldTotal > 0 ? '20 cL vendues enregistrées en mixte sans détail parfum' : '',
        'Vendu : ' + result.soldTotal, 'Réassort : ' + result.depositTotal
      ].filter(Boolean).join(' · '),
      created_at: timestamp, updated_at: timestamp
    };
    const lines = billed.map((line, index) => {
      const quantity = line.sold + line.deposit + line.returned;
      const unitCents = line.sold > 0 ? Math.round(line.billedCents / line.sold) : 0;
      return {
        commande_ligne_id: orderId + '_L' + String(index + 1).padStart(3, '0'),
        commande_id: orderId, sku_id: line.sku,
        quantite: quantity, quantite_deposee: line.deposit, quantite_vendue: line.sold,
        quantite_reprise: line.returned, quantite_facturee: line.sold,
        prix_unitaire_ttc: moneyString(unitCents), prix_unitaire_ht: moneyString(unitCents),
        taux_tva: '0', total_ligne_ttc: moneyString(line.billedCents),
        total_ligne_ht: moneyString(line.billedCents),
        note: line.product.virtual ? '20 cL mixte sans détail parfum' : productName(line.product),
        created_at: timestamp, updated_at: timestamp
      };
    });
    const document = result.soldTotal > 0 ? {
      document_id: documentId, type_document: 'facture', client_id: String(client.client_id),
      commande_id: orderId, numero_document: '', date_document: orderDate, date_echeance: deliveryDate,
      statut: 'facture_a_creer', prestataire: '', prestataire_document_id: '', pdf_url: '',
      montant_ttc: moneyString(result.amountCents), montant_ht: moneyString(result.amountCents),
      taux_tva: '0', montant_tva: '0', email_envoye_at: '',
      prestataire_payload_json: JSON.stringify({ source: 'DEPOT_VENTE_REAPPRO',
        page: 'pro-orders-v3.html', mode20: state.mode20 }),
      note: 'Document à créer ultérieurement depuis le détail dépôt-vente. Lugdurum V3 ne génère ni n’envoie la facture.',
      created_at: timestamp, updated_at: timestamp
    } : null;
    const operationId = 'op:pro-order-activity:' + randomUuid();
    const operation = {
      operation_id: operationId, type: 'pro-order.activity', user_id: String(session.user.user_id || ''),
      ...(clientPending && clientOperationId ? { depends_on_operation_id: clientOperationId } : {}),
      state: 'pending', attempts: 0, created_at: timestamp, next_attempt_at: timestamp
    };
    await state.storage.persistProOrderActivityBundle({
      commande: order, lignes: lines, document,
      expected_revisions: { client: clientRevision }
    }, operation);
    const persistedActivity = await state.storage.get('pending_operations', operationId);
    if (persistedActivity) {
      const priorIndex = state.operations.findIndex((row) => row.operation_id === operationId);
      if (priorIndex >= 0) state.operations[priorIndex] = persistedActivity;
      else state.operations.push(persistedActivity);
      renderPendingActivity();
    }
    window.dispatchEvent(new CustomEvent('lugdurum-v3-pro-activity-saved'));
    await loadSnapshot();
    if (clientPending) {
      setStatus('Fiche client et opération conservées dans IndexedDB. Le dépôt attend la confirmation du client avant toute synchronisation.', 'pending');
    } else if (session.offline || navigator.onLine === false) {
      setStatus('Opération enregistrée dans IndexedDB; aucune synchronisation hors ligne n’est tentée.', 'pending');
    } else {
      try {
        const syncResult = await syncOne(operationId);
        const item = syncResult.results?.find((row) => row.operation_id === operationId);
        await loadSnapshot();
        const error = clean(item?.error);
        if (item?.state === 'confirmed') {
          setStatus('Opération confirmée par le Worker. ' + (document ? 'Le document reste au statut « à créer ».' : 'Aucune facture n’est à créer.'), 'success');
        } else {
          setStatus('Opération gardée dans IndexedDB; non confirmée dans D1' + (error ? ' (' + error + ')' : '') + '.', 'pending');
        }
      } catch (error) {
        setStatus('Opération gardée dans IndexedDB; synchronisation non confirmée : ' +
          (error?.message || 'erreur réseau') + '.', 'pending');
      }
    }
    state.inputs = Object.create(null);
    state.global20Deposits = Object.create(null);
    state.amountTouched = false;
    q('#proActivityInvoiceAmount').value = '';
    q('#proActivityNote').value = '';
    renderLines();
    renderTotals();
  };

  const bind = () => {
    if (!enabled || !window.LugdurumStorageV3?.create) return;
    state.storage = window.LugdurumStorageV3.create();
    q('#proActivityDate').value = localDate();
    q('#proActivityDeliveryDate').value = localDate();
    q('#proActivityClient').addEventListener('change', () => {
      state.newClientMode = false;
      renderClients();
      state.inputs = Object.create(null); state.global20Deposits = Object.create(null); setStatus('', ''); renderLines(); renderTotals();
    });
    q('#proActivityNewClientToggle').addEventListener('click', () => {
      const enteringNewClient = !state.newClientMode;
      state.newClientMode = enteringNewClient;
      if (enteringNewClient) q('#proActivityClient').value = '';
      renderClients();
      state.inputs = Object.create(null); state.global20Deposits = Object.create(null); setStatus('', ''); renderLines(); renderTotals();
    });
    q('#proActivityPending').addEventListener('click', async (event) => {
      const rebase = event.target.closest('button[data-rebase-activity]');
      if (rebase && !rebase.disabled) {
        rebase.disabled = true;
        await rebaseActivityClientConflict(rebase.dataset.rebaseActivity);
        return;
      }
      const button = event.target.closest('button[data-retry-activity]');
      if (!button || button.disabled) return;
      button.disabled = true;
      try { await retryActivity(button.dataset.retryActivity); }
      catch (error) { setStatus(error?.message || 'Nouvelle tentative impossible.', 'error'); }
      finally { button.disabled = false; }
    });
    q('#proActivityType').addEventListener('change', () => { setStatus('', ''); renderTotals(); });
    q('#proActivity20Mode').addEventListener('change', () => {
      state.mode20 = q('#proActivity20Mode').value === 'detail' ? 'detail' : 'global';
      setStatus('', '');
      renderLines();
      renderTotals();
    });
    q('#proActivitySearch').addEventListener('input', () => { setStatus('', ''); renderLines(); });
    q('#proActivityLines').addEventListener('input', (event) => {
      const globalInput = event.target.closest('input[data-global-sku]');
      if (globalInput) {
        state.global20Deposits[globalInput.dataset.globalSku] = globalInput.value;
        setStatus('', '');
        renderTotals();
        return;
      }
      const input = event.target.closest('input[data-sku][data-field]');
      if (!input) return;
      const model = state.inputs[input.dataset.sku] || (state.inputs[input.dataset.sku] = {});
      model[input.dataset.field] = input.value;
      setStatus('', '');
      renderTotals();
    });
    q('#proActivityInvoiceAmount').addEventListener('input', () => {
      state.amountTouched = true;
      setStatus('', '');
      renderTotals();
    });
    q('#v3ProActivityForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (state.busy) return;
      state.busy = true;
      q('#proActivitySave').disabled = true;
      setStatus('Enregistrement atomique dans IndexedDB…', '');
      try { await save(); }
      catch (error) { setStatus(error?.message || 'Enregistrement local impossible.', 'error'); }
      finally {
        state.busy = false;
        q('#proActivitySave').disabled = false;
        renderPendingActivity();
      }
    });
    window.addEventListener('lugdurum-v3-pro-orders-data-ready', loadSnapshot);
    window.addEventListener('lugdurum-v3-auth-change', loadSnapshot);
    window.addEventListener('online', loadSnapshot);
    if (currentSession()) loadSnapshot();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();
})();
