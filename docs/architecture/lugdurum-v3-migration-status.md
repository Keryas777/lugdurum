## Point de reprise — 15 décembre 2026 — navigateur #773 — PR #78

- Branche `work/lugdurum-v3-indexeddb-d1`; code qualifié sur `2ceab857e6e1ca8c4f33ac7e7e5ea2913b84c164`. Le HEAD documentaire courant est consultable sur la PR #78; `main` est `53af26698073c2655606f8e4724a8a53a39221d3`. Le commit de fusion `2ceab85` reprend les sept commits de #104; la branche est à jour sur `main` (0 commit en retard). PR #78 reste ouverte, en brouillon et non fusionnée.
- Le rattrapage #104 ajoute les stats horaires V2, leur entrée Dashboard et leurs tests. La branche conserve les fichiers V2 reçus de `main`; l’équivalent V3 (agrégat Worker/D1, écran IndexedDB hors ligne et entrée Dashboard V3) demeure présent. Les trois tests unitaires V2 ont été exécutés dans le contrôle de fondation.
- Workflow navigateur #773 : toutes les étapes sont vertes. Suite finale : **390/390** scénarios réussis sur WebKit iPhone, Chromium Android et Chromium desktop. Contrôles distincts : PWA V3 hors ligne 30/30, lien évènement→préparation stock 45/45, quota localStorage 1/1, scénario hors ligne WebKit répété 5/5 et reprise de file après réouverture 5/5. Les tests UI V2 et V3 des stats horaires passent sur les trois projets.
- Diagnostic du contrôle #769 : l’attente du total collectif ne garantissait pas la fin des lectures initiales sur Chromium Android; les appels de démarrage étaient alors comptés après la remise à zéro du compteur du test. Le test attend désormais une journée d’accueil chargée et l’état « Données en ligne » avant la coupure. #771 a confirmé 384/384 avant le rattrapage; #773 confirme 390/390 après ajout des tests V2 de #104. Correctif limité à la synchronisation du test E2E.
- Préproduction Pages run #30 : succès sur le HEAD `2ceab857e6e1ca8c4f33ac7e7e5ea2913b84c164`, URL de déploiement `https://831e1496.lugdurum-v3-preprod.pages.dev`, alias `https://v3-preprod.lugdurum-v3-preprod.pages.dev`. Le contrôle Access a confirmé le challenge anonyme sur 77 chemins / 3 origines (231 requêtes). Cela ne constitue pas une publication de production.
- Fondation V3 run #628 : build, syntaxe, génération de schéma et **544/544 tests** réussis. Le health-check distant bloque volontairement le Worker : version publiée `lugdurum-api-v3-dev.50` et D1 `0009`, alors que le candidat attend `.52` et `0011`. Aucune migration D1 distante ni écriture métier n’a été effectuée par ce contrôle.
- Les exigences de la section 10 « Administration des données » ont été reçues intégralement, des points 10.1 à 10.9; le module et sa qualification restent obligatoires avant production. Les protections financières, de stock, de clôture et de facturation, l’audit, les contrôles de révision et la synchronisation ne sont pas déclarés définitivement validés.
- Les gates de couverture Apps Script (817 constructions), parité métier intégrale, import/rapprochement des 28 onglets, intégrations, migration d’appareils, tests de saisons synthétiques, performances, restauration/retour V2, validation physique sur iPhone et automatisation de tous les Workers restent ouverts. Aucun paiement, facture, import, write métier ni déploiement de production n’a eu lieu.

## Point de reprise — 15 décembre 2026 — navigateur #746 — PR #78

- HEAD contrôlé : `b8216d2ffc17a33d3acc0e5b9bad86212ee63a51`. La PR #78 reste ouverte, en brouillon et non fusionnée.
- Correction du service worker : le préchargement complet des shells V3 est rétabli. La variante qui ne préchargeait que l’accueil rendait les écrans V3 non disponibles hors ligne et a été retirée. Les tests dashboard/évènements attendent la prise de contrôle du service worker au lieu de déclencher une navigation concurrente.
- Contrôle navigateur #746 : toutes les étapes sont vertes, dont la PWA hors ligne, évènement→préparation du stock, quota localStorage sous WebKit, cinq répétitions du scénario hors ligne, cinq reprises de file, WebKit iPhone, Chromium mobile et Chromium desktop.
- Pages préproduction : run #23 réussi sur le HEAD contrôlé. Vérification vente rapide #710, Apps Script #668 et smoke authentifié en lecture seule #408 réussis.
- Fondation V3 : run #594 échoue uniquement à la vérification de santé distante. Le Worker répond `lugdurum-api-v3-dev.50` et D1 `0009`; la branche attend l’API `.52` et le schéma `0011`. Le garde-fou a refusé la publication; aucune migration ni écriture distante n’est déclarée.
- La section 10, « Administration des données », a été reçue intégralement. Le module reste obligatoire avant production; ses exigences de consultation, export, édition métier autorisée, journalisation, révision concurrente et protection des ventes/finances/stocks/factures ne sont pas déclarées satisfaites.
- Aucune mise en production, facture réelle, paiement réel, modification de données métier ou suppression de ressource V2 n’a eu lieu.

## Point de reprise — 15 décembre 2026 — PR #78 — travail en cours

- PR #78 reste ouverte, en brouillon et non fusionnée; base main de la PR : `c2bf4ca112f2e981b850a7ef26ff30945f648a54`. Le SHA courant est consultable directement sur la PR. Le lot Administration des données décrit ci-dessous demeure soumis à qualification fonctionnelle.
- Les instructions complémentaires sont reçues intégralement, notamment la section 10 et les exigences d’automatisation complète. Aucun déploiement de production, gel V2, paiement réel, facture réelle, écriture de données réelles ou suppression de ressource historique n’est autorisé.
- Résultat du contrôle navigateur sur le HEAD précédant ce lot : 366 scénarios réussis, 15 échecs (cinq scénarios répliqués sur WebKit iPhone, Chromium Android et Chromium desktop). Les écarts touchent quatre scénarios des objectifs collectifs et un diagnostic PWA; ils restent à diagnostiquer/corriger. Les contrôles fondation, vente rapide et smoke authentifié en lecture seule ont réussi sur ce SHA.
- Le contrôle initial de 817 constructions Apps Script et l’inventaire des 28 onglets (dont le traitement Wix à 33 colonnes) sont conservés. Ils ne constituent pas encore une qualification individuelle ni une preuve de couverture métier à 100 %.
- Compte Cloudflare connecté : lugdurum@gmail.com, compte e2d01eb15dd9753c10ea381c46421cb6. Le secret GitHub courant permet le déploiement Pages mais pas les API Workers/D1 : Cloudflare refuse ces opérations (D1 code 7403, permission d’écriture Workers manquante). Une demande a été envoyée pour remplacer le secret uniquement dans GitHub avec les permissions minimales Cloudflare Pages/Workers/D1 limitées au compte Lugdurum. Aucun jeton ne doit être transmis dans la conversation.
- Les workflows Pages, API et D1 restent indépendants et confinés à la branche/environnement de préproduction. Le D1 distant reste au schéma 0009 tant que l’autorisation d’écriture manque. VosFactures n’est pas encore redéployé sur le compte dédié; le Worker historique doit rester opérationnel pour V2.
- Le lot Administration des données introduit dans ce complément : Worker avec allowlist de tables/colonnes, pagination, filtres, tri, détail, export CSV, journal d’audit, contrôles de révision et synchronisation via change_log; interface mobile-first ajoutée au parcours préproduction; migration D1 0010. Éditeur générique bloqué pour les tables financières, de stock, de clôture et de facturation. La qualification CI et la validation en préproduction restent à faire.
- Gates encore bloquants : qualification fonction par fonction des 817 constructions, parité complète V2/V3, migration/rapprochement Sheets→D1, intégrations, fonctionnement offline et migration d’appareils, tests intensifs synthétiques, performance, validation physique iPhone, restauration et retour V2 sans perte, module admin complet, toutes les actions de déploiement Cloudflare démontrées, budget 0 € et autorisation explicite.

