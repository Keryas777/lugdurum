# Lugdurum V3 — suivi de migration

Dernière mise à jour : 6 décembre 2026. Document de suivi du chantier isolé ; aucune bascule de production n'est autorisée.

## Références et isolation

- Dépôt : `Keryas777/lugdurum`.
- `main` relu au démarrage : `1b9f6f0630f0c34b5c31dc4052bc8f0aeccfac58` (correctif de rétention des mouvements de stock, PR #77).
- Branche de travail : `work/lugdurum-v3-indexeddb-d1`.
- PR principale : [#78 — brouillon](https://github.com/Keryas777/lugdurum/pull/78).
- Dernier commit de code publié et validé : `2026a3597b9151bf642019a453798e49f4938acc` (lecture V3 ciblée des frais, contrat et tests).
- Dernière synchronisation de `main` intégrée à la branche : `11d482c328128adabc96a2b9b608bddb9d51ea5a` (correctifs de clôture et report du stock).
- Production : aucune modification des pages, Apps Script, Google Sheets, SumUp ou PWA.
- Workflows examinés : les workflows PR sont des validations ; les deux workflows Apps Script de déploiement sont déclenchés manuellement (`workflow_dispatch`). La branche V3 ne déclenche pas ces déploiements.

## Compte Cloudflare et ressources

- Profil sélectionné : `lugdurum@gmail.com` — connexion « Lugdurum ».
- Compte vérifié par lecture : `e2d01eb15dd9753c10ea381c46421cb6`, affiché comme `Lugdurum@gmail.com's Account`.
- Workers et bases D1 présents avant le chantier : aucun.
- Base D1 `lugdurum-v3-dev` : créée le 5 décembre 2026, UUID `9d65d0be-1e1b-440a-8c37-fa927956800a`, région UE (`EEUR` observée à la création), réplication désactivée. Migrations `0001` et `0002` appliquées ; 28 tables métier et 7 tables techniques (35 au total) vérifiées. La base contient 9 lignes métier synthétiques (vendeur, catalogue, évènement, mission de stock, journée, transaction, ligne et deux mouvements) et aucune donnée métier de production.
- Sous-domaine Workers de développement : `lugdurum-v3-test.workers.dev` (créé car le compte n'en avait pas).
- Worker `lugdurum-api-v3-dev` : `.10` est live dans l'environnement de développement, déploiement `4f7dfd7f694f40f6959f0d90c425fa38`. Il est lié uniquement à D1 `lugdurum-v3-dev`, avec `ENVIRONMENT=development`, aucun secret et aucun flag d'écriture de vente. Sa santé vérifiée dans le navigateur renvoie `.10`, schéma `0002`, D1 `ready`. Le code `.9` ajoute la lecture ciblée de clôture ; `.10` ajoute la lecture ciblée de frais. URL : `https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/api/v3/health`. Le sous-domaine Workers reste réservé à ce Worker de développement ; URLs de prévisualisation désactivées.
- `AUTH_SECRET` absent, aucune valeur secrète liée au Worker, et `SALES_WRITE_ENABLED` absent : les routes métier échouent fermé. Les lectures sans jeton de `/api/v3/core-data?tables=catalogue` et `/api/v3/sync/sales` renvoient `auth_not_configured`. Les lignes déjà présentes dans D1 restent exclusivement synthétiques ; le déploiement Worker n'a écrit aucune donnée dans D1.
- Cloudflare Access n'est pas activé sur le compte Lugdurum (les GET Access renvoient `access.api.error.not_enabled`). La documentation Cloudflare indique qu'un Zero Trust Free reste gratuit, mais que l'onboarding exige de sélectionner le plan et de saisir des informations de paiement. Cette étape est interdite par la contrainte « aucune carte » ; aucune activation n'a été tentée. L'authentification serveur exploitable par les vendeurs reste donc à décider/configurer ; toutes les routes métier du Worker restent fermées.
- Aucune option payante ni carte de paiement n'a été activée.

Les limites gratuites consultées dans la documentation Cloudflare au 5 décembre 2026 sont : D1, 5 millions de lignes lues/jour, 100 000 lignes écrites/jour, 500 Mo maximum par base, 5 Go de stockage total par compte et 7 jours de Time Travel ; Workers Free, 100 000 requêtes/jour et 10 ms CPU par requête. Le dépassement des limites D1 Free rend les requêtes indisponibles jusqu'à réinitialisation ; la file locale doit donc rester la voie de continuité. Sources : [limites D1](https://developers.cloudflare.com/d1/platform/limits/) et [limites Workers](https://developers.cloudflare.com/workers/platform/limits/).

## Sources métier vérifiées

- Code actif : branche `main`, pas la copie Apps Script historique fournie séparément.
- Pages : `docs/*.html`, `docs/*.js`, `docs/*.css`, PWA `docs/manifest.webmanifest` et `docs/sw.js`.
- API frontend : `docs/lugdurum-api.js` (commentaire V21, Apps Script / Sheets, JSONP en lecture, file `lugdurum_pending_writes`).
- Backend : `apps-script/00_config.js` à `11_collective_goals.js`, vérification SumUp et tests `99_tests.js`.
- Classeur production identifié en lecture seule : « Lugdurum WebApp », modifié le 5 décembre 2026 à 19:57, avec 27 onglets. La liste des en-têtes et les comptes agrégés sont dans [l'inventaire du classeur](./lugdurum-v3-sheets-inventory.md). Aucune ligne de données client ou de vente n'est recopiée dans Git.
- État constaté dans le classeur : 1 168 lignes de ventes, 684 mouvements portant un identifiant unique, 388 transactions, 8 lignes de clôture dont 6 avec `cloture_id`. Les feuilles recettes, ingrédients, cuvées et matières premières étaient vides lors de la lecture.

## Divergences à préserver et à traiter explicitement

1. Le backend énumère 26 onglets métier, mais le classeur contient aussi `listes`, absent de `SHEETS` et des tables `getCoreData`.
2. `mouvements_stock` mélange les colonnes d'agrégat de mission et les colonnes de mouvements individuels. L'identifiant de mouvement est en colonne P (`mouvement_stock_id`), pas en première colonne. La migration doit préserver toutes les valeurs historiques et distinguer l'agrégat du mouvement sans inventer d'opération métier.
3. `clotures_journees` conserve `salon_id` et `cloture_id`. Six lignes ont un `cloture_id`, huit un `salon_id`. Le mapping Apps Script utilise encore `salon_id` comme clé d'upsert ; l'import doit garder les deux champs et signaler les deux lignes sans `cloture_id`.
4. `referentiel` est une table large à colonnes de catégories, sans identifiant de ligne standard. Il ne faut pas la convertir naïvement en table clé/valeur ni perdre l'ordre des valeurs.
5. Les colonnes actuelles comprennent des champs plus récents que les structures historiques, notamment pour événements, journées, paiements mixtes et cuvées. Les en-têtes présents dans le classeur priment.
6. Le frontend porte le commentaire `Lugdurum API V21`, tandis que `apps-script/00_config.js` annonce `V18_MIXED_PAYMENT_CAPABILITY` ; la version Apps Script de production rapportée dans le dossier utilisateur est 30. Ces numéros décrivent des couches différentes et ne doivent pas être fusionnés en une seule version.
7. Le choix du vendeur dans `docs/lugdurum-users.js` est une préférence locale. Le serveur V2 ne reçoit pas une preuve d'identité forte. L'authentification fiable de la V3 et la distribution d'identifiants aux vendeurs restent un point à résoudre avant une exposition de données réelles ; aucun secret ou jeton ne sera placé dans le frontend.

## Matrice de transposition

| Fonction | V2 : pages / données / opérations | Hors ligne et protections existantes | V3 | Statut |
|---|---|---|---|---|
| Accueil, profil et contexte | `index.html`, `home.js`, `lugdurum-users.js`, `getHomeData`, `getCoreData` | caches localStorage, préférence vendeur et journée, contexte local | IndexedDB + lectures ciblées Worker/D1 ; profil de préférence séparé de l'identité authentifiée | À migrer |
| Inscriptions évènements | `inscriptions-evenements.*`, `saveInscriptionEventBundle`, `cancelInscriptionEvenement` | file d'écritures V2 et alias d'onglets | bundle atomique, identifiants historiques, calendrier | À migrer |
| Évènements et journées | `missions.*`, `saisie-ancienne-journee.*`, `journees-cloturees.*`, `saveJournee` | reprises d'historiques, statuts et contexte journée | mêmes transitions et liens mission/journée | À migrer |
| Missions et préparation stock | `missions.*`, `preparation-stock.*`, `saveMissionStockBundle`, `saveStockPreparation` | file locale ; stock partagé et reports | opérations idempotentes, synchronisation par curseur | À migrer |
| Vente rapide | `vente-rapide.*`, `getVenteRapideData`, `saveVenteRapideBundle`, `saveTransaction` | panier, queue, protections quota et idempotence V2 | IndexedDB pour l'écriture locale ; Worker contrôle les bundles et stock ; lectures ciblées du catalogue, contexte et CA journée | Lecture Worker déployée/testée ; raccordement de page et migration de l'écriture restent à faire |
| SumUp et paiements mixtes | `vente-rapide.js`, `lugdurum-payment.js`, `getSumupPaymentStatus`, vérification Apps Script | tentative persistée, retour non autoritaire, reprise et rapprochement | état de paiement séparé de la vente locale et idempotence serveur | À migrer — critique |
| Frais et clôtures | `frais.*`, `cloture.*`, `getClotureData`, `saveFrais`, `saveCloture` | queue, snapshots et rapports de clôture | GET Worker ciblé par mission de stock ou journée ; écritures atomiques et réconciliation restent à faire | Lectures V3 opt-in testées ; page et écritures restent sur V2 |
| Objectifs collectifs | `dashboard.*`, `getCollectiveGoal`, `getCollectiveGoalSellerDetails` | caches et filtre d'accès | configuration D1 dynamique, agrégations SQL en centimes et détail vendeur compact | Lecture Worker/façade déployée et testée ; raccordement dashboard reste à faire |
| Dashboard, revenus et statistiques | `dashboard.*`, `revenus.*`, `stats-annee.*`, `stats-evenements.*`, `stats-produits.*` | caches reconstructibles | agrégations SQL et pagination historique | À migrer |
| Catalogue et offres | `catalogue.*`, `getCatalogue`, `getOffresVente`, `getCoreData` | cache reconstructible ; références SKU existantes | `GET /api/v3/core-data` borné et paginé, clés V2 conservées, conversions numériques/booléennes | En cours — Worker et transport de lecture opt-in testés ; aucune page n'est basculée |
| Clients, commandes et facturation | `facturation.*`, `facturation-pro.*`, `factures-pro.*`, `facture-detail.*`, `reapprovisionnement-facture.*`, `lugdurum-facturation-client.js` | données locales et écritures en attente | tables dédiées, documents et statuts préservés | À migrer |
| Recettes, production et matières | `recettes-dashboard.*`, `recettes-historique.*`, `recettes-production.*`, `matieres-premieres.*`, `getRecettesData` | caches locaux | tables relationnelles et précision des coûts | À migrer |
| Diagnostic et PWA | `diagnostic-sync.*`, `pwa.js`, `sw.js` | diagnostic file V2 ; service worker statique sans cache métier | diagnostics IDB/D1, origine et SW V3 distincts | À migrer |

## Jalons

| Jalon | État | Preuve / suite |
|---|---|---|
| Vérifier le `main` réel et l'isolation CI | Terminé | SHA `1b9f6f0…`; workflows et déclencheurs lus |
| Vérifier l'identité Cloudflare Lugdurum et l'absence de ressources existantes | Terminé | profil, compte, D1 et Workers lus en GET |
| Inventorier les onglets et en-têtes réels du classeur | Terminé (lecture seule) | 27 onglets, colonnes et anomalies agrégées consignés |
| Ouvrir la PR de suivi | Terminé | PR brouillon #78, branche dédiée ; aucun déploiement de production associé |
| Créer D1/Worker de développement | Terminé (routes métier fermées) | D1/Worker dédiés dans le compte Lugdurum ; Worker `.10` et schéma `0002` santé OK, aucun secret, données synthétiques uniquement |
| Implémenter migrations, API, stockage local, synchronisation et tests | En cours | schéma source, fondation IDB, écriture de vente gardée, lectures `core-data` et vente rapide ciblées/scopées côté serveur ; les autres routes et le raccordement des pages restent à faire |
| Import, réconciliation et benchmark | À faire | fixtures synthétiques d'abord ; aucun import réel dans la base de test sans rapport préalable |
| Préproduction et validation physique | À faire | origine distincte ; pas de mise en production |

## État des fondations au 6 décembre 2026

- Générateur SQL déterministe : 27 feuilles sources, 501 colonnes observées, colonnes doublonnées conservées par nom technique suffixé ; source brute et numéro de ligne prévus à l'import.
- Migration `0001_v3_schema.sql` : 27 tables métier + tables de version, mapping de colonnes, opérations idempotentes, journal différentiel, imports, erreurs d'import et conflits. Clés étrangères volontairement différées jusqu'au rapport d'anomalies, afin de ne pas faire rejeter silencieusement l'historique.
- IndexedDB : 27 object stores métier et 5 stores techniques (file durable, tentatives de paiement, import local, état de migration, méta de synchro). La vente locale transaction/lignes/mouvements/file est écrite atomiquement et rejouable par identifiants stables.
- Synchronisation locale : `docs/lugdurum-sync-v3.js` traite séquentiellement les ventes dues, sans conserver le jeton, envoie seulement transaction et lignes au Worker, applique un délai progressif après panne réseau et classe les erreurs d'authentification ou conflits pour intervention. Un bail IndexedDB atomique empêche deux onglets du même appareil de poster la même vente; un bail expiré est récupérable après fermeture. L'accusé serveur et le statut local sont écrits ensemble. Ce module n'est pas encore appelé par les pages ni par la façade `LugdurumAPI`.
- Les lectures Worker actuellement déployées comprennent `core-data`, le flux différentiel, la vente rapide, les objectifs collectifs, la clôture et les frais. Elles utilisent des requêtes bornées/scopées, une identité vérifiée côté serveur et des clés de compatibilité V2. Les façades V3 sont opt-in et n'ont pas encore basculé les pages métier. Les ventes synchronisées ont une base d'écriture atomique en développement ; les autres écritures, les suppressions et la couverture complète des modules restent à transposer. Le contrat détaillé est dans [lugdurum-v3-api-contract.md](./lugdurum-v3-api-contract.md).
- Worker `.5` déployé en développement : garde atomique du stock par SKU au premier insert du batch D1. La réservation idempotente et la vérification du stock s'exécutent dans la même transaction. Préparation de première journée et report de clôture à J2 sont distingués ; un report manquant ou un stock insuffisant renvoie `stock_conflict` sans écriture partielle. La liaison D1 et `ENVIRONMENT=development` ont été relues ; aucun secret n'est lié et `SALES_WRITE_ENABLED` est absent. La santé confirme `schema_version=0001` et `database=ready` pour la version `.5` déployée.
- Worker `.6` est déployé dans l'environnement de développement : `GET /api/v3/changes` applique les portées vendeur de `core-data`, masque les tables privées et avance le curseur sur les entrées invisibles. Sa santé vérifiée avant ce jalon : `api_version=lugdurum-api-v3-dev.6`, `schema_version=0001`, `database=ready`.
- Le code `.7` ajoute `GET /api/v3/vente-rapide-data` : champs de compatibilité V2, contexte vendeur autorisé, résumé complet agrégé en centimes, pagination keyset des tickets par lots de 500, sans charger les mouvements. Tests, déploiement de développement et santé live `.7` vérifiés. Les pages métier restent sur V2.
- Le code `.8` ajoute `0002_collective_goals.sql` et les routes `GET /api/v3/collective-goal` et `/seller-details`. La configuration Noël 2026 est seedée sans code spécifique dans le Worker ; dates, journées, seuils et vendeurs sont lus depuis D1. Migration `0002` appliquée en développement et vérifiée : version `0002`, 21 journées, 3 seuils, 3 vendeurs ; aucune vente ni ligne métier réelle ajoutée. Le Worker `.8` est déployé et sa santé vérifiée. Les calculs en centimes, les annulations/paiements en attente, les coffrets et la réexécution idempotente de la migration sont couverts par des tests synthétiques.
- Le code `.9` ajoute `GET /api/v3/cloture-data` et son option `LugdurumAPI.getClotureData(context, { backend: "v3" })`. Le Worker vérifie l'affectation du vendeur, exige le lien explicite `journees_vente.stock_mission_id`, ne lit que les données liées à la journée ou à la mission de stock, charge les lignes seulement si un ticket valide n'a pas de détail complet, conserve les mouvements historiques dont `stock_mission_id` est vide quand leur ancien `mission_id` désigne le stock, et refuse une réponse supérieure à 2 000 lignes au lieu de la tronquer. La page clôture et ses écritures restent sur V2.
- Le code `.10` ajoute `GET /api/v3/frais-data` et `LugdurumAPI.getFraisData(context, { backend: "v3" })`. L'API authentifie l'utilisateur et vérifie la mission de stock avant de lire les journées ou les frais. Elle retourne la mission, les journées liées et les frais qui portent son identifiant, avec le repli historique limité aux frais sans `stock_mission_id` dont `mission_id` vaut l'identifiant du stock. Toute collection dépassant 2 000 lignes provoque une erreur explicite. La page et ses écritures restent sur V2.
- Suite locale complète : `node --test tests/*.test.cjs` — 287 réussis, 0 échec. Tests Worker et façades V3 ciblés : 36/36. Syntaxe des modules, génération déterministe de `0001` et `git diff --check` réussis. Sur le commit `.10` `2026a3597b9151bf642019a453798e49f4938acc`, les contrôles V3, vente rapide et Playwright sont verts ; WebKit iPhone, Chromium Android et desktop : 177/177. Les runs sont `47592548356`, `47592548394` et `47592548424`.
- Une première transmission GitHub avait été tronquée sur `docs/lugdurum-api.js` ; le contrôle syntaxique l'a détectée. La façade complète a été reconstruite par morceaux, son SHA Git a été comparé au fichier local, et le workflow V3 est maintenant vert. Le commit de la correction est `c90d57d…`.
- Sur le commit `.5` `3de6b82059f770661ab9464c1e87f8df8d02e0e5`, les contrôles V3 et vente rapide ont réussi ; le navigateur a d’abord échoué sur une expiration WebKit de `#mixedCashInput` (176/177), puis le rerun a réussi 177/177. Sur le commit `.6` `a5b12dbfb3e74047fccbf8a61be1e006dfc6c580`, les trois workflows V3, vente rapide et navigateur ont réussi ; le navigateur a validé 177/177. Les derniers résultats navigateur précédant ce jalon sont 177/177 sur `292e1daa2d21fa51e4d8adc4a56f989e264a0f01`. L'émulateur WebKit n'est pas installé localement, donc aucun test physique iPhone n'a été réalisé.
- Import synthétique : l'outil `ops/prepare-v3-import.cjs` valide les en-têtes, identifiants, doublons et cellules, prépare un plan en petits lots idempotents, génère les requêtes de précontrôle des conflits et de vérification après import. Huit lignes synthétiques avaient été importées lors du précédent jalon. L'outil a ensuite importé `TEST_PREPARATION_20261206_001` dans `mouvements_stock` : précontrôle 0 conflit, 3 instructions exécutées et vérification 1/1. La base contient maintenant neuf lignes métier synthétiques ; aucun enregistrement existant n'a été remplacé.
- Aucun benchmark V2/V3, import de données de production, rapport complet de réconciliation ni test iPhone physique à ce jalon.
- Point bloquant avant exposition des données réelles : le profil vendeur V2 n'est pas une identité serveur. Il faut définir une distribution d'identifiants d'authentification sans secret dans l'application statique. Le contrôle atomique du stock est testé et déployé en développement. Le contrôle vendeur du flux différentiel est testé et déployé en développement. Garder les routes métier fermées tant qu'une identité serveur n'est pas configurée.
- Le synchroniseur conserve les opérations dans la file quand aucun jeton n'est fourni. Le Worker ne possède toujours aucun `AUTH_SECRET` et `SALES_WRITE_ENABLED` reste désactivé ; les tests du synchroniseur utilisent uniquement un faux fournisseur de jeton et un faux serveur.

## Données de production

Les seules lectures de production effectuées pour ce jalon sont les métadonnées du classeur, ses lignes d'en-têtes et des compteurs calculés localement à partir des colonnes d'identifiants. Aucun contenu de vente, client, coût ou recette n'a été enregistré dans le dépôt. Le classeur n'a reçu aucune écriture.
