-- Généré par npm run generate:v3:schema à partir des en-têtes lus dans le classeur production.

-- Valeurs historiques conservées dans leur forme brute ; aucune clé étrangère n’est activée avant la réconciliation.

CREATE TABLE IF NOT EXISTS schema_versions (version TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL, checksum TEXT NOT NULL);

INSERT OR IGNORE INTO schema_versions(version, applied_at, checksum) VALUES ('0001', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'v3-schema-0001');

CREATE TABLE IF NOT EXISTS source_column_map (sheet_name TEXT NOT NULL, ordinal INTEGER NOT NULL, source_header TEXT NOT NULL, target_column TEXT NOT NULL, PRIMARY KEY (sheet_name, ordinal));

CREATE TABLE IF NOT EXISTS sync_operations (operation_id TEXT PRIMARY KEY NOT NULL, operation_type TEXT NOT NULL, user_id TEXT NOT NULL, payload_json TEXT NOT NULL CHECK (json_valid(payload_json)), payload_fingerprint TEXT NOT NULL, status TEXT NOT NULL, result_json TEXT CHECK (result_json IS NULL OR json_valid(result_json)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, server_cursor INTEGER);

CREATE INDEX IF NOT EXISTS idx_sync_operations_status_created ON sync_operations(status, created_at);

CREATE TABLE IF NOT EXISTS change_log (cursor INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL, record_id TEXT NOT NULL, change_type TEXT NOT NULL, revision INTEGER NOT NULL, changed_at TEXT NOT NULL, operation_id TEXT);

CREATE INDEX IF NOT EXISTS idx_change_log_entity_cursor ON change_log(entity_type, cursor);

CREATE INDEX IF NOT EXISTS idx_change_log_operation ON change_log(operation_id);

CREATE TABLE IF NOT EXISTS import_runs (import_id TEXT PRIMARY KEY NOT NULL, source_name TEXT NOT NULL, source_revision TEXT, status TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT, report_json TEXT CHECK (report_json IS NULL OR json_valid(report_json)));

CREATE TABLE IF NOT EXISTS import_failures (import_id TEXT NOT NULL, source_table TEXT NOT NULL, source_row_number INTEGER NOT NULL, source_key TEXT, error_code TEXT NOT NULL, original_values_json TEXT NOT NULL CHECK (json_valid(original_values_json)), created_at TEXT NOT NULL, PRIMARY KEY (import_id, source_table, source_row_number));

CREATE TABLE IF NOT EXISTS migration_conflicts (conflict_id TEXT PRIMARY KEY NOT NULL, source_table TEXT NOT NULL, source_key TEXT, conflict_type TEXT NOT NULL, details_json TEXT NOT NULL CHECK (json_valid(details_json)), state TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT);

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('utilisateurs', 0, 'user_id', 'user_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('utilisateurs', 1, 'nom', 'nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('utilisateurs', 2, 'email', 'email');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('utilisateurs', 3, 'role', 'role');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('utilisateurs', 4, 'actif', 'actif');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('utilisateurs', 5, 'note', 'note');

CREATE TABLE IF NOT EXISTS "utilisateurs" (
  "user_id" TEXT PRIMARY KEY NOT NULL,
  "nom" TEXT,
  "email" TEXT,
  "role" TEXT,
  "actif" TEXT,
  "note" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 0, 'sku_id', 'sku_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 1, 'parfum_code', 'parfum_code');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 2, 'parfum_nom', 'parfum_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 3, 'format_cl', 'format_cl');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 4, 'gamme_tarif', 'gamme_tarif');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 5, 'vendable_seul', 'vendable_seul');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 6, 'composable_coffret', 'composable_coffret');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 7, 'cout_revient', 'cout_revient');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 8, 'actif', 'actif');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 9, 'ordre_affichage', 'ordre_affichage');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('catalogue', 10, 'note', 'note');

CREATE TABLE IF NOT EXISTS "catalogue" (
  "sku_id" TEXT PRIMARY KEY NOT NULL,
  "parfum_code" TEXT,
  "parfum_nom" TEXT,
  "format_cl" TEXT,
  "gamme_tarif" TEXT,
  "vendable_seul" TEXT,
  "composable_coffret" TEXT,
  "cout_revient" TEXT,
  "actif" TEXT,
  "ordre_affichage" TEXT,
  "note" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_catalogue_parfum_code" ON "catalogue"("parfum_code");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 0, 'offre_id', 'offre_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 1, 'libelle', 'libelle');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 2, 'type_offre', 'type_offre');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 3, 'format_cl', 'format_cl');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 4, 'gamme_tarif', 'gamme_tarif');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 5, 'quantite_bouteilles', 'quantite_bouteilles');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 6, 'prix_ttc', 'prix_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 7, 'prix_ht', 'prix_ht');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 8, 'taux_tva', 'taux_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 9, 'regime_tva', 'regime_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 10, 'actif', 'actif');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 11, 'ordre_affichage', 'ordre_affichage');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 12, 'supplement_parfum_code', 'supplement_parfum_code');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 13, 'supplement_unitaire_ttc', 'supplement_unitaire_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('offres_vente', 14, 'note', 'note');

CREATE TABLE IF NOT EXISTS "offres_vente" (
  "offre_id" TEXT PRIMARY KEY NOT NULL,
  "libelle" TEXT,
  "type_offre" TEXT,
  "format_cl" TEXT,
  "gamme_tarif" TEXT,
  "quantite_bouteilles" TEXT,
  "prix_ttc" TEXT,
  "prix_ht" TEXT,
  "taux_tva" TEXT,
  "regime_tva" TEXT,
  "actif" TEXT,
  "ordre_affichage" TEXT,
  "supplement_parfum_code" TEXT,
  "supplement_unitaire_ttc" TEXT,
  "note" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1,
  "_prix_ttc_centimes" INTEGER,
  "_prix_ht_centimes" INTEGER,
  "_supplement_unitaire_ttc_centimes" INTEGER
);

CREATE INDEX IF NOT EXISTS "idx_offres_vente_type_offre" ON "offres_vente"("type_offre");

CREATE INDEX IF NOT EXISTS "idx_offres_vente_actif" ON "offres_vente"("actif");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 0, 'inscription_id', 'inscription_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 1, 'nom', 'nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 2, 'type_evenement', 'type_evenement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 3, 'date_debut', 'date_debut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 4, 'date_fin', 'date_fin');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 5, 'horaires', 'horaires');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 6, 'mise_en_place', 'mise_en_place');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 7, 'ville', 'ville');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 8, 'lieu', 'lieu');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 9, 'adresse', 'adresse');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 10, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 11, 'prix_emplacement', 'prix_emplacement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 12, 'dossier_envoye', 'dossier_envoye');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 13, 'date_dossier_envoye', 'date_dossier_envoye');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 14, 'acceptation', 'acceptation');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 15, 'date_acceptation', 'date_acceptation');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 16, 'paiement_statut', 'paiement_statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 17, 'paiement_statut_label', 'paiement_statut_label');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 18, 'caution', 'caution');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 19, 'table_fournie', 'table_fournie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 20, 'barnum_fourni', 'barnum_fourni');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 21, 'chaises_fournies', 'chaises_fournies');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 22, 'eclairage_fourni', 'eclairage_fourni');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 23, 'electricite_fournie', 'electricite_fournie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 24, 'responsable_user_id', 'responsable_user_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 25, 'contact_nom', 'contact_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 26, 'contact_mail', 'contact_mail');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 27, 'contact_tel', 'contact_tel');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 28, 'commentaire', 'commentaire');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 29, 'evenement_id', 'evenement_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 30, 'vendeurs_prevus', 'vendeurs_prevus');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 31, 'vendeurs_prevus_noms', 'vendeurs_prevus_noms');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 32, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 33, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 34, 'type_evenement_label', 'type_evenement_label');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 35, 'responsable_nom', 'responsable_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 36, 'calendar_event_id', 'calendar_event_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 37, 'calendar_statut', 'calendar_statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 38, 'calendar_payload', 'calendar_payload');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('inscriptions_evenements', 39, 'source', 'source');

