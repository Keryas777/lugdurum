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

## Dernier déploiement confirmé — 12 décembre 2026

Le workflow GitHub Actions `49004821991` a publié le paquet assaini pour le commit marqueur `fd2612658db6cd4717962740df41219bfc3254fe`, qui embarque le code fonctionnel `.50` du commit `6ac5d2f1ff43600f7c8e932698e106ca31ea073a`. Le déploiement `44f0b625-4fd4-42fc-bd98-c4b71999e671` a réussi sur l’environnement `preview`; la branche Pages de production reste `main`.

- URL directe : https://44f0b625.lugdurum-v3-preprod.pages.dev
- Alias preview : https://v3-preprod.lugdurum-v3-preprod.pages.dev
- Branche de production configurée : `main`, inchangée
- Paquet : 67 fichiers source reproductibles et assainis; le module Statistiques produits est le 13ᵉ module du hub.
- Challenge Access : 67 chemins sur les trois origines, soit 201 requêtes anonymes challengées. Wrangler était épinglé à `4.172.1`; le jeton restait limité à cette étape.

La page et ses ressources sont protégées. La dernière navigation authentifiée vers un lien interne reste bloquée par la politique d’URL du navigateur cloud; il n’y a pas eu de contournement. Les E2E synthétiques du nouveau module sont verts sur WebKit mobile, Chromium mobile et desktop. Ils ne prouvent pas le login métier ni la lecture live des statistiques D1.

## Worker développement et vérifications API/CORS

Le Worker `lugdurum-api-v3-dev` est au code `.50`, publié uniquement par remplacement de contenu en développement. Déploiement `02204526-fe71-4125-85e6-acbeba14895d`, version `3ed55b68-ca6d-4ce4-953e-e8e4f840e528`. Les bindings `AUTH_SECRET`, `CORS_ORIGINS`, `DB` et `ENVIRONMENT` sont restés présents; aucun secret Wix ni gate supplémentaire n’a été ajouté. Le workflow fondations `49003869990` valide health `.50`, D1 `0009` et CORS.

La migration additive `0009` est appliquée à la D1 de développement `lugdurum-v3-dev` après réussite des tests SQLite. Le workflow fondations `49003869990` valide le schéma `0009` et CORS du Worker `.50`. Aucun gate d’écriture n’a été ouvert.

Les résultats annuels Wix et les statistiques produits utilisent des agrégats SQL et isolent les erreurs Wix. La barre d’objectif collective est présente sur l’accueil V3; les seuils `[15000,17500,20000]`, le périmètre des journées tardives/annulées et les contributions sont testés côté Worker. Le panneau diagnostics Wix `.50` est inclus dans le preview. Le navigateur `49003870004` passe **366/366** sur WebKit mobile, Chromium mobile et desktop; la publication Pages est verte.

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

## Coordination D1 et API — 17 décembre 2026

Le workflow `v3-preprod-release.yml` appelle d’abord les migrations D1 de développement, puis le déploiement LugdurumAPI. Les deux workflows restent exécutables séparément sur la branche V3. Le contrôle D1 lit directement les versions du schéma après migration. Le Worker vérifie ensuite le schéma par son endpoint de santé et sa propre version après publication. Le bookmark précède toute migration distante en attente. Un refus de permission bloque la chaîne et doit être traité dans le secret GitHub de l’environnement dédié.

Les étapes Pages restent indépendantes. Les ressources et le compte de production restent exclus. Une restauration des données D1 nécessite une autorisation distincte. Un retour du code Worker doit préserver la compatibilité avec le schéma déjà appliqué.

## Registre D1 et accès GitHub Actions — 17 décembre 2026

La D1 distante contient les marqueurs `schema_versions` de 0001 à 0009 et ne contient pas la table `d1_migrations`. Le pipeline vérifie désormais le préfixe et les sommes déclarées du registre existant avant de sélectionner les seuls fichiers en attente. Il teste les migrations sur SQLite et Wrangler local, refuse les instructions non additives et capture un bookmark avant toute écriture distante. Le contrôle final relit les versions réelles. Une migration interrompue doit être examinée avant reprise si son schéma a été partiellement appliqué.

Le run coordonné a rencontré l’erreur Cloudflare 7403 sur la lecture D1 avec le secret GitHub. Vérifier le secret `CLOUDFLARE_API_TOKEN` de l’environnement GitHub `lugdurum-v3-preprod`, son compte et ses permissions D1 Edit et Workers Scripts Edit. Le connecteur Cloudflare et GitHub Actions ont des identifiants distincts. Aucun secret ne doit être transmis dans une conversation ou enregistré dans le dépôt. La lecture native Cloudflare ne prouve pas que le secret GitHub fonctionne.
