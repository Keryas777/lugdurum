const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const inventoryPath = path.join(root, 'docs/architecture/lugdurum-v3-sheets-inventory.md');
const outputPath = path.join(root, 'db/migrations/0001_v3_schema.sql');
const workerSchemaPath = path.join(root, 'worker/source-schema.generated.mjs');

const primaryKeys = Object.freeze({
  utilisateurs: 'user_id',
  catalogue: 'sku_id',
  offres_vente: 'offre_id',
  inscriptions_evenements: 'inscription_id',
  missions_vente: 'mission_id',
  journees_vente: 'journee_id',
  missions_stock: 'mission_id',
  mouvements_stock: 'mouvement_stock_id',
  transactions: 'transaction_id',
  ventes_lignes: 'ligne_id',
  frais: 'frais_id',
  clotures_journees: 'salon_id',
  clients: 'client_id',
  commandes_pro: 'commande_id',
  commandes_pro_lignes: 'commande_ligne_id',
  documents: 'document_id',
  recettes: 'recette_id',
  recettes_ingredients: 'recette_ingredient_id',
  ingredients: 'ingredient_id',
  cuvees: 'cuvee_id',
  cuvees_ingredients_reels: 'cuvee_ingredient_id',
  matieres_premieres: 'matiere_id',
  matieres_lots: 'lot_id',
  cuvees_matieres_consommees: 'conso_id',
  mouvements_matieres: 'mouvement_matiere_id'
});

const specialSourceSheets = Object.freeze({
  ventes_site_wix: Object.freeze({
    keyField: 'vente_site_id',
    canonicalTables: Object.freeze(['wix_orders', 'wix_order_lines'])
  })
});

const indexes = Object.freeze({
  catalogue: ['parfum_code'],
  offres_vente: ['type_offre', 'actif'],
  inscriptions_evenements: ['statut', 'date_debut', 'responsable_user_id'],
  missions_vente: ['inscription_id', 'statut', 'date_debut', 'responsable_user_id'],
  missions_stock: ['statut', 'date_debut', 'responsable_user_id'],
  journees_vente: ['mission_id', 'stock_mission_id', 'date', 'statut'],
  mouvements_stock: ['mission_id', 'stock_mission_id', 'journee_id', 'transaction_id', 'ligne_id', 'sku_id', 'date_heure', 'type_mouvement'],
  transactions: ['mission_id', 'stock_mission_id', 'journee_id', 'user_id', 'date_heure', 'sumup_foreign_tx_id', 'paiement_statut'],
  ventes_lignes: ['transaction_id', 'mission_id', 'stock_mission_id', 'journee_id', 'sku_id', 'offre_id'],
  frais: ['mission_id', 'stock_mission_id', 'journee_id', 'date', 'user_id'],
  clotures_journees: ['cloture_id', 'mission_id', 'stock_mission_id', 'journee_id', 'date'],
  clients: ['type_client', 'statut'],
  commandes_pro: ['client_id', 'statut', 'date_commande'],
  commandes_pro_lignes: ['commande_id', 'sku_id'],
  documents: ['client_id', 'commande_id', 'statut', 'date_document'],
  recettes: ['parfum_code', 'statut'],
  recettes_ingredients: ['recette_id', 'ingredient_id'],
  ingredients: ['categorie', 'actif'],
  cuvees: ['recette_id', 'statut', 'date_lancement'],
  cuvees_ingredients_reels: ['cuvee_id', 'ingredient_id'],
  matieres_premieres: ['categorie', 'actif'],
  matieres_lots: ['matiere_id', 'statut', 'date_achat'],
  cuvees_matieres_consommees: ['cuvee_id', 'lot_id', 'matiere_id'],
  mouvements_matieres: ['lot_id', 'matiere_id', 'source_id', 'created_at']
});

