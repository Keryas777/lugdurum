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
| `POST /api/v3/sync/production` | Administrateur authentifié; `ENVIRONMENT=development` et `PRODUCTION_WRITE_ENABLED=true` requis | Accepte `operation_id`, `bundle_type` (`recipe`, `cuvee`, `materials`) et 1 à 40 lignes allowlistées avec `expected_revision`; limite le corps à 192 Kio. Vérifie les colonnes et révisions; lie matière/lot/mouvement d’achat et cuvée/consommation/lot/mouvement négatif; la quantité restante doit correspondre au solde serveur. Un bundle `materials` peut aussi archiver seul un lot existant si son solde est nul; les autres colonnes doivent être inchangées et aucun mouvement n’est créé. Batch atomique, rejeu idempotent; gate fermé par défaut. |
| `POST /api/v3/sync/event-plans` | Administrateur authentifié ; écriture aussi verrouillée par environnement | Écrit une inscription, son évènement confirmé éventuel et les journées prévues/annulées dans un batch D1 idempotent, avec révisions explicites. Une création d'évènement requiert une inscription acceptée ; une journée déjà affectée au stock, commencée ou clôturée ne peut pas être écrasée. |
| `POST /api/v3/sync/clients` | Administrateur authentifié ; développement seulement avec `CLIENTS_WRITE_ENABLED=true` | Upsert idempotent d'une fiche client avec `operation_id`, les colonnes exactes de l'onglet V2 `clients` et `expected_revision`. Le client, le reçu d'idempotence et le journal de changement sont écrits atomiquement. La route est fermée par défaut. |
| `POST /api/v3/sync/pro-orders` | Administrateur authentifié ; développement seulement avec `PRO_ORDERS_WRITE_ENABLED=true` | Écrit atomiquement une commande déjà facturée, ses lignes et la référence d'une facture déjà émise. Vérifie client/révision, HT=TTC, TVA 0 %, total, numéro de facture unique et idempotence. N'émet ni n'envoie aucun document. Gate absent par défaut. |
| `POST /api/v3/sync/pro-order-activities` | Administrateur authentifié ; développement seulement avec `PRO_ORDERS_WRITE_ENABLED=true` | Écrit atomiquement une activité dépôt-vente (commande, lignes et document-placeholder facultatif). Contrôle le client/révision, les SKU, le stock net, les quantités et l'idempotence. Gate absent par défaut; le document `facture_a_creer` n'est ni émis ni envoyé. |
| `GET /api/v3/admin/import/status?import_id=…` | Administrateur authentifié | État de l'import, reçus par lot et nombres de lignes par table pour cet `import_id`; aucun contenu de ligne n'est renvoyé. |
| `POST /api/v3/admin/import/batches` | Administrateur authentifié; `ENVIRONMENT=development` et `IMPORT_WRITE_ENABLED=true` requis | Exige `confirm_import_id` identique à `import_id`; insère 1–50 enregistrements typés (corps ≤256 Kio) dans une table allowlistée; refuse collisions, replays modifiés et imports annulés; reçoit les replays identiques sans doublon. Le flag est absent par défaut en préproduction.
| `POST /api/v3/admin/import/rollback` | Administrateur authentifié; `ENVIRONMENT=development` et `IMPORT_WRITE_ENABLED=true` requis | Exige `import_id`, la même valeur dans `confirm_import_id` et un motif de 1–200 caractères. Une transaction D1 écrit un tombstone permanent, supprime les seules lignes avec `_source_import_id`, les reçus et le run; bloque la réapplication et rend le rejeu idempotent. Corps limité à 4 Kio.
| `POST /api/v3/admin/wix/sync` | Administrateur authentifié; `ENVIRONMENT=development` et `WIX_SYNC_ENABLED=true` requis | Récupère une page Wix bornée, enregistre chaque commande/lignes canoniques avec identifiant Wix stable et avance le curseur uniquement après succès. Gate fermé par défaut. |
| `POST /api/v3/admin/wix/import` | Administrateur authentifié; `ENVIRONMENT=development` et `WIX_CSV_IMPORT_ENABLED=true` requis | Importe un lot CSV canonique borné et idempotent; l’ID Wix est la clé de rapprochement API/CSV. Aucun appel de lecture ou d’écriture Wix n’est effectué. Gate fermé par défaut. |
| `GET /api/v3/admin/wix/import-status?import_id=…` | Administrateur authentifié | État borné des reçus d’import CSV, sans lignes client. |
| `POST /api/v3/integrations/wix/webhook` | Webhook signé; `ENVIRONMENT=development`, `WIX_WEBHOOK_ENABLED=true` et clé publique/instance configurées | Vérifie JWT RS256 et stocke uniquement les métadonnées nécessaires au rejeu et l’empreinte du jeton; le contenu du webhook n’est pas conservé. Gate fermé par défaut. |
| `POST /api/v3/admin/wix/webhook-process` | Administrateur authentifié; `ENVIRONMENT=development`, `WIX_WEBHOOK_PROCESS_ENABLED=true` et secrets Wix configurés | Réclame jusqu’à 25 éléments échus de l’inbox, récupère l’état courant de la commande, puis marque l’évènement traité. Les erreurs sont réduites à des codes sûrs; les reprises ont un délai exponentiel et un bail expirant. Le rejeu réutilise l’upsert canonique; gate fermé par défaut, sans Cron configuré. |
| `GET /api/v3/admin/wix/sync-status` | Administrateur authentifié; `ENVIRONMENT=development` | Diagnostic en lecture seule : horodatages/volumes de sync, compteurs d’inbox par état, résumé du dernier import, nombres de commandes/lignes à rapprocher, état des gates. Aucun curseur Wix, ID/empreinte, ligne de commande, nom de fichier ou champ client n’est renvoyé. |

### Diagnostic Wix en lecture seule — Worker `.50`

`GET /api/v3/admin/wix/sync-status` est une lecture admin du Worker de développement, indépendante des routes qui lancent la récupération, l’import ou le traitement d’une inbox. Elle ne prend aucun paramètre et n’écrit pas en D1. Sur un schéma antérieur à `0009`, elle renvoie `schema_ready=false` et des sous-objets nuls; une erreur de lecture produit un `503` fini. Les quatre gates sont des booléens calculés depuis l’environnement, jamais des valeurs de secret.

La réponse peut inclure `last_success_at`, `last_attempt_at`, `updated_since`, `cursor_present` (booléen sans curseur), code d’erreur réduit, nombres de pages/commandes, compteurs webhook, prochaine échéance agrégée, résumé agrégé du dernier lot CSV et compteurs de commandes/lignes `review`. Elle exclut les IDs Wix, identifiants d’évènement, curseurs opaques, fingerprints, fichiers, commandes, lignes et PII. La page « Ventes site » lance cette lecture séparément; son échec ne bloque pas le résumé ni l’historique paginé.

Le Worker de développement `.50` a été publié par remplacement de contenu le 12 décembre 2026, déploiement `02204526-fe71-4125-85e6-acbeba14895d`, version `3ed55b68-ca6d-4ce4-953e-e8e4f840e528`. Les bindings sont restés `AUTH_SECRET`, `CORS_ORIGINS`, `DB` et `ENVIRONMENT`; les secrets Wix et gates restent absents/fermés. Le workflow fondations `49003869990` valide health `.50`, D1 `0009` et CORS; le navigateur `49003870004` passe 366/366. Le paquet Pages privé est publié par `49004821991` (déploiement preview `44f0b625-4fd4-42fc-bd98-c4b71999e671`), avec 201 challenges Access. Tests locaux synthétiques : suite Node **520/520**, paquet Pages **3/3**; aucun login métier, import, webhook, appel Wix ou écriture métier distante n’est acquis.

### Préproduction vérifiée — 8 décembre 2026

Le Worker `lugdurum-api-v3-dev` du compte Cloudflare Lugdurum répond en API `.45`. Le workflow CI #436 vérifie HTTP 200, `environment=development`, D1 `0008` et `database=ready`. Le déploiement a conservé le secret `AUTH_SECRET` sans exposer sa valeur, la liaison D1 de développement et les variables `development`; aucun gate de vente, métier, import ou paiement n’a été ajouté. Les contrôles CORS live acceptent la racine Pages, l’alias configuré et une preview à un label, et refusent les suffixes trompeurs, les domaines imbriqués et HTTP.

Le projet Pages `lugdurum-v3-preprod` existe, sa branche de production configurée est `main` et sa liste de déploiements est vide. Zero Trust Access protège la racine `lugdurum-v3-preprod.pages.dev` et le wildcard `*.lugdurum-v3-preprod.pages.dev` par OTP e-mail pour les deux adresses autorisées; les challenges anonymes ont été observés. L’accès authentifié et les ressources statiques restent à vérifier après publication.

