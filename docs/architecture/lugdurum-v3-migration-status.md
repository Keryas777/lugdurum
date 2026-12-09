## État courant — 9 décembre 2026 — PR #78

- Dernier HEAD vérifié : `7fc017d89ffe9401ace03287d53b75df269b1b6d`, descendant de `5976c6ef846a248422d12d3eadd7b40e2e2400e7`. PR #78 reste ouverte, en brouillon et non fusionnée sur `work/lugdurum-v3-indexeddb-d1`. Les cinq workflows du SHA fourni `5976c6e` sont verts. Au relevé ponctuel du HEAD `7fc017d`, quatre workflows étaient terminés avec succès et le navigateur en cours; aucun nouvel interrogatoire n’est effectué. Le smoke associé au code antérieur a explicitement ignoré l’authentification faute de secrets synthétiques.
- Foundation #444 passe **450/450** et navigateur #573 passe l’ensemble du workflow sur le code antérieur : paquet **6/6** sur WebKit iPhone, Chromium Android et desktop, évènement→stock, quota iPhone, cinq répétitions offline et cinq reprises de file. Les contrôles ciblés passent : `npm run test:v3:idb` **38/38**, `npm run test:v3:pages` **1/1**, `npm run test:v3:import` **12/12**, nouveau contrôle de restauration **3/3**, syntaxe JS, YAML et `git diff --check`. Les validations navigateur historiques ne sont pas attribuées au nouveau code.
- Le Worker `.45` conserve le secret `AUTH_SECRET` sans lecture de sa valeur, la D1 `lugdurum-v3-dev` (`9d65d0be-1e1b-440a-8c37-fa927956800a`) et les variables `development`. Aucune binding de gate n’a été ajoutée. `CORS_ORIGINS` couvre localhost, la racine Pages, l’alias `v3-preprod` et les previews à un seul label.
- Le paquet isolé `npm run build:v3:preprod` contient l’accueil neutre et onze pages V3 en liste blanche; les scripts V2 d’accueil, d’inscriptions et de frais ne sont pas inclus. Le scan bloque les identifiants/noms, objectifs, adresses e-mail, clés/tokens, JWT et clés privées codés en dur, vérifie les liens locaux et compare deux builds octet par octet. Le service worker V3 isolé est enregistré sur toutes les pages et ne met pas l’API en cache.
- Cloudflare est lié au compte Lugdurum (`lugdurum@gmail.com`) uniquement. Zero Trust Free/OTP protège `lugdurum-v3-preprod.pages.dev` et `*.lugdurum-v3-preprod.pages.dev`, avec deux adresses autorisées et une session de 8 h. Les challenges anonymes ont été observés; l’accès authentifié et les ressources après publication restent à valider.
- Le projet Pages `lugdurum-v3-preprod` existe, sa branche de production reste `main`, il n’a pas de source Git liée et ne possède aucun déploiement. Le Direct Upload par connecteur reste bloqué sur l’en-tête JWT. Un workflow GitHub Actions + Wrangler, manuel et limité à la branche de travail et à l’alias preview `v3-preprod`, est maintenant préparé. Il attend un jeton Cloudflare `Pages:Edit` stocké comme secret de l’environnement GitHub `lugdurum-v3-preprod`; il reconstruit/scanne le paquet et contrôle le challenge Access anonyme sur dix combinaisons de chemins et d’hôtes. La création du jeton et son ajout aux secrets GitHub nécessitent la manipulation précise documentée dans `lugdurum-v3-preprod-deployment.md`.
- L’intégration Git Cloudflare n’est pas retenue : le projet existant est Direct Upload, et Cloudflare ne permet pas de convertir ce type de projet en projet Git-integrated. Workers Static Assets reste un repli possible, mais exige une autre ressource et une application Access propre. Les actifs Pages statiques sont gratuits et illimités; aucun plan payant n’est requis pour le workflow retenu.
- La migration localStorage→IndexedDB signale `source_changed` si la valeur V2 varie et `source_missing` si la source disparaît après son premier snapshot vérifié. Dans les deux cas, le snapshot initial reste intact; la source V2 n'est jamais supprimée ou remplacée. Une source identique réapparue permet de reprendre et revérifier la migration. Les cas « absente avant tout snapshot », « modifiée » et « supprimée puis rétablie » sont testés localement.
- La commande de vérification d’import refuse un statut D1 dont l’identifiant/source diffère du plan, des reçus dupliqués, des nombres de lignes invalides ou l’absence d’une table attendue. Le test SQLite garde l’import synthétique, son rejeu et les contrôles de références existants; aucun import distant n’est exécuté.
- La procédure D1 décrit Time Travel Free (7 jours), export SQL Wrangler et répétition locale isolée. `ops/verify-v3-d1-backup.cjs` restaure un export synthétique en SQLite mémoire, vérifie intégrité/schéma/relations et n’écrit aucun fichier de base; tests **3/3**. Aucun dump réel n’a été créé et aucune restauration distante n’a été exécutée. Voir [sauvegarde et restauration](lugdurum-v3-backup-restore.md).
- Archivage cuvée V3 : seules les cuvées confirmées dans D1 et sans opération pendante sont proposées. La modification est une ligne `cuvees` à `expected_revision`, `closed_at` et `updated_at`; aucun mouvement n’est recréé. Le Worker, testé sur SQLite synthétique, accepte la révision 1→2, rejoue l’opération sans doublon et refuse une révision périmée sans consommation ni mouvement. Deux tests synchroniseur ciblés vérifient l’acquittement de la révision puis l’arrêt sur conflit 409 sans retry aveugle; ils passent localement et ne constituent pas une écriture dans la D1 Cloudflare. Le gate reste fermé. Les nouveaux scénarios navigateur restent à exécuter en CI; aucun navigateur local n’est installé.
- Lot de mesure .46c ajouté : un benchmark navigateur compare localStorage V2 et IndexedDB V3 sur 500 transactions synthétiques pour la lecture complète, la recherche d'une clé et l'ajout, sur trois projets moteur Playwright, avec pièces jointes JSON p50/p95. Il n'appelle pas le Worker/D1, ne fixe pas de seuil et n'affirme aucun gain avant lecture des artefacts CI. Exécution locale non disponible faute de binaires navigateur; commande `npm run benchmark:v3:storage`.
- Aucun contenu de préproduction ni donnée réelle n’est publié/importé; aucune production, Google Sheets, Apps Script, aucun paiement réel ou changement de facturation n’a été effectué. D1 reste en `0008`; les gates métier, import et paiement restent fermés. Billing demeure inaccessible au connecteur (403); les alertes ne sont pas un plafond de dépense.
- Limite de dépense : le scope Billing n’est pas disponible pour ce connecteur. Les alertes ne constituent pas un plafond financier. Aucune facturation n’a été modifiée; ne pas activer d’option payante.

