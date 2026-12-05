# Lugdurum V3 — suivi de migration

Dernière mise à jour : 5 décembre 2026. Document de suivi du chantier isolé ; aucune bascule de production n'est autorisée.

## Références et isolation

- Dépôt : `Keryas777/lugdurum`.
- `main` relu au démarrage : `1b9f6f0630f0c34b5c31dc4052bc8f0aeccfac58` (correctif de rétention des mouvements de stock, PR #77).
- Branche de travail : `work/lugdurum-v3-indexeddb-d1`.
- PR principale : [#78 — brouillon](https://github.com/Keryas777/lugdurum/pull/78).
- Dernier SHA de code de la branche vérifié : `e480eb2e004bec017b831a615c15dc318952f46d`.
- Dernière synchronisation de `main` intégrée à la branche : `11d482c328128adabc96a2b9b608bddb9d51ea5a` (correctifs de clôture et report du stock).
- Production : aucune modification des pages, Apps Script, Google Sheets, SumUp ou PWA.
- Workflows examinés : les workflows PR sont des validations ; les deux workflows Apps Script de déploiement sont déclenchés manuellement (`workflow_dispatch`). La branche V3 ne déclenche pas ces déploiements.

## Compte Cloudflare et ressources

- Profil sélectionné : `lugdurum@gmail.com` — connexion « Lugdurum ».
- Compte vérifié par lecture : `e2d01eb15dd9753c10ea381c46421cb6`, affiché comme `Lugdurum@gmail.com's Account`.
- Workers et bases D1 présents avant le chantier : aucun.
- Base D1 `lugdurum-v3-dev` : créée le 5 décembre 2026, UUID `9d65d0be-1e1b-440a-8c37-fa927956800a`, région UE (`EEUR` observée à la création), réplication désactivée. Migration `0001` appliquée ; 27 tables métier et 7 tables techniques vérifiées. La base ne contient que 8 lignes synthétiques de validation (vendeur, catalogue, évènement, mission de stock, journée, transaction, ligne et mouvement) et aucune donnée métier de production.
- Sous-domaine Workers de développement : `lugdurum-v3-test.workers.dev` (créé car le compte n'en avait pas).
- Worker `lugdurum-api-v3-dev` : révision `.2` déployée sur l'environnement de développement le 5 décembre à 22:17 UTC, liée à la base de développement avec `ENVIRONMENT=development`. Santé vérifiée en navigateur : `api_version=lugdurum-api-v3-dev.2`, schéma `0001`, D1 `ready`. URL : `https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev/api/v3/health`. Sous-domaine Workers activé seulement pour ce Worker ; URLs de prévisualisation désactivées.
- `AUTH_SECRET` absent et `SALES_WRITE_ENABLED` absent : les routes métier échouent fermé. Une lecture GET de `/api/v3/sync/sales` renvoie `auth_not_configured`. La route POST existe dans le code déployé, mais ne peut pas écrire dans D1. Les huit lignes déjà présentes dans D1 sont exclusivement synthétiques.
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
| Vente rapide | `vente-rapide.*`, `getVenteRapideData`, `saveVenteRapideBundle`, `saveTransaction` | panier, queue, protections quota et idempotence V2 | transaction IndexedDB locale ; Worker valide les bundles, D1 batch transactionnel et identifiants idempotents | En cours — route testée localement, fermée sur le Worker public et non raccordée au frontend |
| SumUp et paiements mixtes | `vente-rapide.js`, `lugdurum-payment.js`, `getSumupPaymentStatus`, vérification Apps Script | tentative persistée, retour non autoritaire, reprise et rapprochement | état de paiement séparé de la vente locale et idempotence serveur | À migrer — critique |
| Frais et clôtures | `frais.*`, `cloture.*`, `saveFrais`, `saveCloture` | queue, snapshots et rapports de clôture | écriture atomique et réconciliation sans écraser | À migrer |
| Objectifs collectifs | `dashboard.*`, `getCollectiveGoal`, `getCollectiveGoalSellerDetails` | caches et filtre d'accès | agrégations SQL bornées et règles d'accès serveur | À migrer |
| Dashboard, revenus et statistiques | `dashboard.*`, `revenus.*`, `stats-annee.*`, `stats-evenements.*`, `stats-produits.*` | caches reconstructibles | agrégations SQL et pagination historique | À migrer |
| Catalogue et offres | `catalogue.*`, `getCatalogue`, `getOffresVente` | cache reconstructible ; références SKU existantes | IndexedDB avec révision serveur | À migrer |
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
| Créer D1/Worker de développement | Terminé (santé seulement) | D1/Worker dédiés créés dans le compte Lugdurum ; aucun secret, jeu de données ni accès de production |
| Implémenter migrations, API, stockage local, synchronisation et tests | En cours | schéma source, fondation IDB, santé/contrat de base Worker et garde-fous CI ajoutés ; routes métier et migration complète restent à faire |
| Import, réconciliation et benchmark | À faire | fixtures synthétiques d'abord ; aucun import réel dans la base de test sans rapport préalable |
| Préproduction et validation physique | À faire | origine distincte ; pas de mise en production |

## État des fondations au 5 décembre 2026

- Générateur SQL déterministe : 27 feuilles sources, 501 colonnes observées, colonnes doublonnées conservées par nom technique suffixé ; source brute et numéro de ligne prévus à l'import.
- Migration `0001_v3_schema.sql` : 27 tables métier + tables de version, mapping de colonnes, opérations idempotentes, journal différentiel, imports, erreurs d'import et conflits. Clés étrangères volontairement différées jusqu'au rapport d'anomalies, afin de ne pas faire rejeter silencieusement l'historique.
- IndexedDB : 27 object stores métier et 5 stores techniques (file durable, tentatives de paiement, import local, état de migration, méta de synchro). La vente locale transaction/lignes/mouvements/file est écrite atomiquement et rejouable par identifiants stables.
- Worker : `/api/v3/health`, `/api/v3/bootstrap`, `/api/v3/changes` et première route métier `POST /api/v3/sync/sales`. La vente est contrôlée par le vendeur authentifié et son affectation à la journée, la mission de stock et le contexte d'évènement ; transaction, lignes, mouvements et journal de changements sont écrits ensemble par `D1.batch()`. Les identifiants d'opération et d'enregistrements protègent le rejeu ; SumUp est refusé tant que la vérification bancaire serveur n'est pas transposée. L'écriture exige à la fois `ENVIRONMENT=development` et `SALES_WRITE_ENABLED=true`, et reste en plus inaccessible sans `AUTH_SECRET`. Aucun de ces réglages n'est activé sur le Worker public. Cette route n'est pas encore raccordée à la PWA.
- Tests locaux après intégration du dernier `main` : `node --test tests/*.test.cjs` — 249 réussis, 0 échec ; les 11 tests Worker couvrent la validation des paiements, les accès, l'idempotence et le rollback d'un batch incomplet. Génération de schéma déterministe vérifiée ; migration SQL exécutée sur SQLite. Le workflow V3 GitHub a réussi sur `e480eb2e004bec017b831a615c15dc318952f46d`. Le workflow navigateur/Playwright est encore en cours pour ce SHA ; le navigateur Chromium local reste incomplet.
- Import synthétique : l'outil `ops/prepare-v3-import.cjs` valide les en-têtes, identifiants, doublons et cellules, prépare un plan en petits lots idempotents, génère les requêtes de précontrôle des conflits et de vérification après import. Huit enregistrements synthétiques ont été chargés dans D1 via un batch ; précontrôle : 0 conflit, vérification après import : 8/8 tables correctes, rejeu : aucun doublon.
- Aucun benchmark V2/V3, import de données de production, rapport complet de réconciliation ni test iPhone physique à ce jalon.
- Point bloquant de conception avant données réelles : le profil vendeur V2 n'est pas une identité serveur. Définir la distribution des identifiants d'authentification aux vendeurs sans exposer de secret dans l'application statique ; continuer entre-temps avec des fixtures synthétiques et routes fermées. La vente en ligne doit aussi intégrer le contrôle atomique de stock partagé avant d'activer son garde-fou de développement.

## Données de production

Les seules lectures de production effectuées pour ce jalon sont les métadonnées du classeur, ses lignes d'en-têtes et des compteurs calculés localement à partir des colonnes d'identifiants. Aucun contenu de vente, client, coût ou recette n'a été enregistré dans le dépôt. Le classeur n'a reçu aucune écriture.