CREATE TABLE IF NOT EXISTS "inscriptions_evenements" (
  "inscription_id" TEXT PRIMARY KEY NOT NULL,
  "nom" TEXT,
  "type_evenement" TEXT,
  "date_debut" TEXT,
  "date_fin" TEXT,
  "horaires" TEXT,
  "mise_en_place" TEXT,
  "ville" TEXT,
  "lieu" TEXT,
  "adresse" TEXT,
  "statut" TEXT,
  "prix_emplacement" TEXT,
  "dossier_envoye" TEXT,
  "date_dossier_envoye" TEXT,
  "acceptation" TEXT,
  "date_acceptation" TEXT,
  "paiement_statut" TEXT,
  "paiement_statut_label" TEXT,
  "caution" TEXT,
  "table_fournie" TEXT,
  "barnum_fourni" TEXT,
  "chaises_fournies" TEXT,
  "eclairage_fourni" TEXT,
  "electricite_fournie" TEXT,
  "responsable_user_id" TEXT,
  "contact_nom" TEXT,
  "contact_mail" TEXT,
  "contact_tel" TEXT,
  "commentaire" TEXT,
  "evenement_id" TEXT,
  "vendeurs_prevus" TEXT,
  "vendeurs_prevus_noms" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "type_evenement_label" TEXT,
  "responsable_nom" TEXT,
  "calendar_event_id" TEXT,
  "calendar_statut" TEXT,
  "calendar_payload" TEXT,
  "source" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_inscriptions_evenements_statut" ON "inscriptions_evenements"("statut");

CREATE INDEX IF NOT EXISTS "idx_inscriptions_evenements_date_debut" ON "inscriptions_evenements"("date_debut");

CREATE INDEX IF NOT EXISTS "idx_inscriptions_evenements_responsable_user_id" ON "inscriptions_evenements"("responsable_user_id");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 0, 'mission_id', 'mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 1, 'inscription_id', 'inscription_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 2, 'nom', 'nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 3, 'date_debut', 'date_debut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 4, 'date_fin', 'date_fin');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 5, 'lieu', 'lieu');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 6, 'ville', 'ville');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 7, 'adresse', 'adresse');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 8, 'horaires', 'horaires');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 9, 'mise_en_place', 'mise_en_place');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 10, 'type_evenement', 'type_evenement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 11, 'type_evenement_label', 'type_evenement_label');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 12, 'duree_type', 'duree_type');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 13, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 14, 'vendeurs_prevus', 'vendeurs_prevus');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 15, 'vendeurs_prevus_noms', 'vendeurs_prevus_noms');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 16, 'responsable_user_id', 'responsable_user_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 17, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 18, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 19, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 20, 'responsable_nom', 'responsable_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_vente', 21, 'source', 'source');

CREATE TABLE IF NOT EXISTS "missions_vente" (
  "mission_id" TEXT PRIMARY KEY NOT NULL,
  "inscription_id" TEXT,
  "nom" TEXT,
  "date_debut" TEXT,
  "date_fin" TEXT,
  "lieu" TEXT,
  "ville" TEXT,
  "adresse" TEXT,
  "horaires" TEXT,
  "mise_en_place" TEXT,
  "type_evenement" TEXT,
  "type_evenement_label" TEXT,
  "duree_type" TEXT,
  "statut" TEXT,
  "vendeurs_prevus" TEXT,
  "vendeurs_prevus_noms" TEXT,
  "responsable_user_id" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "responsable_nom" TEXT,
  "source" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_missions_vente_inscription_id" ON "missions_vente"("inscription_id");

CREATE INDEX IF NOT EXISTS "idx_missions_vente_statut" ON "missions_vente"("statut");

CREATE INDEX IF NOT EXISTS "idx_missions_vente_date_debut" ON "missions_vente"("date_debut");

CREATE INDEX IF NOT EXISTS "idx_missions_vente_responsable_user_id" ON "missions_vente"("responsable_user_id");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 0, 'journee_id', 'journee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 1, 'mission_id', 'mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 2, 'stock_mission_id', 'stock_mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 3, 'date', 'date');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 4, 'jour_label', 'jour_label');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 5, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 6, 'meteo', 'meteo');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 7, 'affluence_ressentie', 'affluence_ressentie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 8, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 9, 'started_at', 'started_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 10, 'closed_at', 'closed_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 11, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 12, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 13, 'evenement_id', 'evenement_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 14, 'ca_total_ttc', 'ca_total_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 15, 'total_frais_ttc', 'total_frais_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 16, 'source', 'source');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 17, 'cloture_id', 'cloture_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('journees_vente', 18, 'vendeurs_autorises', 'vendeurs_autorises');

CREATE TABLE IF NOT EXISTS "journees_vente" (
  "journee_id" TEXT PRIMARY KEY NOT NULL,
  "mission_id" TEXT,
  "stock_mission_id" TEXT,
  "date" TEXT,
  "jour_label" TEXT,
  "statut" TEXT,
  "meteo" TEXT,
  "affluence_ressentie" TEXT,
  "note" TEXT,
  "started_at" TEXT,
  "closed_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "evenement_id" TEXT,
  "ca_total_ttc" TEXT,
  "total_frais_ttc" TEXT,
  "source" TEXT,
  "cloture_id" TEXT,
  "vendeurs_autorises" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_journees_vente_mission_id" ON "journees_vente"("mission_id");

CREATE INDEX IF NOT EXISTS "idx_journees_vente_stock_mission_id" ON "journees_vente"("stock_mission_id");

CREATE INDEX IF NOT EXISTS "idx_journees_vente_date" ON "journees_vente"("date");

CREATE INDEX IF NOT EXISTS "idx_journees_vente_statut" ON "journees_vente"("statut");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 0, 'mission_id', 'mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 1, 'nom', 'nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 2, 'date_debut', 'date_debut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 3, 'date_fin', 'date_fin');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 4, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 5, 'stock_prepare', 'stock_prepare');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 6, 'responsable_user_id', 'responsable_user_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 7, 'journees_count', 'journees_count');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 8, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 9, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 10, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 11, 'evenement_id', 'evenement_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 12, 'total_bouteilles_preparees', 'total_bouteilles_preparees');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 13, 'total_50cl_prepare', 'total_50cl_prepare');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 14, 'total_20cl_prepare', 'total_20cl_prepare');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 15, 'parfums_prepare_count', 'parfums_prepare_count');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 16, 'ca_total_ttc', 'ca_total_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 17, 'total_frais_ttc', 'total_frais_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 18, 'source', 'source');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 19, 'closed_at', 'closed_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 20, 'stock_initial_total', 'stock_initial_total');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 21, 'stock_vendu_total', 'stock_vendu_total');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 22, 'stock_theorique_total', 'stock_theorique_total');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 23, 'stock_compte_total', 'stock_compte_total');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('missions_stock', 24, 'stock_ecart_total', 'stock_ecart_total');

