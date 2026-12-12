Warning: truncated output (original token count: 23860)
Total output lines: 958

## État de couverture — 12 décembre 2026 — PR #78

- HEAD vérifié : `27841780ad88d743a2d73dd9f79f9ca3f1e26598`; PR #78 reste en brouillon et non fusionnée. `main` vérifié est `3f709e90364d0aecfe749c4cf1fae5436679485b`, soit 86 commits depuis la base de PR. Le rattrapage fonctionnel #86–#97 est suivi dans [la matrice main→V3](lugdurum-v3-main-catchup.md).
- `npm run build:v3:preprod` produit une page d’entrée neutre et douze pages V3 en liste blanche. Le test de paquet vérifie les données internes interdites (identifiants/noms, objectifs, e-mails, clés/tokens, JWT et clés privées), les références locales et deux builds octet pour octet identiques. La nouvelle page Ventes site n’inclut aucun import CSV technique ni donnée client statique. Les scripts V2 d’accueil, d’inscription et de frais ne sont pas inclus.
- Fondation `48916148720` réussie au HEAD `3c4357d`, y compris le build/scan Pages, la génération du schéma et la suite Node. Le navigateur `48914920928` est vert au SHA `fdeba24` après correction du benchmark; il inclut les tests PWA et ventes Wix sur WebKit iPhone, Chromium Android et desktop. Aucun frontend ni test browser n’a changé entre `fdeba24` et le HEAD actuel, qui ne modifie que Worker Wix, tests Node Wix et documents. Les résultats ne sont donc pas extrapolés à un changement frontend inexécuté.
- Le déploiement initial `a9204836-a4d9-4652-9c2f-f3a7a16c792c` est confirmé par l’API Cloudflare à partir du run Actions `48898706727` (succès). Seul l’aperçu `v3-preprod` est publié; la branche Pages `main` n’a pas été modifiée. Le workflow a contrôlé l’Access anonyme des ressources statiques. Le 12 décembre, une session OTP autorisée a ouvert l’accueil sur l’alias preview et l’URL par commit. Le navigateur cloud a ensuite bloqué une navigation via un lien interne pour une règle de protocole; les pages modules ne sont pas déclarées validées.
- Le job smoke #327 a réussi en sautant explicitement le parcours authentifié, faute de secrets de connexion synthétique; il ne prouve pas l’authentification applicative V3. Access a deux applications confirmées (domaine principal et previews), une politique d’autorisation par application contient les deux adresses autorisées; le challenge OTP a authentifié `lugdurum@gmail.com`. Le contenu Pages actuellement publié est encore le paquet initial `bbb6cfe`, sans la nouvelle page Wix. Aucun jeu métier réel n’a été importé; les gates d’écriture, d’import et de paiement restent fermés. Billing demeure inaccessible au connecteur (403); les alertes ne plafonnent pas la dépense.
- Le contrôle ciblé de migration localStorage→IndexedDB passe désormais **38/38** localement : une source modifiée ou supprimée après snapshot conserve le premier snapshot; la source absente avant migration reste un état neutre; la réapparition de la source initiale permet la reprise. Ces contrôles ne suppriment jamais la donnée source.
- Le workflow de publication écoute seulement le push du marqueur dédié sur la branche V3. Il construit et rescane avant l’installation de Wrangler; le secret est injecté uniquement à l’étape de déploiement. Le premier run a vérifié l’alias, le domaine principal, les URLs émises et les chemins statiques clés derrière Access. Une session OTP a ouvert l’accueil sur l’alias et l’URL par commit; les modules restent à vérifier.
- Le workflow renforcé vérifiera récursivement chaque fichier du paquet sur chaque URL de déploiement, l’alias et le domaine principal. Le vérificateur limite les hôtes au projet et échoue sur toute réponse publique; ses tests ciblés passent **4/4** et la fondation CI `48918342999` est verte. Le marqueur reste à modifier séparément après ce checkpoint documentaire.
- Fondation Wix/objectifs dans le code PR : migration `0009_wix_orders_and_current_goal.sql`; D1 reste `0008`, aucune migration distante. Le Worker contient trois lectures admin-only et l’ingestion read-only par page, plus un récepteur webhook RS256 idempotent qui ne conserve que des métadonnées et un digest. Le correctif REST utilise `updatedDate` et les champs `id`/`createdDate`/`updatedDate`; tests ciblés Wix **5/5**, schéma/objectifs **4/4** et suite Node complète validés par le CI sur le HEAD courant. Build/scan Pages reproductible : **47 fichiers, 3/3**. L’E2E Wix synthétique (historique, détails, filtres, pagination et rôle admin) passe sur le dernier frontend au navigateur CI. Aucun secret ni webhook Wix n’est configuré. Le paquet source contient Ventes site; le déploiement initial Pages ne la contient pas encore. L’importateur CSV, le traitement de l’inbox, le Worker déployé, `0009` sur D1 dev et les agrégats multi-canal restent à faire.
- Le CLI d’import vérifie maintenant que le statut de fin D1 correspond au même import/source/révision, contient un seul reçu pour chaque lot et un compte valide pour chaque table prévue. Tests ciblés locaux : import **12/12**, migration IndexedDB **38/38**, paquet Pages **3/3**; aucun appel d’écriture vers D1 distante.
- `ops/reconcile-v3-import.cjs` compare les valeurs métier et brutes, les identifiants/source, les reçus de lots et les tombstones, en SQLite mémoire à partir d’un export source et d’un dump. Rapport agrégé sans lignes ni valeurs métier; tests synthétiques **4/4**. Aucun dump réel ni export Sheets n’a été lu.
- La réconciliation locale n’ouvre aucun gate et ne contacte ni Sheets ni Cloudflare; ses résultats ne prouvent pas l’import distant.
- Une procédure de sauvegarde D1 est documentée : Time Travel Free sur sept jours, export Wrangler vers un dossier local ignoré, répétition SQLite isolée et limites Billing/quota. Le vérificateur de dump synthétique passe **3/3** sans exposer de lignes métier. Aucune sauvegarde réelle ou restauration distante n’a été faite.
- Archivage cuvée : Worker SQLite synthétique vérifié (révision, rejeu idempotent, conflit et zéro mouvement); synchroniseur local **21/21**, dont l’update à révision attendue et le conflit conservé sans retry.
- Archivage lot matière : UI ne propose l’action que pour un lot épuisé et confirmé; l’opération `materials` met à jour une seule ligne `matieres_lots`. Le Worker vérifie la révision, le solde nul et l’absence de modification des autres colonnes, sans écrire de mouvement. Worker SQLite **91/91**, UI **12/12**; gate fermé et aucune écriture Cloudflare. Le nouveau shell production utilise le cache `production-v3`; l’E2E correspondant reste à exécuter sur navigateur.
- Le workflow de déploiement `48898706727` ne valide que le paquet initial. Aucun nouveau marqueur n’a encore été modifié; publier le paquet courant après réussite de la fondation sur la mise à jour documentaire, puis vérifier le nouveau déploiement, les URLs protégées, l’API, PWA et la page Wix avec des fixtures.

