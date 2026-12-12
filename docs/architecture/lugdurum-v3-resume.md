# Reprise autonome Lugdurum V3

Dernière mise à jour : 12 décembre 2026, lot Wix diagnostics `.50`. Document de passation PR #78; vérifier la tête GitHub avant chaque mutation.

## Références courantes

- Vérification GitHub du 12 décembre : PR #78 ouverte, brouillon et non fusionnée; HEAD distant avant le lot `.50` `41bebeffdc1240db039a87d496453288b4e9fe2a`. `main` est toujours `b9ae253214f0aa838af09485e0b3915a7b3835a2` (PR #98). La capacité MIXTE et les URL actualisées de #98 sont déjà reprises dans la branche.
- Migration `0009` appliquée uniquement à `lugdurum-v3-dev` (`9d65d0be-1e1b-440a-8c37-fa927956800a`); seuils Noël `[15000,17500,20000]`; la transaction préexistante reste inchangée. Worker `.50` publié sur `lugdurum-api-v3-dev`, déploiement `02204526-fe71-4125-85e6-acbeba14895d`, version `3ed55b68-ca6d-4ce4-953e-e8e4f840e528`. Bindings conservés; aucun secret Wix ni gate ouvert. Health/CORS `.50` attend le workflow fondations du prochain push.
- Dernier Pages preview : déploiement `7097ec10-8c37-45f6-af47-b3cceb933565`, commit `41bebeffdc1240db039a87d496453288b4e9fe2a`, run `49000518787`, URL directe https://7097ec10.lugdurum-v3-preprod.pages.dev; alias https://v3-preprod.lugdurum-v3-preprod.pages.dev. Production Pages demeure `main`. Le lot UI diagnostics `.50` attend encore CI et une publication preview dédiée.
- Le 13ᵉ module Statistiques produits est dans le paquet V3 privé. La suite Node locale du lot `.50` passe `520/520`, le build assaini produit 67 fichiers et le contrôle de paquet passe `3/3`. Le navigateur local n’a pas les exécutables Playwright; le workflow CI doit valider WebKit/Chromium. Aucun login métier live, cycle D1 métier, validation physique iPhone ou navigation interne cloud n’est acquis.
- Aucun changement de production, Sheets, Apps Script, Wix, paiements ou PWA installée. Budget strict : `0 €`; aucune bascule sans autorisation explicite.

## Validations acquises et limites

- Workflow Pages `49000518787` : build assaini, Wrangler `4.172.1`, déploiement preview réussi, 67 chemins vérifiés sur trois origines.
- Worker `.50` : déploiement `02204526-fe71-4125-85e6-acbeba14895d`, version `3ed55b68-ca6d-4ce4-953e-e8e4f840e528`; upload content-only, bindings préexistants conservés. Le workflow post-push doit prouver health/CORS contre D1 `0009`.
- Résultats annuels Wix : SQL par canal et par mois; commandes professionnelles payées, net Wix EUR après remboursement. Le Worker `.50` ajoute un diagnostic admin en lecture seule et la page Wix affiche séparément les compteurs d’inbox, d’import, de synchronisation et l’état des gates. Aucun identifiant, curseur, commande, fichier ou PII n’est renvoyé. Tests Node localement `520/520`; CI et publication Pages de ce lot en attente.
- Statistiques produits : tests SQLite synthétiques `4/4`; navigateur CI `48985042317` réussi sur WebKit mobile, Chromium mobile et desktop.
- Session Access OTP et accueil avec 12 modules avaient été vérifiés sur l’ancienne publication. Le nouveau déploiement a 13 modules dans le paquet, mais sa navigation live n’est pas déclarée validée : la politique URL du navigateur a bloqué le clic interne, et aucun workaround n’a été tenté.
- Aucun import, webhook, paiement, appel Wix réel, synchronisation métier distante ou ouverture de gate. Aucune vente ni aucun mouvement D1 modifié; la migration ajoute le schéma Wix et le périmètre d’objectif. Le préflight n’a lu que les versions de schéma, les seuils configurés et le nombre de transactions.

## Cloudflare Access et secret de déploiement

Le connecteur Cloudflare est lié explicitement au compte `lugdurum@gmail.com`. Les lectures confirment les deux applications Access existantes : domaine Pages racine et wildcard preview; elles autorisent les deux adresses configurées, utilisent One-time PIN et des sessions de huit heures. Les challenges anonymes ont été observés avant publication. Ne pas recréer ou modifier ces applications.

L’utilisateur confirme avoir créé le jeton `Cloudflare Pages:Edit`, l’environnement GitHub `lugdurum-v3-preprod` limité à la branche V3 et le secret d’environnement `CLOUDFLARE_API_TOKEN`. Ne jamais demander ou lire la valeur. Le connecteur GitHub n’expose pas les secrets; la commande Wrangler prouvera la présence/validité sans afficher la valeur.

## Déploiement Pages déjà effectué

Le workflow `.github/workflows/v3-preprod-pages-deploy.yml` ne publie qu’après modification du marqueur dédié sur la branche V3. Le run `49000518787` a publié le commit `41bebeffdc1240db039a87d496453288b4e9fe2a` sur l’aperçu privé, déploiement `7097ec10-8c37-45f6-af47-b3cceb933565`. Le contrôle a testé 67 chemins sur trois origines. La production Pages reste liée à `main`. Le lot `.50` en cours ne sera publié qu’après CI verte et un nouveau changement explicite du marqueur.

Le Worker de développement `.50` est publié séparément; son déploiement est `02204526-fe71-4125-85e6-acbeba14895d`. Le contrôle health/CORS est en attente du workflow déclenché par le prochain push. Aucun contenu métier distant n’a été lu.

## Prochaine réalisation

1. Committer/pousser le lot `.50`, puis contrôler les workflows fondations et navigateur.
2. Après CI verte, publier par le marqueur dédié et contrôler le nouveau preview privé.
3. Implémenter l’écran/préflight CSV et poursuivre les parcours synthétiques IndexedDB/file→Worker/D1, idempotence, conflits, reprise, migration/réconciliation, rollback et sauvegardes.
4. Mesurer les benchmarks V2/V3 et documenter les quotas gratuits, la bascule et le retour arrière. Garder PR #78 en brouillon; aucune mise en production sans autorisation explicite.

## Interdictions permanentes

Aucune fusion dans `main`, modification ou publication de production, écriture Sheets, redéploiement Apps Script, paiement réel SumUp, changement de configuration Wix ou de webhook V2, import réel, ouverture de gate en contournant ses protections, dépense ou utilisation du compte Cloudflare MSF. Le marché des 12–13 décembre reste sur Lugdurum V2. La bascule définitive nécessite toujours une autorisation explicite, même après fin des marchés et validation complète.

