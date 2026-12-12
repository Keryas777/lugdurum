# Déploiement de la préproduction Lugdurum V3

État vérifié le 12 décembre 2026 pour la PR #78.

## Projet et protection

Le seul projet utilisé est `lugdurum-v3-preprod`, en Direct Upload, avec sa branche de production Cloudflare toujours réglée sur `main`. Le premier aperçu privé a été publié par Wrangler sur la branche Cloudflare `v3-preprod`; cela n’a déployé ni Worker ni D1 et n’a pas touché au domaine de production.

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
5. Capturer toutes les URL Pages reconnues de la sortie. `ops/check-v3-preprod-access.cjs` parcourt le paquet construit, puis vérifie anonymement la racine et chaque fichier sur chaque URL de déploiement, l’alias preview et le domaine principal. Les origines doivent être HTTPS et appartenir à ce projet; une seule réponse publique fait échouer le workflow. Les requêtes sont limitées par lots et le challenge n’est pas suivi.

La page neutre et les onze pages de la liste blanche sont bâties depuis les sources du commit. Le paquet n’inclut pas les scripts V2 de données et n’inclut aucune donnée métier; le scan refuse notamment noms/identifiants, objectifs, e-mails, clés, mots de passe, JWT et clés privées. Le service worker de préproduction possède un cache dédié et ne met pas l’API en cache.

Le vérificateur exhaustif est intégré au workflow, avec des tests unitaires qui couvrent l’inventaire récursif, les origines permises, les challenges et l’échec si une seule ressource est publique. Les quatre tests ciblés passent et la fondation CI `48918342999` est verte au SHA `27841780ad88d743a2d73dd9f79f9ca3f1e26598`. Le nouveau contrôle live s’exécutera lors du prochain commit marqueur.

## Résultat du premier déploiement — 12 décembre 2026

Le push dédié du marqueur `.github/v3-preprod-deploy.trigger` au commit `bbb6cfe54c4f4054a57a3dfc7bfb3ab49476d3b1` a lancé le workflow `48898706727`, terminé avec succès. Les étapes observées incluent build assaini, Wrangler épinglé, upload Pages et vérification anonyme des ressources statiques. L’appel Cloudflare indépendant référence le déploiement `a9204836-a4d9-4652-9c2f-f3a7a16c792c`, URL par commit `https://a9204836.lugdurum-v3-preprod.pages.dev`, alias `https://v3-preprod.lugdurum-v3-preprod.pages.dev`, commit exact `bbb6cfe54c4f4054a57a3dfc7bfb3ab49476d3b1` et étape de déploiement `success`.

L’ouverture anonyme de l’alias dans le navigateur atteint bien le formulaire Cloudflare Access de l’application « toutes les previews ». Le 12 décembre, le endpoint `get-identity` a confirmé l’identité `lugdurum@gmail.com` avec l’IdP One-time PIN et la session autorisée a ouvert l’accueil sur l’alias et l’URL par commit. Le navigateur cloud a refusé la navigation suivante par un lien interne avec une règle de protocole; aucune page module n’est déclarée vérifiée en session. Le contenu publié reste le paquet initial, sans la page Wix en cours.

## Contrôles encore nécessaires après l’upload

Un workflow vert ne suffit pas à valider le site. Pour le déploiement initial, l’API Cloudflare confirme l’alias et l’URL par commit; l’Access anonyme et la session OTP sur les deux URL ont été observés. Le prochain déploiement testera chaque ressource statique sur toutes les origines. Il reste à vérifier les pages/modules authentifiés, l’API, CORS, PWA, service worker, IndexedDB, hors ligne et les parcours mobiles avec des données synthétiques. Ne pas activer les écritures métier, paiements ou import réel pour ces contrôles.

Restent à exécuter : lecture des pages/modules en session, API/CORS, enregistrement et contrôle du service worker, IndexedDB/hors ligne et parcours mobiles avec données synthétiques. Le déploiement courant est le paquet initial; toute publication d’un paquet corrigé doit repasser par build/tests CI puis un commit dédié du marqueur.

## Coût et alternatives

Le chemin retenu conserve le projet Pages Direct Upload existant. Les actifs statiques Pages sont servis sans frais ni option payante selon les quotas Free documentés. Les alertes Cloudflare ne plafonnent pas la dépense; ne pas modifier la facturation ni activer d’option. Wrangler utilise le jeton du compte Lugdurum uniquement.

L’intégration Git ne permet pas de convertir ce projet Direct Upload; un second projet changerait les origines et la configuration Access. Workers Static Assets est une autre architecture et demanderait une nouvelle ressource et une protection Access propre. Aucun projet ou Worker supplémentaire n’est créé.

## Références officielles

- [GitHub — évènements qui déclenchent un workflow](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- [GitHub — environnements et secrets de déploiement](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
- [Cloudflare — Direct Upload avec Wrangler](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Cloudflare — Direct Upload depuis une CI](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
- [Cloudflare — intégration Git Pages](https://developers.cloudflare.com/pages/configuration/git-integration/)
