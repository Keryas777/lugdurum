-- Tentatives SumUp préproduction : état minimal, idempotent et sans données de carte.
CREATE TABLE IF NOT EXISTS sumup_payment_attempts (
  attempt_id TEXT PRIMARY KEY NOT NULL,
  transaction_id TEXT NOT NULL UNIQUE,
  consumed_operation_id TEXT UNIQUE,
  foreign_tx_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  journee_id TEXT NOT NULL,
  stock_mission_id TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 1000000),
  currency TEXT NOT NULL CHECK (currency = 'EUR'),
  state TEXT NOT NULL CHECK (state IN ('pending', 'verified', 'rejected', 'consumed')),
  sumup_status TEXT NOT NULL DEFAULT '',
  transaction_code TEXT NOT NULL DEFAULT '',
  verify_count INTEGER NOT NULL DEFAULT 0 CHECK (verify_count >= 0),
  last_checked_at TEXT,
  verified_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sumup_attempts_user_state
  ON sumup_payment_attempts(user_id, state, created_at);

CREATE INDEX IF NOT EXISTS idx_sumup_attempts_context
  ON sumup_payment_attempts(journee_id, stock_mission_id, mission_id);

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0004', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0004-sumup-payment-attempts-consumption-v2');
