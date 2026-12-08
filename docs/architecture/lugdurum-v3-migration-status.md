## Checkpoint vérifié le 8 décembre 2026 — reprise depuis le code SHA `1c4ad22b13f601f1ea606b8aecfe898346bfcaa2`

- PR #78 reste ouverte, en brouillon et non fusionnée. Le checkpoint de code testé est `1c4ad22b13f601f1ea606b8aecfe898346bfcaa2`; les commits de documentation peuvent ensuite faire avancer le HEAD sans modifier ce code.
- L’état réel dépasse le journal initial : Worker de développement API **.44**, D1 `lugdurum-v3-dev`, schéma **0008**, **40 tables**; le constat précédent .13 / 35 tables est obsolète. Foundation #426 (`48012388412`) : **449/449**, health HTTP 200 / `development`.
- Navigateur #556 (`48013542862`) : **357/357** sur WebKit iPhone, Chromium Android et desktop; parcours évènement→stock **45/45**, quota iPhone **1/1**, scénarios hors ligne **5/5**, reprise de file **5/5**. Le run #552 avait échoué à **356/357** sur le rechargement initial du dashboard; le run #555 avait déplacé la même course vers le shell évènement. Le commit `1c4ad22` remplace uniquement ces deux navigations de préparation immédiates par une navigation Playwright de contrôle. Les vrais rechargements hors ligne restent présents et passent.
- Vente rapide #574 (`48012388517`) et vérification Apps Script #532 (`48012388445`) réussies. Smoke #309 (`48012388539`) est conditionnel faute de secrets de test; il ne prouve pas de connexion live.
- Le profil Cloudflare actif a été vérifié comme Lugdurum. Le Worker conserve `AUTH_SECRET` (secret, valeur jamais lue), le binding D1, `ENVIRONMENT=development` et le CORS `http://localhost:4173,http://127.0.0.1:4173,https://v3-preprod.lugdurum-v3-preprod.pages.dev`.
- Projet Pages isolé `lugdurum-v3-preprod` : `latest_deployment=null`, liste des déploiements vide, branche de production configurée `main`. Aucun manifeste ni déploiement n’a été créé. La tentative Direct Upload a laissé certains blobs dans le store d’assets, sans déploiement qui les référence.
- **Blocage de sécurité explicite :** la revue automatique a refusé l’upload de scripts contenant en clair des identifiants/noms internes de vendeurs, rôles/capacités et objectifs commerciaux, car Pages peut être public. Ne pas retenter ces actifs tels quels et ne pas contourner ce refus.
- La lecture `GET /accounts/{account_id}/access/apps` renvoie `403 access.api.error.not_enabled` et indique que Cloudflare Access doit être activé dans le compte. Une préproduction publique ne peut pas encore être protégée par Access depuis cette configuration.

### Prochaine reprise

1. Garder PR #78 brouillon et toutes les contraintes de production, Sheets, Apps Script, paiement, coût et compte MSF inchangées.
2. Avant tout Direct Upload de l’application, soit faire activer Cloudflare Access par l’administrateur du compte puis limiter l’application au domaine preview et aux adresses autorisées, soit produire un bundle V3 assaini et reproductible sans les données statiques signalées, avec un test d’absence de ces données.
3. Aucun manifest/deployment Pages ne doit être envoyé tant qu’une de ces protections n’est vérifiée.
4. Les validations métier restent partielles : login Worker live, rollback/tombstone/rejeu/nettoyage synthétique et synchronisations métier D1 ne sont pas prouvés; gates métier fermés. Continuer ensuite la matrice, le benchmark V2/V3 et le plan de retour arrière.
5. Tenir ce checkpoint et le corps de PR à jour avant toute interruption.

# État de la migration Lugdurum V3 — 8 décembre 2026

## Checkpoint réel de reprise — 8 décembre 2026

- PR #78 est toujours ouverte, en brouillon et non fusionnée. HEAD observé avant ce checkpoint : `cb1f887c16e308bb71279eedf436c2ac3b636fea`; dernier code produit reste celui de la branche, sans changement de production.
- Le constat antérieur « Worker .13 / 35 tables » est dépassé : le Worker de développement lu sur le compte Lugdurum est en API **.44** et la base `lugdurum-v3-dev` annonce **40 tables**. Le schéma `0008` reste prêt. Foundation #423 (`48009292415`) réussit **449/449**, avec health HTTP 200 / environnement `development`.
- La suite navigateur #552 (`48009292487`) a terminé à **356/357**. Le seul échec est `v3-dashboard-offline.spec.cjs` sur Chromium Android : `page.reload()` retourne `ERR_ABORTED` pendant la première navigation de prise en main du service worker. Le commit `cb1f887c16e308bb71279eedf436c2ac3b636fea` remplace uniquement cette navigation de préparation par un second `page.goto()`; le prochain run doit confirmer la correction. Les 356 autres cas, dont les parcours ciblés, quota iPhone et reprises offline, ont réussi.
- Le contrôle de la branche confirme que la version PWA et les ressources de préproduction ne sont pas encore hébergées. Le projet Pages isolé `lugdurum-v3-preprod` (`c2458c9b-f9b7-454a-aa71-bf6572d7644e`) a `latest_deployment=null`; aucun manifeste ni déploiement n’a été créé.
- Le profil Cloudflare utilisé est bien Lugdurum (`lugdurum@gmail.com`, compte `e2d01eb15dd9753c10ea381c46421cb6`). Le Worker `lugdurum-api-v3-dev` conserve `AUTH_SECRET` comme secret, D1 `lugdurum-v3-dev` comme binding, `ENVIRONMENT=development` et le CORS exact `https://v3-preprod.lugdurum-v3-preprod.pages.dev` en plus des deux origines locales. Aucune valeur secrète n’a été lue.
- La première tentative Direct Upload a été stoppée avant publication. La revue automatique a refusé certains scripts qui embarquent en clair des données internes de vendeurs (identifiants, noms, rôles/capacités) et des objectifs commerciaux. Aucun manifest/deployment n’a été soumis. Ne pas retenter ces actifs sur une origine Pages publique tels quels.
- La lecture Cloudflare Access renvoie `403 access.api.error.not_enabled`. Aucune application Access n’existe/peut être créée tant que le service n’est pas activé dans le compte. Une préproduction publique sans Access ni actifs assainis n’est donc pas autorisée par les contrôles actuels.

