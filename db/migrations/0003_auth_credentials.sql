-- Credentials de preproduction : seul le condensat SHA-256 d'une clé aléatoire de 256 bits est stocké.
CREATE TABLE IF NOT EXISTS auth_credentials (
  credential_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  secret_hash TEXT NOT NULL UNIQUE CHECK(length(secret_hash) = 64),
  label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_auth_credentials_user_active
  ON auth_credentials(user_id, revoked_at, expires_at);

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0003', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0003-auth-credentials');
