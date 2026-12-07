-- Import V2→D1 par lots, avec reçus idempotents et clés déterministes pour les onglets sans clé métier.
CREATE TABLE IF NOT EXISTS import_batch_receipts (
  import_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  batch_index INTEGER NOT NULL CHECK (batch_index >= 0),
  payload_fingerprint TEXT NOT NULL CHECK (length(payload_fingerprint) = 64),
  row_count INTEGER NOT NULL CHECK (row_count > 0),
  expected_batch_count INTEGER NOT NULL CHECK (expected_batch_count > 0),
  created_at TEXT NOT NULL,
  PRIMARY KEY (import_id, batch_id),
  UNIQUE (import_id, table_name, batch_index)
);

CREATE INDEX IF NOT EXISTS idx_import_batch_receipts_import
  ON import_batch_receipts(import_id, table_name, batch_index);

CREATE UNIQUE INDEX IF NOT EXISTS idx_listes_v3_source_record_key
  ON listes(_source_record_key)
  WHERE _source_record_key IS NOT NULL AND _source_record_key <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_referentiel_v3_source_record_key
  ON referentiel(_source_record_key)
  WHERE _source_record_key IS NOT NULL AND _source_record_key <> '';

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0006', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0006-import-batch-receipts');
