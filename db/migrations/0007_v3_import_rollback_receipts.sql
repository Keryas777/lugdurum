-- Audit and tombstones for safe rollback of partially or fully applied V2 imports.
CREATE TABLE IF NOT EXISTS import_rollback_receipts (
  import_id TEXT PRIMARY KEY NOT NULL,
  source_name TEXT NOT NULL,
  source_revision TEXT,
  rolled_back_at TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 200),
  row_counts_json TEXT NOT NULL CHECK (json_valid(row_counts_json))
);

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0007', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0007-import-rollback-receipts');