### Points de couverture restants

- Pousser cette actualisation documentaire sur la branche existante et consulter une fois la fondation CI de ce SHA. Le navigateur du frontend courant et ses scénarios synthétiques sont déjà verts.
- Après la publication du paquet actuel, prouver le login et les lectures authentifiés dans l’aperçu, sans ouvrir les gates métier; vérifier chaque ressource sous Access et les parcours PWA/API avec synthétiques.
- Rattraper l’import historique, le traitement de l’inbox webhook et les agrégats combinés Wix + terrain + cavistes, leurs filtres de canal et les résultats annuels. La page Wix et son détail produit concernent pour l’instant le canal site uniquement; ils attendent le CI, la publication Pages et le déploiement séparé du Worker/migration D1. Les cibles D1 `[15000,17500,20000]` sont préparées mais `0009` n’est pas appliquée; la barre de progression reste à transposer.
- Valider API, PWA, service worker et IndexedDB en préproduction protégée avec des données synthétiques.
- Ajouter progressivement les parcours absents du paquet après retrait des données internes statiques et tests d’accès authentifiés.
- Continuer la synchronisation, conflits, idempotence, import/rollback/rejeu synthétiques, lecture seule Sheets, réconciliation et benchmarks sans toucher aux données réelles.

La matrice des changements V2 compare également les corrections d’évènements, l’état d’import historique Wix, les accès UI et la correction du chargement coreData : [lugdurum-v3-main-catchup.md](lugdurum-v3-main-catchup.md).

---

# Lugdurum V3 — contrat API en cours

Ce document décrit les contrats HTTP progressivement implémentés dans `worker/index.mjs`.
Il est versionné avec le Worker. Les actions V2 qui ne sont pas listées ici ne
sont pas encore transposées.

## Authentification et contrôle d'accès

Toutes les routes métier demandent `Authorization: Bearer <JWT>`. Le Worker
vérifie la signature HMAC-SHA-256, l'audience `lugdurum-v3`, l'expiration, le
profil (`admin` ou `vendeur`) et retrouve cet utilisateur dans
`utilisateurs`. Le compte doit être actif et son rôle D1 doit correspondre au
rôle signé.

Le choix de profil conservé dans localStorage n'est jamais une preuve d'identité.
`POST /api/v3/auth/login` échange un identifiant vendeur et une clé d'accès
aléatoire de 256 bits contre un JWT d'une heure. Seul le condensat SHA-256 de
la clé d'accès est stocké dans `auth_credentials`; chaque clé peut être
révoquée ou expirer indépendamment. Il n'existe ni inscription publique ni
émission de clé depuis le frontend. La clé doit être distribuée hors bande et
ne doit jamais être enregistrée dans le dépôt. Le jeton de session est fourni
à l'application en mémoire après connexion; aucun jeton préconfiguré ni secret
de signature ne fait partie des fichiers frontend. Sans `AUTH_SECRET` ou
sans clé active, l'accès métier reste fermé.

La génération d'une clé reste opérateur uniquement via
`ops/create-v3-credential.cjs`. La commande affiche une seule fois la clé brute
et une instruction SQL ne contenant que son condensat; la sortie ne doit pas
être conservée dans Git ni dans un artefact partagé.

`POST /api/v3/auth/login` reçoit les champs `user_id` et `access_key`.
La clé doit être la valeur base64url de 32 octets aléatoires (43 caractères);
le corps est plafonné à 1 Kio. Le Worker retrouve le hash dans
`auth_credentials`, vérifie l'expiration/révocation de la clé ainsi que le
statut et le rôle de l'utilisateur D1. Toutes les clés ou identifiants invalides
ont une réponse `401 invalid_credentials`; sans D1 ou `AUTH_SECRET`, le login
renvoie `503 auth_not_configured`. Le succès renvoie un bearer JWT HS256 et
`expires_at`, avec `Cache-Control: no-store`. La révocation empêche les
connexions suivantes; un JWT déjà délivré reste valable jusqu'à son expiration
(une heure) ou à la rotation de `AUTH_SECRET`.

## Routes