### Reprise immédiate

1. Vérifier le résultat du run navigateur déclenché par `cb1f887c16e308bb71279eedf436c2ac3b636fea`; ne pas relancer les suites déjà vertes sans nécessité.
2. Garder PR #78 ouverte/brouillon et toutes les contraintes de production, Sheets, Apps Script, paiement et compte MSF inchangées.
3. Ne créer aucun déploiement Pages tant que l’origine n’est pas protégée par Cloudflare Access ou que le bundle V3 n’a pas été reconstruit sans les données statiques signalées. Le refus automatique n’est pas une autorisation à contourner le contrôle.
4. Après activation d’Access par l’administrateur du compte, configurer une application limitée à l’hôte preview et une liste d’adresses autorisées; sinon, produire un paquet V3 assaini et reproductible, avec tests vérifiant l’absence de données personnelles/commerciales embarquées, avant Direct Upload.
5. Mettre à jour ce journal, la matrice et le corps de PR après le prochain résultat CI et avant toute reprise de déploiement.


## Reprise autonome — checkpoint actuel

Dernier code métier .60 : `43fda3668fa58b786fa428a997e3a8ba43486520`; correctif de test/documentation au HEAD `481cad5518dd8219664b32208f1094e90cefc21d`. Navigateur #549 (`48004663673`) : **357/357** tests réussis; évènement→stock **45/45**, quota WebKit **1/1**, répétition offline **5/5** et reprise de file **5/5**. Le mock Worker au niveau `window.fetch` corrige le scénario documents hors ligne WebKit tout en gardant le vrai service worker. Foundation #420 (`48004663503`) : **444/444**, health HTTP 200 / `development` / Worker API .44 / D1 `0008`. Vente rapide #567 et simulation Apps Script #525 réussies. Smoke #303 saute l’authentification faute de secrets synthétiques; aucun login live n’est prouvé. PR #78 reste ouverte, en brouillon et non fusionnée.

### Préproduction vérifiée

- Connecteur Cloudflare : profil `lugdurum@gmail.com`, compte Lugdurum `e2d01eb15dd9753c10ea381c46421cb6`.
- Worker `lugdurum-api-v3-dev` API `.44`, déploiement `47fc63a1-8a5a-4e10-a8e1-52ac424c3bef`, version `b2f35347-66e7-4635-b59c-137541c6ab29`, 100 %. Le health check #418 (`47999817510`) retourne HTTP 200, `development`, API `.44`, D1 `0008` prête.
- Projet Pages `lugdurum-v3-preprod` créé le 8 décembre (ID `c2458c9b-f9b7-454a-aa71-bf6572d7644e`), domaine `lugdurum-v3-preprod.pages.dev`; aucun déploiement n’est encore publié. Le raccordement GitHub a renvoyé HTTP 401 / erreur Cloudflare 8000011 (installation Pages interne); le projet reste en Direct Upload. L’API de jeton d’upload et l’upload d’un asset de sonde fonctionnent; aucun manifeste ni déploiement n’a été créé. Le frontend V3 n’est donc pas encore hébergé.
- D1 `lugdurum-v3-dev`, UUID `9d65d0be-1e1b-440a-8c37-fa927956800a`, version `0008` confirmée par `schema_versions` (appliquée le 8 décembre à 00:17 UTC). L’API D1 annonce 40 tables; le SELECT de `sqlite_master` renvoie 42 noms, dont les 40 tables de base et les tables internes `_cf_KV` (Cloudflare) et `sqlite_sequence` (SQLite). Les lectures de `schema_versions`, reçus d’import et tentatives/annulations affichent `rows_written=0`, `changed_db=false`; compteurs tentatives/annulations : 0 / 0. La FK SumUp vise `missions_stock(mission_id)`.
- Relecture GET des paramètres Worker après le lot .55 : bindings `DB` (D1), `AUTH_SECRET` (secret), `CORS_ORIGINS` et `ENVIRONMENT`; aucun binding de gate métier n’est présent. Les valeurs secrètes n’ont pas été lues. Le smoke GitHub #286 est vert uniquement par saut conditionnel : ses logs confirment que les secrets d’authentification synthétique ne sont pas configurés.
- `auth_credentials` contient deux credentials de test. Celui de `TEST_IMPORT_ADMIN_20261207` a expiré le 7 décembre à 23:30 UTC et n’est pas révoqué; aucune valeur de clé n’a été lue.
- Import synthétique `TEST_V3_IMPORT_20261207` : le compteur D1 confirme un reçu de lot, zéro reçu de rollback et quatre runs d’import. Le reçu et la ligne `ingredients` restent présents; aucun tombstone n’a été créé. Aucun enregistrement source Sheets n’a été écrit dans D1.

