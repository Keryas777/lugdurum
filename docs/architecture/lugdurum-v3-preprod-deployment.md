# Déploiement de la préproduction Lugdurum V3

État vérifié le 12 décembre 2026 pour la PR #78.

## Projet et protection

Le seul projet utilisé est lugdurum-v3-preprod, en Direct Upload. La branche de production Cloudflare reste main. L’aperçu V3 est publié sur la branche preview v3-preprod; le déploiement Pages n’a modifié ni Worker ni D1.

Le compte Cloudflare Lugdurum (lugdurum@gmail.com) possède déjà les applications Access pour lugdurum-v3-preprod.pages.dev et *.lugdurum-v3-preprod.pages.dev. Elles utilisent One-time PIN, autorisent les deux adresses configurées et gardent les sessions huit heures. Ne pas recréer ni modifier ces applications. Les challenges anonymes sont confirmés après publication.

L’environnement GitHub lugdurum-v3-preprod est restreint à work/lugdurum-v3-indexeddb-d1 et contient CLOUDFLARE_API_TOKEN. Le jeton Pages Edit n’est jamais lu, demandé ou affiché. Le connecteur GitHub ne donne pas accès à la valeur; Wrangler l’a utilisé dans un job limité.

## Déclenchement et secret

Le déploiement écoute seulement push sur work/lugdurum-v3-indexeddb-d1 lorsque .github/v3-preprod-deploy.trigger change. Les commits ordinaires ne déclenchent pas de publication. Garder PR #78 en brouillon; ne pas fusionner.

Le workflow construit et scanne le paquet sans secret, installe Wrangler épinglé en version 4.172.1, puis injecte le secret uniquement dans l’étape wrangler pages deploy. Le projet et l’alias preview sont définis explicitement, la sortie brute est masquée et capturée temporairement. Le paquet et son inventaire récursif sont vérifiés avant publication.

Le vérificateur teste la racine et chaque ressource statique sur chaque URL de déploiement, l’alias preview et l’origine Pages principale. Il limite les hôtes aux origines HTTPS du projet, ne suit pas les redirections et échoue si une ressource n’est pas protégée.

## Déploiement courant — 12 décembre 2026

Le workflow GitHub Actions `48986302753` a publié le paquet assaini pour le commit `73bb42203768c948ca4b902de796e76f25f08c9b`. L’API Cloudflare confirme l’environnement `preview`, le statut `success`, la branche Pages `v3-preprod` et l’identifiant `b218192b-4712-4a4f-b3ac-33209d046c3e`.

- URL directe : https://b218192b.lugdurum-v3-preprod.pages.dev
- Alias preview : https://v3-preprod.lugdurum-v3-preprod.pages.dev
- Branche de production configurée : `main`, inchangée
- Paquet : 67 fichiers source reproductibles et assainis; le module Statistiques produits est le 13ᵉ module du hub.
- Challenge Access : 67 chemins sur les trois origines, soit 201 requêtes anonymes challengées. Wrangler était épinglé à `4.172.1`; le jeton restait limité à cette étape.

La page et ses ressources sont protégées. La dernière navigation authentifiée vers un lien interne reste bloquée par la politique d’URL du navigateur cloud; il n’y a pas eu de contournement. Les E2E synthétiques du nouveau module sont verts sur WebKit mobile, Chromium mobile et desktop. Ils ne prouvent pas le login métier ni la lecture live des statistiques D1.

## Worker développement et vérifications API/CORS

Le Worker `lugdurum-api-v3-dev` a été remplacé par le code .46 via l’endpoint de contenu du seul Worker de développement. Les bindings existants et le secret serveur n’ont pas été modifiés; l’endpoint health live n’expose aucune donnée métier.

Le run de fondation `48985993227`, relancé après le déploiement Worker, confirme HTTP 200, environnement `development`, API .46, D1 réellement appliquée `0008` et base prête. Le CORS accepte quatre origines prévues — URL b218192b, alias, domaine racine et sous-domaine conforme — et rejette trois origines interdites sans ACAO. Le premier passage de ce run a vu `.45` car il s’est achevé avant l’upload .46; le rerun post-déploiement est vert.

Les endpoints produit sont présents en préproduction, mais aucune requête métier agrégée n’a été faite sur D1 distante. Les tests SQLite synthétiques vérifient les tables absentes, les canaux, les coffrets, les filtres, la pagination et les erreurs Wix finies. D1 reste en `0008`; la migration `0009` n’a pas été appliquée et aucun gate d’écriture n’a été ouvert.

## Prochain jalon non publié — résultats annuels Wix

Le dashboard annuel V3 doit encore intégrer les agrégats Wix du canal `internet`, conserver les filtres multi-canaux V2 et isoler une indisponibilité Wix des résultats marchés/cavistes. La prochaine étape est l’implémentation et les tests SQL synthétiques, sans historique complet ni requête Wix réelle. La publication privée suivante dépendra de CI vert et ne modifiera que la branche preview `v3-preprod`.

## Historique du premier upload

Le premier marqueur bbb6cfe54c4f4054a57a3dfc7bfb3ab49476d3b1 a lancé le run 48898706727 et le déploiement a9204836-a4d9-4652-9c2f-f3a7a16c792c. Ce paquet initial a été remplacé par le déploiement courant f626961b; ne pas le confondre avec la version servie actuelle.

## Coût et limites

Le chemin utilise le projet Pages existant et les fonctions gratuites. Le budget est strictement 0 € : pas de souscription, achat ni option facturable, aucune modification de facturation. Les alertes Cloudflare sont informatives et ne constituent pas un plafond de dépense; la lecture Billing reste indisponible. Utiliser uniquement le compte Lugdurum et ne jamais utiliser le compte MSF.

Aucune production, Google Sheets, Apps Script, Wix, paiement SumUp, commande réelle, stock ou utilisateur vendeur n’a été modifié. Toute validation ultérieure utilise des données synthétiques. La mise en production définitive nécessite une autorisation explicite.

## Références officielles

- GitHub — événements qui déclenchent un workflow : https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
- GitHub — environnements et secrets de déploiement : https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments
- Cloudflare — Direct Upload avec Wrangler : https://developers.cloudflare.com/pages/get-started/direct-upload/
- Cloudflare — Direct Upload depuis une CI : https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/
- Cloudflare — intégration Git Pages : https://developers.cloudflare.com/pages/configuration/git-integration/