| Méthode et route | Accès | Comportement |
|---|---|---|
| `GET /api/v3/health` | Public, sans contenu métier | Version Worker, environnement et état du schéma D1. |
| `POST /api/v3/auth/login` | Public, identifiant + clé d'accès de 256 bits | Vérifie une clé non révoquée d'un utilisateur actif et émet un JWT HS256 d'une heure. Réponse `no-store`; erreurs d'identifiant ou de clé non différenciées. |
| `GET /api/v3/bootstrap` | Utilisateur authentifié et actif | Identité vérifiée par D1 et noms des entités connues. |
| `GET /api/v3/core-data?tables=catalogue,offresVente` | Utilisateur authentifié et actif | Lecture paginée de tables autorisées, sous forme de tableaux indexés par la clé API normalisée. Pour les référentiels, le frontend utilise la clé canonique `referentiels`, mappée par le Worker vers la table D1 `referentiel`; la pagination conserve cette clé. `include_revisions=1` ajoute les révisions D1 uniquement pour les administrateurs. |
| `GET /api/v3/home-data` | Utilisateur authentifié et actif | Projection d'accueil V2 calculée depuis les évènements à venir et le contexte de journées autorisé ; données bornées, sans index complet des transactions. |
| `GET /api/v3/dashboard-summary?year=2026` | Administrateur authentifié | Agrégats annuels D1 (CA, frais, tickets, références produit, missions stock, quantité préparée et journées clôturées). La date réelle de journée prévaut sur la date d’écriture; les tickets/lignes bruts ne sont pas renvoyés. |
| `GET /api/v3/dashboard-details?year=2026` | Administrateur authentifié | Séries mensuelles, totaux par journée/évènement et quantités par parfum/format; réponses agrégées limitées, sans historique individuel. |
| `GET /api/v3/wix-sales/summary?year=2026` | Administrateur authentifié | Agrégats Wix D1 filtrés par date : montants payés nets des remboursements, commandes, produits, quantités, port client/Boxtal et mois. Aucun client ni ticket brut. Route ajoutée à la source PR, migration `0009` et Worker non déployés. |
| `GET /api/v3/wix-sales/orders?year=2026&limit=50&offset=0` | Administrateur authentifié | Historique Wix paginé avec lignes, statuts, montants et coordonnées nécessaires au module Ventes site; `Cache-Control: no-store`, aucun cache IndexedDB. |
| `GET /api/v3/wix-sales/product-details?sku=VB_20&year=2026` | Administrateur authentifié | Quantité, CA et commandes pour un seul SKU, agrégés et paginés en SQL selon période; aucune coordonnée client renvoyée. |
| `POST /api/v3/admin/wix/sync` | Administrateur authentifié, Worker `development`, `WIX_SYNC_ENABLED=true`, secrets serveur présents | Une page Wix read-only de 100 commandes; curseur/différentiel avec recouvrement, paiements/remboursements, écritures D1 idempotentes. Désactivée par défaut; Worker et D1 distants non déployés. |
| `POST /api/v3/integrations/wix/webhook` | JWT Wix RS256 signé, instance autorisée, Worker `development`, gate et clé publique serveur | Enregistre un évènement Wix autorisé dans l’inbox sans payload; déduplication par ID. Désactivé par défaut; aucun webhook V3 souscrit et aucun traitement de l’inbox. |
| `GET /api/v3/vente-rapide-data` | Utilisateur authentifié et actif | Catalogue, offres, contexte de stock/journée autorisé, aperçu agrégé du stock par SKU et résumé des ventes payées de la journée ; aucun historique brut de mouvements n'est renvoyé. |
| `GET /api/v3/cloture-data?journee_id=…&stock_mission_id=…` | Utilisateur authentifié ; journée explicitement affectée au vendeur | Données bornées à la mission de stock et à la journée : évènements liés, journées, tickets, lignes manquantes dans les détails de ticket, frais, mouvements et clôtures. |
| `GET /api/v3/frais-data?stock_mission_id=…` | Utilisateur authentifié ; vendeur affecté à une journée de la mission | Mission de stock, journées associées et frais de cette mission, avec compatibilité ciblée des anciens frais. |
| `GET /api/v3/collective-goal?goal_id=noel-2026` | Utilisateur authentifié et actif | Agrégats de chiffre d'affaires et contributions calculés sur les journées définies dans D1. |
| `GET /api/v3/collective-goal/seller-details?goal_id=noel-2026&seller_id=U_JEROME` | Utilisateur authentifié et actif | Agrégats du vendeur, ventilation des paiements et quantités par produit, sans renvoyer les tickets individuels. |
| `GET /api/v3/changes?cursor=0&limit=100` | Utilisateur authentifié et actif | Flux borné du journal de changements. L'administrateur voit tous les changements ; le vendeur ne reçoit que les lignes encore présentes et visibles dans son périmètre. |
| `POST /api/v3/payments/attempts` | Utilisateur authentifié ; préproduction seulement avec `PAYMENT_ATTEMPTS_WRITE_ENABLED=true` | Crée une tentative SumUp durable et à usage vendeur, liée à une journée, son évènement d'origine et sa mission de stock. La devise est EUR, le montant est en centimes et la référence externe doit être une UUID aléatoire longue. Expiration après 30 minutes. |
| `POST /api/v3/payments/verify` | Utilisateur authentifié ; préproduction seulement avec `SUMUP_VERIFICATION_ENABLED=true` et les secrets SumUp configurés dans le Worker | Vérifie la tentative enregistrée auprès de l'API SumUp côté serveur, compare référence, marchand, montant et devise, refuse échec/remboursement/chargeback, limite les vérifications, et ne conserve que l'état minimal. Le jeton et la réponse brute SumUp ne sont jamais renvoyés ni enregistrés. |
| `POST /api/v3/sync/sales` | Utilisateur authentifié ; écriture aussi verrouillée par environnement | Accepte `operation_id`, `transaction`, `lines` et, pour SumUp, `payment_attempt_id`. Le Worker écrit transaction, lignes, mouvements dérivés, consommation de preuve vérifiée et curseur de changement dans un batch atomique. Une tentative non vérifiée, déjà consommée ou discordante est refusée. |
| `POST /api/v3/sync/fees` | Utilisateur authentifié ; écriture aussi verrouillée par environnement | Upsert idempotent d'un frais attribué à l'utilisateur authentifié, avec `expected_revision`, contrôle du contexte évènement/journée/stock et journal de changement atomique. Accepte l'alias V2 `montant` ou le champ canonique `montant_ttc`, en rejetant deux montants contradictoires. |
| `POST /api/v3/sync/closures` | Utilisateur authentifié ; écriture aussi verrouillée par environnement | Écrit le snapshot de clôture, les mouvements de comptage, la journée et la mission de stock dans un batch D1 idempotent et protégé par révisions. |
| `POST /api/v3/sync/stock-preparation` | Utilisateur authentifié ; écriture aussi verrouillée par environnement | Écrit en batch D1 atomique et idempotent. Un administrateur peut créer une mission à révision 0 et rattacher des journées non affectées; une mission partagée peut couvrir plusieurs évènements. Accepte `PREPARATION` et `REAPPROVISIONNEMENT`; un report n'envoie aucun mouvement. Vérifie révisions, relations jour/évènement/stock, statuts ouverts et unicité des préparations actives par SKU; les lignes annulées `annule/annulee` à quantité zéro ne comptent pas comme préparation active. Gate métier fermé. |
| `POST /api/v3/sync/production` | Administrateur authentifié; `ENVIRONMENT=development` et `PRODUCTION_WRITE_ENABLED=true` requis | Accepte `operation_id`, `bundle_type` (`recipe`, `cuvee`, `materials`) et 1 à 40 lignes allowlistées avec `expected_revision`; limite le corps à 192 Kio. Vérifie les colonnes et révisions; lie matière/lot/mouvement d’achat et cuvée/consommation/lot/mouvement négatif; la quantité restante doit correspondre au solde serveur. Batch atomique, rejeu idempotent; gate fermé par défaut. |
| `POST /api/v3/sync/event-plans` | Administrateur authentifié ; écriture aussi verrouillée par environnement | Écrit une inscription, son évènement confirmé éventuel et les journées prévues/annulées dans un batch D1 idempotent, avec révisions explicites. Une création d'évènement requiert une inscription acceptée ; une journée déjà affectée au stock, commencée ou clôturée ne peut pas être écrasée. |
| `POST /api/v3/sync/clients` | Administrateur authentifié ; développement seulement avec `CLIENTS_WRITE_ENABLED=true` | Upsert idempotent d'une fiche client avec `operation_id`, les colonnes exactes de l'onglet V2 `clients` et `expected_revision`. Le client, le reçu d'idempotence et le journal de changement sont écrits atomiquement. La route est fermée par défaut. |
| `POST /api/v3/sync/pro-orders` | Administrateur authentifié ; développement seulement avec `PRO_ORDERS_WRITE_ENABLED=true` | Écrit atomiquement une commande déjà facturée, ses lignes et la référence d'une facture déjà émise. Vérifie client/révision, HT=TTC, TVA 0 %, total, numéro de facture unique et idempotence. N'émet ni n'envoie aucun document. Gate absent par défaut. |
| `POST /api/v3/sync/pro-order-activities` | Administrateur authentifié ; développement seulement avec `PRO_ORDERS_WRITE_ENABLED=true` | Écrit atomiquement une activité dépôt-vente (commande, lignes et document-placeholder facultatif). Contrôle le client/révision, les SKU, le stock net, les quantités et l'idempotence. Gate absent par défaut; le document `facture_a_creer` n'est ni émis ni envoyé. |
| `GET /api/v3/admin/import/status?import_id=…` | Administrateur authentifié | État de l'import, reçus par lot et nombres de lignes par table pour cet `import_id`; aucun contenu de ligne n'est renvoyé. |
| `POST /api/v3/admin/import/batches` | Administrateur authentifié; `ENVIRONMENT=development` et `IMPORT_WRITE_ENABLED=true` requis | Exige `confirm_import_id` identique à `import_id`; insère 1–50 enregistrements typés (corps ≤256 Kio) dans une table allowlistée; refuse collisions, replays modifiés et imports annulés; reçoit les replays identiques sans doublon. Le flag est absent par défaut en préproduction.
| `POST /api/v3/admin/import/rollback` | Administrateur authentifié; `ENVIRONMENT=development` et `IMPORT_WRITE_ENABLED=true` requis | Exige `import_id`, la même valeur dans `confirm_import_id` et un motif de 1–200 caractères. Une transaction D1 écrit un tombstone permanent, supprime les seules lignes avec `_source_import_id`, les reçus et le run; bloque la réapplication et rend le rejeu idempotent. Corps limité à 4 Kio.

