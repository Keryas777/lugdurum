# Lugdurum V3 — exigences complémentaires et gates avant bascule

État actualisé le 15 décembre 2026 après intégration du main courant. Ce document transforme les exigences complémentaires en critères de réalisation et d’autorisation de bascule pour la PR #78. Il ne déclare aucun domaine terminé par simple présence d’une page, d’un schéma ou d’un contrat API.

## Références et règle de continuité

- Dépôt : Keryas777/lugdurum.
- PR #78 : ouverte, en brouillon, non fusionnée.
- Branche : work/lugdurum-v3-indexeddb-d1. HEAD de référence avant cette mise à jour : bce15ed1af8a19e8d01fd787d0ce3262a9b850a8.
- main vérifié et intégré : c2bf4ca112f2e981b850a7ef26ff30945f648a54. La branche avait été en retard de 17 commits; leur intégration et les corrections qui ont suivi sont référencées dans le journal technique.
- Architecture visée : PWA statique, IndexedDB, Workers, D1 et Pages, compte Cloudflare exclusivement Lugdurum, budget de fonctionnement 0 €.
- Sources V2 Apps Script : dossier apps-script du commit main 9a628825235bbf1990766d796d71452ab2036b89, et non une copie antérieure comme source unique.

La V3 doit conserver les comportements métier de la V2 dans leur totalité. Une adaptation d’architecture est acceptable uniquement si le comportement équivalent, ses écarts éventuels et ses preuves sont documentés. Aucun élément ne peut être retiré comme inutile sans justification, test et validation explicite. La PR reste en brouillon; ce complément n’autorise ni fusion, ni bascule, ni changement de production.

## Statuts de suivi

- **Inventorié** : source ou comportement repéré; cela ne prouve pas sa migration.
- **À auditer** : description, dépendances ou comportement réel encore à établir.
- **Partiel** : équivalent ou contrat présent, mais parcours intégral ou preuve manquante.
- **Validé** : cas métier associé à une preuve reproductible et référencée.
- **Bloquant** : empêche la bascule tant qu’il reste ouvert.

Les documents de couverture existants décrivent des sous-ensembles. L’inventaire Apps Script joint est une première extraction, explicitement non auditée; la matrice de comportement devra être complétée jusqu’à 100 %.

## Gate A — audit source V2 et parité exhaustive

### Apps Script

L’audit inclut tous les fichiers, chaque déclaration globale et chaque callback anonyme, toutes les actions GET/POST, traitements par lots, validations, normalisations, erreurs, fonctions historiques, diagnostics, services externes, tâches et déclencheurs configurés ou installés.

La matrice finale est docs/architecture/lugdurum-v3-apps-script-function-inventory.csv. Pour chaque ligne, remplir source, nom ou emplacement exact, comportement, dépendances, équivalent V3, fichier/fonction de destination, état, tests, résultats et écarts. Réconcilier l’extraction lexicale avec un parseur AST et l’inventaire réel des déclencheurs Apps Script avant de la déclarer exhaustive. Aucun test non concluant ne peut être présenté comme preuve de parité.

Le premier relevé source au commit 9a628825235bbf1990766d796d71452ab2036b89 comprend 14 fichiers sous apps-script/ et 817 constructions function/arrow repérées. La comparaison du 15 décembre avec c2bf4ca112f2e981b850a7ef26ff30945f648a54 ne trouve aucun changement Apps Script depuis ce relevé; ce point devra être recontrôlé à la prochaine actualisation de main. Il révèle un nom global répété, withDocumentLock_, à qualifier. Le manifeste ne déclare pas de déclencheur; cela ne permet pas de conclure qu’aucun déclencheur installable n’existe dans le projet Apps Script.

### Parité fonctionnelle V2/V3

Construire et valider un inventaire produit complet depuis les pages HTML, scripts front, services Apps Script, intégrations, tests et évolutions récentes. La liste ci-dessous n’est qu’un minimum à contrôler :

