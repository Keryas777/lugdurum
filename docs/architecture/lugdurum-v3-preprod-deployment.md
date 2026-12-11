# Déploiement de la préproduction Lugdurum V3

État vérifié le 12 décembre 2026 pour la PR #78.

## Projet et protection

Le seul projet utilisé est `lugdurum-v3-preprod`, en Direct Upload, avec sa branche de production Cloudflare toujours réglée sur `main`. Le projet n’a aucun déploiement. La publication autorisée vise uniquement l’aperçu `v3-preprod` du projet Pages; elle ne déploie ni Worker ni D1.

La lecture du compte Cloudflare Lugdurum (`lugdurum@gmail.com`) confirme les deux applications Access existantes : `lugdurum-v3-preprod.pages.dev` et `*.lugdurum-v3-preprod.pages.dev`. Elles utilisent l’IdP One-time PIN, limitent l’accès aux deux adresses déjà configurées et gardent les sessions huit heures. Les challenges anonymes ont été observés avant déploiement. Ne pas recréer ou modifier ces applications.

L’utilisateur a confirmé que le jeton API `Cloudflare Pages:Edit` et l’environnement GitHub `lugdurum-v3-preprod` existent, que l’environnement est restreint à `work/lugdurum-v3-indexeddb-d1` et que `CLOUDFLARE_API_TOKEN` y est enregistré. La valeur n’est pas lisible par l’agent et ne doit être communiquée ni dans la conversation ni dans le dépôt. La réussite de l’étape Wrangler confirmera que le secret est disponible et valide sans l’afficher.

## Déclenchement limité

Le bouton `workflow_dispatch` n’est pas un déclencheur utilisable pour cette PR tant que le fichier workflow est absent de la branche par défaut. GitHub n’expose le déclenchement manuel UI/API qu’aux workflows présents sur cette branche. Le workflow utilise donc `push` avec deux filtres simultanés : la branche exacte `work/lugdurum-v3-indexeddb-d1` et le seul fichier `.github/v3-preprod-deploy.trigger`.

Un commit ordinaire ne lance pas ce déploiement. Pour publier l’aperçu, créer un commit dédié qui modifie ce marqueur après les contrôles du code. Garder la PR #78 en brouillon et ne pas fusionner.

## Séquence du workflow

`.github/workflows/v3-preprod-pages-deploy.yml` suit ces étapes dans cet ordre :

1. `npm ci` sans le secret Cloudflare.
2. Construire `dist/v3-preprod`, exécuter le scanner de paquet, vérifier les références locales et confirmer deux builds identiques.
3. Installer Wrangler exactement en version `4.172.1`, puis vérifier sa version avant toute injection de secret.
4. Injecter `CLOUDFLARE_API_TOKEN` uniquement dans l’étape `wrangler pages deploy`. Cette étape cible explicitement `lugdurum-v3-preprod` et l’alias `v3-preprod`. La sortie brute Wrangler est conservée dans un fichier temporaire au lieu d’être imprimée.
5. Capturer les URL Pages reconnues de la sortie et vérifier sans authentification l’alias, le domaine principal et chaque URL générée pour la page d’accueil, le dashboard, le client API, le service worker et le manifeste. Toute URL hors de `lugdurum-v3-preprod.pages.dev` fait échouer le contrôle.

La page neutre et les onze pages de la liste blanche sont bâties depuis les sources du commit. Le paquet n’inclut pas les scripts V2 de données et n’inclut aucune donnée métier; le scan refuse notamment noms/identifiants, objectifs, e-mails, clés, mots de passe, JWT et clés privées. Le service worker de préproduction possède un cache dédié et ne met pas l’API en cache.

## Contrôles encore nécessaires après l’upload

Un workflow vert ne suffit pas à valider le site. Après publication, contrôler indépendamment dans Cloudflare la nouvelle entrée de déploiement, son alias et ses URL par commit. Refaire les requêtes anonymes aux chemins statiques, puis valider le parcours OTP autorisé et l’accès authentifié aux mêmes ressources. Vérifier ensuite l’API, CORS, PWA, service worker, IndexedDB, hors ligne et parcours mobiles avec des données synthétiques. Ne pas activer les écritures métier, paiements ou import réel pour ces contrôles.

Le projet n’a aucun déploiement au moment de ce relevé; les contrôles post-publication restent donc à exécuter.

## Coût et alternatives

Le chemin retenu conserve le projet Pages Direct Upload existant. Les actifs statiques Pages sont servis sans frais ni option payante selon les quotas Free documentés. Les alertes Cloudflare ne plafonnent pas la dépense; ne pas modifier la facturation ni activer d’option. Wrangler utilise le jeton du compte Lugdurum uniquement.

L’intégration Git ne permet pas de convertir ce projet Direct Upload; un second projet changerait les origines et la configuration Access. Workers Static Assets est une autre architecture et demanderait une nouvelle ressource et une protection Access propre. Aucun projet ou Worker supplémentaire n’est créé.

## Références officielles

- [GitHub — évènements qui déclenchent un workflow](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- [GitHub — environnements et secrets de déploiement](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
- [Cloudflare — Direct Upload avec Wrangler](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Cloudflare — Direct Upload depuis une CI](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
- [Cloudflare — intégration Git Pages](https://developers.cloudflare.com/pages/configuration/git-integration/)
