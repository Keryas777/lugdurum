# Paiement mixte — schéma, compatibilité et mise en production

## Modèle de données retenu

Une vente finalisée reste une seule ligne `transactions`, avec le même `transaction_id`, les lignes de vente et les mouvements de stock habituels. Le champ `mode_paiement` vaut `MIXTE`. Les colonnes `montant_esp`, `montant_cb` et `montant_chq` contiennent exclusivement les montants réellement encaissés. En état `PAYE`, ces trois montants sont en centimes exacts et leur somme doit être égale à `total_encaisse_ttc`.

Une tentative qui a reçu des espèces ou un chèque mais n'est pas encore intégralement réglée reste dans le stockage local critique `lugdurum_mixed_payment_partial`. Elle conserve le ticket, les prix et quantités, la répartition prévue, les trois identifiants de contexte, le vendeur, l'ID transaction d'origine et l'état de résolution SumUp. Elle n'est pas envoyée à Sheets, n'est pas comptée dans le chiffre d'affaires et ne crée ni lignes de vente ni mouvement de stock. La valeur `montant_cb` représente alors zéro réellement encaissé ; la part CB attendue reste dans `paiement_repartition_prevue_json` du dossier local. Un échec SumUp ne supprime ce dossier qu'après une résolution vérifiée ou une confirmation manuelle explicite que le débit est définitivement résolu.

Une annulation après réception exige la confirmation que les espèces et chèques ont effectivement été rendus. Elle écrit d'abord et relit le journal local critique `lugdurum_mixed_payment_cancellations`, avec l'état `A_RAPPROCHER`, puis libère la tentative. Un remboursement annoncé ou en cours ne peut pas libérer la tentative. Le diagnostic synchro montre les dossiers partiels et les annulations à rapprocher. Ces données restent uniquement sur le terminal jusqu'à résolution ; aucun mécanisme de synchronisation distante n'est ajouté.

## Schéma de `transactions`

Avant l'ajout, les 23 en-têtes relevés dans le classeur de production étaient, dans l'ordre :

```text
transaction_id, date_heure, mission_id, journee_id, user_id, mode_paiement,
paiement_provider, paiement_statut, sumup_foreign_tx_id, source, source_id,
total_catalogue_ttc, total_catalogue_ht, total_tva, total_encaisse_ttc,
remise_totale, motif_remise, statut, note, detail_ticket, created_at,
updated_at, stock_mission_id
```

Le 5 décembre 2026, les trois en-têtes manquants ont été ajoutés dans les cellules `X1:Z1`, après `stock_mission_id`. La vérification en lecture seule confirme les 26 en-têtes et leur ordre ci-dessous. L'écriture n'a porté que sur ces trois cellules de la ligne d'en-tête : aucune transaction, formule, autre colonne ou autre feuille n'a été modifiée.

Ordre final :

```text
transaction_id, date_heure, mission_id, journee_id, user_id, mode_paiement,
paiement_provider, paiement_statut, sumup_foreign_tx_id, source, source_id,
total_catalogue_ttc, total_catalogue_ht, total_tva, total_encaisse_ttc,
remise_totale, motif_remise, statut, note, detail_ticket, created_at,
updated_at, stock_mission_id, montant_esp, montant_cb, montant_chq
```

Les transactions historiques conservent leurs cellules de ventilation vides. Aucun historique ne doit être converti ou réécrit. Le lecteur Apps Script traite une cellule vide comme une valeur absente ; les vues historiques continuent d'inférer l'unique moyen depuis `mode_paiement` et `total_encaisse_ttc`.

L'écriture Apps Script est basée sur les noms d'en-tête : elle construit les lignes selon les colonnes présentes et remplit les champs absents d'un ancien payload avec des cellules vides. L'ajout en fin de ligne ne déplace ni ne renomme de colonne et reste compatible avec l'ancien frontend. Le nouveau frontend doit bloquer le mode Mixte si le schéma ou le backend attendu n'est pas confirmé.

## Publication coordonnée — procédure à exécuter après autorisation