- accueil et contexte vendeur; inscriptions, acceptation, modification et annulation; évènements confirmés et journées réelles, y compris anciennes; Google Agenda;
- missions de stock partagées entre journées/évènements, préparation, report, réapprovisionnement, mouvements et clôture;
- vente rapide, produits, coffrets, cadeaux, remises, espèces, chèques, CB, paiements mixtes, SumUp, reprise et prévention des doubles encaissements;
- frais, clôtures, objectifs collectifs, dashboard, ventes globales, statistiques produit, ventes du site et découpage par canal;
- clients professionnels, commandes, dépôts-ventes, réapprovisionnement, facturation, documents, référentiels, listes et revenus professionnels;
- recettes, ingrédients, cuvées, production, matières premières, lots et mouvements;
- diagnostics, paramètres, gestion hors connexion, synchronisation, mises à jour PWA et service worker;
- intégrations Google Agenda, Wix, VosFactures, SumUp et toute autre dépendance découverte pendant l’audit.

Comparer les fichiers et comportements du dernier main avant la bascule; une comparaison de main menée aujourd’hui n’est pas un substitut à la comparaison finale.

## Gate B — stockage local, offline et transition des appareils

- localStorage ne contient que des préférences légères; aucun ticket, paiement, stock, cache métier, historique ou opération pendante.
- Tous les caches reconstructibles, données métier locales, tentatives SumUp et files non synchronisées vivent dans IndexedDB. Aucune solution de repli métier vers localStorage.
- Erreurs/quota IndexedDB sont gérés explicitement sans bloquer une vente déjà possible; alerte non bloquante à 1 Mo pour l’occupation de localStorage.
- Diagnostics montrent occupation, quota disponible si accessible, éléments en attente, échecs et âge de la dernière synchronisation sans exposer de données inutiles.
- Inventorier et auditer chaque lecture/écriture localStorage et tous les caches service worker. Tester mise à jour/rollback de PWA sans mélange de versions frontend/Worker.
- Les origines V2 et V3 ont des stockages distincts. Prévoir un transfert explicite via export/import contrôlé; identifier données reconstructibles et métier non synchronisé, vérifier intégrité, enregistrer une sauvegarde et ne nettoyer l’ancien appareil qu’après accusé vérifiable de récupération.
- Les tentatives SumUp non résolues doivent survivre au redémarrage. Une reprise ne relance jamais l’encaissement : elle vérifie l’état externe puis empêche toute écriture de vente en double.

## Gate C — intégrations et indépendance Cloudflare

### VosFactures

Le snapshot du Worker historique et son premier audit sont versionnés dans worker/vosfactures/legacy-worker.snapshot.mjs et docs/architecture/lugdurum-v3-vosfactures-audit.md. Compléter l’audit fonction par fonction, implémenter l’équivalent côté Worker dédié et enregistrer dans D1 références, statuts, documents et opérations idempotentes. Le compte VosFactures, l’historique et la continuité de numérotation restent les mêmes. Pas de modification directe D1 d’une facture déjà émise.

Une création ambiguë après timeout est réconciliée avec le fournisseur avant toute reprise. Les simulations n’émettent aucune facture réelle. Les secrets restent côté Worker. La franchise en base est respectée et testée; aucune affirmation de conformité fiscale ou d’agrément n’est faite sans preuve.

L’ancien Worker du compte personnel reste actif tant que la V2 l’utilise. Aucune ressource historique n’est supprimée avant validation de la bascule et du retour arrière.

### SumUp

Qualifier les états acceptés, refusés, interrompus, annulés, mixtes, sans réseau, fermés avec la PWA, repris et synchronisés. Vérifier montant/devise/référence, association ticket-stock, écriture atomique et clé d’idempotence, uniquement avec simulations et fixtures. Tout essai réel demande une autorisation distincte et une procédure dédiée; il n’est pas autorisé par cette exigence générale.

### Wix