---

## État courant — 12 décembre 2026 — complément de parité et gates — PR #78

- Dépôt Keryas777/lugdurum, branche work/lugdurum-v3-indexeddb-d1. PR #78 est ouverte, en brouillon et non fusionnée. HEAD vérifié : 6222851a315e1d0aad12b9f92998f63e226ec765, après les commits c3190c3 (exigences/audits), 443c5e9 (prise en compte de l’onglet Wix spécialisé), 7da0afc (actualisation du suivi) et 6222851 (état réel de l’automatisation Cloudflare). main vérifié : 9a628825235bbf1990766d796d71452ab2036b89 (#99), déjà intégré.
- Worker lugdurum-api-v3-dev API .50 et D1 lugdurum-v3-dev schéma 0009 restent en développement; Pages préproduction privée publiée en .50 à https://44f0b625.lugdurum-v3-preprod.pages.dev avec alias https://v3-preprod.lugdurum-v3-preprod.pages.dev. Production Pages reste liée à main.
- Aucun cycle métier complet Worker/D1, import réel Sheets/Wix, facture réelle, paiement réel SumUp, migration d’appareil ou validation physique iPhone n’est déclaré acquis. Les gates sensibles restent fermés; budget de fonctionnement 0 €.
- Le complément ajoute les critères impératifs de parité, de bascule et d’administration dans lugdurum-v3-pre-bascule-requirements.md, l’inventaire lexical Apps Script dans lugdurum-v3-apps-script-function-inventory.csv, et le snapshot/audit initial VosFactures. La présence de ces artefacts ne signifie pas que les comportements sont tous migrés.
- Référence Apps Script : 14 fichiers sous apps-script/ au main 9a628825235bbf1990766d796d71452ab2036b89, plus le manifeste. Le CSV recense 817 constructions function/arrow à qualifier; extraction AST, déclencheurs installés et complétion de chaque ligne restent à vérifier.
- L’onglet ventes_site_wix et ses 33 colonnes sont inclus comme source spécialisée à partir du code Apps Script. La génération du schéma traite désormais cette source vers wix_orders et wix_order_lines sans créer de table brute redondante; l’import historique, les correspondances et le rapprochement restent bloquants et le volume physique de l’onglet n’a pas été relu.
- Le Worker historique VosFactures a été récupéré en lecture seule depuis le compte personnel et archivé. Le snapshot V2 reste inchangé dans Cloudflare; aucun binding D1 n’y existe. L’intégration D1 et les tests synthétiques restent à réaliser.
- Les résultats GitHub Actions sont propres à chaque SHA et sont suivis dans la PR; les workflows relancés après ces commits ne sont pas assimilés aux résultats d’un commit antérieur. Un smoke en lecture seule ne prouve pas une connexion métier si les secrets de smoke sont absents.

### Suite immédiate

1. Relever le résultat final du contrôle navigateur #644; garder la PR en brouillon.
2. Compléter la matrice Apps Script fonction par fonction, l’audit de parité V2/V3 et les critères de tests associés.
3. Implémenter et tester en simulation le module d’administration des données et la migration VosFactures/D1, sans ouvrir de gate réel.
4. Compléter l’automatisation Worker/D1/Pages de préproduction et la procédure de bascule/retour arrière; intégrer le texte manquant après le titre 11.1.
5. Refaire la comparaison avec le dernier main juste avant toute autorisation de bascule.

Voir aussi lugdurum-v3-pre-bascule-requirements.md, lugdurum-v3-apps-script-function-inventory.csv et lugdurum-v3-vosfactures-audit.md.

## Checkpoints historiques — 8 décembre 2026

- Code SHA navigateur `1c4ad22b13f601f1ea606b8aecfe898346bfcaa2`; PR #78 reste brouillon/non fusionnée.
- Suite #556 `48013542862` : **357/357**; évènement→stock **45/45**, quota iPhone **1/1**, offline **5/5**, reprise de file **5/5**. Foundation #426 : **449/449**, health Worker .44 / D1 `0008`.
- Pages `lugdurum-v3-preprod` n’a aucun déploiement. Direct Upload est suspendu après refus automatique de scripts contenant des données internes de vendeurs (identifiants/noms, rôles/capacités, objectifs commerciaux). Aucun manifeste n’a été soumis. Cloudflare Access renvoie `403 access.api.error.not_enabled`.
- Statut de préproduction : **bloquée avant publication** jusqu’à activation d’Access sur l’origine preview ou production d’un bundle V3 assaini et vérifié. Ne pas publier les fichiers refusés tels quels.

## Checkpoint réel de la préproduction — 8 décembre 2026

PR #78 reste en brouillon. Worker .44 et D1 `0008` sont présents; Foundation #423 passe **449/449**. Navigateur #552 : **356/357**, avec un unique `ERR_ABORTED` de `page.reload()` sur Chromium Android au premier contrôle du service worker du dashboard; correction de test dans `cb1f887c16e308bb71279eedf436c2ac3b636fea`, résultat suivant à confirmer.

Le projet Pages `lugdurum-v3-preprod` n’a aucun déploiement. L’upload Direct Upload a été arrêté après refus automatique de scripts contenant en clair des identifiants/noms de vendeurs, rôles/capacités et objectifs commerciaux. Cloudflare Access n’est pas activé (`403 access.api.error.not_enabled`). Ne pas publier ces fichiers sans protection d’accès ou sans paquet statique assaini, reproductible et contrôlé. Aucun manifeste n’a été soumis; le Worker, la D1, la production, Sheets et Apps Script n’ont pas été modifiés pour cette tentative.

