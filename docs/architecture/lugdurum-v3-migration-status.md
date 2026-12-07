# État de la migration Lugdurum V3 — 7 décembre 2026

## Reprise autonome — checkpoint courant

PR #78 reste ouverte, en brouillon et non fusionnée. Branche `work/lugdurum-v3-indexeddb-d1`; code candidat courant `bb026a3dcc7b3d1ffffb9ceab03327d3de756b15` (les derniers commits sont uniquement de documentation). Aucun changement de `main`.

### État vérifié

- Connexion Cloudflare explicitement sélectionnée : compte `lugdurum@gmail.com`, ID `e2d01eb15dd9753c10ea381c46421cb6`. Worker `lugdurum-api-v3-dev`, déploiement `08768c55-f70e-4a38-ab0b-03fcff6e5809`, version #35 `2112b61e-e94d-4f31-ab2f-49daad599012`, 100 % du trafic; version API .37. Le health CI antérieur renvoie HTTP 200 / `environment=development`.
- Bindings relus : secret `AUTH_SECRET`, `CORS_ORIGINS` limité à localhost, D1 `lugdurum-v3-dev`, `ENVIRONMENT=development`. Aucun gate vente, client, commande pro, production ou paiement n'est lié.
- D1 `lugdurum-v3-dev` (`9d65d0be-1e1b-440a-8c37-fa927956800a`) : 38 tables applicatives, migrations 0001–0005. Requêtes SELECT actuelles : zéro ligne dans les neuf tables recettes/cuvées/ingrédients/matières; `rows_written=0`, `changed_db=false`. Aucun import ou écrit métier fait pendant cette reprise.
- Le code Worker de branche .37 expose les routes de synchronisation stock et production. L'endpoint production .45a/.46b est allowlisté, transactionnel, idempotent et protégé par `PRODUCTION_WRITE_ENABLED`; le binding est absent. Les aperçus production .46a n'appellent pas de POST de production. Les tests Worker/SQLite .46b (412/412 notés dans la matrice antérieure) utilisent des données synthétiques.
- Le préflight d'import .47 est un outil dry-run : validation d'en-têtes/colonnes/identifiants, rapports, relations inter-tables, conflits, et lots bornés; il produit des requêtes SQL de précontrôle/vérification. L'application de lots et la réconciliation post-import complète ne sont pas encore terminées. Aucun import des données d'exploitation n'a été lancé.
- Suites stock : `47898694751` a échoué sur report/réapprovisionnement et shell offline. Le correctif .7ff cible uniquement les journées nouvelles en mode report et la journée de contexte en mode réapprovisionnement; le test met le service worker en `allow` uniquement pour le cas offline. Run navigateur `47899751487` sur le candidat de test .a9db et migration `47899733340` sur .7ff étaient en attente au dernier contrôle.
- Les runs .bb `47900033729` (migration), `47900030859` (Apps Script) et `47900034478` (smoke) ont terminé `startup_failure` sans job créé. Ce sont des échecs de démarrage GitHub Actions, pas des résultats de test. La tentative de relance du run migration a été refusée par GitHub (403 : workflow run cannot be retried). Le run vente rapide .bb `47899898733` était en attente.
- Six scénarios de préparation stock couvrent création multi-évènements, report sans mouvement, sélection de journée pour réapprovisionnement, dédoublonnage SKU, refus vendeur avant lecture et reprise hors ligne.

### Prochaine reprise technique

1. Relever `47899751487`, `47899733340` et `47899898733`; corriger les défauts confirmés, puis vérifier la version de test sur le HEAD réel. Ne pas considérer `startup_failure` comme une validation.
2. Terminer la chaîne d'import/préflight .47 : export source en lecture seule, rapport complet, conflits/références, application idempotente par petits lots en D1 de développement, vérification des nombres/empreintes et rollback documenté. Éviter l'import tant que le rapport n'est pas sans conflit.
3. Vérifier la synchronisation synthétique production .46b avec gate fermé, puis compléter l'interface offline et les conflits sans activer de gate métier. Garder les données de test isolées et aucune écriture de paiement.
4. Continuer les lignes partielles de la matrice : évènements/journées, vente/frais/clôture, catalogue/référentiels, documents, compatibilité IDB des navigateurs, benchmarks reproductibles et retour arrière.
5. Après chaque jalon, actualiser ce journal, la matrice, le contrat API et la description de PR #78. Une reprise commence par le HEAD réel, l'état PR, Actions et le compte Cloudflare Lugdurum.
### Contraintes permanentes

- Ne pas fusionner dans `main`, publier GitHub Pages ou modifier la production.
- Ne pas modifier Google Sheets ni redéployer Apps Script.
- Aucun paiement réel, aucune dépense, aucun gate métier/paiement/production ouvert.
- Utiliser uniquement Cloudflare Lugdurum (`lugdurum@gmail.com`), Worker `lugdurum-api-v3-dev`, D1 `lugdurum-v3-dev`; jamais le compte Cloudflare MSF.
- Utiliser des fixtures/SQLite isolées pour les essais de bundles; ne pas écrire de données métier dans la D1 de préproduction.
- Continuer sans validation intermédiaire. Seule la mise en production attend la validation humaine.

## Jalons précédents

## Lot .46a — interfaces, créations locales et shell hors ligne

Quatre pages V3 opt-in localhost : dashboard production, recettes/versionnage par litre, cuvées/coûts, matières/lots. Lecture Worker paginée, cache IndexedDB, accès admin vérifié avant lecture, aucun fallback Apps Script. Les bundles de recette, cuvée et lot restent atomiques dans IndexedDB; aucun POST d’écriture n’est envoyé. Le service worker précache uniquement les shells statiques et ne met pas les données métier en cache HTTP.

## Reprise exacte

1. Lire les workflows du SHA `93f793d`; corriger les éventuels échecs de fixture avant toute conclusion. Vérifier les quatre parcours sur les trois navigateurs.
2. Une fois E2E verts, ajouter les cas manquants aux tests isolés SQLite Worker pour les bundles cuvée/matières et conflits de révision, sans écrire de données métier dans D1 de préproduction.
3. Continuer les domaines incomplets de la matrice : journées/évènements/missions de stock, sync/conflits, documents, import/réconciliation, performance et rollback.
4. Actualiser le journal, la matrice et le contrat API avec preuves exactes; maintenir PR #78 brouillon.

## Contraintes permanentes

- Pas de fusion dans `main`, publication GitHub Pages ni modification de production.
- Ne pas modifier Google Sheets ni redéployer Apps Script.
- Aucun paiement réel, aucune dépense, aucun gate de vente/métier/paiement/production ouvert.
- Utiliser Cloudflare Lugdurum (`lugdurum@gmail.com`), Worker `lugdurum-api-v3-dev`, D1 `lugdurum-v3-dev`; jamais le compte Cloudflare MSF.
- Pas de validation intermédiaire; seule la mise en production nécessite la validation humaine.
- Poursuivre jusqu'à une V3 complète, testée, documentée, disponible en préproduction et sans coût mensuel.

## Lots .36 à .40 validés — migration encore incomplète (7 décembre 2026)

- **.36 — résumé annuel** et **.37 — agrégats détaillés** sont terminés; dashboard admin en aperçu localhost, sans écriture métier locale en `localStorage`.
- **.38 — clôture locale** : aperçu connecté en lecture au Worker, calcul de caisse/stock partagé et compatibilité des tickets historiques; sauvegarde groupée atomique dans IndexedDB; aucune requête POST. CI code `cd4d0db0c9796201fbcc4d076ceb5ea4bfd884dd` : 373/373 V3 et 225/225 navigateur.
- **.39 — cache de clôture scoped** : le cache IndexedDB est lié à l’utilisateur, la journée et la mission de stock; la valeur vérifie ces trois identifiants avant relecture. Rétention limitée à 20 entrées de sept jours, sauf clôture en attente. Après authentification en mémoire, une erreur réseau/serveur temporaire peut utiliser le cache; 401/403 et contexte invalide restent des erreurs. Les opérations locales pertinentes en attente bloquent la clôture.
- E2E .39 : run navigateur `47794850095`, **228/228 réussis** sur WebKit iPhone, Chromium Android et desktop. Les deux tests de clôture V3 passent sur les trois profils : calcul local et absence de POST, puis relecture du cache hors réseau, isolation entre utilisateurs et blocage/reprise après opération synthétique en attente. Le premier essai du nouveau cas avait utilisé une mauvaise API de fixture IndexedDB; le test a été corrigé avec `enqueueOperation` et `updateOperation`, sans changement du comportement applicatif.
- CI de fondations sur le même code : run `47794849949`, **373/373 tests**, génération de schéma déterministe et health HTTP 200 : environnement `development`, API `.30`, D1 `0005` prête. Vente rapide `47794850196` et simulation Apps Script sans écriture `47794850267` réussies.
- Le smoke lecture seule `47794850069` est vert, mais ses logs indiquent explicitement que le script d'authentification a été ignoré, car les secrets de connexion synthétique ne sont pas configurés. Ce run ne prouve donc pas un login réel en préproduction.
- Le test .39 relit le cache hors ligne dans la session déjà authentifiée. Le jeton reste en mémoire : accès après rechargement/expiration hors ligne toujours non résolu. Ne pas présenter la V3 comme offrant encore un offline complet.
- La clôture est toujours locale et non confirmée dans D1. Aucun POST métier, changement D1, déploiement Worker ou paiement n’a été réalisé en .39. Les gates d’écriture restent fermés. Ne pas contourner le rejet automatique antérieur de l’ouverture de `SALES_WRITE_ENABLED`.
- **Prochain jalon** : résoudre le mode hors ligne après rechargement sans stocker une clé secrète côté client; puis poursuivre les modules non migrés de la matrice (clients/commandes/documents, recettes/cuvées/matières), synchronisation synthétique à gates fermés côté préproduction, import/réconciliation, installation PWA, benchmark et retour arrière. Sauvegarder l’avancement après chaque lot. La V3 n’est pas complète.

## Reprise autonome — lot .40 validé

- Objectif atteint : reprendre localement la page Clôture après rechargement pendant une perte réseau, sans enregistrer une clé d’accès ni un JWT. Après un login réussi, IndexedDB conserve uniquement `user_id`, nom, rôle et date pendant sept jours; la déconnexion efface le profil local.
- Cette reprise est disponible uniquement dans le module local Clôture quand le navigateur signale hors ligne. L’API relit directement l’instantané IndexedDB scoped à l’utilisateur/journée/stock, n’appelle pas le Worker, et les nouvelles clôtures restent dans la file locale. Une connexion en ligne demeure nécessaire pour toute synchronisation; la synchronisation V3 des clôtures reste désactivée.
- Validation finale sur le commit `8145f5810f2a2b53707699ffdfa466167d9f2eb9` : V3 run `47800091399`, **374/374 tests**; navigateur run `47800091395`, **231/231** sur WebKit iPhone, Chromium Android et desktop. Le nouvel E2E authentifie en ligne, remplit le cache, recharge en mode hors ligne, reprend la clôture, confirme l’absence de requête Worker après reconnexion locale et garde la clôture en attente. L’unique POST observé est le login initial en ligne.
- Vérifications connexes : vente rapide run `47800091428` et Apps Script simulé run `47800091403` réussis. Smoke lecture seule `47800091389` marqué vert mais son script d’authentification a été ignoré faute de secrets synthétiques configurés; aucun login réel en préproduction n’est prouvé.
- Health vérifiée dans le CI : HTTP 200, `environment=development`, Worker .30, schéma D1 0005 prêt. Vérification Cloudflare en lecture seule sur le profil `lugdurum@gmail.com` : Worker `lugdurum-api-v3-dev`, base `lugdurum-v3-dev`, 38 tables applicatives, version de schéma 0005. La requête SQL de comptage a `rows_written=0` et `changed_db=false`.
- Aucun déploiement Worker, changement D1, écriture métier, POST de clôture, paiement, modification de Sheets ou Apps Script en .40. Les gates d’écriture restent fermés.
- Limite restante : `sw.js` ne met actuellement pas les fichiers statiques en cache et `cloture-v3.html` n’enregistre pas lui-même le service worker. L’E2E a fourni les assets depuis le serveur local; il ne prouve pas encore l’ouverture réelle de la PWA sans réseau.
- **Prochain jalon .41** : ajouter un cache versionné du shell V3 nécessaire, avec stratégie réseau puis cache hors ligne et conservation du dernier shell valide pendant une mise à jour; vérifier un lancement/reload PWA réellement offline et éviter toute régression des pages V2. Puis étendre aux autres modules V3 et poursuivre clients/commandes/documents, recettes/cuvées/matières, import/réconciliation, benchmarks et retour arrière.

