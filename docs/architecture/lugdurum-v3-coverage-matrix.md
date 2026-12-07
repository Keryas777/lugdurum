## Dernier checkpoint vérifié — 7 décembre 2026

PR #78 reste ouverte, en brouillon et non fusionnée. Code applicatif courant : `e34dd42636e37c32d189a0a243bfc6347b802bb6`; dernier commit documentation : `dd9445991054a2fa46a89bf625d17249433eed1a`. Aucun changement de `main`, production ou Pages.

Worker `lugdurum-api-v3-dev` du compte Cloudflare Lugdurum : version #37 / API `.38`, déploiement `03cd787b-fe51-4cdc-8c15-b98679c810c6`, 100 %. Les bindings dev sont conservés; `IMPORT_WRITE_ENABLED` est absent. D1 `lugdurum-v3-dev` est au schéma `0006`, 35 tables. Elle contient 11 lignes métier synthétiques, trois imports synthétiques terminés et aucun reçu de lot; aucune donnée Google Sheets réelle n'a été importée.

L'import comporte désormais un préflight fail-closed, des lots typés, une route d'application admin/dev gated, des reçus idempotents et un statut avec décomptes, ainsi qu'un CLI qui exige un préflight réussi et une confirmation explicite. Aucun test D1 d'import n'a été exécuté cette session. Aucun export réel, import réel, rollback ou réconciliation exhaustive n'est validé.

Sur le commit précédent `0bcb67f7...`, la suite migration a donné 422/424 : les deux échecs de test (version API attendue et variable de schéma manquante) sont corrigés en `e34dd426...`. La suite, le smoke et le navigateur vendeur ont été relancés sur ce code; lire leurs conclusions avant de les qualifier de réussis. Le smoke précédent ignorait l'authentification parce que les identifiants synthétiques manquaient. Les corrections du parcours stock ont passé les étapes de répétition WebKit iPhone; la matrice multi-navigateur était encore en cours.

## Légende

- **Validé — aperçu/local** : comportement migré et couvert par tests, disponible uniquement dans le mode V3 de prévisualisation. Cela ne signifie pas que les écritures sont ouvertes pour les vendeurs.
- **Partiel — service/test** : contrat ou service Worker/IDB présent et testé, mais le parcours V3 complet ou une preuve D1 bout en bout manque.
- **À migrer** : le module dépend encore de V2 ou ne possède pas encore de parcours fonctionnel V3.
- **Verrou intentionnel** : garde-fou conservé; ne pas ouvrir sans tests synthétiques contrôlés en D1 de développement.

## Matrice