CREATE TABLE IF NOT EXISTS "missions_stock" (
  "mission_id" TEXT PRIMARY KEY NOT NULL,
  "nom" TEXT,
  "date_debut" TEXT,
  "date_fin" TEXT,
  "statut" TEXT,
  "stock_prepare" TEXT,
  "responsable_user_id" TEXT,
  "journees_count" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "evenement_id" TEXT,
  "total_bouteilles_preparees" TEXT,
  "total_50cl_prepare" TEXT,
  "total_20cl_prepare" TEXT,
  "parfums_prepare_count" TEXT,
  "ca_total_ttc" TEXT,
  "total_frais_ttc" TEXT,
  "source" TEXT,
  "closed_at" TEXT,
  "stock_initial_total" TEXT,
  "stock_vendu_total" TEXT,
  "stock_theorique_total" TEXT,
  "stock_compte_total" TEXT,
  "stock_ecart_total" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_missions_stock_statut" ON "missions_stock"("statut");

CREATE INDEX IF NOT EXISTS "idx_missions_stock_date_debut" ON "missions_stock"("date_debut");

CREATE INDEX IF NOT EXISTS "idx_missions_stock_responsable_user_id" ON "missions_stock"("responsable_user_id");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 0, 'mission_id', 'mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 1, 'nom', 'nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 2, 'date_debut', 'date_debut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 3, 'date_fin', 'date_fin');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 4, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 5, 'stock_prepare', 'stock_prepare');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 6, 'total_bouteilles_preparees', 'total_bouteilles_preparees');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 7, 'total_50cl_prepare', 'total_50cl_prepare');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 8, 'total_20cl_prepare', 'total_20cl_prepare');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 9, 'parfums_prepare_count', 'parfums_prepare_count');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 10, 'journees_count', 'journees_count');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 11, 'responsable_user_id', 'responsable_user_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 12, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 13, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 14, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 15, 'mouvement_stock_id', 'mouvement_stock_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 16, 'date_heure', 'date_heure');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 17, 'stock_mission_id', 'stock_mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 18, 'journee_id', 'journee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 19, 'type_mouvement', 'type_mouvement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 20, 'sens', 'sens');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 21, 'sku_id', 'sku_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 22, 'parfum_code', 'parfum_code');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 23, 'parfum_nom', 'parfum_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 24, 'format_cl', 'format_cl');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 25, 'quantite', 'quantite');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 26, 'source', 'source');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 27, 'user_id', 'user_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 28, 'source_id', 'source_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 29, 'transaction_id', 'transaction_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 30, 'ligne_id', 'ligne_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 31, 'evenement_id', 'evenement_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 32, 'ca_total_ttc', 'ca_total_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 33, 'total_frais_ttc', 'total_frais_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 34, 'closed_at', 'closed_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 35, 'source_type', 'source_type');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 36, 'quantite_theorique', 'quantite_theorique');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 37, 'ecart', 'ecart');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 38, 'from_journee_id', 'from_journee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_stock', 39, 'to_journee_id', 'to_journee_id');

CREATE TABLE IF NOT EXISTS "mouvements_stock" (
  "mission_id" TEXT,
  "nom" TEXT,
  "date_debut" TEXT,
  "date_fin" TEXT,
  "statut" TEXT,
  "stock_prepare" TEXT,
  "total_bouteilles_preparees" TEXT,
  "total_50cl_prepare" TEXT,
  "total_20cl_prepare" TEXT,
  "parfums_prepare_count" TEXT,
  "journees_count" TEXT,
  "responsable_user_id" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "mouvement_stock_id" TEXT PRIMARY KEY NOT NULL,
  "date_heure" TEXT,
  "stock_mission_id" TEXT,
  "journee_id" TEXT,
  "type_mouvement" TEXT,
  "sens" TEXT,
  "sku_id" TEXT,
  "parfum_code" TEXT,
  "parfum_nom" TEXT,
  "format_cl" TEXT,
  "quantite" TEXT,
  "source" TEXT,
  "user_id" TEXT,
  "source_id" TEXT,
  "transaction_id" TEXT,
  "ligne_id" TEXT,
  "evenement_id" TEXT,
  "ca_total_ttc" TEXT,
  "total_frais_ttc" TEXT,
  "closed_at" TEXT,
  "source_type" TEXT,
  "quantite_theorique" TEXT,
  "ecart" TEXT,
  "from_journee_id" TEXT,
  "to_journee_id" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_mouvements_stock_mission_id" ON "mouvements_stock"("mission_id");

CREATE INDEX IF NOT EXISTS "idx_mouvements_stock_stock_mission_id" ON "mouvements_stock"("stock_mission_id");

CREATE INDEX IF NOT EXISTS "idx_mouvements_stock_journee_id" ON "mouvements_stock"("journee_id");

CREATE INDEX IF NOT EXISTS "idx_mouvements_stock_transaction_id" ON "mouvements_stock"("transaction_id");

CREATE INDEX IF NOT EXISTS "idx_mouvements_stock_ligne_id" ON "mouvements_stock"("ligne_id");

CREATE INDEX IF NOT EXISTS "idx_mouvements_stock_sku_id" ON "mouvements_stock"("sku_id");

CREATE INDEX IF NOT EXISTS "idx_mouvements_stock_date_heure" ON "mouvements_stock"("date_heure");

CREATE INDEX IF NOT EXISTS "idx_mouvements_stock_type_mouvement" ON "mouvements_stock"("type_mouvement");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('listes', 0, 'liste_type', 'liste_type');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('listes', 1, 'valeur', 'valeur');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('listes', 2, 'code', 'code');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('listes', 3, 'actif', 'actif');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('listes', 4, 'ordre', 'ordre');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('listes', 5, 'note', 'note');

CREATE TABLE IF NOT EXISTS "listes" (
  "_source_record_key" TEXT PRIMARY KEY NOT NULL,
  "liste_type" TEXT,
  "valeur" TEXT,
  "code" TEXT,
  "actif" TEXT,
  "ordre" TEXT,
  "note" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 0, 'transaction_id', 'transaction_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 1, 'date_heure', 'date_heure');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 2, 'mission_id', 'mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 3, 'journee_id', 'journee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 4, 'user_id', 'user_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 5, 'mode_paiement', 'mode_paiement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 6, 'paiement_provider', 'paiement_provider');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 7, 'paiement_statut', 'paiement_statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 8, 'sumup_foreign_tx_id', 'sumup_foreign_tx_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 9, 'source', 'source');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 10, 'source_id', 'source_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 11, 'total_catalogue_ttc', 'total_catalogue_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 12, 'total_catalogue_ht', 'total_catalogue_ht');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 13, 'total_tva', 'total_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 14, 'total_encaisse_ttc', 'total_encaisse_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 15, 'remise_totale', 'remise_totale');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 16, 'motif_remise', 'motif_remise');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 17, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 18, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 19, 'detail_ticket', 'detail_ticket');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 20, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 21, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 22, 'stock_mission_id', 'stock_mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 23, 'montant_esp', 'montant_esp');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 24, 'montant_cb', 'montant_cb');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('transactions', 25, 'montant_chq', 'montant_chq');