const moneyFields = Object.freeze({
  offres_vente: ['prix_ttc', 'prix_ht', 'supplement_unitaire_ttc'],
  transactions: ['total_catalogue_ttc', 'total_catalogue_ht', 'total_tva', 'total_encaisse_ttc', 'remise_totale', 'montant_esp', 'montant_cb', 'montant_chq'],
  ventes_lignes: ['prix_unitaire_ttc', 'prix_unitaire_ht', 'montant_tva_ligne', 'total_catalogue_ligne_ttc', 'total_catalogue_ligne_ht', 'marge_brute_ligne'],
  frais: ['montant_ttc', 'montant_ht', 'montant_tva'],
  clotures_journees: ['especes_comptees', 'cb_sumup', 'autre_paiement', 'total_reel', 'total_tickets_calcule', 'ecart', 'ca_total_ttc', 'total_frais_ttc'],
  commandes_pro: ['montant_total_ttc', 'montant_total_ht', 'montant_tva'],
  commandes_pro_lignes: ['prix_unitaire_ttc', 'prix_unitaire_ht', 'total_ligne_ttc', 'total_ligne_ht'],
  documents: ['montant_ttc', 'montant_ht', 'montant_tva']
});

function quote(identifier) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) throw new Error(`Identifiant SQL invalide : ${identifier}`);
  return `"${identifier}"`;
}

