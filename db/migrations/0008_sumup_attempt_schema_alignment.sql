-- Align the historical development SumUp table with the current contract.
-- Fail closed if any attempt/cancellation exists: this one-time schema repair is
-- only safe before V3 payment writes are enabled.
CREATE TABLE _v3_sumup_0008_guard (
  tables_empty INTEGER NOT NULL CHECK (tables_empty = 1)
);

INSERT INTO _v3_sumup_0008_guard(tables_empty)
SELECT CASE
  WHEN (SELECT count(*) FROM sumup_payment_attempts) = 0
   AND (SELECT count(*) FROM sumup_payment_cancellations) = 0
  THEN 1 ELSE 0
END;

DROP TABLE _v3_sumup_0008_guard;

CREATE TABLE sumup_payment_attempts_v0008 (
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
  updated_at TEXT NOT NULL,
  payment_mode TEXT NOT NULL DEFAULT 'CB' CHECK (payment_mode IN ('CB','MIXTE')),
  partial_cash_cents INTEGER NOT NULL DEFAULT 0 CHECK (partial_cash_cents >= 0 AND partial_cash_cents <= 1000000),
  partial_cheque_cents INTEGER NOT NULL DEFAULT 0 CHECK (partial_cheque_cents >= 0 AND partial_cheque_cents <= 1000000),
  sale_total_cents INTEGER NOT NULL DEFAULT 0 CHECK (sale_total_cents >= 0 AND sale_total_cents <= 1000000),
  FOREIGN KEY (user_id) REFERENCES utilisateurs(user_id),
  FOREIGN KEY (mission_id) REFERENCES missions_vente(mission_id),
  FOREIGN KEY (journee_id) REFERENCES journees_vente(journee_id),
  FOREIGN KEY (stock_mission_id) REFERENCES missions_stock(mission_id)
);

INSERT INTO sumup_payment_attempts_v0008 (
  attempt_id, transaction_id, consumed_operation_id, foreign_tx_id,
  user_id, mission_id, journee_id, stock_mission_id, amount_cents,
  currency, state, verified_at, expires_at, created_at, updated_at,
  payment_mode, partial_cash_cents, partial_cheque_cents, sale_total_cents
)
SELECT
  attempt_id, transaction_id, consumed_operation_id, foreign_tx_id,
  user_id, mission_id, journee_id, stock_mission_id, amount_cents,
  currency, state, verified_at, expires_at, created_at, updated_at,
  payment_mode, partial_cash_cents, partial_cheque_cents, sale_total_cents
FROM sumup_payment_attempts;

DROP TABLE sumup_payment_attempts;
ALTER TABLE sumup_payment_attempts_v0008 RENAME TO sumup_payment_attempts;

CREATE INDEX idx_sumup_attempts_user_state
  ON sumup_payment_attempts(user_id, state, created_at);
CREATE INDEX idx_sumup_attempts_context
  ON sumup_payment_attempts(journee_id, stock_mission_id, mission_id);

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0008', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'sumup-attempts-schema-alignment-0008');