CREATE TABLE IF NOT EXISTS "transactions" (
  "transaction_id" TEXT PRIMARY KEY NOT NULL,
  "date_heure" TEXT,
  "mission_id" TEXT,
  "journee_id" TEXT,
  "user_id" TEXT,
  "mode_paiement" TEXT,
  "paiement_provider" TEXT,
  "paiement_statut" TEXT,
  "sumup_foreign_tx_id" TEXT,
  "source" TEXT,
  "source_id" TEXT,
  "total_catalogue_ttc" TEXT,
  "total_catalogue_ht" TEXT,
  "total_tva" TEXT,
  "total_encaisse_ttc" TEXT,
  "remise_totale" TEXT,
  "motif_remise" TEXT,
  "statut" TEXT,
  "note" TEXT,
  "detail_ticket" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "stock_mission_id" TEXT,
  "montant_esp" TEXT,
  "montant_cb" TEXT,
  "montant_chq" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1,
  "_total_catalogue_ttc_centimes" INTEGER,
  "_total_catalogue_ht_centimes" INTEGER,
  "_total_tva_centimes" INTEGER,
  "_total_encaisse_ttc_centimes" INTEGER,
  "_remise_totale_centimes" INTEGER,
  "_montant_esp_centimes" INTEGER,
  "_montant_cb_centimes" INTEGER,
  "_montant_chq_centimes" INTEGER
);

CREATE INDEX IF NOT EXISTS "idx_transactions_mission_id" ON "transactions"("mission_id");

CREATE INDEX IF NOT EXISTS "idx_transactions_stock_mission_id" ON "transactions"("stock_mission_id");

CREATE INDEX IF NOT EXISTS "idx_transactions_journee_id" ON "transactions"("journee_id");

CREATE INDEX IF NOT EXISTS "idx_transactions_user_id" ON "transactions"("user_id");

CREATE INDEX IF NOT EXISTS "idx_transactions_date_heure" ON "transactions"("date_heure");

CREATE INDEX IF NOT EXISTS "idx_transactions_sumup_foreign_tx_id" ON "transactions"("sumup_foreign_tx_id");

CREATE INDEX IF NOT EXISTS "idx_transactions_paiement_statut" ON "transactions"("paiement_statut");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 0, 'ligne_id', 'ligne_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 1, 'transaction_id', 'transaction_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 2, 'mission_id', 'mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 3, 'journee_id', 'journee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 4, 'sku_id', 'sku_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 5, 'quantite', 'quantite');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 6, 'prix_unitaire_ttc', 'prix_unitaire_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 7, 'prix_unitaire_ht', 'prix_unitaire_ht');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 8, 'taux_tva', 'taux_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 9, 'montant_tva_ligne', 'montant_tva_ligne');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 10, 'total_catalogue_ligne_ttc', 'total_catalogue_ligne_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 11, 'total_catalogue_ligne_ht', 'total_catalogue_ligne_ht');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 12, 'cout_unitaire', 'cout_unitaire');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 13, 'marge_brute_ligne', 'marge_brute_ligne');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 14, 'source', 'source');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 15, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 16, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 17, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 18, 'stock_mission_id', 'stock_mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 19, 'parfum_code', 'parfum_code');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 20, 'parfum_nom', 'parfum_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 21, 'format_cl', 'format_cl');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 22, 'evenement_id', 'evenement_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 23, 'type_vente', 'type_vente');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 24, 'conditionnement', 'conditionnement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 25, 'offre_id', 'offre_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 26, 'offre_libelle', 'offre_libelle');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ventes_lignes', 27, 'statut', 'statut');

CREATE TABLE IF NOT EXISTS "ventes_lignes" (
  "ligne_id" TEXT PRIMARY KEY NOT NULL,
  "transaction_id" TEXT,
  "mission_id" TEXT,
  "journee_id" TEXT,
  "sku_id" TEXT,
  "quantite" TEXT,
  "prix_unitaire_ttc" TEXT,
  "prix_unitaire_ht" TEXT,
  "taux_tva" TEXT,
  "montant_tva_ligne" TEXT,
  "total_catalogue_ligne_ttc" TEXT,
  "total_catalogue_ligne_ht" TEXT,
  "cout_unitaire" TEXT,
  "marge_brute_ligne" TEXT,
  "source" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "stock_mission_id" TEXT,
  "parfum_code" TEXT,
  "parfum_nom" TEXT,
  "format_cl" TEXT,
  "evenement_id" TEXT,
  "type_vente" TEXT,
  "conditionnement" TEXT,
  "offre_id" TEXT,
  "offre_libelle" TEXT,
  "statut" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1,
  "_prix_unitaire_ttc_centimes" INTEGER,
  "_prix_unitaire_ht_centimes" INTEGER,
  "_montant_tva_ligne_centimes" INTEGER,
  "_total_catalogue_ligne_ttc_centimes" INTEGER,
  "_total_catalogue_ligne_ht_centimes" INTEGER,
  "_marge_brute_ligne_centimes" INTEGER
);

CREATE INDEX IF NOT EXISTS "idx_ventes_lignes_transaction_id" ON "ventes_lignes"("transaction_id");

CREATE INDEX IF NOT EXISTS "idx_ventes_lignes_mission_id" ON "ventes_lignes"("mission_id");

CREATE INDEX IF NOT EXISTS "idx_ventes_lignes_stock_mission_id" ON "ventes_lignes"("stock_mission_id");

CREATE INDEX IF NOT EXISTS "idx_ventes_lignes_journee_id" ON "ventes_lignes"("journee_id");

CREATE INDEX IF NOT EXISTS "idx_ventes_lignes_sku_id" ON "ventes_lignes"("sku_id");

