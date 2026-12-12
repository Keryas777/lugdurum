const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { readWixSalesSummary, readWixSalesOrders, readWixProductDetails } = require('../worker/wix-sales.mjs');

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE catalogue (sku_id TEXT PRIMARY KEY, parfum_code TEXT, parfum_nom TEXT, format_cl TEXT);
    CREATE TABLE wix_orders (
      wix_order_id TEXT PRIMARY KEY, numero_commande TEXT, created_at TEXT, order_status TEXT, fulfillment_status TEXT,
      payment_status TEXT, currency TEXT, total_cents INTEGER, paid_cents INTEGER, refunded_cents INTEGER,
      customer_first_name TEXT, customer_last_name TEXT,
      customer_shipping_cents INTEGER, boxtal_shipping_cost_cents INTEGER,
      products_cents INTEGER NOT NULL DEFAULT 0, discount_cents INTEGER NOT NULL DEFAULT 0,
      tax_cents INTEGER NOT NULL DEFAULT 0, payment_method TEXT DEFAULT '',
      shipping_address_line1 TEXT DEFAULT '', shipping_address_line2 TEXT DEFAULT '',
      shipping_postal_code TEXT DEFAULT '', shipping_city TEXT DEFAULT '', shipping_country TEXT DEFAULT ''
    );
    CREATE TABLE wix_order_lines (
      line_key TEXT NOT NULL, wix_order_id TEXT NOT NULL, sku_id TEXT, sku TEXT, product_name TEXT,
      quantity REAL NOT NULL, line_total_cents INTEGER NOT NULL, mapping_status TEXT NOT NULL,
      wix_sku TEXT DEFAULT '', product_options TEXT DEFAULT ''
    );
    INSERT INTO catalogue VALUES ('VB_20','VB','Vanille Bleue','20');
    INSERT INTO wix_orders
      (wix_order_id, numero_commande, created_at, order_status, fulfillment_status, payment_status, currency, total_cents,
       paid_cents, refunded_cents, customer_first_name, customer_last_name) VALUES
      ('order-1','W-1','2026-12-01T10:00:00Z','FULFILLED','FULFILLED','partially_refunded','EUR',12000,10000,1500,'Synthetic','Customer'),
      ('order-2','W-2','2026-12-02T10:00:00Z','FULFILLED','FULFILLED','paid','EUR',2000,2000,0,'Synthetic','Customer'),
      ('order-3','W-3','2026-12-03T10:00:00Z','CANCELED','FULFILLED','paid','EUR',2000,2000,0,'Synthetic','Customer'),
      ('order-4','W-4','2026-12-04T10:00:00Z','FULFILLED','FULFILLED','paid','USD',2000,2000,0,'Synthetic','Customer'),
      ('order-5','W-5','2025-12-01T10:00:00Z','FULFILLED','FULFILLED','paid','EUR',2000,2000,0,'Synthetic','Customer');
    UPDATE wix_orders SET products_cents = 10000, customer_shipping_cents = 1000,
      boxtal_shipping_cost_cents = 500, discount_cents = 0, tax_cents = 0 WHERE wix_order_id = 'order-1';
    UPDATE wix_orders SET products_cents = 2000, customer_shipping_cents = NULL,
      boxtal_shipping_cost_cents = 0 WHERE wix_order_id = 'order-2';
    INSERT INTO wix_order_lines (line_key, wix_order_id, sku_id, sku, product_name, quantity, line_total_cents, mapping_status) VALUES
      ('L-1','order-1','VB_20','VB_20','Vanille Bleue',2,6000,'mapped'),
      ('L-2','order-1',NULL,'COFFRE3X20','Coffret à rapprocher',1,4000,'review'),
      ('L-3','order-2','VB_20','VB_20','Vanille Bleue',1,2000,'mapped'),
      ('L-4','order-3','VB_20','VB_20','Vanille Bleue',1,2000,'mapped'),
      ('L-5','order-4','VB_20','VB_20','Vanille Bleue',1,2000,'mapped'),
      ('L-6','order-5','VB_20','VB_20','Vanille Bleue',1,2000,'mapped');
  `);
  const env = { DB: {
    prepare(sql) {
      return { bind(...bindings) {
        const statement = sqlite.prepare(sql);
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
      } };
    }
  } };
  return { sqlite, env };
}

const admin = { role: 'admin' };

test('Wix summary filters eligible paid EUR orders and aggregates in D1', async () => {
  const { sqlite, env } = fixture();
  const response = await readWixSalesSummary(new URL('https://worker/api/v3/wix-sales/summary?year=2026'), env, admin);
  const body = await response.json();
  assert.equal(response.status, 200, env.lastError);
  assert.equal(body.channel, 'WIX');
  assert.deepEqual(body.period, { from: '2026-01-01', to: '2026-12-31', year: 2026 });
  assert.deepEqual(body.summary, {
    order_count: 2,
    net_paid_cents: 10500,
    total_cents: 14000,
    products_cents: 12000,
    item_quantity: 4,
    customer_shipping_cents: 1000,
    customer_shipping_orders: 1,
    boxtal_shipping_cost_cents: 500,
    boxtal_shipping_orders: 2,
    unmapped_line_count: 1
  });
  assert.deepEqual(body.products, [{
    sku_id: 'VB_20', parfum_code: 'VB', parfum_nom: 'Vanille Bleue', format_cl: '20',
    quantite: 3, ca_cents: 8000, commandes: 2
  }]);
  assert.deepEqual(body.months, [
    { month: '2026-12', commandes: 2, ca_net_cents: 10500 }
  ]);
  sqlite.close();
});

test('product details are period-filtered, paginated, and contain no customer fields', async () => {
  const { sqlite, env } = fixture();
  const response = await readWixProductDetails(
    new URL('https://worker/api/v3/wix-sales/product-details?sku=VB_20&year=2026&limit=1'), env, admin
  );
  const body = await response.json();
  assert.equal(response.status, 200, env.lastError);
  assert.deepEqual(body.summary, { quantite: 3, ca_cents: 8000, commandes: 2 });
  assert.equal(body.rows.length, 1);
  assert.equal(body.rows[0].wix_order_id, 'order-2');
  assert.deepEqual(body.page, { limit: 1, offset: 0, has_more: true, next_offset: 1 });
  assert.equal(JSON.stringify(body).includes('Synthetic'), false);
  assert.equal(JSON.stringify(body).includes('customer_first_name'), false);
  sqlite.close();
});

test('site-sales history pages include the V2 customer and order fields only for admin reads', async () => {
  const { sqlite, env } = fixture();
  const response = await readWixSalesOrders(
    new URL('https://worker/api/v3/wix-sales/orders?year=2026&limit=1'), env, admin
  );
  const body = await response.json();
  assert.equal(response.status, 200, env.lastError);
  assert.equal(body.orders.length, 1);
  assert.equal(body.orders[0].wix_order_id, 'order-2');
  assert.equal(body.orders[0].client.prenom, 'Synthetic');
  assert.equal(body.orders[0].lignes[0].sku_id, 'VB_20');
  assert.equal(body.orders[0].port_client_cents, null);
  assert.equal(body.orders[0].cout_boxtal_cents, 0);
  assert.equal(body.orders[0].montant_rembourse_cents, 0);
  assert.deepEqual(body.page, { limit: 1, offset: 0, has_more: true, next_offset: 1 });
  const forbidden = await readWixSalesOrders(new URL('https://worker/api/v3/wix-sales/orders'), env, { role: 'vendeur' });
  assert.equal(forbidden.status, 403);
  sqlite.close();
});

test('Wix sales reads are admin-only and reject invalid periods and SKU values', async () => {
  const { sqlite, env } = fixture();
  const forbidden = await readWixSalesSummary(new URL('https://worker/api/v3/wix-sales/summary'), env, { role: 'vendeur' });
  assert.equal(forbidden.status, 403);
  assert.deepEqual(await forbidden.json(), { ok: false, error: 'admin_required' });
  const invalidDate = await readWixSalesSummary(new URL('https://worker/api/v3/wix-sales/summary?from=2026-02-31'), env, admin);
  assert.equal(invalidDate.status, 400);
  const invalidPeriod = await readWixSalesSummary(new URL('https://worker/api/v3/wix-sales/summary?from=2026-12-31&to=2026-01-01'), env, admin);
  assert.equal(invalidPeriod.status, 400);
  const invalidSku = await readWixProductDetails(new URL('https://worker/api/v3/wix-sales/product-details?year=2026'), env, admin);
  assert.equal(invalidSku.status, 400);
  sqlite.close();
});