Le paquet statique V3 est construit séparément par `npm run build:v3:preprod`. Il copie une liste blanche de modules V3 dédiés, enregistre une shell isolée sur chaque page et utilise un accueil neutre; les scripts V2 de l’accueil, des inscriptions et des frais ne sont pas publiés. Le scan local vérifie les identifiants/noms/objectifs internes, les références de fichiers et la reproductibilité du build. Les six tests Playwright spécialisés du paquet passent dans le run #566 sur WebKit iPhone, Chromium Android et desktop; la suite navigateur complète repasse aussi. Le run #565 avait découvert le test V3 depuis la racine V2; `playwright.config.cjs` l’isole et le test Node du paquet empêche la régression. Les onze pages incluses ne signifient pas que tous les parcours V2 ont été transposés.

L’import réel Sheets n’a pas commencé. Le préflight lecture seule du 7 décembre prépare 3 287 lignes en 75 lots; aucune donnée source n’a été écrite dans D1. Le lot synthétique `TEST_V3_IMPORT_20261207` reste à annuler après diagnostic.
### Synchronisation d'un client — lot .42

- Le corps de `POST /api/v3/sync/clients` contient `operation_id`, `client` et `expected_revision`. Le client ne peut porter que les 19 colonnes de l'onglet V2 : `client_id`, `type_client`, `nom_commercial`, `raison_sociale`, `siren`, `siret`, `email`, `telephone`, `adresse`, `code_postal`, `ville`, `contact_nom`, `statut`, `conditions_paiement`, `remise_habituelle`, `source_contact`, `note`, `created_at`, `updated_at`. Les champs techniques IndexedDB sont exclus du payload.
- La route réserve les mutations à un administrateur et exige `ENVIRONMENT=development` ainsi que `CLIENTS_WRITE_ENABLED=true`. Les révisions attendues protègent créations et modifications concurrentes. Le même `operation_id` et le même contenu renvoient le reçu précédent sans dupliquer le journal. Une révision périmée produit `client_revision_conflict`.
- Le batch D1 enregistre le client, `sync_operations` et `change_log` atomiquement. Il n'existe pas de suppression physique : l'interface peut archiver/réactiver une fiche par le champ V2 `statut`.
- L'interface locale `clients-v3.html?backend=v3` lit les fiches via `getCoreData`, met à jour le cache IndexedDB en préservant les opérations locales et enregistre toute modification avant un envoi éventuel. Une réponse `client_write_disabled` laisse l'opération locale à intervenir; elle ne constitue jamais une confirmation dans D1.
- En préproduction actuelle, `CLIENTS_WRITE_ENABLED` est absent. Les écritures de cette route restent donc fermées.
- Lot .55 (UI préproduction locale) : un HTTP 409 `client_revision_conflict` est un conflit terminal, sans retry automatique. La page relit D1 avec `include_revisions=1`, compare les champs et demande un choix explicite. « Utiliser la version D1 » remplace ou retire la copie locale et clôt l’opération en IndexedDB dans une transaction; « Réappliquer ma version » crée une nouvelle clé d’idempotence, reprend la révision D1 courante et archive l’opération précédente comme `superseded`. Les autres 409 restent en intervention manuelle. Les deux choix sont testés en unitaire et E2E; run fondations **441/441**, navigateur **339/339** (#532). Aucun contrat HTTP ne change et aucun gate n’est ouvert.
- Lot .56 : pour un HTTP 409, le client de synchronisation garde uniquement un entier `current_revision` dans `conflict_details` (aucune réponse brute). La page Commandes affiche `pro_order_client_revision_conflict` avec cette révision et n’effectue aucun retry automatique. L’arbitrage reste à faire explicitement; le contrat HTTP et les gates restent inchangés. Tests fondations **441/441** et navigateur **342/342** (#534).

### Aperçu du stock dans la vente rapide

La réponse expose `stock_by_sku`, objet indexé par `sku_id`, et
`stock_preview_available`. La quantité est calculée côté Worker depuis les
mouvements actifs de la mission de stock et de la journée, selon les mêmes
règles d'ouverture, de report, de vente, de perte, de casse et de
réapprovisionnement que le contrôle transactionnel de `POST /api/v3/sync/sales`.
Une valeur `null` signifie qu'aucune ouverture de stock exploitable n'est connue
pour ce SKU. Sans journée autorisée, l'objet reste vide et le drapeau est faux.

Ce résumé ne renvoie aucun mouvement brut et ne constitue jamais une
autorisation de vendre. Il peut devenir ancien dès qu'une autre personne vend
ou modifie le stock. Le Worker recalcule le stock dans la transaction d'écriture
et refuse une vente devenue impossible; les ventes hors ligne restent locales
et le vendeur doit les resynchroniser après retour du réseau.

### Lecture `core-data`

- `tables` est obligatoire, accepte jusqu'à 20 clés ou alias V2. Les tables
  physiques présentes dans le schéma peuvent être demandées par un
  administrateur.
- `limit` vaut par défaut 500 et est plafonné à 500 par table.
- `cursor` est un objet JSON encodé dans l'URL, indexé par nom demandé, par
  exemple `{"catalogue":"SKU_50"}`. Pour une seule table, une valeur simple
  est également acceptée. La pagination utilise la clé métier; les onglets sans
  clé métier utilisent `_source_row_number`.
- La réponse garde les propriétés V2 de premier niveau :
  `catalogue: [...]`, `offresVente: [...]`. `pagination` donne `has_more` et le
  `next_cursor` propre à chaque table.
- Les valeurs numériques et booléennes dont les colonnes sont connues sont
  reconverties depuis leur stockage source texte. Les colonnes techniques
  `_source_*` et `_revision` ne sont pas renvoyées. Si un administrateur fournit
  `include_revisions=1` (ou `true`), les lignes exposent `_server_revision` pour
  les écritures V3 protégées par révision. Un vendeur reçoit `revisions_admin_only`
  s'il demande cette option.
- Un vendeur peut lire le catalogue, les offres, les listes de référence, les
  profils actifs sans adresse courriel, ainsi que les données métier associées
  aux journées où son `user_id` figure dans `vendeurs_autorises`. Cette portée
  est calculée côté Worker; le filtre du navigateur n'est pas accepté comme
  preuve.
- Les tables clients, commandes, documents, recettes, matières, inscriptions
  et référentiels larges sont réservées à l'administrateur à ce stade.
- Les erreurs utilisent un objet sans contenu sensible : `invalid_tables`,
  `invalid_limit`, `invalid_cursor`, `table_not_authorized` ou
  `core_data_unavailable`.

### Plans d'évènements et page Inscriptions

- `LugdurumAPI.getEventPlanDataV3()` lit les tables `inscriptions`, `missions`
  et `journees` en pages keyset de 500 lignes au maximum, en demandant les
  révisions administrateur. Elle ne renvoie pas une première page comme si la
  collection était complète.
- Après réception complète des trois collections, leur cache est écrit dans une
  seule transaction IndexedDB. Les lignes ayant une opération locale en attente
  sont conservées à la place de l'ancienne version serveur. Une erreur de lecture
  ne remplace aucun cache.
- La page `inscriptions-evenements.html` offre le mode `backend=v3` uniquement
  depuis `localhost` ou `127.0.0.1`. En mode V3, elle affiche d'abord IndexedDB,
  peut recopier les anciens tableaux localStorage vers IndexedDB en les marquant
  `legacy`, puis tente une lecture Worker. Les entrées historiques sans révision
  ne sont pas considérées comme modifiables côté serveur.
- Les nouvelles inscriptions et les plans acceptés sont enregistrés ensemble
  dans IndexedDB et dans une seule opération `event-plan.save`. L'échec ou
  l'absence du synchroniseur ne provoque aucun retour vers Apps Script. Le mode
  V3 reste opt-in et la page revient au parcours V2 par défaut.
- Le formulaire d'aperçu charge le client `LugdurumV3Auth` uniquement dans ce
  mode local. La clé sert à ouvrir une session, puis le champ est vidé; le JWT
  est conservé dans la fermeture JavaScript, avec expiration automatique, et
  n'est pas écrit en stockage navigateur. Aucune clé de préproduction n'est
  incluse dans le dépôt.
- Le Worker `.17` permet à l'administrateur de récupérer `_server_revision` via
  `core-data` et ajoute l'authentification opérateur. La préproduction possède
  maintenant un credential synthétique limité dans le temps; login et lectures
  réelles ont été vérifiés. Les écritures restent fermées par défaut tant que
  `BUSINESS_WRITE_ENABLED` ou `SALES_WRITE_ENABLED` sont absents.

### Lecture `vente-rapide-data`

- Accepte les identifiants de contexte `stock_mission_id` et `journee_id` ; les
  alias historiques de mission et journée sont aussi acceptés. Le `user_id` du
  navigateur n'est jamais utilisé : l'identité provient du jeton et les
  vendeurs ne voient que les journées où ils sont affectés.
- Si le contexte n'est pas fourni, le Worker ne sélectionne une journée du jour
  (date métier Europe/Paris) que lorsqu'il n'y a qu'un seul choix actif non
  historique. Une ambiguïté laisse le contexte vide au lieu de choisir une
  mission au hasard.
- Le payload reprend les clés de compatibilité de `getVenteRapideData`, y
  compris `catalogue`, `offresVente`, `stockMission`, `journee`, `linkedDays`,
  `transactions`, `resume` et `tables`. Les mouvements restent vides, comme en
  V2 à l'ouverture de la caisse.
- Le résumé ne compte que les ventes validées et payées, exclut les paiements
  en attente et ventile les paiements mixtes avec les montants encaissés. Les
  sommes sont agrégées en centimes entiers. Le Worker ne renvoie que les
  transactions de la journée sélectionnée, pas l'historique complet. Les
  tickets sont paginés par `transaction_id` (500 par page) ; le résumé SQL
  couvre la journée complète même lorsque la liste dépasse cette limite.
  `transactions_count`, `transactions_truncated` et
  `transactions_pagination` indiquent explicitement cette limite.
- La façade expose cette lecture avec
  `LugdurumAPI.getVenteRapideData(params, { backend: "v3" })`. Elle utilise le
  Worker de test, omet les cookies, ne transmet pas le `user_id` fourni par le
  client et ne revient pas vers Apps Script en cas d'erreur. L'aperçu dédié
  décrit ci-dessous utilise cette méthode; `vente-rapide.html` reste sur V2.

### Aperçu local de vente rapide V3 (`.26`)

- `vente-rapide-v3.html?backend=v3` n'est activé que sur `localhost` ou
  `127.0.0.1`, avec `environment: "development"` et
  `modules.quickSale: "v3"`. L'accueil lui transmet `journee_id`,
  `mission_id` (évènement) et `stock_mission_id` (mission de stock).
- La connexion réutilise `LugdurumV3Auth` : la clé est vidée après connexion,
  le jeton reste en mémoire et l'identité vient de la session Worker, jamais
  d'une préférence locale. Le parcours normal et V2 restent inchangés.
- Catalogue, offres, journée, mission de stock et résumé des ventes sont lus
  via `GET /api/v3/vente-rapide-data`. L'instantané est borné au contexte,
  propre à l'utilisateur, conservé dans `sync_meta` et expiré après sept jours;
  un cache d'une autre journée ou mission ne remplace pas le contexte demandé.
- La page propose actuellement des bouteilles vendables à l'unité. Les bouteilles
  20 cL reprennent le tarif V2 de 15 € (16 € pour PE), indépendant des offres
  bouteille D1, puis le vendeur peut ajuster le prix unitaire dans le ticket;
  le montant est validé au centime et propagé aux lignes et au total.
- Elle accepte espèces, chèques, CB externe déjà encaissée et paiement mixte
  sans SumUp. Le mixte valide au centime la somme des espèces, chèques et CB;
  une part CB exige la confirmation explicite d'encaissement externe. Aucun
  terminal n'est lancé et aucune tentative SumUp n'est créée. Après confirmation
  locale, une transaction, ses lignes, ses mouvements de sortie et l'opération
  `sale.create` sont
  ajoutés dans une seule transaction IndexedDB via `persistSaleBundle()`.
  L'opération et la vente portent l'état local `pending`; l'identifiant
  d'opération est stable pour les tentatives de rejeu.
- La synchronisation n'est activée qu'avec le module
  `quickSaleSync: "v3"` et le paramètre explicite `sync=v3`, en plus de
  `backend=v3` et localhost/127.0.0.1. Le client ne sélectionne que les
  opérations `sale.create` rattachées au vendeur authentifié. Les filtres
  d'identifiant et de type sont appliqués par IndexedDB puis revérifiés avant
  tout appel réseau; frais, opérations d'autres vendeurs et autres routes
  restent intouchés. Le hostname du Worker de développement est vérifié
  explicitement. Les modes sans `sync=v3`, V2 et la production ne synchronisent
  pas ces ventes.
- Une réponse `sale_write_disabled` conserve l'opération pour reprise
  explicite lorsque le gate du Worker sera ouvert; `stock_conflict` reste en
  intervention, sans écriture partielle. Les pannes réseau restent rejouables
  avec délai progressif et identifiant idempotent. La transaction locale et la
  file ne deviennent confirmées qu'après l'accusé Worker. En préproduction,
  le Worker contrôle l'affectation et le stock puis écrit ventes, lignes,
  mouvements et curseur de changement dans un batch D1 atomique.
- Le test navigateur exerce le mode local sans sync, puis l'opt-in avec une
  réponse simulée `sale_write_disabled` et une réponse simulée de confirmation;
  il protège aussi les chemins Apps Script V2, frais, SumUp et stockage V2.
  Ces mocks ne constituent pas une écriture D1 réelle; aucune vente n'a été
  créée dans D1 par le lot `.26`.
- Coffrets, remises, cadeaux, annulation et le parcours SumUp vérifié restent à
  migrer. La CB est disponible uniquement en saisie externe manuelle, déjà
  encaissée; le paiement mixte n'appelle pas de terminal. Aucun paiement réel
  n'est lancé.

### Tentatives et vérification SumUp V3 (`.22`)

- La migration `0004_sumup_payment_attempts.sql` ajoute une table technique
  avec une ligne par tentative, références et liens métier, montant entier en
  centimes, état minimal, compteur de vérifications et expiration. La migration
  `0005_sumup_partial_cancellations.sql` ajoute `payment_mode`, la part espèces,
  la part chèque et le total vendeur à la tentative. Le montant SumUp reste la
  seule part CB. Les clés étrangères bancaires, numéros de carte et réponses
  brutes ne sont jamais stockés.
- `LugdurumStorageV3.persistPaymentAttempt()` écrit la tentative dans
  IndexedDB. Les identifiants et le montant deviennent immuables après création;
  les transitions sont limitées à `pending → verified/rejected` et
  `verified → rejected/consumed`. L'identifiant de transaction et la référence
  SumUp ne peuvent pas être réutilisés par une deuxième tentative locale.
- Le Worker vérifie côté serveur via l'API SumUp « Retrieve a transaction »
  (référence externe, code marchand, montant EUR, statut courant). Les réponses
  `SUCCESSFUL` exactes sont seules vérifiées; statut de remboursement/échec,
  référence ou montant discordant, erreur réseau et absence de configuration
  échouent sans validation.
- Ces routes sont enfermées derrière des variables de développement absentes
  par défaut. Les identifiants `SUMUP_API_KEY` et `SUMUP_MERCHANT_CODE` sont
  lus uniquement côté Worker; aucune clé SumUp n'est présente dans Git ou le
  frontend. Aucun paiement ne peut être initié par ces routes.
- Limite de ce lot : la page `.21` n'enregistre pas encore les tentatives et
  n'appelle pas les routes `.22`; le lot `.23` raccorde maintenant l'API de
  vente et la file IndexedDB, sans encore changer le parcours de la page. Aucun
  paiement réel, lancement SumUp ou vente V3 depuis l'interface n'est activé.

### Consommation atomique de la preuve SumUp (`.23`)

- Une vente indique `paiement_provider: "SUMUP"`, la référence externe et
  `payment_attempt_id`. Pour un paiement CB intégral, le montant de la preuve
  doit égaler `total_encaisse_ttc`; pour `MIXTE`, il doit égaler exactement la
  part `montant_cb`. Les espèces et chèques restent ventilés dans la
  transaction. La source conserve `SUMUP` pour une CB seule et
  `WEBAPP_MIXTE` pour un paiement partagé.
- Le stockage IndexedDB n'enregistre le ticket et l'opération `sale.create`
  que si la tentative locale vérifiée correspond à l'identité, au contexte
  vendeur/journée/évènement/stock, à la référence et au montant. La même
  transaction IndexedDB marque la tentative `consumed`, les lignes de vente,
  les mouvements et la file. Un échec annule toutes ces écritures.
- Le synchroniseur transmet le `payment_attempt_id`. Le Worker relit la
  tentative D1, puis consomme une seule fois son identifiant d'opération et
  écrit le ticket, ses lignes, les mouvements, le stock et `change_log` dans
  le même batch D1. La preuve peut être synchronisée après la fenêtre de
  vérification initiale si elle a déjà été marquée `verified`; les opérations
  locales restent ainsi rejouables hors ligne. Un montant, vendeur, jour,
  évènement, stock ou référence différent ne consomme pas la preuve.
- Le rejeu du même `operation_id` et du même contenu retourne l'accusé existant.
  Une autre opération ne peut réutiliser une tentative consommée. Les tests
  couvrent CB intégral, portion CB de `MIXTE`, mismatch, rejeu, réutilisation
  et rollback complet si le batch D1 échoue.
- Le lot `.33` raccorde la page de vente rapide opt-in à ces routes : la tentative
  et un instantané du panier sont d’abord conservés dans IndexedDB, puis le
  Worker enregistre la tentative. Après rechargement, le panier et l’étape à
  reprendre sont restaurés depuis IndexedDB. Un retour simulé demande la
  vérification Worker; le panier ne devient une vente payée qu’après une réponse
  `SUCCESSFUL` vérifiée qui correspond à la tentative et à sa référence.
- Le contrôle Playwright intercepte entièrement `POST /payments/attempts` et
  `POST /payments/verify`, recharge la page avant le retour, puis vérifie la
  consommation atomique de la tentative, du ticket, des lignes, des mouvements
  et de l’opération dans IndexedDB. Aucun appel ne lance SumUp et aucune écriture
  D1 n’est exercée par ce scénario.
- L’interface ne lance pas de terminal. `SALES_WRITE_ENABLED`,
  `PAYMENT_ATTEMPTS_WRITE_ENABLED` et `SUMUP_VERIFICATION_ENABLED` restent
  absents par défaut; les secrets SumUp restent absents de la préproduction.
  Aucun paiement réel n’est lancé.

### Paiement mixte partiel : remboursement et annulation (.34 déployé en développement)

- Une tentative SumUp porte le montant de la part CB dans amount_cents et le
  montant total du ticket dans sale_total_cents. Les champs payment_mode,
  cash_cents et cheque_cents permettent au Worker de vérifier, en centimes,
  cash + chèque + CB = total. Pour CB intégral, cash et chèque sont nuls et le
  total égale amount_cents.
- Le vendeur ne peut enregistrer le ticket qu'après un retour SUCCESSFUL vérifié.
  Un retour terminal FAILED, CANCELLED ou NON_COLLECTION classe la tentative
  rejected; aucune transaction, ligne ou sortie de stock n'est alors écrite.
- Après restitution effective des espèces/chèques, l'utilisateur confirme
  explicitement le remboursement. Dans une transaction IndexedDB atomique,
  persistPaymentCancellation() crée le journal payment_cancellations et l'opération
  durable payment.cancel. Le journal contient le vendeur, l'évènement, la journée,
  la mission de stock, le montant CB et les montants espèces/chèque à rendre.
  Aucun paiement ni remboursement bancaire n'est déclenché par ce mécanisme.
- POST /api/v3/payments/cancellations exige un jeton vendeur, un cancellation_id,
  operation_id, attempt_id et refund_confirmed=true. Le Worker n'accepte que la
  tentative du même vendeur, enregistrée côté serveur, MIXTE, refusée avec l'un
  des statuts terminaux attendus et dont la somme des parts est cohérente.
- La route est limitée à ENVIRONMENT=development et au flag
  PAYMENT_CANCELLATIONS_WRITE_ENABLED=true, absent par défaut. Elle écrit une
  seule ligne dans sumup_payment_cancellations avec les montants dérivés de la
  tentative D1, statut ANNULATION_APRES_ENCAISSEMENT et date de confirmation.
  L'ID d'annulation, l'opération et la tentative sont uniques; un rejeu identique
  retourne l'accusé existant. L'écriture ne touche ni transactions, ni ventes_lignes,
  ni mouvements_stock, ni stock, ni change_log.
- L'accusé Worker doit confirmer le même cancellation_id et status=confirmed.
  IndexedDB passe alors ensemble l'opération et le journal à confirmed, et marque
  la tentative cancellation_state=confirmed. Si le réseau ou le flag est
  indisponible, l'annulation reste en file locale récupérable et peut être rejouée
  sans doublon.
- Les tests unitaires exécutent la migration 0005 dans une base SQLite isolée;
  le test navigateur simule le refus puis l'accusé et n'appelle ni D1 distant,
  ni l'API SumUp, ni Apps Script. La préproduction garde la route désactivée;
  aucun paiement ou remboursement réel n'est effectué.


État au 7 décembre 2026 : migration D1 0005 et Worker .26 déployés sur la préproduction; santé HTTP 200 et tests V3/navigateur réussis. La table d’audit contient zéro ligne. Le flag PAYMENT_CANCELLATIONS_WRITE_ENABLED est absent; aucun paiement ni remboursement réel n’est déclenché.

### Accueil

- `GET /api/v3/home-data` reprend la projection métier de `04_home_data.js` :
  évènements à venir (avec priorité aux éléments reliés au vendeur), inscriptions,
  sélection courante, progression, action suivante, contexte de journée, résumé
  et éléments de diagnostic. Le calcul de la date du jour reste côté Worker en
  `Europe/Paris` ; `user_id` vient du jeton et n'est jamais accepté en paramètre.
- Les requêtes D1 ne récupèrent pas l'historique complet des ventes : journées
  futures/assignées et journées liées au contexte sont bornées, transactions et
  mouvements ne sont chargés que pour le contexte actif, et le cumul d'un
  évènement est calculé en SQL. Un résultat dépassant les limites explicites
  renvoie `home_data_too_large` au lieu d'être tronqué.
- La compatibilité conserve les clés de projection V2 et les marqueurs de
  source ; `transaction_ids_complete` et `remote_transaction_index_complete`
  restent `false`. En V3, l'IndexedDB et les identifiants idempotents remplacent
  le téléchargement de tous les identifiants historiques. La façade
  `LugdurumAPI.getHomeData(params, { backend: "v3" })` transmet seulement les
  indices de sélection et n'utilise jamais Apps Script en repli.
- `index.html?backend=v3` active l'aperçu uniquement sur `localhost` ou
  `127.0.0.1`, avec une configuration locale de développement. Après login,
  l'accueil récupère cette projection et l'objectif collectif par le Worker,
  et transmet la sélection d'une journée au Worker. Le détail de l'objectif
  utilise aussi les routes de détail du vendeur. La session vient de
  `LugdurumV3Auth`; aucun choix de vendeur local n'est pris comme identité.
- L'aperçu de l'accueil est en lecture seule : les liens d'actions V2 sont
  neutralisés, sauf le lien Frais qui ouvre son aperçu V3 local. Après une
  lecture Worker réussie, l'accueil conserve dans IndexedDB une projection
  autorisée, indexée par utilisateur et journée et expirant après sept jours.
  Il emploie le compacteur commun lorsqu'il peut produire un instantané sûr;
  sinon il garde la projection Worker bornée, jusqu'à 1 Mio sérialisé. Aucun
  identifiant de session, clé d'accès, JWT ni secret n'est stocké. Le service
  worker met en cache le shell PWA v26 dans
  `lugdurum-cache-v3-home-v2`; les routes Worker demeurent réseau uniquement.
  Hors ligne, la page exige le profil local validé, vérifie l'identité et la
  journée, puis affiche l'instantané sans appeler le Worker. Les actions métier
  demeurent en lecture seule. Le parcours V2 reste le défaut.
- La façade API reconnaît explicitement ce mode local `?backend=v3` et bloque
  la lecture, la reprise, la planification et l'écriture de la file V2 ainsi que
  les appels V2 par défaut. Les états de synchronisation V2 ne sont ni lus ni
  écrits. Une opération métier V3 doit être appelée explicitement et ne retombe
  pas sur Apps Script.

### Objectifs collectifs

- La migration `0002_collective_goals.sql` ajoute `objectifs_collectifs`, une
  table de configuration V3 ; les objectifs ne sont pas codés dans le Worker.
  La migration additive et rejouable `0009` conserve les seuils personnalisés,
  fait passer le défaut Noël à `[15000,17500,20000]` et ajoute la relation
  `objectifs_collectifs_scope` pour les types d'évènement concernés.
- Le périmètre comprend les `journee_ids` explicitement configurés et les
  journées liées à un type d'évènement configuré, dans l'intervalle inclusif
  `starts_on`–`ends_on`. Les journées annulées et celles sans date exploitable
  sont exclues. Le Worker calcule le même périmètre pour le total, le nombre de
  journées éligibles et les détails vendeur; aucune liste complète de ventes
  n'est envoyée au client.
- `GET /api/v3/collective-goal` renvoie les champs de compatibilité
  `available`, `goal_id`, `targets`, `target_index`, `target`, `amount`,
  `contributions`, `daily_contributions`, `daily_date`, `percent`, `remaining`,
  `eligible_day_count` et `transaction_count`. Le jour courant est calculé en
  Europe/Paris. Ventes annulées, refusées, remboursées et paiements en attente
  sont exclus. Les totaux monétaires sont agrégés en centimes.
- `GET /api/v3/collective-goal/seller-details` n'accepte qu'un vendeur référencé
  par la configuration de l'objectif. Il reprend `periods.total` et
  `periods.daily`, les totaux par moyen de paiement et les bouteilles 20/50 cL ;
  les coffrets sont décomposés à partir de `detail_ticket` comme en V2.
- La façade `LugdurumAPI.getCollectiveGoal(params, { backend: "v3" })` et
  `getCollectiveGoalSellerDetails` utilisent uniquement le Worker de
  développement, omettent les cookies et n'envoient pas de `user_id` client.
  Le dashboard n'est pas encore basculé.

### Clôture

- `GET /api/v3/cloture-data` exige `journee_id` et `stock_mission_id`. Le lien
  explicite `journees_vente.stock_mission_id` est requis ; le Worker ne déduit
  pas une mission de stock depuis `mission_id`, qui désigne l'évènement.
- Le contrôle vendeur est appliqué à la journée avant toute lecture. Les
  requêtes suivantes sont indexées et limitées à cette journée ou à cette
  mission de stock ; le Worker ne parcourt pas les ventes globales.
- Les mouvements historiques dont `stock_mission_id` est vide gardent la
  compatibilité V2 uniquement si leur ancienne colonne `mission_id` correspond
  à la mission de stock demandée. Les tickets sont renvoyés pour la journée,
  et les lignes ne sont lues que si un ticket éligible n'a pas de détail
  produit complet. Une ligne manquante renvoie `closure_sale_detail_missing`.
- Chaque collection est bornée à 2 000 lignes. Une lecture trop volumineuse
  renvoie `closure_data_too_large` au lieu de tronquer silencieusement le stock
  ou l'historique de la journée. La façade
  `LugdurumAPI.getClotureData(context, { backend: "v3" })` utilise le Worker
  de développement sans cookie ni repli vers Apps Script. Les snapshots de
  clôture, journées, missions de stock et mouvements incluent leur
  `_server_revision` pour les futurs upserts concurrents. La page clôture
  n'est pas encore basculée.

### Synchronisation d'une clôture

- `LugdurumAPI.saveCloture(bundle, { backend: "v3" })` ou
  `saveClotureBundleV3` copie dans une transaction IndexedDB le snapshot, les
  mouvements de comptage, les états révisés de journée et de mission de stock,
  ainsi que l'opération `closure.save`. L'absence de jeton conserve le lot
  local pour une reprise ultérieure.
- Le Worker exige les liens explicites `salon_id = journee_id`,
  `journee_id -> stock_mission_id` et `journee_id -> mission_id`; le vendeur
  doit être affecté à cette journée. Les montants comptés, encaissés et l'écart
  sont validés au centime. Un paiement invalide, un contexte non autorisé ou une
  révision obsolète ne crée aucune partie du lot.
- Une clôture définitive comprend obligatoirement les patches de journée et de
  mission de stock. Les mouvements doivent être de type `CLOTURE_COMPTE` et
  pointer vers cette clôture, cette journée et cette mission. Un brouillon ne
  peut pas modifier le stock ni clôturer la journée.
- Le batch D1 met à jour le snapshot, les mouvements, les statuts, le journal
  différentiel et le résultat d'idempotence dans la même transaction. Une
  erreur d'écriture du journal annule toutes les mutations. Les conflits
  `closure_revision_conflict` restent dans la file et ne sont pas rejoués
  automatiquement.
- À réception d'un accusé confirmé, IndexedDB marque ensemble le snapshot,
  chaque mouvement, la journée, la mission de stock et l'opération de queue.
  La route reste verrouillée par `BUSINESS_WRITE_ENABLED` et n'est pas utilisée
  par la page V2.

### Préparation stock V3 et synchronisation

- `preparation-stock-v3.html?backend=v3` est un aperçu local opt-in accessible
  seulement sur `localhost` ou `127.0.0.1`. Le rôle admin est exigé avant
  toute lecture. La page récupère par pagination catalogue, missions stock,
  journées, évènements et mouvements avec leurs révisions.
- Le cache et les modifications sont écrits dans IndexedDB. Chaque brouillon,
  validation, report ou réapprovisionnement est une opération atomique
  `stock-preparation.save`. La page ne déclenche pas de POST métier; une ligne
  en attente n'est jamais présentée comme confirmée dans D1. Le shell public est
  précaché par le service worker, tandis que les données restent dans IndexedDB.
- Une mission de stock peut réunir des journées de plusieurs évènements :
  `journees_vente.mission_id` garde l'évènement d'origine et
  `journees_vente.stock_mission_id` porte la mission de stock. Le report ajoute
  seulement le lien de journée et n'ajoute pas de mouvement.
- La préparation initiale est bloquée après le démarrage d'une mission ou d'une
  journée liée. Le réapprovisionnement doit désigner exactement une journée,
  qui devient la cible des mouvements `REAPPROVISIONNEMENT`. Les doublons
  historiques de `PREPARATION` sont annulés dans le bundle de correction afin
  de préserver une seule préparation active par SKU.
- Le stockage local peut coalescer une opération encore en attente ou bloquée
  uniquement par `business_write_disabled`; il conserve l'identifiant
  d'opération et les révisions optimistes. Les autres conflits ne sont pas
  écrasés.

### Synchronisation D1 d'une préparation de stock

- `LugdurumAPI.saveStockPreparationBundleV3(bundle)` et
  `LugdurumStorageV3.persistStockPreparationBundle(bundle, operation)`
  regroupent en une transaction IndexedDB la mission de stock, les journées,
  les mouvements et l'opération `stock-preparation.save`. Sans jeton
  disponible, le lot reste durablement en attente locale.
- Le Worker n'écrit que dans `missions_stock`, `journees_vente` et
  `mouvements_stock`. Il exige une mission ouverte, des identifiants stables,
  des révisions explicites et des quantités entières bornées. Les mouvements
  `PREPARATION` et `REAPPROVISIONNEMENT` ont le sens `ENTREE`; une ligne
  annulée `annule/annulee` a une quantité zéro et n'est pas comptée pour
  l'unicité du SKU.
- Le contexte serveur vérifie le lien entre chaque journée, son évènement
  d'origine et la mission de stock, ainsi que l'autorisation du vendeur sur
  chaque journée. Les révisions évitent qu'un lot ancien écrase un changement
  concurrent.
- Les écritures et le journal différentiel sont atomiques. Le Worker renvoie les
  révisions attribuées; IndexedDB confirme ensemble les lignes et la file. Un
  rejeu du même `operation_id` et contenu retourne la confirmation existante.
  La route reste sous `BUSINESS_WRITE_ENABLED`, absent en préproduction.

### Synchronisation inscription, évènement et journées

- `LugdurumAPI.saveInscriptionEventBundle(bundle, { backend: "v3" })` persiste
  l'inscription, l'évènement lié éventuel, ses journées et une seule opération
  `event-plan.save` dans une transaction IndexedDB. La façade n'appelle pas la
  V2 en repli; si l'authentification n'est pas disponible, le bundle reste dans
  la file locale pour reprise.
- Le Worker réserve cette écriture aux administrateurs et exige le lien
  `inscriptions_evenements.evenement_id = missions_vente.mission_id`, ainsi que
  `missions_vente.inscription_id = inscriptions_evenements.inscription_id`.
  Une nouvelle mission requiert `statut = ACCEPTE` ou un indicateur
  `acceptation` vrai. Chaque journée conserve `mission_id` et
  `evenement_id` vers l'évènement; elle ne reçoit pas de mission de stock dans
  cette étape. Les dates doivent être des jours calendaires ISO valides; les
  journées prévues doivent rester dans la plage de l'évènement et ne pas se
  dupliquer.
- L'upsert complet des enregistrements et les entrées `change_log` sont
  atomiques. Les révisions empêchent les écrasements concurrents. Le Worker
  refuse une modification de dates qui rendrait incohérente une journée déjà
  utilisée et refuse l'écrasement d'une journée dont le stock est affecté, qui
  a commencé ou qui est clôturée. Les conflits restent dans la file et ne sont
  pas rejoués automatiquement.
- `BUSINESS_WRITE_ENABLED` demeure absent sur le Worker; cette route est
  testée localement et reste inutilisable en écriture en préproduction tant
  que le verrou de développement n'est pas explicitement activé. La page
  `inscriptions-evenements` reste sur V2.

### Frais

- `GET /api/v3/frais-data` exige l'identifiant explicite de la mission de
  stock. Un vendeur ne peut lire que si une journée de cette mission lui est
  affectée ; la mission est vérifiée avant de lire les jours ou les frais.
- Le Worker renvoie la mission, ses journées liées et les frais dont
  `stock_mission_id` correspond exactement. Pour la compatibilité historique,
  il inclut aussi les lignes sans `stock_mission_id` dont `mission_id` désigne
  cette mission de stock. Les lignes d'un autre stock ou d'un évènement sans
  lien de stock ne sont pas incluses. Chaque frais expose `_server_revision`
  (version D1) pour protéger les modifications concurrentes.
- Les collections sont limitées à 2 000 lignes et provoquent
  `expense_data_too_large` au dépassement. La façade
  `LugdurumAPI.getFraisData(context, { backend: "v3" })` transmet uniquement
  l'identifiant de mission au Worker et n'utilise pas Apps Script en cas
  d'erreur. En prévisualisation V3, elle remplace le cache IndexedDB de la
  mission en préservant les frais locaux en attente. En cas de panne réseau,
  elle peut réafficher le cache de la mission après authentification; une erreur
  401/403 ne masque jamais le défaut d'accès.

### Synchronisation d'un frais

- La façade opt-in `LugdurumAPI.saveFrais(frais, { backend: "v3" })` crée un
  identifiant stable si nécessaire, puis écrit le frais et l'opération
  `fee.upsert` dans une transaction IndexedDB. Elle peut ensuite démarrer le
  synchroniseur V3 ; l'absence de jeton laisse l'opération durable en attente.
- Le payload comprend `operation_id`, `frais` et `expected_revision`. La
  révision attendue vaut `0` pour une création et la dernière révision serveur
  connue pour une modification. Une révision obsolète produit
  `fee_revision_conflict`, conservée en conflit sans écrasement silencieux.
- Le Worker valide les colonnes et les montants au centime, remplace `user_id`
  par l'identité vérifiée, vérifie l'affectation vendeur au contexte et écrit
  le frais, `sync_operations` et `change_log` dans le même batch D1. Une erreur
  dans le journal annule également la ligne. Le rejeu du même `operation_id`
  et payload ne modifie ni la révision ni le journal.
- Pour conserver le contrat des pages V2, `montant` est retourné comme alias
  numérique de `montant_ttc` dans les lectures Worker. L'accusé d'écriture
  retourne aussi les horodatages serveur, recopiés dans IndexedDB à la
  confirmation atomique.
- L'accusé confirme le frais et retire l'opération de la file dans une
  transaction IndexedDB. Une réponse perdue peut être rejouée sans dupliquer
  l'écriture. Les modifications restent réservées au propriétaire du frais ou
  à l'administrateur.
- La route reste fermée tant que `BUSINESS_WRITE_ENABLED` n'est pas explicitement
  activé dans un environnement de développement. Elle n'est pas utilisée par la
  page V2 et n'active aucune écriture Apps Script.

### Page Frais en prévisualisation V3

- `frais.html?backend=v3&stock_mission_id=…` active le mode V3 seulement si la
  page est servie depuis `localhost` ou `127.0.0.1` et si la configuration locale
  expose explicitement le module `fees: "v3"`. L'URL doit transmettre la mission
  de stock; la page ne déduit jamais `mission_id` depuis une préférence vendeur.
- Le mode réutilise la session en mémoire de `LugdurumV3Auth`, affiche les frais
  uniquement après connexion et lit uniquement la mission de stock choisie.
  Création, modification et annulation n'écrivent pas dans les caches
  `localStorage` : elles passent par `saveFrais(..., { backend: "v3" })`, qui
  écrit le frais et son `fee.upsert` dans IndexedDB avant tout appel Worker.
- Si l'écriture serveur est verrouillée ou échoue, l'opération reste en file
  locale avec son état de synchronisation visible. La page n'utilise jamais
  Apps Script en mode V3. L'authentification, CORS et les lectures ont été
  vérifiés contre le Worker réel. Une activation temporaire du verrou métier a
  permis de tester la création, le rejeu idempotent et l'annulation d'un frais
  synthétique de 0 €; le flag a été retiré aussitôt et aucune route d'écriture
  n'est actuellement activée.

### Flux différentiel `changes`

- `cursor` est un curseur D1 monotone et `limit` est borné à 500 entrées
  examinées. `scanned_count` donne le nombre d'entrées parcourues, y compris
  celles masquées au vendeur.
- Le vendeur ne reçoit que les changements de tables autorisées et dont la
  ligne courante passe le même contrôle de journée que `core-data`. Les
  identifiants clients, commandes, documents, inscriptions, recettes et matières
  ne sont jamais renvoyés aux vendeurs.
- `next_cursor` avance jusqu'à la dernière entrée examinée, même si elle est
  masquée, et `has_more` permet de poursuivre la page suivante sans boucle.
- Les suppressions physiques et tombstones ne sont pas encore exposés ; aucune
  route V3 ne supprime actuellement une ligne métier. Les futurs bundles de
  suppression devront définir une portée de tombstone avant d'utiliser ce flux.

### Synchronisation d'une vente

- La file locale IndexedDB conserve l'opération et ses données métier jusqu'à
  l'accusé du Worker. Une absence de jeton bloque l'envoi sans modifier la file.
- Le client envoie l'identifiant stable de l'opération, la transaction et ses
  lignes. Le Worker recrée les mouvements de vente selon les identifiants
  historiques `MVT_<ligne_id>_VENTE`; un rejeu identique est idempotent.
- Le premier insert du batch D1 vérifie la journée, l'affectation du vendeur,
  l'évènement, la mission de stock et le stock restant par SKU. Il applique les
  mêmes règles d'ouverture que le calcul actuel du stock (préparation de la
  première journée ou report de clôture), puis les ventes, réapprovisionnements,
  pertes et casses de la journée. La vérification et la réservation de
  l'opération sont dans la même transaction D1 : deux vendeurs ne peuvent pas
  consommer simultanément la dernière bouteille. `stock_conflict` n'écrit aucun
  morceau du bundle et laisse la vente locale à réconcilier.
- Chaque onglet réserve l'opération par une transition IndexedDB atomique et un
  bail court. Les autres onglets laissent la requête active tranquille; un bail
  expiré après fermeture ou interruption permet à la prochaine ouverture de
  reprendre l'envoi.
- Après une réponse serveur confirmée, la file et le statut `sync_status` de la
  transaction sont mis à jour dans une transaction IndexedDB locale. Si cet
  accusé local échoue, l'opération reste rejouable : l'idempotence serveur
  permet de récupérer le même résultat.
- Les erreurs réseau et serveur temporaires utilisent un délai progressif. Les
  conflits et erreurs d'identité sont conservés pour intervention; ils ne sont
  pas rejoués agressivement. Cette file ne confirme jamais un paiement SumUp.
- Le point d'accès est déployé uniquement dans le Worker de développement.
  L'authentification réelle a été testée avec un vendeur synthétique; les ventes
  restent fermées tant que `SALES_WRITE_ENABLED` est absent. Les routes frais,
  clôture, préparation du stock et plans évènement utilisent
  `BUSINESS_WRITE_ENABLED`, absent de la configuration Cloudflare après le test
  synthétique ponctuel des frais.

## Limites présentes

`GET /api/v3/home-data` porte la projection V2 utilisée par l'aperçu local
authentifié; la migration de la page d'accueil reste partielle, car ses actions
métier et son fonctionnement hors ligne ne sont pas encore raccordés. Les
lectures de vente, statistiques, facturation et production ne sont pas encore
complètes. La façade `LugdurumAPI` exige un
environnement de développement, l'origine exacte du Worker Lugdurum et
`window.LugdurumV3Auth.getAccessToken`. Elle n'envoie pas les cookies et ne
revient pas à Apps Script en cas d'erreur.

Les pages Accueil, Inscriptions, Frais et l'aperçu Vente rapide possèdent un mode V3 local opt-in, limité à
`localhost` ou `127.0.0.1` avec `?backend=v3`. Leur client de session transmet la clé opérateur
uniquement à `POST /api/v3/auth/login`, l'efface du champ après chaque essai,
conserve le jeton et l'expiration en mémoire, et n'écrit ni clé ni jeton dans
localStorage/sessionStorage. Les requêtes métier utilisent `Authorization`
Bearer, `credentials: omit` et `cache: no-store`; la session s'efface à
l'expiration ou à la déconnexion. Tant que l'origine n'est pas autorisée par
`CORS_ORIGINS`, que `AUTH_SECRET` est absent ou qu'aucun credential actif
n'existe, aucune lecture distante n'est possible : la page reste sur son cache
IndexedDB lorsqu'il existe un cache pour cette page, et les écritures restent en
file locale, sans fallback Apps Script. L'aperçu Accueil ne lit aucun cache et
reste indisponible hors ligne; Vente rapide peut relire son instantané de sept
jours et conserver une simulation locale isolée. La lecture Frais est liée à
une mission de stock explicite. Clôture, Clients, Commandes professionnelles et
Production disposent aussi d'aperçus V3 locaux décrits dans les jalons ci-dessous;
les parcours V2 ne sont pas tous migrés. La pagination des plans est consommée dans
son intégralité et la borne de cache IndexedDB est de 5 000 lignes par
collection. Le journal couvre les ventes, frais, clôtures et préparations de
stock écrits par le Worker ; il ne contient pas encore les imports ni toutes
les autres mutations métier.

La configuration CORS du Worker autorise les origines de développement
localhost sur le port 4173, la racine Pages préproduction, l’alias `v3-preprod`
et les previews Pages à un seul label. La CI valide les préflights permis et
refuse les suffixes trompeurs, domaines imbriqués et origines HTTP. Le Worker
répond `.45` et la D1 est en `0008`; le health CI courant vérifie ces versions.
Le smoke `47875845349` (ancien SHA) est vert mais son journal confirme qu'il a
sauté l'authentification, faute de secrets synthétiques; aucun login live n'est
donc démontré. Le script
[`ops/smoke-v3-preprod.cjs`](../../ops/smoke-v3-preprod.cjs) lit la clé depuis
l'environnement du processus sans l'afficher. Le gate `BUSINESS_WRITE_ENABLED`
avait été activé uniquement pendant un test synthétique antérieur de frais (0 €),
puis supprimé; `SALES_WRITE_ENABLED` n'a jamais été activé. Les bindings relus
après le déploiement .35 ne contiennent aucun flag d'écriture.


### Composition de coffrets dans la vente rapide V3

- La page V3 opt-in propose les coffrets actifs du catalogue D1 selon leur
  format et leur nombre de bouteilles. Seuls les SKU marqués
  `composable_coffret` peuvent entrer dans la composition; le mode bouteille
  conserve le filtre `vendable_seul`.
- Le tarif du coffret vient de l'offre active D1 (`type_offre=coffret`,
  `format_cl`, `quantite_bouteilles`). Les suppléments par parfum sont
  appliqués par bouteille composante à partir de
  `supplement_parfum_code` et `supplement_unitaire_ttc`.