| Domaine V2 | Couverture V3 vérifiée | État | Reste nécessaire |
|---|---|---|---|
| Modèle Sheets et clés métier | Schéma D1 initial généré à partir des tables/colonnes observées; migrations 0002–0005; tests de génération déterministe. | Partiel — schéma | Vérifier toute la sémantique et les données historiques avant import; contrôler les doublons et les colonnes homonymes. |
| Authentification et rôle | Clé opérateur échangée contre un JWT; stockage du condensat uniquement dans D1; rôle vendeur/admin contrôlé par le Worker; jeton non persisté dans le navigateur. | Validé — aperçu/local | Préparer le provisionnement et le renouvellement/rotation des credentials pour l'usage réel. |
| IndexedDB, caches, file et idempotence | Stores métier, cache lié à l'utilisateur/journée, opérations pendantes, baux et reprise; tests d'atomicité, quota et rechargement. Version IDB 3 inclut l'audit d'annulation. | Partiel — modules migrés | Vérifier tous les modules encore V2 et la compatibilité/migration des données des navigateurs existants. |
| Accueil et contexte vendeur | Lecture authentifiée des données d'accueil, sélection de journée, contexte évènement/stock et objectif collectif. | Validé — aperçu/local, lecture | Raccorder les actions métier et l'offline; l'accueil V2 reste le défaut. |
| Objectifs collectifs | Configuration D1, projection Worker et affichage V3; paliers et dates de Noël. | Validé — lecture/aperçu | Couvrir l'administration et la mise à jour de configuration dans l'interface V3. |
| Inscriptions et évènements | Lecture V3, édition de plans évènement et contrat Worker avec contrôle d'accès. | Partiel — aperçu/service | Parcours complet de création/édition, reprise offline, calendrier et rapprochement; l'écriture reste verrouillée. |
| Évènements confirmés et journées réelles | Relations distinctes conservées : `journees_vente.mission_id` = évènement; `stock_mission_id` = stock partagé. Plans de journées disponibles côté Worker. | Partiel — service/test | Valider la gestion complète des journées multi-évènements et la reprise de conflits en préproduction synthétique. |
| Missions de stock, préparation et report | .37 : Worker crée une mission, rattache des journées entre évènements, accepte le report sans mouvement et les mouvements `REAPPROVISIONNEMENT`; l'UI V3 garde la préparation en file IndexedDB et le shell offline. Le mode report sélectionne seulement les nouvelles journées; le réapprovisionnement sélectionne la journée d'entrée et exige une seule cible. Les corrections .4bcc/.1141 gèrent démarrage et doublons SKU; .7ff corrige la sélection de report/réapprovisionnement. Six scénarios E2E présents; ancien run `47898694751` a échoué sur les cas de sélection et service worker; correctif soumis au run `47899751487`.
| Vente rapide — bouteilles | Catalogue, formats 20/50 cL, tarifs, quantité, panier et cache de sept jours en mode V3 local. | Validé — aperçu/local | Finaliser parcours quotidien et accès depuis toutes les journées affectées. |
| Vente rapide — offres et coffrets | Offres D1, coffrets 3×20 et 6×20, suppléments par parfum, partage des centimes et lignes/mouvements par SKU. | Validé — aperçu/local | Confirmer sur le flux Worker/D1 après test de vente synthétique contrôlé. |
| Vente rapide — cadeaux et remises | Ligne cadeau 20 cL à 0 €, remise globale en centimes, motif, brut/net et vérification du total. | Validé — aperçu/local | Confirmer les mêmes invariants dans la synchronisation réelle D1. |
| Vente rapide — paiement espèces/chèque/CB externe/MIXTE | Répartition exacte au centime; confirmation de CB déjà encaissée à l'extérieur; aucune donnée de carte collectée. | Validé — aperçu/local | Vérifier persistance et clôture côté Worker sans marquer une transaction non synchronisée comme confirmée. |
| Vente et mouvements dans D1 | POST /api/v3/sync/sales vérifie l’authentification, le contexte, la révision, le stock atomique et l’idempotence. | Partiel — service/test; verrou intentionnel | L’activation temporaire du gate SALES_WRITE_ENABLED a été rejetée par la revue automatique. Garder le gate fermé; poursuivre les tests isolés SQLite/Worker. Aucune écriture de vente D1 préproduction n’est validée. |
| Tentatives SumUp | Brouillon persistant IDB; routes Worker de création/vérification; l'enregistrement du ticket attend un succès vérifié. Les tests utilisent des réponses simulées. | Partiel — service/test; aucun paiement réel | Tester uniquement avec credentials de test officiels si disponibles et autorisés; ne jamais ouvrir un terminal ou utiliser un compte marchand réel pendant cette mission. |
| Paiement MIXTE — remboursement après refus SumUp | Lot .34 : confirmation explicite, journal IDB atomique, opération `payment.cancel`, audit D1 append-only; migration 0005 déployée. | Validé — code/tests; verrou intentionnel | Faire un test serveur purement synthétique si nécessaire; flag `PAYMENT_CANCELLATIONS_WRITE_ENABLED` absent, aucune annulation réelle. |
| Frais | Page V3 opt-in, cache IDB et opération en file; endpoint de synchronisation avec idempotence. Un test antérieur de 0 € sur jour synthétique a été annulé. | Partiel — aperçu/service/test | Terminer les cas offline, édition/annulation et contrôle en clôture; garder `BUSINESS_WRITE_ENABLED` absent après chaque test. |
| Clôtures de journées | .39–.40 : calcul, cache scoped et reprise locale après reload. .41 : shell de clôture versionné précaché; après login/lecture en ligne, la page reprend son cache et la file locale au reload réellement hors ligne. E2E final 231/231 sur WebKit iPhone, Chromium Android et desktop; les trois scénarios V3 de clôture passent sur chaque navigateur. | Partiel — aperçu et offline local validés; synchronisation D1 verrouillée | Migrer les autres pages hors ligne et compléter les cas de synchronisation/conflit avant toute activation serveur. |
| Dashboard ventes et statistiques | Résumé annuel et détails D1 réservés à l’admin; 12 mois, agrégats jour/évènement (plafond 400) et produits (plafond 100), avec fallback des tickets/coffrets historiques; aperçu local admin. | Partiel — service et aperçu | Comparer les filtres et montants avec V2 sur des jeux historiques contrôlés; compléter les filtres et états détaillés. |
| Clients | .42 validé : page admin opt-in, lecture D1 paginée, cache IndexedDB qui préserve les opérations pendantes, création/modification/archivage/réactivation locales, refus vendeur sans lecture du répertoire, shell PWA dédié et reprise après reload hors ligne. CI navigateur `47813771995` : 240/240 sur WebKit iPhone, Chromium Android et desktop. `client.upsert` est journalisé localement et le Worker .31 garde son gate absent; aucun write D1 client n'est autorisé. | Validé — aperçu, cache IDB et offline local; écriture D1 verrouillée | Gérer plus tard l'arbitrage de conflit/révision dans l'UI avant ouverture du gate; conserver les changements locaux en attendant. |
| Commandes professionnelles et lignes | .43 historique local; .44a lecture admin paginée; .44b dépôt/réassort/ventes/reprises et facture-placeholder; .44c validé : création inline client, SIRET normalisé, dépendance locale client→activité, reprise après rechargement offline et blocage vendeur. CI finale : 273/273 E2E (`47854496068`), 395/395 métier + health Worker .34 / D1 0005 (`47854495936`). | Partiel — IndexedDB testé, writes D1 gated et non activés | Poursuivre documents/facturation, conflits/révisions, synchronisation admin, événements/journées/missions puis fin de migration.
| Documents et facturation | .43 : référence locale/synchronisable d'une facture historique associée à une commande déjà facturée; aucun PDF généré, document envoyé ou prestataire appelé. Worker vérifie le numéro unique et l'égalité des montants HT/TTC à TVA 0 %. | Partiel — référence historique seulement; gate fermé | Migrer le cycle documentaire complet, pièces PDF existantes et statuts; prévoir ultérieurement une intégration officielle. Ne pas revendiquer une conformité ou un agrément inexistant. |
| Recettes, cuvées et ingrédients | .45b : bundles IDB atomiques. .46a : pages de lecture/cache et créations locales. .46b : Worker SQLite vérifié pour recette, cuvée, ingrédients et révisions; CI 412/412 sur son commit. Les pages .46a restent des aperçus locaux et ne postent pas les opérations. Le Worker .38 est déployé; `PRODUCTION_WRITE_ENABLED` reste absent. | Partiel — interface locale; synchronisation centrale verrouillée | Terminer l’E2E mobile/offline et déployer le Worker candidat .36 en préproduction, gates fermés; puis poursuivre import et réconciliation historiques. |
| Matières premières et lots | .46a : création locale atomique matière + lot + mouvement d’achat; consommations de cuvée en IndexedDB. .46b : Worker SQLite vérifie les liens matière/lot/achat, le mouvement négatif de consommation, le stock résiduel et la révision optimiste. Le Worker .38 est déployé gates fermés; aucun POST métier distant n'est validé. | Partiel — interface locale et API candidate | Terminer l’E2E mobile/offline; poursuivre réapprovisionnement/archivage, conflits et réconciliation V2. |
| Référentiels/listes | Tables de schéma disponibles. | Partiel — schéma | Migrer administration et validation des valeurs sans perdre l'ordre ni fusionner les doublons historiques. |
| Offline/PWA | .46a ajoute les quatre shells production au service worker partagé; la page l’enregistre après lecture authentifiée Worker. Les données métier restent en IndexedDB, jamais dans le cache HTTP. E2E de production corrigé sur le HEAD actuel, CI navigateur en cours. | Partiel — shells Clôture, Clients, commande pro et production en candidat | Valider le cache Worker sur les trois navigateurs, la reprise IDB après reload, le quota et le renouvellement d’auth offline; l’authentification hors ligne reste limitée au profil préalablement validé. |
| Import, historique et rapprochement V2→D1 | Préflight fail-closed, lots typés (max. 50 lignes/256 Kio), route Worker admin/dev gated, reçus fingerprintés idempotents, statut et CLI protégé par rapport réussi + confirmation exacte. Tests de route dans la suite V3; aucun test D1 réel de bout en bout n'est encore exécuté. | Partiel — chaîne d'application amorcée | Export Sheets en lecture seule; rapport complet de clés/références/conflits; appliquer des lots sans écrasement; vérifier comptes et contenu; ajouter rollback/reprise; réconcilier avant toute ouverture production. |
| Sécurité, CORS et séparation prod/dev | Origines localhost seules; secrets côté Worker; aucun fallback Apps Script depuis les pages V3; V2 reste par défaut. Routes métier protégées par flags. | Validé — configuration relue | Maintenir séparation stricte jusqu'à validation de production; auditer chaque nouvelle route et éviter d'exposer des données sensibles. |
| Performance et retour arrière | Le health Worker ne fait qu'une lecture D1 et CI mesure la santé; aucun benchmark comparable V2/V3 n'est établi. | À mesurer/documenter | Mesurer les parcours représentatifs sur données synthétiques; définir seuils, réversibilité du schéma et procédure de rollback. |