### Préproduction vérifiée — 8 décembre 2026

Le Worker `lugdurum-api-v3-dev` du compte Cloudflare Lugdurum est en API `.44` à 100 % sur le déploiement `47fc63a1-8a5a-4e10-a8e1-52ac424c3bef`. Le run fondations #418 (`47999817510`) vérifie HTTP 200, environnement `development`, API `.44`, schéma D1 `0008` et base prête. Profil confirmé : `lugdurum@gmail.com`. La seule valeur de secret listée est `AUTH_SECRET`; les gates d’import, vente, métier et paiement restent absents.

Une lecture seule de la liste des projets Pages du compte Lugdurum ne trouve aucun projet. Le Worker API est disponible en préproduction; l’interface V3 demeure locale tant qu’une origine statique de préproduction isolée n’est pas créée.

L’import réel Sheets n’a pas commencé. Le préflight lecture seule du 7 décembre prépare 3 287 lignes en 75 lots; aucune donnée source n’a été écrite dans D1. Le lot synthétique `TEST_V3_IMPORT_20261207` reste à annuler après diagnostic.
### Synchronisation d'un client — lot .42

- Le corps de `POST /api/v3/sync/clients` contient `operation_id`, `client` et `expected_revision`. Le client ne peut porter que les 19 colonnes de l'onglet V2 : `client_id`, `type_client`, `nom_commercial`, `raison_sociale`, `siren`, `siret`, `email`, `telephone`, `adresse`, `code_postal`, `ville`, `contact_nom`, `statut`, `conditions_paiement`, `remise_habituelle`, `source_contact`, `note`, `created_at`, `updated_at`. Les champs techniques IndexedDB sont exclus du payload.
- La route réserve les mutations à un administrateur et exige `ENVIRONMENT=development` ainsi que `CLIENTS_WRITE_ENABLED=true`. Les révisions attendues protègent créations et modifications concurrentes. Le même `operation_id` et le même contenu renvoient le reçu précédent sans dupliquer le journal. Une révision périmée produit `client_revision_conflict`.
- Le batch D1 enregistre le client, `sync_operations` et `change_log` atomiquement. Il n'existe pas de suppression physique : l'interface peut archiver/réactiver une fiche par le champ V2 `statut`.
- L'interface locale `clients-v3.html?backend=v3` lit les fiches via `getCoreData`, met à jour le cache IndexedDB en préservant les opérations locales et enregistre toute modification avant un envoi éventuel. Une réponse `client_write_disabled` laisse l'opération locale à intervenir; elle ne constitue jamais une confirmation dans D1.
- En préproduction actuelle, `CLIENTS_WRITE_ENABLED` est absent. Les écritures de cette route restent donc fermées.
- Lot .55 (UI préproduction locale) : un HTTP 409 `client_revision_conflict` est un conflit terminal, sans retry automatique. La page relit D1 avec `include_revisions=1`, compare les champs et demande un choix explicite. « Utiliser la version D1 » remplace ou retire la copie locale et clôt l’opération en IndexedDB dans une trans…11860 tokens truncated…ion de conformité. La route reste verrouillée et aucun essai d'écriture en D1 réelle n'a été fait.


