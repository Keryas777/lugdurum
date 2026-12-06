-- Configuration V3 des objectifs collectifs, indépendante des historiques Google Sheets.
CREATE TABLE IF NOT EXISTS "objectifs_collectifs" (
  "goal_id" TEXT PRIMARY KEY NOT NULL,
  "title" TEXT NOT NULL,
  "starts_on" TEXT NOT NULL,
  "ends_on" TEXT NOT NULL,
  "targets_json" TEXT NOT NULL CHECK (json_valid("targets_json") AND json_type("targets_json") = 'array'),
  "journee_ids_json" TEXT NOT NULL CHECK (json_valid("journee_ids_json") AND json_type("journee_ids_json") = 'array'),
  "seller_ids_json" TEXT NOT NULL CHECK (json_valid("seller_ids_json") AND json_type("seller_ids_json") = 'array'),
  "actif" INTEGER NOT NULL DEFAULT 1 CHECK ("actif" IN (0, 1)),
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_objectifs_collectifs_actif_period"
  ON "objectifs_collectifs"("actif", "starts_on", "ends_on");

INSERT OR IGNORE INTO "objectifs_collectifs"
  ("goal_id", "title", "starts_on", "ends_on", "targets_json", "journee_ids_json", "seller_ids_json", "actif", "created_at", "updated_at")
VALUES
  ('noel-2026', 'Objectif Noël 2026', '2026-11-28', '2026-12-13',
   '[15000,16000,17500]',
   '["J_NOEL_2026_20261128_CHARLY","J_NOEL_2026_20261128_COLOMBIER_SAUGNIEU","J_NOEL_2026_20261128_COMMUNAY","J_NOEL_2026_20261129_COLOMBIER_SAUGNIEU","J_NOEL_2026_20261129_LUZINAY","J_NOEL_2026_20261129_VILLETTE_D_ANTHON","J_NOEL_2026_20261204_PONT_DE_CHERUY","J_NOEL_2026_20261205_GENAS","J_NOEL_2026_20261205_LA_TOUR_DE_SALVAGNY","J_NOEL_2026_20261206_GENAS","J_NOEL_2026_20261206_LA_TOUR_DE_SALVAGNY","J_NOEL_2026_20261206_VERNAISON","J_NOEL_2026_20261208_CREMIEU","J_NOEL_2026_20261208_CHAPONOST","J_NOEL_2026_20261211_L_ARBRESLE","J_NOEL_2026_20261212_L_ARBRESLE","J_NOEL_2026_20261212_SAINT_LAURENT_DE_MURE","J_NOEL_2026_20261212_ARNAS","J_NOEL_2026_20261213_L_ARBRESLE","J_NOEL_2026_20261213_SAINT_LAURENT_DE_MURE","J_NOEL_2026_20261213_SOUCIEU_EN_JARREST"]',
   '["U_ANTHONY","U_JEROME","U_WILL"]', 1,
   strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum)
VALUES ('0002', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0002-collective-goals');