- À l'enregistrement local, le coffret reste dans `detail_ticket` pour
  préserver sa composition. Les `ventes_lignes` et mouvements de stock sont
  ensuite produits pour chaque bouteille et son SKU réel; leur somme en
  centimes correspond exactement au prix du coffret, même si le tarif de base
  se répartit avec un reste d'un centime.
- Les lignes conservent aussi `offre_id`, `offre_libelle` et le
  `conditionnement` V2 (`BOX_3_20` ou `BOX_6_20`). Les bouteilles unitaires
  portent `BOTTLE_20`/`BOTTLE_50`; un cadeau 20 cL conserve le libellé
  `Bouteille 20 cL offerte`.
- La route Worker/D1 reste le contrôle final du stock atomique. Un coffret ne
  confirme jamais la vente à lui seul et n'ouvre aucun terminal de paiement.
  Test navigateur : coffrets 3×20 et 6×20, suppléments PE, partage exact des
  centimes, attributs d'offre et neuf lignes/mouvements; aucune écriture D1
  réelle n'est effectuée.


### Cadeaux et remise de vente V3

- Le vendeur peut convertir une bouteille 20 cL déjà présente comme produit payant
  en cadeau. La quantité payante diminue, une ligne cadeau à 0 € est ajoutée et
  un mouvement de sortie conserve le SKU réel. Le total encaissé reste calculé
  sur les produits payants.
