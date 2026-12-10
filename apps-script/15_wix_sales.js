/*
  Préparation de l’onglet dédié aux commandes du site Wix.
  Les données importées incluent les coordonnées de livraison du client
  (nom, prénom et adresse) lorsqu’elles sont présentes dans le CSV.
*/

const WIX_SALES_HEADERS_ = [
  "vente_site_id",
  "commande_wix_id",
  "numero_commande",
  "date_commande",
  "statut_commande",
  "statut_paiement",
  "devise",
  "montant_total_ttc",
  "montant_produits_ttc",
  "frais_port_client_ttc",
  "cout_expedition_boxtal_ttc",
  "remise_ttc",
  "montant_tva_ttc",
  "montant_regle_ttc",
  "montant_rembourse_ttc",
  "mode_reglement",
  "client_prenom",
  "client_nom",
  "adresse_livraison_ligne1",
  "adresse_livraison_ligne2",
  "code_postal_livraison",
  "ville_livraison",
  "pays_livraison",
  "ligne_externe_id",
  "sku",
  "sku_wix",
  "produit",
  "options_produit_wix",
  "quantite",
  "montant_ligne_ttc",
  "source_import",
  "fichier_import",
  "imported_at"
];

function prepareWixSalesSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheetName =
    typeof SHEETS !== "undefined" && SHEETS.ventesSiteWix
      ? SHEETS.ventesSiteWix
      : "ventes_site_wix";

  let sheet = spreadsheet.getSheetByName(sheetName);
  let created = false;

  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
    created = true;
  }

  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();

  if (lastRow === 0 || lastColumn === 0) {
    sheet.getRange(1, 1, 1, WIX_SALES_HEADERS_.length)
      .setValues([WIX_SALES_HEADERS_]);
    sheet.setFrozenRows(1);
    return {
      ok: true,
      created,
      sheet_name: sheetName,
      headers: WIX_SALES_HEADERS_,
      rows_count: 0
    };
  }

  let headers = sheet
    .getRange(1, 1, 1, lastColumn)
    .getDisplayValues()[0]
    .map((value) => String(value || "").trim());

  if (!headers.includes("vente_site_id")) {
    throw new Error(
      `L’onglet ${sheetName} existe, mais sa colonne clé vente_site_id est absente.`
    );
  }

  const missing = WIX_SALES_HEADERS_.filter((header) => !headers.includes(header));
  if (missing.length) {
    sheet.getRange(1, lastColumn + 1, 1, missing.length).setValues([missing]);
    headers = headers.concat(missing);
  }

  return {
    ok: true,
    created,
    sheet_name: sheetName,
    headers,
    rows_count: Math.max(0, lastRow - 1)
  };
}
