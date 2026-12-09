const fs = require('node:fs');
const path = require('node:path');
const { parseInventory } = require('../../ops/generate-v3-schema.cjs');

const root = path.resolve(__dirname, '../..');
const tables = new Map(parseInventory(fs.readFileSync(path.join(root, 'docs/architecture/lugdurum-v3-sheets-inventory.md'), 'utf8'))
  .map((table) => [table.name, table]));

function exportTable(tableName, record) {
  const headers = tables.get(tableName).columns.map((column) => column.header);
  const records = Array.isArray(record) ? record : [record];
  return { headers, rows: records.map((item) => headers.map((header) => item[header] ?? null)) };
}

const fixture = {
  source_name: 'lugdurum-v3-synthetic',
  source_revision: 'fixture-2026-12-05-v1',
  tables: {
    utilisateurs: exportTable('utilisateurs', {
      user_id: 'TEST_USER_JEROME', nom: 'Vendeur synthétique', email: 'v3-fixture@example.invalid', role: 'vendeur', actif: true
    }),
    catalogue: exportTable('catalogue', {
      sku_id: 'TEST_SKU_OC_50', parfum_code: 'TEST_OC', parfum_nom: 'Orange cannelle — fixture', format_cl: 50,
      gamme_tarif: 'standard', vendable_seul: true, composable_coffret: true, cout_revient: '4.125', actif: true, ordre_affichage: 1
    }),
    missions_vente: exportTable('missions_vente', {
      mission_id: 'TEST_EVENT_20261205', nom: 'Évènement synthétique', date_debut: '2026-12-05', date_fin: '2026-12-05',
      lieu: 'Ville de test', ville: 'Test', statut: 'CONFIRME', responsable_user_id: 'TEST_USER_JEROME', source: 'fixture'
    }),
    missions_stock: exportTable('missions_stock', {
      mission_id: 'TEST_STOCK_20261205', nom: 'Stock partagé synthétique', date_debut: '2026-12-05', date_fin: '2026-12-05',
      statut: 'EN_COURS', stock_prepare: true, responsable_user_id: 'TEST_USER_JEROME', total_bouteilles_preparees: 20,
      total_50cl_prepare: 10, total_20cl_prepare: 10, source: 'fixture'
    }),
    journees_vente: exportTable('journees_vente', {
      journee_id: 'TEST_DAY_20261205', mission_id: 'TEST_EVENT_20261205', stock_mission_id: 'TEST_STOCK_20261205',
      date: '2026-12-05', statut: 'EN_COURS', source: 'fixture',
      vendeurs_autorises: JSON.stringify([{ user_id: 'TEST_USER_JEROME' }])
    }),
    transactions: exportTable('transactions', {
      transaction_id: 'TEST_TX_20261205_001', mission_id: 'TEST_EVENT_20261205', stock_mission_id: 'TEST_STOCK_20261205',
      journee_id: 'TEST_DAY_20261205', user_id: 'TEST_USER_JEROME', date_heure: '2026-12-05T10:00:00+01:00',
      total_catalogue_ttc: '18.00', total_encaisse_ttc: '18.00', mode_paiement: 'ESPECES', paiement_statut: 'CONFIRME', source: 'fixture'
    }),
    ventes_lignes: exportTable('ventes_lignes', {
      ligne_id: 'TEST_LINE_20261205_001', transaction_id: 'TEST_TX_20261205_001', mission_id: 'TEST_EVENT_20261205',
      stock_mission_id: 'TEST_STOCK_20261205', journee_id: 'TEST_DAY_20261205', sku_id: 'TEST_SKU_OC_50',
      parfum_code: 'TEST_OC', parfum_nom: 'Orange cannelle — fixture', format_cl: 50, quantite: 1,
      prix_unitaire_ttc: '18.00', total_catalogue_ligne_ttc: '18.00', source: 'fixture'
    }),
    mouvements_stock: exportTable('mouvements_stock', [
      {
        mouvement_stock_id: 'TEST_PREPARATION_20261205_001', mission_id: 'TEST_EVENT_20261205', stock_mission_id: 'TEST_STOCK_20261205',
        journee_id: 'TEST_DAY_20261205', sku_id: 'TEST_SKU_OC_50', parfum_code: 'TEST_OC', parfum_nom: 'Orange cannelle — fixture',
        format_cl: 50, date_heure: '2026-12-05T09:00:00+01:00', type_mouvement: 'PREPARATION', sens: 'ENTREE', quantite: 20,
        source: 'fixture', statut: 'valide'
      },
      {
        mouvement_stock_id: 'TEST_MOVE_20261205_001', mission_id: 'TEST_EVENT_20261205', stock_mission_id: 'TEST_STOCK_20261205',
        journee_id: 'TEST_DAY_20261205', transaction_id: 'TEST_TX_20261205_001', ligne_id: 'TEST_LINE_20261205_001',
        sku_id: 'TEST_SKU_OC_50', date_heure: '2026-12-05T10:00:00+01:00', type_mouvement: 'VENTE', sens: 'SORTIE', quantite: 1,
        source: 'fixture', statut: 'valide'
      }
    ])
  }
};

process.stdout.write(`${JSON.stringify(fixture)}\n`);
