# Reprise autonome Lugdurum V3

Dernière mise à jour : 12 décembre 2026, après publication des statistiques produits. Document de passation PR #78; vérifier la tête GitHub avant chaque mutation.

## Références courantes

- Dépôt `Keryas777/lugdurum`, branche `work/lugdurum-v3-indexeddb-d1`; HEAD PR #78 `73bb42203768c948ca4b902de796e76f25f08c9b`. PR ouverte, en brouillon et non fusionnée. `main` reste `3f709e90364d0aecfe749c4cf1fae5436679485b`; aucun commit V2 nouveau n’est apparu depuis le checkpoint.
- Worker isolé `lugdurum-api-v3-dev` .46; D1 `lugdurum-v3-dev` schéma réellement appliqué `0008`; migration additive `0009` non appliquée.
- Pages preview `b218192b-4712-4a4f-b3ac-33209d046c3e`, https://b218192b.lugdurum-v3-preprod.pages.dev; alias https://v3-preprod.lugdurum-v3-preprod.pages.dev; branche Pages preview `v3-preprod`, branche de production inchangée `main`.
- Le 13ᵉ module Statistiques produits est publié dans le paquet V3 privé. Pas de login métier live ni de lecture/écriture des agrégats D1 distante validés. Navigation interne cloud encore bloquée par sa politique.
- Aucun changement de production, Sheets, Apps Script, Wix, paiements ou PWA installée. Budget strict : `0 €`; aucune bascule sans autorisation explicite.

## Validations acquises et limites

- Workflow Pages `48986302753` : build assaini, Wrangler `4.172.1`, déploiement preview success, 67 chemins vérifiés sur trois origines (201 challenges Access).
- Worker .46 : workflow fondations `48985993227` vert après publication du code; health `development`, D1 `0008` prête, CORS quatre origines autorisées/trois refusées. Aucune donnée métier n’a été lue ni écrite en live.
- Statistiques produits : tests SQLite synthétiques `4/4`; navigateur CI `48985042317` réussi sur WebKit mobile, Chromium mobile et desktop. Suite Node complète `510/510`; tests du paquet Pages `3/3`.
- Session Access OTP et accueil avec 12 modules avaient été vérifiés sur l’ancienne publication. Le nouveau déploiement a 13 modules dans le paquet, mais sa navigation live n’est pas déclarée validée : la politique URL du navigateur a bloqué le clic interne, et aucun workaround n’a été tenté.
- D1 est toujours en `0008`. 0009 non appliquée. Aucun import, webhook, paiement, appel Wix réel, synchronisation métier distante ou ouverture de gate.

## Cloudflare Access et secret de déploiement

Le connecteur Cloudflare est lié explicitement au compte `lugdurum@gmail.com`. Les lectures confirment les deux applications Access existantes : domaine Pages racine et wildcard preview; elles autorisent les deux adresses configurées, utilisent One-time PIN et des sessions de huit heures. Les challenges anonymes ont été observés avant publication. Ne pas recréer ou modifier ces applications.

L’utilisateur confirme avoir créé le jeton `Cloudflare Pages:Edit`, l’environnement GitHub `lugdurum-v3-preprod` limité à la branche V3 et le secret d’environnement `CLOUDFLARE_API_TOKEN`. Ne jamais demander ou lire la valeur. Le connecteur GitHub n’expose pas les secrets; la commande Wrangler prouvera la présence/validité sans afficher la valeur.

## Déploiement Pages déjà effectué

Le workflow `.github/workflows/v3-preprod-pages-deploy.yml` ne publie qu’après modification du marqueur dédié sur la branche V3. Le run `48986302753` a publié le commit `73bb42203768c948ca4b902de796e76f25f08c9b` sur l’aperçu privé, déploiement `b218192b-4712-4a4f-b3ac-33209d046c3e`. Le contrôle a testé 67 chemins sur trois origines (201 challenges). La production Pages reste liée à `main`.

Le Worker de développement .46 est publié séparément; le run fondations `48985993227` a confirmé sa santé, D1 `0008` et CORS. Aucun contenu métier distant n’a été lu. Les tests synthétiques du module passent sur trois moteurs, mais la connexion métier live et la navigation interne restent à valider par une voie autorisée.

## Prochaine réalisation

1. Intégrer Wix au dashboard annuel V3 via des agrégats SQL D1, garder les filtres multi-canaux et isoler les pannes Wix; tester avec fixtures synthétiques.
2. Finaliser les objectifs collectifs, les journées tardives/annulées et la barre d’objectif d’accueil.
3. Terminer l’import CSV/API/webhook Wix idempotent et reprenable, sans secrets ni appels réels.
4. Achever les essais synthétiques autorisés d’auth applicative, IndexedDB/file, synchronisation Worker/D1, idempotence, conflits, reprise, migration/réconciliation, rollback et sauvegardes.
5. Mesurer les benchmarks V2/V3 et documenter quotas gratuits, bascule et retour arrière.
6. Mettre à jour la matrice V2→V3. Garder PR #78 en brouillon; ne jamais fusionner/basculer la production sans autorisation explicite.

## Interdictions permanentes

Aucune fusion dans `main`, modification ou publication de production, écriture Sheets, redéploiement Apps Script, paiement réel SumUp, changement de configuration Wix ou de webhook V2, import réel, ouverture de gate en contournant ses protections, dépense ou utilisation du compte Cloudflare MSF. Le marché des 12–13 décembre reste sur Lugdurum V2. La bascule définitive nécessite toujours une autorisation explicite, même après fin des marchés et validation complète.

