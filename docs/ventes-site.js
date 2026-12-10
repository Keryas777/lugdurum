(() => {
  "use strict";

  const TABLE_KEY = "ventesSiteWix";
  const BATCH_SIZE = 100;
  const MAX_CSV_ROWS = 5000;
  const FIELD_LABELS = {
    orderId: "Identifiant Wix de commande (obligatoire)",
    orderNumber: "Numéro de commande",
    date: "Date de commande (obligatoire)",
    payment: "Statut de paiement (obligatoire)",
    orderTotal: "Total de la commande TTC (obligatoire)",
    currency: "Devise",
    orderStatus: "Statut de commande",
    amountPaid: "Montant effectivement réglé",
    amountRefunded: "Montant remboursé",
    paymentMethod: "Moyen de règlement",
    shippingBuyer: "Port facturé au client",
    boxtalCost: "Coût du bordereau Boxtal",
    productSubtotal: "Sous-total produits",
    discount: "Remise",
    tax: "Taxes",
    customerFirst: "Prénom du destinataire",
    customerLast: "Nom du destinataire",
    address1: "Adresse de livraison — ligne 1",
    address2: "Adresse de livraison — complément",
    postalCode: "Code postal de livraison",
    city: "Ville de livraison",
    country: "Pays de livraison",
    externalLine: "Identifiant de ligne Wix",
    sku: "SKU",
    product: "Produit",
    quantity: "Quantité",
    lineTotal: "Total de ligne TTC",
    skuWix: "Référence Wix d’origine",
    productOptions: "Choix des parfums du coffret 20 cL"
  };
  const FIELD_ALIASES = {
    orderId: ["order id", "id commande", "identifiant commande", "id de commande"],
    orderNumber: ["order number", "order no", "numero commande", "n commande", "commande"],
    date: ["date created", "created date", "order date", "purchased date", "date commande", "date de commande", "date"],
    payment: ["payment status", "statut paiement", "statut de paiement", "etat paiement"],
    orderTotal: ["order total", "total", "total commande", "montant total", "total ttc", "order amount"],
    currency: ["currency", "devise"],
    orderStatus: ["fulfillment status", "order status", "statut commande", "statut de commande"],
    amountPaid: ["amount paid", "amount collected", "payment amount", "montant regle", "montant payé", "montant paye", "encaissement"],
    amountRefunded: ["refunded amount", "amount refunded", "refund amount", "montant rembourse", "remboursement"],
    paymentMethod: ["payment method", "payment provider", "moyen de paiement", "mode de reglement", "mode de règlement"],
    shippingBuyer: ["shipping amount", "shipping fee", "delivery fee", "frais de port", "frais livraison", "livraison facturée"],
    boxtalCost: ["boxtal cost", "shipping label cost", "carrier cost", "cout transporteur", "cout expedition boxtal"],
    productSubtotal: ["subtotal", "products subtotal", "product subtotal", "sous total produits", "sous total"],
    discount: ["discount", "discount amount", "remise"],
    tax: ["tax", "tax amount", "taxes", "tva"],
    customerFirst: ["shipping first name", "recipient first name", "first name", "prenom", "prénom"],
    customerLast: ["shipping last name", "recipient last name", "last name", "nom"],
    address1: ["shipping address", "shipping address line 1", "address line 1", "adresse livraison", "adresse ligne 1"],
    address2: ["shipping address line 2", "address line 2", "address line 2 details", "complement adresse", "complément adresse"],
    postalCode: ["shipping postal code", "postal code", "zip code", "code postal"],
    city: ["shipping city", "city", "ville"],
    country: ["shipping country", "country", "pays"],
    externalLine: ["line item id", "item id", "product line id", "identifiant ligne"],
    sku: ["sku", "product sku", "reference"],
    product: ["product name", "item name", "product", "produit", "nom du produit"],
    quantity: ["quantity", "qty", "quantite"],
    lineTotal: ["line total", "item total", "line amount", "montant ligne", "total ligne"],
    skuWix: ["sku wix", "wix sku", "sku source", "reference wix"],
    productOptions: ["product options", "options produit", "options produits", "choix parfums", "variantes"]
  };

  const els = {
    file: document.getElementById("websiteSalesFile"),
    setup: document.getElementById("websiteSalesSetup"),
    notice: document.getElementById("websiteSalesNotice"),
    mapping: document.getElementById("websiteSalesMapping"),
    mappingGrid: document.getElementById("websiteSalesMappingGrid"),
    previewCount: document.getElementById("websiteSalesPreviewCount"),
    preview: document.getElementById("websiteSalesPreview"),
    import: document.getElementById("websiteSalesImport"),
    revenue: document.getElementById("websiteSalesRevenue"),
    orders: document.getElementById("websiteSalesOrders"),
    items: document.getElementById("websiteSalesItems"),
    shipping: document.getElementById("websiteSalesShipping"),
    boxtal: document.getElementById("websiteSalesBoxtal"),
    year: document.getElementById("websiteSalesYear"),
    table: document.getElementById("websiteSalesTable")
  };

  const state = {
    fileName: "",
    headers: [],
    csvRows: [],
    mappedRows: [],
    data: [],
    loaded: false
  };

  const escapeHtml = (value) => String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

  const normalizeText = (value) => String(value ?? "")
    .trim().toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const currency = (value) => new Intl.NumberFormat("fr-FR", {
    style: "currency", currency: "EUR", maximumFractionDigits: 2
  }).format(Number(value) || 0);

  const setNotice = (message, type = "") => {
    els.notice.textContent = message;
    els.notice.className = "websiteSalesNotice" + (type ? " " + type : "");
  };

  const parseCsv = (text) => {
    const source = String(text || "").replace(/^\uFEFF/, "");
    const firstLine = source.split(/\r?\n/, 1)[0] || "";
    const delimiters = [",", ";", "\t"];
    const delimiter = delimiters.map((candidate) => {
      let quoted = false, count = 0;
      for (let i = 0; i < firstLine.length; i += 1) {
        if (firstLine[i] === '"') {
          if (quoted && firstLine[i + 1] === '"') i += 1;
          else quoted = !quoted;
        } else if (!quoted && firstLine[i] === candidate) count += 1;
      }
      return { candidate, count };
    }).sort((a, b) => b.count - a.count)[0].candidate;

    const records = [];
    let row = [], cell = "", quoted = false;
    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (char === '"') {
        if (quoted && source[i + 1] === '"') { cell += '"'; i += 1; }
        else quoted = !quoted;
      } else if (!quoted && char === delimiter) {
        row.push(cell); cell = "";
      } else if (!quoted && (char === "\n" || char === "\r")) {
        if (char === "\r" && source[i + 1] === "\n") i += 1;
        row.push(cell); cell = "";
        if (row.some((value) => String(value).trim() !== "")) records.push(row);
        row = [];
      } else {
        cell += char;
      }
    }
    row.push(cell);
    if (row.some((value) => String(value).trim() !== "")) records.push(row);
    if (records.length < 2) throw new Error("Le CSV ne contient pas de lignes de données.");
    const headers = records[0].map((value, index) => String(value || "").trim() || "Colonne " + (index + 1));
    const rows = records.slice(1).map((cells) =>
      headers.map((_, index) => String(cells[index] ?? "").trim())
    );
    if (rows.length > MAX_CSV_ROWS) throw new Error("Le fichier dépasse la limite de " + MAX_CSV_ROWS + " lignes par import.");
    return { headers, rows };
  };

  const parseAmount = (value) => {
    let raw = String(value ?? "").trim();
    if (!raw) return null;
    const negative = /^\(.*\)$/.test(raw);
    raw = raw.replace(/[()]/g, "").replace(/\s/g, "").replace(/[€$£]/g, "");
    if (raw.includes(",") && raw.includes(".")) {
      raw = raw.lastIndexOf(",") > raw.lastIndexOf(".")
        ? raw.replace(/\./g, "").replace(",", ".")
        : raw.replace(/,/g, "");
    } else {
      raw = raw.replace(",", ".");
    }
    const valueNumber = Number(raw);
    if (!Number.isFinite(valueNumber)) return null;
    return Math.round((negative ? -valueNumber : valueNumber) * 100) / 100;
  };

  const parseDate = (value) => {
    const raw = String(value ?? "").trim();
    if (!raw) return "";
    const french = raw.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    let date;
    if (french) {
      date = new Date(
        Number(french[3]), Number(french[2]) - 1, Number(french[1]),
        Number(french[4] || 12), Number(french[5] || 0), Number(french[6] || 0)
      );
    } else {
      date = new Date(raw);
    }
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
  };

  const fullyPaidStatus = (value) => [
    "paid", "payé", "payee", "paye", "completed", "complete", "paid in full"
  ].includes(normalizeText(value));

  const paidStatus = (value) => fullyPaidStatus(value) || [
    "partially refunded", "partially_refunded", "partiellement rembourse"
  ].includes(normalizeText(value));

  const hash = (value) => {
    let a = 0x811c9dc5, b = 0x01000193;
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      a = Math.imul(a ^ code, 0x01000193);
      b = Math.imul(b ^ (code + i), 0x85ebca6b);
    }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  };

  const autoFieldIndex = (field) => {
    const aliases = FIELD_ALIASES[field] || [];
    return state.headers.findIndex((header) => {
      const normalized = normalizeText(header);
      return aliases.includes(normalized);
    });
  };

  const renderMappings = () => {
    els.mappingGrid.innerHTML = Object.entries(FIELD_LABELS).map(([field, label]) => {
      const selected = autoFieldIndex(field);
      const required = ["orderId", "date", "payment", "orderTotal"].includes(field);
      const options = ['<option value="">— Non utilisé —</option>']
        .concat(state.headers.map((header, index) =>
          '<option value="' + index + '"' + (index === selected ? " selected" : "") + '>' +
          escapeHtml(header) + "</option>"
        )).join("");
      return '<label class="websiteSalesMapField">' + escapeHtml(label) +
        '<select data-field="' + field + '"' + (required ? ' data-required="true"' : "") + '>' +
        options + "</select></label>";
    }).join("");
    els.mapping.hidden = false;
    renderPreview();
  };

  const getMapping = () => Object.fromEntries(
    [...els.mappingGrid.querySelectorAll("select[data-field]")].map((select) => [
      select.dataset.field,
      select.value === "" ? -1 : Number(select.value)
    ])
  );

  const mapRows = () => {
    const mapping = getMapping();
    const seen = new Map(), validRows = [], invalidRows = [];
    state.csvRows.forEach((csvRow, index) => {
      const get = (key) => mapping[key] >= 0 ? String(csvRow[mapping[key]] ?? "").trim() : "";
      const orderId = get("orderId");
      const date = parseDate(get("date"));
      const total = parseAmount(get("orderTotal"));
      const payment = get("payment");
      if (!orderId || !date || total === null || !payment) {
        invalidRows.push({ index: index + 2, csvRow });
        return;
      }

      const product = get("product");
      const sku = get("sku");
      const quantityRaw = get("quantity");
      const parsedQuantity = quantityRaw ? Number(quantityRaw.replace(",", ".")) : (product || sku ? 1 : "");
      const quantity = Number.isFinite(parsedQuantity) && parsedQuantity >= 0 ? parsedQuantity : "";
      const lineTotalValue = get("lineTotal");
      const lineTotal = lineTotalValue ? parseAmount(lineTotalValue) : null;
      const optionalAmount = (key) => {
        const raw = get(key);
        return raw ? parseAmount(raw) : null;
      };
      const paidMapped = optionalAmount("amountPaid");
      const refundMapped = optionalAmount("amountRefunded");
      const paymentState = normalizeText(payment);
      const partialRefund = [
        "partially refunded", "partiellement rembourse"
      ].includes(paymentState);
      const fullRefund = [
        "refunded", "fully refunded", "rembourse", "remboursee", "entierement rembourse"
      ].includes(paymentState);
      const amountPaid = paidMapped !== null
        ? Math.abs(paidMapped)
        : ((fullyPaidStatus(payment) || (partialRefund && refundMapped !== null)) ? total : 0);
      const amountRefunded = refundMapped !== null
        ? Math.abs(refundMapped)
        : (fullRefund ? (amountPaid || total) : 0);
      const externalLineId = get("externalLine");
      const signature = externalLineId || (sku || product
        ? [sku, product].join("|")
        : "row-" + (index + 2));
      const occurrenceKey = orderId + "|" + signature;
      const occurrence = (seen.get(occurrenceKey) || 0) + 1;
      seen.set(occurrenceKey, occurrence);
      const stableInput = orderId + "|" + signature + "|" + occurrence;
      const dateObject = new Date(date);
      validRows.push({
        vente_site_id: "WIX_" + hash(stableInput),
        commande_wix_id: orderId,
        numero_commande: get("orderNumber") || orderId,
        date_commande: date,
        statut_commande: get("orderStatus"),
        statut_paiement: payment,
        devise: (get("currency") || "EUR").toUpperCase(),
        montant_total_ttc: total,
        montant_produits_ttc: optionalAmount("productSubtotal") ?? "",
        frais_port_client_ttc: optionalAmount("shippingBuyer") ?? "",
        cout_expedition_boxtal_ttc: optionalAmount("boxtalCost") ?? "",
        remise_ttc: optionalAmount("discount") ?? "",
        montant_tva_ttc: optionalAmount("tax") ?? "",
        montant_regle_ttc: amountPaid,
        montant_rembourse_ttc: amountRefunded,
        mode_reglement: get("paymentMethod"),
        client_prenom: get("customerFirst"),
        client_nom: get("customerLast"),
        adresse_livraison_ligne1: get("address1"),
        adresse_livraison_ligne2: get("address2"),
        code_postal_livraison: get("postalCode"),
        ville_livraison: get("city"),
        pays_livraison: get("country"),
        ligne_externe_id: externalLineId,
        sku,
        produit: product,
        quantite: quantity,
        montant_ligne_ttc: lineTotal === null ? "" : lineTotal,
        sku_wix: get("skuWix"),
        options_produit_wix: get("productOptions"),
        source_import: "WIX_CSV",
        fichier_import: state.fileName.slice(0, 180),
        imported_at: new Date().toISOString(),
        _year: dateObject.getFullYear(),
        _paid: paidStatus(payment)
      });
    });
    return { validRows, invalidRows, mapping };
  };

  const renderPreview = () => {
    if (!state.csvRows.length) return;
    const result = mapRows();
    state.mappedRows = result.validRows;
    const requiredMissing = ["orderId", "date", "payment", "orderTotal"]
      .filter((key) => result.mapping[key] < 0);
    els.previewCount.textContent =
      result.validRows.length + " lignes prêtes" +
      (result.invalidRows.length ? " · " + result.invalidRows.length + " ignorées" : "");
    const previewRows = result.validRows.slice(0, 8);
    els.preview.innerHTML = previewRows.length
      ? '<table><thead><tr><th>Commande</th><th>Date</th><th>Statut paiement</th><th>Total</th><th>Produit</th></tr></thead><tbody>' +
        previewRows.map((row) => '<tr><td>' + escapeHtml(row.numero_commande) +
          '</td><td>' + escapeHtml(new Intl.DateTimeFormat("fr-FR").format(new Date(row.date_commande))) +
          '</td><td>' + escapeHtml(row.statut_paiement) + '</td><td>' +
          escapeHtml(currency(row.montant_total_ttc)) + '</td><td>' +
          escapeHtml(row.produit || "—") + "</td></tr>").join("") +
        "</tbody></table>"
      : '<p class="websiteSalesEmpty">Aucune ligne exploitable.</p>';
    els.import.disabled = requiredMissing.length > 0 || !result.validRows.length;
    if (requiredMissing.length) {
      setNotice("Associe les quatre colonnes obligatoires pour préparer l’import.", "isError");
    } else {
      setNotice("Les commandes impayées ou remboursées seront conservées, mais exclues du chiffre d’affaires payé.");
    }
  };

  const loadData = async () => {
    const api = window.LugdurumAPI;
    if (!api?.getCoreTable) throw new Error("LugdurumAPI est indisponible.");
    state.data = await api.getCoreTable(TABLE_KEY);
    state.loaded = true;
    els.setup.hidden = true;
    renderData();
  };

  const ensureSheet = async () => {
    const api = window.LugdurumAPI;
    if (!api?.postImmediate) throw new Error("Le client API doit être mis à jour avec cette fonctionnalité.");
    const result = await api.postImmediate("prepareWixSalesSheet", {});
    if (result?.ok === false || result?.error) throw new Error(result.error || "La préparation de l’onglet a échoué.");
    return result;
  };

  const setupSheet = async () => {
    els.setup.disabled = true;
    setNotice("Configuration de l’onglet ventes_site_wix…");
    try {
      await ensureSheet();
      await loadData();
      setNotice("L’onglet de suivi est prêt. Tu peux reprendre l’import CSV.", "isSuccess");
    } catch (error) {
      setNotice("Configuration impossible : " + String(error?.message || error), "isError");
    } finally {
      els.setup.disabled = false;
    }
  };

  const yearOf = (row) => {
    const raw = String(row.date_commande || "");
    const year = Number(raw.slice(0, 4));
    return Number.isFinite(year) && year > 1900 ? year : null;
  };

  const addressFromRow = (row) => [
    row.adresse_livraison_ligne1,
    row.adresse_livraison_ligne2,
    [row.code_postal_livraison, row.ville_livraison].filter(Boolean).join(" "),
    row.pays_livraison
  ].filter(Boolean).join(", ");

  const getPaidOrders = (year = "") => {
    const orders = new Map();
    state.data.forEach((row) => {
      if (String(row.devise || "EUR").toUpperCase() !== "EUR") return;
      const rowYear = yearOf(row);
      if (year && rowYear !== Number(year)) return;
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
          id,
          number: row.numero_commande || id,
          date: row.date_commande || "",
          total,
          net,
          items: 0,
          shipping: row.frais_port_client_ttc === "" || row.frais_port_client_ttc === null || row.frais_port_client_ttc === undefined ? null : Number(row.frais_port_client_ttc) || 0,
          boxtal: row.cout_expedition_boxtal_ttc === "" || row.cout_expedition_boxtal_ttc === null || row.cout_expedition_boxtal_ttc === undefined ? null : Number(row.cout_expedition_boxtal_ttc) || 0,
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
    const currentYear = new Date().getFullYear();
    if (!years.includes(currentYear)) years.unshift(currentYear);
    const chosenYear = years.includes(Number(els.year.value)) ? Number(els.year.value) : currentYear;
    els.year.innerHTML = years.map((year) => '<option value="' + year + '"' +
      (year === chosenYear ? " selected" : "") + ">" + year + "</option>").join("");
    const orders = getPaidOrders(chosenYear);
    const total = orders.reduce((sum, order) => sum + order.net, 0);
    const shippingRows = orders.filter((order) => order.shipping !== null);
    const boxtalRows = orders.filter((order) => order.boxtal !== null);
    els.revenue.textContent = currency(total);
    els.orders.textContent = String(orders.length);
    els.items.textContent = String(orders.reduce((sum, order) => sum + order.items, 0));
    els.shipping.textContent = shippingRows.length
      ? currency(shippingRows.reduce((sum, order) => sum + order.shipping, 0))
      : "—";
    els.boxtal.textContent = boxtalRows.length
      ? currency(boxtalRows.reduce((sum, order) => sum + order.boxtal, 0))
      : "—";
    const visibleOrders = orders.slice(0, 100);
    els.table.innerHTML = visibleOrders.length
      ? '<table><thead><tr><th>Date / commande</th><th>Client / livraison</th><th>Articles</th><th>Payé net remboursements</th><th>Port client</th><th>Boxtal</th><th>Total commande</th></tr></thead><tbody>' +
        visibleOrders.map((order) => '<tr><td>' +
          escapeHtml(order.date ? new Intl.DateTimeFormat("fr-FR").format(new Date(order.date)) : "—") +
          '<br>' + escapeHtml(order.number) + '</td><td>' +
          escapeHtml(order.customer || "—") + '<br>' + escapeHtml(order.address || "Adresse non renseignée") +
          '</td><td>' + escapeHtml(order.items || "—") + '</td><td>' +
          escapeHtml(currency(order.net)) + (order.paymentMethod ? '<br>' + escapeHtml(order.paymentMethod) : "") +
          '</td><td>' + escapeHtml(order.shipping === null ? "—" : currency(order.shipping)) +
          '</td><td>' + escapeHtml(order.boxtal === null ? "—" : currency(order.boxtal)) +
          '</td><td>' + escapeHtml(currency(order.total)) + "</td></tr>").join("") +
        "</tbody></table>"
      : '<p class="websiteSalesEmpty">Aucune commande avec règlement net sur cette période.</p>';
  };

  const importRows = async () => {
    const rows = state.mappedRows;
    if (!rows.length) return;
    els.import.disabled = true;
    els.setup.hidden = true;
    try {
      setNotice("Préparation de l’onglet de données…");
      await ensureSheet();
      let saved = 0;
      for (let start = 0; start < rows.length; start += BATCH_SIZE) {
        const chunk = rows.slice(start, start + BATCH_SIZE).map((row) => {
          const clean = { ...row };
          delete clean._year;
          delete clean._paid;
          return {
            tableKey: TABLE_KEY,
            keyField: "vente_site_id",
            row: clean
          };
        });
        const result = await window.LugdurumAPI.postImmediate("batchUpsert", { operations: chunk });
        if (result?.ok === false || result?.error) throw new Error(result.error || "L’API a refusé un lot.");
        saved += chunk.length;
        setNotice("Import en cours : " + saved + " / " + rows.length + " lignes…");
      }
      await loadData();
      els.mapping.hidden = true;
      els.file.value = "";
      state.csvRows = [];
      state.headers = [];
      state.mappedRows = [];
      setNotice(saved + " lignes importées. Les imports futurs de ce même CSV mettront à jour les mêmes lignes.", "isSuccess");
    } catch (error) {
      setNotice("Import interrompu : " + String(error?.message || error) + ". Les lots déjà écrits restent enregistrés ; relancer le même CSV est sans doublon.", "isError");
      els.import.disabled = false;
    }
  };

  els.mappingGrid.addEventListener("change", renderPreview);

  els.file.addEventListener("change", async () => {
    const file = els.file.files?.[0];
    if (!file) return;
    try {
      state.fileName = file.name;
      const parsed = parseCsv(await file.text());
      state.headers = parsed.headers;
      state.csvRows = parsed.rows;
      renderMappings();
      setNotice("CSV lu. Vérifie les colonnes proposées avant d’importer.");
    } catch (error) {
      els.mapping.hidden = true;
      setNotice("Lecture du CSV impossible : " + String(error?.message || error), "isError");
    }
  });
  els.year.addEventListener("change", renderData);
  els.setup.addEventListener("click", setupSheet);
  els.import.addEventListener("click", importRows);

  loadData().then(() => setNotice("Historique chargé.")).catch((error) => {
    els.setup.hidden = false;
    els.table.innerHTML = '<p class="websiteSalesEmpty">L’historique n’est pas encore accessible.</p>';
    setNotice("Lecture impossible : " + String(error?.message || error) + ". Si l’onglet n’existe pas, utilise « Configurer l’onglet de données » après mise à jour de l’API.", "isError");
  });
})();
