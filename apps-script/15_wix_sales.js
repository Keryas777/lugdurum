/*
  Préparation de l’onglet dédié aux commandes du site Wix.
  Les données importées ne contiennent aucune donnée personnelle client.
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
  "ligne_externe_id",
  "sku",
  "produit",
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

  const headers = sheet
    .getRange(1, 1, 1, lastColumn)
    .getDisplayValues()[0]
    .map((value) => String(value || "").trim());
  const missing = WIX_SALES_HEADERS_.filter((header) => !headers.includes(header));

  if (missing.length) {
    throw new Error(
      `L’onglet ${sheetName} existe avec une structure incompatible. Colonnes manquantes : ${missing.join(", ")}.`
    );
  }

  return {
    ok: true,
    created,
    sheet_name: sheetName,
    headers,
    rows_count: Math.max(0, lastRow - 1)
  };
}
