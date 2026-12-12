# Synchronisation Wix → D1 — décision d’architecture V3

État au 12 décembre 2026. Aucun appel à l’API Wix et aucune modification du site, des commandes ou des webhooks V2 n’ont été réalisés.

## Contrat V2 à préserver

La V2 stocke une ligne par article dans `ventes_site_wix`. Les champs actuels couvrent l’identifiant de vente, l’identifiant/numéro/date/statut de commande, statut de paiement, devise, totaux produits/commande, port facturé, coût Boxtal, remise, TVA, montant payé/remboursé, moyen de règlement, prénom/nom et adresse de livraison, ID de ligne externe, SKU Lugdurum et Wix, libellé/options/quantité/montant de ligne, source/fichier d’import et date d’import.

Le module V2 affiche par année ou tout l’historique le montant payé net de remboursements, le nombre de commandes payées, les articles, le port client, Boxtal et jusqu’à 100 commandes récentes. Le détail client reste réservé au module interne. Les options de coffrets Wix peuvent correspondre à plusieurs références Lugdurum et leur ventilation actuelle doit être reprise depuis la dernière version de `docs/stats-produits.js`; aucune correspondance approximative ne sera ajoutée.

## API Wix officiellement vérifiée

- `POST https://www.wixapis.com/ecom/v1/orders/search` fournit une recherche paginée par curseur. La limite par défaut du curseur est 100; `metadata.cursors.next` poursuit la même recherche. Le filtre `updatedDate` accepte les comparateurs `$gte`, `$gt`, `$lte`, `$lt`; une plage combine deux conditions `$and`. Quand un curseur est transmis, Wix ignore les nouveaux filtres et tris, donc chaque cycle différentiel repart d’une nouvelle recherche et mémorise le curseur jusqu’à la fin du cycle.
- La recherche d’ordres exclut par défaut `PENDING` et `REJECTED`, et ne retourne jamais les ordres `INITIALIZED`. Les statuts utiles à la comptabilité et aux remboursements doivent être représentés sans supposer qu’une recherche seule couvre tous les cas.
- Les transactions de paiement et de remboursement sont récupérées par `POST https://www.wixapis.com/ecom/v1/payments/list-by-ids`, en lots de 1 à 100 IDs. C’est nécessaire car les commandes de recherche ne contiennent pas le moyen de paiement ni tout le détail de remboursement.
- Les webhooks contiennent un JWT signé dans le corps. La signature doit être vérifiée avec la clé publique du tableau de bord Wix. Wix indique des duplications et des événements retardés/désordonnés; une réponse 200 après 1 250 ms peut provoquer des retries, jusqu’à 12. Les événements servent à signaler une commande à rafraîchir; la synchronisation recharge l’état courant de la commande et ses transactions au lieu de rejouer aveuglément un ancien état d’événement.
- Pour un accès administrateur serveur-à-serveur, Wix prend en charge une clé API dans l’en-tête `Authorization` et un en-tête `wix-site-id`. Les identifiants sont stockés uniquement comme secrets Worker V3; valeurs distinctes dev/production, aucun secret dans GitHub, le paquet web, IndexedDB ou les logs.

Références : [Search Orders](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/orders/orders/search-orders), [Webhooks](https://dev.wix.com/docs/build-apps/develop-your-app/api-integrations/events-and-webhooks/about-webhooks), [transactions multi-commandes](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/orders/order-transactions/list-transactions-for-multiple-orders), [authentification REST Wix](https://dev.wix.com/docs/api-reference/articles/rest-authentication/rest-api-authentication).

## Modèle D1 préparé

La migration `0009_wix_orders_and_current_goal.sql` ajoute :

- `wix_orders`, une ligne canonique par `wix_order_id`, avec état commande/paiement/livraison, montants en centimes, coordonnées de livraison compatibles V2, source, empreinte et dernière mise à jour API;
- `wix_order_lines`, unique par (`wix_order_id`, `line_key`), avec IDs de ligne Wix, SKU d’origine et SKU Lugdurum explicitement rapproché;
- `wix_import_batches`, pour reprendre et dédupliquer les imports CSV historiques;
- `wix_sync_state`, pour les curseurs, watermarks et compteurs de lots;
- `wix_webhook_inbox`, pour dédupliquer et reprendre les événements vérifiés sans conserver leur payload client.

La clé Wix commande est prioritaire pour rapprocher l’historique CSV et l’API. Un snapshot API courant remplace la représentation canonique du même `wix_order_id`; une ligne sans ID externe ne peut être rapprochée par ressemblance de nom/quantité. Les lignes ambiguës restent en `review` sans être ventilées dans les statistiques jusqu’à un rapprochement explicite.

`0009` n’a pas encore été appliquée à D1. La mise à jour des paliers agit seulement sur l’ancien tableau par défaut `[15000,16000,17500]`; les tableaux personnalisés restent inchangés.

## Traitement recommandé

1. Import synthétique CSV idempotent, regroupé par `commande_wix_id`; ne pas exposer l’import CSV technique dans l’interface V3.
2. Backfill contrôlé par lots de 100 et curseur durable; transactions financières chargées par requête groupée. Écrire les checkpoints après validation complète de chaque lot.
3. Webhook signé : valider méthode/taille/JWT, enregistrer `event_id` unique et les seuls métadonnées/digest, répondre 200 après l’écriture D1; traiter de manière idempotente et recharger l’ordre courant avec l’API. Les erreurs restent visibles et rejouables.
4. Réconciliation différentielle via `updatedDate` avec un recouvrement de temps (watermark moins marge) pour absorber les délais et égalités de timestamp; l’unicité D1 absorbe les répétitions. La fréquence sera choisie selon le budget et les quotas Wix après consultation des limites officielles exactes.
5. Agréger CA payé net de remboursements, produits, quantités, formats, mois/années et canal `WIX`; ne pas rattacher les commandes à un jour/marché ou mission de stock.
6. Garder écriture et synchronisation réelle fermées en préproduction jusqu’à ce que credentials Wix dev, migration D1, tests signés synthétiques et contrôles sans e-mail/expédition/stock soient explicitement configurés.

Cloudflare Free affiche actuellement un plafond inclus de 100 000 requêtes Worker par jour, cinq Cron Triggers par compte et 10 ms CPU par requête Cron pour une fréquence sous l’heure. Une alerte de consommation ne constitue pas un plafond de dépense. Aucun Cron ni service facturable n’est configuré par cette décision; les valeurs doivent être re-vérifiées avant tout changement d’infrastructure.

## État d’implémentation

- Terminé localement : migration D1, mises à jour des cibles par défaut et quatre tests SQLite synthétiques pour les clés canoniques, les reçus idempotents, l’inbox et la conservation des objectifs personnalisés.
- À faire : ingestion/normalisation côté Worker, vérification JWT, appels Wix simulés, importateur, endpoints d’agrégation, écran `Ventes du site`, ajout des filtres/ventilations aux statistiques produits et annuelles, modal de détail Wix, instrumentation des erreurs et reprise de page.
- Non configuré : API key Wix dev, site ID, clé publique webhook, webhook ou Cron V3. Aucune commande réelle n’a été lue ou écrite.