## Dernier checkpoint vérifié — 8 décembre 2026

PR #78 reste ouverte, en brouillon et non fusionnée sur `work/lugdurum-v3-indexeddb-d1`. Code métier .60 `43fda3668fa58b786fa428a997e3a8ba43486520`; HEAD de test/documentation `481cad5518dd8219664b32208f1094e90cefc21d`. Foundation #420 (`48004663503`) : **444/444**, health Worker HTTP 200 / `development` / API .44 / D1 `0008`. Navigateur #549 (`48004663673`) : **357/357**; E2E évènement-stock **45/45**, quota WebKit **1/1**, répétitions hors ligne **5/5** et reprise de file **5/5**. L’échec documents pro sous WebKit des runs #547/#548 est corrigé par un mock Worker au niveau `window.fetch`; le vrai service worker reste dans le test. Smoke #303 saute l’auth faute de secrets et ne prouve aucun login live.

Le compte Cloudflare Lugdurum contient le projet isolé `lugdurum-v3-preprod` (`lugdurum-v3-preprod.pages.dev`), sans source Git ni déploiement. `main` reste la branche de production configurée; aucun déploiement depuis `main` n’est permis. L’association GitHub est bloquée par l’erreur interne Pages 8000011; le contournement Direct Upload reste à faire. Worker .44 et D1 `0008` sont inchangés; le site de préproduction V3 n’est pas encore hébergé.

## Légende

- **Validé — aperçu/local** : comportement migré et couvert par tests, disponible uniquement dans le mode V3 de prévisualisation. Cela ne signifie pas que les écritures sont ouvertes pour les vendeurs.
- **Partiel — service/test** : contrat ou service Worker/IDB présent et testé, mais le parcours V3 complet ou une preuve D1 bout en bout manque.
- **À migrer** : le module dépend encore de V2 ou ne possède pas encore de parcours fonctionnel V3.
- **Verrou intentionnel** : garde-fou conservé; ne pas ouvrir sans tests synthétiques contrôlés en D1 de développement.

## Matrice

