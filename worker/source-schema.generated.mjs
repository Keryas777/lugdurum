// Généré par npm run generate:v3:schema à partir de l’inventaire réel des onglets.
export const SOURCE_TABLES = Object.freeze({
  "utilisateurs": {
    "keyField": "user_id",
    "columns": [
      "user_id",
      "nom",
      "email",
      "role",
      "actif",
      "note"
    ]
  },
  "catalogue": {
    "keyField": "sku_id",
    "columns": [
      "sku_id",
      "parfum_code",
      "parfum_nom",
      "format_cl",
      "gamme_tarif",
      "vendable_seul",
      "composable_coffret",
      "cout_revient",
      "actif",
      "ordre_affichage",
      "note"
    ]
  },
  "offres_vente": {
    "keyField": "offre_id",
    "columns": [
      "offre_id",
      "libelle",
      "type_offre",
      "format_cl",
      "gamme_tarif",
      "quantite_bouteilles",
      "prix_ttc",
      "prix_ht",
      "taux_tva",
      "regime_tva",
      "actif",
      "ordre_affichage",
      "supplement_parfum_code",
      "supplement_unitaire_ttc",
      "note"
    ]
  },
  "inscriptions_evenements": {
    "keyField": "inscription_id",
    "columns": [
      "inscription_id",
      "nom",
      "type_evenement",
      "date_debut",
      "date_fin",
      "horaires",
      "mise_en_place",
      "ville",
      "lieu",
      "adresse",
      "statut",
      "prix_emplacement",
      "dossier_envoye",
      "date_dossier_envoye",
      "acceptation",
      "date_acceptation",
      "paiement_statut",
      "paiement_statut_label",
      "caution",
      "table_fournie",
      "barnum_fourni",
      "chaises_fournies",
      "eclairage_fourni",
      "electricite_fournie",
      "responsable_user_id",
      "contact_nom",
      "contact_mail",
      "contact_tel",
      "commentaire",
      "evenement_id",
      "vendeurs_prevus",
      "vendeurs_prevus_noms",
      "created_at",
      "updated_at",
      "type_evenement_label",
      "responsable_nom",
      "calendar_event_id",
      "calendar_statut",
      "calendar_payload",
      "source"
    ]
  },
  "missions_vente": {
    "keyField": "mission_id",
    "columns": [
      "mission_id",
      "inscription_id",
      "nom",
      "date_debut",
      "date_fin",
      "lieu",
      "ville",
      "adresse",
      "horaires",
      "mise_en_place",
      "type_evenement",
      "type_evenement_label",
      "duree_type",
      "statut",
      "vendeurs_prevus",
      "vendeurs_prevus_noms",
      "responsable_user_id",
      "note",
      "created_at",
      "updated_at",
      "responsable_nom",
      "source"
    ]
  },
  "journees_vente": {
    "keyField": "journee_id",
    "columns": [
      "journee_id",
      "mission_id",
      "stock_mission_id",
      "date",
      "jour_label",
      "statut",
      "meteo",
      "affluence_ressentie",
      "note",
      "started_at",
      "closed_at",
      "created_at",
      "updated_at",
      "evenement_id",
      "ca_total_ttc",
      "total_frais_ttc",
      "source",
      "cloture_id",
      "vendeurs_autorises"
    ]
  },
  "missions_stock": {
    "keyField": "mission_id",
    "columns": [
      "mission_id",
      "nom",
      "date_debut",
      "date_fin",
      "statut",
      "stock_prepare",
      "responsable_user_id",
      "journees_count",
      "note",
      "created_at",
      "updated_at",
      "evenement_id",
      "total_bouteilles_preparees",
      "total_50cl_prepare",
      "total_20cl_prepare",
      "parfums_prepare_count",
      "ca_total_ttc",
      "total_frais_ttc",
      "source",
      "closed_at",
      "stock_initial_total",
      "stock_vendu_total",
      "stock_theorique_total",
      "stock_compte_total",
      "stock_ecart_total"
    ]
  },
  "mouvements_stock": {
    "keyField": "mouvement_stock_id",
    "columns": [
      "mission_id",
      "nom",
      "date_debut",
      "date_fin",
      "statut",
      "stock_prepare",
      "total_bouteilles_preparees",
      "total_50cl_prepare",
      "total_20cl_prepare",
      "parfums_prepare_count",
      "journees_count",
      "responsable_user_id",
      "note",
      "created_at",
      "updated_at",
      "mouvement_stock_id",
      "date_heure",
      "stock_mission_id",
      "journee_id",
      "type_mouvement",
      "sens",
      "sku_id",
      "parfum_code",
      "parfum_nom",
      "format_cl",
      "quantite",
      "source",
      "user_id",
      "source_id",
      "transaction_id",
      "ligne_id",
      "evenement_id",
      "ca_total_ttc",
      "total_frais_ttc",
      "closed_at",
      "source_type",
      "quantite_theorique",
      "ecart",
      "from_journee_id",
      "to_journee_id"
    ]
  },
  "listes": {
    "keyField": null,
    "columns": [
      "liste_type",
      "valeur",
      "code",
      "actif",
      "ordre",
      "note"
    ]
  },
  "transactions": {
    "keyField": "transaction_id",
    "columns": [
      "transaction_id",
      "date_heure",
      "mission_id",
      "journee_id",
      "user_id",
      "mode_paiement",
      "paiement_provider",
      "paiement_statut",
      "sumup_foreign_tx_id",
      "source",
      "source_id",
      "total_catalogue_ttc",
      "total_catalogue_ht",
      "total_tva",
      "total_encaisse_ttc",
      "remise_totale",
      "motif_remise",
      "statut",
      "note",
      "detail_ticket",
      "created_at",
      "updated_at",
      "stock_mission_id",
      "montant_esp",
      "montant_cb",
      "montant_chq"
    ]
  },
  "ventes_lignes": {
    "keyField": "ligne_id",
    "columns": [
      "ligne_id",
      "transaction_id",
      "mission_id",
      "journee_id",
      "sku_id",
      "quantite",
      "prix_unitaire_ttc",
      "prix_unitaire_ht",
      "taux_tva",
      "montant_tva_ligne",
      "total_catalogue_ligne_ttc",
      "total_catalogue_ligne_ht",
      "cout_unitaire",
      "marge_brute_ligne",
      "source",
      "note",
      "created_at",
      "updated_at",
      "stock_mission_id",
      "parfum_code",
      "parfum_nom",
      "format_cl",
      "evenement_id",
      "type_vente",
      "conditionnement",
      "offre_id",
      "offre_libelle",
      "statut"
    ]
  },
  "frais": {
    "keyField": "frais_id",
    "columns": [
      "frais_id",
      "date",
      "mission_id",
      "stock_mission_id",
      "journee_id",
      "categorie",
      "libelle",
      "montant_ttc",
      "montant_ht",
      "taux_tva",
      "montant_tva",
      "mode_paiement",
      "paye_par",
      "justificatif_url",
      "statut",
      "note",
      "created_at",
      "updated_at",
      "evenement_id",
      "categorie_label",
      "paye_par_2",
      "paye_par_nom",
      "mode_paiement_label",
      "user_id",
      "source"
    ]
  },
  "clotures_journees": {
    "keyField": "salon_id",
    "columns": [
      "salon_id",
      "date_cloture",
      "especes_comptees",
      "cb_sumup",
      "autre_paiement",
      "total_reel",
      "total_tickets_calcule",
      "ecart",
      "note",
      "stock_mission_id",
      "ca_total_ttc",
      "total_frais_ttc",
      "statut",
      "created_at",
      "updated_at",
      "cloture_id",
      "journee_id",
      "mission_id",
      "date"
    ]
  },
  "clients": {
    "keyField": "client_id",
    "columns": [
      "client_id",
      "type_client",
      "nom_commercial",
      "raison_sociale",
      "siren",
      "siret",
      "email",
      "telephone",
      "adresse",
      "code_postal",
      "ville",
      "contact_nom",
      "statut",
      "conditions_paiement",
      "remise_habituelle",
      "source_contact",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "commandes_pro_lignes": {
    "keyField": "commande_ligne_id",
    "columns": [
      "commande_ligne_id",
      "commande_id",
      "sku_id",
      "quantite",
      "quantite_deposee",
      "quantite_vendue",
      "quantite_reprise",
      "quantite_facturee",
      "prix_unitaire_ttc",
      "prix_unitaire_ht",
      "taux_tva",
      "total_ligne_ttc",
      "total_ligne_ht",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "commandes_pro": {
    "keyField": "commande_id",
    "columns": [
      "commande_id",
      "client_id",
      "type_operation",
      "date_commande",
      "date_livraison_prevue",
      "statut",
      "montant_total_ttc",
      "montant_total_ht",
      "taux_tva",
      "montant_tva",
      "mode_paiement",
      "paiement_statut",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "documents": {
    "keyField": "document_id",
    "columns": [
      "document_id",
      "type_document",
      "client_id",
      "commande_id",
      "numero_document",
      "date_document",
      "date_echeance",
      "statut",
      "prestataire",
      "prestataire_document_id",
      "pdf_url",
      "montant_ttc",
      "montant_ht",
      "taux_tva",
      "montant_tva",
      "email_envoye_at",
      "prestataire_payload_json",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "referentiel": {
    "keyField": null,
    "columns": [
      "client_type",
      "client_statut",
      "commande_type_operation",
      "commande_statut",
      "paiement_statut",
      "document_type",
      "document_statut"
    ]
  },
  "recettes": {
    "keyField": "recette_id",
    "columns": [
      "recette_id",
      "nom",
      "parfum_code",
      "parfum_nom",
      "version",
      "annee_reference",
      "statut",
      "type_recette",
      "description",
      "volume_reference_l",
      "sucre_cible_g_l",
      "dilution_cible_pct",
      "volume_final_cible_l",
      "temps_maceration_jours",
      "niveau_sucre_note",
      "sirop_note",
      "fabrication_note",
      "degustation_note",
      "recette_source_id",
      "created_at",
      "updated_at"
    ]
  },
  "recettes_ingredients": {
    "keyField": "recette_ingredient_id",
    "columns": [
      "recette_ingredient_id",
      "recette_id",
      "ingredient_id",
      "nom_ingredient",
      "categorie",
      "quantite_par_litre_rhum",
      "unite",
      "ordre_affichage",
      "obligatoire",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "ingredients": {
    "keyField": "ingredient_id",
    "columns": [
      "ingredient_id",
      "nom",
      "categorie",
      "unite_defaut",
      "fournisseur_defaut",
      "cout_unitaire_estime",
      "actif",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "cuvees": {
    "keyField": "cuvee_id",
    "columns": [
      "cuvee_id",
      "recette_id",
      "recette_source_id",
      "nom",
      "parfum_code",
      "parfum_nom",
      "version",
      "annee_production",
      "type_cuvee",
      "statut",
      "date_lancement",
      "date_filtration",
      "date_mise_bouteille",
      "volume_rhum_l",
      "volume_final_estime_l",
      "volume_final_reel_l",
      "dilution_pct_estimee",
      "dilution_pct_reelle",
      "pertes_l",
      "nombre_bouteilles_50",
      "nombre_bouteilles_20",
      "nombre_bouteilles_total",
      "cout_ingredients_specifiques",
      "cout_matieres_globales",
      "cout_total",
      "cout_unitaire_50_estime",
      "cout_unitaire_20_estime",
      "prix_vente_50_ttc",
      "prix_vente_20_ttc",
      "marge_brute_50_estimee",
      "marge_brute_20_estimee",
      "note_fabrication",
      "note_degustation",
      "created_at",
      "updated_at",
      "closed_at"
    ]
  },
  "cuvees_ingredients_reels": {
    "keyField": "cuvee_ingredient_id",
    "columns": [
      "cuvee_ingredient_id",
      "cuvee_id",
      "ingredient_id",
      "nom_ingredient",
      "categorie",
      "quantite_prevue",
      "quantite_reelle",
      "unite",
      "cout_total_reel",
      "fournisseur",
      "date_achat",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "matieres_premieres": {
    "keyField": "matiere_id",
    "columns": [
      "matiere_id",
      "nom",
      "categorie",
      "unite_stock",
      "actif",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "matieres_lots": {
    "keyField": "lot_id",
    "columns": [
      "lot_id",
      "matiere_id",
      "nom_lot",
      "categorie",
      "fournisseur",
      "date_achat",
      "quantite_initiale",
      "quantite_restante",
      "unite",
      "cout_total",
      "cout_unitaire",
      "statut",
      "facture_reference",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "cuvees_matieres_consommees": {
    "keyField": "conso_id",
    "columns": [
      "conso_id",
      "cuvee_id",
      "lot_id",
      "matiere_id",
      "nom_matiere",
      "categorie",
      "quantite_consommee",
      "unite",
      "cout_unitaire_snapshot",
      "cout_total_impute",
      "note",
      "created_at",
      "updated_at"
    ]
  },
  "mouvements_matieres": {
    "keyField": "mouvement_matiere_id",
    "columns": [
      "mouvement_matiere_id",
      "lot_id",
      "matiere_id",
      "type_mouvement",
      "source_type",
      "source_id",
      "quantite",
      "unite",
      "cout_unitaire_snapshot",
      "note",
      "created_at",
      "updated_at"
    ]
  }
});
export const SPECIAL_SOURCE_SHEETS = Object.freeze([
  {
    "name": "ventes_site_wix",
    "keyField": "vente_site_id",
    "columns": [
      {
        "header": "vente_site_id",
        "target": "vente_site_id",
        "ordinal": 0
      },
      {
        "header": "commande_wix_id",
        "target": "commande_wix_id",
        "ordinal": 1
      },
      {
        "header": "numero_commande",
        "target": "numero_commande",
        "ordinal": 2
      },
      {
        "header": "date_commande",
        "target": "date_commande",
        "ordinal": 3
      },
      {
        "header": "statut_commande",
        "target": "statut_commande",
        "ordinal": 4
      },
      {
        "header": "statut_paiement",
        "target": "statut_paiement",
        "ordinal": 5
      },
      {
        "header": "devise",
        "target": "devise",
        "ordinal": 6
      },
      {
        "header": "montant_total_ttc",
        "target": "montant_total_ttc",
        "ordinal": 7
      },
      {
        "header": "montant_produits_ttc",
        "target": "montant_produits_ttc",
        "ordinal": 8
      },
      {
        "header": "frais_port_client_ttc",
        "target": "frais_port_client_ttc",
        "ordinal": 9
      },
      {
        "header": "cout_expedition_boxtal_ttc",
        "target": "cout_expedition_boxtal_ttc",
        "ordinal": 10
      },
      {
        "header": "remise_ttc",
        "target": "remise_ttc",
        "ordinal": 11
      },
      {
        "header": "montant_tva_ttc",
        "target": "montant_tva_ttc",
        "ordinal": 12
      },
      {
        "header": "montant_regle_ttc",
        "target": "montant_regle_ttc",
        "ordinal": 13
      },
      {
        "header": "montant_rembourse_ttc",
        "target": "montant_rembourse_ttc",
        "ordinal": 14
      },
      {
        "header": "mode_reglement",
        "target": "mode_reglement",
        "ordinal": 15
      },
      {
        "header": "client_prenom",
        "target": "client_prenom",
        "ordinal": 16
      },
      {
        "header": "client_nom",
        "target": "client_nom",
        "ordinal": 17
      },
      {
        "header": "adresse_livraison_ligne1",
        "target": "adresse_livraison_ligne1",
        "ordinal": 18
      },
      {
        "header": "adresse_livraison_ligne2",
        "target": "adresse_livraison_ligne2",
        "ordinal": 19
      },
      {
        "header": "code_postal_livraison",
        "target": "code_postal_livraison",
        "ordinal": 20
      },
      {
        "header": "ville_livraison",
        "target": "ville_livraison",
        "ordinal": 21
      },
      {
        "header": "pays_livraison",
        "target": "pays_livraison",
        "ordinal": 22
      },
      {
        "header": "ligne_externe_id",
        "target": "ligne_externe_id",
        "ordinal": 23
      },
      {
        "header": "sku",
        "target": "sku",
        "ordinal": 24
      },
      {
        "header": "sku_wix",
        "target": "sku_wix",
        "ordinal": 25
      },
      {
        "header": "produit",
        "target": "produit",
        "ordinal": 26
      },
      {
        "header": "options_produit_wix",
        "target": "options_produit_wix",
        "ordinal": 27
      },
      {
        "header": "quantite",
        "target": "quantite",
        "ordinal": 28
      },
      {
        "header": "montant_ligne_ttc",
        "target": "montant_ligne_ttc",
        "ordinal": 29
      },
      {
        "header": "source_import",
        "target": "source_import",
        "ordinal": 30
      },
      {
        "header": "fichier_import",
        "target": "fichier_import",
        "ordinal": 31
      },
      {
        "header": "imported_at",
        "target": "imported_at",
        "ordinal": 32
      }
    ],
    "canonicalTables": [
      "wix_orders",
      "wix_order_lines"
    ]
  }
]);
export const MONEY_FIELDS = Object.freeze({
  "offres_vente": [
    "prix_ttc",
    "prix_ht",
    "supplement_unitaire_ttc"
  ],
  "transactions": [
    "total_catalogue_ttc",
    "total_catalogue_ht",
    "total_tva",
    "total_encaisse_ttc",
    "remise_totale",
    "montant_esp",
    "montant_cb",
    "montant_chq"
  ],
  "ventes_lignes": [
    "prix_unitaire_ttc",
    "prix_unitaire_ht",
    "montant_tva_ligne",
    "total_catalogue_ligne_ttc",
    "total_catalogue_ligne_ht",
    "marge_brute_ligne"
  ],
  "frais": [
    "montant_ttc",
    "montant_ht",
    "montant_tva"
  ],
  "clotures_journees": [
    "especes_comptees",
    "cb_sumup",
    "autre_paiement",
    "total_reel",
    "total_tickets_calcule",
    "ecart",
    "ca_total_ttc",
    "total_frais_ttc"
  ],
  "commandes_pro": [
    "montant_total_ttc",
    "montant_total_ht",
    "montant_tva"
  ],
  "commandes_pro_lignes": [
    "prix_unitaire_ttc",
    "prix_unitaire_ht",
    "total_ligne_ttc",
    "total_ligne_ht"
  ],
  "documents": [
    "montant_ttc",
    "montant_ht",
    "montant_tva"
  ]
});