### Consultation admin des commandes professionnelles — lot .44a

- La page `pro-orders-v3.html?backend=v3` récupère les collections en utilisant les clés canoniques de la façade (`commandesPro`, `commandesLignes`, `documents`), `include_revisions=1`, limite de 500 par requête et curseur keyset jusqu'à 5 000 lignes par collection. Les enregistrements restent stockés dans les stores IndexedDB `commandes_pro`, `commandes_pro_lignes` et `documents`.
- Le Worker `GET /api/v3/core-data` autorise ces tables à l'administrateur; `SELLER_READ_TABLES` ne les contient pas et le Worker renvoie 403 à un vendeur. Aucune nouvelle route backend n'est nécessaire.
- Après lecture complète, les entités sont mises en cache dans les stores IndexedDB correspondants avec `preservePending: true`; le profil hors ligne relit le cache sans requête Worker. La page n'utilise pas Apps Script.
- L'écran permet recherche par client, identifiant de commande, numéro/type de document, note, SKU ou nom produit; filtre d'état; pagination d'écran; affichage des quantités source exactes `quantite_deposee`, `quantite_vendue`, `quantite_reprise`, `quantite_facturee`. La consultation reste sans écriture.
- E2E synthétiques sur 12 commandes : page 1/2, filtre actif, recherche ID/produit, détails de ligne et cache IDB; `TEST_*` uniquement. Le run navigateur final `47829714552` réussit à 252/252 sur WebKit iPhone, Chromium Android et desktop; migration/santé `47829714252` : 386/386 et HTTP 200, Worker .33, D1 0005 prête. Le run antérieur `47828181536` a détecté l'alias API incorrect, corrigé avant le run final.
- Aucun changement Worker/D1 ni write métier pour .44a; gate `PRO_ORDERS_WRITE_ENABLED` absent.

### Suite .44b — cycle de dépôt-vente

Le prochain lot doit conserver la sémantique V2 de `reapprovisionnement-facture.js` : stock net par client et SKU égal à la somme `quantite_deposee - quantite_vendue - quantite_reprise` sur les commandes valides; réassort ajouté au dépôt; ventes distinctes et seules ventes facturées; reprises limitées au stock net disponible; opérations append-only; document de facture éventuel créé au statut `facture_a_creer` sans émission, numéro, PDF ni prestataire. Un client existant confirmé doit être référencé par révision. L'ensemble est persisté atomiquement en IndexedDB avec une opération idempotente; la route Worker dédiée doit valider rôle, client, catalogue/SKU, date, quantités, totaux et stock dans une transaction D1. Le gate reste absent/fermé; tests SQLite locaux/synthétiques uniquement. Toute évolution de schéma doit être migrée uniquement sur D1 de développement après validation CI.


### Lot .44b — activités de dépôt-vente

- Le frontend réserve `POST /api/v3/sync/pro-order-activities` aux opérations créées dans la page admin `pro-orders-v3.html?backend=v3`. Le POST n'est tenté qu'après persistance atomique de la commande, des lignes, du document-placeholder et de l'opération dans IndexedDB; un refus du Worker reste un état local non confirmé.
- Corps : `operation_id`, `commande`, `lignes`, `document` (objet ou `null`) et `expected_revisions.client`. Le Worker vérifie le rôle admin, `ENVIRONMENT=development`, le gate `PRO_ORDERS_WRITE_ENABLED=true`, le format métier, la révision client, l'existence des SKU, le stock net et l'absence de collisions d'identifiants avant toute écriture.
- Une transaction D1 enregistre les enregistrements métier, le reçu d'opération et `change_log`; le fingerprint rend le rejeu identique idempotent et le rejeu divergent conflictuel. Les quantités déposée/vendue/reprise/facturée restent distinctes. Pour le 20 cL global, le SKU `VIRT_20CL_MIXTE` agrège seulement la vente; les réassorts restent portés par les SKU parfum.
- L'interface ne crée aucun document fiscal : une facture associée est seulement marquée `facture_a_creer`, sans numéro, prestataire, PDF ou appel externe. Le gate reste absent en préproduction et aucune activité n'a été écrite dans D1.
- Le .44c restaure la création client inline. Les champs `clients` sont persistés localement selon les 19 colonnes V2 et un `client.upsert` de révision attendue 0. L'opération `pro-order.activity` dépend de cette opération via `depends_on_operation_id`; cette relation reste locale et ne change pas le contrat HTTP.
- Tant que le client n'est pas confirmé, la synchronisation ne poste aucune activité. Après confirmation du client, le frontend relit sa révision IndexedDB et l'envoie dans `expected_revisions.client`; le 0 local initial n'est jamais transmis au Worker comme révision confirmée. Le gate `CLIENTS_WRITE_ENABLED` reste absent, aucun POST métier n'est activé en préproduction et aucun enregistrement .44c n'a été écrit dans D1.

### Lot .44c — création inline du client

- La relation entre `client.upsert` et `pro-order.activity` est une dépendance locale IndexedDB. Les endpoints restent ceux déjà décrits : `POST /api/v3/sync/clients`, puis `POST /api/v3/sync/pro-order-activities`.
- Le POST de l'activité attend la confirmation du client et prend la révision confirmée courante; ne jamais poster avec `expected_revisions.client=0`. Le gate client reste fermé en développement jusqu'à validation explicite de toute la chaîne métier.
- Tant que les gates sont fermés, la page et les tests utilisent des données synthétiques et des réponses Worker simulées; aucune écriture client, commande, ligne, document ou opération métier n'est faite dans D1.