- Une remise globale positive est saisie en euros, strictement sous le sous-total
  pour éviter une vente à 0 €. L'opération conserve le sous-total catalogue, le
  montant net encaissé, `remise_totale` et le motif de remise; chaque ligne garde
  son montant catalogue brut. Le Worker valide
  `lineCatalogCents - discountCents = paidTotalCents`.
- Les répartitions ESP/CHQ/CB externe/MIXTE se font sur le net à encaisser.
  Aucune donnée de carte n'est collectée et aucun terminal SumUp n'est appelé.
- Le test navigateur couvre deux bouteilles 20 cL dont une convertie en cadeau,
  une vente 50 cL et une remise de 2,99 €; il vérifie brut, net, ligne à 0 € et
  mouvements par SKU dans IndexedDB. Aucun write D1 n'est exécuté par ce test.


### Résumé annuel du dashboard

`GET /api/v3/dashboard-summary` accepte `year` entre 2000 et 2100. Sans paramètre, l’année courante de Paris est utilisée. La route est réservée aux administrateurs, renvoie uniquement les agrégats et utilise les dates `journees_vente.date` avant les dates d’écriture des tickets, frais et mouvements. Les paiements MIXTE partiels, annulations, refus et remboursements sont exclus du chiffre d’affaires. Les références produit utilisent `ventes_lignes` et, pour les anciens tickets sans lignes, les compositions de `detail_ticket`. Une erreur D1 renvoie `dashboard_summary_unavailable` sans exposer le SQL ou les lignes.