| Domaine V2 | Couverture V3 vérifiée | État | Reste nécessaire |
|---|---|---|---|
| Modèle Sheets et clés métier | Schéma D1 généré depuis les tables/colonnes inventoriées; migrations `0001`–`0009` sont appliquées uniquement à la D1 de développement. `0009` a été rejouée deux fois en SQLite et ajoute Wix/périmètre d’objectif; ventes et mouvements D1 n’ont pas été modifiés. | Partiel — schéma/import | Compléter l’ingestion synthétique et la réconciliation; contrôler historiques, doublons, orphelins, sauvegarde et rollback. |
| Authentification et rôle | Clé opérateur échangée contre un JWT; stockage du condensat uniquement dans D1; rôle vendeur/admin contrôlé par le Worker; jeton non persisté dans le navigateur. | Validé — aperçu/local | Préparer le provisionnement et le renouvellement/rotation des credentials pour l'usage réel. |
| IndexedDB, caches, file et idempotence | Stores métier, cache lié à l'utilisateur/journée, opérations pendantes, baux et reprise; tests d'atomicité, quota et rechargement. Version IDB 3 inclut l'audit d'annulation. | Partiel — modules migrés | Vérifier tous les modules encore V2 et la compatibilité/migration des données des navigateurs existants. |
| Accueil et contexte vendeur | Lecture Worker, sélection journée, contexte évènement/stock; snapshot IndexedDB par utilisateur/journée, TTL de sept jours, projection Worker bornée à 1 Mio si le compacteur ne peut pas produire de cache, profil offline et shell PWA v26/cache accueil v2. Run navigateur #524 : 45/45 ciblés et 333/333 complets sur trois moteurs. Les actions restent en lecture seule. | Partiel — aperçu/offline validé | Couvrir explicitement l’expiration et le changement de journée dans un prochain test, puis relier les actions métier à leurs parcours V3. |
| Objectifs collectifs | Projection Worker configurable depuis D1 et snapshot IndexedDB par utilisateur; paliers `[15000,17500,20000]`; la barre d’accueil V3 utilise le Worker et garde un cache offline par utilisateur. Le CTE commun au total et au détail vendeur inclut les journées tardives du type configuré, respecte les bornes inclusives et exclut annulations/hors période. | Partiel — aperçu et E2E CI validés; écritures métier distantes non démontrées | Compléter les parcours de synchronisation métier synthétiques et conserver les gates fermés jusqu’à validation de l’ensemble. |
| Inscriptions et évènements | L’acceptation V3 enregistre localement l’inscription, l’évènement et ses journées dans une opération unique; l’action suivante ouvre la préparation du stock. | Partiel — aperçu/offline local; write D1 gated | Terminer l’édition complète et les conflits/révisions; garder le gate fermé jusqu’à une preuve Worker synthétique. |
| Évènements confirmés et journées réelles | `event_mission_id` préselectionne les journées ouvertes de l’évènement. Les lignes évènement/journées en attente IndexedDB sont fusionnées avec la lecture Worker et restent visibles; E2E multi-jours **30/30** sur trois moteurs. | Partiel — enchaînement local validé; write D1 gated | Prouver le cycle d’écriture Worker/D1 et la reprise de conflits en préproduction synthétique. |
| Missions de stock, préparation et report | Création, report et réapprovisionnement en file IndexedDB; le contexte évènement sélectionne toutes ses journées libres. La lecture Worker conserve les lignes locales en attente, sans POST métier au chargement. E2E ciblés **30/30** WebKit iPhone, Chromium Android et desktop. | Partiel — aperçu/file locale; synchronisation gated | Prouver le bundle Worker/D1 et les conflits sans ouvrir les ventes ni utiliser des données réelles. |
| Vente rapide — bouteilles | Catalogue, formats 20/50 cL, tarifs, quantité, panier et cache de sept jours en mode V3 local. | Validé — aperçu/local | Finaliser parcours quotidien et accès depuis toutes les journées affectées. |
| Vente rapide — offres et coffrets | Offres D1, coffrets 3×20 et 6×20, suppléments par parfum, partage des centimes et lignes/mouvements par SKU. | Validé — aperçu/local | Confirmer sur le flux Worker/D1 après test de vente synthétique contrôlé. |
| Vente rapide — cadeaux et remises | Ligne cadeau 20 cL à 0 €, remise globale en centimes, motif, brut/net et vérification du total. | Validé — aperçu/local | Confirmer les mêmes invariants dans la synchronisation réelle D1. |
| Vente rapide — paiement espèces/chèque/CB externe/MIXTE | Répartition exacte au centime; confirmation de CB déjà encaissée à l'extérieur; aucune donnée de carte collectée. | Validé — aperçu/local | Vérifier persistance et clôture côté Worker sans marquer une transaction non synchronisée comme confirmée. |
| Vente et mouvements dans D1 | POST /api/v3/sync/sales vérifie l’authentification, le contexte, la révision, le stock atomique et l’idempotence. | Partiel — service/test; verrou intentionnel | L’activation temporaire du gate SALES_WRITE_ENABLED a été rejetée par la revue automatique. Garder le gate fermé; poursuivre les tests isolés SQLite/Worker. Aucune écriture de vente D1 préproduction n’est validée. |
| Tentatives SumUp | Brouillon persistant IDB; routes Worker de création/vérification; l'enregistrement du ticket attend un succès vérifié. Les tests utilisent des réponses simulées. | Partiel — service/test; aucun paiement réel | Tester uniquement avec credentials de test officiels si disponibles et autorisés; ne jamais ouvrir un terminal ou utiliser un compte marchand réel pendant cette mission. |
| Paiement MIXTE — remboursement après refus SumUp | Lot .34 : confirmation explicite, journal IDB atomique, opération `payment.cancel`, audit D1 append-only; migration 0005 déployée. | Validé — code/tests; verrou intentionnel | Faire un test serveur purement synthétique si nécessaire; flag `PAYMENT_CANCELLATIONS_WRITE_ENABLED` absent, aucune annulation réelle. |
| Frais | Page V3 opt-in, cache IDB et opération en file; endpoint de synchronisation avec idempotence. Un test antérieur de 0 € sur jour synthétique a été annulé. | Partiel — aperçu/service/test | Terminer les cas offline, édition/annulation et contrôle en clôture; garder `BUSINESS_WRITE_ENABLED` absent après chaque test. |
| Clôtures de journées | .39–.40 : calcul, cache scoped et reprise locale après reload. .41 : shell de clôture versionné précaché; après login/lecture en ligne, la page reprend son cache et la file locale au reload réellement hors ligne. E2E final 231/231 sur WebKit iPhone, Chromium Android et desktop; les trois scénarios V3 de clôture passent sur chaque navigateur. | Partiel — aperçu et offline local validés; synchronisation D1 verrouillée | Migrer les autres pages hors ligne et compléter les cas de synchronisation/conflit avant toute activation serveur. |
| Dashboard ventes et statistiques | Résumé annuel et détails agrégés D1 réservés à l’admin; snapshot IndexedDB scoped par utilisateur/année, limité aux 5 années consultées récentes; shell et reprise du profil offline. Run `47965639095` : dashboard offline **3/3** moteurs, targeted **42/42**, suite **330/330**. | Partiel — lecture online et cache offline local validés par tests; authentification Worker live non prouvée | Comparer filtres/montants à V2 sur jeux contrôlés; compléter filtres et états détaillés. |
| Ventes du site Wix | Migration `0009` crée commandes/lignes canoniques, montants en centimes, clés d’unicité, reçus CSV et état de reprise. Worker `.50` en développement avec résumé/historique paginés, inbox gated et diagnostic lecture seule; la page V3 affiche période, commandes, frais Boxtal et coordonnées sans cache PII. Aucun import, secret Wix, webhook ni Cron réel n’a été utilisé. | Partiel — diagnostic `.50` testé SQLite, Worker dev et préproduction publiés; aucun parcours métier distant | Terminer le rapprochement API/CSV, l’écran d’import CSV et de résolution des lignes `review`, puis valider les parcours avec Worker/D1 synthétiques. |
| Statistiques produit, canaux et détail modal | Les lectures D1 communes calculent marchés, cavistes et Wix par SKU/format; la fenêtre paginée ventile date, évènement et canal sans historique complet. Le dashboard annuel sépare les canaux et rend une erreur Wix finie. Le module et le panneau de diagnostic sont dans le dernier paquet privé. | Partiel — source/Worker dev et preview publiés; comparaison métier à la V2 restante | Comparer les quantités et montants à la V2 sur jeux synthétiques équivalents, y compris coffrets et filtres multi-canaux. |
| Synchronisation automatique Wix | Worker `.50` de développement contient le backfill/différentiel, l’import CSV batché/résumable, le récepteur signé, le consommateur gated de l’inbox et `GET /api/v3/admin/wix/sync-status`. Le diagnostic ne renvoie pas de commande, curseur, fingerprint ou PII. Tous les gates restent fermés; aucun secret Wix n’est configuré. | Partiel — tests SQLite, Worker dev `.50`, CI fondations/navigateur et preview privés validés; aucun parcours Wix réel ni cycle métier D1 distant | Terminer l’écran/préflight CSV et le rapprochement synthétique API/CSV; construire une preuve Worker/D1 isolée sans ouvrir les gates Wix ni lire ou écrire des données métier réelles. |
| Clients | .42 : page admin, lecture D1 paginée, cache IndexedDB qui préserve les opérations pendantes, création/modification/archivage/réactivation locales, refus vendeur sans lecture du répertoire et shell PWA offline. .52/.53 : lecture des sept listes D1 `referentiel` par la clé API canonique `referentiels`. .55 : comparaison des révisions D1/locales; arbitrage atomique « version D1 » ou nouvelle opération idempotente pour réappliquer les changements locaux; aucun `409` n’est rejoué à l’aveugle. Unitaire **441/441** et E2E complet **339/339** (#532), dont les deux choix testés sur trois moteurs. | Partiel — UI et arbitrage local validés; writes Worker fermés | Étendre l’arbitrage aux commandes/activités pro et conserver les gates fermés. |
| Commandes professionnelles et lignes | .43 historique local; .44a lecture admin paginée; .44b dépôt/réassort/ventes/reprises et facture-placeholder; .44c création inline client, dépendance client→activité, reprise offline et blocage vendeur. .52/.53 : sélecteurs alimentés par `referentiels`. .56 affiche le conflit sans retry. .57 arbitre `pro-order.save` après relecture D1. .58 arbitre `pro-order.activity`; .58.1 réactive le bouton après le 409. Le test de cache pro v6 a été réaligné après #545; #546 garde 354/357, avec trois échecs du nouveau scénario de readiness service worker désormais corrigés en .60. | Partiel — conflits arbitrables explicitement; writes D1 gated | Revalider les E2E offline sur trois moteurs et terminer les parcours pro sans ouvrir le gate. |
| Documents et facturation | .59 : lecture paginée admin de clients, commandes, documents, lignes et catalogue; cache IndexedDB à pending préservé; vendeur refusé avant GET; détail inline; PDF historique HTTPS seulement. .60 rétablit les champs V2 : livraison/échéance, mode paiement, référence prestataire, HT/TVA/TTC, SKU, quantités/prix alias et taux TVA par ligne; identifiants techniques repliables. #547 et #548 : **356/357**; unique échec WebKit iPhone au chargement de la liste après login. #549 utilise un mock Worker synthétique via `window.fetch` tout en conservant le service worker actif. | Partiel — consultation V3 implémentée, revalidation offline requise | Valider droits, détail et cache offline sur trois moteurs; comparer statuts et quantités à V2, puis étudier l’archivage/récupération sans créer de factures. Ne pas revendiquer conformité/agrément. |
| Recettes, cuvées et ingrédients | Pages V3 et file IndexedDB présentes (.46a/.46b); endpoint Worker de bundle disponible, gated et non ouvert en D1. L’archivage cuvée utilise une ligne `cuvees` à révision attendue, sans rejouer les mouvements; Worker SQLite synthétique valide rejeu et conflit. Tests synchroniseur ajoutés pour confirmation et conflit conservé en intervention. | Partiel — aperçu/file/test; synchronisation D1 verrouillée | Terminer les parcours mobiles/offline et les conflits, puis prouver le cycle synthétique Worker/D1 avant ouverture du gate. |
| Matières premières et lots | Page V3 locale, file IndexedDB, achat/consommation par lot et archivage d’un lot épuisé. L’archivage cible uniquement une ligne confirmée à solde nul, avec `expected_revision`; le Worker compare les autres colonnes et n’ajoute aucun mouvement. Tests synthétiques Worker **91/91**, synchroniseur **21/21**, UI **12/12**; aucune écriture Cloudflare. | Partiel — parcours local et Worker simulé; gate fermé | Compléter les parcours de gestion de lots et réconciliation; vérifier le rendu navigateur du nouveau shell `production-v3` lorsque le workflow browser sera relancé. |
| Référentiels/listes | Les formulaires Clients et Commandes lisent la table D1 `referentiel` par la clé API `referentiels`; les sept catégories sont mises en cache dans IndexedDB dans l’ordre source, sans doublons. Les valeurs statiques restent des replis et un code historique inconnu est conservé. La gestion des référentiels et la table `listes` ne sont pas encore migrées. | Partiel — lecture et cache dans les formulaires | Transposer l’administration et la validation des valeurs si elles font partie du parcours V2; préserver ordre et doublons historiques à l’import. |
| Offline/PWA | Shells V3 couvrent clôture, clients, commandes pro, stock, production, évènements, vente rapide, frais, dashboard, accueil et factures. Le paquet initial est publié sur l’aperçu `v3-preprod`; contrôle Access anonyme/ressources CI réussi. Une session OTP autorisée ouvre l’accueil et l’URL par commit. Les modules, service worker et IndexedDB restent à vérifier sur Pages. | Partiel — preview privé publié; tests modules/PWA en attente | Exécuter les E2E mobiles/offline et vérifier l’API sans ouvrir les écritures; republier le paquet courant après CI par marqueur dédié. |
| Import, historique et rapprochement V2→D1 | Préflight historique 3 287 lignes/75 lots; D1 `0008`; aucun lot source appliqué. `ops/reconcile-v3-import.cjs` compare la source, les colonnes importées, les empreintes/reçus et les tombstones dans SQLite mémoire; tests synthétiques **4/4**. Le vérificateur de dump passe **3/3**. Le credential admin synthétique distant est expiré; aucun import réel ni export réel n’a été effectué. | Partiel — outils locaux synthétiques; vérification Worker/D1 distante verrouillée | Répéter rollback/rejeu/tombstone dans un environnement synthétique explicitement autorisé sans contourner le gate; conserver la lecture seule Sheets et différer les 75 lots réels jusqu’à validation de migration. |
| Sécurité, CORS et séparation prod/dev | Le Worker conserve ses secrets côté serveur et refuse les origines hors liste; CORS autorise la racine Pages, l’alias `v3-preprod` et les previews Pages à un label, avec refus des suffixes trompeurs, domaines imbriqués et HTTP vérifiés en CI. Aucun fallback Apps Script depuis les pages V3; V2 reste par défaut. | Validé — configuration relue et CORS contrôlé | Maintenir séparation stricte jusqu'à validation de production; auditer chaque nouvelle route et éviter d'exposer des données sensibles. |
| Performance et retour arrière | Un microbenchmark navigateur de stockage V2/V3 (.46c) produit des pièces jointes JSON p50/p95 sur données synthétiques; l’artefact de mesure n’est pas encore examiné pour le HEAD courant et les parcours Worker/D1 complets ne sont pas benchmarkés. | Partiel — mesures cache à collecter, retour arrière à répéter en synthétique | Examiner les artefacts navigateur par moteur lorsqu’ils sont disponibles, ajouter des mesures de parcours représentatifs et définir la réversibilité du schéma avec procédure de rollback. |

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


## Lot .47 — lien évènement et préparation stock V3 (8 décembre 2026)

- La création d’un évènement accepté en V3 affiche l’action « Préparer le stock de cet évènement » et transmet `missions_vente.mission_id` sous `event_mission_id`.
- La page sélectionne toutes les journées ouvertes du même évènement sans `stock_mission_id`. La mission reste distincte et peut couvrir plusieurs journées et évènements.
- Lors d’une lecture Worker en ligne, les lignes locales `_v3_sync_state=pending` de missions stock, journées, évènements et mouvements sont fusionnées par clé; l’état local en attente prévaut sur la copie distante de même identifiant. Aucun POST métier n’est déclenché par cette lecture.
- E2E ajoutés à `tests/e2e/event-plans-v3.spec.cjs` et `tests/e2e/stock-preparation-v3.spec.cjs`, exécutés par le workflow navigateur : **30/30** sur WebKit iPhone, Chromium Android et desktop. Suite accueil : **318/318**; scénario quota et répétitions offline réussis dans le run `47958498698`.


## Lot .52/.53 — sélecteurs métier depuis D1

Les pages Clients et Commandes professionnelles lisent désormais `referentiels` (clé API canonique) vers la table D1 `referentiel`. Sept colonnes sont converties en listes ordonnées, dédoublonnées et mises en cache sous IndexedDB; les listes existantes ne sont pas perdues si la lecture distante échoue. Les sélecteurs dynamiques conservent les codes historiques inconnus. Le Worker et D1 restent read-only depuis ces parcours; les écritures Clients/Commandes sont gated.

Les tests E2E clients et commandes ont passé au #528; la suite a fini 332/333 à cause d’un rechargement initial du shell PWA, non lié aux formulaires. Le commit .54 ajoute une validation explicite des options après reprise hors ligne et stabilise l’activation du service worker. Le run #529 est vert : **333/333** suite complète; les scénarios ciblés quota et reprise offline/file passent également.


## Lot .57/.57.1 — reprise explicite du conflit de révision commande pro

Après `pro_order_client_revision_conflict`, l’interface relit les clients D1 avec pagination et révisions. La reprise n’est offerte qu’à l’administrateur en ligne et exige une révision strictement plus récente ainsi qu’un cache local du client sans modifications pendantes. IndexedDB archive atomiquement l’opération conflictuelle et crée une nouvelle opération avec nouvelle clé idempotente, même commande/document/lignes et révision client mise à jour. L’action ponctuelle du Worker n’est lancée qu’après cette décision. Foundation #408 : 443/443. Run navigateur #537 : 344/345 au premier passage; relance ciblée réussie **345/345**.


## Lot .58 — arbitrage du conflit sur un dépôt professionnel

Le conflit client des opérations `pro-order.activity` suit désormais le même protocole explicite que les commandes : relire tous les clients dans D1 avec révisions, vérifier une révision strictement supérieure et l’absence d’écriture locale en attente, puis faire l’arbitrage IndexedDB atomique entre l’opération `conflict` et une nouvelle opération idempotente. Le dépôt, les lignes et le placeholder de document gardent leurs identifiants métier. Aucun retry ne suit un HTTP 409 sans action administrateur. Foundation #410 : 444/444; run #539 : 345/348, avec trois échecs identiques du bouton de conflit corrigés par .58.1; nouveau run #542 en cours.


## Lot .58.1 — correction d’activation du bouton de reprise dépôt

Sur le premier E2E .58, les trois navigateurs ont trouvé le bouton explicite encore disabled à la suite du rendu durant l’envoi. Le formulaire rend maintenant la carte pending après avoir remis `state.busy` à false. Le test vérifie le bouton actif et l’absence d’une commande générique de retry pour un 409. Foundation #410 passe 444/444; le navigateur #542 est en cours.


## Lot .59 — aperçu des documents professionnels V3 (validation en attente)

La page factures en mode `backend=v3` reste activée uniquement en prévisualisation locale. L’administrateur lit les tables `clients`, `commandesPro`, `documents`, `commandesLignes` et `catalogue` avec pagination et révisions; l’UI vendeur est refusée avant tout GET métier. Les données sont mises en cache dans les object stores correspondants avec `preservePending`. Le détail reste inline dans la page pour conserver le jeton d’authentification uniquement en mémoire après navigation; un PDF existant est ouvrable seulement si son URL est HTTPS. Aucune création/facturation/envoi/prestataire/écriture Worker n’a lieu. Les tests de lecture, droits, cache/hors ligne et navigation ont été ajoutés; résultat CI attendu.



## Administration des données et contrôles du 15 décembre 2026

- La réception des exigences complètes d’administration des données et d’automatisation GitHub/Cloudflare est confirmée. PR #78 reste ouverte, en brouillon, sans fusion.
- Première tranche de « Administration des données » livrée dans le paquet V3 : consultation des tables autorisées en pages ciblées, recherche/filtres/tri, détails, navigation de relations, exports CSV, édition limitée aux champs métier autorisés, motif et confirmation, révision optimiste, journal d’audit et curseur de synchronisation.
- La navigation des relations distingue désormais explicitement `journees_vente.mission_id → missions_vente` et `journees_vente.stock_mission_id → missions_stock`. Les autres `mission_id` ambigus ne sont pas assimilés automatiquement à un évènement. Les tables financières, paiements, ventes, mouvements, clôtures et factures restent protégées des modifications génériques.
- Migration additive `0010_admin_data_audit.sql` et qualification locale sur D1 synthétique : application des migrations 0001–0010 et tests de fondation réussis. Cela ne vaut pas application sur la D1 distante.
- Sur le SHA `63c05ff6e9553dfef22b9e6f4eb8a706d836efc5`, le test navigateur avait isolé un écart de test : l’accueil présente 14 liens après ajout du module, contre 13 attendus. L’attente a été corrigée en contrôlant aussi le lien Admin. La validation navigateur a été relancée; run `49534228317` sur le HEAD `388d1155d414cfdcee255c03eb29cc55ce1795f8` encore en cours à ce point.
- Le run fondation `49534228248` a passé les tests métier V2 et les fondations V3; il échoue uniquement au contrôle de santé distante. D1 `lugdurum-v3-dev` et Worker restent sur schéma 0009 / API .50. Le run migration précédent `49531575512` a échoué avant toute écriture distante avec Cloudflare 7403, le jeton Actions n’étant pas autorisé pour D1. Aucun contrôle distant n’a été assoupli.
- La première tranche Admin n’est pas encore déclarée complète : restent la qualification fonctionnelle navigateur après le run, les parcours de correction métier dédiés pour les données sensibles, la preuve de propagation sur les appareils vendeurs, l’accès live/iPhone et les audits de sécurité/concurrence. Les gates restent ouverts.
- Aucun paiement, facture, import métier, changement Sheets, migration d’appareil ou déploiement de production n’a été exécuté. Le Worker VosFactures historique et les ressources V2 restent intacts.


### Lot statistiques horaires issu de main

- La comparaison avec `main` `53af26698073c2655606f8e4724a8a53a39221d3` a identifié la page V2 `stats-horaires` comme fonctionnalité manquante dans la V3.
- Portage dans le HEAD de la branche : page V3 admin, filtre dates/type, agrégation SQL D1 protégée par rôle, affichage heure Europe/Paris avec DST, cache d’agrégats dans IndexedDB et reprise offline.
- Migration additive `0011` et tests Worker/Playwright ajoutés. Sur le dernier SHA observé, les fondations CI et les tests métier passent; le smoke authentifié en lecture seule et la vérification vente rapide sont verts. Le Worker distant répond toujours `.50`/D1 `0009`, donc la migration `0011` et la route `.52` ne sont pas publiées. Les précédents essais d’écriture D1 ont reçu Cloudflare 7403.
- Le navigateur #49539890552 avait terminé avec 386 scénarios réussis et 1 échec lié à une navigation concurrente du service worker. Un retry borné a été ajouté au test; la nouvelle qualification (#729 sur le SHA observé) est en cours. Un run précédent a échoué avant les tests Playwright pendant l’installation apt, puis le run courant a dépassé cette étape.
- Les exigences de la section 10 « Administration des données » sont reçues intégralement et confirmées. La première tranche existante reste à qualifier avant d’être déclarée opérationnelle.


## Suivi du 15 décembre 2026 — parité horaire et qualification navigateur

- HEAD de code suivi : `22cf9b263bdfcb4c0c0baa4bcd143db21183bfd5`. PR #78 reste ouverte, en brouillon et non fusionnée; aucune mise en production.
- Nouvelle comparaison avec `main` `c2bf4ca112f2e981b850a7ef26ff30945f648a54` : la branche a sept commits de retard. Les six fichiers ajoutés sur `main` portent les statistiques horaires V2 et leur lien depuis le dashboard. L’équivalent V3 existe déjà (page admin, agrégation Worker/D1, cache IndexedDB et lien dashboard).
- Revue de comportement : correction dans `worker/hourly-sales-stats.mjs` pour ne retenir que `total_encaisse_ttc` comme dans la V2 et exclure aussi les sources historiques mentionnées par `payment_provider` et `journees_vente.source`. Les tests synthétiques couvrent les trois cas; aucune donnée réelle n’a été chargée.
- Contrôles de fondation sur le code corrigé : **541 tests réussis**, génération du schéma, syntaxe et paquet de préproduction réussis. Le health-check distant reste rouge et bloque avant le déploiement : API publiée `.50` et D1 `0009`, tandis que le candidat exige API `.52` et schéma `0011`.
- Tentative de migration D1 #34 : qualification locale réussie; Cloudflare refuse l’écriture distante avec le code **7403**. Vérification en lecture seule par la connexion `lugdurum@gmail.com` : D1 `lugdurum-v3-dev`, dernière migration `0009`, `rows_written=0`. Aucun changement distant n’a été effectué.
- Qualification navigateur #758 : **43 réussis, 2 échecs Chromium** dus à l’attente d’un rechargement initial qui n’est pas déclenché dans ces navigateurs. #761 et #763/#764 ont isolé la même fragilité sous WebKit (le rechargement est unique par version). Le test d’accueil initialise désormais le marqueur de version avant navigation afin d’isoler la restauration hors ligne de ce rechargement.
- Run navigateur #765, sur ce dernier correctif : **en cours à l’étape d’installation de Chromium/WebKit** au moment de ce journal. Les étapes quota et répétitions hors ligne n’ont pas encore été qualifiées par ce run.
- Vérification Apps Script #679, vente rapide #721 et smoke authentifié en lecture seule #418 : réussis. Préproduction Pages run #29 : publiée; les changements depuis cette publication concernent le Worker et les tests, pas les fichiers du frontend.
- Aucun paiement, facture, import, changement Sheets/Wix, écriture métier ou déploiement de production n’a été effectué.


## Addendum de qualification — 15 décembre 2026, HEAD de code `e17d7236d6b508fe43032611fc97020c7d6a1702`

- Le filtre des stats horaires est maintenant strictement aligné sur la V2 : statut de transaction validé **et** statut de paiement payé; statuts alternatifs qui n’entrent pas dans les listes V2 exclus; exclusion des paiements MIXTE partiels conservée.
- Les marqueurs historiques reprennent les deux règles V2 : mention `HISTOR` dans les champs source/prestataire/identifiants, ou `HIST` délimité par début/fin/underscore dans l’identifiant combiné transaction/journée. Une fixture `TXHISTX` confirme qu’une simple sous-chaîne non délimitée reste admise.
- Les fondations #623 ont réussi **544 tests**, la génération de schéma, la syntaxe et la construction du paquet Pages; le seul échec est le contrôle de santé distant qui arrête avant tout déploiement (API `.50` et schéma `0009`, candidat API `.52` / `0011`).
- Qualification navigateur #769 sur le nouveau HEAD et #765 sur le correctif de préparation restent au même point : installation de Chromium/WebKit, sans sortie de test disponible. Le run n’est pas considéré réussi tant que ses étapes de quota et de répétition hors ligne n’ont pas terminé.
- D1 distante demeure en `0009`; la migration #35 est exécutée localement mais n’est pas autorisée par le jeton Actions (Cloudflare 7403). Aucun changement métier ni écriture de production.

## Reprise du 17 décembre 2026 — PR 78

- HEAD de départ `e4b5cf0e8b2065c0a49af86fd00c5fbaf75e757a`, main `53af26698073c2655606f8e4724a8a53a39221d3`. PR ouverte, brouillon, non fusionnée.
- CI fondation #675 et #674 en échec, 547/550 tests sur le dernier contrôle. Navigateur #797, 389/390, navigation pendant la lecture du cache WebKit. Vérification Apps Script #708, vente rapide #750 et smoke lecture seule #448 réussis.
- Corrections locales des objectifs, des montants historiques et de l’attente PWA. La version candidate du Worker est .53. Le test PWA reste à confirmer par CI WebKit.
- Le workflow de publication coordonne désormais D1 puis API. Chaque étape reste disponible séparément. Le contrôle D1 vérifie directement les versions appliquées avant le contrôle de santé du Worker. La permission du secret GitHub reste à confirmer par une exécution réelle.
- Compte Cloudflare dédié vérifié. Au début de la reprise, le Worker distant et la D1 sont toujours .50 et 0009. Pages preview aafe0ac8 est le dernier déploiement observé. Aucune production modifiée.
- Audit AST et lot recettes documentés dans le journal Apps Script. La parité globale et les gates restent ouverts.

## Reprise du 17 décembre 2026 — synchronisation administrative

Le Worker candidat .54 expose un flux de changements administratifs limité aux tables disposant d’un stockage IndexedDB à clé stable. Les vendeurs reçoivent uniquement catalogue et offres. Les administrateurs peuvent également recevoir utilisateurs, inscriptions, clients, recettes, ingrédients et matières premières. Les lectures sont filtrées côté serveur. Les mises à jour locales en attente sont conservées et empêchent l’avancement du curseur jusqu’à résolution. Une révision plus ancienne ne remplace jamais une révision locale plus récente. Le cache du shell préproduction est renouvelé.

Les listes à clé composite, les objectifs collectifs et les référentiels nécessitent encore un mécanisme de rafraîchissement adapté. Les écrans déjà ouverts doivent encore être qualifiés pour la prise en compte des changements en mémoire. Les tests de ce lot utilisent SQLite et IndexedDB synthétiques. Le déploiement distant reste soumis aux permissions GitHub Actions et aux contrôles de santé.

## Suivi des contrôles du 17 décembre 2026

Le lot utilitaires purs ajoute 56 constructions analysées et transposées. Le total documenté est de 180/817, avec 637 constructions à analyser et aucune qualification individuelle complète déclarée. Les tests différentiels synthétiques comparent les utilitaires à leur source Apps Script.

Le run navigateur 801 a trouvé trois échecs du test de cache sur les trois moteurs. Le shell a été renouvelé en v4 et le test consultait encore le cache v3, qu’il créait vide. Le test pointe désormais sur le cache v4. La nouvelle exécution CI reste nécessaire.

Les runs D1 coordonnés 2 et 3 ont échoué sur la lecture du registre par Wrangler. Le Worker et la D1 de développement n’ont pas été modifiés par ces runs. La publication Pages 34 a réussi. Le health-check de fondation reste bloqué par les versions distantes .50 et 0009.

## Normalisation et facturation candidates

Le lot des normaliseurs ajoute 53 constructions transposées en candidat, soit 233/817 analysées et 584 restant à analyser. La prévisualisation administrateur ne réalise aucune écriture. Les tests différentiels sont synthétiques.

L’intégration VosFactures candidate conserve les références de commande, bloque les documents historiques et réserve les opérations dans D1. Les tests couvrent les doublons, les erreurs réseau et la réconciliation. Aucun secret fournisseur n’a été configuré et les écritures restent désactivées par défaut. Le déploiement et la qualification du fournisseur restent à réaliser.

La suite navigateur 802 a détecté des requêtes de synchronisation administrative non prévues dans deux simulations. Ces mocks reconnaissent désormais le flux de changements, sans contacter le Worker réel. La suite doit être relancée.

## Reprise — lot accueil historique

La projection accueil a été comparée à Apps Script sur des parcours synthétiques. Le contexte V3 accepte la date et les alias utilisateur historiques. Les 112 constructions de ce fichier sont analysées dans la matrice, avec leurs adaptations et limites. Total documenté 345/817 analysées, 472 restantes et zéro qualification individuelle complète. La publication Worker/D1 reste conditionnée à la réussite du workflow de préproduction.

## Montants historiques — candidat .57

Les agrégats de vente rapide, accueil, objectifs, tableau de bord et produits réutilisent une expression SQL commune pour les anciens intitulés de montants conservés dans le JSON source. Les statistiques horaires reconnaissent aussi l’ancien montant encaissé, tout en conservant leur exigence de montant encaissé renseigné. La lecture des transactions expose seulement les deux alias de montant, jamais la ligne source complète. Des tests SQLite synthétiques couvrent les priorités, les métadonnées invalides et la vente rapide. Le candidat reste à publier et qualifier sur D1 de préproduction.

## Installation hors ligne — candidat V30

Le contrôle navigateur #806 a obtenu 389/390, avec une expiration en attente du contrôleur WebKit lors du test des portraits. La cause exacte reste à confirmer. L’installation limite désormais les téléchargements simultanés à deux groupes, réessaie les erreurs transitoires et utilise de nouveaux caches versionnés. Un échec persistant empêche l’activation du nouveau service worker. Deux tests synthétiques vérifient ces comportements. La qualification navigateur doit être renouvelée.

## Lectures historiques de vente et clôture — candidat .58

39 constructions supplémentaires sont transposées et comparées à la source sur des cas synthétiques. Le Worker utilise les validations historiques de clôture et de paiement avec ses garde-fous supplémentaires. La matrice totalise 384/817 constructions analysées, 433 restantes et zéro qualification individuelle complète.

## Simulation de volume locale

Le scénario tests/simulations/v3-season.cjs exécute 3 000 ventes synthétiques via les routes Worker avec trois clients, des rejouements après accusé perdu et des contenus divergents. Il vérifie les nombres de transactions, lignes, mouvements, reçus et le chiffre d’affaires. Deux scénarios supplémentaires vérifient la dernière bouteille et un stock partagé avec report et réapprovisionnement entre deux évènements. L’adaptateur SQLite local simule les requêtes concurrentes dans un seul processus. La latence et la concurrence réelles de D1 restent à qualifier. Le contrôle GitHub ne reçoit aucun secret pour ces simulations.

Le contrôle navigateur #809 du commit 6bd75356e1c999c929f4d5d85eb8e6fa5a5c606d a réussi 390/390, avec les contrôles hors ligne et de reprise associés. Pages #35 a réussi sur ce même commit. Le Worker et D1 distants restent à vérifier après rétablissement du jeton GitHub.

## Correction de stock administrative — candidat .59

Une procédure dédiée ajoute un mouvement de correction sans modifier le mouvement original. Elle exige une session administrateur, un motif, une confirmation en ligne et un contrôle de disponibilité dans le batch D1. Le reçu, le journal et l’événement de changement sont atomiques. Le formulaire conserve une demande incertaine dans IndexedDB. Le gate ADMIN_STOCK_ADJUSTMENTS_ENABLED reste fermé par défaut. Les tests synthétiques couvrent les accès, la révision, le stock insuffisant, le rejeu et les conflits. Les autres corrections sensibles restent ouvertes.

## Utilitaires HTTP et dates — candidat .60

47 constructions supplémentaires sont transposées en candidat, avec adaptation des réponses HTTP, dates et UUID. Le Worker utilise le formatage de date parisien. Les routes publiques n’exposent pas de JSONP. Total documenté 431/817 constructions analysées, 386 restantes et zéro qualification individuelle complète.

## Valeurs Sheets — candidat .61

14 constructions supplémentaires sont transposées avec des tests différentiels. Total documenté 445/817 constructions analysées, 372 restantes et zéro qualification individuelle complète.

## Règles d’écriture des ventes — candidat .62

24 constructions de 06_write_bundles_vente.js sont transposées dans worker/legacy-sale-writes.mjs et comparées à la source sur des cas synthétiques. Le Worker utilise les prédicats historiques avant de créer les mouvements, en conservant ses contrôles supplémentaires de paiement et de contexte. Les écritures restent atomiques dans D1. Les autres appelants et la qualification individuelle restent ouverts.

Total documenté 469 constructions analysées, 348 restantes, zéro qualification individuelle complète. Le générateur ops/generate-v3-legacy-sale-writes.cjs contrôle la transposition.

## Agenda des inscriptions

Le lien Google Agenda réserve son onglet pendant le clic, avant la sauvegarde asynchrone. La navigation intervient après l’enregistrement du statut à synchroniser. En cas d’échec de sauvegarde, l’onglet réservé est fermé. Le repli vers la page courante reste disponible si les fenêtres sont bloquées. Quatre tests synthétiques vérifient ces parcours. Le service worker renouvelle le cache des inscriptions. Le comportement physique Safari iPhone reste à valider.

## Saisie historique — candidat .63

La page de préproduction propose la création et la modification des journées historiques avec une session administrateur. Les données et opérations en attente sont conservées dans IndexedDB. Le Worker reçoit un lot dédié, vérifie les relations, les montants agrégés et les révisions, et écrit les lignes et le journal dans une transaction. Une modification ne peut remplacer une ligne terrain. Les valeurs sources brutes et leur provenance sont conservées lors des modifications.

Le contrôle HISTORICAL_WRITE_ENABLED reste fermé par défaut. Les tests SQLite couvrent le refus, les conflits, le rejeu et la conservation de la provenance. Les tests IndexedDB couvrent la file et le refus de configuration. Le scénario navigateur synthétique est ajouté au paquet Pages. Le lot est actuellement limité à 40 lignes. Les grands historiques et la validation physique iPhone restent à qualifier. Aucun import réel n’a été effectué.
