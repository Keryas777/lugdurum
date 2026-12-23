# Ventes directes — qualification corrective V2

## Référence et incident

La référence de départ est main `346e50084aa3db1f6269117ded208e9b7e7ed938`. La PR #105 est fusionnée. La PR #78 reste indépendante, ouverte en brouillon. La page GitHub Pages et l’API de production ont été consultées en lecture seule. L’API directe répondait prête, avec zéro vente, ligne et règlement à la lecture. Aucun débit ni aucune écriture de vente de production n’a été réalisé. Le stockage de l’iPhone de Jérôme n’est pas accessible à cette qualification.

Dans `docs/vente-rapide.js`, `getTicketTotal()` additionnait des nombres décimaux. Pour 29,99 € et 33,99 €, le résultat JavaScript de type number était `63.980000000000004`. Dans `saveTicket()`, `moneyToCents(getTicketTotal())` refusait cette précision et renvoyait null. La saisie « 60 » de type string donnait 6000 centimes, puis la comparaison `6000 > null` déclenchait « Montant de vente invalide. ». Le défaut se produisait avant la constitution du bundle, la sauvegarde de la tentative et l’appel à la file. Le parcours événementiel partageait le calcul, mais ne faisait pas cette comparaison à cet endroit.

La reproduction navigateur sur le code de départ a constaté le message et zéro appel à la file directe. L’inspection du chemin de code confirme que cette tentative n’atteint pas l’écriture du ticket. La lecture de production n’a trouvé aucune vente directe. Les éventuels états locaux sur l’iPhone restent à vérifier sur l’appareil.

Le total partagé est désormais additionné en centimes par unité et quantité. La saisie accepte le point et la virgule, et les montants invalides sont refusés avant toute opération de paiement. La saisie utilise un champ texte à clavier décimal. Les tests précédents employaient des tarifs entiers ou des sommes ne révélant pas ce résidu binaire et ne couvraient pas ce panier dans le parcours complet.

## Sept corrections

1. Deux dates inclusives, initialisées au premier jour du mois et à aujourd’hui, avec contrôle d’ordre. Les filtres vendeur et règlement se combinent avec les dates.
2. Bouton Nouvelle vente sur toute la largeur intérieure.
3. État de synchronisation compact en succès, visible en attente, en cours, hors connexion ou en erreur.
4. Titre complet autorisé sur deux lignes selon la largeur.
5. Espacement supérieur réduit sur mobile, en conservant la place de l’en-tête fixe.
6. Barres proportionnelles par vendeur et par moyen. Le CA utilise le total commercial final. Les règlements sont ventilés par moyen, y compris les paiements mixtes et partiels, pour les ventes de la période sélectionnée. Les dates de paiement ne modifient pas le périmètre de cette vue par date de vente.
7. Calcul en centimes et validation partagée du montant. Le scénario 63,98 € ramené à 60 € conserve deux lignes et un règlement de 60 €, avec une remise de 3,98 €.

Le volet de répartition reste replié par défaut. Les quatre indicateurs sont conservés. Le Dashboard annuel inclut le CA direct, tandis que les objectifs de Noël restent limités aux journées événementielles. Aucun changement de structure Sheets ou de code Apps Script n’est nécessaire.

## Captures isolées

Les captures ont été produites sous Chromium en émulation mobile et avec des données de test. Elles ne constituent pas une validation physique iPhone.

- [Historique avant](avant-historique.jpg) et [historique après](historique.jpg)
- [Erreur avant](avant-erreur.jpg) et [panier corrigé](panier-60.jpg)
- [Confirmation à 60 €](confirmation-60.jpg)
- [Dates](periode.jpg) et [répartition](repartition.jpg)

## Qualification

La suite Node compte 237 réussites et 14 échecs avant comme après. La suite navigateur de référence compte 244 réussites et 18 échecs. Après modification, la suite complète exécutée compte 286 réussites, 18 échecs et 2 scénarios ignorés. Les tests ajoutés ensuite ont été exécutés séparément. La qualification ciblée des ventes directes et de la PWA compte 85 réussites et 8 scénarios ignorés selon le navigateur. Les trois nouveaux scénarios WebKit PWA passent. Les deux tests de statistiques passent sous Chromium. Une dernière sélection de 45 tests des montants, de la période et des statistiques passe sur les trois navigateurs. Une exécution intermédiaire avait perdu sa configuration locale pendant le lancement des workers. Elle a été relancée avec succès.

Les suites de référence et les suites après modification utilisent le même environnement local. Les échecs historiques sont comparés par nom de test et navigateur. Les deux tests PWA WebKit historiques restent ignorés par leur condition d’origine. Trois nouveaux tests WebKit utilisent un serveur HTTP local isolé, sans appel bancaire ni écriture de production. Ils vérifient la réouverture hors ligne, le rejeu unique d’une correction et la synchronisation du cas à 60 €. Le serveur local est nécessaire pour observer les POST de façon fiable avec WebKit.

### Échecs historiques Node

