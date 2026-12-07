-- Mixed SumUp attempts keep their full payment split; cancellation records are append-only.
ALTER TABLE sumup_payment_attempts
  ADD COLUMN payment_mode TEXT NOT NULL DEFAULT 'CB' CHECK (payment_mode IN ('CB','MIXTE'));
ALTER TABLE sumup_payment_attempts
  ADD COLUMN partial_cash_cents INTEGER NOT NULL DEFAULT 0 CHECK (partial_cash_cents >= 0 AND partial_cash_cents <= 1000000);
ALTER TABLE sumup_payment_attempts
  ADD COLUMN partial_cheque_cents INTEGER NOT NULL DEFAULT 0 CHECK (partial_cheque_cents >= 0 AND partial_cheque_cents <= 1000000);
ALTER TABLE sumup_payment_attempts
  ADD COLUMN sale_total_cents INTEGER NOT NULL DEFAULT 0 CHECK (sale_total_cents >= 0 AND sale_total_cents <= 1000000);

UPDATE sumup_payment_attempts
SET sale_total_cents = amount_cents
WHERE sale_total_cents = 0;

CREATE TABLE IF NOT EXISTS sumup_payment_cancellations (
  cancellation_id TEXT PRIMARY KEY NOT NULL,
  operation_id TEXT NOT NULL UNIQUE,
  attempt_id TEXT NOT NULL UNIQUE,
  transaction_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  journee_id TEXT NOT NULL,
  stock_mission_id TEXT NOT NULL,
  payment_mode TEXT NOT NULL CHECK (payment_mode = 'MIXTE'),
  sumup_status TEXT NOT NULL CHECK (sumup_status IN ('FAILED','CANCELLED','NON_COLLECTION')),
  sumup_amount_cents INTEGER NOT NULL CHECK (sumup_amount_cents > 0 AND sumup_amount_cents <= 1000000),
  refunded_cash_cents INTEGER NOT NULL CHECK (refunded_cash_cents >= 0 AND refunded_cash_cents <= 1000000),
  refunded_cheque_cents INTEGER NOT NULL CHECK (refunded_cheque_cents >= 0 AND refunded_cheque_cents <= 1000000),
  status TEXT NOT NULL CHECK (status = 'ANNULATION_APRES_ENCAISSEMENT'),
  refund_confirmed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (refunded_cash_cents + refunded_cheque_cents > 0)
);

CREATE INDEX IF NOT EXISTS idx_sumup_cancellations_user_created
  ON sumup_payment_cancellations(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sumup_cancellations_context
  ON sumup_payment_cancellations(journee_id, stock_mission_id, mission_id);

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0005', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'sumup-partial-cancellation-0005');
