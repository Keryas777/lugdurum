const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { readProductStats, readProductStatsDetails } = require('../worker/product-stats.mjs');

function fixture({ withWix = true } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE catalogue (sku_id TEXT PRIMARY KEY, parfum_code TEXT, parfum_nom TEXT, format_cl TEXT);
    CREATE TABLE missions_vente (mission_id TEXT PRIMARY KEY, nom TEXT);
    CREATE TABLE journees_vente (journee_id TEXT PRIMARY KEY, mission_id TEXT, date TEXT);
    CREATE TABLE transactions (
      transaction_id TEXT PRIMARY KEY, date_heure TEXT, created_at TEXT, mission_id TEXT, journee_id TEXT,
      total_catalogue_ttc TEXT, total_encaisse_ttc TEXT, statut TEXT, paiement_statut TEXT, mode_paiement TEXT,
      montant_esp TEXT, montant_cb TEXT, montant_chq TEXT, detail_ticket TEXT, _source_values_json TEXT
    );
    CREATE TABLE ventes_lignes (
      ligne_id TEXT PRIMARY KEY, transaction_id TEXT, mission_id TEXT, journee_id TEXT, sku_id TEXT,
      quantite TEXT, prix_unitaire_ttc TEXT, total_catalogue_ligne_ttc TEXT, parfum_code TEXT, parfum_nom TEXT,
      format_cl TEXT, statut TEXT
    );
    CREATE TABLE commandes_pro (
      commande_id TEXT PRIMARY KEY, date_commande TEXT, date_livraison_prevue TEXT, created_at TEXT,
      statut TEXT, paiement_statut TEXT
    );
    CREATE TABLE commandes_pro_lignes (
      commande_ligne_id TEXT PRIMARY KEY, commande_id TEXT, sku_id TEXT, quantite TEXT,
      prix_unitaire_ttc TEXT, total_ligne_ttc TEXT, statut TEXT
    );
    INSERT INTO catalogue VALUES ('VAN_20','VAN','Vanille bleue','20'), ('CIT_20','CIT','Citron','20'), ('VAN_50','VAN','Vanille bleue','50');
    INSERT INTO missions_vente VALUES ('EVT-1','Marché synthétique');
    INSERT INTO journees_vente VALUES ('DAY-1','EVT-1','2026-01-02');
    INSERT INTO transactions (transaction_id,date_heure,created_at,mission_id,journee_id,total_catalogue_ttc,total_encaisse_ttc,statut,paiement_statut,mode_paiement,montant_esp,montant_cb,montant_chq,detail_ticket) VALUES
      ('TX-1','2026-01-02T10:00:00Z','2026-01-02T10:00:00Z','EVT-1','DAY-1','12.50','12.50','validee','paye','CB','0','12.50','0',''),
      ('TX-2','2026-01-02T11:00:00Z','2026-01-02T11:00:00Z','EVT-1','DAY-1','30','30','validee','paye','CB','0','30','0','[{"type":"box","quantite":1,"prix_ttc":30,"composition":[{"sku_id":"VAN_20","quantite":1},{"sku_id":"CIT_20","quantite":1}]}]'),
      ('TX-CANCEL','2026-01-02T12:00:00Z','2026-01-02T12:00:00Z','EVT-1','DAY-1','99','99','annulee','paye','CB','0','99','0','');
    INSERT INTO ventes_lignes VALUES
      ('LINE-1','TX-1','EVT-1','DAY-1','VAN_20','2','6.25','12.50','VAN','Vanille bleue','20','validee'),
      ('LINE-CANCEL','TX-CANCEL','EVT-1','DAY-1','VAN_20','9','11','99','VAN','Vanille bleue','20','validee');
    INSERT INTO commandes_pro VALUES
      ('PRO-1','2026-03-01','2026-03-10','2026-03-01','livree','paye'),
      ('PRO-CANCEL','2026-03-02','2026-03-11','2026-03-02','annulee','paye');
    INSERT INTO commandes_pro_lignes VALUES
      ('PRO-LINE-1','PRO-1','VAN_20','3','15','45','validee'),
      ('PRO-LINE-CANCEL','PRO-CANCEL','VAN_20','7','15','105','validee');
  `);
  if (withWix) sqlite.exec(`
    CREATE TABLE wix_orders (
      wix_order_id TEXT PRIMARY KEY, created_at TEXT, order_status TEXT, payment_status TEXT,
      currency TEXT, paid_cents INTEGER, refunded_cents INTEGER
    );
    CREATE TABLE wix_order_lines (
      line_id TEXT PRIMARY KEY, wix_order_id TEXT, sku_id TEXT, sku TEXT, product_name TEXT,
      quantity REAL, line_total_cents INTEGER, mapping_status TEXT
    );
    INSERT INTO wix_orders VALUES
      ('WIX-1','2026-04-02T10:00:00Z','completed','paid','EUR',1200,0),
      ('WIX-REFUNDED','2026-04-03T10:00:00Z','completed','refunded','EUR',1200,1200),
      ('WIX-CANCEL','2026-04-04T10:00:00Z','cancelled','paid','EUR',1200,0);
    INSERT INTO wix_order_lines VALUES
      ('WIX-LINE-1','WIX-1','VAN_20','VAN_20','Vanille bleue',1,1200,'mapped'),
      ('WIX-LINE-R','WIX-REFUNDED','VAN_20','VAN_20','Vanille bleue',1,1200,'mapped'),
      ('WIX-LINE-C','WIX-CANCEL','VAN_20','VAN_20','Vanille bleue',1,1200,'mapped');
  `);

  const env = { DB: {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return { bind(...bindings) {
        return {
          first: async () => {
            try { return statement.get(...bindings); }
            catch (error) { env.lastError = error.message; throw error; }
          },
          all: async () => {
            try { return { results: statement.all(...bindings) }; }
            catch (error) { env.lastError = error.message; throw error; }
          }
        };
      },
      first: async () => {
        try { return statement.get(); }
        catch (error) { env.lastError = error.message; throw error; }
      } };
    }
  } };
  return { sqlite, env };
}

const admin = { role: 'admin' };

test('product statistics aggregate markets, legacy box tickets, cavistes, and Wix in D1', async () => {
  const { sqlite, env } = fixture();
  const response = await readProductStats(new URL('https://worker/api/v3/product-stats?year=2026'), env, admin);
  const body = await response.json();
  assert.equal(response.status, 200, env.lastError);
  assert.equal(body.source, 'd1_aggregate');
  assert.equal(body.wix_available, true);
  assert.deepEqual(body.years, ['2026']);
  assert.deepEqual(body.summary, {
    quantite: 8,
    ca_cents: 9950,
    reference_count: 2,
    products_truncated: false,
    formats: [
      { format_cl: '20', quantite: 8, ca_cents: 9950, reference_count: 2 }
    ]
  });
  assert.equal(body.products.find((row) => row.sku_id === 'VAN_20').quantite, 7);
  assert.equal(body.products.find((row) => row.sku_id === 'VAN_20').ca_cents, 8450);
  assert.equal(body.products.find((row) => row.sku_id === 'CIT_20').ca_cents, 1500);
  sqlite.close();
});

test('product detail groups event, caviste, and internet by business date with amount and pagination', async () => {
  const { sqlite, env } = fixture();
  const response = await readProductStatsDetails(
    new URL('https://worker/api/v3/product-stats/details?sku=VAN_20&sku_format=20&year=2026&limit=1'), env, admin
  );
  const body = await response.json();
  assert.equal(response.status, 200, env.lastError);
  assert.deepEqual(body.summary, { groupes: 3, quantite: 7, ca_cents: 8450 });
  assert.equal(body.rows.length, 1);
  assert.equal(body.rows[0].channel, 'WIX');
  assert.equal(body.rows[0].date, '2026-04-02');
  assert.equal(body.rows[0].ca_cents, 1200);
  assert.deepEqual(body.page, { limit: 1, offset: 0, has_more: true, next_offset: 1 });
  const allRows = await readProductStatsDetails(
    new URL('https://worker/api/v3/product-stats/details?sku=VAN_20&sku_format=20&year=2026'), env, admin
  );
  const details = await allRows.json();
  const market = details.rows.find((row) => row.channel === 'MARCHES');
  assert.equal(market.event_id, 'EVT-1');
  assert.equal(market.event_name, 'Marché synthétique');
  assert.equal(market.quantite, 3);
  assert.equal(market.ca_cents, 2750);
  assert.equal(details.rows.find((row) => row.channel === 'CAVISTES').quantite, 3);
  assert.equal(JSON.stringify(body).includes('customer_'), false);
  sqlite.close();
});

test('date, channel, and format filters are applied by SQL and Wix tables remain optional before migration 0009', async () => {
  const { sqlite, env } = fixture({ withWix: false });
  const response = await readProductStats(new URL('https://worker/api/v3/product-stats?from=2026-01-01&to=2026-01-31&channel=MARCHES&format=20'), env, admin);
  const body = await response.json();
  assert.equal(response.status, 200, env.lastError);
  assert.equal(body.wix_available, false);
  assert.equal(body.summary.quantite, 4);
  assert.equal(body.summary.ca_cents, 4250);
  assert.equal(body.products.some((row) => row.sku_id === 'VAN_50'), false);
  const literalSearch = await readProductStats(new URL('https://worker/api/v3/product-stats?year=2026&search=VANX20'), env, admin);
  const literalBody = await literalSearch.json();
  assert.equal(literalSearch.status, 200, env.lastError);
  assert.equal(literalBody.summary.reference_count, 0, 'les caractères SQL LIKE sont traités littéralement');
  sqlite.close();
});

test('product statistics are admin-only and reject conflicting or invalid filters', async () => {
  const { sqlite, env } = fixture();
  const forbidden = await readProductStats(new URL('https://worker/api/v3/product-stats'), env, { role: 'vendeur' });
  assert.equal(forbidden.status, 403);
  const badDate = await readProductStats(new URL('https://worker/api/v3/product-stats?from=2026-02-31'), env, admin);
  assert.equal(badDate.status, 400);
  const conflict = await readProductStats(new URL('https://worker/api/v3/product-stats?year=2026&from=2026-01-01'), env, admin);
  assert.equal(conflict.status, 400);
  const badSku = await readProductStatsDetails(new URL('https://worker/api/v3/product-stats/details?sku=VAN_20'), env, admin);
  assert.equal(badSku.status, 400);
  sqlite.close();
});
