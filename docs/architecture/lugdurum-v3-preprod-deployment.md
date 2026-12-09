# Déploiement de la préproduction Lugdurum V3

État vérifié le 9 décembre 2026 pour la PR #78.

## Choix retenu

Le projet Cloudflare Pages `lugdurum-v3-preprod` est un projet Direct Upload sans dépôt Git lié. Sa branche de production reste `main`; il n’a encore aucun déploiement. Le compte Lugdurum ne contient actuellement que ce projet Pages.

La voie prise en charge retenue est GitHub Actions + Wrangler Direct Upload. Le workflow `.github/workflows/v3-preprod-pages-deploy.yml` est manuel, n’accepte que la branche `work/lugdurum-v3-indexeddb-d1`, déploie sous l’alias preview `v3-preprod`, reconstruit et rescane le paquet, puis vérifie que les pages et ressources clés restent derrière Cloudflare Access. Il ne déploie jamais sur `main`.

Wrangler récupère les actifs directement dans le dépôt et gère le jeton d’upload temporaire Pages. Cela évite de transmettre nous-mêmes un en-tête `Authorization` personnalisé au connecteur Cloudflare. La version Wrangler est épinglée à `4.172.1`.

## Intervention humaine unique

Le jeton Cloudflare et la configuration des secrets GitHub ne sont pas accessibles par les connecteurs. Les saisir directement dans les consoles, sans les coller dans le dépôt ou la conversation :

1. Dans le compte Cloudflare Lugdurum, créer un jeton API personnalisé `GitHub Lugdurum V3 preprod upload` avec seulement `Account → Cloudflare Pages → Edit`, limité au compte Lugdurum. N’ajouter aucune permission Workers, D1, Zone ou Billing.
2. Dans GitHub, ouvrir `Keryas777/lugdurum → Settings → Environments`, créer l’environnement `lugdurum-v3-preprod`, et limiter ses branches de déploiement à `work/lugdurum-v3-indexeddb-d1`.
3. Ajouter le jeton comme secret d’environnement nommé `CLOUDFLARE_API_TOKEN`. Le workflow a déjà l’ID non secret du compte configuré.
4. Lancer manuellement `Déployer l’aperçu Lugdurum V3 sur Pages` depuis l’onglet Actions, en choisissant la branche `work/lugdurum-v3-indexeddb-d1`.

Le jeton est utilisé uniquement pour ce workflow et ne s’affiche pas dans les logs. Le workflow échoue si le secret manque. Il ne s’exécute pas sur les `push` ou les `pull_request`.

## Autres solutions étudiées

| Voie | Évaluation pour ce projet |
|---|---|
| Wrangler depuis une machine connectée | Supporté par Cloudflare, mais exige une connexion locale et un jeton API à conserver sur la machine. Moins reproductible que le workflow déjà préparé. |
| GitHub Actions + Wrangler | Retenu. Conserve le projet Direct Upload existant, utilise un secret d’environnement, cible seulement le projet préproduction et l’alias `v3-preprod`. |
| Intégration Git Pages | Non retenue pour le projet existant : Cloudflare indique qu’un projet Direct Upload ne peut pas être converti ultérieurement en projet Git-integrated. Créer un deuxième projet serait inutile. |
| Workers Static Assets | Alternative techniquement possible si Pages reste inaccessible. Les actifs statiques sont gratuits et illimités; un Worker séparé ajoute toutefois une ressource, une origine et une configuration Access à valider. Les invocations du Worker restent soumises aux quotas Free. Aucun Worker séparé n’est créé à ce stade. |

Le plan Pages Free autorise jusqu’à 20 000 fichiers par site; le paquet est largement sous ce plafond. Les requêtes d’actifs statiques Pages sont gratuites et illimitées. Le déploiement n’ajoute aucune option payante. Aucun plan, dépassement volontaire ou changement de facturation n’est autorisé.

## Contrôles après publication

Le workflow vérifie en accès anonyme les chemins `/`, `/index.html`, `/lugdurum-api.js`, `/sw-v3-preprod.js` et `/manifest.webmanifest` sur les deux hôtes actuellement configurés : l’alias preview déployé et le domaine Pages racine. Les dix combinaisons doivent renvoyer un challenge ou un refus Cloudflare Access; cela vérifie le domaine principal et un aperçu correspondant au wildcard. Il faut ensuite valider les URLs alternatives propres au déploiement, une ouverture authentifiée, la PWA et l’API sur le preview avant toute autre validation.

## Références officielles

- [Cloudflare — Direct Upload avec Wrangler](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Cloudflare — Direct Upload depuis une CI](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
- [Cloudflare — Intégration Git Pages](https://developers.cloudflare.com/pages/configuration/git-integration/)
- [Cloudflare — limites et facturation Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- [GitHub — environnements et secrets de déploiement](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
