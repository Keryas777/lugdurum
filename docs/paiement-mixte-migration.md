# Paiement mixte — schéma et mise en service

## Colonnes `transactions`

Ajouter les en-têtes suivants à la première ligne de l’onglet `transactions` :

```text
montant_esp
montant_cb
montant_chq
```

Les trois champs décrivent les montants **effectivement encaissés**. Pour une transaction réglée, leur somme doit être égale à `total_encaisse_ttc`. La répartition prévue reste uniquement dans le dossier local de tentative SumUp ; les montants encaissés sont les seuls envoyés dans la transaction finalisée. Les anciennes lignes restent vides dans ces colonnes ; l’API garde leur lecture historique à partir de `mode_paiement` et du total.

## Tentative partiellement encaissée

Avant l’ouverture de SumUp, la PWA conserve dans `lugdurum_pending_sumup_ticket` la transaction unique, les articles, les identifiants, la ventilation prévue et les sommes espèces/chèque déjà reçues. Si le paiement CB échoue explicitement, elle conserve cette même tentative sous `lugdurum_mixed_payment_partial` avec `paiement_statut=PARTIELLEMENT_PAYE`, `montant_cb=0`, les montants espèces/chèque réellement reçus et la répartition prévue en JSON local. Cette tentative n’est pas synchronisée comme une vente et ne produit ni CA, ni ligne de vente, ni mouvement de stock.

Au nouvel essai, le même `transaction_id` est gardé ; une nouvelle référence SumUp est créée. La transaction, ses lignes et ses mouvements de stock ne sont ajoutés à la file d’écriture qu’après confirmation du règlement final. La CB externe finalise la même transaction par le parcours de confirmation manuel. Une annulation après réception d’espèces ou d’un chèque exige confirmation explicite du remboursement et laisse une trace locale de rapprochement.

## Procédure manuelle

1. Dans une copie de test du Google Sheets, ajouter les trois en-têtes, sans modifier ni convertir les lignes historiques.
2. Déployer l’Apps Script seulement après validation de la PR ; le code de cette PR prépare le lecteur normalisé et la règle empêchant toute sortie de stock pour un statut partiel.
3. Tester les ventes complètes, la reprise locale après échec SumUp et les clôtures sur le fichier de test.
4. Après autorisation séparée, ajouter les mêmes en-têtes à la production puis publier la version Apps Script validée. Aucun changement Sheets ou déploiement n’est effectué par cette PR.