### Détails statistiques annuels

`GET /api/v3/dashboard-details` applique les mêmes règles d’année métier, de paiement et d’exclusion que le résumé. Il renvoie 12 agrégats mensuels, au plus 400 journées avec leur évènement d’origine (`journees_vente.mission_id`), et au plus 100 références produit agrégées depuis `ventes_lignes` ou, pour les anciens tickets sans lignes valides, depuis les compositions de `detail_ticket`. Les coffrets historiques sont comptés bouteille par bouteille; aucun ticket brut ni nom de vendeur n’est renvoyé. Cette route est réservée aux administrateurs et toute erreur de lecture est ramenée à `dashboard_details_unavailable`.


### Saisie d'une commande professionnelle historique — lot .43

- `pro-orders-v3.html?backend=v3` est un aperçu réservé à localhost/127.0.0.1 et aux administrateurs. Il lit les clients et le catalogue par pagination depuis le Worker de développement, puis les met en cache dans IndexedDB.
- Le formulaire enregistre uniquement un historique : client déjà confirmé dans D1, type d'opération, dates, références produit, quantités facturées, prix de facture, état du règlement et numéro/date d'une facture préexistante. Les lignes, la commande, le document de référence et `pro-order.save` sont persistés dans une transaction IndexedDB atomique.
- Le document porte `prestataire=historique`; l'URL PDF et l'identifiant prestataire restent vides. La saisie n'émet, ne transmet ni ne prétend valider une facture.
- L'API `POST /api/v3/sync/pro-orders` est admin-only, exige `ENVIRONMENT=development` et `PRO_ORDERS_WRITE_ENABLED=true`, absent par défaut. Le Worker refuse les identifiants/numéros de facture déjà présents avant d'insérer le bundle, et écrit les lignes et journaux dans un batch atomique.
- En offline, la page restaure son shell statique et le profil local de sept jours après reload; elle ne demande pas l'API et garde l'opération en file IndexedDB. Ni JWT ni clé d'accès n'est sauvegardé côté navigateur.
- Tests : `tests/v3-pro-orders-storage.test.cjs`, `tests/v3-pro-orders-sync.test.cjs`, `tests/e2e/v3-pro-orders-preview.spec.cjs` et tests SQLite Worker dans `tests/v3-worker.test.cjs`.

