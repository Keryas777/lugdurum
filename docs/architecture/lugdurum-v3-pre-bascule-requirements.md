# Lugdurum V3 — exigences complémentaires et gates avant bascule

État relu le 12 décembre 2026. Ce document transforme les exigences complémentaires en critères de réalisation et d’autorisation de bascule pour la PR #78. Il ne déclare aucun domaine terminé par simple présence d’une page, d’un schéma ou d’un contrat API.

## Références et règle de continuité

- Dépôt : Keryas777/lugdurum.
- PR #78 : ouverte, en brouillon, non fusionnée.
- Branche : work/lugdurum-v3-indexeddb-d1. HEAD vérifié avant ce complément : e77173220c444f8623352001b9db847f41e38df6.
- main vérifié : 9a628825235bbf1990766d796d71452ab2036b89, avec le rattrapage de la PR #99 déjà intégré à la branche.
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

Le premier relevé source au commit 9a628825235bbf1990766d796d71452ab2036b89 comprend 14 fichiers sous apps-script/ et 817 constructions function/arrow repérées. Il révèle un nom global répété, withDocumentLock_, à qualifier. Le manifeste ne déclare pas de déclencheur; cela ne permet pas de conclure qu’aucun déclencheur installable n’existe dans le projet Apps Script.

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

Aucun éditeur SQL libre. Transactions, paiements, lignes de vente historiques, stock, clôtures, factures et documents comptables sont en lecture seule dans l’éditeur générique. Les corrections financières et de stock passent par des opérations métier traçables; une facture émise n’est pas modifiée directement en D1.

### Sécurité, audit et synchronisation

Contrôle du rôle admin exclusivement côté Worker; routes séparées; allowlist explicite de tables et colonnes; validation et requêtes paramétrées; transactions atomiques; révisions, conflits et prévention des écritures concurrentes. Chaque mutation en ligne requiert autorisation serveur et, pour les actions sensibles, confirmation explicite et motif obligatoire.

Journal append-only des modifications avec identifiant, utilisateur, date, table/clé, opération, anciennes/nouvelles valeurs nécessaires, motif et résultat. Exclure secrets et jetons. Donner une interface de consultation et une procédure compensatoire/restauration contrôlée. Les appareils vendeurs reçoivent le changement à leur prochaine synchronisation sans remplacer les opérations locales pendantes.

## Gate F — automatisation des déploiements Cloudflare

Le message source s’interrompt à « 11.1. Object ». Les critères ci-dessous sont une traduction prudente de l’exigence générale d’automatisation; ils ne remplacent pas le texte manquant.

### État présent constaté sur cette branche

Le workflow `.github/workflows/v3-preprod-pages-deploy.yml` déploie le paquet Pages assaini sur le projet `lugdurum-v3-preprod`, avec un jeton stocké dans l’environnement GitHub dédié, puis vérifie la protection Access. Son déclencheur est actuellement limité au changement du fichier `.github/v3-preprod-deploy.trigger`; une modification ordinaire du frontend ne lance donc pas, à elle seule, ce déploiement.

Le workflow de contrôle V3 construit et teste le frontend, vérifie la génération des migrations/schémas et lit la santé du Worker/D1 existants. Aucun workflow Cloudflare dédié au déploiement du Worker, ni à l’application automatisée et vérifiée des migrations D1, n’a été trouvé parmi les workflows de cette branche. Les contrôles de santé ne prouvent pas qu’un nouveau Worker ou schéma ait été publié. L’automatisation Cloudflare complète n’est donc pas encore réalisée.

### Critères bloquants de la cible

- GitHub Actions construit et contrôle les artefacts versionnés; les changements validés de la branche convenue publient automatiquement l’aperçu Pages et le Worker de développement du compte Lugdurum. Les migrations D1 sont séquencées, idempotentes, appliquées uniquement à la base de développement isolée et vérifiées avant publication du Worker.
- Chaque étape vérifie explicitement l’identifiant du compte, le nom/identifiant de la ressource et l’environnement autorisés. Un contrôle bloque toute cible du compte personnel, une ressource de production non autorisée, un secret intégré à un artefact, une migration invalide ou un état de schéma inattendu.
- Les jetons restent dans les secrets d’un environnement GitHub protégé, avec les permissions minimales nécessaires; aucune valeur secrète n’est écrite dans les logs, le frontend ou le dépôt.
- Une publication ne s’exécute qu’après les contrôles requis. Les secrets, données et ressources de préproduction sont séparés de la production. Le déploiement définitif a un workflow distinct et une autorisation protégée; aucun workflow de cette PR ne le déclenche.
- Chaque déploiement consigne le SHA source, les versions Worker/API, schéma D1 et build Pages, ainsi que l’URL. Les vérifications après publication sont bornées dans le temps. En cas d’échec, l’ancienne version servie est conservée ou le retour à celle-ci est démontré; l’état des données D1 et les limites d’un rollback de code sont documentés.
- Les versions de PWA, service worker et API sont compatibles; le pipeline vérifie les stratégies de cache et empêche qu’un ancien client écrive avec un contrat incompatible.
- Le coût de fonctionnement reste vérifié à 0 € pour chaque service utilisé. Aucun déploiement ne peut provisionner silencieusement une nouvelle ressource payante.

Les workflows observés sur cette branche comprennent les contrôles V3, la validation navigateur, la vérification Apps Script, la vente rapide, le smoke en lecture seule et le déploiement Pages de préproduction. Cela ne constitue pas encore le pipeline de déploiement Cloudflare complet décrit ci-dessus.

Les détails de la section 11.1 et des sections suivantes devront être ajoutés à réception de la partie manquante.

## Gate G — autorisation avant bascule

La bascule n’est envisageable qu’après tous les gates précédents, comparaison finale avec le main du moment, suite de tests représentative sur WebKit/iOS, Chromium/Android et ordinateur, synchronisation et sauvegarde de tous les appareils, rapport de rapprochement signé, procédure de retour arrière testée, coûts vérifiés à 0 € et validation écrite distincte de Jérôme.

Aucun test réel de paiement, création de facture, import Wix, transfert/migration appareil, gel Sheets, changement de production ou nettoyage de ressources historiques n’est autorisé par le présent document.