## Lot .42 — interface Clients V3 et reprise offline (7 décembre 2026)

- Code/test au checkpoint : `e5dd7b5767f0f9ad255102b79b450a73b5514724`. Page `docs/clients-v3.html`, styles et logique séparés; accessible uniquement depuis localhost avec `?backend=v3`.
- Le répertoire est réservé aux administrateurs. Une lecture V3 paginée obtient les champs exacts de `clients`, met le cache IndexedDB à jour en préservant les lignes locales en attente et conserve les révisions serveur. Aucun accès au Worker n'est tenté pour un rôle vendeur.
- Création, édition, archivage et réactivation sont enregistrés d'abord dans une transaction IDB avec un `client.upsert` idempotent. Le payload inclut uniquement les 19 colonnes exactes de l'onglet; aucun champ technique local n'est envoyé. Une réponse `client_write_disabled` garde la fiche et l'opération localement, sans prétendre à une confirmation D1.
- L'identité hors ligne V3 s'applique à chaque page locale explicitement configurée en V3; aucun JWT ou clé n'est enregistré. Le service worker dispose d'un cache Clients distinct et de ressources statiques autorisées; les appels Worker restent réseau uniquement. `pwa.js` préserve les caches V3 lors du nettoyage générique.
- Scénarios Playwright ajoutés dans `tests/e2e/v3-clients-preview.spec.cjs` : lecture D1 simulée + verrou d'écriture, refus vendeur sans lecture, puis reload/saisie hors ligne. Le run `47812360697` termine à 239/240; l'unique échec WebKit vient du service worker actif pendant le scénario API simulé, lequel a laissé passer un token synthétique vers le Worker réel (refusé `invalid_token`, sans écriture). Le service worker est maintenant limité au scénario offline; run correctif `47813771995` en cours.
- Contrôles de fondations run `47812360691` : **377/377**, health HTTP 200, Worker `.31`, D1 `0005` prête. Vente rapide `47812360749` et simulation Apps Script `47812360815` vertes.
- Relecture via la connexion Cloudflare Lugdurum uniquement : Worker `lugdurum-api-v3-dev`, déploiement `9f4e45dc-4218-4bb4-86eb-2fcc38f95252` à 100 %; bindings `AUTH_SECRET`, `CORS_ORIGINS`, `DB`, `ENVIRONMENT`, aucun `CLIENTS_WRITE_ENABLED`. D1 `lugdurum-v3-dev` : 38 tables, schéma `0005`, 0 client, 0 commande, 0 document; SELECT uniquement, `rows_written=0`, `changed_db=false`.
- Aucun changement de production, Google Sheets ou Apps Script; aucune mutation métier, aucun paiement ni coût. L'interface locale appelle uniquement les données V3 de développement.
- **Suite** : terminer et relire le run navigateur, corriger les défauts, puis poursuivre commandes professionnelles/lignes et documents. Ensuite recettes/cuvées/ingrédients/matières, import/réconciliation, mesure de performance et retour arrière.

