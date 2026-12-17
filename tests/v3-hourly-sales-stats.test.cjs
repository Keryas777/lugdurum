const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { readHourlySalesStats } = require('../worker/hourly-sales-stats.mjs');

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE transactions (
      transaction_id TEXT PRIMARY KEY, date_heure TEXT, journee_id TEXT, source TEXT, payment_provider TEXT,
      total_catalogue_ttc TEXT, total_encaisse_ttc TEXT, statut TEXT, paiement_statut TEXT,
      mode_paiement TEXT, montant_esp TEXT, montant_cb TEXT, montant_chq TEXT, _source_values_json TEXT
    );
    CREATE TABLE journees_vente (journee_id TEXT PRIMARY KEY, mission_id TEXT, date TEXT, source TEXT);
    CREATE TABLE missions_vente (mission_id TEXT PRIMARY KEY, type_evenement TEXT, type_evenement_label TEXT);
    INSERT INTO missions_vente VALUES ('EVT-W','MARCHE','Marché');
    INSERT INTO missions_vente VALUES ('EVT-S','SALON','Salon');
    INSERT INTO journees_vente (journee_id, mission_id, date) VALUES ('DAY-W','EVT-W','2026-01-02');
    INSERT INTO journees_vente (journee_id, mission_id, date) VALUES ('DAY-S','EVT-S','2026-07-12');
    INSERT INTO journees_vente (journee_id, mission_id, date, source) VALUES ('DAY-HIST','EVT-W','2026-01-02','HISTORIQUE');
    INSERT INTO journees_vente (journee_id, mission_id, date) VALUES ('DAY_HIST','EVT-W','2026-01-02');
    INSERT INTO transactions (transaction_id,date_heure,journee_id,source,total_catalogue_ttc,total_encaisse_ttc,statut,paiement_statut,mode_paiement,montant_esp,montant_cb,montant_chq) VALUES
      ('TX-W','2026-01-02T10:00:00Z','DAY-W','V2','12.50','12.50','validee','paye','CB','0','12.50','0'),
      ('TX-W-OFFSET','2026-01-02T10:30:00+0100','DAY-W','V2','5.00','5.00','validee','paye','ESP','5.00','0','0'),
      ('TX-S','2026-07-12T10:00:00+00:00','DAY-S','V2','20.00','20.00','validee','paye','CB','0','20.00','0'),
      ('TX-NO-TZ','2026-01-02T12:00:00','DAY-W','V2','9.00','9.00','validee','paye','CB','0','9.00','0'),
      ('TX-HIST','2026-01-02T12:00:00Z','DAY-W','HISTORIQUE','9.00','9.00','validee','paye','CB','0','9.00','0'),
      ('TX-MIX-PARTIAL','2026-01-02T12:00:00Z','DAY-W','V2','10.00','10.00','validee','paye','MIXTE','5.00','0','0'),
      ('TX-BAD-AMOUNT','2026-01-02T13:00:00Z','DAY-W','V2','oops','oops','validee','paye','CB','0','0','0'),
      ('TX-UNPAID','2026-01-02T14:00:00Z','DAY-W','V2','8.00','8.00','en_attente','en_attente','ESP','8.00','0','0'),
      ('TX-STATUS-ONLY','2026-01-02T14:30:00Z','DAY-W','V2','7.00','7.00','validee','','CB','0','7.00','0'),
      ('TX-PAYMENT-ONLY','2026-01-02T14:45:00Z','DAY-W','V2','4.00','4.00','','paye','CB','0','4.00','0'),
      ('TX-CLOSED-ALIAS','2026-01-02T14:50:00Z','DAY-W','V2','11.00','11.00','cloturee','paye','CB','0','11.00','0'),
      ('TXHISTX','2026-01-02T14:55:00Z','DAY-W','V2','1.25','1.25','validee','paye','CB','0','1.25','0'),
      ('TX_HIST_ARCHIVE','2026-01-02T15:00:00Z','DAY-W','V2','3.00','3.00','validee','paye','CB','0','3.00','0'),
      ('TX-WRONG-DAY','2026-01-03T10:00:00Z','DAY-W','V2','7.00','7.00','validee','paye','CB','0','7.00','0');
    INSERT INTO transactions (transaction_id,date_heure,journee_id,source,total_catalogue_ttc,total_encaisse_ttc,statut,paiement_statut,mode_paiement,montant_esp,montant_cb,montant_chq) VALUES
      ('TX-CATALOGUE-ONLY','2026-01-02T15:00:00Z','DAY-W','V2','6.00','','validee','paye','CB','0','0','0'),
      ('TX-DAY-HIST','2026-01-02T16:00:00Z','DAY-HIST','V2','9.00','9.00','validee','paye','CB','0','9.00','0'),
      ('TX-DAY-ID-HIST','2026-01-02T16:30:00Z','DAY_HIST','V2','2.00','2.00','validee','paye','CB','0','2.00','0');
    INSERT INTO transactions (transaction_id,date_heure,journee_id,source,payment_provider,total_catalogue_ttc,total_encaisse_ttc,statut,paiement_statut,mode_paiement,montant_esp,montant_cb,montant_chq)
      VALUES ('TX-PROVIDER-HIST','2026-01-02T15:30:00Z','DAY-W','V2','HISTORIQUE','8.00','8.00','validee','paye','CB','0','8.00','0');
  `);
  const env = { DB: {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        bind(...bindings) {
          return {
            all: async () => ({ results: statement.all(...bindings) }),
            first: async () => statement.get(...bindings)
          };
        },
        all: async () => ({ results: statement.all() }),
        first: async () => statement.get()
      };
    }
  } };
  return { sqlite, env };
}

const admin = { user_id: 'ADMIN', role: 'admin' };

test('les stats horaires agrègent dans D1 et appliquent heure de Paris, DST, filtres et exclusions', async () => {
  const { sqlite, env } = fixture();
  const response = await readHourlySalesStats(new URL('https://worker/api/v3/hourly-sales-stats'), env, admin);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.source, 'd1_aggregate');
  assert.equal(body.bins.length, 24);
  assert.deepEqual(body.bins[10], { hour: 10, cents: 500, count: 1 });
  assert.deepEqual(body.bins[15], { hour: 15, cents: 125, count: 1 });
  assert.deepEqual(body.bins[11], { hour: 11, cents: 1250, count: 1 });
  assert.deepEqual(body.bins[12], { hour: 12, cents: 2000, count: 1 });
  assert.equal(body.summary.count, 4);
  assert.equal(body.summary.cents, 3875);
  assert.equal(body.summary.excluded, 9);
  assert.deepEqual(body.types, [
    { type_evenement: 'MARCHE', label: 'Marché' },
    { type_evenement: 'SALON', label: 'Salon' }
  ]);
  const filtered = await readHourlySalesStats(
    new URL('https://worker/api/v3/hourly-sales-stats?from=2026-07-01&to=2026-07-31&type=SALON'),
    env, admin
  );
  const filteredBody = await filtered.json();
  assert.equal(filteredBody.summary.count, 1);
  assert.equal(filteredBody.summary.cents, 2000);
  assert.equal(filteredBody.summary.excluded, 0);
  sqlite.close();
});

test('la route reste admin-only et valide ses paramètres avant la requête', async () => {
  const { sqlite, env } = fixture();
  assert.equal((await readHourlySalesStats(new URL('https://worker/api/v3/hourly-sales-stats'), env, { role: 'vendeur' })).status, 403);
  assert.equal((await readHourlySalesStats(new URL('https://worker/api/v3/hourly-sales-stats?from=2026-02-31'), env, admin)).status, 400);
  assert.equal((await readHourlySalesStats(new URL('https://worker/api/v3/hourly-sales-stats?from=2026-02-02&to=2026-02-01'), env, admin)).status, 400);
  assert.equal((await readHourlySalesStats(new URL('https://worker/api/v3/hourly-sales-stats?type=MARCHE%3BDELETE'), env, admin)).status, 400);
  sqlite.close();
});

test('la route ne bascule pas sur un calcul local si D1 est indisponible', async () => {
  const response = await readHourlySalesStats(
    new URL('https://worker/api/v3/hourly-sales-stats'), { DB: null }, admin
  );
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, error: 'd1_binding_missing' });
});

test('les stats horaires conservent le montant encaissé sous son ancien intitulé', async () => {
  const { sqlite, env } = fixture();
  sqlite.prepare('UPDATE transactions SET total_encaisse_ttc=NULL, total_catalogue_ttc=NULL, _source_values_json=? WHERE transaction_id=?')
    .run(JSON.stringify({ headers: ['total_encaisse'], values: ['12,50'] }), 'TX-W');
  const response = await readHourlySalesStats(new URL('https://worker/api/v3/hourly-sales-stats'), env, admin);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.bins[11], { hour: 11, cents: 1250, count: 1 });
  assert.equal(body.summary.cents, 3875);
  sqlite.close();
});