CREATE INDEX IF NOT EXISTS "idx_ventes_lignes_offre_id" ON "ventes_lignes"("offre_id");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 0, 'frais_id', 'frais_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 1, 'date', 'date');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 2, 'mission_id', 'mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 3, 'stock_mission_id', 'stock_mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 4, 'journee_id', 'journee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 5, 'categorie', 'categorie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 6, 'libelle', 'libelle');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 7, 'montant_ttc', 'montant_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 8, 'montant_ht', 'montant_ht');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 9, 'taux_tva', 'taux_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 10, 'montant_tva', 'montant_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 11, 'mode_paiement', 'mode_paiement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 12, 'paye_par', 'paye_par');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 13, 'justificatif_url', 'justificatif_url');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 14, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 15, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 16, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 17, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 18, 'evenement_id', 'evenement_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 19, 'categorie_label', 'categorie_label');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 20, 'paye_par', 'paye_par_2');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 21, 'paye_par_nom', 'paye_par_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 22, 'mode_paiement_label', 'mode_paiement_label');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 23, 'user_id', 'user_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('frais', 24, 'source', 'source');

CREATE TABLE IF NOT EXISTS "frais" (
  "frais_id" TEXT PRIMARY KEY NOT NULL,
  "date" TEXT,
  "mission_id" TEXT,
  "stock_mission_id" TEXT,
  "journee_id" TEXT,
  "categorie" TEXT,
  "libelle" TEXT,
  "montant_ttc" TEXT,
  "montant_ht" TEXT,
  "taux_tva" TEXT,
  "montant_tva" TEXT,
  "mode_paiement" TEXT,
  "paye_par" TEXT,
  "justificatif_url" TEXT,
  "statut" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "evenement_id" TEXT,
  "categorie_label" TEXT,
  "paye_par_2" TEXT,
  "paye_par_nom" TEXT,
  "mode_paiement_label" TEXT,
  "user_id" TEXT,
  "source" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1,
  "_montant_ttc_centimes" INTEGER,
  "_montant_ht_centimes" INTEGER,
  "_montant_tva_centimes" INTEGER
);

CREATE INDEX IF NOT EXISTS "idx_frais_mission_id" ON "frais"("mission_id");

CREATE INDEX IF NOT EXISTS "idx_frais_stock_mission_id" ON "frais"("stock_mission_id");

CREATE INDEX IF NOT EXISTS "idx_frais_journee_id" ON "frais"("journee_id");

CREATE INDEX IF NOT EXISTS "idx_frais_date" ON "frais"("date");

CREATE INDEX IF NOT EXISTS "idx_frais_user_id" ON "frais"("user_id");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 0, 'salon_id', 'salon_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 1, 'date_cloture', 'date_cloture');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 2, 'especes_comptees', 'especes_comptees');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 3, 'cb_sumup', 'cb_sumup');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 4, 'autre_paiement', 'autre_paiement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 5, 'total_reel', 'total_reel');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 6, 'total_tickets_calcule', 'total_tickets_calcule');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 7, 'ecart', 'ecart');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 8, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 9, 'stock_mission_id', 'stock_mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 10, 'ca_total_ttc', 'ca_total_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 11, 'total_frais_ttc', 'total_frais_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 12, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 13, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 14, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 15, 'cloture_id', 'cloture_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 16, 'journee_id', 'journee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 17, 'mission_id', 'mission_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clotures_journees', 18, 'date', 'date');

CREATE TABLE IF NOT EXISTS "clotures_journees" (
  "salon_id" TEXT PRIMARY KEY NOT NULL,
  "date_cloture" TEXT,
  "especes_comptees" TEXT,
  "cb_sumup" TEXT,
  "autre_paiement" TEXT,
  "total_reel" TEXT,
  "total_tickets_calcule" TEXT,
  "ecart" TEXT,
  "note" TEXT,
  "stock_mission_id" TEXT,
  "ca_total_ttc" TEXT,
  "total_frais_ttc" TEXT,
  "statut" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "cloture_id" TEXT,
  "journee_id" TEXT,
  "mission_id" TEXT,
  "date" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1,
  "_especes_comptees_centimes" INTEGER,
  "_cb_sumup_centimes" INTEGER,
  "_autre_paiement_centimes" INTEGER,
  "_total_reel_centimes" INTEGER,
  "_total_tickets_calcule_centimes" INTEGER,
  "_ecart_centimes" INTEGER,
  "_ca_total_ttc_centimes" INTEGER,
  "_total_frais_ttc_centimes" INTEGER
);

CREATE INDEX IF NOT EXISTS "idx_clotures_journees_cloture_id" ON "clotures_journees"("cloture_id");

CREATE INDEX IF NOT EXISTS "idx_clotures_journees_mission_id" ON "clotures_journees"("mission_id");

CREATE INDEX IF NOT EXISTS "idx_clotures_journees_stock_mission_id" ON "clotures_journees"("stock_mission_id");

CREATE INDEX IF NOT EXISTS "idx_clotures_journees_journee_id" ON "clotures_journees"("journee_id");

CREATE INDEX IF NOT EXISTS "idx_clotures_journees_date" ON "clotures_journees"("date");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 0, 'client_id', 'client_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 1, 'type_client', 'type_client');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 2, 'nom_commercial', 'nom_commercial');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 3, 'raison_sociale', 'raison_sociale');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 4, 'siren', 'siren');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 5, 'siret', 'siret');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 6, 'email', 'email');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 7, 'telephone', 'telephone');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 8, 'adresse', 'adresse');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 9, 'code_postal', 'code_postal');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 10, 'ville', 'ville');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 11, 'contact_nom', 'contact_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 12, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 13, 'conditions_paiement', 'conditions_paiement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 14, 'remise_habituelle', 'remise_habituelle');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 15, 'source_contact', 'source_contact');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 16, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 17, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('clients', 18, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "clients" (
  "client_id" TEXT PRIMARY KEY NOT NULL,
  "type_client" TEXT,
  "nom_commercial" TEXT,
  "raison_sociale" TEXT,
  "siren" TEXT,
  "siret" TEXT,
  "email" TEXT,
  "telephone" TEXT,
  "adresse" TEXT,
  "code_postal" TEXT,
  "ville" TEXT,
  "contact_nom" TEXT,
  "statut" TEXT,
  "conditions_paiement" TEXT,
  "remise_habituelle" TEXT,
  "source_contact" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_clients_type_client" ON "clients"("type_client");

