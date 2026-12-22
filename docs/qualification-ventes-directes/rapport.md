# Qualification des ventes directes V2

## Résultats

- Tests Node complets après modification des contrôles de publication compris, 236 réussites sur 247. Les 11 échecs existaient sur main, qui obtenait 226 réussites sur 237. Ils concernent la version CSS attendue du diagnostic et le banc de test SumUp qui ne fournit pas `window.location.pathname`.
- Tests navigateur ciblés Ventes directes, 44 réussites et 1 scénario ignoré. Le scénario PWA hors ligne est exécuté sur Chromium uniquement. Les autres scénarios couvrent Chromium mobile et bureau, ainsi que WebKit en émulation iPhone.
- Suite navigateur complète après correction des simulations de lecture de maintenance, 215 réussites, 18 échecs et 1 scénario ignoré sur 234. Trois scénarios de diagnostic et quinze scénarios d’accueil échouent également sur main. Les quinze échecs d’accueil ont été reproduits sur main avec la même simulation isolée. Les assertions sont conservées.
- Les neuf vérifications supplémentaires de retour SumUp et de quota ont été exécutées séparément avant leur ajout à la suite. Elles sont comprises dans les 44 réussites ciblées.

Les simulations de l’accueil réutilisent désormais les données de la fixture pour les lectures de maintenance. Cela évite les appels externes non simulés et conserve les contrôles d’absence de requête externe.

## Scénarios directs

Le cas VP + AT à 60 € utilise uniquement des données isolées. Les tests comparent les tuiles et le panier avec Vente rapide événementielle. Ils couvrent les coffrets, les dates antérieures, les ventes sans client, le vendeur choisi par un administrateur, la remise, le virement, la CB déjà reçue, le paiement mixte déjà reçu et le règlement partiel. Le retour SumUp simulé est testé avec confirmation et annulation. Aucun débit réel n’est effectué.

Les largeurs 320, 375, 390 et 430 px sont vérifiées sans débordement horizontal. Les tests vérifient la reprise du panier, la réouverture hors ligne, l’envoi de la file après reconnexion et le refus explicite de sauvegarde lorsque le quota est saturé. Un test statistique contrôle le CA des quatre canaux et le total des produits directs. Les tests Node couvrent les rejouages, corrections et paiements successifs, ainsi que le routage des écritures.

## Captures comparatives

Données synthétiques, WebKit en émulation iPhone.

- [Produits directs](direct-produits.jpg) et [produits événementiels](evenement-produits.jpg)
- [Panier direct](direct-panier.jpg) et [panier événementiel](evenement-panier.jpg)

## Limites

Aucun iPhone physique, paiement SumUp réel, déploiement Apps Script ni écriture Sheets de production n’a été utilisé. L’environnement a utilisé WebKit Playwright et un exécutable Chromium local compatible. Le service worker hors ligne a été qualifié sur Chromium. Les corrections des produits après synchronisation restent à prévoir. Les objectifs de Noël restent limités à leurs journées événementielles. Aucun objectif annuel global distinct n’a été trouvé dans le code V2.

La vérification distante du déploiement nécessite les accès GitHub Actions et Apps Script. Le contrôle local du périmètre a été testé avec une copie de main comme référence. Une différence entre la production réelle et main doit être rapprochée avant publication.
