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

Le workflow GitHub Actions `48986302753` a publié le paquet assaini pour le commit `73bb42203768c948ca4b902de796e76f25f08c9b`. La liste Cloudflare relue le 12 décembre place le déploiement `b218192b-4712-4a4f-b3ac-33209d046c3e` en tête, avec environnement `preview` et statut `success`. Le déploiement `f626961b-0529-453e-8dc3-c56f8567725d` du checkpoint est antérieur; la branche Pages de production reste `main`.

- URL directe : https://b218192b.lugdurum-v3-preprod.pages.dev
- Alias preview : https://v3-preprod.lugdurum-v3-preprod.pages.dev
- Branche de production configurée : `main`, inchangée
- Paquet : 67 fichiers source reproductibles et assainis; le module Statistiques produits est le 13ᵉ module du hub.
- Challenge Access : 67 chemins sur les trois origines, soit 201 requêtes anonymes challengées. Wrangler était épinglé à `4.172.1`; le jeton restait limité à cette étape.

La page et ses ressources sont protégées. La dernière navigation authentifiée vers un lien interne reste bloquée par la politique d’URL du navigateur cloud; il n’y a pas eu de contournement. Les E2E synthétiques du nouveau module sont verts sur WebKit mobile, Chromium mobile et desktop. Ils ne prouvent pas le login métier ni la lecture live des statistiques D1.

## Worker développement et vérifications API/CORS

Le Worker `lugdurum-api-v3-dev` a été remplacé par le code `.48` via l’endpoint de contenu du seul Worker de développement. Déploiement `557e08fc-f07f-4ac0-8cad-5cbc7fe2c458`, version `9c2487a7-e4fa-47bd-850a-584acf38ae94`. L’upload a remplacé uniquement le contenu; les bindings `AUTH_SECRET`, `CORS_ORIGINS`, `DB` et `ENVIRONMENT` sont restés présents. Le workflow fondations `48995543905` confirme maintenant la santé de `.48`, D1 `0009` et CORS. Aucun secret n’a été lu ni réaffiché.

La migration additive `0009` a été appliquée à la D1 de développement `lugdurum-v3-dev` après réussite des tests SQLite. Le workflow fondations `48995543905` valide l’API `.48`, le schéma `0009`, le CORS de l’alias preview, du domaine racine, de l’URL `b218192b` et d’un sous-domaine conforme, plus trois origines interdites. Aucun gate d’écriture n’a été ouvert.

Les résultats annuels Wix et les statistiques produits utilisent des agrégats SQL et isolent les erreurs Wix. La barre d’objectif collective est présente sur l’accueil V3; les seuils `[15000,17500,20000]`, le périmètre des journées tardives/annulées et les contributions sont testés côté Worker. Le navigateur `48994658852` a révélé une assertion de cache E2E restée sur `v1` (l’application utilise `v2`); la clé est corrigée et la suite doit repasser avant le prochain Pages preview. Le déploiement courant reste `b218192b`.

## Historique du premier upload

Le premier marqueur `bbb6cfe54c4f4054a57a3dfc7bfb3ab49476d3b1` a lancé le run `48898706727` et le déploiement `a9204836-a4d9-4652-9c2f-f3a7a16c792c`. Le déploiement `f626961b` est ensuite apparu, puis a été remplacé par le plus récent `b218192b`; ne pas les confondre avec la version servie actuelle.

## Coût et limites

Le chemin utilise le projet Pages existant et les fonctions gratuites. Le budget est strictement 0 € : pas de souscription, achat ni option facturable, aucune modification de facturation. Les alertes Cloudflare sont informatives et ne constituent pas un plafond de dépense; la lecture Billing reste indisponible. Utiliser uniquement le compte Lugdurum et ne jamais utiliser le compte MSF.

Aucune production, Google Sheets, Apps Script, Wix, paiement SumUp, commande réelle, stock ou utilisateur vendeur n’a été modifié. Toute validation ultérieure utilise des données synthétiques. La mise en production définitive nécessite une autorisation explicite.

## Références officielles

- GitHub — événements qui déclenchent un workflow : https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
- GitHub — environnements et secrets de déploiement : https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments
- Cloudflare — Direct Upload avec Wrangler : https://developers.cloudflare.com/pages/get-started/direct-upload/
- Cloudflare — Direct Upload depuis une CI : https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/
- Cloudflare — intégration Git Pages : https://developers.cloudflare.com/pages/configuration/git-integration/