CREATE INDEX IF NOT EXISTS "idx_clients_statut" ON "clients"("statut");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 0, 'commande_ligne_id', 'commande_ligne_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 1, 'commande_id', 'commande_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 2, 'sku_id', 'sku_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 3, 'quantite', 'quantite');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 4, 'quantite_deposee', 'quantite_deposee');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 5, 'quantite_vendue', 'quantite_vendue');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 6, 'quantite_reprise', 'quantite_reprise');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 7, 'quantite_facturee', 'quantite_facturee');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 8, 'prix_unitaire_ttc', 'prix_unitaire_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 9, 'prix_unitaire_ht', 'prix_unitaire_ht');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 10, 'taux_tva', 'taux_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 11, 'total_ligne_ttc', 'total_ligne_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 12, 'total_ligne_ht', 'total_ligne_ht');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 13, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 14, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro_lignes', 15, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "commandes_pro_lignes" (
  "commande_ligne_id" TEXT PRIMARY KEY NOT NULL,
  "commande_id" TEXT,
  "sku_id" TEXT,
  "quantite" TEXT,
  "quantite_deposee" TEXT,
  "quantite_vendue" TEXT,
  "quantite_reprise" TEXT,
  "quantite_facturee" TEXT,
  "prix_unitaire_ttc" TEXT,
  "prix_unitaire_ht" TEXT,
  "taux_tva" TEXT,
  "total_ligne_ttc" TEXT,
  "total_ligne_ht" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1,
  "_prix_unitaire_ttc_centimes" INTEGER,
  "_prix_unitaire_ht_centimes" INTEGER,
  "_total_ligne_ttc_centimes" INTEGER,
  "_total_ligne_ht_centimes" INTEGER
);

CREATE INDEX IF NOT EXISTS "idx_commandes_pro_lignes_commande_id" ON "commandes_pro_lignes"("commande_id");

CREATE INDEX IF NOT EXISTS "idx_commandes_pro_lignes_sku_id" ON "commandes_pro_lignes"("sku_id");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 0, 'commande_id', 'commande_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 1, 'client_id', 'client_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 2, 'type_operation', 'type_operation');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 3, 'date_commande', 'date_commande');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 4, 'date_livraison_prevue', 'date_livraison_prevue');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 5, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 6, 'montant_total_ttc', 'montant_total_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 7, 'montant_total_ht', 'montant_total_ht');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 8, 'taux_tva', 'taux_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 9, 'montant_tva', 'montant_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 10, 'mode_paiement', 'mode_paiement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 11, 'paiement_statut', 'paiement_statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 12, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 13, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('commandes_pro', 14, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "commandes_pro" (
  "commande_id" TEXT PRIMARY KEY NOT NULL,
  "client_id" TEXT,
  "type_operation" TEXT,
  "date_commande" TEXT,
  "date_livraison_prevue" TEXT,
  "statut" TEXT,
  "montant_total_ttc" TEXT,
  "montant_total_ht" TEXT,
  "taux_tva" TEXT,
  "montant_tva" TEXT,
  "mode_paiement" TEXT,
  "paiement_statut" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1,
  "_montant_total_ttc_centimes" INTEGER,
  "_montant_total_ht_centimes" INTEGER,
  "_montant_tva_centimes" INTEGER
);

CREATE INDEX IF NOT EXISTS "idx_commandes_pro_client_id" ON "commandes_pro"("client_id");

CREATE INDEX IF NOT EXISTS "idx_commandes_pro_statut" ON "commandes_pro"("statut");

CREATE INDEX IF NOT EXISTS "idx_commandes_pro_date_commande" ON "commandes_pro"("date_commande");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 0, 'document_id', 'document_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 1, 'type_document', 'type_document');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 2, 'client_id', 'client_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 3, 'commande_id', 'commande_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 4, 'numero_document', 'numero_document');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 5, 'date_document', 'date_document');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 6, 'date_echeance', 'date_echeance');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 7, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 8, 'prestataire', 'prestataire');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 9, 'prestataire_document_id', 'prestataire_document_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 10, 'pdf_url', 'pdf_url');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 11, 'montant_ttc', 'montant_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 12, 'montant_ht', 'montant_ht');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 13, 'taux_tva', 'taux_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 14, 'montant_tva', 'montant_tva');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 15, 'email_envoye_at', 'email_envoye_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 16, 'prestataire_payload_json', 'prestataire_payload_json');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 17, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 18, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('documents', 19, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "documents" (
  "document_id" TEXT PRIMARY KEY NOT NULL,
  "type_document" TEXT,
  "client_id" TEXT,
  "commande_id" TEXT,
  "numero_document" TEXT,
  "date_document" TEXT,
  "date_echeance" TEXT,
  "statut" TEXT,
  "prestataire" TEXT,
  "prestataire_document_id" TEXT,
  "pdf_url" TEXT,
  "montant_ttc" TEXT,
  "montant_ht" TEXT,
  "taux_tva" TEXT,
  "montant_tva" TEXT,
  "email_envoye_at" TEXT,
  "prestataire_payload_json" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1,
  "_montant_ttc_centimes" INTEGER,
  "_montant_ht_centimes" INTEGER,
  "_montant_tva_centimes" INTEGER
);

CREATE INDEX IF NOT EXISTS "idx_documents_client_id" ON "documents"("client_id");

CREATE INDEX IF NOT EXISTS "idx_documents_commande_id" ON "documents"("commande_id");

CREATE INDEX IF NOT EXISTS "idx_documents_statut" ON "documents"("statut");

