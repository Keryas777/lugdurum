# Reprise autonome Lugdurum V3

Dernière mise à jour : 12 décembre 2026, migration 0009 en D1 développement et objectifs collectifs. Document de passation PR #78; vérifier la tête GitHub avant chaque mutation.

## Références courantes

- Dépôt `Keryas777/lugdurum`, branche `work/lugdurum-v3-indexeddb-d1`; parent distant vérifié avant ce lot `04044751554af7b28eb7b3ef6f1287fb781de3e9`. PR #78 ouverte, en brouillon et non fusionnée. `main` a avancé à `b9ae253214f0aa838af09485e0b3915a7b3835a2` après la fusion #98; sa capacité MIXTE et le cache-bust des deux pages V3 touchées ont été repris dans ce lot.
- Migration `0009` appliquée uniquement à `lugdurum-v3-dev` (`9d65d0be-1e1b-440a-8c37-fa927956800a`), après les tests SQLite. D1 indique `0009` et les seuils Noël `[15000,17500,20000]`; une transaction préexistante est restée inchangée. Worker `.48` publié. Le workflow fondations `48995543905` confirme health, schéma `0009` et CORS.
- Dernier Pages preview observé via Cloudflare : `b218192b-4712-4a4f-b3ac-33209d046c3e`, commit `73bb42203768c948ca4b902de796e76f25f08c9b`, https://b218192b.lugdurum-v3-preprod.pages.dev; alias https://v3-preprod.lugdurum-v3-preprod.pages.dev; branche Pages preview `v3-preprod`, branche de production inchangée `main`. Le déploiement `f626961b-0529-453e-8dc3-c56f8567725d` est antérieur.
- Le 13ᵉ module Statistiques produits est publié dans le paquet V3 privé. Pas de login métier live ni de lecture/écriture des agrégats D1 distante validés. Navigation interne cloud encore bloquée par sa politique.
- Aucun changement de production, Sheets, Apps Script, Wix, paiements ou PWA installée. Budget strict : `0 €`; aucune bascule sans autorisation explicite.

## Validations acquises et limites

- Workflow Pages `48986302753` : build assaini, Wrangler `4.172.1`, déploiement preview success, 67 chemins vérifiés sur trois origines (201 challenges Access).
- Worker .48 : déploiement `557e08fc-f07f-4ac0-8cad-5cbc7fe2c458`, version `9c2487a7-e4fa-47bd-850a-584acf38ae94`; upload content-only, bindings préexistants conservés. Le prochain workflow fondations doit prouver health/CORS contre D1 `0009`.
- Résultats annuels Wix : SQL par canal et par mois; commandes professionnelles payées, net Wix EUR après remboursement. Les pannes et l’absence de schéma Wix sont isolées, et Wix ne crée aucune journée/mission terrain. Le commit `0404475` passe les workflows fondations `48996741223` et navigateur `48996741266`. L’implémentation locale en cours ajoute le consommateur webhook gated et les tests synthétiques; le Worker distant reste `.48` jusqu’au déploiement développement du candidat `.49`.
- Statistiques produits : tests SQLite synthétiques `4/4`; navigateur CI `48985042317` réussi sur WebKit mobile, Chromium mobile et desktop.
- Session Access OTP et accueil avec 12 modules avaient été vérifiés sur l’ancienne publication. Le nouveau déploiement a 13 modules dans le paquet, mais sa navigation live n’est pas déclarée validée : la politique URL du navigateur a bloqué le clic interne, et aucun workaround n’a été tenté.
- Aucun import, webhook, paiement, appel Wix réel, synchronisation métier distante ou ouverture de gate. Aucune vente ni aucun mouvement D1 modifié; la migration ajoute le schéma Wix et le périmètre d’objectif. Le préflight n’a lu que les versions de schéma, les seuils configurés et le nombre de transactions.

## Cloudflare Access et secret de déploiement

Le connecteur Cloudflare est lié explicitement au compte `lugdurum@gmail.com`. Les lectures confirment les deux applications Access existantes : domaine Pages racine et wildcard preview; elles autorisent les deux adresses configurées, utilisent One-time PIN et des sessions de huit heures. Les challenges anonymes ont été observés avant publication. Ne pas recréer ou modifier ces applications.

L’utilisateur confirme avoir créé le jeton `Cloudflare Pages:Edit`, l’environnement GitHub `lugdurum-v3-preprod` limité à la branche V3 et le secret d’environnement `CLOUDFLARE_API_TOKEN`. Ne jamais demander ou lire la valeur. Le connecteur GitHub n’expose pas les secrets; la commande Wrangler prouvera la présence/validité sans afficher la valeur.

## Déploiement Pages déjà effectué

Le workflow `.github/workflows/v3-preprod-pages-deploy.yml` ne publie qu’après modification du marqueur dédié sur la branche V3. Le run `48986302753` a publié le commit `73bb42203768c948ca4b902de796e76f25f08c9b` sur l’aperçu privé, déploiement `b218192b-4712-4a4f-b3ac-33209d046c3e`. Le contrôle a testé 67 chemins sur trois origines (201 challenges). La production Pages reste liée à `main`.

Le Worker de développement .46 est publié séparément; le run fondations `48985993227` a confirmé sa santé, D1 `0008` et CORS. Aucun contenu métier distant n’a été lu. Les tests synthétiques du module passent sur trois moteurs, mais la connexion métier live et la navigation interne restent à valider par une voie autorisée.

## Prochaine réalisation

1. Terminer la suite locale complète du consommateur webhook gated, puis pousser sur PR #78.
2. Déployer le Worker `.49` uniquement en développement; garder secrets Wix et gates absents/fermés.
3. Confirmer les workflows fondations/navigateur; publier le paquet Pages courant par le marqueur dédié après CI vert.
4. Ajouter le diagnostic et l’import CSV côté UI, puis poursuivre les parcours synthétiques IndexedDB/file→Worker/D1, idempotence, conflits, reprise, migration/réconciliation, rollback et sauvegardes.
5. Mesurer les benchmarks V2/V3 et documenter quotas gratuits, bascule et retour arrière. Garder PR #78 en brouillon; aucune mise en production sans autorisation explicite.

## Interdictions permanentes

Aucune fusion dans `main`, modification ou publication de production, écriture Sheets, redéploiement Apps Script, paiement réel SumUp, changement de configuration Wix ou de webhook V2, import réel, ouverture de gate en contournant ses protections, dépense ou utilisation du compte Cloudflare MSF. Le marché des 12–13 décembre reste sur Lugdurum V2. La bascule définitive nécessite toujours une autorisation explicite, même après fin des marchés et validation complète.

