# Matrice de couverture fonctionnelle — Lugdurum V3

Mise à jour : 7 décembre 2026. Branche : `work/lugdurum-v3-indexeddb-d1`, PR #78. Cette matrice suit le passage V2 → IndexedDB, Worker et D1. Elle s'appuie sur l'inventaire d'onglets et colonnes, le contrat API, les migrations SQL, les tests présents sur la branche et l'état de préproduction relu avec le compte Cloudflare Lugdurum.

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
| Missions de stock, préparation et report | Lecture de stock contextualisée; endpoint de préparation avec contrôles de contexte/révision; tests Worker. | Partiel — service/test | Terminer les commandes, reports J1→J2, réapprovisionnements et rapprochement réel avec les mouvements historiques. |
| Vente rapide — bouteilles | Catalogue, formats 20/50 cL, tarifs, quantité, panier et cache de sept jours en mode V3 local. | Validé — aperçu/local | Finaliser parcours quotidien et accès depuis toutes les journées affectées. |
| Vente rapide — offres et coffrets | Offres D1, coffrets 3×20 et 6×20, suppléments par parfum, partage des centimes et lignes/mouvements par SKU. | Validé — aperçu/local | Confirmer sur le flux Worker/D1 après test de vente synthétique contrôlé. |
| Vente rapide — cadeaux et remises | Ligne cadeau 20 cL à 0 €, remise globale en centimes, motif, brut/net et vérification du total. | Validé — aperçu/local | Confirmer les mêmes invariants dans la synchronisation réelle D1. |
| Vente rapide — paiement espèces/chèque/CB externe/MIXTE | Répartition exacte au centime; confirmation de CB déjà encaissée à l'extérieur; aucune donnée de carte collectée. | Validé — aperçu/local | Vérifier persistance et clôture côté Worker sans marquer une transaction non synchronisée comme confirmée. |
| Vente et mouvements dans D1 | POST /api/v3/sync/sales vérifie l’authentification, le contexte, la révision, le stock atomique et l’idempotence. | Partiel — service/test; verrou intentionnel | L’activation temporaire du gate SALES_WRITE_ENABLED a été rejetée par la revue automatique. Garder le gate fermé; poursuivre les tests isolés SQLite/Worker. Aucune écriture de vente D1 préproduction n’est validée. |
| Tentatives SumUp | Brouillon persistant IDB; routes Worker de création/vérification; l'enregistrement du ticket attend un succès vérifié. Les tests utilisent des réponses simulées. | Partiel — service/test; aucun paiement réel | Tester uniquement avec credentials de test officiels si disponibles et autorisés; ne jamais ouvrir un terminal ou utiliser un compte marchand réel pendant cette mission. |
| Paiement MIXTE — remboursement après refus SumUp | Lot .34 : confirmation explicite, journal IDB atomique, opération `payment.cancel`, audit D1 append-only; migration 0005 déployée. | Validé — code/tests; verrou intentionnel | Faire un test serveur purement synthétique si nécessaire; flag `PAYMENT_CANCELLATIONS_WRITE_ENABLED` absent, aucune annulation réelle. |
| Frais | Page V3 opt-in, cache IDB et opération en file; endpoint de synchronisation avec idempotence. Un test antérieur de 0 € sur jour synthétique a été annulé. | Partiel — aperçu/service/test | Terminer les cas offline, édition/annulation et contrôle en clôture; garder `BUSINESS_WRITE_ENABLED` absent après chaque test. |
| Clôtures de journées | Aperçu localhost V3 lit la journée, les ventes/frais/mouvements au Worker; calcule encaissements et stock partagé; écrit atomiquement clôture, comptage, journée, mission et file locale dans IndexedDB. E2E .38 : 225/225 multi-navigateurs; aucun POST. | Partiel — aperçu/IndexedDB, lecture Worker | Ajouter le repli hors ligne sur un cache IndexedDB strictement lié à l’utilisateur/journée/stock; conserver la clôture comme non confirmée. Synchronisation D1 reste verrouillée, sans write live. |
| Dashboard ventes et statistiques | Résumé annuel et détails D1 réservés à l’admin; 12 mois, agrégats jour/évènement (plafond 400) et produits (plafond 100), avec fallback des tickets/coffrets historiques; aperçu local admin. | Partiel — service et aperçu | Comparer les filtres et montants avec V2 sur des jeux historiques contrôlés; compléter les filtres et états détaillés. |
| Clients et commandes professionnelles | Tables D1 présentes dans le schéma; aucun parcours V3 complet de gestion. | À migrer | CRUD client, commandes/lignes, dépôt/vente/reprise de stock et synchronisation offline. |
| Documents et facturation | Tables D1 présentes; émission et suivi de facture V3 non transposés. | À migrer | Migrer les données et contrats; intégrer ultérieurement un prestataire adapté. Ne pas revendiquer une conformité ou un agrément inexistant. |
| Recettes, cuvées et ingrédients | Schéma D1 défini; onglets historiques observés vides; pages métier V3 non implémentées. | À migrer | Dashboard, versions de recettes, calcul par litre, coûts spécifiques et archivage de cuvées. |
| Matières premières et lots | Schéma D1 défini; onglets historiques observés vides; aucun parcours V3 complet. | À migrer | Stocks par lot, coûts, consommation par cuvée, mouvements, réapprovisionnement et cohérence des unités. |
| Référentiels/listes | Tables de schéma disponibles. | Partiel — schéma | Migrer administration et validation des valeurs sans perdre l'ordre ni fusionner les doublons historiques. |
| Offline/PWA | File IndexedDB et reprise; scénarios WebKit iPhone simulé répétés; navigateur testé sur WebKit mobile, Chromium mobile et desktop. | Partiel — parcours migrés | Couvrir chaque page et les erreurs de quota; installer et vérifier une build complète de préproduction hors ligne. |
| Import, historique et rapprochement V2→D1 | Outil de préparation et fixture synthétique existent; schéma de destination présent. | Partiel — fondations | Contrôle exhaustif, import idempotent par lots, rapport d'écarts, reprise et rapprochement avant tout import métier. |
| Sécurité, CORS et séparation prod/dev | Origines localhost seules; secrets côté Worker; aucun fallback Apps Script depuis les pages V3; V2 reste par défaut. Routes métier protégées par flags. | Validé — configuration relue | Maintenir séparation stricte jusqu'à validation de production; auditer chaque nouvelle route et éviter d'exposer des données sensibles. |
| Performance et retour arrière | Le health Worker ne fait qu'une lecture D1 et CI mesure la santé; aucun benchmark comparable V2/V3 n'est établi. | À mesurer/documenter | Mesurer les parcours représentatifs sur données synthétiques; définir seuils, réversibilité du schéma et procédure de rollback. |