Préserver import historique CSV, commandes nouvelles, coordonnées/adresse, lignes, montants, frais de port et Boxtal, remboursements et annulations, statistiques produit et canaux. Dédupliquer de manière déterministe CSV, API et webhooks par identifiant externe; les ambiguïtés restent à arbitrer. Une indisponibilité Wix doit produire un échec borné isolé, sans bloquer les autres vues. L’inventaire comprend désormais 27 sources génériques et la source spécialisée ventes_site_wix (33 colonnes). Le générateur conserve les 27 tables historiques; la fiche spécialisée référence les destinations normalisées wix_orders et wix_order_lines. Le transformateur d’historique de cette feuille vers ces tables, ainsi que son rapprochement, reste un gate bloquant; son volume live n’a pas été relu.

### Compte Cloudflare dédié

Inventorier Workers, D1, Pages, R2/KV le cas échéant, secrets, variables, tâches, Access, domaines, authentification et intégrations. La V3 définitive dépend uniquement de lugdurum@gmail.com. Les ressources V2 existantes sur le compte personnel ne sont ni supprimées ni détournées avant la fin de la période V2 et la procédure de retour arrière.

## Gate D — migration intégrale Sheets vers D1

Actualiser les noms/colonnes exacts de chaque onglet, y compris Wix, et comparer avec les tables/colonnes D1. Préserver identifiants, dates originales, centimes, relations, clients, stock, ventes, clôtures, commandes, factures et documents. Les anomalies (dont références orphelines) sont conservées et expliquées, jamais effacées silencieusement.

La procédure répétable comprend synchronisation de tous les appareils; sauvegarde Sheets; gel des écritures V2 à l’instant convenu; export final; import D1; réconciliation; validation; autorisation séparée de bascule. Comparer les enregistrements et clés par table, les agrégats globaux/annuels/par vendeur/évènement/canal, quantités, paiements, frais, stocks, commandes, factures et relations. Tout écart est expliqué et corrigé. Google Sheets reste archive et sauvegarde après migration. Préparer une restauration de sauvegarde D1 et un retour vers V2 sans perdre d’écritures postérieures.

Aucun import de données réelles, gel, écriture Sheets, écriture métier D1 ou migration d’appareil n’est entrepris sans étape/autorisation opérationnelle explicite.

## Gate E — module « Administration des données »

Ce module est obligatoire avant la mise en production définitive. Il doit permettre à un administrateur autorisé de gérer les données courantes sans console Cloudflare, SQL ou nouveau déploiement.

### Consultation

Liste des tables allowlistées et volumes; tableau paginé; recherche globale et par colonne; filtres, tri et pagination côté Worker/D1; détails, identifiants techniques, dates et révisions; navigation vers les données liées; état de synchronisation; exports CSV filtrés et diagnostics. Ne jamais télécharger une table entière par défaut.

Les relations à naviguer comprennent notamment évènement/journées, journée/mission de stock, transaction/lignes/mouvements, client/commandes/documents, recette/ingrédients et cuvée/matières consommées.

### Modification

Formulaires typés pour les données éditables : clients, événements, paramètres, catalogue, produits actifs, tarifs, offres, objectifs, listes/référentiels, utilisateurs/rôles et recettes/production. Valider les références et types côté Worker. Les modifications de tarifs ne réécrivent pas les montants historiques. Archivage/suppression uniquement selon les relations et la conservation métier.

Aucun éditeur SQL libre. Transactions, paiements, lignes de vente historiques, stock, clôtures, factures et documents comptables sont en lecture seule dans l’éditeur générique. Les corrections financières et de stock passent par des opérations métier traçables; une facture émise n’est pas modifiée directement en D1. Les formulaires adaptatifs, messages d’erreur et confirmations suivent la palette Lugdurum sur iPhone, iPad et ordinateur; les changements courants de tarifs, paramètres et objectifs ne nécessitent ni modification de code ni déploiement.

Les exports CSV sont paginés côté Worker et respectent les filtres, autorisations et données confidentielles. Les exports de résultats et du journal administratif sont disponibles uniquement pour les rôles habilités. Les audits peuvent être filtrés et exportés sans inclure de secret ni de jeton.

### Sécurité, audit et synchronisation

Contrôle du rôle admin exclusivement côté Worker; routes séparées; allowlist explicite de tables et colonnes; validation et requêtes paramétrées; transactions atomiques; révisions, conflits et prévention des écritures concurrentes. Chaque mutation en ligne requiert autorisation serveur et, pour les actions sensibles, confirmation explicite et motif obligatoire.