### Suite immédiate

1. Ajouter le jeton API Pages uniquement à l’environnement GitHub protégé, puis lancer manuellement le workflow preview; aucune autre ressource ou configuration Cloudflare ne doit être créée.
2. Valider l’accès authentifié, les ressources, le service worker, IndexedDB et l’API sur le preview synthétique; garder les écritures et paiements bloqués.
3. Continuer les modules absents, synchronisation IDB→D1, conflits/idempotence, import synthétique/rollback/rejeu, export Sheets en lecture seule, réconciliation, benchmarks, quotas, sauvegardes/restauration et procédure de bascule.

Voir [la procédure de déploiement préproduction](lugdurum-v3-preprod-deployment.md).

Les limites Free Cloudflare et le 403 de lecture Billing restent documentés plus bas dans les checkpoints antérieurs. Les alertes disponibles sont informatives; elles ne limitent pas les dépenses.

---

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
| Modèle Sheets et clés métier | Schéma D1 généré depuis les tables/colonnes inventoriées; migrations `0001`–`0008`; génération déterministe et health D1 `0008` passés en CI. Les huit fichiers SQL ont été relus sur la branche. | Partiel — schéma/import | Vérifier la sémantique complète et les données historiques avant import; contrôler doublons, colonnes homonymes, orphelins et réversibilité. |
| Authentification et rôle | Clé opérateur échangée contre un JWT; stockage du condensat uniquement dans D1; rôle vendeur/admin contrôlé par le Worker; jeton non persisté dans le navigateur. | Validé — aperçu/local | Préparer le provisionnement et le renouvellement/rotation des credentials pour l'usage réel. |
| IndexedDB, caches, file et idempotence | Stores métier, cache lié à l'utilisateur/journée, opérations pendantes, baux et reprise; tests d'atomicité, quota et rechargement. Version IDB 3 inclut l'audit d'annulation. | Partiel — modules migrés | Vérifier tous les modules encore V2 et la compatibilité/migration des données des navigateurs existants. |
| Accueil et contexte vendeur | Lecture Worker, sélection journée, contexte évènement/stock; snapshot IndexedDB par utilisateur/journée, TTL de sept jours, projection Worker bornée à 1 Mio si le compacteur ne peut pas produire de cache, profil offline et shell PWA v26/cache accueil v2. Run navigateur #524 : 45/45 ciblés et 333/333 complets sur trois moteurs. Les actions restent en lecture seule. | Partiel — aperçu/offline validé | Couvrir explicitement l’expiration et le changement de journée dans un prochain test, puis relier les actions métier à leurs parcours V3. |
| Objectifs collectifs | Projection Worker et affichage V3; snapshot IndexedDB séparé par utilisateur pour reprise offline, conservé avec le cache accueil au plus sept jours; lecture seule. Run navigateur #524 : 333/333. | Partiel — aperçu/offline validé | Couvrir expiration et renouvellement; migrer l’administration et la mise à jour de configuration dans l’interface V3. |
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
| Clients | .42 : page admin, lecture D1 paginée, cache IndexedDB qui préserve les opérations pendantes, création/modification/archivage/réactivation locales, refus vendeur sans lecture du répertoire et shell PWA offline. .52/.53 : lecture des sept listes D1 `referentiel` par la clé API canonique `referentiels`. .55 : comparaison des révisions D1/locales; arbitrage atomique « version D1 » ou nouvelle opération idempotente pour réappliquer les changements locaux; aucun `409` n’est rejoué à l’aveugle. Unitaire **441/441** et E2E complet **339/339** (#532), dont les deux choix testés sur trois moteurs. | Partiel — UI et arbitrage local validés; writes Worker fermés | Étendre l’arbitrage aux commandes/activités pro et conserver les gates fermés. |
| Commandes professionnelles et lignes | .43 historique local; .44a lecture admin paginée; .44b dépôt/réassort/ventes/reprises et facture-placeholder; .44c création inline client, dépendance client→activité, reprise offline et blocage vendeur. .52/.53 : sélecteurs alimentés par `referentiels`. .56 affiche le conflit sans retry. .57 arbitre `pro-order.save` après relecture D1. .58 arbitre `pro-order.activity`; .58.1 réactive le bouton après le 409. Le test de cache pro v6 a été réaligné après #545; #546 garde 354/357, avec trois échecs du nouveau scénario de readiness service worker désormais corrigés en .60. | Partiel — conflits arbitrables explicitement; writes D1 gated | Revalider les E2E offline sur trois moteurs et terminer les parcours pro sans ouvrir le gate. |
| Documents et facturation | .59 : lecture paginée admin de clients, commandes, documents, lignes et catalogue; cache IndexedDB à pending préservé; vendeur refusé avant GET; détail inline; PDF historique HTTPS seulement. .60 rétablit les champs V2 : livraison/échéance, mode paiement, référence prestataire, HT/TVA/TTC, SKU, quantités/prix alias et taux TVA par ligne; identifiants techniques repliables. #547 et #548 : **356/357**; unique échec WebKit iPhone au chargement de la liste après login. #549 utilise un mock Worker synthétique via `window.fetch` tout en conservant le service worker actif. | Partiel — consultation V3 implémentée, revalidation offline requise | Valider droits, détail et cache offline sur trois moteurs; comparer statuts et quantités à V2, puis étudier l’archivage/récupération sans créer de factures. Ne pas revendiquer conformité/agrément. |
| Recettes, cuvées et ingrédients | Pages V3 et file IndexedDB présentes (.46a/.46b); endpoint Worker de bundle disponible, gated et non ouvert en D1. L’archivage cuvée utilise une ligne `cuvees` à révision attendue, sans rejouer les mouvements; Worker SQLite synthétique valide rejeu et conflit. Tests synchroniseur ajoutés pour confirmation et conflit conservé en intervention. | Partiel — aperçu/file/test; synchronisation D1 verrouillée | Terminer les parcours mobiles/offline et les conflits, puis prouver le cycle synthétique Worker/D1 avant ouverture du gate. |
| Matières premières et lots | Page V3 locale, file IndexedDB et bundle Worker candidat; données métier D1 non synchronisées. | Partiel — aperçu/file; écriture verrouillée | Compléter achats, lots, consommation, archivage et réconciliation; valider le cycle synthétique de bout en bout. |
| Référentiels/listes | Les formulaires Clients et Commandes lisent la table D1 `referentiel` par la clé API `referentiels`; les sept catégories sont mises en cache dans IndexedDB dans l’ordre source, sans doublons. Les valeurs statiques restent des replis et un code historique inconnu est conservé. La gestion des référentiels et la table `listes` ne sont pas encore migrées. | Partiel — lecture et cache dans les formulaires | Transposer l’administration et la validation des valeurs si elles font partie du parcours V2; préserver ordre et doublons historiques à l’import. |
| Offline/PWA | Shells V3 couvrent clôture, clients, commandes pro, stock, production, évènements, vente rapide, frais, dashboard, accueil et factures; les workflows navigateur antérieurs valident le paquet hors ligne sur trois profils. Le projet Cloudflare Pages isolé `lugdurum-v3-preprod` est protégé par Access mais n’a aucun déploiement. Le Direct Upload reste possible via Wrangler/GitHub Actions avec token Pages dédié; le workflow est prêt et attend le secret GitHub protégé. | Partiel — paquet vérifié, preview non publié | Fournir le token Pages limité via le secret d’environnement protégé; déployer l’alias `v3-preprod`, puis valider les parcours Access, offline, service worker et IndexedDB sur trois moteurs. |
| Import, historique et rapprochement V2→D1 | Préflight 3 287 lignes/75 lots; D1 `0008`; un reçu synthétique et quatre runs d’import, sans tombstone; aucun lot source appliqué. Le credential admin est expiré; les secrets d’auth GitHub sont absents. | Partiel — rollback synthétique à finir | Authentifier l’admin, prouver rollback/rejeu/tombstone via Worker, nettoyer puis seulement envisager les 75 lots par `ops/apply-v3-import.cjs`. |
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
