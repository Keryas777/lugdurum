# Synchronisation Wix → D1 — Lugdurum V3

État du code au 12 décembre 2026. La PR #78 contient une première ingestion serveur read-only et un récepteur de webhooks signé. Aucun secret Wix n’est configuré, aucun appel n’a été envoyé à Wix, aucun webhook n’a été créé et la migration `0009` n’a pas été appliquée à D1 distante.

## Sécurité et activation

- La synchronisation est exposée par `POST /api/v3/admin/wix/sync`. Elle exige un JWT Lugdurum admin, `ENVIRONMENT=development`, `WIX_SYNC_ENABLED=true`, ainsi que les secrets Worker `WIX_API_KEY` et `WIX_SITE_ID`. Le Worker de production reste exclu par le contrôle de code, même si le secret est absent.
- Un appel ne traite qu’une page de 100 commandes. Il lit `Search Orders`, lit les transactions/remboursements en lot, écrit une commande et ses lignes atomiquement par commande dans D1, puis persiste le curseur. Un échec conserve le curseur courant; le rejeu est idempotent.
- La recherche initiale fait un backfill. Après le dernier curseur, les recherches différentielles repartent de `_updatedDate >= watermark - 10 minutes`, en UTC, pour réabsorber les égalités/délais. Il n’y a ni Cron ni tâche planifiée configurée; le déclenchement reste manuel/admin jusqu’à validation de l’ordonnanceur gratuit et de la reprise.
- Le récepteur `POST /api/v3/integrations/wix/webhook` est lui aussi désactivé par défaut et limité à `development`. Il exige `WIX_WEBHOOK_ENABLED=true`, `WIX_WEBHOOK_PUBLIC_KEY` et `WIX_WEBHOOK_INSTANCE_ID`. Il valide le JWT RS256, son expiration, l’instance, la famille d’évènements et les IDs avant d’écrire. Il ne stocke que l’ID/type d’évènement, l’ID Wix de commande, l’horodatage et le SHA-256 du JWT brut; le payload client n’est jamais écrit ni journalisé.
- Le webhook dépose un évènement vérifié dans `wix_webhook_inbox` avec clé unique et statut `pending`. Aucun traitement différé de l’inbox n’est encore connecté; le backfill/différentiel par curseur reste la voie de récupération. Il n’existe aucune souscription Wix V3, et le webhook V2 ne doit pas être modifié.
- Le paquet statique ne reçoit ni secret ni commande. Les routes ne créent, annulent ou modifient aucune commande, ne déclenchent aucun e-mail ou transport et ne touchent pas aux stocks Wix.

## Contrat API Wix

- `POST https://www.wixapis.com/ecom/v1/orders/search`, authentifié côté Worker avec la clé API Wix et `wix-site-id`. Le curseur suivant se trouve dans `metadata.cursors.next`. Lorsqu’un curseur est fourni, Wix ignore les nouveaux filtres; le différentiel recommence donc avec une nouvelle recherche quand le curseur précédent est terminé.
- Le filtre de mise à jour est `_updatedDate` (orthographe API exacte) et les bornes temporelles sont en UTC. Les recherches excluent par défaut `PENDING` et `REJECTED`; elles ne renvoient jamais `INITIALIZED`. La récupération de ces cas exige un traitement spécifique qui n’est pas encore implémenté.
- `POST https://www.wixapis.com/ecom/v1/payments/list-by-ids`, au plus 100 IDs par requête. Le code retient uniquement le nom générique du moyen de paiement et les sommes payées/remboursées. Il ignore numéros de carte, IDs de transaction et identifiants fournisseur.
- Les webhooks REST Wix sont des JWT RS256 signés avec la clé publique du tableau de bord. Ils peuvent être retardés ou répétés; ils ne sont qu’un signal de mise à jour, pas une source de replay comptable.

Références officielles : [Search Orders](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/orders/orders/search-orders), [transactions multi-commandes](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/orders/order-transactions/list-transactions-for-multiple-orders), [webhooks Wix](https://dev.wix.com/docs/build-apps/develop-your-app/api-integrations/events-and-webhooks/about-webhooks), [authentification REST Wix](https://dev.wix.com/docs/api-reference/articles/rest-authentication/rest-api-authentication).

## Normalisation, historique et statistiques

- `wix_orders.wix_order_id` est la clé canonique partagée entre CSV et API. Un snapshot API remplace l’état courant de cette commande; il garde l’éventuel `source_import_id` historique et le coût Boxtal déjà importé si Wix n’en fournit pas. Les lignes de cette commande sont remplacées dans le même lot D1. Aucun rapprochement par nom/client/montant n’est effectué.
- Un SKU API est associé au catalogue uniquement par égalité exacte `physicalProperties.sku = catalogue.sku_id`. Le coffret `COFFRE3X20` reprend le rapprochement V2 des options avec nom normalisé exactement égal et format 20 cL; chaque sélection conserve sa multiplicité. Si une option manque ou si le nom correspond à plusieurs références, la ligne reste `review` et n’entre pas dans les statistiques par produit. Aucun rapprochement approximatif n’est fait.
- Les ordres Wix restent dans un canal distinct; ils ne sont pas convertis en mission, journée ou mouvement terrain. Les montants restent en centimes, devise d’origine et statuts conservés. Les détails client déjà présents dans le contrat V2 se limitent au nom et à l’adresse de livraison; e-mail/téléphone ne sont pas stockés.
- La page V3 admin, ses lectures agrégées/paginées, le résumé annuel et le détail SQL d’un produit sont présents dans la branche. La synchronisation ne couvre pas encore l’importateur CSV V3, l’agrégation Wix dans le tableau de bord multi-canal, les statistiques annuelles combinées, le détail multi-canal par évènement, l’écran de résolution des lignes `review` ni la réconciliation automatique des reçus CSV/API.

## Migration et validations actuelles

La migration `db/migrations/0009_wix_orders_and_current_goal.sql` prépare `wix_orders`, `wix_order_lines`, `wix_import_batches`, `wix_sync_state` et `wix_webhook_inbox`. Elle n’a été appliquée qu’aux bases SQLite synthétiques des tests; D1 demeure au schéma `0008`.

Les tests `tests/v3-wix-sync.test.cjs` couvrent le verrou par défaut, le rôle admin, l’environnement de développement, le backfill, le curseur/reprise, le différentiel avec chevauchement, le rejeu sur une commande CSV déjà importée, le maintien de Boxtal, le calcul du remboursement, les options répétées de coffret, l’absence d’identifiants de paiement dans D1, la réduction des erreurs et le webhook RS256 idempotent. Ils utilisent exclusivement Wix, clés et commandes synthétiques; aucun appel externe réel n’est exécuté.

Avant toute lecture contrôlée future : provisionner uniquement les secrets dev Worker dans l’environnement Lugdurum, appliquer et vérifier `0009` sur D1 dev après validation de migration, puis faire une revue distincte de l’échantillon avant activation. La création d’un webhook Wix V3, la configuration d’une tâche, les imports réels et tout traitement susceptible de toucher la V2 restent exclus du déploiement de préproduction actuel.