Journal append-only des modifications avec identifiant, utilisateur, date, table/clé, opération, anciennes/nouvelles valeurs nécessaires, motif et résultat. Exclure secrets et jetons. Donner une interface de consultation et une procédure compensatoire/restauration contrôlée. Les appareils vendeurs reçoivent le changement à leur prochaine synchronisation sans remplacer les opérations locales pendantes.

## Gate F — automatisation complète des déploiements Cloudflare depuis GitHub

### Objectif et périmètre

GitHub est la source de référence du code et des configurations déployables. Jérôme ne copie plus manuellement le code dans Cloudflare lors des évolutions courantes. Réutiliser le workflow Pages de préproduction existant et utiliser Wrangler ou l’action officielle Cloudflare lorsque cela convient.

Le périmètre versionné couvre Pages, LugdurumAPI, VosFactures, tous les Workers nécessaires, les configurations et bindings, ainsi que les migrations D1. Un Worker VosFactures ne doit pas être publié depuis le snapshot historique : son adaptation V3, ses tests et sa configuration indépendante doivent d’abord être prêts.

Chaque composant se déploie indépendamment : changer le frontend ne redéploie pas les Workers; changer VosFactures ne reconstruit pas l’application. Un workflow coordonné est disponible lorsque les contrats frontend/API/schéma l’exigent. Le pipeline vérifie les plages de compatibilité des versions client, Worker, API et schéma.

### État présent constaté sur cette branche

Le workflow v3-preprod-pages-deploy.yml déploie désormais le paquet Pages assaini sur le projet lugdurum-v3-preprod après les changements du frontend, avec tests du paquet et contrôle Access. Deux chaînes isolées sont ajoutées : v3-preprod-worker-deploy.yml pour LugdurumAPI, et v3-preprod-d1-migrations.yml pour les migrations additives. Elles sont chacune épinglées à la branche de chantier, à l’environnement GitHub lugdurum-v3-preprod et aux identifiants de développement du compte Lugdurum. La chaîne D1 teste le schéma localement, refuse les migrations modifiant un fichier existant ou contenant des opérations de suppression/correction, applique uniquement vers lugdurum-v3-dev et vérifie l’intégrité/la version publiée. La chaîne Worker attend que D1 expose le schéma attendu avant publication, puis vérifie la version et la santé après déploiement. Les composants Pages, API et D1 se déclenchent sur des chemins distincts; la production n’est ciblée par aucune chaîne.

Premier essai vérifié : Pages et le contrôle de migration passent au SHA f4860b6; le déploiement API atteint l’étape Cloudflare puis échoue avec le jeton actuel, et la chaîne D1 échoue au listing distant avec Cloudflare code 7403 (« compte non valide ou non autorisé à accéder au service »). Le compte e2d01eb15dd9753c10ea381c46421cb6 est confirmé comme celui de lugdurum@gmail.com; aucune migration ni publication Worker n’a été appliquée lors de ces échecs. Il faut remplacer la valeur du secret CLOUDFLARE_API_TOKEN de l’environnement GitHub lugdurum-v3-preprod par un jeton limité à ce compte et doté des permissions Cloudflare Pages: Edit, Workers Scripts: Edit et D1: Edit. Les workflows de production devront employer un environnement/jeton distinct. VosFactures reste sans workflow de déploiement tant que son code V3 n’est pas porté et qualifié; l’automatisation complète reste donc un gate ouvert.

### Séparation et sécurisation des environnements

Préproduction et production ont des bases D1, Workers, bindings, configurations, accès et secrets séparés. Les workflows de préproduction sont épinglés aux identifiants des ressources du compte Cloudflare Lugdurum et échouent si un compte, un Worker ou une base inattendus sont ciblés. Ils ne contiennent aucune voie de déploiement vers la production.