### Validation et déploiement préproduction — lot .43

- Candidat testé : `3f559407a14ac6ffcfd90101d7ccf561151b57dd`; tests métier `47823265283` : 386/386 réussis; navigateur `47823265308` : 249/249 sur WebKit iPhone, Chromium Android et desktop.
- Worker de développement `lugdurum-api-v3-dev` .33 déployé à 100 %, version `8c3c453d-e462-4111-ac00-9d20dc239d97`. Les seuls bindings sont `AUTH_SECRET`, `CORS_ORIGINS`, `DB`, `ENVIRONMENT`; aucun gate de commande/paiement n'est présent.
- Health CI relancé après déploiement : run `47823265283`, job `146651904748` réussi; HTTP 200, `environment=development`, API .33, schéma 0005, D1 prête. Contrôle D1 en lecture seule : migration 0005, 38 tables, commandes pro, lignes et documents = 0, aucune ligne écrite.
- L'aperçu ne prétend pas valider ni émettre des factures; le lot ne constitue pas une validation de conformité. La route reste verrouillée et aucun essai d'écriture en D1 réelle n'a été fait.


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

Le lot .46b ajoute un archivage des seules cuvées confirmées (`_server_revision >= 1`, sans état `pending`). La mise à jour conserve les données de coût et de recette, ajoute `statut=archivee`, `closed_at` et `updated_at`, et porte la révision serveur attendue. Elle n'ajoute pas de lignes de consommation ou de mouvement. Le parcours enregistre d’abord une opération IndexedDB; le synchroniseur l’envoie uniquement après authentification et le Worker accepte l’écriture seulement si son gate de développement est explicitement actif. Les cuvées non confirmées restent en attente et ne peuvent pas être archivées par ce parcours. Un test du contrat Worker sur SQLite isolée vérifie la mise à jour de la révision 1 à 2, le rejeu idempotent, le refus d'une révision périmée et l'absence de mouvement ou consommation. Deux tests synchroniseur ciblés vérifient l’accusé de révision, puis l’arrêt sur conflit 409 sans retry aveugle. Aucun test n’écrit dans la D1 Cloudflare.