CREATE INDEX IF NOT EXISTS "idx_documents_date_document" ON "documents"("date_document");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('referentiel', 0, 'client_type', 'client_type');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('referentiel', 1, 'client_statut', 'client_statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('referentiel', 2, 'commande_type_operation', 'commande_type_operation');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('referentiel', 3, 'commande_statut', 'commande_statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('referentiel', 4, 'paiement_statut', 'paiement_statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('referentiel', 5, 'document_type', 'document_type');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('referentiel', 6, 'document_statut', 'document_statut');

CREATE TABLE IF NOT EXISTS "referentiel" (
  "_source_record_key" TEXT PRIMARY KEY NOT NULL,
  "client_type" TEXT,
  "client_statut" TEXT,
  "commande_type_operation" TEXT,
  "commande_statut" TEXT,
  "paiement_statut" TEXT,
  "document_type" TEXT,
  "document_statut" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 0, 'recette_id', 'recette_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 1, 'nom', 'nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 2, 'parfum_code', 'parfum_code');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 3, 'parfum_nom', 'parfum_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 4, 'version', 'version');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 5, 'annee_reference', 'annee_reference');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 6, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 7, 'type_recette', 'type_recette');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 8, 'description', 'description');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 9, 'volume_reference_l', 'volume_reference_l');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 10, 'sucre_cible_g_l', 'sucre_cible_g_l');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 11, 'dilution_cible_pct', 'dilution_cible_pct');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 12, 'volume_final_cible_l', 'volume_final_cible_l');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 13, 'temps_maceration_jours', 'temps_maceration_jours');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 14, 'niveau_sucre_note', 'niveau_sucre_note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 15, 'sirop_note', 'sirop_note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 16, 'fabrication_note', 'fabrication_note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 17, 'degustation_note', 'degustation_note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 18, 'recette_source_id', 'recette_source_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 19, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes', 20, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "recettes" (
  "recette_id" TEXT PRIMARY KEY NOT NULL,
  "nom" TEXT,
  "parfum_code" TEXT,
  "parfum_nom" TEXT,
  "version" TEXT,
  "annee_reference" TEXT,
  "statut" TEXT,
  "type_recette" TEXT,
  "description" TEXT,
  "volume_reference_l" TEXT,
  "sucre_cible_g_l" TEXT,
  "dilution_cible_pct" TEXT,
  "volume_final_cible_l" TEXT,
  "temps_maceration_jours" TEXT,
  "niveau_sucre_note" TEXT,
  "sirop_note" TEXT,
  "fabrication_note" TEXT,
  "degustation_note" TEXT,
  "recette_source_id" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_recettes_parfum_code" ON "recettes"("parfum_code");

CREATE INDEX IF NOT EXISTS "idx_recettes_statut" ON "recettes"("statut");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 0, 'recette_ingredient_id', 'recette_ingredient_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 1, 'recette_id', 'recette_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 2, 'ingredient_id', 'ingredient_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 3, 'nom_ingredient', 'nom_ingredient');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 4, 'categorie', 'categorie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 5, 'quantite_par_litre_rhum', 'quantite_par_litre_rhum');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 6, 'unite', 'unite');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 7, 'ordre_affichage', 'ordre_affichage');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 8, 'obligatoire', 'obligatoire');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 9, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 10, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('recettes_ingredients', 11, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "recettes_ingredients" (
  "recette_ingredient_id" TEXT PRIMARY KEY NOT NULL,
  "recette_id" TEXT,
  "ingredient_id" TEXT,
  "nom_ingredient" TEXT,
  "categorie" TEXT,
  "quantite_par_litre_rhum" TEXT,
  "unite" TEXT,
  "ordre_affichage" TEXT,
  "obligatoire" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_recettes_ingredients_recette_id" ON "recettes_ingredients"("recette_id");

CREATE INDEX IF NOT EXISTS "idx_recettes_ingredients_ingredient_id" ON "recettes_ingredients"("ingredient_id");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 0, 'ingredient_id', 'ingredient_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 1, 'nom', 'nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 2, 'categorie', 'categorie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 3, 'unite_defaut', 'unite_defaut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 4, 'fournisseur_defaut', 'fournisseur_defaut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 5, 'cout_unitaire_estime', 'cout_unitaire_estime');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 6, 'actif', 'actif');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 7, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 8, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('ingredients', 9, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "ingredients" (
  "ingredient_id" TEXT PRIMARY KEY NOT NULL,
  "nom" TEXT,
  "categorie" TEXT,
  "unite_defaut" TEXT,
  "fournisseur_defaut" TEXT,
  "cout_unitaire_estime" TEXT,
  "actif" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_ingredients_categorie" ON "ingredients"("categorie");

CREATE INDEX IF NOT EXISTS "idx_ingredients_actif" ON "ingredients"("actif");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 0, 'cuvee_id', 'cuvee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 1, 'recette_id', 'recette_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 2, 'recette_source_id', 'recette_source_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 3, 'nom', 'nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 4, 'parfum_code', 'parfum_code');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 5, 'parfum_nom', 'parfum_nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 6, 'version', 'version');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 7, 'annee_production', 'annee_production');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 8, 'type_cuvee', 'type_cuvee');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 9, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 10, 'date_lancement', 'date_lancement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 11, 'date_filtration', 'date_filtration');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 12, 'date_mise_bouteille', 'date_mise_bouteille');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 13, 'volume_rhum_l', 'volume_rhum_l');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 14, 'volume_final_estime_l', 'volume_final_estime_l');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 15, 'volume_final_reel_l', 'volume_final_reel_l');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 16, 'dilution_pct_estimee', 'dilution_pct_estimee');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 17, 'dilution_pct_reelle', 'dilution_pct_reelle');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 18, 'pertes_l', 'pertes_l');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 19, 'nombre_bouteilles_50', 'nombre_bouteilles_50');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 20, 'nombre_bouteilles_20', 'nombre_bouteilles_20');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 21, 'nombre_bouteilles_total', 'nombre_bouteilles_total');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 22, 'cout_ingredients_specifiques', 'cout_ingredients_specifiques');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 23, 'cout_matieres_globales', 'cout_matieres_globales');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 24, 'cout_total', 'cout_total');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 25, 'cout_unitaire_50_estime', 'cout_unitaire_50_estime');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 26, 'cout_unitaire_20_estime', 'cout_unitaire_20_estime');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 27, 'prix_vente_50_ttc', 'prix_vente_50_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 28, 'prix_vente_20_ttc', 'prix_vente_20_ttc');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 29, 'marge_brute_50_estimee', 'marge_brute_50_estimee');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 30, 'marge_brute_20_estimee', 'marge_brute_20_estimee');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 31, 'note_fabrication', 'note_fabrication');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 32, 'note_degustation', 'note_degustation');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 33, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 34, 'updated_at', 'updated_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees', 35, 'closed_at', 'closed_at');

CREATE TABLE IF NOT EXISTS "cuvees" (
  "cuvee_id" TEXT PRIMARY KEY NOT NULL,
  "recette_id" TEXT,
  "recette_source_id" TEXT,
  "nom" TEXT,
  "parfum_code" TEXT,
  "parfum_nom" TEXT,
  "version" TEXT,
  "annee_production" TEXT,
  "type_cuvee" TEXT,
  "statut" TEXT,
  "date_lancement" TEXT,
  "date_filtration" TEXT,
  "date_mise_bouteille" TEXT,
  "volume_rhum_l" TEXT,
  "volume_final_estime_l" TEXT,
  "volume_final_reel_l" TEXT,
  "dilution_pct_estimee" TEXT,
  "dilution_pct_reelle" TEXT,
  "pertes_l" TEXT,
  "nombre_bouteilles_50" TEXT,
  "nombre_bouteilles_20" TEXT,
  "nombre_bouteilles_total" TEXT,
  "cout_ingredients_specifiques" TEXT,
  "cout_matieres_globales" TEXT,
  "cout_total" TEXT,
  "cout_unitaire_50_estime" TEXT,
  "cout_unitaire_20_estime" TEXT,
  "prix_vente_50_ttc" TEXT,
  "prix_vente_20_ttc" TEXT,
  "marge_brute_50_estimee" TEXT,
  "marge_brute_20_estimee" TEXT,
  "note_fabrication" TEXT,
  "note_degustation" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "closed_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_cuvees_recette_id" ON "cuvees"("recette_id");

CREATE INDEX IF NOT EXISTS "idx_cuvees_statut" ON "cuvees"("statut");

CREATE INDEX IF NOT EXISTS "idx_cuvees_date_lancement" ON "cuvees"("date_lancement");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 0, 'cuvee_ingredient_id', 'cuvee_ingredient_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 1, 'cuvee_id', 'cuvee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 2, 'ingredient_id', 'ingredient_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 3, 'nom_ingredient', 'nom_ingredient');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 4, 'categorie', 'categorie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 5, 'quantite_prevue', 'quantite_prevue');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 6, 'quantite_reelle', 'quantite_reelle');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 7, 'unite', 'unite');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 8, 'cout_total_reel', 'cout_total_reel');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 9, 'fournisseur', 'fournisseur');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 10, 'date_achat', 'date_achat');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 11, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 12, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_ingredients_reels', 13, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "cuvees_ingredients_reels" (
  "cuvee_ingredient_id" TEXT PRIMARY KEY NOT NULL,
  "cuvee_id" TEXT,
  "ingredient_id" TEXT,
  "nom_ingredient" TEXT,
  "categorie" TEXT,
  "quantite_prevue" TEXT,
  "quantite_reelle" TEXT,
  "unite" TEXT,
  "cout_total_reel" TEXT,
  "fournisseur" TEXT,
  "date_achat" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_cuvees_ingredients_reels_cuvee_id" ON "cuvees_ingredients_reels"("cuvee_id");

