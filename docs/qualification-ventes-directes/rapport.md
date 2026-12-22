# Qualification des ventes directes V2

## Références

La référence de comparaison est main 53af26698073c2655606f8e4724a8a53a39221d3. Les sources applicatives de main ont été conservées. La simulation de lecture de maintenance du test accueil a été reprise à l’identique depuis le candidat pour éviter des appels externes. Aucun paiement ni classeur de production n’a été modifié.

## Node

La suite de main donne 226 réussites et 11 échecs sur 237. La suite candidate donne 239 réussites et 11 échecs sur 250. Les onze noms en échec sont identiques après comparaison des sorties des deux commandes. Un échec concerne la version CSS attendue et dix concernent un environnement de test sans window.location.pathname. Les assertions sont conservées.

- Diagnostic : mesure sans lire les données sensibles ni effacer la file
- LugdurumAPI : capacité mixte explicite, versions historiques auditées et refus par défaut
- LugdurumAPI : localStorage plein ne fait jamais semblant de sauvegarder
- LugdurumAPI : paiement SumUp stocké durablement sans POST, avec lignes et sortie
- LugdurumAPI : paiement mixte garde un seul transaction_id et un seul bundle stock idempotent
- LugdurumAPI : quota de la file déclenche nettoyage ciblé puis une seule sauvegarde durable
- LugdurumAPI : refus si paiement non validé ou référence différente
- LugdurumAPI : retry du même paiement n'ajoute pas une seconde vente
- LugdurumAPI : un stockage silencieusement défaillant ne valide jamais la file
- LugdurumAPI : une vente ou un frais hors ligne échoue clairement sans stockage
- Toutes les pages HTML utilisent le correctif anti-rebond

## Navigateur

La suite de main donne 180 réussites et 18 échecs sur 198. Chaque scénario ci-dessous échoue dans les trois configurations WebKit iPhone, Chromium Android et Chromium bureau. Les échecs du candidat sont comparés à ces identifiants. Le détail de la dernière exécution figure ci-dessous.

| Fichier et ligne | Scénario |
| --- | --- |
| tests/e2e/home.spec.cjs:749:1 | les trois paliers Noël restent compacts, proportionnels et recalculés aux seuils exacts |
| tests/e2e/home.spec.cjs:904:1 | le nouveau frontend garde les trois paliers avec la réponse legacy de production |
| tests/e2e/home.spec.cjs:944:1 | un ancien cache de progression reste cohérent hors ligne sans nouvelle requête API |
| tests/e2e/home.spec.cjs:1111:1 | signale une donnée indisponible quand aucun total connu ne peut être conservé |
| tests/e2e/home.spec.cjs:1168:1 | régression accueil : contexte vendeur en ligne malgré objectif déjà en cache |
| tests/e2e/pwa-diagnostic.spec.cjs:131:1 | la récupération vendeur fonctionne hors ligne sans exposer les outils de transactions |

La dernière exécution du candidat donne 244 réussites, 18 échecs et 2 scénarios ignorés sur 264. La liste des couples scénario et navigateur en échec est identique à celle de main. Les scénarios ciblés de vente directe réussissent.

Le budget de temps global de cette dernière exécution est de 30 secondes par test avec deux workers. Le test de paiement mixte dispose aussi de 30 secondes pour WebKit. Une première exécution avec trois workers et 15 secondes a signalé deux délais dépassés sur WebKit. La navigation sous l’en-tête fixe a été corrigée et la qualification complète a été relancée. Les assertions sont conservées. La comparaison main initiale utilisait le délai de 15 secondes.

Le scénario PWA hors ligne est ignoré sur WebKit par le test existant. Le nouveau scénario de correction hors ligne utilise la même restriction. Chromium vérifie la réouverture et la reprise de la file sans nouvelle vente ni règlement supplémentaire. Le navigateur WebKit est automatisé et ne remplace pas un essai sur iPhone physique.

## Corrections et statistiques

Les tests serveur simulent les quatre onglets, les rejouages, les versions précédentes, les paiements conservés et les écritures interrompues. Le test d’installation répète la fonction sur un classeur simulé et vérifie la conservation des données. Les tests navigateur couvrent le parfum, le format, la quantité, le prix et la composition des coffrets. Les statistiques sont vérifiées avec un total corrigé et un règlement déjà présent. Le test d’objectif conserve les trois paliers et exclut une vente directe du périmètre des marchés de Noël.

## Captures comparatives

Les captures utilisent des données synthétiques en WebKit iPhone émulé. Les mêmes composants et paniers sont utilisés dans les deux contextes. Le virement apparaît uniquement dans les ventes directes.

- produits [Direct](direct-produits.jpg) · [Événement](evenement-produits.jpg)
- coffret [Direct](direct-coffret.jpg) · [Événement](evenement-coffret.jpg)
- panier [Direct](direct-panier.jpg) · [Événement](evenement-panier.jpg)
- reglement [Direct](direct-reglement.jpg) · [Événement](evenement-reglement.jpg)
- mixte [Direct](direct-mixte.jpg) · [Événement](evenement-mixte.jpg)

## Limites

Aucun débit SumUp réel, déploiement, accès en écriture au classeur de production ou essai physique sur iPhone n’a été effectué. La qualification des contraintes du navigateur réel et du retour bancaire reste à réaliser après autorisation. La barre bleue Noël 2026 garde son périmètre événementiel. Aucun objectif annuel global distinct n’a été identifié dans la V2.