Les secrets sont dans les GitHub Actions Secrets et environnements protégés, limités au compte lugdurum@gmail.com et aux permissions minimales. Aucun secret n’est ajouté au frontend, au dépôt, à un artefact ou aux journaux. L’architecture définitive n’a aucune dépendance technique au compte deliriousfan7@gmail.com. Aucun workflow de la V3 ne déploie la production en réponse à une fusion ordinaire; la première bascule exige une autorisation explicite de Jérôme. Les déploiements concurrents sont sérialisés par composant/environnement.

### Chaîne par composant et contrôles après publication

Chaque chaîne comprend checkout du SHA visé, installation reproductible des dépendances, syntaxe, tests, validation du paquet, contrôle des configurations/bindings/compte, contrôle des migrations, build, publication uniquement dans l’environnement sélectionné, vérification de l’API/du schéma/du build réellement servi et journalisation. Un workflow vert n’est pas assimilé à une qualification fonctionnelle complète.

Pages, LugdurumAPI et VosFactures ont des déclencheurs indépendants liés aux chemins de leurs sources et configurations. Des déclenchements manuels contrôlés permettent une republication ciblée. Le workflow coordonné attend que les migrations compatibles et les versions de composants requises soient publiées et vérifiées. Les URL de santé sont bornées dans le temps; un échec ne déclenche pas automatiquement la production.

### Migrations D1

Chaque changement est un fichier SQL numéroté et immuable dans GitHub. Le workflow liste l’état appliqué, détecte les migrations en attente, vérifie l’ordre et la version cible, exécute les tests de migration sur une base synthétique isolée, sauvegarde la base de préproduction avant les évolutions sensibles, applique les migrations à la seule D1 de préproduction et relit le registre/intégrité après exécution. Le schéma attendu est contrôlé par la santé du Worker.

Les migrations de schéma sont séparées des imports métier. Privilégier les changements additifs et rétrocompatibles; les modifications destructives exigent sauvegarde, validation et approbation dédiées et ne sont jamais automatiques en production. Une restauration de schéma ne promet pas d’annuler les données écrites depuis son application.

### Traçabilité, compatibilité et retour arrière

Chaque déploiement consigne composant, environnement, branche, SHA, version applicative, identifiant de workflow, identifiant/version Cloudflare, date/heure, version D1, résultats des tests et vérifications de santé. Un diagnostic Lugdurum affiche les versions de frontend, service worker, Worker et schéma réellement utilisés.

Le cache et la mise à jour PWA empêchent l’utilisation silencieuse d’un contrat incompatible. Le retour arrière du frontend, de chaque Worker et la restauration des données D1 sont des opérations distinctes. Une ancienne version de code ne rejoue ni n’efface aucune vente. La procédure de retour V2 doit inclure les écritures V3 postérieures à la bascule afin d’éviter leur perte ou leur doublon. Le budget de fonctionnement vérifié reste 0 €; aucun pipeline ne provisionne une ressource payante.

## Gate G — qualification intensive isolée

Simuler plusieurs saisons commerciales complètes dans un environnement isolé avec exclusivement des données synthétiques. Le jeu de qualification comprend plusieurs milliers de ventes, trois vendeurs simultanés, plusieurs événements et missions de stock partagées entre plusieurs journées/événements, reports et réapprovisionnements, ventes professionnelles, dépôts-ventes, commandes Wix fictives, factures de simulation, moyens de paiement mixtes et interruptions SumUp simulées, annulations/remboursements, coupures réseau, fermeture brutale et redémarrage de PWA, conflits/rejeu de synchronisation, doublons, limites de stockage, indisponibilité externe, changements tarifaires, modifications administratives concurrentes, publications et retours arrière.

Chaque scénario vérifie les identifiants et relations, l’unicité des paiements/transactions, le total au centime, les lignes de vente, mouvements et soldes de stock, frais, clôtures, commandes et factures simulées. Des invariants avant/après sont conservés dans le rapport. Toute perte, double enregistrement, différence de montant ou référence orpheline non expliquée bloque le scénario.

La qualification comprend WebKit/Safari iOS/PWA, Chromium Android et ordinateur, mode hors connexion, synchronisation IndexedDB vers D1, charge sur plusieurs milliers d’écritures, migrations, conflits administratifs et reprise après déploiement/rollback. La stabilité de localStorage, les quotas, IndexedDB et les files en attente sont mesurés. Aucun paiement, facture, commande ou changement de production réel n’est autorisé par cette qualification.