## Lot .41 — shell de clôture V3 hors ligne validé (7 décembre 2026)

- Code/test final : `7e980b6db7390d00adc6d0be0338b2b8a604a3ef`; le checkpoint de journalisation antérieur à cette mise à jour est `899012416e226ed6fb9b458da9db65454a71df62`.
- Le service worker de clôture est enregistré après un login et une lecture Worker réussis. Il précache les seules ressources statiques autorisées, réseau d'abord avec fallback cache, sans mettre en cache les données métier, credentials ou appels API.
- E2E navigateur final run `47806294752` : **231/231** réussis sur WebKit iPhone, Chromium Android et Chromium desktop. Les trois scénarios de clôture V3 (calcul/file locale, cache scoped hors ligne, shell PWA + reload hors ligne) passent sur les trois profils. Le login et la lecture précèdent l'installation; après la coupure réseau, le test ne constate aucune requête Worker et la clôture reste non confirmée.
- Le même run répète le test de quota WebKit une fois, le cas d'agrégat offline cinq fois et la reprise de file cinq fois; tous passent.
- Contrôles de migration run `47806294714` réussis : **374/374 tests** et health HTTP 200, `environment=development`, API `.30`, schéma `0005`, D1 prête. Vente rapide `47806294644` et simulation Apps Script sans écriture `47806294640` réussies.
- Le smoke `47806294689` est vert mais ignore l'authentification faute de secrets synthétiques configurés; aucune authentification réelle n'est démontrée.
- Relecture Cloudflare read-only sous le profil `lugdurum@gmail.com` : Worker `lugdurum-api-v3-dev` à 100 %, D1 `lugdurum-v3-dev`, 38 tables applicatives, schéma `0005`; `rows_written=0`, `changed_db=false`. Bindings visibles : `AUTH_SECRET`, `CORS_ORIGINS`, `DB`, `ENVIRONMENT`; aucun gate métier/paiement ni secret SumUp.
- Aucun changement du Worker ou D1 n'a été fait pour .41; pas d'écriture métier, de déploiement, de paiement, de modification de production, Google Sheets ou Apps Script.
- **Suite autonome** : commencer les parcours clients/commandes/documents, puis recettes/cuvées/matières; poursuivre import/réconciliation V2→D1, tests de performance comparables et procédure de rollback. L'ensemble reste incomplet; maintenir tous les gates d'écriture fermés.

