(() => {
  'use strict';

  const q = (selector) => document.querySelector(selector);
  const state = { admin: false, gateOpen: false, busy: false, plan: null, mappingHeaders: [], mapping: null };
  const FIELD_LABELS = {
    orderId: 'Identifiant Wix de commande (obligatoire)',
    orderNumber: 'Numéro de commande',
    date: 'Date de commande (obligatoire)',
    paymentStatus: 'Statut de paiement (obligatoire)',
    orderStatus: 'Statut de commande',
    fulfillmentStatus: 'Statut de livraison',
    currency: 'Devise',
    orderTotal: 'Total de commande TTC (obligatoire)',
    productsTotal: 'Sous-total produits',
    shippingCharged: 'Port facturé au client',
    boxtalCost: 'Coût du bordereau Boxtal',
    discount: 'Remise',
    tax: 'Taxes',
    paid: 'Montant effectivement réglé',
    refunded: 'Montant remboursé',
    paymentMethod: 'Moyen de règlement',
    firstName: 'Prénom du destinataire',
    lastName: 'Nom du destinataire',
    address1: 'Adresse de livraison · ligne 1',
    address2: 'Adresse de livraison · complément',
    postalCode: 'Code postal de livraison',
    city: 'Ville de livraison',
    country: 'Pays de livraison',
    lineId: 'Identifiant de ligne Wix',
    sku: 'SKU catalogue',
    skuWix: 'Référence Wix d’origine',
    product: 'Nom du produit',
    options: 'Options produit',
    quantity: 'Quantité',
    lineTotal: 'Total de ligne TTC'
  };
  const REQUIRED_FIELDS = ['orderId', 'date', 'paymentStatus', 'orderTotal'];
  const money = (cents) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format((Number(cents) || 0) / 100);
  const clearPrivatePlan = () => { state.plan = null; };
  const clearMapping = () => {
    state.mappingHeaders = [];
    state.mapping = null;
    q('#v3WixCsvMapping').hidden = true;
    q('#v3WixCsvRequiredMapping').replaceChildren();
    q('#v3WixCsvOptionalMapping').replaceChildren();
  };
  const setMappingControlsDisabled = (disabled) => {
    q('#v3WixCsvMapping').querySelectorAll('select[data-field]').forEach((select) => { select.disabled = disabled; });
  };
  const setStatus = (message, error = false) => {
    const node = q('#v3WixCsvStatus');
    node.textContent = message;
    node.classList.toggle('isError', error);
    node.setAttribute('role', error ? 'alert' : 'status');
  };
  const safeError = (error) => {
    const code = String(error?.api_result?.error || error?.message || 'csv_preflight_failed');
    return /^[a-z0-9_:-]{1,100}$/.test(code) ? code : 'csv_preflight_failed';
  };

  const renderGate = (diagnostic) => {
    state.gateOpen = diagnostic?.environment === 'development' && diagnostic?.schema_ready === true && diagnostic?.gates?.csv_import === true;
    const gate = q('#v3WixCsvGate');
    gate.classList.toggle('isOpen', state.gateOpen);
    gate.classList.toggle('isClosed', !state.gateOpen);
    gate.classList.remove('isError');
    gate.textContent = state.gateOpen
      ? 'Gate CSV ouvert sur le Worker de développement. L’import reste soumis à confirmation et reprend les lots déjà reçus.'
      : 'Gate CSV fermé ou schéma indisponible : aucun envoi n’est possible.';
    q('#v3WixCsvApply').disabled = !state.gateOpen || !state.plan || state.busy;
  };

  const loadGate = async () => {
    renderGate(null);
    try { renderGate(await window.LugdurumAPI.getWixSyncDiagnostics()); }
    catch {
      const gate = q('#v3WixCsvGate');
      state.gateOpen = false;
      gate.classList.remove('isOpen', 'isClosed');
      gate.classList.add('isError');
      gate.textContent = 'Diagnostic indisponible : le gate reste considéré comme fermé.';
      q('#v3WixCsvApply').disabled = true;
    }
  };

  const renderPlan = (plan) => {
    q('#v3WixCsvSummary').hidden = false;
    q('#v3WixCsvRows').textContent = String(plan.source_row_count);
    q('#v3WixCsvOrders').textContent = String(plan.summary.order_count);
    q('#v3WixCsvLines').textContent = String(plan.summary.line_count);
    q('#v3WixCsvNet').textContent = money(plan.summary.net_paid_cents);
    const warnings = q('#v3WixCsvWarnings');
    warnings.replaceChildren();
    const warningMessages = [];
    if (plan.summary.orders_with_lines_missing_amount) warningMessages.push(`${plan.summary.orders_with_lines_missing_amount} commande(s) ont au moins une ligne sans montant produit.`);
    if (plan.summary.refunds_without_explicit_amount) warningMessages.push(`${plan.summary.refunds_without_explicit_amount} remboursement(s) partiel(s) n’ont pas de montant explicite dans l’export.`);
    for (const message of warningMessages) {
      const item = document.createElement('li');
      item.textContent = message;
      warnings.append(item);
    }
    warnings.hidden = warningMessages.length === 0;
    q('#v3WixCsvApply').disabled = !state.gateOpen || state.busy;
  };

  const showSummaryOnly = (summary) => {
    const safe = summary || {};
    q('#v3WixCsvSummary').hidden = false;
    q('#v3WixCsvRows').textContent = String(Number(safe.source_row_count) || 0);
    q('#v3WixCsvOrders').textContent = String(Number(safe.order_count) || 0);
    q('#v3WixCsvLines').textContent = String(Number(safe.line_count) || 0);
    q('#v3WixCsvNet').textContent = money(safe.net_paid_cents);
    q('#v3WixCsvWarnings').hidden = true;
  };

  const renderMapping = (headers) => {
    const core = window.LugdurumWixCsvCore;
    state.mappingHeaders = headers.slice();
    state.mapping = core.suggestMapping(headers);
    const required = new Set(REQUIRED_FIELDS);
    const optionalFields = Object.keys(FIELD_LABELS).filter((field) => !required.has(field));
    const makeControl = (field) => {
      const label = document.createElement('label');
      label.className = 'v3SaleField';
      const title = document.createElement('span');
      title.textContent = FIELD_LABELS[field];
      const select = document.createElement('select');
      select.dataset.field = field;
      select.setAttribute('aria-label', FIELD_LABELS[field]);
      const none = document.createElement('option');
      none.value = '-1';
      none.textContent = required.has(field) ? 'Choisir une colonne' : 'Non associée';
      select.append(none);
      headers.forEach((header, index) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.textContent = `${index + 1} · ${header}`;
        select.append(option);
      });
      select.value = String(state.mapping[field] ?? -1);
      label.append(title, select);
      return label;
    };
    const requiredContainer = q('#v3WixCsvRequiredMapping');
    const optionalContainer = q('#v3WixCsvOptionalMapping');
    requiredContainer.replaceChildren(...REQUIRED_FIELDS.map(makeControl));
    optionalContainer.replaceChildren(...optionalFields.map(makeControl));
    q('#v3WixCsvMapping').hidden = false;
  };

  const readMappingOverride = () => Object.fromEntries(
    [...q('#v3WixCsvMapping').querySelectorAll('select[data-field]')].map((select) => [
      select.dataset.field,
      Number(select.value)
    ])
  );

  const inspectSelectedFile = async () => {
    clearPrivatePlan();
    clearMapping();
    q('#v3WixCsvSummary').hidden = true;
    q('#v3WixCsvWarnings').hidden = true;
    q('#v3WixCsvApply').disabled = true;
    const file = q('#v3WixCsvFile').files?.[0];
    if (!file) { setStatus('Choisis un fichier CSV pour détecter ses colonnes.'); return; }
    if (!file.size || file.size > window.LugdurumWixCsvCore.MAX_FILE_BYTES) { setStatus('csv_file_size_invalid', true); return; }
    state.busy = true;
    q('#v3WixCsvFile').disabled = true;
    q('#v3WixCsvPreview').disabled = true;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const parsed = window.LugdurumWixCsvCore.parseCsv(text);
      renderMapping(parsed.headers);
      setStatus('Fichier lu localement. Vérifie les colonnes détectées, puis lance le préflight.');
    } catch (error) {
      setStatus(`Lecture locale impossible : ${safeError(error)}.`, true);
    } finally {
      state.busy = false;
      q('#v3WixCsvFile').disabled = false;
      q('#v3WixCsvPreview').disabled = false;
    }
  };

  const preview = async () => {
    if (state.busy || !state.admin) return;
    const file = q('#v3WixCsvFile').files?.[0];
    clearPrivatePlan();
    showSummaryOnly(null);
    q('#v3WixCsvSummary').hidden = true;
    q('#v3WixCsvWarnings').hidden = true;
    q('#v3WixCsvApply').disabled = true;
    if (!file) { setStatus('Choisis un fichier CSV.', true); return; }
    if (!file.size || file.size > window.LugdurumWixCsvCore.MAX_FILE_BYTES) { setStatus('csv_file_size_invalid', true); return; }
    const mappingOverride = readMappingOverride();
    state.busy = true;
    q('#v3WixCsvFile').disabled = true;
    q('#v3WixCsvPreview').disabled = true;
    setMappingControlsDisabled(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const plan = await window.LugdurumWixCsvCore.canonicalizeCsv({
        text,
        sourceBytes: bytes,
        mappingOverride
      });
      state.plan = plan;
      renderPlan(plan);
      setStatus('Préflight terminé dans ce navigateur. Aucun contenu n’a été transmis ou persisté; le plan reste en mémoire pour permettre une reprise confirmée.');
    } catch (error) {
      const rows = Array.isArray(error?.invalidRows) ? error.invalidRows.slice(0, 10).map((row) => `${Number(row.row) || '?'} (${safeError({ message: row.code })})`).join(', ') : '';
      setStatus(rows ? `CSV invalide, lignes à corriger : ${rows}.` : `Préflight impossible : ${safeError(error)}.`, true);
    } finally {
      state.busy = false;
      q('#v3WixCsvFile').disabled = false;
      q('#v3WixCsvPreview').disabled = false;
      setMappingControlsDisabled(false);
      q('#v3WixCsvApply').disabled = !state.gateOpen || !state.plan;
    }
  };

  const importPlan = async () => {
    const plan = state.plan;
    if (state.busy || !state.admin || !state.gateOpen || !plan) return;
    const confirm = window.confirm(`Envoyer ${plan.summary.order_count} commande(s) et ${plan.summary.line_count} ligne(s) vers le Worker de développement ? Les données du CSV seront transmises et l’import sera repris par lots idempotents.`);
    if (!confirm) return;
    state.busy = true;
    q('#v3WixCsvFile').disabled = true;
    q('#v3WixCsvPreview').disabled = true;
    q('#v3WixCsvApply').disabled = true;
    setMappingControlsDisabled(true);
    try {
      const batches = window.LugdurumWixCsvCore.splitBatches(plan.orders);
      const saved = await window.LugdurumAPI.getWixCsvImportStatus(plan.import_id);
      const prior = saved.not_found ? null : saved.import;
      if (prior && (prior.import_id !== plan.import_id || prior.source_fingerprint !== plan.source_fingerprint ||
          Number(prior.row_count) !== plan.source_row_count || Number(prior.batch_count) !== batches.length)) {
        throw new Error('wix_csv_import_conflict');
      }
      const receipts = new Map((prior?.receipts || []).map((receipt) => [Number(receipt.batch_index), receipt]));
      let completed = 0;
      for (let index = 0; index < batches.length; index += 1) {
        const batch = batches[index];
        const payload = {
          import_id: plan.import_id,
          source_fingerprint: plan.source_fingerprint,
          source_file: plan.source_file,
          source_row_count: plan.source_row_count,
          batch_index: index,
          batch_count: batches.length,
          orders: batch
        };
        const receipt = receipts.get(index);
        if (receipt) {
          const fingerprint = await window.LugdurumWixCsvCore.sha256Hex(JSON.stringify(batch));
          if (receipt.payload_fingerprint !== fingerprint || Number(receipt.order_count) !== batch.length) throw new Error('wix_csv_import_conflict');
          completed += 1;
          continue;
        }
        setStatus(`Envoi confirmé · lot ${index + 1}/${batches.length}…`);
        await window.LugdurumAPI.importWixCsvBatch(payload);
        completed += 1;
      }
      const summary = { ...plan.summary, source_row_count: plan.source_row_count };
      clearPrivatePlan();
      q('#v3WixCsvFile').value = '';
      clearMapping();
      showSummaryOnly(summary);
      setStatus(`Import terminé : ${completed}/${batches.length} lot(s) reçus. Le diagnostic peut confirmer l’état final.`);
      await loadGate();
    } catch (error) {
      setStatus(`Import interrompu : ${safeError(error)}. Réanalyse le même fichier pour reprendre les lots dont le reçu correspond.`, true);
    } finally {
      state.busy = false;
      q('#v3WixCsvFile').disabled = false;
      q('#v3WixCsvPreview').disabled = false;
      setMappingControlsDisabled(false);
      q('#v3WixCsvApply').disabled = !state.gateOpen || !state.plan;
    }
  };

  const applyAuth = (session) => {
    const admin = Boolean(session?.user?.role === 'admin' && !session.offline);
    state.admin = admin;
    q('#v3WixCsvApp').hidden = !admin;
    q('#v3WixCsvDenied').hidden = !session || admin;
    if (admin) void loadGate();
    else {
      clearPrivatePlan();
      q('#v3WixCsvFile').value = '';
      clearMapping();
      q('#v3WixCsvApply').disabled = true;
      q('#v3WixCsvSummary').hidden = true;
    }
  };

  const bind = () => {
    if (!window.LugdurumV3Config || window.LugdurumV3Config.modules?.wixSales !== 'v3') {
      q('#v3WixCsvDenied').hidden = false;
      q('#v3AuthPanel').hidden = true;
      return;
    }
    q('#v3WixCsvDeniedLogout').addEventListener('click', () => window.LugdurumV3Auth?.logout?.());
    q('#v3WixCsvFile').addEventListener('change', () => { void inspectSelectedFile(); });
    q('#v3WixCsvMapping').addEventListener('change', (event) => {
      if (!event.target.matches('select[data-field]')) return;
      clearPrivatePlan();
      q('#v3WixCsvSummary').hidden = true;
      q('#v3WixCsvWarnings').hidden = true;
      q('#v3WixCsvApply').disabled = true;
      setStatus('Correspondance modifiée localement. Relance le préflight avant tout envoi.');
    });
    q('#v3WixCsvPreview').addEventListener('click', preview);
    q('#v3WixCsvApply').addEventListener('click', importPlan);
    window.addEventListener('lugdurum-v3-auth-change', (event) => applyAuth(event.detail?.session || null));
    window.addEventListener('pagehide', () => { clearPrivatePlan(); clearMapping(); q('#v3WixCsvFile').value = ''; }, { once: true });
    if (window.LugdurumV3Auth?.isAuthenticated?.()) applyAuth(window.LugdurumV3Auth.getSession());
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();
})();