## État historique au lot .34 — supersédé par la reprise en tête

- **Lot .34 — paiement mixte avec part SumUp** : implémenté et testé. La tentative MIXTE conserve et valide les parts espèces/chèque/CB en centimes. Après un refus SumUp vérifié, l’interface demande de confirmer le remboursement des espèces/chèques déjà encaissés; IndexedDB enregistre de façon atomique le journal d’annulation et l’opération idempotente. Le Worker ajoute un audit append-only, sans créer de vente, de ligne ou de mouvement de stock.
- Les tests utilisent des retours synthétiques; aucun terminal, SumUp réel, paiement ni remboursement bancaire n’a été appelé.
- **CI terminée sur le code candidat `3651804571663f11e640980aed2b9a21b3a27df8` et le workflow santé `e445ef2db3e4f5d2fe2b8965377e1fd718b02aae`** : V3 `47771942730` (371/371 tests et health), navigateur `47771942745` (216/216 WebKit iPhone, Chromium Android et desktop), vente rapide `47771942731`, Apps Script simulé `47771942750`; tous réussis. Le workflow santé vérifie dynamiquement la dernière migration SQL.
- **D1 de préproduction** : migration 0005 appliquée après précontrôles : schéma 0004, aucune tentative SumUp, table d’annulation absente et fixture synthétique présente. État relu après migration : schéma 0005, 38 tables applicatives, table `sumup_payment_cancellations` présente, 0 tentative, 0 annulation; `TEST_TX_20261205_001` reste intacte. Les écritures du changement concernaient seulement DDL et version de migration; la dernière lecture de contrôle a `rows_written=0`.
- **Worker de préproduction** : `lugdurum-api-v3-dev` .26 déployé à 100 % le 7 décembre, déploiement `5b2ef32a-d798-43e6-8ab5-71888a607954`, version `15099233-30fc-4b52-a277-8db0c8dbfe8c`. CI confirme health HTTP 200, `environment=development`, API .26, schéma 0005 et D1 prête.
- La relecture Cloudflare confirme les seuls bindings `AUTH_SECRET`, `CORS_ORIGINS`, `DB` et `ENVIRONMENT=development`. Aucun flag de vente/métier/paiement ni secret SumUp n’est présent; la route d’annulation demeure verrouillée.
- La matrice suivie durablement dans [`lugdurum-v3-coverage-matrix.md`](lugdurum-v3-coverage-matrix.md) indique explicitement que V3 n’est pas complète. Les écrans déjà marqués validés restent en aperçu local; les écritures réelles de vente n’ont pas encore été prouvées de bout en bout dans D1.
- **Prochain jalon** : poursuivre une validation contrôlée de `POST /api/v3/sync/sales` avec des identifiants `TEST_` uniquement, vérifier le rejeu idempotent, relire puis nettoyer/compresser les seuls enregistrements de test et refermer immédiatement le gate `SALES_WRITE_ENABLED`. Préserver les fixtures actuelles et le stock de production. La clé vendeur doit venir d’un secret injecté dans un runner; ne jamais l’écrire dans la branche, un commentaire ou les logs. Contexte synthétique relu : `TEST_USER_JEROME`, `TEST_EVENT_20261205`, `TEST_STOCK_20261205`, journées `TEST_DAY_20261205` / `TEST_DAY_PREPROD_20261206_01`, SKU `TEST_SKU_OC_50`. Le gate reste absent tant que le runner contrôlé n’est pas en place.
- Ensuite : clôtures/journées et reports, statistiques, commandes/facturation, recettes/matières, diagnostic/PWA, import/réconciliation, mesures comparatives de performance et retour arrière. Actualiser cette matrice et le journal à chaque lot. Ne pas attendre la fin d’une session pour checkpoint.

## Reprise autonome — lot .34 (validé et déployé en préproduction)

- Migration 0005 et Worker .26 sont en place sur les ressources de développement dédiées. Le contrôle de santé dynamique évite de figer le schéma attendu à 0004.
- 371/371 tests V3 et 216/216 tests navigateur passent; les workflows vente rapide et Apps Script simulé passent. Aucun write métier ou paiement n’a été effectué durant ce lot.
- D1 a 38 tables applicatives, 0 tentative SumUp et 0 annulation. Le Worker est à 100 %, ses bindings restent inchangés et tous les gates d’écriture sont absents.
- La prochaine reprise doit commencer par relire le head/état PR et la CI, puis poursuivre la matrice; ne pas refaire les contrôles verts ci-dessus sans changement ou indice de régression.

## Reprise autonome — lots .29 et .30 (validés)

- `.29` ajoute l'édition du tarif unitaire sur les SKU 20 cL du panier. Le prix initial suit les constantes V2 (15 €; 16 € pour PE) et l'ajustement est validé en centimes, sans changer les tarifs 50 cL. Le `offre_id` reste vide pour ce prix manuel afin de ne pas rattacher le tarif aux offres bouteille D1.
- Le test Playwright utilise une offre bouteille 20 cL à 19,50 € en fixture mais vérifie l'affichage du tarif V2 à 15 €, une saisie à 17,50 € et le total ajusté. Les quatre workflows .29 réussissent sur le HEAD indiqué au début du document; navigateur 204/204.
- `.30` ajoute un composeur de coffrets 3×20 et 6×20 cL à partir des produits marqués `composable_coffret` et des offres `coffret` actives D1. Le supplément par parfum est calculé par bouteille.
- À la sauvegarde locale, le détail du ticket garde la composition du coffret; chaque bouteille composante devient une ligne de vente et un mouvement avec son propre SKU. La répartition du prix de base conserve les centimes restants et le total des lignes égale le total encaissé.
- Le test Playwright couvre une offre synthétique de 39 € et trois suppléments PE de 1,50 €, soit 43,50 €, puis vérifie trois lignes et trois mouvements à 14,50 € chacun. La CI du commit `d495f1017e1aae84f043b1c861bc0bdf503d939c` passe : V3 367/367, vente rapide 50/50, Apps Script simulé 87/87 et navigateur 207/207 (runs listés en tête). Ces écritures sont uniquement dans IndexedDB du navigateur de test; aucun write D1 ou paiement n'est lancé.
- Les changements `.30` sont frontend-only; Worker .25, D1 `0004`, flags fermés et production restent inchangés. Santé préproduction relue par CI : HTTP 200, schema `0004`, `ready`. Aucune écriture D1 et aucun paiement n'ont été effectués.
## Reprise autonome — lot .31 (validé)

- La vente rapide V3 permet de transformer une bouteille 20 cL payante déjà présente dans le panier en cadeau : sa quantité payante baisse d'une unité, une ligne à 0 € est conservée et un mouvement de sortie garde le SKU.
- Une remise globale en euros est maintenant saisissable au centime. Le ticket conserve le sous-total catalogue brut, le montant encaissé net, `remise_totale` et `motif_remise`; les moyens de paiement se répartissent sur le net. Une remise égale ou supérieure au sous-total bloque l'enregistrement.
- Test Playwright ajouté : deux bouteilles 20 cL puis une offerte, une 50 cL et une remise de 2,99 €. Il contrôle le brut 47,99 €, le net 45 €, la ligne cadeau à 0 € et trois mouvements par SKU dans IndexedDB.
- Le premier navigateur sur `089de56bd28e2d1d4bebc4c6119c51e9e323c6c1` a produit 209 réussites et un échec WebKit dans un scénario préexistant. Le statut « écritures verrouillées » était affiché avant la fin de `syncingSales`; le bouton restait donc intentionnellement désactivé. Le test attend maintenant explicitement `toBeEnabled()` avant le clic.
- CI finale sur `2b23ed31fa079e698ba4e51b129f830a3db7189d` : V3 367/367 + santé préproduction 200 (run `47755790484`), vente rapide 50/50 (`47755790449`), Apps Script simulé 87/87 (`47755790466`), navigateur 210/210 sur WebKit iPhone, Chromium Android et desktop (`47755790486`).
- Aucun changement Worker/D1 n'a été nécessaire : `/sync/sales` vérifie déjà `lineCatalogCents - discountCents = paidTotalCents`. Les tests utilisent IndexedDB en navigateur et un Worker simulé; aucun write D1 ni paiement réel. Le Worker `.25`, D1 `0004` et production restent inchangés.
## Instructions permanentes de mission

- Terminer la migration complète V2 → V3 vers IndexedDB, Worker et D1, sans perte fonctionnelle, avec un coût mensuel de 0 €.
- Toute modification reste sur `work/lugdurum-v3-indexeddb-d1` et dans la PR brouillon #78. Ne jamais fusionner dans `main`, publier la PWA de production, modifier Apps Script ou Google Sheets, effectuer de paiement réel, activer une option payante ni utiliser le compte Cloudflare MSF.
- Pour tout accès Cloudflare, sélectionner explicitement la connexion « Lugdurum » (`lugdurum@gmail.com`, compte `e2d01eb15dd9753c10ea381c46421cb6`). Le navigateur cloud n'est pas un prérequis. Déployer seulement sur `lugdurum-api-v3-dev` et D1 `lugdurum-v3-dev`.
- Garder les routes d'écriture métier verrouillées par défaut. Toute activation ponctuelle en préproduction doit rester limitée aux données synthétiques, être testée puis retirée immédiatement; aucun paiement réel n'est permis. Aucun secret, jeton ou identifiant d'authentification ne va dans le frontend ou Git.
- Ne pas relancer des validations acquises sans changement de code ou raison technique. Mettre à jour ce journal et le contrat/matrice concernés dans le même lot de travail avant de s'arrêter, afin qu'une session suivante reprenne sans clarification.
- La seule validation humaine conservée est la mise en production.

## Références et isolation

