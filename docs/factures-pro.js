(() => {
  "use strict";

  /*
    Factures Pro Liste V1
    - Liste triable allégée des factures / commandes pro.
    - Lecture via LugdurumAPI.getCoreData().
    - En V2, clic sur une ligne → facture-detail.html?commande_id=...
    - En prévisualisation V3 locale, le détail s’ouvre dans la page courante.
    - Le mode V3 est en lecture seule.
  */

  const V3_ENABLED = window.LugdurumV3Config?.environment === "development" &&
    window.LugdurumV3Config?.modules?.proOrders === "v3" &&
    new URLSearchParams(window.location.search).get("backend") === "v3" &&
    (window.LugdurumV3PreprodHost === true || ["localhost", "127.0.0.1"].includes(String(window.location.hostname || "").toLowerCase()));
  const CORE_TABLES = [
    "clients",
    "commandesPro",
    "commandes_pro",
    "documents",
    "commandesLignes",
    "commandes_lignes",
    "commandesProLignes",
    "commandes_pro_lignes"
  ].join(",");

  const state = {
    clients: [],
    commandes: [],
    documents: [],
    rows: [],
    filteredRows: [],
    sortKey: "date",
    sortDirection: "desc",
    search: "",
    loading: false,
    storage: null,
    orderLines: [],
    catalogue: []
  };

  const els = {
    heroTotalAmount: document.getElementById("heroTotalAmount"),
    heroInvoiceCount: document.getElementById("heroInvoiceCount"),
    tableBody: document.getElementById("invoicesTableBody"),
    searchInput: document.getElementById("invoiceSearchInput"),
    reloadBtn: document.getElementById("reloadInvoicesBtn"),
    status: document.getElementById("facturesStatus")
  };

  const api = () => window.LugdurumAPI || null;

  const hasApi = () => Boolean(api());

  const toArray = (value) => (Array.isArray(value) ? value : []);

  const cleanString = (value) => String(value ?? "").trim();

  const normalizeText = (value) =>
    cleanString(value)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

  const toNumber = (value, fallback = 0) => {
    if (typeof value === "number" && Number.isFinite(value)) return value;

    const normalized = cleanString(value)
      .replace(/\s/g, "")
      .replace(",", ".");

    if (!normalized) return fallback;

    const number = Number(normalized);

    return Number.isFinite(number) ? number : fallback;
  };

  const formatAmount = (value) =>
    Math.round((toNumber(value, 0) + Number.EPSILON) * 100) / 100;

  const formatCurrency = (value) =>
    new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: value % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    }).format(toNumber(value, 0));

  const formatDisplayDate = (value) => {
    const iso = cleanString(value).slice(0, 10);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";

    const [year, month, day] = iso.split("-");
    return `${day}/${month}/${year.slice(2)}`;
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  const escapeAttr = (value) => escapeHtml(value).replaceAll("`", "&#096;");

  const setStatus = (message, type = "") => {
    if (!els.status) return;

    els.status.textContent = message;
    els.status.className = "facturesStatus";

    if (type) {
      els.status.classList.add(type);
    }
  };

  const getCoreArray = (coreData, keys) => {
    for (const key of keys) {
      if (Array.isArray(coreData?.[key])) {
        return coreData[key];
      }
    }

    return [];
  };

  const getClientId = (client) => cleanString(client?.client_id);

  const getCommandeId = (commande) => cleanString(commande?.commande_id);

  const getDocumentId = (document) => cleanString(document?.document_id);

  const getDocumentCommandeId = (document) => cleanString(document?.commande_id);

  const getClientName = (client) =>
    cleanString(
      client?.nom_commercial ||
        client?.raison_sociale ||
        client?.nom ||
        client?.client_nom ||
        ""
    );

  const getCommandeDate = (commande, document) =>
    cleanString(
      document?.date_document ||
        commande?.date_commande ||
        commande?.date_facture ||
        commande?.created_at ||
        document?.created_at ||
        ""
    );

  const getMontant = (commande, document) =>
    formatAmount(
      commande?.montant_total_ttc ??
        commande?.montant_facture_ttc ??
        document?.montant_ttc ??
        commande?.total_ttc ??
        0
    );

  const getNumeroDocument = (commande, document) =>
    cleanString(
      document?.numero_document ||
        commande?.numero_facture ||
        document?.prestataire_document_id ||
        ""
    );

  const getStatusValue = (commande, document) =>
    normalizeText(
      commande?.paiement_statut ||
        document?.statut ||
        commande?.statut ||
        ""
    );

  const getStatusLabel = (commande, document) => {
    const status = getStatusValue(commande, document);

    if (["paye", "payee", "regle", "reglee"].includes(status)) return "Payée";
    if (["attente", "en_attente", "a_payer", "impaye", "impayee"].includes(status)) return "À payer";
    if (["annule", "annulee"].includes(status)) return "Annulée";
    if (["facturee", "facture_creee", "cree", "creee"].includes(status)) return "Créée";

    return cleanString(commande?.paiement_statut || document?.statut || commande?.statut || "—");
  };

  const getStatusClass = (commande, document) => {
    const status = getStatusValue(commande, document);

    if (["paye", "payee", "regle", "reglee"].includes(status)) return "isPaid";
    if (["attente", "en_attente", "a_payer", "impaye", "impayee"].includes(status)) return "isPending";
    if (["annule", "annulee"].includes(status)) return "isCancelled";

    return "";
  };

  const getClientById = (clientId) =>
    state.clients.find((client) => getClientId(client) === clientId) || null;

  const getDocumentByCommandeId = (commandeId) => {
    const docs = state.documents
      .filter((document) => getDocumentCommandeId(document) === commandeId)
      .sort((a, b) => cleanString(b.created_at).localeCompare(cleanString(a.created_at)));

    return docs[0] || null;
  };

  const getRowSearchText = (row) =>
    normalizeText([
      row.client_name,
      row.numero_document,
      row.commande_id,
      row.document_id,
      row.status_label,
      row.date_display,
      row.amount,
      row.has_pdf ? "pdf" : "sans pdf"
    ].join(" "));

  const buildRows = () => {
    state.rows = state.commandes
      .filter((commande) => getCommandeId(commande))
      .map((commande) => {
        const commandeId = getCommandeId(commande);
        const document = getDocumentByCommandeId(commandeId);
        const client = getClientById(cleanString(commande.client_id || document?.client_id));
        const clientName = getClientName(client) || cleanString(commande.client_nom) || "Client inconnu";
        const date = getCommandeDate(commande, document);
        const numeroDocument = getNumeroDocument(commande, document);
        const amount = getMontant(commande, document);
        const statusLabel = getStatusLabel(commande, document);
        const pdfUrl = cleanString(document?.pdf_url);

        return {
          commande,
          document,
          client,
          commande_id: commandeId,
          document_id: getDocumentId(document),
          date,
          date_display: formatDisplayDate(date),
          client_name: clientName,
          numero_document: numeroDocument,
          amount,
          status_label: statusLabel,
          status_class: getStatusClass(commande, document),
          has_pdf: Boolean(pdfUrl),
          href: V3_ENABLED
            ? `./facture-detail.html?backend=v3&commande_id=${encodeURIComponent(commandeId)}`
            : `./facture-detail.html?commande_id=${encodeURIComponent(commandeId)}`
        };
      });
  };

  const applyFiltersAndSort = () => {
    const needle = normalizeText(state.search);

    state.filteredRows = state.rows.filter((row) => {
      if (!needle) return true;
      return getRowSearchText(row).includes(needle);
    });

    state.filteredRows.sort((a, b) => {
      let result = 0;

      if (state.sortKey === "date") {
        result = cleanString(a.date).localeCompare(cleanString(b.date));
      } else if (state.sortKey === "client") {
        result = normalizeText(a.client_name).localeCompare(normalizeText(b.client_name));
      } else if (state.sortKey === "amount") {
        result = a.amount - b.amount;
      } else if (state.sortKey === "status") {
        result = normalizeText(a.status_label).localeCompare(normalizeText(b.status_label));
      }

      return state.sortDirection === "asc" ? result : -result;
    });
  };

  const renderStats = () => {
    const total = state.filteredRows.reduce((sum, row) => sum + row.amount, 0);

    if (els.heroTotalAmount) els.heroTotalAmount.textContent = formatCurrency(total);
    if (els.heroInvoiceCount) els.heroInvoiceCount.textContent = String(state.filteredRows.length);
  };


  const getOrderLines = (commandeId) =>
    state.orderLines.filter((line) => cleanString(line.commande_id) === commandeId);

  const getProductLabel = (line) => {
    const product = state.catalogue.find((item) => cleanString(item.sku_id) === cleanString(line.sku_id));
    const code = cleanString(product?.parfum_code);
    const label = cleanString(product?.parfum_nom || product?.nom);
    const size = toNumber(product?.format_cl, 0);
    return [code, label || cleanString(line?.sku_id) || "Produit", size > 0 ? size + " cL" : ""]
      .filter(Boolean)
      .join(" · ");
  };

  const formatInvoiceNumber = (value) => formatCurrency(toNumber(value, 0));

  const safePdfHref = (value) => {
    try {
      const url = new URL(cleanString(value));
      return url.protocol === "https:" ? url.href : "";
    } catch {
      return "";
    }
  };

  const renderV3InvoiceDetail = (row) => {
    const root = document.getElementById("invoiceDetailContent");
    const title = document.getElementById("v3InvoiceDetailTitle");
    if (!root || !row) return;
    const commande = row.commande || {};
    const doc = row.document || {};
    const client = row.client || {};
    const lines = getOrderLines(row.commande_id)
      .slice()
      .sort((a, b) => cleanString(a.sku_id).localeCompare(cleanString(b.sku_id)));
    const clientName = getClientName(client) || cleanString(commande.client_nom) || "Client inconnu";
    const pdfHref = safePdfHref(doc.pdf_url);
    const providerReference = cleanString(doc.prestataire_document_id);
    const dateDue = cleanString(
      doc.date_echeance ||
        commande.date_livraison_prevue ||
        commande["date_livraison_prévue"] ||
        commande.date_livraison ||
        commande.date_commande
    );
    const taxRate = commande.taux_tva ?? doc.taux_tva;
    const totalHt = commande.montant_total_ht ?? commande.montant_facture_ht ?? doc.montant_ht;
    const taxAmount = commande.montant_tva ?? doc.montant_tva;
    const currencyOrEmpty = (value) =>
      value === undefined || value === null || value === "" ? "" : formatCurrency(value);
    const lineMarkup = lines.length
      ? lines.map((line) => {
          const quantity = toNumber(
            line.quantite_facturee ?? line.quantite_vendue ?? line.quantite ?? line.quantity ?? 0,
            0
          );
          const unit = toNumber(line.prix_unitaire_ttc ?? line.prix_ttc ?? 0, 0);
          const total = toNumber(line.total_ligne_ttc ?? line.total_ttc ?? quantity * unit, 0);
          const lineTaxRate = line.taux_tva ?? 0;
          return "<tr><td>" + escapeHtml(getProductLabel(line)) + "</td>" +
            "<td>" + escapeHtml(cleanString(line.sku_id)) + "</td>" +
            "<td>" + escapeHtml(quantity) + "</td>" +
            "<td>" + escapeHtml(formatInvoiceNumber(unit)) + "</td>" +
            "<td>" + escapeHtml(String(lineTaxRate) + " %") + "</td>" +
            "<td>" + escapeHtml(formatInvoiceNumber(total)) + "</td></tr>";
        }).join("")
      : '<tr><td colspan="6">Aucune ligne enregistrée pour cette commande.</td></tr>';
    const meta = (label, value, className = "") =>
      '<div class="v3InvoiceMetaRow"><dt>' + escapeHtml(label) + "</dt><dd" +
      (className ? ' class="' + escapeAttr(className) + '"' : "") + ">" +
      escapeHtml(value || "—") + "</dd></div>";
    const address = [client.adresse, [client.code_postal, client.ville].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    if (title) title.textContent = row.numero_document ? "Facture " + row.numero_document : "Document professionnel";
    const pdfMarkup = pdfHref
      ? '<a class="v3InvoicePdfLink" href="' + escapeAttr(pdfHref) + '" target="_blank" rel="noopener noreferrer">Ouvrir le PDF existant ↗</a>'
      : providerReference
        ? '<p class="facturesHeroText">PDF non stocké; référence prestataire présente.</p>'
        : '<p class="facturesHeroText">Aucun lien PDF disponible.</p>';
    const documentId = row.document_id || getDocumentId(doc);
    const clientId = getClientId(client) || cleanString(commande.client_id || doc.client_id);
    const technicalMarkup =
      '<details class="v3InvoiceTechnical"><summary>Références techniques</summary>' +
        '<dl class="v3InvoiceMetaList">' +
          meta("Document ID", documentId) +
          meta("Client ID", clientId) +
          meta("Type opération", cleanString(commande.type_operation || commande.commande_type_operation)) +
          meta("Créé le", cleanString(commande.created_at || doc.created_at)) +
          meta("Mis à jour", cleanString(commande.updated_at || doc.updated_at)) +
        "</dl></details>";
    root.innerHTML =
      '<div class="v3InvoiceDetailGrid">' +
      '<section class="v3InvoiceMetaCard" aria-label="Document">' +
        "<h3>Document</h3><dl class=\"v3InvoiceMetaList\">" +
          meta("Numéro", row.numero_document) +
          meta("Type", cleanString(doc.type_document)) +
          meta("Date", row.date_display) +
          meta("Échéance", dateDue ? formatDisplayDate(dateDue) : "") +
          meta("Statut", row.status_label) +
          meta("Commande", row.commande_id) +
          meta("Mode paiement", cleanString(commande.mode_paiement)) +
          meta("Prestataire", cleanString(doc.prestataire)) +
          meta("Référence prestataire", providerReference) +
          meta("TVA", taxRate === undefined || taxRate === null || taxRate === "" ? "" : String(taxRate) + " %") +
          meta("Total HT", currencyOrEmpty(totalHt)) +
          meta("Montant TVA", currencyOrEmpty(taxAmount)) +
          meta("Total TTC", formatCurrency(row.amount), "v3InvoiceAmount") +
        "</dl>" + pdfMarkup +
      "</section>" +
      '<section class="v3InvoiceMetaCard" aria-label="Client">' +
        "<h3>Client</h3><dl class=\"v3InvoiceMetaList\">" +
          meta("Nom", clientName) +
          meta("Raison sociale", cleanString(client.raison_sociale)) +
          meta("SIREN", cleanString(client.siren)) +
          meta("SIRET", cleanString(client.siret)) +
          meta("Adresse", address) +
          meta("E-mail", cleanString(client.email)) +
          meta("Téléphone", cleanString(client.telephone)) +
        "</dl>" +
      "</section>" +
      '<section class="v3InvoiceLinesCard"><h3>Lignes de commande · ' + lines.length + '</h3>' +
        '<div class="facturesTableWrap"><table class="v3InvoiceLinesTable">' +
          "<thead><tr><th>Produit</th><th>SKU</th><th>Qté</th><th>Prix unitaire</th><th>TVA</th><th>Total TTC</th></tr></thead>" +
          "<tbody>" + lineMarkup + "</tbody>" +
        "</table></div>" +
      "</section></div>" + technicalMarkup;
  };
  const showV3Invoice = (commandeId, options = {}) => {
    const id = cleanString(commandeId);
    const row = state.rows.find((item) => item.commande_id === id);
    if (!row || !V3_ENABLED) return false;
    const list = document.getElementById("v3FacturesList");
    const detail = document.getElementById("v3InvoiceDetail");
    if (!list || !detail) return false;
    renderV3InvoiceDetail(row);
    list.hidden = true;
    detail.hidden = false;
    if (options.updateUrl !== false) {
      const url = new URL(window.location.href);
      url.searchParams.set("commande_id", id);
      if (!window.history.state?.v3InvoiceDetail || url.search !== window.location.search) {
        window.history.pushState({ v3InvoiceDetail: true }, "", url);
      }
    }
    return true;
  };

  const showV3InvoiceList = (replaceUrl = false) => {
    const list = document.getElementById("v3FacturesList");
    const detail = document.getElementById("v3InvoiceDetail");
    if (list) list.hidden = false;
    if (detail) detail.hidden = true;
    if (replaceUrl) {
      const url = new URL(window.location.href);
      url.searchParams.delete("commande_id");
      window.history.replaceState(null, "", url);
    }
  };

  const restoreV3InvoiceFromUrl = () => {
    const id = new URLSearchParams(window.location.search).get("commande_id");
    if (id && showV3Invoice(id, { updateUrl: false })) return;
    showV3InvoiceList(false);
  };

  const renderTable = () => {
    if (!els.tableBody) return;

    if (state.loading) {
      els.tableBody.innerHTML = `
        <tr>
          <td colspan="4" class="facturesEmptyCell">Chargement des factures…</td>
        </tr>
      `;
      return;
    }

    if (state.filteredRows.length === 0) {
      els.tableBody.innerHTML = `
        <tr>
          <td colspan="4" class="facturesEmptyCell">Aucune facture trouvée.</td>
        </tr>
      `;
      return;
    }

    els.tableBody.innerHTML = state.filteredRows
      .map((row) => {
        const secondary = row.numero_document
          ? `${row.numero_document} · ${row.commande_id}`
          : row.commande_id;

        const pdfBadge = row.has_pdf ? " · PDF" : "";

        return `
          <tr class="invoiceRow" tabindex="0" data-href="${escapeAttr(row.href)}" data-commande-id="${escapeAttr(row.commande_id)}" aria-label="Ouvrir le détail de ${escapeAttr(row.numero_document || row.commande_id)}">
            <td><span class="invoiceDate">${escapeHtml(row.date_display)}</span></td>
            <td class="invoiceClientCell">
              <span class="invoiceClientName">${escapeHtml(row.client_name)}</span>
              <span class="invoiceNumber">${escapeHtml(secondary)}${pdfBadge}</span>
            </td>
            <td class="isAmount"><span class="invoiceAmount">${escapeHtml(formatCurrency(row.amount))}</span></td>
            <td><span class="statusChip ${escapeAttr(row.status_class)}">${escapeHtml(row.status_label)}</span></td>
          </tr>
        `;
      })
      .join("");
  };

  const renderAll = () => {
    applyFiltersAndSort();
    renderStats();
    renderTable();
  };

  const setLoading = (loading) => {
    state.loading = loading;

    if (els.reloadBtn) {
      els.reloadBtn.disabled = loading;
    }

    renderTable();
  };

  const readRemoteTable = async (table, rowLimit = 10000) => {
    const rows = [];
    let cursor = "";
    for (let page = 0; page < 20; page += 1) {
      const options = { backend: "v3", includeRevisions: true, limit: 500 };
      if (cursor) options.cursor = { [table]: cursor };
      const result = await api().getCoreData([table], options);
      if (result?.ok !== true || !Array.isArray(result[table])) {
        throw new Error("Réponse V3 incomplète pour " + table + ".");
      }
      rows.push(...result[table]);
      if (rows.length > rowLimit) throw new Error("La table " + table + " dépasse la limite de lecture.");
      const pageInfo = result.pagination?.[table] || {};
      if (pageInfo.has_more !== true) return rows;
      cursor = String(pageInfo.next_cursor || "");
      if (!cursor) throw new Error("Curseur de pagination V3 absent pour " + table + ".");
      if (page === 19) throw new Error("Pagination V3 trop longue pour " + table + ".");
    }
    return rows;
  };

  const readV3Cache = async () => {
    const [clients, commandes, documents, orderLines, catalogue] = await Promise.all([
      state.storage.getAll("clients", { limit: 5000 }),
      state.storage.getAll("commandes_pro", { limit: 10000 }),
      state.storage.getAll("documents", { limit: 10000 }),
      state.storage.getAll("commandes_pro_lignes", { limit: 10000 }),
      state.storage.getAll("catalogue", { limit: 5000 })
    ]);
    state.clients = clients || [];
    state.commandes = commandes || [];
    state.documents = documents || [];
    state.orderLines = orderLines || [];
    state.catalogue = catalogue || [];
    buildRows();
    renderAll();
  };

  const loadDataV3 = async () => {
    const app = document.getElementById("v3FacturesApp");
    const denied = document.getElementById("v3FacturesAccessDenied");
    const session = window.LugdurumV3Auth?.getSession?.() || null;
    if (!app || !denied) throw new Error("Conteneur de prévisualisation documentaire absent.");
    app.hidden = true;
    denied.hidden = true;
    state.clients = [];
    state.commandes = [];
    state.documents = [];
    state.orderLines = [];
    state.catalogue = [];
    state.rows = [];
    state.filteredRows = [];
    document.documentElement.dataset.v3AppAccess = "";
    document.getElementById("v3InvoiceDetail")?.setAttribute("hidden", "");
    document.getElementById("v3FacturesList")?.removeAttribute("hidden");
    renderAll();
    if (!session) {
      setStatus("Connecte-toi pour consulter les documents professionnels.");
      return;
    }
    if (session.user?.role !== "admin") {
      denied.hidden = false;
      setStatus("Accès administrateur requis.", "isError");
      return;
    }
    app.hidden = false;
    document.documentElement.dataset.v3AppAccess = "granted";
    if (!state.storage) {
      if (!window.LugdurumStorageV3?.create) throw new Error("IndexedDB V3 est indisponible.");
      state.storage = window.LugdurumStorageV3.create();
    }
    setLoading(true);
    setStatus("Lecture des documents professionnels…");
    try {
      if (!session.offline && window.navigator.onLine !== false) {
        const [clients, commandes, documents, orderLines, catalogue] = await Promise.all([
          readRemoteTable("clients", 5000),
          readRemoteTable("commandesPro", 10000),
          readRemoteTable("documents", 10000),
          readRemoteTable("commandesLignes", 10000),
          readRemoteTable("catalogue", 5000)
        ]);
        await state.storage.putEntities({
          clients,
          commandes_pro: commandes,
          documents,
          commandes_pro_lignes: orderLines,
          catalogue
        }, { preservePending: true });
      }
      await readV3Cache();
      restoreV3InvoiceFromUrl();
      setStatus(
        state.rows.length > 0
          ? (session.offline || window.navigator.onLine === false ? "Cache IndexedDB hors ligne · " : "D1 · ") +
            state.rows.length + " facture(s) chargée(s)."
          : "Aucune facture professionnelle trouvée.",
        state.rows.length > 0 ? "isSuccess" : ""
      );
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        app.hidden = true;
        denied.hidden = false;
        document.documentElement.dataset.v3AppAccess = "";
        setStatus("Accès refusé par le Worker.", "isError");
        return;
      }
      await readV3Cache();
      restoreV3InvoiceFromUrl();
      setStatus("Worker indisponible; cache IndexedDB affiché · " + (error?.message || "erreur réseau"), "isError");
    } finally {
      setLoading(false);
    }
  };

  const loadData = async () => {
    if (V3_ENABLED) return loadDataV3();
    if (!hasApi() || typeof api().getCoreData !== "function") {
      throw new Error("LugdurumAPI.getCoreData() est indisponible.");
    }

    setLoading(true);
    setStatus("Chargement des factures…");

    try {
      const coreData = await api().getCoreData(CORE_TABLES);

      state.clients = getCoreArray(coreData, ["clients"]);
      state.commandes = getCoreArray(coreData, ["commandesPro", "commandes_pro"]);
      state.documents = getCoreArray(coreData, ["documents"]);

      buildRows();
      renderAll();

      setStatus(
        state.rows.length > 0
          ? `${state.rows.length} facture(s) chargée(s).`
          : "Aucune facture pro trouvée.",
        state.rows.length > 0 ? "isSuccess" : ""
      );
    } finally {
      setLoading(false);
    }
  };

  const bindEvents = () => {
    document.addEventListener("click", (event) => {
      const sortButton = event.target.closest("[data-sort]");

      if (sortButton) {
        const nextSortKey = sortButton.dataset.sort || "date";

        if (state.sortKey === nextSortKey) {
          state.sortDirection = state.sortDirection === "asc" ? "desc" : "asc";
        } else {
          state.sortKey = nextSortKey;
          state.sortDirection = nextSortKey === "date" || nextSortKey === "amount" ? "desc" : "asc";
        }

        renderAll();
        return;
      }

      const row = event.target.closest(".invoiceRow[data-href]");

      if (row) {
        if (V3_ENABLED) {
          showV3Invoice(row.dataset.commandeId);
        } else {
          window.location.href = row.dataset.href;
        }
      }
    });

    document.addEventListener("keydown", (event) => {
      const row = event.target.closest?.(".invoiceRow[data-href]");

      if (!row) return;

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (V3_ENABLED) {
          showV3Invoice(row.dataset.commandeId);
        } else {
          window.location.href = row.dataset.href;
        }
      }
    });

    if (els.searchInput) {
      els.searchInput.addEventListener("input", () => {
        state.search = els.searchInput.value;
        setStatus("");
        renderAll();
      });
    }

    document.getElementById("invoiceDetailBack")?.addEventListener("click", () => {
      if (window.history.state?.v3InvoiceDetail) window.history.back();
      else showV3InvoiceList(true);
    });

    window.addEventListener("popstate", () => {
      if (!V3_ENABLED) return;
      restoreV3InvoiceFromUrl();
    });

    if (els.reloadBtn) {
      els.reloadBtn.addEventListener("click", () => {
        loadData().catch((error) => {
          setStatus(`Chargement impossible : ${error.message}`, "isError");
        });
      });
    }
  };

  const init = () => {
    bindEvents();
    if (V3_ENABLED) {
      const back = document.getElementById("facturesBackLink");
      if (back) back.href = "./pro-orders-v3.html?backend=v3";
      document.getElementById("v3FacturesDeniedLogout")?.addEventListener("click", () => {
        void window.LugdurumV3Auth?.logout?.();
      });
      window.addEventListener("lugdurum-v3-auth-change", () => {
        loadData().catch((error) => setStatus("Chargement impossible : " + error.message, "isError"));
      });
      window.addEventListener("online", () => {
        if (!window.LugdurumV3Auth?.getSession?.()?.offline) {
          loadData().catch((error) => setStatus("Chargement impossible : " + error.message, "isError"));
        }
      });
    }
    loadData().catch((error) => {
      setStatus(`Chargement impossible : ${error.message}`, "isError");
      setLoading(false);
      renderAll();
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