## Dernière preuve — lot .38 (7 décembre 2026)

- Code : `cd4d0db0c9796201fbcc4d076ceb5ea4bfd884dd`; PR #78 ouverte et en brouillon. V3 run `47790085542` : 373/373 et health HTTP 200 sur Worker .30 / D1 0005. Navigateur run `47790085492` : 225/225; l’E2E de clôture réussit sur WebKit iPhone, Chromium mobile et desktop. Vente rapide `47790085475` et Apps Script simulé `47790085445` réussis.
- L’aperçu de clôture vérifie les relations évènement/journée/stock, les ventes historiques `detail_ticket`, les frais, le stock préparé/réapprovisionné, les totaux de caisse et le comptage physique. Le bundle local IndexedDB inclut clôture, mouvements `CLOTURE_COMPTE`, patches de journée/mission et opération en file; le rechargement restaure la saisie. `localStorage` reste vide et aucun POST `/api/v3/sync/closures` n’est émis.
- Le mode n’est disponible que sur localhost avec `backend=v3` et le module configuré. Une opération locale n’est jamais présentée comme confirmée dans D1. L’écriture Worker reste verrouillée; les tests Worker/API isolés couvrent l’atomicité et le rejet si le gate est absent.
- La santé de préproduction vérifie API .30, environnement `development`, schéma 0005 et D1 prête. Ce lot n’a pas déployé le Worker ni écrit dans D1. Le dernier contrôle D1 en lecture seule (avant le lot frontend-only) a `rows_written=0`, `changed_db=false`, 0 tentative SumUp et 0 annulation.
- Smoke authentifié `47790085493` vert, mais le login synthétique est ignoré si les secrets Actions dédiés manquent; ne pas le compter comme authentification réelle.
- Prochaine reprise : lot .39 — lecture hors ligne de la clôture à partir d’un cache IndexedDB lié à l’utilisateur et au contexte exact; garder l’état en attente et les gates fermés. Poursuivre ensuite les modules non couverts; V3 n’est pas complète.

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