## Recettes, production et matières premières — état au 7 décembre 2026

- Les alias `core-data` incluent les neuf tables de recettes/cuvées/matières et l'IndexedDB V3 possède les stores correspondants, mais aucun endpoint de synchronisation V3 ne les écrit à ce jour.
- La relecture en lecture seule de `lugdurum-v3-dev` confirme 0 ligne dans `recettes`, `recettes_ingredients`, `ingredients`, `cuvees`, `cuvees_ingredients_reels`, `matieres_premieres`, `matieres_lots`, `cuvees_matieres_consommees` et `mouvements_matieres`; `rows_written=0`, `changed_db=false`.
- Le prochain contrat à ajouter doit être un bundle admin explicite, atomique et idempotent, avec révisions optimistes par ligne, historique `change_log`, synchronisation locale IndexedDB et gate serveur fermé par défaut. Aucun endpoint générique arbitraire de table ne doit être exposé.
- Les pages V2 de référence sont `recettes-dashboard`, `recettes-historique`, `recettes-production` et `matieres-premieres`. La migration doit préserver versions/duplication de recette, calcul des ingrédients au litre, coûts spécifiques, matières par lots, mouvements, consommation de cuvée et archivage.

- Vérification source le 7 décembre 2026 : les onglets `recettes`, `recettes_ingredients`, `ingredients`, `cuvees`, `cuvees_ingredients_reels`, `matieres_premieres`, `matieres_lots`, `cuvees_matieres_consommees` et `mouvements_matieres` contiennent leurs en-têtes mais aucune ligne métier. L'import source de ces tables n'a donc aucune ligne à reprendre actuellement.


## Validation du lot .44c — 7 décembre 2026

- Le parcours de création inline de client, détection SIRET, dépendance locale et reprise offline passe la suite navigateur **273/273** (`47854496068`) sur WebKit iPhone, Chromium Android et desktop. Tests métier/fondations **395/395** (`47854495936`); le health vérifie Worker `.34`, environnement `development` et D1 `0005` prête.
- Les gates `CLIENTS_WRITE_ENABLED`, `PRO_ORDERS_WRITE_ENABLED` et les autres gates métier restent absents/fermés. Les scénarios vérifient la file locale et les réponses simulées; aucune écriture métier n'a été exécutée dans D1.
- La vérification de smoke en lecture seule est verte, mais son login synthétique a été ignoré faute de secrets Actions configurés; cela ne constitue pas une preuve de login réel.


## .45a — endpoint de synchronisation production (backend en préproduction)

- Route ajoutée : `POST /api/v3/sync/production`. Accès admin uniquement, développement uniquement, gate `PRODUCTION_WRITE_ENABLED=true` requis; gate absent par défaut et Worker .34 non redéployé.
- Le corps contient `operation_id`, `bundle_type` (`recipe`, `cuvee`, `materials`) et 1 à 40 entrées `rows` au format `{ table, row, expected_revision }`. Chaque type dispose d'une allowlist fixe des tables source; les colonnes sont validées par `SOURCE_TABLES`. Toute écriture conserve les identifiants/colonnes V2.
- Une transaction D1 vérifie toutes les révisions avant insertion, écrit le bundle, les opérations idempotentes et les entrées `change_log`; les conflits renvoient HTTP 409 et les bundles invalides sont rejetés avant insertion. Taille maximale 192 Kio. Pas de suppression physique; les pages archivent par statut.
- tests SQLite simulés sur données synthétiques : gate fermé, bundle recette atomique, rejeu idempotent, conflit de révision et incohérence recette/ingrédient; **398/398 tests métier** sur `47859373981`.
- Le contrat de transport existe maintenant, mais la persistance atomique de bundle dans IndexedDB, l'enqueue/sync frontend et les pages recette/cuvée/matières restent à implémenter. Aucun POST de ce type n'a été envoyé au Worker déployé ou à D1 Cloudflare.


## .45b — file IndexedDB des bundles de production (candidate)

