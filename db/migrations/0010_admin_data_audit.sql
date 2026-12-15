-- Administration des données : journal append-only et révision optimiste des objectifs.
ALTER TABLE objectifs_collectifs
  ADD COLUMN _revision INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS admin_data_audit (
  change_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('create', 'update')),
  old_values_json TEXT NOT NULL CHECK (json_valid(old_values_json)),
  new_values_json TEXT NOT NULL CHECK (json_valid(new_values_json)),
  reason TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('success'))
);

CREATE INDEX IF NOT EXISTS idx_admin_data_audit_changed_at
  ON admin_data_audit(changed_at DESC, change_id DESC);
CREATE INDEX IF NOT EXISTS idx_admin_data_audit_table_record
  ON admin_data_audit(table_name, record_id, changed_at DESC);

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0010', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0010-admin-data-audit');