- Dépôt : `Keryas777/lugdurum`.
- Base actuelle de la PR : `9a006f95ea1820f4b5811ae0e97d9d7e349d4d3e` (PR #85, total quotidien de l'objectif Noël, après #84).
- Branche de travail : `work/lugdurum-v3-indexeddb-d1`.
- PR principale : [#78 — brouillon](https://github.com/Keryas777/lugdurum/pull/78).
- Dernier HEAD de code validé : `.32`, `7cd73a7eba1b72b113d25a87c2e12107f94cb68d`. Le lot `.33` est implémenté et ses contrôles CI sont en cours; les lots `.19` à `.33` restent dans la PR brouillon #78, non fusionnée. La constante de santé annonce `.25`.
- Jalons précédents conservés : préparation du stock `.14` (`254c582…`) et synchronisation atomique du plan d'évènement `.15` (`f416b8d…`).
- Production : aucune modification des pages, Apps Script, Google Sheets, SumUp ou PWA par ce chantier.
- Workflows examinés : les workflows PR sont des validations ; les deux workflows Apps Script de déploiement sont déclenchés manuellement (`workflow_dispatch`). La branche V3 ne déclenche pas ces déploiements.

## Compte Cloudflare et ressources

- Profil sélectionné : `lugdurum@gmail.com` — connexion « Lugdurum ».
- Compte vérifié par lecture : `e2d01eb15dd9753c10ea381c46421cb6`, affiché comme `Lugdurum@gmail.com's Account`.
- Workers et bases D1 présents avant le chantier : aucun.
- Base D1 `lugdurum-v3-dev` : créée le 5 décembre 2026, UUID `9d65d0be-1e1b-440a-8c37-fa927956800a`, région UE, réplication désactivée. État relu le 7 décembre : migrations `0001` à `0004`, 37 tables applicatives plus `_cf_KV` interne. `0004` ajoute la table `sumup_payment_attempts` et `consumed_operation_id`; aucune tentative SumUp n’a été créée. Fixtures synthétiques présentes; aucune donnée métier de production n’a été importée. La base contient aussi le frais synthétique de 0 € annulé et une vente de fixture espèces `TEST_TX_20261205_001`, sans référence SumUp.
- Sous-domaine Workers de développement : `lugdurum-v3-test.workers.dev` (créé car le compte n'en avait pas).
- Worker `lugdurum-api-v3-dev` : dernier déploiement relu à 100 % : `aaab40d0-dfbd-4946-b11e-0d01bf22b769`, version Cloudflare 24 `d98f7ba6-92d9-4958-8d7e-0423e3be36c9`, lot .27. La santé live du runner GitHub répond HTTP `200`, `api_version=lugdurum-api-v3-dev.25`, `environment=development`, `schema_version=0004`, `database=ready` (run 47749802241). Configuration relue sans valeur de secret : bindings `AUTH_SECRET`, `CORS_ORIGINS`, `DB`, `ENVIRONMENT`; aucun flag métier/vente ni binding SumUp. Aucun déploiement Worker n'a été fait pour les lots frontend .28 à .33.
- Le Worker `.25` conserve `POST /api/v3/auth/login` : clé opérateur aléatoire de 256 bits, seul le hash SHA-256 est stocké, JWT signé côté serveur limité à une heure, sans inscription publique. Un credential synthétique limité dans le temps est provisionné pour `TEST_USER_JEROME`; sa clé brute n’est ni dans Git ni dans les journaux du projet. Les routes de tentative et de vérification SumUp sont présentes mais leurs drapeaux et secrets sont absents; aucune vérification externe n’est lancée.
- Les aperçus locaux Inscriptions et Frais utilisent `LugdurumV3Auth` : champ de clé vidé après l'essai, JWT conservé uniquement en mémoire, expiration automatique, sans cookie ni cache. La configuration est limitée à localhost/127.0.0.1, au paramètre `?backend=v3` et au Worker de développement. Les identifiants sont provisionnés hors bande; aucun secret ni jeton n'est intégré au frontend.
- Cloudflare Access n'est pas activé sur le compte Lugdurum. Aucune activation ni option payante n'a été tentée. La méthode retenue pour le développement V3 est l'authentification Worker par clé provisionnée hors bande.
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
7. Le choix du vendeur dans `docs/lugdurum-users.js` est une préférence locale. Le serveur V2 ne reçoit pas une preuve d'identité forte. La V3 dispose maintenant d'un login opérateur par clé aléatoire hashée, mais aucun identifiant n'est provisionné ou distribué; aucun secret, jeton ou clé vendeur ne sera placé dans le frontend.

## Matrice de transposition

| Fonction | V2 : pages / données / opérations | Hors ligne et protections existantes | V3 | Statut |
|---|---|---|---|---|
| Accueil, profil et contexte | `index.html`, `home.js`, `lugdurum-users.js`, `getHomeData`, `getCoreData` | caches localStorage, préférence vendeur et journée, contexte local | Projection Worker V3 opt-in; contexte authentifié par JWT; index historique remplacé par IndexedDB | `.20` aperçu local en lecture seule de l'accueil et de l'objectif; sélection de journée relue au Worker; aucune lecture/écriture de cache localStorage ni reprise de file V2 dans ce mode. V2 reste le défaut; mode hors ligne et actions restent à migrer |
| Inscriptions évènements | `inscriptions-evenements.*`, `saveInscriptionEventBundle`, `cancelInscriptionEvenement` | file d'écritures V2 et alias d'onglets | façade et écriture atomique `event-plan.save`, lecture paginée avec révisions admin, cache IndexedDB et seed depuis localStorage | Aperçu localhost `.18` avec session en mémoire; authentification et origine préproduction configurées; lecture `event-plan` live et écriture V3 restent à valider; aucun basculement par défaut |
| Évènements et journées | `missions.*`, `saisie-ancienne-journee.*`, `journees-cloturees.*`, `saveJournee` | reprises d'historiques, statuts et contexte journée | mêmes transitions et liens mission/journée | Création d'un plan lié `.15/.16`; édition générale, saisie historique, clôture/réouverture et pages associées restent à migrer |
| Missions et préparation stock | `missions.*`, `preparation-stock.*`, `saveMissionStockBundle`, `saveStockPreparation` | file locale ; stock partagé et reports | `stock-preparation.save` atomique dans IndexedDB et batch D1 avec révisions, affectations et idempotence | Lot `.14` validé et repris par le Worker .25 : écriture atomique V3 et idempotence disponibles; pages V2, création/lecture de mission et sélection stock restent à migrer |
| Vente rapide | vente-rapide.*, getVenteRapideData, saveVenteRapideBundle, saveTransaction | panier, queue, protections quota et idempotence V2 | IndexedDB pour lecture/cache/file durable; Worker contrôle atomiquement les ventes; disponibilité agrégée par SKU sans historique brut | .25 vente atomique locale; .26 sync opt-in; .27 aperçu stock; .28 CB externe/MIXTE local; .29 prix manuel 20 cL; .30 coffrets; .31 cadeaux et remise; .32 attributs d'offre V2/suppléments; .33 tentative SumUp et vérification Worker simulée avant vente locale; .34 candidat : paiement mixte SumUp partiel, refus, restitution confirmée et journal sans ticket/mouvement. V2 reste le défaut; aucune vente synchronisée D1 réelle.
| SumUp et paiements mixtes | vente-rapide.js, lugdurum-payment.js, getSumupPaymentStatus, vérification Apps Script | tentative persistée, retour non autoritaire, reprise et rapprochement | état de paiement séparé de la vente locale et idempotence serveur | Lots .23/.28/.33 : consommation atomique, CB externe/MIXTE local, tentative SumUp et vérification Worker simulée avant vente. Lot .34 candidat : part espèces/chèque restituée seulement après refus terminal vérifié; confirmation explicite, journal IndexedDB durable, queue idempotente et table d’audit D1; aucun ticket ou mouvement créé. CI à lancer; route dev fermée par défaut, aucun paiement réel. Benchmark performance à faire
| Frais et clôtures | `frais.*`, `cloture.*`, `getClotureData`, `saveFrais`, `saveCloture` | queue, snapshots et rapports de clôture | opérations de frais et clôture idempotentes avec révisions ; lot de clôture comprend mouvements, journée et mission | `.19` branche Frais en aperçu localhost : lecture Worker + cache IDB, opérations locales atomiques et file `fee.upsert`, sans fallback Sheets. Préproduction réelle : lecture 200, création/réexécution idempotente/annulation testées sur un frais synthétique de 0 €; flag métier retiré ensuite. Clôture encore V2 |
| Objectifs collectifs | `dashboard.*`, `getCollectiveGoal`, `getCollectiveGoalSellerDetails` | caches et filtre d'accès | configuration D1 dynamique, agrégations SQL en centimes et détail vendeur compact | `.20` panneau d'accueil et détail reliés au Worker dans l'aperçu local authentifié; pas de cache V2 lu/écrit en mode aperçu. Autres écrans dashboard et mode hors ligne à migrer |
| Dashboard, revenus et statistiques | `dashboard.*`, `revenus.*`, `stats-annee.*`, `stats-evenements.*`, `stats-produits.*` | caches reconstructibles | agrégations SQL et pagination historique | À migrer |
| Catalogue et offres | `catalogue.*`, `getCatalogue`, `getOffresVente`, `getCoreData` | cache reconstructible ; références SKU existantes | `GET /api/v3/core-data` borné et paginé, clés V2 conservées, conversions numériques/booléennes | En cours — Worker et transport de lecture opt-in testés ; aucune page n'est basculée |
| Clients, commandes et facturation | `facturation.*`, `facturation-pro.*`, `factures-pro.*`, `facture-detail.*`, `reapprovisionnement-facture.*`, `lugdurum-facturation-client.js` | données locales et écritures en attente | tables dédiées, documents et statuts préservés | À migrer |
| Recettes, production et matières | `recettes-dashboard.*`, `recettes-historique.*`, `recettes-production.*`, `matieres-premieres.*`, `getRecettesData` | caches locaux | tables relationnelles et précision des coûts | À migrer |
| Diagnostic et PWA | `diagnostic-sync.*`, `pwa.js`, `sw.js` | diagnostic file V2 ; service worker statique sans cache métier | diagnostics IDB/D1, origine et SW V3 distincts | À migrer |

## Jalons

| Jalon | État | Preuve / suite |
|---|---|---|
| Vérifier le `main` réel et l'isolation CI | Terminé pour le snapshot intégré | Base PR `2b0011f…`; workflows de validation et de déploiement Apps Script relus |
| Vérifier l'identité Cloudflare Lugdurum et l'absence de ressources existantes | Terminé | profil, compte, D1 et Workers lus en GET |
| Inventorier les onglets et en-têtes réels du classeur | Terminé (lecture seule) | 27 onglets, colonnes et anomalies agrégées consignés |
| Ouvrir la PR de suivi | Terminé | PR brouillon #78, branche dédiée ; aucun déploiement de production associé |
| Créer D1/Worker de développement | Terminé jusqu'à `.17` | D1/Worker dédiés au compte Lugdurum ; schéma `0003`, `.17` affecté à 100 %, configuration et santé runtime vérifiées ; aucun accès de production |
| Implémenter migrations, API, stockage local, synchronisation et tests | En cours | schéma source, fondation IDB, ventes, frais, clôtures et préparation de stock avec écritures locales atomiques ; les autres routes et le raccordement des pages restent à faire |
| Import, réconciliation et benchmark | À faire | fixtures synthétiques d'abord ; aucun import réel dans la base de test sans rapport préalable |
| Préproduction et validation physique | À faire | origine distincte ; pas de mise en production |

## État des fondations au 6 décembre 2026

- Générateur SQL déterministe : 27 feuilles sources, 501 colonnes observées, colonnes doublonnées conservées par nom technique suffixé ; source brute et numéro de ligne prévus à l'import.
- Migration `0001_v3_schema.sql` : 27 tables métier + tables de version, mapping de colonnes, opérations idempotentes, journal différentiel, imports, erreurs d'import et conflits. Clés étrangères volontairement différées jusqu'au rapport d'anomalies, afin de ne pas faire rejeter silencieusement l'historique.
- IndexedDB : 27 object stores métier et 5 stores techniques (file durable, tentatives de paiement, import local, état de migration, méta de synchro). La vente locale transaction/lignes/mouvements/file est écrite atomiquement et rejouable par identifiants stables.
- Synchronisation locale : `docs/lugdurum-sync-v3.js` traite séquentiellement les ventes dues, sans conserver le jeton, envoie transaction et lignes au Worker, applique un délai progressif après panne réseau et classe les erreurs d'authentification ou conflits pour intervention. Un bail IndexedDB atomique empêche deux onglets du même appareil de poster la même vente; un bail expiré est récupérable après fermeture. L'accusé serveur et le statut local sont écrits ensemble. Depuis le lot `.26`, la page Vente rapide l’appelle uniquement en opt-in localhost avec `?backend=v3&sync=v3`; l’ID et le type sont filtrés dans le stockage puis revérifiés avant envoi. La page ne traite que les opérations `sale.create` du vendeur authentifié. Les autres pages et la façade `LugdurumAPI` n’utilisent pas encore cette synchronisation.
- Les lectures Worker actuellement déployées comprennent `core-data`, le flux différentiel, la vente rapide, les objectifs collectifs, la clôture et les frais. Elles utilisent des requêtes bornées/scopées, une identité vérifiée côté serveur et des clés de compatibilité V2. Le code `.11` ajoute `GET /api/v3/home-data` avec projection métier issue de `04_home_data.js`, lectures D1 bornées au contexte, cumul évènement calculé en SQL et absence de l'index distant complet des tickets. La façade `getHomeData(..., { backend: "v3" })` est opt-in ; l'accueil n'est pas encore basculé. Les façades V3 restent opt-in et aucune page n'a basculé. Les ventes synchronisées ont une base d'écriture atomique en développement ; les autres écritures, les suppressions et la couverture complète des modules restent à transposer. Le contrat détaillé est dans [lugdurum-v3-api-contract.md](./lugdurum-v3-api-contract.md).
- Worker `.5` déployé en développement : garde atomique du stock par SKU au premier insert du batch D1. La réservation idempotente et la vérification du stock s'exécutent dans la même transaction. Préparation de première journée et report de clôture à J2 sont distingués ; un report manquant ou un stock insuffisant renvoie `stock_conflict` sans écriture partielle. La liaison D1 et `ENVIRONMENT=development` ont été relues ; aucun secret n'est lié et `SALES_WRITE_ENABLED` est absent. La santé confirme `schema_version=0001` et `database=ready` pour la version `.5` déployée.
- Worker `.6` est déployé dans l'environnement de développement : `GET /api/v3/changes` applique les portées vendeur de `core-data`, masque les tables privées et avance le curseur sur les entrées invisibles. Sa santé vérifiée avant ce jalon : `api_version=lugdurum-api-v3-dev.6`, `schema_version=0001`, `database=ready`.
- Le code `.7` ajoute `GET /api/v3/vente-rapide-data` : champs de compatibilité V2, contexte vendeur autorisé, résumé complet agrégé en centimes, pagination keyset des tickets par lots de 500, sans charger les mouvements. Tests, déploiement de développement et santé live `.7` vérifiés. Les pages métier restent sur V2.
- Le code `.8` ajoute `0002_collective_goals.sql` et les routes `GET /api/v3/collective-goal` et `/seller-details`. La configuration Noël 2026 est seedée sans code spécifique dans le Worker ; dates, journées, seuils et vendeurs sont lus depuis D1. Migration `0002` appliquée en développement et vérifiée : version `0002`, 21 journées, 3 seuils, 3 vendeurs ; aucune vente ni ligne métier réelle ajoutée. Le Worker `.8` est déployé et sa santé vérifiée. Les calculs en centimes, les annulations/paiements en attente, les coffrets et la réexécution idempotente de la migration sont couverts par des tests synthétiques.
- Le code `.9` ajoute `GET /api/v3/cloture-data` et son option `LugdurumAPI.getClotureData(context, { backend: "v3" })`. Le Worker vérifie l'affectation du vendeur, exige le lien explicite `journees_vente.stock_mission_id`, ne lit que les données liées à la journée ou à la mission de stock, charge les lignes seulement si un ticket valide n'a pas de détail complet, conserve les mouvements historiques dont `stock_mission_id` est vide quand leur ancien `mission_id` désigne le stock, et refuse une réponse supérieure à 2 000 lignes au lieu de la tronquer. La page clôture et ses écritures restent sur V2.
- Le code `.10` ajoute `GET /api/v3/frais-data` et `LugdurumAPI.getFraisData(context, { backend: "v3" })`. L'API authentifie l'utilisateur et vérifie la mission de stock avant de lire les journées ou les frais. Elle retourne la mission, les journées liées et les frais qui portent son identifiant, avec le repli historique limité aux frais sans `stock_mission_id` dont `mission_id` vaut l'identifiant du stock. Toute collection dépassant 2 000 lignes provoque une erreur explicite. La page et ses écritures restent sur V2.
- Le code `.11` ajoute `GET /api/v3/home-data` et son option de façade. La logique de projection est portée depuis Apps Script, l'identité et la date métier sont établies côté Worker, les événements à venir et les journées liées sont bornés, et les tickets/mouvements ne sont chargés que pour le contexte actif. Le cumul d'évènement est agrégé en SQL. Les réponses indiquent `transaction_ids_complete=false` afin que V3 s'appuie sur IndexedDB et les opérations idempotentes. Le raccordement de la page d'accueil reste à faire.
- Le code `.12` ajoute l'écriture V3 des frais, en gardant la page actuelle sur V2 : `LugdurumStorageV3` sauvegarde le frais et `fee.upsert` atomiquement; le Worker vérifie l'identité, le vendeur affecté, le contexte, les montants et la révision, puis écrit le frais et le journal différentiel dans un batch D1; le synchroniseur gère les reprises et conflits sans écraser une révision récente. L'alias V2 `montant` est accepté en écriture et conservé en lecture comme alias numérique de `montant_ttc`. Les horodatages serveur reviennent dans IndexedDB avec la confirmation. L'API reste fermée par défaut avec `BUSINESS_WRITE_ENABLED` absent et n'est pas activée sur la page.
- Le code `.13` ajoute une sauvegarde V3 de clôture : IndexedDB écrit atomiquement le snapshot, les mouvements CLOTURE_COMPTE, les patches de journée/mission et la file `closure.save`; le Worker vérifie vendeur, contexte, montants en centimes, statut autorisé et révisions avant un seul batch D1 avec `change_log`. Les reprises idempotentes restituent la même confirmation, les révisions obsolètes et une nouvelle clôture après fermeture sont refusées. La réponse confirme ensemble les révisions dans IndexedDB. La lecture clôture expose maintenant les révisions serveur nécessaires aux modifications concurrentes. La façade et la route restent opt-in; `BUSINESS_WRITE_ENABLED` demeure absent et la page V2 n'appelle pas cette écriture. Suite complète locale : 311/311 ; 76/76 ciblés ; CI V3, vente rapide et navigateur réussis sur le SHA `.13` (runs `47636385617`, `47636385624`, `47636385610`).
- Le lot `.14` ajoute la sauvegarde V3 de préparation du stock, sans basculer la page : la façade valide l'origine Worker de développement, sauvegarde mission/journées/mouvements et file `stock-preparation.save` en une transaction IndexedDB, puis le synchroniseur envoie un bundle unique. Le Worker contrôle l'environnement, la mission active, les journées affectées au vendeur, les types/sens/quantités, les révisions et l'identité des lignes; mission, journées, mouvements, journal différentiel et idempotence sont écrits dans un batch D1. Le rejeu du même identifiant retourne l'accusé antérieur et les conflits de révision restent non rejoués. `BUSINESS_WRITE_ENABLED` reste absent. Le code est intégré à HEAD `d091c87…`, le Worker `.14` est déployé en développement et sa santé HTTP renvoie `200`. Vérification CI V3 : 321/321 réussis (run `47640251128`); validation Vente rapide réussie (run `47640251109`). Le run navigateur `47640251104` a exécuté 183 cas, 173 réussis et 10 échoués sur le merge synthétique `37a31ce`, avant le HEAD `d091c87` (il ne valide donc pas le HEAD courant). Trois échecs répétés sur les trois navigateurs concernaient le nombre d'actualisations de l'objectif, la valeur indisponible et le jour Genas; le timeout WebKit du paiement mixte était encore sous le délai de 15 s. Le commit `d091c87` a supprimé l'actualisation collective en double et a ajouté le jour de test explicite ainsi qu'un délai de 30 s. À la reprise, une omission de transmission du paramètre `goalUnavailable` dans la fixture Playwright a été identifiée et corrigée dans `tests/e2e/home.spec.cjs`; la nouvelle suite navigateur doit confirmer les résultats sur le HEAD actualisé. Les scénarios quota, cinq répétitions hors ligne et cinq reprises de file du run précédent ont réussi. `npm ci` local est réussi; installation Chromium locale bloquée par une réponse CDN 403, donc pas de reproduction navigateur locale.
- Le lot `.15` ajoute `POST /api/v3/sync/event-plans` et la façade opt-in `saveInscriptionEventBundle(..., { backend: "v3" })`. IndexedDB persiste atomiquement l’inscription, l’évènement lié, les journées prévues/annulées et `event-plan.save`; le Worker exige une identité administrateur, une inscription acceptée à la création, les liens d’origine événement (`mission_id`/`evenement_id`) et des révisions attendues. Les protections empêchent l’effacement d’une mission de stock et l’écrasement d’une journée commencée/clôturée. Les tests `.15` et la suite locale historique 330/330 ont réussi. Le Worker `.15` est maintenant celui déployé à 100 % en développement (déploiement `50523d8d-51aa-4bc8-9ecb-e50309ed33a4`, version `97e8af1e-27b0-4c90-8998-d4000b34e589`); santé HTTP 200, D1 `0002` prête.
- Le lot `.16` expose `_server_revision` de `core-data` uniquement à un administrateur qui le demande; il ajoute une mise à jour atomique des caches IndexedDB et `getEventPlanDataV3()` avec pagination keyset intégrale, limite 5 000 lignes par collection et conservation des opérations locales en attente. La page Inscriptions a un aperçu de développement exclusivement sur `localhost`/`127.0.0.1` avec `?backend=v3`: elle relit les caches IndexedDB, peut reprendre l’ancien cache localStorage avec l’état `legacy`, puis enregistre une inscription ou un plan accepté et ses journées dans une opération locale atomique. Elle ne revient pas à Apps Script dans ce mode; l’API distante reste fermée faute d’authentification. Après la fusion du parent, Playwright a détecté que le code de la branche avait perdu la saisie manuelle de la part CB et la reprise encadrée des paiements partiels; le fichier `docs/vente-rapide.js` a été remis à l’état de `main` et le cache incrémenté dans `bb2e53e`. Suite locale complète : 334/334. CI sur le HEAD `bb2e53e` : V3 réussi (run `47663691799`), vente rapide réussi (`47663691811`), simulation Apps Script en lecture seule réussie (`47663691787`), navigateur réussi 192/192 sur WebKit iPhone, Chromium Android et Chromium desktop (`47663691798`). Le Worker `.16` a été déployé uniquement en développement; santé live HTTP 200, D1 `0002` prête, bindings et absence des secrets/flags d'écriture relus. Aucun test iPhone physique.
- Une première transmission GitHub avait été tronquée sur `docs/lugdurum-api.js` ; le contrôle syntaxique l'a détectée. La façade complète a été reconstruite par morceaux, son SHA Git a été comparé au fichier local, et le workflow V3 est maintenant vert. Le commit de la correction est `c90d57d…`.
- Sur le commit `.5` `3de6b82059f770661ab9464c1e87f8df8d02e0e5`, les contrôles V3 et vente rapide ont réussi ; le navigateur a d’abord échoué sur une expiration WebKit de `#mixedCashInput` (176/177), puis le rerun a réussi 177/177. Sur le commit `.6` `a5b12dbfb3e74047fccbf8a61be1e006dfc6c580`, les trois workflows V3, vente rapide et navigateur ont réussi ; le navigateur a validé 177/177. Les derniers résultats navigateur précédant ce jalon sont 177/177 sur `292e1daa2d21fa51e4d8adc4a56f989e264a0f01`. L'émulateur WebKit n'est pas installé localement, donc aucun test physique iPhone n'a été réalisé.
- Import synthétique : l'outil `ops/prepare-v3-import.cjs` valide les en-têtes, identifiants, doublons et cellules, prépare un plan en petits lots idempotents, génère les requêtes de précontrôle des conflits et de vérification après import. Huit lignes synthétiques avaient été importées lors du précédent jalon. L'outil a ensuite importé `TEST_PREPARATION_20261206_001` dans `mouvements_stock` : précontrôle 0 conflit, 3 instructions exécutées et vérification 1/1. La base contient maintenant neuf lignes métier synthétiques ; aucun enregistrement existant n'a été remplacé.
- Aucun benchmark V2/V3, import de données de production, rapport complet de réconciliation ni test iPhone physique à ce jalon.
- Point bloquant avant exposition des données réelles : le profil vendeur V2 n'est pas une identité serveur. Il faut définir une distribution d'identifiants d'authentification sans secret dans l'application statique. Le contrôle atomique du stock est testé et déployé en développement. Le contrôle vendeur du flux différentiel est testé et déployé en développement. Garder les routes métier fermées tant qu'une identité serveur n'est pas configurée.
- Le synchroniseur conserve les opérations dans la file quand aucun jeton n'est fourni. Le Worker ne possède toujours aucun `AUTH_SECRET` et `SALES_WRITE_ENABLED` reste désactivé ; les tests du synchroniseur utilisent uniquement un faux fournisseur de jeton et un faux serveur.

## Reprise autonome — lot `.22` vérification SumUp

- Code sauvegardé sur la branche au commit
  `414ff30de19e56bd8f31e4ed6eee9f9f3079dc8c` : migration D1
  `db/migrations/0004_sumup_payment_attempts.sql`, `worker/sumup.mjs`, deux
  routes Worker et la version de stockage IndexedDB `2` avec transitions
  immuables pour `payment_attempts`.
- `POST /api/v3/payments/attempts` est derrière
  `PAYMENT_ATTEMPTS_WRITE_ENABLED=true`, seulement en développement. Il valide
  l'authentification, la journée affectée, l'évènement (`mission_id`), le stock
  (`stock_mission_id`), le montant EUR en centimes et une référence
  `LUG_<timestamp>_<UUID>`; identifiants de tentative, transaction et référence
  sont uniques. La tentative expire après 30 minutes.
- `POST /api/v3/payments/verify` est derrière
  `SUMUP_VERIFICATION_ENABLED=true`, seulement en développement. Il ne prend
  qu'un `attempt_id`, vérifie l'appartenance vendeur et l'expiration, applique
  un plafond de 12 appels avec espacement minimal, puis vérifie côté serveur
  l'identifiant externe, le marchand, le montant, la devise et les statuts de
  succès/remboursement/échec. Il ne conserve ni clé ni réponse SumUp brute.
  Les deux secrets attendus sont des bindings serveur `SUMUP_API_KEY` et
  `SUMUP_MERCHANT_CODE`; ils ne sont pas présents dans le code. L'absence de
  secrets répond `NOT_CONFIGURED` sans appel réseau.
- Limite de sécurité conservée : `/api/v3/sync/sales` refuse encore tous les
  tickets SumUp. La page `.21` n'enregistre ni n'envoie encore les tentatives
  `.22`. Il faut d'abord relier l'accusé serveur à l'opération de vente et
  consommer une référence une seule fois dans le même batch atomique que vente,
  lignes, mouvements et stock. Ne pas ouvrir les drapeaux tant que ce raccord
  et ses tests ne sont pas terminés.
- Première matrice sur `414ff30` : V3 `47689266689`, vente rapide `47689266979` et Apps Script `47689266997` réussissent; navigateur `47689266654` échoue à `199/204`. Trois assertions attendaient IDB v1, le scénario paiement mixte dépassait 30 s sous WebKit et un rendu asynchrone effaçait le refus d'une journée étrangère.
- Après corrections sauvegardées dans `b54163c`, la deuxième matrice passe à `203/204` (`47690946896`) : seuls les re-rendus WebKit rétablissent le libellé normal après un refus. Les workflows V3, vente rapide et Apps Script restent verts. Correctif local actuel : le refus est conservé dans l'état d'affichage jusqu'à une sélection valide ou un changement de session.
- Vérifications locales après correctif : `node --test tests/*.test.cjs` passe `357/357`, `node --check docs/home.js` et `git diff --check` réussissent. Chromium/WebKit ne sont pas installés dans le checkout.
- Préproduction relue le 6 décembre : Worker `.17` à 100 % (`88abb1f3-3334-4a5e-828f-d68dd24d4a78`, déploiement `04d5b1a2-52c6-42b1-9f19-37cec43d6728`); D1 `0001`–`0003`, 36 tables; bindings `AUTH_SECRET`, `CORS_ORIGINS`, `DB`, `ENVIRONMENT` présents et inchangés. Tous les drapeaux écriture/SumUp et credentials SumUp sont absents. Aucun appel réel à SumUp ni changement production.
- À la fin du jalon `.22`, avant l’application du lot `.23`, la migration `0004` n’était pas encore appliquée. Les résultats et l’état préproduction actuels sont consignés dans la reprise `.23` ci-dessous.

## Reprise autonome — lot `.23` consommation atomique SumUp

- Code du raccordement atomique sauvegardé au commit `34b7d51607f9d1f81987ec6ede97ccbc3b82ede0`; les quatre workflows de code réussissent. La correction de constante API `.23` et son assertion sont sauvegardées au commit `86d9724398a87075d215d3366d8ab0321132e6f7`, suite locale `364/364`, syntaxe/diff propres; quatre workflows verts : V3 `47696118028`, vente rapide `47696117971`, simulation Apps Script `47696117946`, navigateur `47696118010`. PR #78 reste ouverte et en brouillon.
- Migration `0004` appliquée uniquement à `lugdurum-v3-dev`. Vérifications : versions `0001`–`0004`, checksum `v3-schema-0004-sumup-payment-attempts-consumption-v2`, 37 tables applicatives et colonne `consumed_operation_id` présente. La table de tentatives contient zéro ligne; aucune tentative ni transaction n'a été créée.
- Worker `lugdurum-api-v3-dev` déployé uniquement en développement à 100 % : version `eb1d71d6-1bf6-4c1c-ba28-4dca2d1a32a4`, déploiement `c4f51228-260b-483b-be63-35d57e7d455f`. Santé live confirmée HTTP `200`, `environment=development`, `api_version=lugdurum-api-v3-dev.23`, `schema_version=0004`, `database=ready`.
- Latence observée par la passerelle HTTP : le premier contrôle après le déploiement a expiré après 12 s; une requête suivante a répondu en 8,8 s; trois requêtes concurrentes ont expiré après 25 s; les trois requêtes séquentielles suivantes ont répondu HTTP `200` en 3,17 s, 3,41 s et 3,27 s. Les routes sans accès D1 répondent rapidement. Cela semble lié au chemin de santé/D1 ou à la passerelle et reste à diagnostiquer; ne pas annoncer un gain de performance avant un benchmark reproductible.
- Bindings relus après déploiement : `AUTH_SECRET` secret existant conservé, `CORS_ORIGINS` limité à localhost, `DB` lié à la D1 de développement et `ENVIRONMENT=development`. Aucun `BUSINESS_WRITE_ENABLED`, `SALES_WRITE_ENABLED`, `PAYMENT_ATTEMPTS_WRITE_ENABLED`, `SUMUP_VERIFICATION_ENABLED`, `SUMUP_API_KEY` ou `SUMUP_MERCHANT_CODE`; les paiements et écritures restent fermés.
- `/sync/sales` accepte `payment_attempt_id` pour une preuve déjà vérifiée. Le Worker contrôle l'état, le vendeur, la référence externe, l'évènement, la journée, la mission de stock, EUR et le montant en centimes. Le total CB doit correspondre exactement pour `CB`; pour `MIXTE`, seule la part `montant_cb` est liée à la preuve. Vente, lignes, mouvements, journal, curseur et consommation de preuve sont écrits dans le même batch D1. Le rejeu identique est idempotent et une autre vente ne peut réutiliser la tentative consommée.
- `persistSaleBundle()` valide la preuve vérifiée dans IndexedDB et écrit le ticket, les lignes, mouvements, opération en file et état `consumed` dans une transaction locale unique. Le synchroniseur propage ensuite `payment_attempt_id`; les tests couvrent succès CB, part CB MIXTE, mismatch, rejeu, réutilisation et rollback local/D1. Une preuve vérifiée peut être synchronisée hors ligne après sa fenêtre initiale de 30 minutes.
- Limite fonctionnelle : l'aperçu `.21` reste simulé et ne crée aucune vente métier; la page ne crée ni ne vérifie de tentative et n'appelle pas SumUp. Aucun vrai paiement n'est lancé. Les drapeaux et secrets SumUp restent absents.
- Prochain jalon : diagnostiquer la latence D1/Worker avec une mesure répétable, puis raccorder progressivement la file et le parcours de vente V3 sans ouvrir les verrous de paiement. La matrice garde encore à migrer les ventes/offres complètes, clôtures, tableaux de bord/statistiques, clients/commandes/facturation, recettes/matières, diagnostics/PWA, import/réconciliation, validation offline et retour arrière. Ne jamais toucher à `main`, à la PWA de production, Apps Script, Google Sheets, les paiements réels ou le compte Cloudflare MSF.

## Reprise autonome — lot `.26` synchronisation opt-in des ventes

- PR #78 reste ouverte, mergeable et en brouillon. Code du raccordement :
  `2ffdc2e0c26a39a0353a078a592d884ff62e8c02`; correctif des assertions et
  preuve cross-user : `710736c3acf566dfccec54969634ee3daece5234`.
- `listPendingOperations()` accepte des filtres d'identifiants et de types
  avant limite de lot. `syncOnce()` transmet ces filtres au stockage et
  refiltre la liste reçue avant toute réservation ou requête réseau. Les
  appels sans filtre conservent leur comportement existant.
- La page Vente rapide charge le synchroniseur mais ne l'active que sur
  localhost/127.0.0.1, avec `backend=v3`, `sync=v3` et le module de
  préproduction explicite. Après authentification, elle ne sélectionne que
  les opérations `sale.create` du vendeur connecté; le Worker de
  développement est validé par hostname fixe. La synchronisation automatique
  au démarrage/reconnexion n'existe que dans cette vue d'essai.
- `sale_write_disabled` laisse l'opération en intervention avec une action
  explicite de reprise après ouverture du gate; `stock_conflict` exige une
  vérification métier; les pannes réseau conservent le rejeu progressif
  idempotent. Aucun état local n'est montré comme confirmé avant l'accusé
  Worker. La configuration de développement reste fermée par défaut; le lot
  n'a modifié ni Worker ni D1 et n'a écrit aucune vente synthétique dans D1.
- Le navigateur final `47710376014` réussit 204/204 sur WebKit iPhone,
  Chromium Android et desktop. Le premier run `47707493967` avait 201/204
  réussis et 3 échecs identiques : le test attendait une formulation de
  compteur plus longue que le texte UI. Le correctif remplace l'assertion par
  le libellé actuel, puis injecte une vente synthétique d'un autre vendeur;
  cette opération et sa transaction restent `pending`, tandis que seule la
  vente de l'utilisateur connecté est envoyée.
- CI finale sur `710736c` : contrôles V3 `47710375982`, 366/366; vente
  rapide `47710376002`, 13/13; simulation Apps Script `47710376005`, 87/87;
  navigateur `47710376014`, 204/204. La simulation Apps Script n'a pas écrit
  dans Sheets. L'exécuteur local est hors ligne; les validations proviennent
  de CI.
- Le checkpoint documentaire `780c717` a relancé les workflows et
  exposé la date figée dans le test d'accueil. Une première tentative de
  figer l'horloge a perturbé le login simulé. Le correctif final
  `1af96c348d759bd70f686b2060d8a9de1f729988` calcule le jour courant et le
  lendemain en `Europe/Paris` et fixe le fuseau Playwright. La matrice
  navigateur `47734207415` réussit ensuite 204/204; les contrôles V3
  `47734207336` réussissent 366/366, vente rapide `47734207362` 13/13 et
  simulation Apps Script `47734207383` 87/87, sans écriture Sheets.
- Suite : valider le chemin réel en développement avec un vendeur et une
  journée synthétiques, en ouvrant temporairement le seul gate de vente si
  nécessaire; vérifier idempotence, stock et absence d'écriture partielle,
  puis le refermer. Ensuite migrer les autres modes de vente sans connecter
  SumUp/CB/MIXTE tant que leurs preuves de paiement ne sont pas transposées.
  Garder PR #78 en brouillon et les pages V2 par défaut.

## Reprise autonome — lot `.25` vente locale durable

- PR #78 reste ouverte, mergeable et en brouillon; branche
  `work/lugdurum-v3-indexeddb-d1`, code au commit
  `e0e4bfa314b5f5b03b7499cdb6db1676230abf55`. Le lot ne touche pas au Worker,
  D1, Apps Script, Google Sheets ni à la production.
- La page `vente-rapide-v3.html` reste opt-in sur localhost avec
  `?backend=v3`; l'accueil et le parcours V2 restent inchangés. La page écrit
  transaction, lignes, mouvements de sortie et opération `sale.create` dans
  une seule transaction IndexedDB via `persistSaleBundle()`. La transaction
  locale et l'opération restent en attente; le test vérifie les quatre stores
  et leur présence après rechargement. Les nouvelles ventes ne sont plus de
  simples simulations `sync_meta`.
- Modes limités aux espèces et chèques. Le parcours ne charge pas le
  synchroniseur, n'appelle pas `/api/v3/sync/sales`, n'écrit pas dans D1 et ne
  lance pas SumUp. La disponibilité du stock n'est pas validée au moment de
  cette sauvegarde locale. Le Worker possède déjà un contrôle atomique du stock
  et des écritures de vente; il doit être raccordé au parcours UI avant que
  la confirmation serveur soit présentée. Coffrets, offres complètes, remises,
  cadeaux, prix manuel 20 cL, annulation, CB, MIXTE, SumUp et synchronisation
  restent à migrer.
- CI finale sur `e0e4bfa` : contrôles V3 `47704076587`, vente rapide
  `47704076567`, simulation Apps Script sans écriture Sheets `47704076566`,
  navigateur `47704076569` — tous réussis; navigateur 204/204 WebKit iPhone,
  Chromium Android et desktop. Le premier run `47703093789` avait 200/204
  succès; la vérification logout après reload a été replacée avant reload et le
  timeout WebKit du test modale vendeur n'a pas réapparu au rerun. Aucun test
  local revendiqué car l'exécuteur était hors ligne.
- Suite de reprise : lot `.26` a connecté la file au synchroniseur en opt-in
  localhost et ajouté les tests de filtrage et de rejeu; voir la section
  `.26` ci-dessus. Aucun write de vente D1 n'a été exécuté pour ce lot.
## Reprise autonome — lot `.24` santé du Worker

- Code `8b8f99c58a3905e8930fe0c712a2d699306221fd` : la route publique `GET /api/v3/health` utilise maintenant la lecture de `schema_versions` comme contrôle de disponibilité D1, au lieu de deux lectures séquentielles. La réponse conserve le numéro de schéma et l'état `ready`; le test unitaire exige une seule requête.
- CI sur le HEAD de code : V3 `47698832609`, vente rapide `47698832618`, simulation Apps Script `47698832748`, navigateur `47698832607`, tous réussis. L'exécuteur local était indisponible; aucune validation locale supplémentaire n'est revendiquée.
- Déploiement uniquement sur le Worker de développement : version Cloudflare `1eda4fa0-4b9e-40b9-9520-05a0bd3e9c1d`, commit annoté `8b8f99c58a3905e8930fe0c712a2d699306221fd`, déploiement `3a2ac67d-2a6a-4c5b-b5b3-c09584add2a9`, 100 %. Lecture API après déploiement : bindings préexistants conservés, D1 `0004` avec 37 tables, aucun flag de vente/frais/stock/paiement et aucun secret SumUp ajouté. Pas de migration ni d'écriture métier exécutée.
- La dernière mesure HTTP disponible date de `.23` : trois contrôles séquentiels entre 3,17 et 3,41 s après des expirations/temps plus longs immédiats. La route `.24` n'a pas encore été mesurée après déploiement; le nombre de lectures D1 a baissé, mais aucun gain observable n'est établi. Rétablir une mesure réseau reproductible dès qu'un runner est disponible, puis comparer les parcours réels V2/V3 avant toute affirmation de performance.
- Prochain lot métier : remplacer le ticket de simulation de la page vente rapide par une vente IndexedDB atomique (transaction, lignes, mouvements et file), avec statut clairement non synchronisé tant que le Worker reste verrouillé. Garder paiement SumUp désactivé; terminer ensuite les coffrets, remises, cadeaux, disponibilité du stock, synchronisation et modules de la matrice. L'aperçu demeure localhost uniquement et V2 reste le défaut.

## Reprise autonome — lot `.20`

- PR #78 reste ouverte, non fusionnée et en brouillon. Le correctif de sélection est au commit `8410344861087e6a95c4195fb5ab6ff3b4a97859`; son checkpoint documentaire distant est `d32f4a4c1a4fe3d594301aa3346933cf27ea0b73`. Le Worker n'a pas changé dans le lot `.20`. La production, Google Sheets et Apps Script sont inchangés.
- L'accueil `index.html` accepte un aperçu V3 seulement depuis `localhost` ou `127.0.0.1`, avec `?backend=v3`. L'authentification opérateur réutilise `LugdurumV3Auth`; l'identité vient de la session Worker, la clé est vidée après connexion et le JWT reste en mémoire. Les lectures authentifiées `/api/v3/home-data` et `/api/v3/collective-goal` affichent l'accueil, la sélection de journée et l'objectif. Le détail vendeur est servi par le Worker.
- L'aperçu est explicitement en lecture seule. Les actions V3 non migrées restent bloquées, sauf le lien Frais qui transmet le contexte en `backend=v3`. Le mode normal conserve l'accueil V2 par défaut. En mode V3, la façade API ne lit ni ne rejoue la file Apps Script V2, n'écrit pas son état de synchronisation, bloque les lectures/écritures V2 et ignore les préférences vendeur/contexte V2. Les données de l'accueil restent en mémoire uniquement; aucune clé, jeton ou donnée métier de l'aperçu n'est ajoutée à localStorage/sessionStorage.
- Sur le commit `8a35a14`, le navigateur a terminé à 197/204 (run `47684062921`); les 7 cas concernés étaient les trois libellés, les trois déconnexions et WebKit paiement mixte. Sur `331f1dd`, les workflows CI V3 (`47685371254`), vente rapide (`47685371235`) et simulation Apps Script (`47685371283`) réussissent. Le navigateur (`47685371288`) termine à 203/204 : libellés et déconnexion passent sur les trois profils, mais WebKit ne rend pas éditable l'input CB après reprise d'un paiement partiel. Trace conservée dans l'artefact du run. La correction en cours retire le défilement imbriqué de l'overlay, en laissant le dialogue comme seul conteneur de défilement. L'exécution Playwright locale reste indisponible faute de binaire Chromium.
- Relecture Cloudflare via la connexion « Lugdurum » : Worker `lugdurum-api-v3-dev`, dernière version Cloudflare n°20 à 100 % (déploiement `04d5b1a2-52c6-42b1-9f19-37cec43d6728`); son binding `DB` vise bien `lugdurum-v3-dev` (`9d65d0be-1e1b-440a-8c37-fa927956800a`) et les flags `BUSINESS_WRITE_ENABLED` / `SALES_WRITE_ENABLED` sont absents. Une lecture SQL fraîche confirme les migrations `0001`–`0003` et 36 tables applicatives. Le health HTTP a été vérifié auparavant pour la version `.17`, mais n'a pas pu être relu pour la version Cloudflare n°20 dans cette reprise. Aucun changement Worker/D1 n'a été déployé ici; le test synthétique de frais 0 € reste annulé.

## Reprise autonome — lot `.21` vente rapide

- Base distante au début de la stabilisation : `8a35a14b7829b0411f778578a07f35ea7bb47c94`, PR #78 ouverte et en brouillon. Le checkpoint `.21` contient le code et son contrat; les corrections CI présentes dans le working tree attendent un checkpoint après validation locale. Dernière version Cloudflare observée par API : version Worker n°20 à 100 %, D1 `0003` avec 36 tables; les verrous d'écriture métier/vente sont absents. Le health HTTP n'est pas revalidé pour cette version.
- `index.html` présente un lien vers `vente-rapide-v3.html` avec les identifiants de journée, d'évènement et de mission de stock courants. Le lien et la déconnexion sont visibles uniquement après la session V3; aucune valeur d'identité n'est tirée d'une préférence locale.
- `vente-rapide-v3.html` est un aperçu opt-in réservé à `localhost`/`127.0.0.1`, `?backend=v3` et la configuration locale `quickSale: "v3"`. Il récupère le catalogue, les offres, le contexte et le CA via la route Worker existante. Le cache de lecture est propre à l'utilisateur et à la journée, réutilisable hors ligne pendant sept jours; les données expirées sont supprimées à la lecture. Il n'y a pas de repli vers Apps Script.
- Le panier actuel simule uniquement des bouteilles 50/20 cL avec les tarifs configurés et les modes ESP/CHQ. Une simulation conservée est enregistrée dans `sync_meta` avec `statut: test_local`, `paiement_statut: SIMULE`, une limite de 25 enregistrements par utilisateur et une rétention de sept jours. La page ne charge pas le synchroniseur V3; elle n'ajoute rien aux stores `transactions`, `ventes_lignes`, `mouvements_stock` ou `pending_operations`, n'appelle pas `/sync/sales` et ne lance pas SumUp. Pas de paiement ou d'écriture D1.
- Les corrections déjà poussées rétablissent le libellé « accueil en lecture seule » attendu par le test, ajoutent une déconnexion visible après connexion et la font utiliser par le test de vente rapide. La première correction de la modale a fixé ses actions en bas sur mobile; le dernier échec pointe maintenant l'édition de la remise dans la reprise d'un ticket mixte. Le changement local actuel retire le défilement externe imbriqué de l'overlay pour laisser le dialogue gérer seul son scroll.
- Vérifications locales sur le commit `331f1dd` avant ce changement CSS : `node --check` pour `home.js`, `lugdurum-storage-v3.js`, `vente-rapide-v3.js` et le test Playwright dédié; `node --test tests/*.test.cjs` : 348/348 réussis; `git diff --check` réussi. Le CSS touché doit être revalidé dans CI WebKit/Chromium; l'exécution Playwright locale reste indisponible faute de binaire Chromium.
- Actions immédiates : contrôler le diff CSS, checkpoint non-force avec ce journal, puis examiner le workflow navigateur. Relancer uniquement les workflows nécessaires si un autre fichier métier change. Garder PR #78 en brouillon, ne pas merger, ne pas déployer le Worker/Pages et ne pas activer les routes métier.
- Mise à jour après le checkpoint `.30adf66` : les workflows CI V3 (`47686236929`), vente rapide (`47686236901`) et simulation Apps Script (`47686236878`) ont réussi. Le navigateur `47686236881` était encore en cours à la dernière lecture. Le working tree contient en plus un filtre `vendable_seul` pour que les produits uniquement composables en coffret ne s'affichent pas comme bouteilles unitaires, avec un cas E2E dédié. Après le résultat navigateur du parent, pousser ce correctif avec le journal; l'exécution CI confirmera alors le test catalogue et le défilement WebKit.
- Conclusion du run `.30adf66` : navigateur 204/204 vert, dont le test paiement mixte sur WebKit et l'aperçu vente V3 sur les trois profils. La suite Node après ajout du filtre de catalogue reste 348/348; les deux fichiers JS/test sont syntaxiquement valides. Pousser maintenant le filtre et le cas E2E au prochain checkpoint, puis attendre la vérification CI de ce nouveau cas avant de poursuivre le lot vente durable.
- Conclusion du checkpoint `1a0e7b5` : filtre `vendable_seul` et test dédié poussés; contrôles V3 `47686843618`, vente rapide `47686843972`, Apps Script `47686843629` et navigateur `47686843582` réussissent. La matrice navigateur est 204/204; le test V3 quick-sale passe sur WebKit iPhone, Chromium Android et desktop. Aucun changement Worker/D1 n'a été nécessaire. Le prochain jalon est le chemin de vente durable IndexedDB → Worker/D1; SumUp reste sans appel réel, et la route de vente doit rester verrouillée tant que sa vérification de paiement n'est migrée.
- Poursuite métier après `.21` : migrer l'écriture de vente seulement après rapprochement complet entre tentatives de paiement persistées en IndexedDB, retour SumUp non autoritaire, vérification serveur idempotente et stock atomique D1. Laisser les ventes d'espèces/chèques/CB externe locales en attente si le serveur reste fermé; ne jamais simuler un paiement réel. Puis terminer coffrets/offres/remises/cadeaux, annulations, clôture, statistiques, facturation/commandes, recettes/matières, diagnostic/PWA, import/réconciliation, tests hors ligne/performance et procédure de retour arrière. Documenter chaque lot avant le checkpoint GitHub suivant.

## Reprise autonome — lot `.19` et préproduction réelle

- État historique au lot `.19`. PR #78 restait ouverte, non fusionnée, mergeable et en brouillon; HEAD de code : `96d99ac3f9a72734d3fa187d26704dcd6a8979f1`.
- Le lot `.19` ajoute un accès Frais explicitement limité à `localhost`/`127.0.0.1` avec `?backend=v3`. Il réutilise le client de session V3, charge seulement la mission de stock explicitement passée par l'URL, lit le Worker puis remplace le cache IndexedDB tout en préservant les frais locaux en attente. La création, la modification et l'annulation écrivent frais + opération `fee.upsert` atomiquement avant la synchronisation; le statut de verrou Worker est montré sans prétendre que l'écriture distante a réussi. Le mode normal V2 et le parcours de production n'ont pas changé.
- Suite Node complète sur le code `.19` : 346/346 réussis. Les 28 tests ciblés API/auth, la syntaxe et `git diff --check` sont également réussis. Le test Playwright Frais est syntaxiquement valide; l'exécution locale n'a pas démarré faute d'exécutable Chromium. CI sur `.19` : workflows V3 `47672766828`, navigateur `47672766831`, vente rapide `47672766822`, Apps Script en simulation `47672766817`, tous en succès. Le workflow navigateur valide WebKit iPhone, Chromium Android et desktop; aucun iPhone physique n'a été testé.
- Préproduction contrôlée avec la connexion Cloudflare « Lugdurum » (`lugdurum@gmail.com`) : Worker `.17` affecté à 100 %, dernier déploiement de configuration `04d5b1a2-52c6-42b1-9f19-37cec43d6728`, version `88abb1f3-3334-4a5e-828f-d68dd24d4a78`; santé HTTP 200, D1 `0003` prête. Configuration actuelle : binding `DB` correct, `ENVIRONMENT=development`, `AUTH_SECRET` présent, `CORS_ORIGINS` limité aux deux origines locales port 4173; flags d'écriture absents.
- Credential synthétique `TEST_USER_JEROME` actif jusqu'au 20 décembre 2026; hash uniquement dans D1. Appels réels authentifiés `login`, `bootstrap`, `home-data`, `frais-data` et `collective-goal` : HTTP 200. CORS localhost accepté et origine externe refusée. Le script [smoke-v3-preprod.cjs](../../ops/smoke-v3-preprod.cjs) rejoue ces contrôles, vérifie les deux barrières d'écriture fermées et ne journalise ni clé ni JWT; son dernier résultat est entièrement vert.
- Test ponctuel d'écriture sur D1 synthétique : le flag temporaire `BUSINESS_WRITE_ENABLED` a été ajouté sans remplacer les secrets existants, puis retiré juste après. Une dépense de test de 0 € sur `TEST_DAY_PREPROD_20261206_01` a été créée (révision 1), rejouée idempotemment (aucun doublon), puis annulée (révision 2). La relecture confirme une seule ligne, statut `annule`, montant nul. Après retrait du flag, `fee.upsert` renvoie `business_write_disabled`; les ventes renvoient `sale_write_disabled`. Aucun paiement n'a été lancé.
- La base contient 36 tables applicatives plus `_cf_KV` interne Cloudflare, le schéma `0003`, des fixtures synthétiques et cette seule dépense de test annulée. La production, les pages GitHub, Google Sheets, Apps Script et le compte Cloudflare MSF n'ont pas été modifiés.
- Suite réalisée au lot `.20` : l'aperçu local authentifié de l'accueil/objectif collectif est maintenant en place. Le jalon restant le plus critique est l'intégration vente rapide et SumUp, sans autoriser de paiement réel. Voir la section de reprise `.20` ci-dessus.

## Reprise historique — état au `.17`

- HEAD de code : `aa9cf08674f7cbbff851c95f3e9629a5d712c989`; PR #78 ouverte et en brouillon, parent `main` `9a006f95ea1820f4b5811ae0e97d9d7e349d4d3e`.
- Vérifications acquises sur ce HEAD : suite locale 338/338; CI V3 `47665617387`, vente rapide `47665617471`, simulation Apps Script `47665617464` et navigateur `47665617383` réussis.
- Préproduction : migration D1 `0003`, 36 tables applicatives, aucun credential; Worker `.17` déployé à 100 %, santé HTTP 200 et schéma `0003`.
- Le Worker n'avait aucun `AUTH_SECRET` et les flags métier étaient absents. Les routes métier restaient fermées; aucune page n'était basculée et la production, Sheets et Apps Script restaient inchangés.

## Reprise historique — état au `.16`


- HEAD de branche : `bb2e53e44c15afa680038f0a5aadeb96b0265768`; PR #78 ouverte, en brouillon et mergeable. Parent `main` : `9a006f95ea1820f4b5811ae0e97d9d7e349d4d3e`. Le push Git direct n’est pas disponible; la branche a été mise à jour via l’API GitHub puis relue par fetch.
- Résultats acquis sur le HEAD de code `bb2e53e` : V3 `47663691799`, navigateur `47663691798` (192/192), vente rapide `47663691811`, Apps Script `47663691787` (simulation sans écriture). Le premier navigateur sur `8124fd3` a échoué 189/192 à cause de la régression de paiement mixte; le comportement a été restauré puis validé sur les trois navigateurs.
- Déploiement `.16` terminé uniquement sur `lugdurum-api-v3-dev` : version `abba0d60-8bbe-4e4c-8bfa-82e4cff20baa`, déploiement à 100 % `5373e10a-9a8e-4b23-a2c8-6cb6bca2c116`. Aucun changement D1.
- Le lot `.16` est local-only et ne constitue pas un basculement utilisateur : aucune authentification serveur vendeur n’est configurée; le cache distant d’Inscriptions ne peut pas être rafraîchi et les écritures restent dans la file IndexedDB. Garder la route verrouillée. La page V2 par défaut et la production restent inchangées.
- Prochain jalon : résoudre proprement l’émission et le renouvellement des jetons côté Worker sans secret dans l’application, définir le provisionnement des identifiants de préproduction et couvrir les parcours login/session par tests. Garder les routes métier et les flags d’écriture fermés tant que cette tranche n’est pas validée. Puis connecter une page migrée à la lecture, au cache IndexedDB et à la file V3, sans fallback vers Apps Script. Après authentification, poursuivre les modules de la matrice en préservant strictement `journees_vente.mission_id` (évènement) et `stock_mission_id` (stock), l’offline, les révisions et l’idempotence.
- Les sources métier, migrations, inventaire et tests restent les références. Ne pas refaire les validations déjà acquises sans changement de code ni indice concret de régression. Ne jamais fusionner cette PR dans `main`, publier GitHub Pages, modifier Google Sheets/Apps Script, effectuer un paiement, engager une dépense ni utiliser le compte Cloudflare MSF. La seule validation humaine conservée concerne la mise en production.

## Données de production

Les seules lectures de production effectuées pour ce jalon sont les métadonnées du classeur, ses lignes d'en-têtes et des compteurs calculés localement à partir des colonnes d'identifiants. Aucun contenu de vente, client, coût ou recette n'a été enregistré dans le dépôt. Le classeur n'a reçu aucune écriture.


## Reprise autonome — lot .32 (validé)

- Les ventes V3 conservent dans leurs lignes `offre_libelle` et `conditionnement`, attributs V2 attendus par les écrans et rapports; les conditionnements sont `BOX_3_20`, `BOX_6_20`, `BOTTLE_20` et `BOTTLE_50`.
- L'E2E vérifie deux tickets séparés : 3×20 à 39 € + trois suppléments PE de 1,50 € = 43,50 €, puis 6×20 à 59,99 € + six suppléments PE de 1,20 € = 67,19 €. Il contrôle les lignes, libellés, conditionnements, partage du centime et neuf mouvements IndexedDB. Les totaux sont comparés en centimes entiers.
- La synchronisation E2E attend le corps reçu par le Worker simulé, l'état IDB `needs_intervention`, puis le bouton activé avant le texte de refus. Après la reprise, elle confirme l'état IDB `confirmed` et deux requêtes idempotentes.
- CI finale sur `7cd73a7eba1b72b113d25a87c2e12107f94cb68d` : V3 367/367 + santé 200, navigateur 210/210 sur WebKit iPhone/Chromium Android/desktop, vente rapide 50/50 et Apps Script simulé 87/87. Les premières erreurs (timeout WebKit sur un ticket combiné, comparaison float) sont corrigées par séparation des tickets et somme en centimes.
- Le Worker et D1 n'ont pas été modifiés. La lecture directe du compte Lugdurum confirme version `.25` à 100 %, schéma `0004`, 37 tables; la requête de contrôle n'a écrit aucune ligne. Aucun paiement réel.

## Lot .43 — saisie de commandes professionnelles historiques (validé, 7 décembre 2026)

- Le lot saisit une commande déjà facturée, ses lignes et la référence d'une facture préexistante en un bundle IndexedDB atomique. Les montants sont calculés en centimes; le document reste marqué historique, sans génération/envoi de facture ni appel de prestataire.
- La page est réservée à l'administrateur, utilise les clients/catalogue du Worker de développement, fonctionne localement hors ligne après reload et possède un shell PWA séparé. Les opérations locales non confirmées restent visibles et ne sont jamais présentées comme enregistrées dans D1.
- Le Worker .33 ajoute le rejet atomique d'un numéro de facture en doublon. Le gate `PRO_ORDERS_WRITE_ENABLED` est absent; aucune commande, ligne, facture ou écriture pro n'a été envoyée à D1 pendant ce lot.
- CI sur le candidat `3f559407a14ac6ffcfd90101d7ccf561151b57dd` : workflow V3 `47823265283`, syntaxe, génération déterministe et **386/386 tests métier réussis**; le health a échoué uniquement parce que le Worker servait .31 avant le déploiement .33. Le job santé a été relancé après le déploiement.
- E2E `47823265308` : **249/249** réussis sur WebKit iPhone, Chromium Android et desktop. Les vérifications Vente rapide et Apps Script simulé (`47823265334`, `47823265406`) sont réussies. Le smoke `47823265336` n'est pas une preuve d'authentification : il a ignoré le login faute de secrets de test synthétiques.
- Worker de développement relu dans le compte Cloudflare Lugdurum dédié : déploiement `9f049f23-3d8a-46c3-9d92-0d55ae6b6fea`, version `8c3c453d-e462-4111-ac00-9d20dc239d97`, 100 % du trafic. Bindings : `AUTH_SECRET`, `CORS_ORIGINS`, `DB`, `ENVIRONMENT`; aucun gate ou secret de paiement.
- D1 `lugdurum-v3-dev`, vérifiée uniquement par SELECT/PRAGMA : 38 tables applicatives, schéma `0005`; commandes pro = 0, lignes = 0, documents = 0. `sync_operations` contient deux anciens `fee.upsert` confirmés, aucun write de commande pro n'est présent. Toutes les requêtes ont `rows_written=0` et `changed_db=false`.
- Le premier échec de health était uniquement un décalage de déploiement (.31 servie, .33 attendue). La relance `146651904748` est verte : HTTP 200, API `lugdurum-api-v3-dev.33`, `environment=development`, schéma `0005`, D1 `ready`.
- Aucun changement de `main`, production, Sheets ou Apps Script; aucun paiement ou coût. Gates de vente, commandes, clients et paiement fermés.


## Lot .44a — consultation des commandes professionnelles (en cours de validation)

- Candidat `7d0310cbaabe10748e8b0889f77aa36a3e4cf31a`. La page admin V3 lit, via le point d'accès Worker existant `GET /api/v3/core-data`, les collections paginées `commandes_pro`, `commandes_pro_lignes` et `documents`, en plus des clients et du catalogue déjà requis par le formulaire.
- Les données distantes sont mises en cache dans IndexedDB avec `preservePending`; hors ligne, la liste utilise les entités locales disponibles. Le rendu présente l'état, le client, les montants, les documents liés et les quantités déposées/vendues/reprises/facturées, avec recherche, filtre et pagination d'écran. Le Worker autorise ces tables à l'admin et les refuse explicitement aux vendeurs.
- La lecture locale des commandes/lignes est bornée à 5 000 lignes, conformément au plafond de `getAll` du store IDB. Les opérations locales ne sont pas marquées confirmées par la lecture.
- Aucun changement Worker, migration D1 ou déploiement pour .44a; aucun POST de commande, paiement ou gate n'a été effectué.
- CI V3 `47828181889` : **386/386 tests**, health HTTP 200, API .33, schéma 0005, D1 prête. E2E `47828181536` encore en cours à ce checkpoint; les étapes de quota et répétitions WebKit sont déjà vertes, le parcours Playwright multi-navigateur est en cours.


## Reprise autonome — résultat du lot .44a et suite immédiate (7 décembre 2026)

- La branche a été vérifiée au candidat .44a `2d0f47a405e489b597a54fe9433fed0dd504cd58`. PR #78 reste en brouillon; aucun changement de `main` ni de production.
- Run navigateur `47829714552` : **252/252 réussis**, couvrant WebKit iPhone, Chromium Android et Chromium desktop. Les tests de liste pro vérifient 12 commandes synthétiques, pagination, filtre d’état, recherche par ID et produit, compteurs V2 exacts, cache IndexedDB et refus vendeur sans lecture du répertoire. Le scénario offline ajoute et recharge localement une saisie historique sans POST métier.
- Run migration `47829714252` : **386/386**; health HTTP 200, `environment=development`, Worker .33, D1 migration `0005` prête. Runs vente rapide `47829714295` et Apps Script simulé `47829714298` verts. Smoke `47829714222` est marqué vert, mais ne compte pas comme preuve de login réel si le script a sauté faute de secrets synthétiques.
- Défaut transitoire du run `47828181536` : la page transmettait les noms SQL `commandes_pro` / `commandes_pro_lignes` à la façade API, qui attend `commandesPro` / `commandesLignes`. La page utilise désormais les alias canoniques API tout en conservant les noms SQL exacts pour les stores IndexedDB; fixture E2E et assertions mises à jour. Aucun appel n'a écrit dans D1.
- Le Worker .33 et ses bindings n'ont pas été modifiés pour .44a; aucun changement du schéma D1, aucune écriture métier, modification Sheets/Apps Script, paiement, dépense ou publication production.
- **Prochain jalon .44b** : implémenter sur cette page l'opération dépôt-vente complète en conservant la sémantique V2 : calcul du stock client depuis `quantite_deposee - quantite_vendue - quantite_reprise`, quantités par SKU et format, opérations distinctes, montant facturé uniquement sur les ventes, document `facture_a_creer` sans émission, et validation des retours/stock. Écriture atomique IDB d'abord; route Worker et D1 restent verrouillées par défaut. Ajouter tests de validation, idempotence, reprise offline, accès admin et SQLite; ne pas activer le gate.
- Continuer ensuite recettes/cuvées/ingrédients/matières, import/réconciliation V2→D1, couverture PWA des pages restantes, benchmarks comparables et stratégie de retour arrière. Mettre à jour les instructions et la matrice à chaque jalon pour qu'une nouvelle session reprenne sur la tête de branche sans reconstruire le contexte.


## Lot .44b — cycle de dépôt-vente V2 en V3 (validé, 7 décembre 2026)

- Code validé sur le commit `5d4f2913daf5e19c5ec66d43506cae985d2791ac`; PR #78 reste ouverte, en brouillon, sans merge.
- La page V3 calcule le stock net client/SKU depuis `quantite_deposee - quantite_vendue - quantite_reprise`. En 50 cL et en 20 cL détaillé, les ventes dérivent du comptage attendu/restant; les reprises sont limitées au restant et au stock connu. En 20 cL global, la vente reste agrégée sous `VIRT_20CL_MIXTE` et les réassorts sont saisis séparément par parfum. Le cas reprise seule reste refusé comme dans V2.
- Le bundle commande/lignes/document-placeholder est écrit atomiquement dans IndexedDB avec son opération idempotente. Le document éventuel reste `facture_a_creer`; aucun numéro, PDF, prestataire ou envoi de facture n'est généré. Le mode hors ligne n'appelle pas le Worker.
- Tests sur le commit code : migration **393/393** (`47841906502` relancé après déploiement), health HTTP 200, API `lugdurum-api-v3-dev.34`, schéma `0005`, D1 prête; navigateur **264/264** (`47841906423`) sur WebKit iPhone, Chromium Android et desktop. Vente rapide (`47841906468`) et Apps Script simulé (`47841907076`) réussis. Le premier E2E global comptait des fixtures préchargées; son assertion a été limitée au préfixe `CP_DEPOT_` avant le run vert.
- Worker de développement .34 déployé à 100 % : déploiement `81e4f9be-6cb6-463c-acd3-63a2b0bbb4df`, version `3727cc2e-fba7-47c9-89ec-cd65b2963c81`. Bindings relus : secret `AUTH_SECRET` conservé, D1 `lugdurum-v3-dev`, `ENVIRONMENT=development`, CORS limité à localhost. Les gates clients, commandes pro, ventes et paiements sont absents; aucun accès d'écriture pro n'est activé.
- Relecture Cloudflare D1 en lecture seule : migration `0005`, 38 tables applicatives; `commandes_pro`, `commandes_pro_lignes`, `documents` et opérations `pro-order.activity` = 0. La requête confirme `rows_written=0` et `changed_db=false`. Le smoke authentifié CI a été ignoré faute de secrets synthétiques; il ne compte pas comme preuve de login.
- Écart restant de parité .44b : V2 permet la création d'un nouveau client dans ce formulaire. V3 exige encore un client déjà synchronisé. À traiter au prochain lot sans ouvrir les gates; garder la dépendance client → commande explicite et la reprise offline.
- Aucun changement de production, Google Sheets, Apps Script, main ou D1 métier; aucun paiement ni coût.

## Lot .44c — création inline de client et dépendance de synchronisation (code en préparation, validations à exécuter)

- La page dépôt-vente réutilise les 19 colonnes exactes de `clients`, avec les valeurs `type_client` et `statut` de l'écran Clients V3. L'identifiant frontend suit le format existant `CLI_<UUID>`; un SIRET normalisé détecte un client déjà présent dans le cache et réutilise sa fiche au lieu d'en créer une seconde.
- Le client neuf est persisté en IndexedDB comme `client.upsert`; l'activité dépôt est écrite avec `depends_on_operation_id` et une révision locale client à 0. Cette dépendance est validée dans une transaction IndexedDB et reste locale au navigateur.
- Le client n'est pas synchronisé implicitement au moment de l'enregistrement du dépôt. Une reprise explicite tente le client d'abord; tant que celui-ci n'est pas confirmé, aucune requête d'activité dépôt n'est envoyée. Après confirmation, le module de synchronisation prend la révision réellement relue dans IndexedDB au lieu de transmettre le 0 enregistré à l'origine.
- Les tests ajoutés couvrent la création inline, le SIRET déjà connu, le client en attente de confirmation, la conservation après rechargement hors ligne et le blocage du vendeur. Les suites CI de ce candidat restent à exécuter; aucun résultat de test .44c n'est encore acquis.
- Vérification réelle avant ce lot : branche à `a5bcd8fdd14e7acfd65a4d3793fd82ab22c5ad17`; Worker `lugdurum-api-v3-dev` .34 actif à 100 % (déploiement `81e4f9be-6cb6-463c-acd3-63a2b0bbb4df`, version `3727cc2e-fba7-47c9-89ec-cd65b2963c81)); `ENVIRONMENT=development`, D1 `lugdurum-v3-dev`, gate client absent. Les lectures D1 `schema_versions` montrent 0001–0005; SQLite contient 38 tables applicatives hors table Cloudflare `_cf_KV`. Les comptes des commandes pro, lignes, documents et opérations `pro-order.activity` sont à 0; les requêtes ont `rows_written=0` et `changed_db=false`.
- Aucun changement du Worker, du schéma/D1, de `main`, de la production, de Sheets ou d'Apps Script; aucun paiement ni coût. PR #78 reste ouverte, en brouillon.

## Reprise autonome — instruction à la prochaine session

1. Lire ce journal, le contrat API, la matrice et la PR #78. Inspecter la tête réelle de `work/lugdurum-v3-indexeddb-d1`; ne pas repartir du SHA précédent si la branche a avancé.
2. Exécuter les workflows CI déclenchés par le commit .44c. Corriger les échecs, puis noter le SHA exact et les résultats de suites avant de déclarer le lot validé. Les erreurs de smoke d'authentification ignorées faute de secrets synthétiques ne valent pas preuve de login.
3. Garder `CLIENTS_WRITE_ENABLED`, `PRO_ORDERS_WRITE_ENABLED` et tous les autres gates métier fermés. Ne pas lancer de mutation métier D1 pour contourner ces garde-fous.
4. Après .44c, prendre le prochain domaine incomplet de la matrice : recettes/cuvées/ingrédients/matières premières, import/réconciliation V2→D1, événements/journées/missions, frais/clôture/vente et documents. Continuer à couvrir offline, permissions, reprise et cohérence des révisions.
5. Actualiser régulièrement ce journal, la matrice, le contrat API et le corps de PR #78. La PR reste en brouillon et non fusionnée; ne publier aucune production. Seule la validation humaine de mise en production est conservée.

## Reprise autonome — correction .44c (7 décembre 2026)

- Tête réelle de PR #78 : `0e32de35a659a98a554ff91185a90cf7ed04c719`; PR toujours ouverte et en brouillon.
- L'exécution navigateur `47852441032` a échoué car `renderPendingActivity()` appelait `currentSession()`, symbole absent du module. L'erreur affectait aussi les scénarios .44b qui rendaient une activité en attente; ce n'était pas un défaut des écritures IndexedDB.
- Correction poussée : définition d'un helper `currentSession()` qui lit `window.LugdurumV3Auth.getSession()`, puis réutilisation pour l'affichage de l'état hors ligne et les tentatives de reprise. Commit : `0e32de35a659a98a554ff91185a90cf7ed04c719`.
- Le lot .44c reste en validation jusqu'à réussite de la matrice navigateur sur cette tête. Les validations .44b, la migration D1 et la vérification du Worker .34 restent acquises; aucune nécessité technique ne justifie de les répéter pour ce changement frontend.
- Reprise suivante : relever les Actions déclenchées par `0e32de3`, corriger les éventuels nouveaux échecs, puis inscrire les résultats réels et le SHA final. Ne pas fusionner ni déployer en production.


## Relevé D1 avant migration du domaine production (7 décembre 2026)

Lecture seule du compte Cloudflare Lugdurum (`lugdurum@gmail.com`), base `lugdurum-v3-dev` (`9d65d0be-1e1b-440a-8c37-fa927956800a`) : les neuf tables `recettes`, `recettes_ingredients`, `ingredients`, `cuvees`, `cuvees_ingredients_reels`, `matieres_premieres`, `matieres_lots`, `cuvees_matieres_consommees` et `mouvements_matieres` sont actuellement vides. Réponse D1 : `rows_written=0`, `changed_db=false`. Les tables existent, les noms d'alias/API et les stores IndexedDB sont présents; la synchronisation métier et l'import source restent à construire. Ce relevé n'a modifié aucune donnée.

- Vérification croisée du classeur source en lecture seule : les mêmes neuf onglets ne contiennent que leurs lignes d'en-tête. Le constat `0` dans D1 ne représente donc pas une absence de reprise de lignes existantes; aucun import de données production n'est requis pour l'état observé, mais les écrans, écritures, calculs et tests restent à migrer.


## Validation finale .44c — 7 décembre 2026

- Correctif session/rendu dans `docs/pro-deposit-v3.js`, commit code `0e32de35a659a98a554ff91185a90cf7ed04c719`. Le bug `currentSession()` absent qui bloquait le rendu d'une opération pending est corrigé.
- Navigateur **273/273** (`47854496068`) sur WebKit iPhone, Chromium Android et desktop; y compris test de quota WebKit et répétition cinq fois de la conservation offline et cinq fois de la reprise de file après réouverture.
- Tests métier/fondations **395/395**; health HTTP 200, API `lugdurum-api-v3-dev.34`, `environment=development`, schéma D1 `0005`, base prête (`47854495936`). Vente rapide `47854495957` et Apps Script simulé `47854496614` réussis.
- Smoke préproduction `47854496049` marqué vert en lecture seule, mais login synthétique ignoré faute de secrets de connexion Actions; aucune preuve de login réel n'est revendiquée.
- PR #78 reste ouverte, en brouillon, non fusionnée. Aucun déploiement Worker pendant .44c, aucun changement de production, Sheets, Apps Script ou écriture métier D1; aucun paiement ni dépense.

## Reprise autonome — prochain lot .45

1. Inspecter la tête réelle de la branche et conserver PR #78 en brouillon. .44c est validé sur le commit code `0e32de35a659a98a554ff91185a90cf7ed04c719`; la branche peut ensuite avancer par checkpoints de documentation.
2. Commencer le domaine recettes/cuvées/ingrédients/matières premières. Les neuf onglets source observés sont en-tête seuls et les neuf tables D1 dev ont 0 ligne; l'import n'a actuellement aucune ligne métier à reprendre.
3. Implémenter les aperçus admin mobile-first dans IndexedDB, lecture `core-data` V3 sans fallback Apps Script, création/duplication de recette avec ses ingrédients, calcul par litre, production/cuvée, coûts spécifiques, lots de matières, mouvements et consommation de cuvée.
4. Ajouter un contrat Worker spécialisé et allowlisté pour les bundles de production : validation des colonnes source exactes, révisions optimistes, idempotence, audit `change_log`, transaction atomique; gate `PRODUCTION_WRITE_ENABLED` absent par défaut. Couvrir les parcours avec fixtures synthétiques, permissions et reload offline. Ne pas faire d'écriture métier D1 tant que la chaîne synthétique n'est pas validée.
5. Après ce domaine, reprendre les autres lignes partielles de la matrice : import/réconciliation V2→D1, événements/journées/missions, vente/frais/clôture/documents, benchmarks comparables, PWA hors ligne et retour arrière. Mettre à jour journal, matrice, contrat et corps de PR pendant le travail; ne pas fusionner ni publier.


## Lot .45a — endpoint production .45 (7 décembre 2026)

- Nouveau `POST /api/v3/sync/production` sur la branche : bundles `recipe`, `cuvee`, `materials`, tables strictement allowlistées, validation des colonnes inventoriées, contrôle de rôle admin, révisions optimistes, idempotence et journal `change_log` dans un batch atomique. Limites : 192 Kio / 40 lignes. Le gate `PRODUCTION_WRITE_ENABLED` est obligatoire et absent par défaut.
- Tests SQLite synthétiques : gate fermé sans mutation, création atomique d'une recette + ingrédient, rejeu idempotent, conflit révision et relation invalide; **398/398 tests métier** dans `47859373981`. Workflow ventes rapides `47859373899` et simulation Apps Script `47859373743` verts. Smoke `47859373726` ne prouve pas un login réel faute de secrets synthétiques.
- Worker `lugdurum-api-v3-dev` .34 et D1 0005 restent inchangés. Aucun déploiement, aucune écriture D1 Cloudflare, aucun changement Sheets/Apps Script/production, paiement ou dépense. Le navigateur `47859373706` est terminé : 273/273 E2E réussis, y compris les répétitions hors ligne WebKit iPhone et la reprise après réouverture.
- Restant .45 : ajouter `production.save` à la file de synchronisation, persistance atomique IndexedDB des bundles et confirmation locale des révisions; créer les aperçus mobile-first recettes, historique/versionnage, production/cuvées et matières/lots; tests offline et régression. Garder gate fermé jusqu'à validation de la chaîne synthétique.
- Les onglets Google Sheets sources et tables D1 restent vides; aucun import de données métier n'est à effectuer pour l'état observé.