### Préflight Sheets — lecture seule

Export du classeur `Lugdurum WebApp` : 27 onglets, 3 287 lignes, 75 lots de 50 lignes au plus, 27/27 en-têtes conformes, 599 dates numériques normalisées. Sept orphelins historiques sont consignés : un `inscriptions_evenements.responsable_user_id` et six `commandes_pro_lignes.commande_id`. Aucun lot source n’est appliqué.

### Validation du checkpoint .54 — vérifiée

- Run navigateur #529, ID `47979838663`, SHA `12e204a003aeda58babbc90d92f4cd56044560b5` : évènement → préparation **45/45**, quota WebKit **1/1**, répétitions offline **5/5**, reprise de file **5/5**, suite complète **333/333** sur WebKit iPhone / Chromium Android / desktop.
- Run fondations #400, ID `47979838648` : **438/438 tests**; health Worker HTTP 200, environnement `development`, API `.44`, D1 `0008` prête.
- Vente rapide #548 et simulation Apps Script #506 réussies. Smoke #283 affiche `success` uniquement par saut conditionnel : les secrets `V3_PREPROD_USER_ID` et `V3_PREPROD_ACCESS_KEY` sont vides, donc aucune authentification réelle n’est prouvée.
- Run navigateur #528 sur le SHA .53 : 332/333 tests lors des deux tentatives. Les parcours clients/commandes passaient; un test hors ligne de vente/frais échouait sur le rechargement en ligne initial (vente sur la première tentative, frais sur la seconde). Le commit .54 retire cette navigation en course et attend `navigator.serviceWorker.controller`; le rechargement réellement hors ligne reste couvert.
- Le test .54 vérifie aussi que les options de type client demeurent disponibles après la reprise hors ligne depuis IndexedDB.

### Validations acquises