## Preuve historique antérieure au lot .41 — .39 et .40 (7 décembre 2026)

- .39 : run V3 `47794849949` 373/373; navigateur `47794850095` 228/228; Worker .30 / D1 0005.
- .40 final `8145f5810f2a2b53707699ffdfa466167d9f2eb9` : V3 `47800091399` 374/374; navigateur `47800091395` 231/231. Les tests couvrent la reprise d’identité locale et de cache après reload, sans JWT ni requête Worker en mode hors ligne. Vente rapide `47800091428` et Apps Script simulé `47800091403` réussis.
- Smoke `47800091389` ignoré par manque des secrets synthétiques; pas de preuve d'authentification réelle.
- Compte Cloudflare vérifié par `whoami`: profil `lugdurum@gmail.com`. Worker `lugdurum-api-v3-dev`, D1 `lugdurum-v3-dev`. Lecture SQL constate 38 tables applicatives, schéma 0005, `rows_written=0`, `changed_db=false`. Health du Worker 200 / development.
- Aucun write D1/métier, déploiement, clôture serveur ou paiement pour .40. Gates fermés.
- Le rechargement de l’E2E utilise le serveur local pour les ressources statiques. Le service worker actuel ne cache pas ces ressources; une PWA fermée puis rouverte sans réseau ne peut donc pas encore être considérée validée.
- Prochain jalon .41 : cache hors ligne versionné du shell V3 nécessaire et E2E sur PWA réellement sans réseau; ensuite migration des autres modules, import/réconciliation, benchmark et rollback.

