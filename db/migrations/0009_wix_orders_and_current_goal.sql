-- V3 Wix order foundation and current collective-goal milestones.
-- Apply only to the isolated development D1 after the migration rehearsal.

CREATE TABLE IF NOT EXISTS objectifs_collectifs_scope (
  goal_id TEXT NOT NULL,
  mission_type TEXT NOT NULL,
  PRIMARY KEY (goal_id, mission_type),
  FOREIGN KEY (goal_id) REFERENCES objectifs_collectifs(goal_id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO objectifs_collectifs_scope (goal_id, mission_type)
SELECT 'noel-2026', 'MARCHE_DE_NOEL'
WHERE EXISTS (SELECT 1 FROM objectifs_collectifs WHERE goal_id = 'noel-2026');

-- Update only the original default. Operator-edited target arrays remain intact.
UPDATE objectifs_collectifs
SET targets_json = '[15000,17500,20000]',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE goal_id = 'noel-2026'
  AND targets_json = '[15000,16000,17500]';

CREATE TABLE IF NOT EXISTS wix_orders (
  wix_order_id TEXT PRIMARY KEY NOT NULL,
  numero_commande TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  order_status TEXT NOT NULL DEFAULT '',
  payment_status TEXT NOT NULL DEFAULT '',
  fulfillment_status TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'EUR',
  total_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  products_cents INTEGER NOT NULL DEFAULT 0 CHECK (products_cents >= 0),
  customer_shipping_cents INTEGER CHECK (customer_shipping_cents IS NULL OR customer_shipping_cents >= 0),
  boxtal_shipping_cost_cents INTEGER CHECK (boxtal_shipping_cost_cents IS NULL OR boxtal_shipping_cost_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  refunded_cents INTEGER NOT NULL DEFAULT 0 CHECK (refunded_cents >= 0),
  payment_method TEXT NOT NULL DEFAULT '',
  customer_first_name TEXT NOT NULL DEFAULT '',
  customer_last_name TEXT NOT NULL DEFAULT '',
  shipping_address_line1 TEXT NOT NULL DEFAULT '',
  shipping_address_line2 TEXT NOT NULL DEFAULT '',
  shipping_postal_code TEXT NOT NULL DEFAULT '',
  shipping_city TEXT NOT NULL DEFAULT '',
  shipping_country TEXT NOT NULL DEFAULT '',
  source_origin TEXT NOT NULL CHECK (source_origin IN ('csv', 'api')),
  source_import_id TEXT,
  payload_fingerprint TEXT NOT NULL,
  api_updated_at TEXT,
  synced_at TEXT NOT NULL,
  CHECK (refunded_cents <= paid_cents OR paid_cents = 0)
);

CREATE INDEX IF NOT EXISTS idx_wix_orders_updated_at
  ON wix_orders(updated_at, wix_order_id);
CREATE INDEX IF NOT EXISTS idx_wix_orders_status_date
  ON wix_orders(payment_status, created_at);

CREATE TABLE IF NOT EXISTS wix_order_lines (
  line_id TEXT PRIMARY KEY NOT NULL,
  wix_order_id TEXT NOT NULL,
  line_key TEXT NOT NULL,
  wix_line_item_id TEXT,
  sku_id TEXT,
  sku TEXT NOT NULL DEFAULT '',
  wix_sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  product_options TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL CHECK (quantity > 0),
  line_total_cents INTEGER NOT NULL DEFAULT 0 CHECK (line_total_cents >= 0),
  mapping_status TEXT NOT NULL DEFAULT 'unmapped' CHECK (mapping_status IN ('mapped', 'unmapped', 'review')),
  source_origin TEXT NOT NULL CHECK (source_origin IN ('csv', 'api')),
  synced_at TEXT NOT NULL,
  FOREIGN KEY (wix_order_id) REFERENCES wix_orders(wix_order_id),
  FOREIGN KEY (sku_id) REFERENCES catalogue(sku_id),
  UNIQUE (wix_order_id, line_key)
);

CREATE INDEX IF NOT EXISTS idx_wix_order_lines_sku
  ON wix_order_lines(sku_id, wix_order_id);
CREATE INDEX IF NOT EXISTS idx_wix_order_lines_order
  ON wix_order_lines(wix_order_id, line_key);

-- Durable, secret-free markers make historical imports idempotent and auditable.
CREATE TABLE IF NOT EXISTS wix_import_batches (
  import_id TEXT PRIMARY KEY NOT NULL,
  source_file TEXT NOT NULL DEFAULT '',
  source_fingerprint TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  batch_count INTEGER NOT NULL DEFAULT 1 CHECK (batch_count > 0),
  created_at TEXT NOT NULL,
  completed_at TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'completed', 'failed')),
  last_error_code TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS wix_sync_state (
  sync_name TEXT PRIMARY KEY NOT NULL,
  cursor TEXT NOT NULL DEFAULT '',
  updated_since TEXT NOT NULL DEFAULT '',
  last_success_at TEXT,
  last_attempt_at TEXT,
  last_error_code TEXT NOT NULL DEFAULT '',
  pages_completed INTEGER NOT NULL DEFAULT 0 CHECK (pages_completed >= 0),
  orders_seen INTEGER NOT NULL DEFAULT 0 CHECK (orders_seen >= 0)
);

-- Webhook payloads (which may contain customer data) are never persisted or logged.
-- Only verified event metadata and a one-way digest are retained for deduplication.
CREATE TABLE IF NOT EXISTS wix_webhook_inbox (
  event_id TEXT PRIMARY KEY NOT NULL,
  event_type TEXT NOT NULL,
  wix_order_id TEXT NOT NULL DEFAULT '',
  payload_digest TEXT NOT NULL,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'processing', 'processed', 'retry', 'rejected')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at TEXT,
  last_error_code TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_wix_webhook_inbox_retry
  ON wix_webhook_inbox(state, next_attempt_at, received_at);

-- One receipt per immutable CSV batch makes interrupted retries safe.
CREATE TABLE IF NOT EXISTS wix_import_batch_receipts (
  import_id TEXT NOT NULL,
  batch_index INTEGER NOT NULL CHECK (batch_index >= 0),
  payload_fingerprint TEXT NOT NULL,
  order_count INTEGER NOT NULL CHECK (order_count > 0),
  created_at TEXT NOT NULL,
  PRIMARY KEY (import_id, batch_index),
  FOREIGN KEY (import_id) REFERENCES wix_import_batches(import_id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0009', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0009-wix-orders-current-goal');
