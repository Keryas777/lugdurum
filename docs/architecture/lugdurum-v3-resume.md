# Reprise autonome Lugdurum V3

Dernière mise à jour : 12 décembre 2026. Document de passation PR #78; vérifier les têtes GitHub avant chaque mutation.

## Références courantes

- Dépôt `Keryas777/lugdurum`, branche `work/lugdurum-v3-indexeddb-d1`.
- Dernier HEAD GitHub vérifié avant le changement courant : `6fc84be051252ba9f89ac11981cdf7fa658695c5`; code V3 métier de base `e1e7873012fb6354c53fb8974f055b26104ff2c0`. Le SHA `6fc84be` inclut la migration additive Wix/objectifs, les trois lectures Worker Wix et la matrice main→V3. Le checkout local `lugdurum-v3-a8` est plus ancien et détaché; ses changements ne doivent jamais être poussés directement. Créer le commit suivant depuis le HEAD distant vérifié et déplacer la branche avec `expected_sha`.
- PR #78 ouverte en brouillon, non fusionnée; base `main` au SHA `3f709e90364d0aecfe749c4cf1fae5436679485b`.
- `main` contient 86 commits depuis la base de la PR (`9a006f95ea1820f4b5811ae0e97d9d7e349d4d3e`). Lire `lugdurum-v3-main-catchup.md` pour les PR #86–#97 et le rattrapage fonctionnel.
- Worker isolé `lugdurum-api-v3-dev` `.45`; D1 `lugdurum-v3-dev`, schéma `0008`.
- Cloudflare Pages `lugdurum-v3-preprod` a son premier aperçu privé `v3-preprod`; branche de production Cloudflare toujours `main`.

## État des validations

- Les cinq workflows au SHA `5976c6ef846a248422d12d3eadd7b40e2e2400e7` ont été confirmés verts par l’utilisateur. Le lot observé à `7d20592...` a quatre succès et un échec navigateur sur une attente de cache obsolète; ce résultat ne valide pas les commits ultérieurs. GitHub ne rapporte aucun workflow sur le SHA `6fc84be` (ni push ni pull_request); les changements courants doivent être testés par le CI après commit.
- Contrôles précédemment enregistrés : Worker SQLite synthétique 91/91, synchroniseur 21/21, UI 12/12, IndexedDB 38/38, import 12/12, réconciliation SQLite mémoire 4/4, restauration de dump synthétique 3/3, paquet Pages 1/1. Ces nombres ne doivent pas être extrapolés aux commits ultérieurs ni à D1 distante.
- Workflow de déploiement GitHub `48898706727` : succès sur le commit marqueur `bbb6cfe`; Cloudflare API confirme le déploiement `a9204836` et l’alias prévu. L’accès Access a été authentifié avec un code temporaire valide; l’accueil s’ouvre sur l’alias `v3-preprod` et l’URL par commit. Le navigateur cloud a ensuite refusé la navigation par un lien interne au motif de protocole; aucune page module n’a été déclarée testée. L’aperçu servi reste le paquet initial du commit `bbb6cfe`.
- Tests locaux des sources courantes : schéma Wix/objectifs `4/4`, lectures Worker Wix `4/4`, API client `24/24`, scan/reproductibilité Pages `1/1`, syntaxe JavaScript et `git diff --check` réussis. Le test Playwright E2E Wix n’a pas été exécuté localement car `@playwright/test` n’est pas installé. GitHub ne rapporte aucun workflow sur `6fc84be`; le CI doit donc valider le prochain commit.
- Le checkout déjà présent était divergent du HEAD GitHub et contenait des changements non publiés; ne pas le pousser. Toute écriture distante doit être construite à partir du HEAD vérifié et l’update de branche doit utiliser `expected_sha`.

## Cloudflare Access et secret de déploiement