## Gate H — performances et fiabilité

Comparer V2 et V3 sur le même appareil, réseau et jeu de données. Mesurer démarrage, accueil, ouverture de vente rapide, enregistrement local d’une vente, synchronisation, statistiques globales et produits, historique, tables administratives et exports, espace utilisé, nombre d’opérations en attente et comportement après plusieurs milliers de ventes et plusieurs années d’historique simulé.

Publier les distributions de temps et le protocole de mesure, avec conditions de réseau et de cache. Définir les seuils d’acceptation à partir d’une baseline V2 mesurée; ne pas inventer de résultat ou de SLO. Les tests de performance couvrent requêtes ciblées, pagination, index, agrégats SQL, transactions et synchronisation différentielle. La vente rapide ne doit pas être ralentie par l’administration, les imports ou les statistiques; Wix/les services externes indisponibles ne bloquent pas les modules indépendants.

## Gate I — sauvegarde, restauration et retour V2

Tester une sauvegarde intégrale D1 et la restauration depuis cette sauvegarde dans une base de test isolée; vérifier intégrité, décomptes, identifiants et agrégats. Documenter les responsabilités de sauvegarde Sheets, D1 et documents. Tester une restauration complète avant la bascule et la conservation des archives après celle-ci.

Le plan V2 inclut le gel/synchronisation de tous les appareils avant export et une procédure de retour. Après mise en production, les nouvelles écritures V3 sont conservées et réconciliées/rejouées vers V2 selon un protocole idempotent avant toute reprise V2; un simple rollback du frontend/Worker n’est pas une restauration des données. Tester ce chemin avec des ventes synthétiques, des paiements simulés et des écritures en attente. Aucun retour arrière ne supprime les écritures enregistrées après le dernier déploiement.

Conserver Google Sheets, Apps Script, anciens Workers, ressources V2, documents et sauvegardes. Leur suppression est hors périmètre sans autorisation explicite séparée. Budget de fonctionnement et de restauration : 0 €.

## Gate J — matrice exhaustive avant bascule

Tenir à jour une matrice avec preuve et référence de commit/run pour chaque case. Une case n’est cochée qu’après résultat reproductible. Minimum obligatoire :

- [ ] Inventaire de tous les fichiers, fonctions et déclencheurs Apps Script terminé et qualifié individuellement.
- [ ] Équivalent V3 testé pour chaque comportement Apps Script, sans exception, ou écart justifié et validé explicitement.
- [ ] Test relié à chaque comportement migré; aucune fonction ou route auxiliaire laissée sans qualification.
- [ ] Parité fonctionnelle V2/V3 complète et comparaison finale avec le main courant.
- [ ] Inventaire final des onglets/colonnes, dont Wix, puis migration intégrale des 28 onglets recensés à actualiser.
- [ ] Rapprochement Sheets/D1 exhaustif : comptes, identifiants, dates, centimes, CA global/annuel/vendeur/événement/canal, quantités, paiements, frais, stock, commandes, documents, factures, relations et orphelins expliqués.
- [ ] Historique métier intégral préservé; Sheets conservé comme archive.
- [ ] VosFactures intégré, historique et numérotation continus, idempotence et reprises simulées sans facture réelle.
- [ ] Aucun service V3 ne dépend du compte Cloudflare personnel; tous les Workers nécessaires versionnés et déployés depuis GitHub.
- [ ] SumUp validé par simulations; aucun paiement réel de qualification.
- [ ] Wix validé sans vrais achats; import historique/API/webhooks dédupliqués et statistiques non bloquantes.
- [ ] Google Agenda et autres intégrations V2 qualifiés.
- [ ] Qualification intensive multi-saisons réussie sans perte ni doublon.
- [ ] Offline, file d’attente, reprise appareils, conflits et migrations validés.
- [ ] Aucun enregistrement de donnée métier dans localStorage; alerte non bloquante à 1 Mo; estimation d’occupation quasi constante.
- [ ] Erreurs/quota IndexedDB, données en attente, tentatives SumUp non résolues et double encaissement couverts.
- [ ] Service worker, cache et mise à jour de PWA compatibles entre versions.
- [ ] Validation physique iPhone/Safari/PWA, Android et desktop.
- [ ] Benchmarks V2/V3 publiés et vente rapide non ralentie.
- [ ] Sauvegarde/restauration de Sheets, D1 et documents testées.
- [ ] Retour V2 testé avec des écritures post-bascule synthétiques préservées.
- [ ] Administration des données opérationnelle : consultation, filtre, tri, pagination, détail, relations, export et modifications autorisées.
- [ ] API d’administration sécurisée côté Worker, audit, concurrence, confirmation/motif et propagation appareils démontrés.
- [ ] Modification courante catalogue, prix, paramètres, objectifs et référentiels sans code ni déploiement.
- [ ] GitHub déploie Pages, LugdurumAPI, VosFactures et tout autre Worker séparément et de manière coordonnée quand nécessaire.
- [ ] Migrations D1 versionnées, répertoriées, testées, vérifiées et publiables depuis GitHub.
- [ ] Environnements préproduction/production isolés; aucun workflow préproduction ne peut modifier la production.
- [ ] Tests obligatoires, branche de référence protégée, concurrence de déploiement contrôlée et première bascule sous autorisation explicite.
- [ ] Versions/IDs réellement déployés, résultats post-publication, rollback de code et récupération de données tracés.
- [ ] Budget de fonctionnement effectivement vérifié à 0 €.
- [ ] Autorisation écrite explicite de Jérôme donnée après revue de tous les éléments.

