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

Le run GitHub Actions 48919034738 a terminé avec succès sur bf8faf916aba8b0292601feb784d79d185ab3277. La lecture Cloudflare indépendante confirme le projet lugdurum-v3-preprod, l’environnement preview, le commit source et l’étape de déploiement success pour l’identifiant f626961b-0529-453e-8dc3-c56f8567725d.

- URL par commit : https://f626961b.lugdurum-v3-preprod.pages.dev
- Alias preview : https://v3-preprod.lugdurum-v3-preprod.pages.dev
- Branche de production configurée : main, inchangée
- Protection anonyme : 48 chemins sur les trois origines, soit 144 réponses challengées. Les 48 chemins comprennent la racine et 47 fichiers statiques.
- Session OTP : identité autorisée lugdurum@gmail.com confirmée; l’accueil avec douze modules, dont Ventes du site, s’affiche sur l’alias et l’URL par commit.

La navigation depuis l’accueil vers un lien interne de module a été bloquée par la politique d’URL du navigateur cloud. Aucun contournement n’a été tenté et aucun module n’est déclaré validé en live. Les tests navigateur synthétiques du paquet Wix/PWA restent verts sur WebKit iPhone, Chromium Android et desktop; ils ne prouvent ni login métier ni lecture de données live.

## Prochain jalon non publié — statistiques produits

La branche de travail contient désormais le module Statistiques produits et ses lectures D1 communes marchés/cavistes/Wix, avec détail paginé par jour, évènement et canal. Le module reprend les cartes visuelles V2 et les filtres canal/format/année/période/recherche. Tests Worker SQLite synthétiques : 4/4; les scénarios Playwright sont ajoutés mais doivent être vérifiés au CI car les navigateurs n’existent pas dans l’exécuteur local.

Ce jalon n’est pas encore servi par Pages : l’aperçu courant garde les douze modules du commit publié. Les nouvelles routes ne sont pas présentes sur le Worker .45. Après validation CI et alignement du dépôt, déployer d’abord le Worker de développement sans changer D1 ni ouvrir les gates, puis publier le paquet Pages privé par le marqueur dédié. La migration 0009 ne doit pas être couplée à ce déploiement; les tables Wix sont détectées optionnellement pour que les statistiques marchés/cavistes fonctionnent en schéma 0008. Vérifier les réponses agrégées en lecture seule sur D1 dev. Production, V2, Wix et Google Sheets restent hors périmètre.

## Vérifications API/CORS

La fondation 48920182429 sur le commit 1f82d0badf1747c54d8fe1ac3d0ccda60ec66e59 a confirmé le health Worker HTTP 200, environment development, API .45, schéma D1 réellement appliqué 0008 et database ready. Le CORS live accepte quatre origines légitimes — URL f626961b, alias preview, domaine racine et sous-domaine synthétique conforme — et rejette trois origines mal formées/interdites sans ACAO. Build/scan, génération de schéma, vérifications de syntaxe et suite Node du workflow ont également réussi. Le checkpoint documentaire courant ne modifie pas ce code/workflow; son run CI reste à vérifier séparément.

La session Cloudflare Access ne constitue pas une authentification applicative Lugdurum. Le login métier, API authentifiée, service worker live, IndexedDB et parcours métier synthétiques dans le paquet sont des contrôles distincts. Aucun POST métier ni gate d’écriture ne doit être ouvert pour cette vérification.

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