## Preuves initiales — lot .36 (historique)

- Mise à jour .36 : endpoint dashboard-summary et aperçu local sont dans la PR. V3 47779512394 réussit après déploiement du Worker .28 : 373/373 tests; health API .28, schéma 0005, D1 prête. La validation navigateur 47779512258 est terminée : 222/222 tests réussis sur les parcours quota/offline/reprise et les contextes WebKit iPhone, Chromium mobile et desktop. Les workflows vente rapide 47779512184 et Apps Script simulé 47779512337 sont également verts.
- Worker de développement .28 déployé à 100 % le 7 décembre : déploiement 626055aa-5df7-4bfa-ab33-ca10334bea1d, version 57194d9c-790b-4f58-8c11-7287860aa8af. Bindings relus sans valeur : AUTH_SECRET, CORS_ORIGINS, DB, ENVIRONMENT; secret listé : AUTH_SECRET seul.
- D1 relue après déploiement : migration 0005; 38 tables non internes, 40 tables au total en comptant _cf_KV et sqlite_sequence. Le contrôle confirme 0 ligne TEST_DASH_%, 0 tentative et 0 annulation SumUp, rows_written=0. Le nouvel E2E utilise uniquement SQLite locale.
- Le job smoke authentifié 47779512168 est success parce qu’il saute le script quand les secrets d’Actions sont absents; il ne constitue pas une authentification réelle à la préproduction.
- L’activation du gate temporaire de vente SALES_WRITE_ENABLED=true a été rejetée par la revue automatique : le niveau d’autorisation préproduction général ne couvrait pas le déverrouillage de cette écriture. Aucun changement n’a été fait; aucune transaction test n’a été écrite dans D1.



- Code applicatif testé : `3651804571663f11e640980aed2b9a21b3a27df8` — 371/371 tests Node V3, 216/216 tests Playwright, workflows vente rapide et Apps Script simulé réussis. Le commit `e445ef2db3e4f5d2fe2b8965377e1fd718b02aae` ne change que le contrôle de santé.
- Workflow de santé après déploiement : run `47771942730` réussi; health HTTP 200, `environment=development`, API `lugdurum-api-v3-dev.26`, schéma `0005`, D1 prête.
- Sur le commit `e445ef2db3e4f5d2fe2b8965377e1fd718b02aae`, le contrôle suit automatiquement la dernière migration versionnée. Runs terminés : V3/santé `47771942730`, vente rapide `47771942731`, Apps Script simulé `47771942750`, navigateur `47771942745`; ce dernier termine à 216/216.
- Préproduction D1 : 38 tables applicatives, schema 0005, 0 tentative SumUp, 0 annulation; fixture synthétique existante intacte. Dernière lecture : `rows_written=0`. Les seules écritures de cette reprise furent la migration DDL 0005 et sa ligne de version; aucune ligne métier ou de paiement n'a été créée.
- Worker `lugdurum-api-v3-dev` .26 à 100 %; bindings uniquement `AUTH_SECRET`, `CORS_ORIGINS`, `DB`, `ENVIRONMENT=development`; aucun gate de vente/métier/paiement ni secret SumUp ajouté.
- La matrice ne déclare pas la migration complète. Les états « validé » des pages V3 désignent l'aperçu local et les tests qui y sont explicitement associés; ils ne signifient pas une bascule de production ni l'autorisation d'écritures réelles.