function sqlText(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function parseInventory(markdown) {
  const tables = [];
  const specialSources = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (!/^\|\s*`[a-z0-9_]+`\s*\|/.test(line)) continue;
    const cells = line.split('|');
    const name = cells[1].match(/`([^`]+)`/)?.[1];
    const headers = [...(cells[4] || '').matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    if (!name || !headers.length) throw new Error('Ligne d’inventaire non reconnue : ' + line);
    const occurrences = new Map();
    const columns = headers.map((header, ordinal) => {
      const count = (occurrences.get(header) || 0) + 1;
      occurrences.set(header, count);
      return { header, target: count === 1 ? header : header + '_' + count, ordinal };
    });
    if (Object.prototype.hasOwnProperty.call(specialSourceSheets, name)) {
      const definition = specialSourceSheets[name];
      if (!columns.some((column) => column.header === definition.keyField)) {
        throw new Error('Clé ' + definition.keyField + ' absente de la source spécialisée ' + name + '.');
      }
      specialSources.push({
        name,
        keyField: definition.keyField,
        columns,
        canonicalTables: [...definition.canonicalTables]
      });
      continue;
    }
    const keyField = primaryKeys[name] || null;
    if (keyField && !columns.some((column) => column.header === keyField)) {
      throw new Error('Clé ' + keyField + ' absente de l’inventaire ' + name + '.');
    }
    tables.push({ name, columns, keyField });
  }
  const expectedSpecial = Object.keys(specialSourceSheets).length;
  if (tables.length !== 27 || specialSources.length !== expectedSpecial) {
    throw new Error('27 tables sources génériques et ' + expectedSpecial + ' source(s) spécialisée(s) attendues; ' + tables.length + ' et ' + specialSources.length + ' trouvées.');
  }
  tables.specialSources = specialSources;
  return tables;
}
function buildMigration(tables) {
  const statements = [
    '-- Généré par npm run generate:v3:schema à partir des en-têtes lus dans le classeur production.',
    '-- Valeurs historiques conservées dans leur forme brute ; aucune clé étrangère n’est activée avant la réconciliation.',
    'CREATE TABLE IF NOT EXISTS schema_versions (version TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL, checksum TEXT NOT NULL);',
    "INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum) VALUES ('0001', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0001');",
    'CREATE TABLE IF NOT EXISTS source_column_map (sheet_name TEXT NOT NULL, ordinal INTEGER NOT NULL, source_header TEXT NOT NULL, target_column TEXT NOT NULL, PRIMARY KEY (sheet_name, ordinal));',
    'CREATE TABLE IF NOT EXISTS sync_operations (operation_id TEXT PRIMARY KEY NOT NULL, operation_type TEXT NOT NULL, user_id TEXT NOT NULL, payload_json TEXT NOT NULL CHECK (json_valid(payload_json)), payload_fingerprint TEXT NOT NULL, status TEXT NOT NULL, result_json TEXT CHECK (result_json IS NULL OR json_valid(result_json)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, server_cursor INTEGER);',
    'CREATE INDEX IF NOT EXISTS idx_sync_operations_status_created ON sync_operations(status, created_at);',
    'CREATE TABLE IF NOT EXISTS change_log (cursor INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL, record_id TEXT NOT NULL, change_type TEXT NOT NULL, revision INTEGER NOT NULL, changed_at TEXT NOT NULL, operation_id TEXT);',
    'CREATE INDEX IF NOT EXISTS idx_change_log_entity_cursor ON change_log(entity_type, cursor);',
    'CREATE INDEX IF NOT EXISTS idx_change_log_operation ON change_log(operation_id);',
    'CREATE TABLE IF NOT EXISTS import_runs (import_id TEXT PRIMARY KEY NOT NULL, source_name TEXT NOT NULL, source_revision TEXT, status TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT, report_json TEXT CHECK (report_json IS NULL OR json_valid(report_json)));',
    'CREATE TABLE IF NOT EXISTS import_failures (import_id TEXT NOT NULL, source_table TEXT NOT NULL, source_row_number INTEGER NOT NULL, source_key TEXT, error_code TEXT NOT NULL, original_values_json TEXT NOT NULL CHECK (json_valid(original_values_json)), created_at TEXT NOT NULL, PRIMARY KEY (import_id, source_table, source_row_number));',
    'CREATE TABLE IF NOT EXISTS migration_conflicts (conflict_id TEXT PRIMARY KEY NOT NULL, source_table TEXT NOT NULL, source_key TEXT, conflict_type TEXT NOT NULL, details_json TEXT NOT NULL CHECK (json_valid(details_json)), state TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT);'
  ];

  for (const table of tables) {
    const columns = [];
    for (const column of table.columns) {
      const isPrimary = table.keyField === column.header;
      columns.push(`${quote(column.target)} TEXT${isPrimary ? ' PRIMARY KEY NOT NULL' : ''}`);
      statements.push(
        `INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES (${sqlText(table.name)}, ${column.ordinal}, ${sqlText(column.header)}, ${sqlText(column.target)});`
      );
    }
    if (!table.keyField) columns.unshift('"_source_record_key" TEXT PRIMARY KEY NOT NULL');
    columns.push('"_source_row_number" INTEGER NOT NULL');
    columns.push('"_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json"))');
    columns.push('"_source_import_id" TEXT NOT NULL');
    columns.push('"_revision" INTEGER NOT NULL DEFAULT 1');
    for (const field of moneyFields[table.name] || []) {
      columns.push(`${quote(`_${field}_centimes`)} INTEGER`);
    }
    statements.push(`CREATE TABLE IF NOT EXISTS ${quote(table.name)} (\n  ${columns.join(',\n  ')}\n);`);
    for (const field of indexes[table.name] || []) {
      if (!table.columns.some((column) => column.header === field)) continue;
      const indexName = `idx_${table.name}_${field}`;
      statements.push(`CREATE INDEX IF NOT EXISTS ${quote(indexName)} ON ${quote(table.name)}(${quote(field)});`);
    }
  }

  statements.push('CREATE INDEX IF NOT EXISTS idx_ventes_lignes_transaction ON ventes_lignes(transaction_id);');
  statements.push('CREATE INDEX IF NOT EXISTS idx_mouvements_stock_sumup_ref ON mouvements_stock(transaction_id, ligne_id);');
  return `${statements.join('\n\n')}\n`;
}

function buildWorkerSchema(tables) {
  const sourceTables = Object.fromEntries(tables.map((table) => [table.name, {
    keyField: table.keyField,
    columns: table.columns.map((column) => column.target)
  }]));
  const specialSources = tables.specialSources || [];
  return [
    '// Généré par npm run generate:v3:schema à partir de l’inventaire réel des onglets.',
    `export const SOURCE_TABLES = Object.freeze(${JSON.stringify(sourceTables, null, 2)});`,
    `export const SPECIAL_SOURCE_SHEETS = Object.freeze(${JSON.stringify(specialSources, null, 2)});`,
    `export const MONEY_FIELDS = Object.freeze(${JSON.stringify(moneyFields, null, 2)});`,
    ''
  ].join('\n');
}
if (require.main === module) {
  const inventory = fs.readFileSync(inventoryPath, 'utf8');
  const tables = parseInventory(inventory);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const sql = buildMigration(tables);
  fs.writeFileSync(outputPath, sql);
  fs.writeFileSync(workerSchemaPath, buildWorkerSchema(tables));
  process.stdout.write(`Migration générée : ${path.relative(root, outputPath)} (${tables.length} tables métier, ${tables.reduce((sum, table) => sum + table.columns.length, 0)} colonnes sources).\n`);
}

module.exports = { parseInventory, primaryKeys, buildWorkerSchema };