## Archivage d’un lot matière épuisé — .46d

L’interface n’affiche l’action que pour un lot confirmé dans D1, sans opération locale en attente et avec une quantité restante nulle. L’archivage conserve les colonnes métier et passe uniquement `statut` à `archivee`, avec `updated_at` et `expected_revision`. Le Worker n’accepte que ce bundle d’une ligne, vérifie en D1 le solde nul, la révision, l’existence de la matière et l’absence de changement aux autres colonnes. Aucun mouvement n’est ajouté. IndexedDB conserve l’opération hors ligne; le rejeu identique est idempotent et un 409 reste une intervention sans retry automatique. Tests synthétiques locaux : Worker SQLite **91/91**, synchroniseur **21/21**, UI **12/12**. Le gate reste fermé et aucun test n’écrit dans D1 Cloudflare.

Le benchmark .46c compare, sur données synthétiques, le cache JSON localStorage historique avec les opérations IndexedDB du navigateur. Les mesures de lecture, recherche par clé et ajout sont séparées par moteur et fournissent p50/p95 en pièce jointe Playwright. Elles n'incluent ni API, Worker/D1, affichage UI ni matériel physique; elles ne constituent pas une preuve de performance de bout en bout.


## Service worker et cache des pages de production — .46a

Le service worker partagé versionné met en cache le shell public des quatre pages production V3, leurs CSS et modules JavaScript. Il ne met en cache aucune donnée métier ni appel Worker: les API préproduction sont cross-origin et restent réseau uniquement. Le module production n'enregistre le shell qu'après une lecture Worker réussie dans une session admin. Au rechargement hors ligne, l'authentification reste soumise au profil local déjà validé; les données proviennent exclusivement d'IndexedDB.