- Run fondations V3 `47958498746` : **438/438 tests**; health Worker HTTP 200, `development`, API `.44`, D1 `0008` prête.
- Run navigateur antérieur `47958498698` : E2E évènement → stock **30/30**; suite accueil **318/318**; quota, répétitions hors ligne et reprises de file réussis.
- Run navigateur `47961715729` (workflow #493) : évènement-stock-shell **33/33**, suite **321/321**, quota **1/1**, répétitions hors ligne/file **5/5 + 5/5**.
- Run navigateur actuel `47963570695` (workflow #496) : évènement/stock/vente/frais-shell **39/39**, suite complète **327/327**, quota **1/1**, répétitions hors ligne/file **5/5 + 5/5** sur WebKit iPhone, Chromium Android et desktop.
- Vente rapide `47958498888` et simulation Apps Script `47958498730` vertes. La production et Apps Script n’ont pas été modifiés.
- Smoke `47958498982` vert par saut conditionnel : les logs confirment que `V3_PREPROD_USER_ID` et `V3_PREPROD_ACCESS_KEY` sont vides. Ce run ne prouve pas le login authentifié.
- Le smoke compare maintenant les versions attendues dérivées de `worker/index.mjs` et `db/migrations`; ses deux tests unitaires sont inclus dans les 438 tests.
- Le flux .47 transmet l’évènement à la préparation de stock; les journées et évènements en attente IndexedDB restent visibles après la lecture Worker et sont fusionnés par identifiant.

## Objectif et règles métier

Transposer intégralement Lugdurum V2 vers IndexedDB pour les données métier locales, Cloudflare Worker pour l’API et D1 pour la base centrale. Conserver le fonctionnement existant, les relations et l’usage hors ligne; mesurer un gain de performance significatif; budget récurrent maximal : **0 €**. Le frontend reste une PWA statique mobile-first, sans secret côté client. La V2 de production reste inchangée jusqu’à la validation humaine de la mise en production.

Parcours métier : inscription évènement → évènement confirmé → journées réelles de vente → mission de stock partagée → préparation/report/réapprovisionnement → vente rapide → frais → clôture → analyse.

- `missions_vente` représente un évènement confirmé.
- `journees_vente` représente une journée réelle de vente.
- `missions_stock` représente le stock emporté, pouvant couvrir plusieurs jours ou évènements.
- Dans `journees_vente`, `mission_id` est l’évènement d’origine et `stock_mission_id` la mission de stock associée.
- Conserver les noms exacts d’onglets/colonnes, les identifiants générés côté webapp, l’upsert, les dates ISO 8601, la file offline et la reprise idempotente.

## Dernier blocage — rollback de l’import synthétique

La migration `0008_sumup_attempt_schema_alignment.sql` est appliquée et vérifiée sur la D1 de développement. Le blocage restant est l’appel authentifié du Worker pour le rollback, le rejeu bloqué par tombstone et le nettoyage du lot synthétique.

Le connecteur natif Cloudflare permet les lectures du compte, du Worker et de D1, mais n’accepte que les URL de l’API Cloudflare; l’appel direct au domaine `workers.dev` est refusé par le connecteur. Le smoke GitHub `47958498982` est vert parce qu’il a sauté l’authentification : ses logs confirment que les secrets Actions requis sont vides. Le credential admin D1 du lot synthétique est expiré. Aucune suppression métier directe dans D1 ne doit remplacer le rollback Worker.

Garder `IMPORT_WRITE_ENABLED` absent et ne pas appliquer les 75 lots réels tant que rollback, tombstone, rejeu et nettoyage ne sont pas prouvés. Continuer les autres domaines V3 en préproduction locale et avec les tests SQLite/Worker tant que la chaîne authentifiée ne peut pas être appelée.

## Décisions techniques et contraintes permanentes

- Google Sheets demeure la source V2 jusqu’à migration explicitement prouvée; l’export et le préflight restent en lecture seule avant l’application contrôlée.
- IndexedDB porte les données métier, caches et file de reprise. `localStorage` reste limité aux préférences légères.
- D1 n’est accessible via les parcours applicatifs qu’au travers du Worker. Les bundles sont atomiques, idempotents, vérifient les révisions optimistes et alimentent `change_log`.
- Les gates de ventes, opérations métier, commandes, production et paiements restent fermés en préproduction sauf test synthétique explicitement autorisé, limité et refermé après usage.
- L’import n’écrase jamais de ligne préexistante; clés déterministes, empreintes, reçus et tombstones protègent les reprises et rollbacks.
- Aucun paiement réel, dépense, changement de production/Pages, modification Sheets ou redéploiement Apps Script. Ne jamais utiliser le compte Cloudflare MSF. Ne pas fusionner dans `main` ni fermer la PR.
- Aucune validation intermédiaire ne doit être demandée. Seule la mise en production attend la validation humaine.

## Couverture et complétude

Les domaines Accueil, Inscriptions/Évènements, journées, missions/préparation de stock, vente, paiements, frais, clôtures, dashboard/statistiques, clients, commandes professionnelles/documents, recettes/cuvées/production/matières, référentiels, offline/PWA, import et performance restent suivis dans [la matrice de couverture](lugdurum-v3-coverage-matrix.md). Le [contrat API](lugdurum-v3-api-contract.md), l’[inventaire Sheets](lugdurum-v3-sheets-inventory.md), les migrations `db/migrations/*.sql` et les tests `tests/v3-*.test.cjs` / `tests/e2e/*v3*.spec.cjs` sont les références de détail.

Les lots `.45a–.46b` fournissent des bundles, file IndexedDB et aperçus recettes/cuvées/matières; leurs gates Worker restent fermés et la synchronisation centrale complète est à prouver. La présence de fichiers ou de tests locaux ne signifie pas que toute la migration est terminée.

## Historique synthétique des jalons

- **Lot .14**, cité par la conversation précédente : préparation du stock développée, 319 tests et 35 tables D1 alors annoncés. Jalon dépassé; ne pas reprendre depuis ce point.
- **Lots .36–.40** : résumés/statistiques, shells hors ligne, caches et reprise locale; Worker/D1 jusqu’au schéma `0007`.
- **Lots .41–.44** : préflight/import idempotent, sonde de rollback, consultation/création client et commandes professionnelles. Le rollback live reste le verrou actif.
- **Lots .45a–.46b** : API candidate et file IndexedDB pour recettes/cuvées/matières, pages d’aperçu et shell PWA. Écritures D1 gated.
- Les historiques détaillés par lot et les preuves de tests sont conservés dans la matrice et le contrat API; ne pas les présenter comme preuve d’état courant.

## Instructions précises de reprise

1. Relire l’état réel de PR #78 et son HEAD; garder la PR ouverte, en brouillon, sans fusion ni déploiement sur le site de production.
2. Le run navigateur #549 (`48004663673`) est validé à 357/357. Ne pas refaire ces validations; avancer sur l’hébergement Direct Upload et l’ouverture de l’origine exacte dans les gates V3.
3. Maintenir l’isolation Cloudflare : uniquement le profil `lugdurum@gmail.com`, Worker `lugdurum-api-v3-dev`, D1 `lugdurum-v3-dev`. Le projet Pages `lugdurum-v3-preprod` existe sans déploiement; la liaison GitHub a échoué avec Cloudflare 8000011. Poursuivre par Direct Upload, publier seulement les fichiers de préproduction V3 et vérifier l’alias de branche. Ne jamais publier de fichier V2 susceptible d’appeler la production, ni déployer la branche `main`.
4. Autoriser le nouvel hôte Pages dans les gates V3 et le CORS du Worker de développement uniquement, en conservant toutes les liaisons existantes, notamment le secret `AUTH_SECRET`. Ne pas modifier les bindings du Worker avant d’avoir confirmé une méthode qui préserve ce secret.
5. Réutiliser les validations déjà acquises (#420 : 444/444; #549 : 357/357). Le login Worker live et le rollback/tombstone/rejeu/nettoyage de l’import synthétique restent à prouver; aucun lot Sheets ne doit être appliqué avant cela.
6. Continuer les domaines partiels de la matrice : évènements/stock, ventes/frais/clôtures, commandes/documents, recettes/cuvées/matières et référentiels. Établir ensuite un benchmark V2/V3 reproductible et une procédure de retour arrière.
7. Actualiser régulièrement ce journal, la matrice, le contrat API et la PR. La mise en production seule attend une validation humaine.



## Lot .48 — shell hors ligne du parcours évènement (8 décembre 2026)

- Code fonctionnel au checkpoint : `ccd3b70ce4920512f66db85cbc3779609b4d9405`; HEAD après documentation : `8852c8993e29ddaab55930ba1d35e23f18b3b263`.
- `docs/sw.js` précache désormais la page d’inscriptions et ses ressources IndexedDB, auth, API, synchronisation et PWA dans `lugdurum-cache-v3-events-v1`. Les réponses API restent réseau uniquement.
- Le bouton « Reprendre le cache hors ligne » réutilise le profil non secret de sept jours déjà conservé dans IndexedDB. Aucun JWT ni clé d’accès n’est stocké.
- La version PWA est passée à v22; le nettoyage à changement de version conserve désormais les caches clôture, clients, commandes, stock, production et évènements.
- `tests/e2e/v3-event-offline-shell.spec.cjs` vérifie le shell, la conservation des caches stock/production, puis la reprise du profil après reload hors ligne. Après correction d’une erreur de syntaxe initiale, le run `47961715729` passe : **33/33** tests ciblés, **321/321** tests navigateur complets, quota **1/1**, répétitions hors ligne/file **5/5 + 5/5**.
- Reprise : poursuivre les parcours V3 partiels de la matrice, avec priorité aux synchronisations/conflits et à la migration documentaire; établir ensuite le benchmark comparatif et le retour arrière. Production inchangée.


## Lot .49 — shells hors ligne vente rapide et frais (8 décembre 2026)

- Code fonctionnel au checkpoint : `5a51e1e4159caddc61a57a8b03d28c3c37cd2e49`; PWA v23.
- `docs/sw.js` précache désormais `vente-rapide-v3.html` et `frais.html` avec leurs styles, scripts de stockage IndexedDB, synchronisation, auth et API. Les routes Worker restent réseau uniquement.
- Les deux pages affichent le bouton de reprise du profil offline conservé dans IndexedDB; aucune clé ni aucun JWT n’y est stocké. Les caches V3 vente et frais sont conservés par le nettoyage de version PWA et purgés à l’activation quand une version antérieure est remplacée.
- Le test `tests/e2e/v3-sales-fees-offline-shell.spec.cjs` vérifie les ressources précachées et la reprise du profil après fermeture/reload sans réseau. Run `47963570695` : **39/39** E2E ciblés évènement-stock-vente-frais; suite complète **327/327**; quota **1/1** et répétitions offline/file **5/5 + 5/5**.
- Contrôles du même HEAD : migration V3 `47963570544`, vente rapide `47963570542`, simulation Apps Script `47963570570` verts. Smoke `47963570625` vert par saut conditionnel; ses logs confirment que les secrets d’auth synthétique sont absents. Aucun import réel, aucune mutation de production, Sheets ou Apps Script.
- Suite : poursuivre les domaines partiels de synchronisation, documents/référentiels et shells restants. Le rollback authentifié du lot d’import synthétique demeure non prouvé.


## Lot .50 — dashboard agrégé V3 hors ligne (8 décembre 2026)

- Code fonctionnel du lot : `4aafb1724bf270c94d351db18a923aabd644a18f`; run navigateur `47965639095` (#500) terminé avec succès.
- Après une lecture en ligne réussie, `dashboard-v3.js` stocke dans IndexedDB les agrégats et détails autorisés, indexés par utilisateur administrateur et année. La rétention locale est bornée aux cinq années consultées les plus récentes pour cet utilisateur; aucune ligne de ticket, clé d’accès ou JWT n’est caché.
- Le dashboard dispose désormais de son shell PWA, inclut le store IndexedDB et propose « Reprendre le cache hors ligne ». Hors réseau, il n’appelle pas le Worker et montre la date de dernière actualisation; si aucun snapshot n’existe, il indique qu’une connexion est nécessaire.
- Tests ajoutés : assertion de persistance sans secrets dans `tests/e2e/v3-dashboard-preview.spec.cjs`; parcours reload offline `tests/e2e/v3-dashboard-offline.spec.cjs`. Résultats : **42/42** E2E ciblés, **330/330** suite complète, quota **1/1**, répétitions offline/file **5/5 + 5/5**.
- Reprise : poursuivre les domaines partiels de synchronisation, documents/référentiels, comparaison fonctionnelle à V2, benchmark et retour arrière. Gates et production inchangés.


## Lot .51 — cache hors ligne de l’accueil V3 (8 décembre 2026, validé)

- HEAD fonctionnel validé : `5f90e8b06e53c9b0d88854aed91314c19890119f`; PR #78 reste ouverte, en brouillon et non fusionnée.
- L’accueil écrit désormais dans IndexedDB un instantané autorisé par utilisateur et journée, avec expiration après sept jours. Il utilise le résultat compact du cacheur commun s’il est disponible; sinon il conserve la projection Worker elle-même, bornée à 1 Mio. Le cache ne contient ni clé d’accès, ni JWT, ni secret.
- Le shell de l’accueil utilise le cache PWA `lugdurum-cache-v3-home-v2`; les appels Worker restent réseau uniquement. Hors ligne, le parcours vérifie le profil et la journée, relit l’instantané sans appeler le Worker et reste en lecture seule.
- Le Worker a renvoyé des projections bornées; aucune modification du Worker, de D1, de Pages, de Google Sheets ou d’Apps Script n’a été faite pour ce lot. Le cache fallback évite de perdre l’accueil lorsque le compacteur partagé refuse une réponse.
- Run navigateur final `47973002733` (#524), sur le SHA ci-dessus : évènement-stock-vente-frais **45/45**, quota WebKit **1/1**, répétition hors ligne **5/5**, reprise de file **5/5**, suite complète WebKit iPhone / Chromium Android / desktop **333/333**.
- Run fondations `47973002648` (#395) : **438/438 tests**, santé Worker HTTP 200, environnement `development`, API `.44`, schéma D1 `0008`, base prête. Contrôle vente rapide `47973002662` (#543) et vérification Apps Script `47973002754` (#501) réussis. Smoke `47973002606` (#278) réussit par saut conditionnel, faute des secrets GitHub nécessaires au login; il ne valide pas une authentification réelle.
- Mise à jour PWA : version `v26-v3-home-offline-snapshot`; le cache d’accueil est `v2`. Le run `47972714584` avait échoué uniquement sur trois assertions de test restées sur l’ancien nom de cache `v1`; le test a été corrigé avant le run final.
- Préproduction Cloudflare vérifiée en lecture seule sur le profil `lugdurum@gmail.com` : Worker `.44` à 100 %, D1 `0008`, 40 tables métier/système hors tables SQLite internes. Le lot synthétique d’import conserve son reçu et sa ligne, sans tombstone; aucun import réel et aucune mutation D1 n’ont été faits.
- Prochaine reprise : poursuivre les parties encore en V2, synchronisations et conflits, référentiels et parcours documents, puis mesurer la performance et préparer le retour arrière. Garder les gates fermés et ne pas tenter la migration source avant d’avoir prouvé le rollback authentifié du lot synthétique.

## Lots .52–.54 — référentiels des formulaires et reprise PWA (8 décembre 2026)

- Lot .52 (`1905e0b0d2d5b2ecbb2f1fb2415e6367e47cdc3c`) lit la feuille D1 `referentiel` pour les formulaires Clients et Commandes professionnelles. Les valeurs des sept colonnes sont normalisées en entités `referentiel` dans IndexedDB, avec dédoublonnage stable qui conserve l’ordre source; les sélecteurs utilisent ces valeurs et préservent les codes historiques inconnus.
- Lot .53 (`b7335375c449aae5bd2a2b0cc12093582274eba6`) corrige le nom API canonique : le frontend envoie et reçoit `referentiels`; le Worker mappe cette clé vers la table physique D1 `referentiel`. Le statut de paiement des activités de dépôt reste une liste métier locale (`a_regler`, `paye`, `attente`), distincte des trois statuts de paiement de commande historiques.
- Lot .54 (`12e204a003aeda58babbc90d92f4cd56044560b5`) ajoute la couverture hors ligne des sélecteurs et remplace le rechargement en ligne de contrôle par l’attente de prise en charge du service worker. Les écritures Clients/Commandes restent gated.
- Le code a réussi les tests spécifiques Clients et Commandes dans le run #528 (332 tests verts sur 333 avant l’échec isolé du shell PWA). Le run #529 a vérifié la correction et la couverture offline complète : **333/333** sur trois moteurs, plus **45/45** ciblés, quota **1/1** et répétitions offline/file **5/5 + 5/5**.
- Aucun déploiement Worker/Pages, import source, changement Sheets ou Apps Script, paiement ou écriture D1 n’a été effectué durant ces lots.

## Instructions de reprise après interruption

1. Vérifier le HEAD réel de la branche et le statut du run #529; ne pas reprendre depuis .51 ou .14.
2. Si #529 est vert, actualiser ses nombres exacts dans ce journal, la matrice, le contrat API et la description de PR #78.
3. Si #529 échoue, lire l’échec exact du dernier essai et corriger le test ou le code avant d’avancer.
4. Continuer les domaines partiels de la matrice sans ouvrir les gates métier; l’authentification réelle et le rollback synthétique via Worker restent à prouver. Prioriser l’arbitrage de conflit/révision des Clients et Commandes, puis les documents et la mesure de performance.
5. Ne pas appliquer les lots Sheets ni effacer les lignes du lot synthétique par D1 direct. Ne pas fusionner dans `main` ni toucher à la production.

## Lot .55 — arbitrage des conflits de révision Clients (8 décembre 2026, validé)

- Commit fonctionnel : `e6f3e6e2590eff8689ea787838a0e655ad8962ab`. PR #78 reste en brouillon.
- La page Clients traite `client_revision_conflict` comme un conflit terminal; aucun bouton « Réessayer » ne renvoie la même révision périmée. L’administrateur relit D1, compare les champs et choisit explicitement quelle version conserver.
- L’arbitrage est atomique dans IndexedDB. « Utiliser la version D1 » remplace la fiche locale (ou la retire si elle a été supprimée côté serveur) et clôt l’opération en état `resolved`. « Réappliquer ma version » conserve les changements locaux, adopte la révision distante et crée une nouvelle opération avec une clé d’idempotence différente; l’ancienne est archivée comme `superseded`.
- Les autres réponses HTTP 409 ne proposent aucun retry automatique. Les gates Worker restent fermés; aucun write D1, déploiement, changement Sheets ou Apps Script n’a été fait.
- Le shell Clients utilise `lugdurum-cache-v3-clients-v2` pour ne pas reprendre hors ligne une ancienne interface. Les tests métier/fondations passent **441/441** (#403). Le run navigateur #532 (`47983063265`) passe **339/339**; ciblés évènement-stock **45/45**, quota **1/1**, offline **5/5** et reprise de file **5/5** sur WebKit iPhone, Chromium Android et desktop.
- Vente rapide #551 (`47983063218`) et simulation Apps Script #509 (`47983063244`) vertes. Smoke #286 (`47983063305`) sauté faute de secrets de test; il ne prouve pas d’authentification live. Aucun import source n’a eu lieu.
- Suite : étendre l’arbitrage et les états explicites aux commandes/activités pro; poursuivre les domaines incomplets de la matrice en gardant tous les gates fermés.

## Lot .56 — conflits de révision Commandes professionnelles (8 décembre 2026, validé)

- Commit fonctionnel : `ccd756d4e6fe02489a7e6724203d11a7b4c1ac0d`. Les réponses HTTP 409 conservent uniquement une révision courante entière (`conflict_details.current_revision`) lorsqu’elle est présente; le corps Worker brut n’est pas stocké.
- Pour `pro_order_client_revision_conflict`, l’aperçu affiche désormais un état de conflit explicite, la révision D1 et l’absence de nouvelle tentative automatique. L’opération et la commande restent dans IndexedDB; aucun arbitrage ni write métier D1 n’est déclenché.
- Le shell Commandes passe à `lugdurum-cache-v3-pro-orders-v3`; les URL CSS/JS sont versionnées. Test unitaire/fondations **441/441**; navigateur #534 (`47985423802`) **342/342**, dont le conflit de révision exécuté sur WebKit iPhone, Chromium Android et desktop.
- Vente rapide #553 (`47985423863`) et simulation Apps Script #511 (`47985423789`) réussies. Smoke #288 (`47985423823`) sauté faute de secrets de connexion synthétique; il ne prouve pas d’authentification live.
- Suite : compléter l’arbitrage explicite sur les activités de dépôt pro puis poursuivre les domaines incomplets de la matrice. Les gates restent fermés.


## Lot .57/.57.1 — arbitrage du conflit client des commandes pro (8 décembre 2026)

- Commit fonctionnel initial : `e9869fabc49706b32b2e70af321b752e19567d17`; correction UI/E2E : `a3214259ecaaa82967d72626379150b3261bd236`.
- Sur `pro_order_client_revision_conflict`, l’administrateur peut relire la révision client complète dans D1, puis reprendre la commande explicitement. La reprise vérifie l’absence de changements locaux du client, met à jour son cache IndexedDB, archive l’ancienne opération en `superseded`, et crée atomiquement une nouvelle opération avec une clé d’idempotence et une révision attendue distinctes. Une seule tentative Worker est déclenchée après ce choix.
- Le shell pro passe à `lugdurum-cache-v3-pro-orders-v4`. E2E ajouté sur WebKit iPhone, Chromium Android et desktop. Le run #537 a réussi les parcours événement/stock **45/45**, quota WebKit **1/1**, scénarios offline/reprise de file **5/5 + 5/5**, et **344/345** tests de suite; l’unique échec était un timeout d’attente du contrôleur dans le test préexistant des portraits hors ligne sur WebKit. La relance ciblée du job est en cours.
- Fondations #408 : **443/443**; health Worker HTTP 200, `development`, API `.44`, D1 `0008`. Vente rapide #556 et Apps Script #514 réussis. Smoke #291 sauté car les secrets de connexion synthétique ne sont pas configurés; aucune authentification live n’est prouvée.
- Aucun write métier D1, déploiement, import source, paiement, modification Sheets, Apps Script ou production n’a eu lieu.
- Suite : arbitrage explicite équivalent sur les conflits des activités de dépôt pro; garder les gates fermés et ne pas relancer l’import tant que rollback/tombstone/nettoyage synthétiques n’ont pas été prouvés.


## Lot .58 — arbitrage des conflits de révision des dépôts pro (8 décembre 2026, CI en cours)

- Commit code : `5b0d0c15264f232b348b998763b1d301fe79427c`; PR #78 toujours ouverte, brouillon et non fusionnée.
- Le conflit `pro_order_client_revision_conflict` des activités/dépôts n’affiche plus le retry générique. L’administrateur en ligne peut relire toutes les pages client depuis D1, vérifier l’avancement de révision et l’absence de modifications locales pendantes, puis créer atomiquement une nouvelle opération `pro-order.activity` avec nouvelle clé d’idempotence. L’opération précédente est archivée comme `superseded`; les identifiants de commande, lignes et document sont préservés. Une unique tentative Worker suit le choix explicite.
- Le résolveur IndexedDB partagé accepte maintenant `pro-order.save` et `pro-order.activity`; un test unitaire vérifie la reprise atomique d’un dépôt sans duplication. L’E2E vérifie les deux POST, la relecture paginée D1, le nouvel identifiant, la révision attendue et l’absence de doublons. Shell pro : cache `lugdurum-cache-v3-pro-orders-v5`, JS/CSS versionnés.
- Fondations #410 (`47991053434`) réussies : **444/444** tests, génération déterministe du schéma, health HTTP 200 / `development` / Worker API `.44` / D1 `0008`. Vente rapide #558 et simulation Apps Script #516 réussies.
- Navigateur #539 (`47991053416`) en cours; le run .57 #537 avait réussi 344/345 au premier passage; la relance ciblée #537 a réussi **345/345** sur WebKit iPhone, Chromium Android et desktop, dont le test de portraits hors ligne.
- Smoke #293 réussi uniquement par saut faute de secrets d’auth synthétique. Aucun login live, write D1, déploiement, import, paiement, mutation Sheets, Apps Script ou production n’est démontré ou effectué.
- Reprise : attendre les deux résultats navigateur, corriger uniquement les échecs reproductibles, actualiser le checkpoint et continuer les domaines partiels, d’abord documents/facturation et administration des référentiels. Garder les gates fermés; rollback/tombstone/nettoyage du lot synthétique restent à prouver avant import source.


## Lot .58.1 — réactivation du bouton de reprise dépôt (8 décembre 2026)

- Le run #539 a confirmé **345/348**; les trois échecs identiques provenaient du bouton de résolution de conflit rendu pendant que le formulaire était occupé, puis resté désactivé après le retour du 409.
- Le `finally` du formulaire rend maintenant à nouveau la carte des opérations après la remise à zéro de `state.busy`. L’E2E vérifie le bouton activé et l’absence du retry générique sur un conflit de révision.
- Commit de correction : `8eb49db24f51628aaeff726ca790375c1888559b`. Run #542 : **347/348**; seul le test préexistant des portraits offline échoue sur Chromium Android lors d’une navigation service worker. Les E2E dépôt pro .58.1 passent. Foundation #413 : **444/444**; vente rapide #561 et Apps Script #519 réussis; smoke #296 sauté faute de secrets.
- Aucun changement D1, Worker, Sheets, Apps Script ou production.
- Reprise : relancer le test navigateur après le lot .59; si seul l’avatar offline échoue encore, relancer ce scénario/job de manière ciblée et garder le constat d’intermittence explicite.


## Lot .59/.60 — aperçu et détail des documents professionnels V3 (validation en cours)

- Code de l’aperçu .59 : `4abb139249f9ef103e48b602daeed7841d7abaf2`; correction des tests cache/devise : `9a9d36e8b6977ba1470c562931d40a1f57c13ef8`; détail .60 : `43fda3668fa58b786fa428a997e3a8ba43486520`.
- La page `factures-pro.html?backend=v3` est activée uniquement en prévisualisation locale sur localhost/127.0.0.1. L’administrateur lit les tables `clients`, `commandesPro`, `documents`, `commandesLignes` et `catalogue` via GET paginé; le vendeur est refusé avant tout GET métier.
- Les données sont mises en cache dans les object stores IndexedDB correspondants avec `preservePending`. Hors ligne, la page relit le cache existant; le détail inline conserve le JWT en mémoire.
- Aucun document n’est créé, facturé ou envoyé; aucun prestataire ni POST métier n’est appelé. Les liens PDF existants sont limités aux URL HTTPS.
- .60 restitue les informations présentes en V2 : échéance avec repli sur la date de livraison prévue, mode de paiement, prestataire et référence, HT/TVA/TTC, SKU, libellés produit, aliases historiques de quantités/prix, TVA par ligne et identifiants techniques dans un panneau repliable.
- Run #549 : **357/357**. Le test préchauffe le cache sur une page distincte, se connecte depuis une nouvelle page contrôlée, puis remplace le Worker synthétique uniquement dans `window.fetch`; le shell PWA et la reprise réellement hors ligne restent testés.
- Le shell PWA pro v6 contient la page factures; version générale PWA v27. Aucun changement Worker, D1, Sheets, Apps Script ou Pages de production. L’hébergement V3 préproduction n’existe pas encore dans Cloudflare Lugdurum.

## Lot .60.1 — test du shell documents hors ligne validé (8 décembre 2026)

- HEAD de test/documentation : `481cad5518dd8219664b32208f1094e90cefc21d`; PR #78 reste ouverte et en brouillon.
- Le run navigateur #549 (`48004663673`) passe **357/357**, dont les documents pro sous WebKit iPhone, Chromium mobile et desktop. Contrôles ciblés : évènement-stock **45/45**, quota WebKit **1/1**, scénarios offline **5/5**, reprise de file **5/5**.
- Le mock Worker du test est limité à `window.fetch`; la préchauffe, l’auth de test, le service worker réel et le rechargement hors ligne restent couverts.
- Aucun changement Worker, D1, Sheets, Apps Script, Pages ou site de production n’a été fait pour ce run. Le projet Pages préproduction est toujours sans déploiement.
- Reprise immédiate : autoriser le hostname exact de préproduction dans les pages V3 et le Worker de développement, préserver `AUTH_SECRET`, publier le shell statique par Direct Upload avec les routes V2 remplacées par une page neutre, puis vérifier l’alias et l’isolation avant tout accès métier.