- L'interface V3 stocke chaque bundle complet avant synchronisation par \`persistProductionBundle\`, dans les stores métier existants et \`pending_operations\`, dans une seule transaction IndexedDB.
- \`bundle_type\` reste limité à \`recipe\`, \`cuvee\` et \`materials\`; les tables suivent les mêmes listes strictes que le Worker .45a. Les relations recette/ingrédients et cuvée/consommations/mouvements sont contrôlées avant l'écriture locale.
- Chaque ligne porte une \`expected_revision\`; une révision absente, périmée ou déjà en attente bloque l'ensemble du bundle. Les métadonnées locales \`_server_revision\` et \`_v3_sync_state\` ne sont pas envoyées au Worker.
- Le synchroniseur n'envoie \`production.save\` qu'après authentification, via \`POST /api/v3/sync/production\` avec \`credentials: omit\`. Hors ligne, l'opération reste persistée dans IndexedDB. \`production_write_disabled\` passe en intervention sans retry automatique.
- Les stores métier ne passent à \`synced\` qu'après vérification de chaque révision de l'accusé serveur. L'horodatage serveur \`updated_at\` est appliqué à l'accusé pour garder le cache cohérent.
- Ce lot est limité au service local et au transport; les pages recette, cuvée, matières et historique restent à construire. Le gate \`PRODUCTION_WRITE_ENABLED\` reste fermé, et le Worker .34 déployé n'est pas modifié.



## Prévisualisation recettes, cuvées et matières — lot .46a

Les pages `production-dashboard-v3.html`, `recipes-v3.html`, `cuvees-v3.html` et `materials-v3.html` sont des modules parallèles au V2, réservés à la prévisualisation locale `localhost`/`127.0.0.1?backend=v3`. Elles s'authentifient comme administrateur, lisent les tables via `getCoreDataV3` avec révisions et pagination, puis mettent à jour le cache IndexedDB. Aucun fallback Apps Script n'est prévu.

L'interface crée des bundles locaux `production.save` via `persistProductionBundle`, limitées aux colonnes autorisées des tables recettes, cuvées et matières. Le contrôleur .46a n'appelle pas `syncOnce` et ne fait aucun POST de production. Les enregistrements restent en attente locale jusqu'à validation du Worker et ouverture intentionnelle du gate en environnement contrôlé. Pour la création d'une cuvée, un lot de matière ne peut être débité que si sa révision serveur est confirmée; sa quantité, le mouvement de consommation et la ligne de cuvée partagent le même bundle atomique. Un mixte de bouteilles est entré manuellement. Les calculs de coût ignorent explicitement les unités incompatibles ou les prix absents.

### Archivage de cuvée — lot .46b

La liste V3 permet d'archiver une cuvée uniquement si elle porte une révision D1 positive et n'a pas d'opération locale en attente. L'opération `production.save` ne met à jour que la ligne `cuvees`, avec `expected_revision`, `statut=archivee`, `closed_at` et `updated_at`; elle ne recrée ni consommation ni mouvement de matière. Un brouillon non confirmé reste visible et indique que l'archivage attend sa confirmation D1. Cette action est conservée localement dans IndexedDB et aucun POST n'est envoyé tant que le synchroniseur de production et son gate restent fermés. Tests unitaires production V3 **9/9**; le routeur Worker est testé sur SQLite isolée : révision incrémentée, rejeu idempotent, conflit périmé, aucun mouvement; deux cas UI E2E ajoutés sans exécution locale faute de binaires Playwright.

### Benchmark synthétique des caches — lot .46c

`tests/e2e/v3-storage-benchmark.spec.cjs` mesure dans les vrais moteurs Playwright (WebKit mobile, Chromium mobile et Chromium desktop) trois opérations comparables sur 500 transactions synthétiques de 20 tours : lecture complète, recherche de la dernière clé et ajout d'une ligne. La V2 utilise le cache JSON `lugdurum_transactions_backup` dans localStorage; la V3 utilise les méthodes IndexedDB actuelles. Chaque projet attache un JSON avec p50/p95, moteur, taille sérialisée et confirmation de parité du jeu synthétique. Le test ne contacte ni Worker ni D1 et n'impose pas de seuil de vitesse. Il s'agit d'un microbenchmark de cache, pas d'une mesure de parcours complet ni d'un appareil iPhone physique; aucun gain ne sera annoncé avant l'obtention et l'examen des artefacts CI. Commande : `npm run benchmark:v3:storage`.


## Service worker et cache des pages de production — .46a

Le service worker partagé versionné met en cache le shell public des quatre pages production V3, leurs CSS et modules JavaScript. Il ne met en cache aucune donnée métier ni appel Worker: les API préproduction sont cross-origin et restent réseau uniquement. Le module production n'enregistre le shell qu'après une lecture Worker réussie dans une session admin. Au rechargement hors ligne, l'authentification reste soumise au profil local déjà validé; les données proviennent exclusivement d'IndexedDB.


## État synchronisé au checkpoint de reprise — 8 décembre 2026

### Préproduction et validations

Worker `.44` à 100 % sur le compte Lugdurum. Migration `.0008` appliquée atomiquement à D1 dev. Health CI `47951726866` : HTTP 200, `environment=development`, schéma `0008`, base prête. Fondations : 436/436; E2E navigateur `47951726920` : 312/312; vente rapide et simulation Apps Script réussies.

### Alignement du schéma SumUp — `.0008` appliquée

Le schéma D1 live avait une FK invalide de `sumup_payment_attempts.stock_mission_id` vers `missions_stock.stock_mission_id`, alors que la PK est `mission_id`; des colonnes de vérification attendues par le Worker manquaient aussi. La migration `.0008` a reconstruit la table canonique derrière un garde exigeant zéro tentative et zéro annulation. Lecture après migration : FK corrigée vers `missions_stock(mission_id)`, colonnes `sumup_status`, `transaction_code`, `verify_count`, `last_checked_at` présentes; 0 tentative, 0 annulation.

### Import/réconciliation Sheets → D1 — dernier blocage

Préflight lecture seule : 3 287 lignes, 27 onglets, 75 lots et sept orphelins historiques documentés. Aucune ligne source écrite.

Le lot synthétique `TEST_V3_IMPORT_20261207` reste à annuler par le Worker : un reçu et une ligne `ingredients`. Le rollback antérieur échouait sur la FK désormais corrigée. `IMPORT_WRITE_ENABLED` est absent; le credential admin synthétique précédent a expiré. Prochaine étape : renouveler un credential temporaire strictement pour `TEST_IMPORT_ADMIN_20261207`, ouvrir le gate brièvement, valider rollback, rejeu bloqué par tombstone et nettoyage via le Worker, puis refermer le gate. Ne pas utiliser de suppression métier directe D1.

`ops/apply-v3-import.cjs` reste la seule voie d’import réel après preuve de rollback/rejeu/tombstone : préflight réussi, confirmation exacte, vérification de chaque reçu, fingerprint et compte.

### Choix des journées préparation/report/réapprovisionnement

- En mode report, la page retire de la sélection les journées déjà associées à la mission de stock; seules les nouvelles journées ouvertes sont incluses dans le bundle. Le report n'ajoute aucun mouvement.
- En mode réapprovisionnement, la journée présente dans le contexte d'entrée est présélectionnée. Une seule journée doit rester sélectionnée; le mouvement `REAPPROVISIONNEMENT` est lié à cette journée. Les opérations déjà pending sont coalescées dans IndexedDB uniquement si leur type et leur état autorisent le remplacement.


## Navigation V3 — évènement vers préparation du stock (.47)

Après la création locale d’un évènement accepté, la page `inscriptions-evenements.html?backend=v3` expose le lien `preparation-stock-v3.html?backend=v3&event_mission_id=<mission_id>`. La valeur transmise est `missions_vente.mission_id`, c’est-à-dire l’évènement, et non une mission de stock.

À l’ouverture, la page de préparation garde « nouvelle mission de stock » sélectionnée et présélectionne toutes les lignes `journees_vente` dont `mission_id` correspond à `event_mission_id`, qui ne sont ni clôturées ni déjà rattachées à un `stock_mission_id`. Lors de la lecture Worker, les événements, journées, missions de stock et mouvements marqués `_v3_sync_state=pending` dans IndexedDB sont fusionnés par clé métier; une ligne locale en attente prévaut sur la copie distante de même identifiant. Les caches synchronisés absents de la lecture Worker ne sont pas ajoutés.

La lecture ne poste aucune écriture. L’utilisateur peut ajuster la sélection et associer ces journées à une mission de stock multi-évènement; la synchronisation demeure une opération distincte, en file IndexedDB et soumise aux gates Worker. E2E : 30/30 sur WebKit iPhone, Chromium Android et desktop dans le run `47958498698`.



## Arbitrage des conflits de révision client — commandes professionnelles (.57)

Lorsqu’une synchronisation `pro-order.save` renvoie `409 pro_order_client_revision_conflict`, l’opération passe en état `conflict`. Le client peut ensuite être relu explicitement par `GET /api/v3/core-data?tables=clients&include_revisions=1` (pagination incluse). La résolution vérifie que la révision D1 est entière et supérieure à la révision de l’opération, et qu’aucune modification client locale n’est pendante.

L’arbitrage IndexedDB met à jour le cache client, marque l’ancienne opération `superseded`, puis ajoute dans la même transaction une nouvelle opération `pro-order.save` avec un nouvel `operation_id`/clé d’idempotence et `expected_revisions.client` actualisée. Commande, document et lignes conservent leurs identifiants. Le Worker ne reçoit une tentative unique qu’après le choix explicite de l’administrateur. Un autre 409 reste un conflit; aucun retry automatique n’est fait. Le même contrat est désormais appliqué à `pro-order.activity` (voir le lot .58 ci-dessous).


## Arbitrage des conflits de révision client — activités de dépôt (.58)

Le traitement du conflit `409 pro_order_client_revision_conflict` s’applique aussi aux opérations `pro-order.activity` envoyées vers `POST /api/v3/sync/pro-order-activities`. Une réponse 409 reste en état `conflict`; le bouton générique de retry est masqué pour tous les conflits. Seul le conflit de révision client propose « Relire le client dans D1 et reprendre ».

Après cette action explicite, le client est relu via `GET /api/v3/core-data?tables=clients&include_revisions=1`, avec pagination. La révision doit avoir avancé et le client local ne doit pas porter de modifications en attente. Dans une transaction IndexedDB, l’ancienne opération `pro-order.activity` passe à `superseded`, le cache reçoit la version D1 et une nouvelle opération reçoit un identifiant d’idempotence distinct et la révision client actuelle. Les identifiants de commande, lignes et document ne changent pas. Le Worker ne reçoit qu’une tentative ponctuelle après validation utilisateur; tout nouveau conflit demeure explicite. Les gates Worker et D1 restent fermés.


## Correction UI dépôt — activation après retour 409 (.58.1)

Après la réponse de conflit, l’interface ne permet l’arbitrage qu’une fois l’opération initiale terminée et `state.busy` remis à faux. Le rendu est rafraîchi dans le `finally` du formulaire; il n’y a toujours aucun retry automatique. L’E2E vérifie le bouton actif et l’absence du retry générique.


## Aperçu local des documents professionnels — .59/.60

La page `factures-pro.html?backend=v3` n’active le parcours V3 que sur `localhost` ou `127.0.0.1`, avec configuration de développement explicite. Avant toute requête Worker, le rôle de session doit être `admin`; un vendeur voit l’écran d’accès restreint et aucun GET `core-data` n’est effectué.

Une session admin lit par `GET /api/v3/core-data` les alias API `clients`, `commandesPro`, `documents`, `commandesLignes` et `catalogue`, avec pagination, limite de lignes et révisions. Le cache IndexedDB utilise les stores canoniques `clients`, `commandes_pro`, `documents`, `commandes_pro_lignes` et `catalogue`; la mise à jour conserve les écritures pendantes avec `preservePending: true`. Hors ligne, la page lit uniquement les lignes déjà présentes après reprise du profil offline. Le jeton reste dans la mémoire de la page; le détail reste inline.

Le détail restitue les informations métier existantes de la V2 : numéro, dates avec repli de l’échéance sur la livraison prévue, statut, mode de paiement, référence prestataire, montants HT/TVA/TTC, client et lignes avec SKU, quantités/prix compatibles avec les aliases historiques et taux de TVA. Les références techniques sont repliables. Un PDF existant n’est ouvrable que si `pdf_url` est une URL absolue HTTPS. Aucun numéro n’est inventé, aucun document n’est créé ou modifié, aucun e-mail n’est envoyé, aucun prestataire n’est appelé et aucune écriture métier n’est postée. Aucun contrat HTTP ni Worker ne change.

Le shell PWA pro v6 précache les fichiers HTML/CSS/JS locaux; les API restent réseau uniquement. Les tests E2E couvrent lecture admin, détail inline, absence de POST métier, refus vendeur avant GET et reprise hors ligne. Les runs #547 (`47999817582`) et #548 (`48002041978`) ont chacun **356/357**; les 356 autres cas passent sur WebKit iPhone, Chromium Android et desktop. L’échec isolé WebKit se produit au chargement initial de la liste après login. Le test #549 garde le shell réellement contrôlé par le service worker, mais injecte le Worker synthétique via `window.fetch` afin que le service worker ne contourne pas le mock réseau. Ce correctif n’implique aucun changement Worker ou contrat API.


## Validation du shell documents hors ligne — navigateur #549 (8 décembre 2026)

Run GitHub Actions `48004663673` sur le HEAD `481cad5518dd8219664b32208f1094e90cefc21d` : **357/357** tests navigateur réussis. Contrôles ciblés : parcours évènement→préparation stock `45/45`, quota WebKit iPhone `1/1`, shell offline `5/5`, reprise de file `5/5`. Le mock de l’API Worker dans `window.fetch` stabilise le test lorsque le vrai service worker contrôle la page; le shell et la reprise offline conservent le service worker réel. Ce run valide le browser simulé, pas le login live du Worker ni la disponibilité du frontend sur Pages.