Le connecteur Cloudflare est lié explicitement au compte `lugdurum@gmail.com`. Les lectures confirment les deux applications Access existantes : domaine Pages racine et wildcard preview; elles autorisent les deux adresses configurées, utilisent One-time PIN et des sessions de huit heures. Les challenges anonymes ont été observés avant publication. Ne pas recréer ou modifier ces applications.

L’utilisateur confirme avoir créé le jeton `Cloudflare Pages:Edit`, l’environnement GitHub `lugdurum-v3-preprod` limité à la branche V3 et le secret d’environnement `CLOUDFLARE_API_TOKEN`. Ne jamais demander ou lire la valeur. Le connecteur GitHub n’expose pas les secrets; la commande Wrangler prouvera la présence/validité sans afficher la valeur.

## Déploiement Pages

Le projet est en Direct Upload. Le workflow `.github/workflows/v3-preprod-pages-deploy.yml` ne repose plus sur `workflow_dispatch` (absent de la branche par défaut). Il utilise uniquement `push` sur `work/lugdurum-v3-indexeddb-d1` et le chemin dédié `.github/v3-preprod-deploy.trigger`. Les autres commits ne déploient pas. Le premier aperçu est publié; modifier ce marqueur uniquement après tests d’un paquet prêt à publier.

Séquence requise pour une nouvelle version de l’aperçu :

1. Construire et rescanner `dist/v3-preprod`, tester les liens locaux et la reproductibilité, sans secret Cloudflare.
2. Installer Wrangler exactement `4.172.1`, puis vérifier sa version.
3. Fournir le secret uniquement à l’étape `wrangler pages deploy`, ciblée sur le projet existant et l’alias preview `v3-preprod`; masquer la sortie brute.
4. Vérifier anonymement l’alias, le domaine principal, toutes les URL générées et leurs ressources statiques avec Access.
5. Vérifier séparément l’entrée de déploiement Cloudflare, le parcours OTP authentifié, l’API, CORS, PWA, service worker, IndexedDB et les scénarios mobiles synthétiques.

La première modification du workflow et des tests doit être committée sans toucher au marqueur. Après réussite des tests, créer un commit séparé qui ajoute/modifie `.github/v3-preprod-deploy.trigger` pour provoquer l’upload. Aucune étape ne doit ouvrir les écritures métier, paiements ou import réel.

## Prochaine réalisation

1. Après CI, publier le paquet contenant la page Wix par le marqueur dédié seulement; l’authentification Access sur le déploiement initial est réussie. Revalider ressources, API/CORS, service worker, IndexedDB et parcours synthétiques. La navigation interne du navigateur cloud a été bloquée par sa politique d’URL; ne pas la contourner.
2. Terminer le rattrapage V2 actuel : historique et import Wix, intégration aux stats produits/détail et statistiques annuelles, filtres périodes/canaux, objectifs `15 000 / 17 500 / 20 000`, journées ajoutées tardivement et résilience à une lecture Wix absente.
3. Implémenter l’ingestion Wix exclusivement côté Worker : secrets côté serveur, webhooks vérifiés, lecture initiale/différentielle officielle, déduplication CSV/API, statuts/remboursements, reprise et erreurs. Ne pas modifier le site Wix ou ses webhooks V2 pendant la préproduction.
4. Continuer les parcours incomplets, synchronisation IDB→D1, authentification synthétique, conflits/idempotence, import/rollback/tombstones, migration des appareils, export Sheets en lecture seule, benchmarks, quotas, sauvegardes/restauration et procédures de bascule/retour arrière.
5. Actualiser le journal, la matrice fonctionnelle, la matrice main→V3, les décisions et ce document après tout checkpoint significatif.

## Interdictions permanentes

Aucune fusion dans `main`, modification ou publication de production, écriture Sheets, redéploiement Apps Script, paiement réel SumUp, changement de configuration Wix ou de webhook V2, import réel, ouverture de gate en contournant ses protections, dépense ou utilisation du compte Cloudflare MSF. Le marché des 12–13 décembre reste sur Lugdurum V2. La bascule définitive nécessite toujours une autorisation explicite, même après fin des marchés et validation complète.