Avant et après, les mêmes 14 tests échouent. Un test d’anti-rebond attend une ancienne version CSS. Dix tests de l’API SumUp et du diagnostic échouent sur une propriété location absente de leur environnement simulé. Trois tests de contexte de journée échouent sur la sélection de mission ou de journée. Aucun test historique n’a été retiré ou assoupli. Les tests concernés sont les suivants.

- Toutes les pages HTML utilisent le correctif anti-rebond
- LugdurumAPI : paiement SumUp stocké durablement sans POST, avec lignes et sortie
- LugdurumAPI : retry du même paiement n'ajoute pas une seconde vente
- LugdurumAPI : paiement mixte garde un seul transaction_id et un seul bundle stock idempotent
- LugdurumAPI : refus si paiement non validé ou référence différente
- LugdurumAPI : localStorage plein ne fait jamais semblant de sauvegarder
- LugdurumAPI : quota de la file déclenche nettoyage ciblé puis une seule sauvegarde durable
- LugdurumAPI : un stockage silencieusement défaillant ne valide jamais la file
- LugdurumAPI : une vente ou un frais hors ligne échoue clairement sans stockage
- Diagnostic : mesure sans lire les données sensibles ni effacer la file
- LugdurumAPI : capacité mixte explicite, versions historiques auditées et refus par défaut
- 2 téléphones : J1, stock disponible depuis mouvements et CA commun retrouvés
- CA retardé : J2 est utilisable sans attendre les statistiques
- Ancien cache J2 : priorité à la journée du jour sur la même mission
- Toutes les pages HTML utilisent le correctif anti-rebond
- LugdurumAPI : paiement SumUp stocké durablement sans POST, avec lignes et sortie
- LugdurumAPI : retry du même paiement n'ajoute pas une seconde vente
- LugdurumAPI : paiement mixte garde un seul transaction_id et un seul bundle stock idempotent
- LugdurumAPI : refus si paiement non validé ou référence différente
- LugdurumAPI : localStorage plein ne fait jamais semblant de sauvegarder
- LugdurumAPI : quota de la file déclenche nettoyage ciblé puis une seule sauvegarde durable
- LugdurumAPI : un stockage silencieusement défaillant ne valide jamais la file
- LugdurumAPI : une vente ou un frais hors ligne échoue clairement sans stockage
- Diagnostic : mesure sans lire les données sensibles ni effacer la file
- LugdurumAPI : capacité mixte explicite, versions historiques auditées et refus par défaut
- 2 téléphones : J1, stock disponible depuis mouvements et CA commun retrouvés
- CA retardé : J2 est utilisable sans attendre les statistiques
- Ancien cache J2 : priorité à la journée du jour sur la même mission

### Échecs historiques navigateur

Les six mêmes tests échouent dans chacun des trois projets, soit 18 échecs. Les cinq premiers concernent le seuil ou le cache de progression et le contexte d’accueil dans `tests/e2e/home.spec.cjs`. Le sixième concerne la récupération vendeur hors ligne dans `tests/e2e/pwa-diagnostic.spec.cjs`.

- les trois paliers Noël restent compacts, proportionnels et recalculés aux seuils exacts
- le nouveau frontend garde les trois paliers avec la réponse legacy de production
- un ancien cache de progression reste cohérent hors ligne sans nouvelle requête API
- signale une donnée indisponible quand aucun total connu ne peut être conservé
- régression accueil : contexte vendeur en ligne malgré objectif déjà en cache
- la récupération vendeur fonctionne hors ligne sans exposer les outils de transactions

La comparaison des listes avant et après ne montre aucun nouvel échec. Les tests de la nouvelle interface couvrent 320, 375, 390 et 430 px, les filtres, les paiements mixtes et les saisies avec point ou virgule.

## Publication et retour arrière

Après validation explicite de la PR, fusionner le frontend selon la procédure habituelle. Vérifier la réussite de GitHub Pages puis les fichiers servis, l’écran direct et la mise à jour du service worker. La version du cache est renouvelée. Aucun déploiement Apps Script ni aucune installation de feuille n’est requis.

En cas d’incident, suspendre les nouvelles saisies, relever les opérations locales en attente et revenir au frontend précédent par une PR de revert. Conserver les files et les identifiants. Vérifier la synchronisation avant reprise des saisies. Ne supprimer aucune donnée commerciale.

Sur iPhone, vérifier le titre et les dates natives, le clavier décimal, le panier, les coffrets, les règlements et l’historique. Tester la réouverture hors ligne et la reconnexion avec un environnement de qualification. Une validation physique reste nécessaire.

## Reprise V3

Reporter le calcul en centimes et les règles de saisie dans le moteur partagé IndexedDB et le Worker. Conserver la validation serveur, les identifiants de vente et de règlement, les corrections et leurs versions. Reprendre les filtres inclusifs, les barres et leurs règles de calcul, les styles mobiles et les tests. Importer à la bascule toutes les ventes, lignes, corrections et tous les règlements V2, y compris les versions historiques. Vérifier l’idempotence des imports et des rejouages. La PR #78 n’est pas modifiée.
