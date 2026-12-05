# Paiement mixte — schéma, compatibilité et mise en production

## Modèle de données retenu

Une vente finalisée reste une seule ligne `transactions`, avec le même `transaction_id`, les lignes de vente et les mouvements de stock habituels. Le champ `mode_paiement` vaut `MIXTE`. Les colonnes `montant_esp`, `montant_cb` et `montant_chq` contiennent exclusivement les montants réellement encaissés. En état `PAYE`, ces trois montants sont en centimes exacts et leur somme doit être égale à `total_encaisse_ttc`.

Une tentative qui a reçu des espèces ou un chèque mais n'est pas encore intégralement réglée reste dans le stockage local critique `lugdurum_mixed_payment_partial`. Elle conserve le ticket, les prix et quantités, la répartition prévue, les trois identifiants de contexte, le vendeur, l'ID transaction d'origine et l'état de résolution SumUp. Elle n'est pas envoyée à Sheets, n'est pas comptée dans le chiffre d'affaires et ne crée ni lignes de vente ni mouvement de stock. La valeur `montant_cb` représente alors zéro réellement encaissé ; la part CB attendue reste dans `paiement_repartition_prevue_json` du dossier local. Un échec SumUp ne supprime ce dossier qu'après une résolution vérifiée ou une confirmation manuelle explicite que le débit est définitivement résolu.

Une annulation après réception exige la confirmation que les espèces et chèques ont effectivement été rendus. Elle écrit d'abord et relit le journal local critique `lugdurum_mixed_payment_cancellations`, avec l'état `A_RAPPROCHER`, puis libère la tentative. Un remboursement annoncé ou en cours ne peut pas libérer la tentative. Le diagnostic synchro montre les dossiers partiels et les annulations à rapprocher.

## Colonnes Sheets

Dans l'onglet `transactions`, ajouter les trois en-têtes exacts, sans accents ni espaces :

```text
montant_esp
montant_cb
montant_chq
```

Les transactions historiques conservent leurs cellules vides. Aucun historique ne doit être converti ou réécrit. Le lecteur Apps Script traite une cellule vide comme une valeur absente ; les vues historiques continuent d'inférer l'unique moyen depuis `mode_paiement` et `total_encaisse_ttc`.

## Séquence de mise en production

Effectuer d'abord cette séquence complète sur une copie de test du classeur, puis répéter en production après autorisation de mise en production.

1. **Sauvegarder la structure existante.** Créer une copie horodatée du classeur ou une sauvegarde native, conserver les noms d'onglets, l'ordre des colonnes, les validations et formules. Noter le numéro de version Apps Script actuellement déployé.
2. **Ajouter les colonnes.** Dans la première ligne de `transactions`, ajouter `montant_esp`, `montant_cb`, `montant_chq` à la fin des en-têtes existants. Ne pas toucher aux anciennes lignes.
3. **Déployer Apps Script.** Lancer d'abord le workflow `Deploiement Apps Script - candidat verifie` en mode `preflight` avec le SHA approuvé, la PR et la version de production attendue. Il contrôle la version actuellement déployée et compare les sources distantes. Après validation séparée, le déploiement candidat met à jour le même déploiement et conserve son URL.
4. **Vérifier l'ancien frontend.** Avant publication du nouveau frontend, ouvrir l'ancien frontend et contrôler une lecture, une vente simple de test, son retour dans `transactions`, ainsi que les lignes et mouvements. Les trois nouvelles cellules doivent rester vides pour cette vente. L'ancien frontend ne renseigne pas les ventilations et ne présente pas correctement une ligne `MIXTE` ; aucune nouvelle vente mixte ne doit être engagée pendant cette fenêtre.
5. **Publier le frontend.** Publier la révision GitHub Pages approuvée. Le frontend ajoute une ligne `transactions` seulement une fois le paiement complet confirmé, avec ventilation réelle et identifiants fixes. SumUp reçoit uniquement la part CB.
6. **Vérifier le parcours complet.** Sur le classeur de test, faire une vente mixte confirmée avec SumUp, une vente CB externe et une reprise après échec. Contrôler une transaction, ses lignes, ses mouvements, le montant de chaque colonne, le CA, les clôtures et les statistiques. Vérifier également l'ancien paiement ESP, CB et CHQ. En production, effectuer les contrôles en lecture seule et une vente contrôlée uniquement selon la procédure autorisée.

## Retour à l'ancien frontend

Un retour aux fichiers frontend précédents ne supprime pas les trois colonnes ni les valeurs mixtes déjà enregistrées : le changement de schéma est additif et aucune réécriture historique n'est requise. L'ancien frontend continuera de lire le total et l'ID de la transaction, mais ne saura pas détailler `MIXTE` dans ses ventilations et ne pourra pas reprendre un dossier local de paiement partiel. Après retour arrière, suspendre les ventes mixtes jusqu'à rétablissement du frontend compatible ; ne pas effacer le stockage local ni la feuille. L'Apps Script candidat laisse les colonnes absentes d'un payload ancien intactes sur une mise à jour et tolère les champs non renseignés.

## État du candidat

Le code Apps Script de cette branche porte `API_VERSION = V17_HOME_EVENT_SELECTOR_FIX_NAMES`. La dernière version de déploiement de production consignée dans le suivi du projet est la version numérique **30** ; la branche PR ne publie rien et ne crée donc pas de numéro immutable candidat. Si le préflight confirme encore la version 30, le prochain déploiement devrait créer la version numérique **31**. Le préflight doit confirmer ce numéro et la version avant toute publication.

Une recherche Drive en lecture seule n'a pas trouvé de copie de test distincte ; le seul classeur accessible porte le nom `Lugdurum` et ne doit pas servir de banc d'écriture. La validation Apps Script disponible ici est donc limitée aux tests locaux et au préflight de code ; ne pas modifier la feuille de production pour ce chantier.