## Fichiers de référence

- Contrat API : [`lugdurum-v3-api-contract.md`](lugdurum-v3-api-contract.md)
- État de migration et instructions de reprise : [`lugdurum-v3-migration-status.md`](lugdurum-v3-migration-status.md)
- Inventaire exact des onglets observés : [`lugdurum-v3-sheets-inventory.md`](lugdurum-v3-sheets-inventory.md)
- Tests : `tests/v3-*.test.cjs`, `tests/e2e/*v3*.spec.cjs`
- Schéma : `db/migrations/*.sql`


## Lot .43 — saisie des historiques professionnels (7 décembre 2026)

- Tests sur le candidat `3f559407a14ac6ffcfd90101d7ccf561151b57dd` : migration V3 **386/386**, navigateur **249/249** sur WebKit iPhone, Chromium Android et desktop; vente rapide et vérification Apps Script simulé réussies.
- Worker `lugdurum-api-v3-dev` déployé en préproduction en .33 (version `8c3c453d-e462-4111-ac00-9d20dc239d97`, 100 %), bindings limités à `AUTH_SECRET`, `CORS_ORIGINS`, `DB`, `ENVIRONMENT`; gates fermés. Health après déploiement : run `47823265283`, job `146651904748`, HTTP 200, API .33, schéma 0005, D1 prête.
- D1 relue sans mutation : version 0005, 38 tables applicatives, commandes pro/lignes/documents à 0. Le lot ne démontre pas encore l’écriture métier réelle et la migration est toujours incomplète.
- Prochain jalon : .44, cycle de vie et consultation complète des commandes professionnelles; aucun gate à ouvrir, aucun paiement, aucune modification de production/Sheets/Apps Script.


## Lot .44a — consultation des commandes professionnelles (7 décembre 2026)

- Page V3 admin : appels paginés existants `core-data` vers commandes, lignes et documents; stockage IndexedDB avec préservation des opérations locales, recherche client/commande/document/SKU, filtre d'état et pagination visuelle.
- Le Worker .33 autorise ces collections aux administrateurs et bloque leur lecture aux vendeurs; aucune route ni écriture D1 ajoutée. Cache IDB borné à 5 000 lignes par collection.
- Migration V3 run `47828181889` : 386/386 et health .33 / schéma 0005 verts. E2E run `47828181536` en cours à ce checkpoint.


## Lot .44a — consultation professionnelle validée (7 décembre 2026)

- Candidat .44a `2d0f47a405e489b597a54fe9433fed0dd504cd58`; E2E `47829714552` : **252/252** WebKit iPhone, Chromium Android et desktop; tests de base `47829714252` : **386/386**, health .33 / D1 0005.
- La page lit `commandesPro`, `commandesLignes` et `documents` par pagination de `core-data`, puis les conserve sous les noms de stores exacts `commandes_pro`, `commandes_pro_lignes`, `documents`. Les lectures admin n'exposent pas ces tables aux vendeurs; aucune route d'écriture n'est ajoutée.
- Le filtre, la recherche et la pagination UI sont vérifiés sur données synthétiques uniquement; les colonnes de quantité restent celles de V2. Un E2E initial a révélé l'incompatibilité entre alias SQL et alias de la façade API; le correctif est inclus et passé dans le run final.
- Le cycle de dépôt-vente reste partiel : créer l'opération de stock/vente, vérifier le stock disponible et sa clôture, réconcilier les factures et gérer les conflits. Aucun write métier D1 n'a été fait.
