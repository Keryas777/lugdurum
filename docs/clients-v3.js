(() => {
  'use strict';

  const config = window.LugdurumV3Config || {};
  const enabled = config.environment === 'development' &&
    config.modules?.clients === 'v3' &&
    new URLSearchParams(location.search).get('backend') === 'v3' &&
    (window.LugdurumV3PreprodHost === true || ['localhost', '127.0.0.1'].includes(String(location.hostname || '').toLowerCase()));
  const q = (selector) => document.querySelector(selector);
  const state = { storage: null, rows: [], operations: [], referentials: {}, editingId: '', mode: 'local', busy: false };
  const CLIENT_TYPES = {
    caviste: 'Caviste',
    epicerie_fine: 'Épicerie fine',
    restaurant: 'Restaurant',
    gite: 'Gîte / boutique locale',
    revendeur: 'Revendeur',
    autre: 'Autre'
  };
  const CLIENT_STATUSES = {
    client_actif: 'Client actif',
    prospect: 'Prospect',
    contacte: 'Contacté',
    interesse: 'Intéressé',
    a_relancer: 'À relancer',
    client_inactif: 'Client inactif'
  };
  const REFERENTIAL_KEYS = Object.freeze([
    'client_type', 'client_statut', 'commande_type_operation', 'commande_statut',
    'paiement_statut', 'document_type', 'document_statut'
  ]);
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
  const referenceLabel = (value, labels) => labels[value] ||
    String(value).replace(/_/g, ' ').replace(/^./, (letter) => letter.toLocaleUpperCase('fr-FR'));
  const setReferenceOptions = (select, values, labels, selected) => {
    if (!select) return;
    const options = Array.from(new Set((values || []).map((value) => String(value ?? '').trim()).filter(Boolean)));
    if (selected && !options.includes(selected)) options.unshift(selected);
    select.replaceChildren();
    for (const value of options) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = referenceLabel(value, labels);
      select.append(option);
    }
    select.value = selected && options.includes(selected) ? selected : (options[0] || '');
  };
  const CLIENT_FIELDS = {
    type_client: '#v3ClientType',
    nom_commercial: '#v3ClientCommercialName',
    raison_sociale: '#v3ClientLegalName',
    siren: '#v3ClientSiren',
    siret: '#v3ClientSiret',
    email: '#v3ClientEmail',
    telephone: '#v3ClientPhone',
    adresse: '#v3ClientAddress',
    code_postal: '#v3ClientPostalCode',
    ville: '#v3ClientCity',
    contact_nom: '#v3ClientContact',
    statut: '#v3ClientStatus',
    conditions_paiement: '#v3ClientPaymentTerms',
    remise_habituelle: '#v3ClientDiscount',
    source_contact: '#v3ClientSourceContact',
    note: '#v3ClientNote'
  };
  const clean = (value) => String(value == null ? '' : value).trim();
  const nowIso = () => new Date().toISOString();
  const randomUuid = () => {
    if (typeof window.crypto?.randomUUID === 'function') return window.crypto.randomUUID();
    if (typeof window.crypto?.getRandomValues !== 'function') throw new Error('Générateur d’identifiants sécurisé indisponible.');
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' +
      hex.slice(16, 20) + '-' + hex.slice(20); 
  };
  const formatClientName = (client) => clean(client.nom_commercial || client.raison_sociale || client.client_id);
  const setText = (selector, value) => { const node = q(selector); if (node) node.textContent = value; };

  const setMessage = (message, kind) => {
    const node = q('#v3ClientFormStatus');
    if (!node) return;
    node.textContent = message || '';
    node.dataset.kind = kind || '';
  };

  const currentSession = () => window.LugdurumV3Auth?.getSession?.() || null;

  const getPendingOperation = (clientId) => state.operations
    .filter((op) => op.type === 'client.upsert' &&
      String(op.payload?.client?.client_id || '') === String(clientId) &&
      !['confirmed', 'resolved', 'superseded'].includes(String(op.state || '')))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0] || null;

  const renderClientReferenceOptions = (client = null) => {
    const storedClient = client || state.rows.find((row) => String(row.client_id || '') === state.editingId);
    const typeValues = state.referentials.client_type?.length ? state.referentials.client_type : Object.keys(CLIENT_TYPES);
    const statusValues = state.referentials.client_statut?.length ? state.referentials.client_statut : Object.keys(CLIENT_STATUSES);
    const typeSelect = q('#v3ClientType');
    const statusSelect = q('#v3ClientStatus');
    const typeCurrent = storedClient?.type_client || (typeValues.includes(typeSelect?.value) ? typeSelect.value : '');
    const statusCurrent = storedClient?.statut || (statusValues.includes(statusSelect?.value) ? statusSelect.value : '');
    setReferenceOptions(typeSelect, typeValues, CLIENT_TYPES, typeCurrent || (typeValues.includes('caviste') ? 'caviste' : typeValues[0]));
    setReferenceOptions(statusSelect, statusValues, CLIENT_STATUSES, statusCurrent || (statusValues.includes('client_actif') ? 'client_actif' : statusValues[0]));
  };

  const refreshLocalState = async () => {
    const [rows, operations, referentials] = await Promise.all([
      state.storage.getAll('clients', { limit: 5000 }),
      state.storage.getAll('pending_operations', { limit: 5000 }),
      state.storage.getAll('referentiel', { limit: 100 })
    ]);
    state.rows = rows || [];
    state.operations = operations || [];
    state.referentials = referentialsFromEntities(referentials);
    renderClientReferenceOptions();
    renderClients();
  };

  const escapeText = (value) => String(value == null ? '' : value);

  const makeTag = (label, className) => {
    const tag = document.createElement('span');
    tag.className = 'v3ClientTag' + (className ? ' ' + className : '');
    tag.textContent = label;
    return tag;
  };

  const addContactLine = (container, value, prefix) => {
    const safe = clean(value);
    if (!safe) return;
    const line = document.createElement('span');
    line.textContent = prefix + safe;
    container.append(line);
  };

  const makeActionButton = (label, action, disabled, className) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'v3ClientAction' + (className ? ' ' + className : '');
    button.dataset.action = action;
    button.disabled = Boolean(disabled);
    button.textContent = label;
    return button;
  };

  const isRevisionConflict = (operation) =>
    operation?.state === 'conflict' && (operation?.last_error || operation?.error) === 'client_revision_conflict';

  const renderClientConflictComparison = (localClient, operation) => {
    if (!Object.prototype.hasOwnProperty.call(operation || {}, 'conflict_remote')) return null;
    const panel = document.createElement('section');
    panel.className = 'v3ClientConflict';
    panel.setAttribute('aria-label', 'Comparaison des versions client');
    const title = document.createElement('h4');
    title.textContent = 'Conflit de révision · version D1 ' +
      (Number(operation.conflict_current_revision) || 0);
    panel.append(title);

    const remoteClient = operation.conflict_remote;
    const summary = document.createElement('p');
    summary.className = 'v3ClientConflictSummary';
    summary.textContent = remoteClient
      ? 'La fiche a changé dans D1. Compare les champs avant de choisir la version à conserver.'
      : 'Cette fiche n’existe plus dans D1. Tu peux confirmer sa suppression locale ou la recréer.';
    panel.append(summary);

    const fields = document.createElement('div');
    fields.className = 'v3ClientConflictFields';
    const changed = Object.keys(CLIENT_FIELDS).filter((field) =>
      String(localClient?.[field] ?? '') !== String(remoteClient?.[field] ?? ''));
    if (!changed.length) {
      const unchanged = document.createElement('p');
      unchanged.className = 'v3ClientConflictUnchanged';
      unchanged.textContent = remoteClient
        ? 'Aucun champ du formulaire ne diffère.'
        : 'La copie locale contient les champs qui seront supprimés ou recréés.';
      fields.append(unchanged);
    }
    for (const field of changed) {
      const row = document.createElement('article');
      row.className = 'v3ClientConflictField';
      const label = document.createElement('strong');
      label.textContent = field.replaceAll('_', ' ');
      const local = document.createElement('p');
      local.textContent = 'Votre version · ' + (String(localClient?.[field] ?? '').trim() || '—');
      const remote = document.createElement('p');
      remote.textContent = 'Version D1 · ' +
        (remoteClient ? (String(remoteClient[field] ?? '').trim() || '—') : 'Fiche supprimée');
      row.append(label, local, remote);
      fields.append(row);
    }
    panel.append(fields);

    const actions = document.createElement('div');
    actions.className = 'v3ClientConflictActions';
    const unavailable = !navigator.onLine || Boolean(currentSession()?.offline);
    actions.append(makeActionButton(
      remoteClient ? 'Utiliser la version D1' : 'Confirmer la suppression D1',
      'use-remote',
      unavailable,
      'isConflictChoice'
    ));
    actions.append(makeActionButton(
      remoteClient ? 'Réappliquer ma version' : 'Recréer ma version',
      'reapply-local',
      unavailable,
      'isConflictChoice'
    ));
    panel.append(actions);
    return panel;
  };

  const renderClients = () => {
    const host = q('#v3ClientList');
    if (!host) return;
    const query = clean(q('#v3ClientSearch')?.value).toLocaleLowerCase('fr-FR');
    const filter = q('#v3ClientFilter')?.value || 'all';
    const visible = state.rows
      .filter((client) => {
        const archived = String(client.statut || '') === 'client_inactif';
        if (filter === 'active' && archived) return false;
        if (filter === 'archived' && !archived) return false;
        if (!query) return true;
        return Object.values(client).some((value) => String(value || '').toLocaleLowerCase('fr-FR').includes(query));
      })
      .sort((a, b) => formatClientName(a).localeCompare(formatClientName(b), 'fr-FR'));

    host.replaceChildren();
    if (!visible.length) {
      const empty = document.createElement('p');
      empty.className = 'v3ClientEmpty';
      empty.textContent = state.rows.length
        ? 'Aucun client ne correspond à cette recherche.'
        : 'Aucun client en cache. Actualise en ligne ou crée une fiche.';
      host.append(empty);
      return;
    }

    for (const client of visible) {
      const card = document.createElement('article');
      card.className = 'v3ClientCard';
      card.dataset.clientId = String(client.client_id || '');
      const main = document.createElement('div');
      main.className = 'v3ClientCardMain';
      const title = document.createElement('h3');
      title.className = 'v3ClientCardTitle';
      title.textContent = formatClientName(client);
      main.append(title);
      const legal = clean(client.raison_sociale);
      if (legal && legal !== formatClientName(client)) {
        const sub = document.createElement('p');
        sub.className = 'v3ClientCardSub';
        sub.textContent = legal;
        main.append(sub);
      }
      const tags = document.createElement('div');
      tags.className = 'v3ClientCardMeta';
      const status = String(client.statut || '');
      tags.append(makeTag(CLIENT_TYPES[client.type_client] || referenceLabel(client.type_client, CLIENT_TYPES) || 'Type non défini'));
      tags.append(makeTag(CLIENT_STATUSES[status] || referenceLabel(status, CLIENT_STATUSES) || 'Statut non défini',
        status === 'client_inactif' ? 'isInactive' : ''));
      const pending = getPendingOperation(client.client_id);
      if (pending) {
        const label = pending.state === 'conflict'
          ? (isRevisionConflict(pending) ? 'Conflit de version' : 'Conflit · ' + (pending.last_error || 'à traiter'))
          : pending.state === 'needs_intervention'
            ? 'À reprendre · ' + (pending.last_error || 'synchronisation')
            : 'En attente de synchronisation';
        tags.append(makeTag(label, pending.state === 'conflict' ? 'isConflict' : 'isPending'));
      }
      main.append(tags);

      const contact = document.createElement('div');
      contact.className = 'v3ClientCardContact';
      addContactLine(contact, client.ville, '');
      addContactLine(contact, client.contact_nom, 'Contact · ');
      if (clean(client.email)) {
        const email = document.createElement('a');
        email.href = 'mailto:' + clean(client.email);
        email.textContent = clean(client.email);
        contact.append(email);
      }
      addContactLine(contact, client.telephone, '');

      const actions = document.createElement('div');
      actions.className = 'v3ClientCardActions';
      const retryAvailable = pending && !['confirmed', 'conflict', 'resolved', 'superseded'].includes(String(pending.state || ''));
      if (retryAvailable) actions.append(makeActionButton('Réessayer', 'retry', !navigator.onLine || Boolean(currentSession()?.offline)));
      if (isRevisionConflict(pending)) {
        actions.append(makeActionButton(
          Object.prototype.hasOwnProperty.call(pending, 'conflict_remote') ? 'Actualiser la comparaison' : 'Comparer les versions',
          'compare-conflict',
          !navigator.onLine || Boolean(currentSession()?.offline)
        ));
      }
      actions.append(makeActionButton('Modifier', 'edit', Boolean(pending)));
      const archived = status === 'client_inactif';
      actions.append(makeActionButton(archived ? 'Réactiver' : 'Archiver', archived ? 'restore' : 'archive',
        Boolean(pending), archived ? '' : 'isDanger'));
      card.append(main, contact, actions);
      if (isRevisionConflict(pending)) {
        const comparison = renderClientConflictComparison(client, pending);
        if (comparison) card.append(comparison);
      }
      host.append(card);
    }
  };

  const readRemoteReferentials = async () => {
    const rows = [];
    let cursor = '';
    for (let pageNumber = 0; pageNumber < 10; pageNumber += 1) {
      const options = { backend: 'v3', includeRevisions: true, limit: 500 };
      if (cursor) options.cursor = { referentiels: cursor };
      const result = await window.LugdurumAPI.getCoreData(['referentiels'], options);
      if (result?.ok !== true || !Array.isArray(result.referentiels)) {
        throw new Error('Réponse V3 incomplète pour les référentiels.');
      }
      rows.push(...result.referentiels);
      const pagination = result.pagination?.referentiels || {};
      if (pagination.has_more !== true) return rows;
      cursor = String(pagination.next_cursor || '');
      if (!cursor) throw new Error('Curseur de pagination V3 absent pour les référentiels.');
      if (pageNumber === 9) throw new Error('Pagination V3 des référentiels trop longue.');
    }
    return rows;
  };

  const readRemoteClients = async () => {
    const rows = [];
    let cursor = '';
    for (let pageNumber = 0; pageNumber < 10; pageNumber += 1) {
      const options = { backend: 'v3', includeRevisions: true, limit: 500 };
      if (cursor) options.cursor = { clients: cursor };
      const result = await window.LugdurumAPI.getCoreData(['clients'], options);
      if (result?.ok !== true || !Array.isArray(result.clients)) {
        throw new Error('Réponse V3 incomplète pour les clients.');
      }
      rows.push(...result.clients);
      if (rows.length > 5000) throw new Error('Le répertoire clients dépasse la limite locale de 5 000 fiches.');
      const pagination = result.pagination?.clients || {};
      if (pagination.has_more !== true) break;
      cursor = String(pagination.next_cursor || '');
      if (!cursor) throw new Error('Curseur de pagination V3 absent pour les clients.');
      if (pageNumber === 9) throw new Error('Pagination V3 des clients trop longue.');
    }
    const referenceRows = await readRemoteReferentials().catch(() => []);
    await state.storage.putEntities({
      clients: rows,
      referentiel: referentialEntities(referenceRows)
    }, { preservePending: true });
    await refreshLocalState();
    state.mode = 'online';
    setText('#v3ClientsSource', rows.length + ' client(s) chargé(s) depuis D1 · cache IndexedDB actualisé.');
    window.registerLugdurumV3ClientsServiceWorker?.();
    return rows;
  };

  const readLocalClients = async (message) => {
    await refreshLocalState();
    state.mode = 'local';
    setText('#v3ClientsSource', message || (state.rows.length
      ? 'Cache IndexedDB · ' + state.rows.length + ' fiche(s) · lecture hors ligne.'
      : 'Mode hors ligne · aucun client n’est encore en cache.'));
  };

  const loadClients = async () => {
    const session = currentSession();
    if (!session) return;
    const isAdmin = session.user?.role === 'admin';
    q('#v3ClientsApp').hidden = !isAdmin;
    q('#v3ClientAccessDenied').hidden = isAdmin;
    if (!isAdmin) {
      setText('#v3ClientsSource', 'Accès administrateur requis.');
      return;
    }
    if (session.offline || navigator.onLine === false) {
      await readLocalClients();
      return;
    }
    setText('#v3ClientsSource', 'Lecture du répertoire D1…');
    try {
      await readRemoteClients();
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        q('#v3ClientsApp').hidden = true;
        q('#v3ClientAccessDenied').hidden = false;
        setText('#v3ClientsSource', 'Accès refusé par le Worker.');
        return;
      }
      const cached = await state.storage.getAll('clients', { limit: 5000 }).catch(() => []);
      if (cached.length) {
        await readLocalClients('Worker indisponible · affichage du cache IndexedDB (' + cached.length + ' fiche(s)).');
      } else {
        q('#v3ClientList').replaceChildren();
        const empty = document.createElement('p');
        empty.className = 'v3ClientEmpty';
        empty.textContent = 'Impossible de charger les clients : ' + (error?.message || 'erreur réseau');
        q('#v3ClientList').append(empty);
        setText('#v3ClientsSource', 'Aucune donnée en cache; vérifie la connexion ou les droits administrateur.');
      }
    }
  };

  const fillForm = (client) => {
    state.editingId = client ? String(client.client_id || '') : '';
    renderClientReferenceOptions(client || null);
    q('#v3ClientEditorTitle').textContent = client ? 'Modifier ' + formatClientName(client) : 'Créer un client';
    for (const [field, selector] of Object.entries(CLIENT_FIELDS)) {
      q(selector).value = client ? escapeText(client[field]) : '';
    }
    if (!client) {
      const typeSelect = q('#v3ClientType');
      const statusSelect = q('#v3ClientStatus');
      typeSelect.value = Array.from(typeSelect.options).some((option) => option.value === 'caviste')
        ? 'caviste' : (typeSelect.options[0]?.value || '');
      statusSelect.value = Array.from(statusSelect.options).some((option) => option.value === 'client_actif')
        ? 'client_actif' : (statusSelect.options[0]?.value || '');
    }
    q('#v3ClientSave').textContent = client ? 'Enregistrer les modifications' : 'Enregistrer le client';
    setMessage('', '');
    q('#v3ClientEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    q('#v3ClientCommercialName').focus({ preventScroll: true });
  };

  const collectForm = () => {
    const client = {};
    for (const [field, selector] of Object.entries(CLIENT_FIELDS)) {
      client[field] = clean(q(selector).value);
    }
    const existing = state.rows.find((row) => String(row.client_id || '') === state.editingId);
    const timestamp = nowIso();
    client.client_id = state.editingId || 'CLI_' + randomUuid();
    client.created_at = existing?.created_at || timestamp;
    client.updated_at = timestamp;
    return { client, existing };
  };

  const runSync = async (operationId) => {
    if (!navigator.onLine || currentSession()?.offline) {
      setMessage('Fiche conservée dans IndexedDB. Elle sera synchronisée quand une session en ligne sera disponible.', 'pending');
      return;
    }
    try {
      const sync = window.LugdurumSyncV3.create({
        storage: state.storage,
        baseUrl: config.apiBaseUrl,
        getAccessToken: () => window.LugdurumV3Auth.getAccessToken()
      });
      const result = await sync.syncOnce({ operationId });
      const item = result.results?.find((entry) => entry.operation_id === operationId);
      if (item?.state === 'confirmed') {
        await refreshLocalState();
        setMessage('Client confirmé par le Worker et enregistré dans D1.', 'success');
      } else if (item?.state === 'conflict') {
        await refreshLocalState();
        setMessage(isRevisionConflict(item)
          ? 'Conflit de révision client. Compare les versions D1 et locale avant de choisir la suite.'
          : 'Le Worker a signalé un conflit (' + (item.error || 'à traiter') + '). Aucune nouvelle tentative automatique ne sera lancée.',
        'pending');
      } else if (item?.state === 'needs_intervention') {
        await refreshLocalState();
        setMessage('Fiche conservée dans IndexedDB. Le Worker a refusé la synchronisation (' + (item.error || 'configuration') + '); aucune écriture D1 n’a été faite.', 'pending');
      } else if (item?.state === 'retry' || item?.state === 'local_ack_pending') {
        await refreshLocalState();
        setMessage('Fiche conservée dans IndexedDB et en attente d’une nouvelle tentative.', 'pending');
      } else {
        await refreshLocalState();
        setMessage('Fiche conservée dans IndexedDB; état de synchronisation : ' + (item?.state || result.blocked || 'à vérifier') + '.', 'pending');
      }
    } catch (error) {
      await refreshLocalState();
      setMessage('Fiche conservée dans IndexedDB. Synchronisation non confirmée : ' + (error?.message || 'erreur réseau') + '.', 'pending');
    }
  };

  const persistClient = async (client, existing, statusOverride) => {
    const session = currentSession();
    if (!session || session.user?.role !== 'admin') throw new Error('Une session administrateur est requise.');
    const pending = existing && getPendingOperation(existing.client_id);
    if (pending) throw new Error('Cette fiche possède déjà une opération non confirmée. Réessaie la synchronisation avant de la modifier.');
    const safeClient = {};
    for (const field of Object.keys(CLIENT_FIELDS)) safeClient[field] = clean(client[field]);
    safeClient.client_id = clean(client.client_id);
    safeClient.created_at = clean(client.created_at) || nowIso();
    safeClient.updated_at = nowIso();
    if (statusOverride) safeClient.statut = statusOverride;
    const expectedRevision = existing ? Number(existing._server_revision || 0) : 0;
    const timestamp = nowIso();
    const operationId = 'client:' + safeClient.client_id + ':' + randomUuid();
    const operation = {
      operation_id: operationId,
      type: 'client.upsert',
      payload: { client: safeClient, expected_revision: expectedRevision },
      user_id: String(session.user.user_id),
      state: 'pending',
      created_at: timestamp,
      next_attempt_at: timestamp
    };
    await state.storage.persistEntityOperation('clients', safeClient, operation);
    await refreshLocalState();
    fillForm(null);
    await runSync(operationId);
    renderClients();
  };

  const retryOperation = async (operationId) => {
    if (!navigator.onLine || currentSession()?.offline) {
      setText('#v3ClientsSource', 'Reconnexion et nouvelle authentification requises avant la synchronisation.');
      return;
    }
    await state.storage.updateOperation(operationId, {
      state: 'pending',
      last_error: '',
      needs_intervention_at: '',
      claimed_by: '',
      lease_until: '',
      next_attempt_at: nowIso()
    });
    await runSync(operationId);
    renderClients();
  };

  const compareClientConflict = async (operation) => {
    if (!navigator.onLine || currentSession()?.offline) {
      throw new Error('Une connexion et une session administrateur en ligne sont requises pour relire D1.');
    }
    const rows = await readRemoteClients();
    const clientId = String(operation.payload?.client?.client_id || '');
    const remote = rows.find((row) => String(row.client_id || '') === clientId) || null;
    const revision = remote ? Number(remote._server_revision) : 0;
    if (remote && (!Number.isSafeInteger(revision) || revision < 1)) {
      throw new Error('La fiche D1 ne contient pas de révision serveur valide.');
    }
    await state.storage.updateOperation(operation.operation_id, {
      conflict_remote: remote ? { ...remote } : null,
      conflict_current_revision: revision,
      conflict_loaded_at: nowIso()
    });
    await refreshLocalState();
    renderClients();
    setMessage('Comparaison actualisée depuis D1. Choisis explicitement la version à conserver.', 'pending');
  };

  const resolveClientConflict = async (operation, decision) => {
    if (!navigator.onLine || currentSession()?.offline) {
      throw new Error('Une connexion et une session administrateur en ligne sont requises pour arbitrer le conflit.');
    }
    const rows = await readRemoteClients();
    const clientId = String(operation.payload?.client?.client_id || '');
    const remote = rows.find((row) => String(row.client_id || '') === clientId) || null;
    const revision = remote ? Number(remote._server_revision) : 0;
    if (remote && (!Number.isSafeInteger(revision) || revision < 1)) {
      throw new Error('La fiche D1 ne contient pas de révision serveur valide.');
    }
    const nextOperationId = decision === 'reapply_local'
      ? 'client:' + clientId + ':' + randomUuid()
      : '';
    const result = await state.storage.resolveClientConflict(
      operation.operation_id,
      decision,
      remote,
      decision === 'reapply_local' ? {
        operation_id: nextOperationId,
        user_id: String(operation.user_id || currentSession()?.user?.user_id || ''),
        created_at: nowIso(),
        next_attempt_at: nowIso()
      } : null
    );
    await refreshLocalState();
    renderClients();
    if (decision === 'use_remote') {
      setMessage(remote
        ? 'Version D1 chargée dans IndexedDB à la révision ' + revision + '.'
        : 'La fiche n’existe plus dans D1; sa copie locale a été supprimée.',
      'success');
      return;
    }
    setMessage('Votre version a été remise en file avec une nouvelle clé d’idempotence et la révision D1 ' + revision + '.', 'pending');
    await runSync(result.operation_id);
    await refreshLocalState();
    renderClients();
  };

  const onListClick = async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const card = button.closest('[data-client-id]');
    const client = state.rows.find((row) => String(row.client_id) === String(card?.dataset.clientId || ''));
    if (!client) return;
    try {
      if (button.dataset.action === 'edit') {
        fillForm(client);
      } else if (button.dataset.action === 'archive') {
        await persistClient({ ...client, updated_at: nowIso() }, client, 'client_inactif');
      } else if (button.dataset.action === 'restore') {
        await persistClient({ ...client, updated_at: nowIso() }, client, 'client_actif');
      } else if (button.dataset.action === 'retry') {
        const operation = getPendingOperation(client.client_id);
        if (operation) await retryOperation(operation.operation_id);
      } else if (button.dataset.action === 'compare-conflict') {
        const operation = getPendingOperation(client.client_id);
        if (isRevisionConflict(operation)) await compareClientConflict(operation);
      } else if (button.dataset.action === 'use-remote' || button.dataset.action === 'reapply-local') {
        const operation = getPendingOperation(client.client_id);
        if (isRevisionConflict(operation)) {
          await resolveClientConflict(operation, button.dataset.action === 'use-remote' ? 'use_remote' : 'reapply_local');
        }
      }
    } catch (error) {
      setMessage(error?.message || 'Action impossible.', 'error');
    }
  };

  const bind = () => {
    if (!enabled) {
      q('#v3ClientsLocalOnlyError').hidden = false;
      q('#v3AuthPanel').hidden = true;
      return;
    }
    const storageApi = window.LugdurumStorageV3;
    if (!storageApi || typeof storageApi.create !== 'function') {
      setText('#v3ClientsSource', 'IndexedDB V3 indisponible.');
      return;
    }
    state.storage = storageApi.create();
    q('#v3ClientsRefresh').addEventListener('click', loadClients);
    q('#v3ClientNew').addEventListener('click', () => fillForm(null));
    q('#v3ClientCancel').addEventListener('click', () => fillForm(null));
    q('#v3ClientSearch').addEventListener('input', renderClients);
    q('#v3ClientFilter').addEventListener('change', renderClients);
    q('#v3ClientList').addEventListener('click', (event) => { onListClick(event).catch((error) => setMessage(error.message, 'error')); });
    q('#v3ClientForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (state.busy) return;
      state.busy = true;
      q('#v3ClientSave').disabled = true;
      setMessage('Enregistrement atomique dans IndexedDB…', '');
      try {
        const { client, existing } = collectForm();
        if (!clean(client.nom_commercial || client.raison_sociale)) throw new Error('Le nom commercial ou la raison sociale est obligatoire.');
        if (client.email && !q('#v3ClientEmail').validity.valid) throw new Error('Adresse email invalide.');
        await persistClient(client, existing);
      } catch (error) {
        setMessage(error?.message || 'Enregistrement local impossible.', 'error');
      } finally {
        state.busy = false;
        q('#v3ClientSave').disabled = false;
      }
    });
    q('#v3ClientDeniedLogout').addEventListener('click', () => window.LugdurumV3Auth.logout());
    window.addEventListener('lugdurum-v3-auth-change', (event) => {
      if (event.detail?.authenticated) loadClients();
      else {
        q('#v3ClientsApp').hidden = true;
        q('#v3ClientAccessDenied').hidden = true;
        setText('#v3ClientsSource', 'Connecte-toi pour charger les clients.');
      }
    });
    if (window.LugdurumV3Auth?.isAuthenticated?.()) loadClients();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();
})();