## Gate K — poursuite, bascule et limites d’autorisation

Poursuivre les audits, développements, migrations techniques, corrections et qualifications autorisés; ne pas se limiter à ajouter des documents. Maintenir à jour journal technique, matrice Apps Script, matrice de parité V2/V3, gates, résultats de qualification, instructions de reprise, procédures de déploiement et de restauration. En cas de blocage sur un composant, le décrire précisément et continuer les chantiers indépendants qui ne dépendent pas de lui.

La mise en production n’est autorisée qu’après validation de toutes les cases du Gate J, comparaison finale avec main, sauvegarde/synchronisation des appareils, rapport d’import et de rapprochement, retour arrière démontré et autorisation explicite de Jérôme. La PR #78 reste en brouillon et non fusionnée jusque-là.

Cette autorisation de travail ne vaut pas autorisation de créer des factures réelles, d’effectuer des paiements, de modifier les données de production, de geler la V2, de migrer définitivement les appareils ou de supprimer des ressources historiques.

## Mise en œuvre — 15 décembre 2026

Le premier lot du module obligatoire « Administration des données » est maintenant préparé dans la branche V3 : routes Worker dédiées et réservées au rôle administrateur, consultation paginée des tables, recherche globale et par colonne, tri, détail, export CSV filtré, historique de modifications, révisions optimistes et édition/ajout limité aux tables et champs explicitement autorisés. Les ventes, paiements, stocks, clôtures, commandes et factures restent protégés contre l’éditeur générique et nécessitent des procédures métier dédiées. Toute écriture administrative exige une connexion en ligne, une confirmation explicite, un motif et crée une entrée d’audit ainsi qu’une entrée de changement pour la synchronisation.

Ce lot ne valide pas encore le critère de réussite de la section 10 : les tests CI, l’expérience iPhone, la propagation réelle vers des appareils synchronisés, la restauration d’une correction et la validation fonctionnelle par Jérôme restent à démontrer. La migration 0010 ajoute le journal d’audit D1 et la révision optimiste des objectifs.

Les workflows séparés Pages, Worker API et migrations D1 sont en place en préproduction. Les déploiements API et D1 demeurent bloqués tant que le secret GitHub ne porte pas les permissions Cloudflare Workers Scripts: Edit et D1: Edit limitées au compte Lugdurum. La branche ne doit pas tenter de contourner cette restriction; Pages reste son composant déployable séparément. La première bascule en production exige toujours une autorisation explicite.