La création d'un classeur de test n'est pas prévue. La structure précédente a été consignée avant l'ajout direct autorisé en production. La nouvelle séquence est :

1. **Sauvegarder et vérifier la structure.** Conserver la liste d'en-têtes précédente et le SHA du frontend actuellement publié. Relire la ligne 1 de `transactions` et confirmer les trois colonnes finales. Ne créer aucune transaction de test.
2. **Confirmer le préflight.** Exécuter le workflow `Deploiement Apps Script - candidat verifie` avec le SHA approuvé de la PR #71, `pr_number=71`, `expected_production_version=30`, `action=preflight`, et la confirmation de contrôle demandée par le workflow. Ce mode ne modifie ni script ni données.
3. **Déployer Apps Script après autorisation.** Après validation du préflight et autorisation de publication, relancer le même workflow avec `action=deploy` et la confirmation exacte `DEPLOYER_LUGDURUM:<SHA complet>`. Il doit publier sur l'identifiant de déploiement existant et conserver l'URL. Si la production est encore à la version 30, la version numérique candidate est 31.
4. **Contrôler le backend et l'ancien frontend.** Vérifier en lecture seule la version numérique du déploiement, `getHomeData` et `getCollectiveGoal` (objectif Noël 2026), puis vérifier le parcours de lecture de l'ancien frontend. Ses payloads omettent les champs de ventilation et restent acceptés par l'écriture à en-têtes ; ne pas lancer de vente mixte avant le frontend compatible.
5. **Publier le frontend après autorisation distincte.** Fusionner la PR #71 et attendre le succès du workflow GitHub Pages. Vérifier la révision servie, le chargement PWA, puis les lectures de données, sans paiement réel ou fictif non autorisé.
6. **Vérifier le fonctionnement.** Contrôler les ventilations, clôtures, statistiques, objectif collectif, identifiants métier et unicité transaction/lignes/mouvements lors des vérifications de mise en service autorisées. Les anciennes ventes ESP, CB et CHQ doivent garder leurs résultats actuels.

Le code candidat porte encore `API_VERSION = V17_HOME_EVENT_SELECTOR_FIX_NAMES`. Ce libellé décrit l'API et ne distingue pas deux déploiements portant le même code de version. L'identifiant sans ambiguïté après publication est le numéro numérique immuable du déploiement Apps Script, rattaché à l'identifiant de déploiement existant : le préflight doit confirmer la version de départ 30 et la publication doit confirmer le passage à 31. Ne pas annoncer la version 31 avant sa vérification dans le workflow.

## Retour arrière

1. Restaurer le SHA frontend publié précédemment et suspendre immédiatement les nouveaux paiements mixtes jusqu'au rétablissement du frontend compatible.
2. Ne pas vider le stockage local : les paiements partiels et annulations à rapprocher doivent rester sur le terminal du vendeur pour une reprise ou un rapprochement. L'ancien frontend ne sait pas les reprendre.
3. Si le backend doit aussi être restauré, reprendre les sources de la version Apps Script précédente (version 30) et publier ces sources comme une nouvelle version sur le même identifiant de déploiement. L'URL reste inchangée ; la nouvelle version numérique de rollback ne sera pas 30.
4. Ne supprimer aucune des trois colonnes et ne réécrire aucune transaction. Les valeurs mixtes déjà enregistrées restent conservées, même si l'ancien frontend ne sait pas les ventiler.

Aucun paiement partiel n'est synchronisé à distance. Le retour frontend ou Apps Script ne doit pas tenter de recréer une vente ou des mouvements de stock pour ces tentatives.

## Version Apps Script

La dernière version de production consignée avant le préflight est la version numérique **30**. Le candidat contient `API_VERSION = V17_HOME_EVENT_SELECTOR_FIX_NAMES`. Le préflight demandé doit confirmer la version actuellement déployée, l'identité des sources distantes, la compatibilité du candidat et l'URL. Si la version numérique 30 est confirmée, la prochaine version prévue sera **31**.