CREATE INDEX IF NOT EXISTS "idx_cuvees_ingredients_reels_ingredient_id" ON "cuvees_ingredients_reels"("ingredient_id");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_premieres', 0, 'matiere_id', 'matiere_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_premieres', 1, 'nom', 'nom');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_premieres', 2, 'categorie', 'categorie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_premieres', 3, 'unite_stock', 'unite_stock');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_premieres', 4, 'actif', 'actif');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_premieres', 5, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_premieres', 6, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_premieres', 7, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "matieres_premieres" (
  "matiere_id" TEXT PRIMARY KEY NOT NULL,
  "nom" TEXT,
  "categorie" TEXT,
  "unite_stock" TEXT,
  "actif" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_matieres_premieres_categorie" ON "matieres_premieres"("categorie");

CREATE INDEX IF NOT EXISTS "idx_matieres_premieres_actif" ON "matieres_premieres"("actif");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 0, 'lot_id', 'lot_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 1, 'matiere_id', 'matiere_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 2, 'nom_lot', 'nom_lot');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 3, 'categorie', 'categorie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 4, 'fournisseur', 'fournisseur');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 5, 'date_achat', 'date_achat');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 6, 'quantite_initiale', 'quantite_initiale');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 7, 'quantite_restante', 'quantite_restante');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 8, 'unite', 'unite');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 9, 'cout_total', 'cout_total');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 10, 'cout_unitaire', 'cout_unitaire');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 11, 'statut', 'statut');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 12, 'facture_reference', 'facture_reference');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 13, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 14, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('matieres_lots', 15, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "matieres_lots" (
  "lot_id" TEXT PRIMARY KEY NOT NULL,
  "matiere_id" TEXT,
  "nom_lot" TEXT,
  "categorie" TEXT,
  "fournisseur" TEXT,
  "date_achat" TEXT,
  "quantite_initiale" TEXT,
  "quantite_restante" TEXT,
  "unite" TEXT,
  "cout_total" TEXT,
  "cout_unitaire" TEXT,
  "statut" TEXT,
  "facture_reference" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_matieres_lots_matiere_id" ON "matieres_lots"("matiere_id");

CREATE INDEX IF NOT EXISTS "idx_matieres_lots_statut" ON "matieres_lots"("statut");

CREATE INDEX IF NOT EXISTS "idx_matieres_lots_date_achat" ON "matieres_lots"("date_achat");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 0, 'conso_id', 'conso_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 1, 'cuvee_id', 'cuvee_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 2, 'lot_id', 'lot_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 3, 'matiere_id', 'matiere_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 4, 'nom_matiere', 'nom_matiere');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 5, 'categorie', 'categorie');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 6, 'quantite_consommee', 'quantite_consommee');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 7, 'unite', 'unite');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 8, 'cout_unitaire_snapshot', 'cout_unitaire_snapshot');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 9, 'cout_total_impute', 'cout_total_impute');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 10, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 11, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('cuvees_matieres_consommees', 12, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "cuvees_matieres_consommees" (
  "conso_id" TEXT PRIMARY KEY NOT NULL,
  "cuvee_id" TEXT,
  "lot_id" TEXT,
  "matiere_id" TEXT,
  "nom_matiere" TEXT,
  "categorie" TEXT,
  "quantite_consommee" TEXT,
  "unite" TEXT,
  "cout_unitaire_snapshot" TEXT,
  "cout_total_impute" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_cuvees_matieres_consommees_cuvee_id" ON "cuvees_matieres_consommees"("cuvee_id");

CREATE INDEX IF NOT EXISTS "idx_cuvees_matieres_consommees_lot_id" ON "cuvees_matieres_consommees"("lot_id");

CREATE INDEX IF NOT EXISTS "idx_cuvees_matieres_consommees_matiere_id" ON "cuvees_matieres_consommees"("matiere_id");

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 0, 'mouvement_matiere_id', 'mouvement_matiere_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 1, 'lot_id', 'lot_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 2, 'matiere_id', 'matiere_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 3, 'type_mouvement', 'type_mouvement');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 4, 'source_type', 'source_type');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 5, 'source_id', 'source_id');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 6, 'quantite', 'quantite');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 7, 'unite', 'unite');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 8, 'cout_unitaire_snapshot', 'cout_unitaire_snapshot');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 9, 'note', 'note');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 10, 'created_at', 'created_at');

INSERT OR IGNORE INTO source_column_map(sheet_name, ordinal, source_header, target_column) VALUES ('mouvements_matieres', 11, 'updated_at', 'updated_at');

CREATE TABLE IF NOT EXISTS "mouvements_matieres" (
  "mouvement_matiere_id" TEXT PRIMARY KEY NOT NULL,
  "lot_id" TEXT,
  "matiere_id" TEXT,
  "type_mouvement" TEXT,
  "source_type" TEXT,
  "source_id" TEXT,
  "quantite" TEXT,
  "unite" TEXT,
  "cout_unitaire_snapshot" TEXT,
  "note" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "_source_row_number" INTEGER NOT NULL,
  "_source_values_json" TEXT NOT NULL CHECK (json_valid("_source_values_json")),
  "_source_import_id" TEXT NOT NULL,
  "_revision" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS "idx_mouvements_matieres_lot_id" ON "mouvements_matieres"("lot_id");

CREATE INDEX IF NOT EXISTS "idx_mouvements_matieres_matiere_id" ON "mouvements_matieres"("matiere_id");

CREATE INDEX IF NOT EXISTS "idx_mouvements_matieres_source_id" ON "mouvements_matieres"("source_id");

CREATE INDEX IF NOT EXISTS "idx_mouvements_matieres_created_at" ON "mouvements_matieres"("created_at");

CREATE INDEX IF NOT EXISTS idx_ventes_lignes_transaction ON ventes_lignes(transaction_id);

CREATE INDEX IF NOT EXISTS idx_mouvements_stock_sumup_ref ON mouvements_stock(transaction_id, ligne_id);
