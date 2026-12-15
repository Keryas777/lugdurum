-- Migration additive et idempotente : index ciblés pour l’agrégation des ventes par date métier et heure.
CREATE INDEX IF NOT EXISTS idx_transactions_journee_heure
  ON transactions(journee_id, date_heure);
CREATE INDEX IF NOT EXISTS idx_journees_vente_date_mission
  ON journees_vente(date, mission_id);
CREATE INDEX IF NOT EXISTS idx_missions_vente_type_evenement
  ON missions_vente(type_evenement);

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0011', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0011-hourly-sales-stats-indexes');
