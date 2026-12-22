# Contribuer à Lugdurum

## Validation mobile frontend

Lugdurum est utilisé sur iPhone et Android. Toute modification du frontend qui touche une interface, un parcours ou un comportement observable doit être vérifiée sur les deux profils mobiles Playwright :

- **WebKit avec profil iPhone 14** : projet `webkit-iphone`.
- **Chromium avec profil Pixel 7** : projet `chromium-android`.

Lancer la suite navigateur complète avec :

```sh
npm run test:e2e:home
```

Cette commande exécute les projets iPhone WebKit, Android Chromium et desktop définis dans `playwright.config.cjs`. La validation mobile n’est considérée complète que si les deux projets mobiles réussissent. Un test ciblé exécuté sur une seule plateforme ne remplace pas cette vérification croisée.

Le workflow GitHub Actions **Validation navigateur accueil vendeur** exécute la suite et conserve les rapports, captures et traces en artefacts. Vérifier ces résultats avant de proposer une modification frontend.

Pour un défaut mobile ou un parcours qui varie selon la plateforme, ajouter ou adapter une couverture qui reproduit le comportement sur les deux profils. Conserver les assertions existantes : ne pas les affaiblir et ne pas désactiver de tests pour obtenir un résultat vert.