## État synchronisé au checkpoint de reprise — 8 décembre 2026

### Préproduction et validations

Worker `.44` à 100 % sur le compte Lugdurum. Migration `.0008` appliquée atomiquement à D1 dev. Health CI `47951726866` : HTTP 200, `environment=development`, schéma `0008`, base prête. Fondations : 436/436; E2E navigateur `47951726920` : 312/312; vente rapide et simulation Apps Script réussies.

### Alignement du schéma SumUp — `.0008` appliquée

Le schéma D1 live avait une FK invalide de `sumup_payment_attempts.stock_mission_id` vers `missions_stock.stock_mission_id`, alors que la PK est `mission_id`; des colonnes de vérification attendues par le Worker manquaient aussi. La migration `.0008` a reconstruit la table canonique derrière un garde exigeant zéro tentative et zéro annulation. Lecture après migration : FK corrigée vers `missions_stock(mission_id)`, colonnes `sumup_status`, `transaction_code`, `verify_count`, `last_checked_at` présentes; 0 tentative, 0 annulation.

### Import/réconciliation Sheets → D1 — dernier blocage

Préflight lecture seule : 3 287 lignes, 27 onglets, 75 lots et sept orphelins historiques documentés. Aucune ligne source écrite.

Le lot synthétique historique `TEST_V3_IMPORT_20261207` reste à annuler par le Worker : un reçu et une ligne `ingredients`. Le rollback antérieur échouait sur la FK désormais corrigée. `IMPORT_WRITE_ENABLED` est absent et le credential admin synthétique précédent a expiré. Aucun gate distant ne doit être ouvert dans cette reprise. Les validations de rollback/rejeu/tombstone continuent dans SQLite et les tests Worker isolés; une écriture D1 distante n’est envisageable que dans un environnement synthétique explicitement autorisé et par le mécanisme de gate existant, jamais par contournement. `ops/reconcile-v3-import.cjs` fournit maintenant la comparaison locale entre source et dump; il n’a encore été exécuté que sur fixtures synthétiques.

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


## Résultats annuels par canal — Worker .47

`GET /api/v3/dashboard-summary?year=YYYY` et `GET /api/v3/dashboard-details?year=YYYY` sont réservés au rôle `admin`. Les deux routes renvoient uniquement des agrégats D1; aucun historique de commande, ticket, identifiant Wix ou champ client n’est sérialisé.

Le CA annuel est ventilé dans `summary.ca_par_canal_cents` sous `MARCHES`, `CAVISTES` et `WIX`. `ca_total_ttc` est la somme des canaux disponibles. `commandes_par_canal` fournit les nombres de tickets/commandes, et `wix_available`/`wix_status` distingue une valeur zéro d’un canal indisponible. Les frais, préparations de stock, journées, tickets détaillés et produits restent des indicateurs terrain; aucune commande Wix ou caviste n’est rattachée artificiellement à une journée de marché ou une mission de stock.

Les commandes professionnelles ne contribuent que si le statut de paiement indique un paiement complet et que la commande n’est pas annulée/refusée. Leur année/mois métier se base sur `date_livraison_prevue`, avec repli sur `date_commande`, puis `created_at`. Le canal Wix utilise `created_at`, limite les lignes à EUR, déduit `refunded_cents` de `paid_cents`, exclut annulations et lignes sans paiement net, et compte les remboursements partiels sur leur net conservé. Les agrégations sont SQL D1; aucun chargement complet des commandes n’est fait.

La lecture Wix est optionnelle pour permettre le fonctionnement sur le schéma `0008`. Sans la table `wix_orders`, les réponses indiquent `wix_status=schema_missing`; si le schéma existe mais que la requête est invalide/indisponible, le statut devient `unavailable`. Dans les deux cas, les autres canaux et le code HTTP 200 restent disponibles. La UI annuelle affiche un état fini distinct de zéro. Les détails mensuels gardent `revenue_cents` pour le terrain, puis ajoutent `cavistes_revenue_cents`, `wix_revenue_cents`, `total_revenue_cents` et les nombres de commandes par canal.

Les tests appliquent `0009` uniquement à SQLite éphémère. La D1 Cloudflare de développement est maintenant en `0009`; le préflight n’a lu que les versions, les seuils de l’objectif et le nombre de transactions. Aucune vente, commande ou mouvement D1 n’a été créé ou modifié. La suite Node `513/513` valide l’absence Wix, le schéma incomplet, les commandes payées, les exclusions de statut et devise, les remboursements partiels/totaux et les sommes mensuelles. Le navigateur `48994658852` a passé 363 tests sur 366; les trois échecs lisaient une ancienne clé de cache `v1` alors que le dashboard utilise `v2`. Le test est corrigé et attend le prochain CI; l’exécuteur local ne possède pas WebKit/Chromium.

### Correction de stock administrative — candidat .59

POST /api/v3/admin/data/stock-adjustments exige un administrateur actif, l’environnement development et ADMIN_STOCK_ADJUSTMENTS_ENABLED=true. Le gate est fermé par défaut. Le corps contient operation_id, reference_movement_id, expected_revision, direction (entree ou sortie), quantity entière positive, reason et confirmed=true.

Le Worker résout le produit, la journée et la mission depuis le mouvement de référence. Il vérifie leur relation, l’ouverture du contexte et le stock disponible dans la transaction D1. Une correction ajoute un mouvement, un reçu idempotent, un événement de changement et une entrée d’audit. Le mouvement d’origine reste intact. Le formulaire conserve les demandes incertaines dans IndexedDB et rejoue leur identifiant. Les corrections financières et de clôture restent à traiter par des procédures dédiées.
