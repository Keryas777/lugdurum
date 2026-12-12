# Reprise autonome Lugdurum V3

Dernière mise à jour : 12 décembre 2026. Document de passation PR #78; vérifier la tête GitHub avant chaque mutation.

## Références courantes

- Dépôt `Keryas777/lugdurum`, branche `work/lugdurum-v3-indexeddb-d1`.
- Point de départ des corrections en cours : branche V3 alignée sur `fdeba24c4b783c4b92d0230373cc7916219ff37d`; la tête GitHub doit être relue avant toute nouvelle mutation. La branche source initiale de la reprise était `b2118eadbe45a6969e8ff5125266c65dbe3d197c`; code V3 métier de base `e1e7873012fb6354c53fb8974f055b26104ff2c0`. Un stash ancien reste inutilisé et précède les modules Wix actuels; ne pas le réappliquer.
- PR #78 ouverte en brouillon, non fusionnée; base `main` au SHA `3f709e90364d0aecfe749c4cf1fae5436679485b`.
- `main` contient 86 commits depuis la base de la PR (`9a006f95ea1820f4b5811ae0e97d9d7e349d4d3e`). Lire `lugdurum-v3-main-catchup.md` pour les PR #86–#97 et le rattrapage fonctionnel.
- Worker isolé `lugdurum-api-v3-dev` `.45`; D1 `lugdurum-v3-dev`, schéma `0008`.
- Cloudflare Pages `lugdurum-v3-preprod` a son premier aperçu privé `v3-preprod`; branche de production Cloudflare toujours `main`.

## État des validations

- Les cinq workflows au SHA `5976c6ef846a248422d12d3eadd7b40e2e2400e7` ont été confirmés verts par l’utilisateur, mais ne valident pas les commits ultérieurs. Le navigateur `48913613487` sur `9d7b05e` a fini à 363/366; trois échecs proviennent du nettoyage IndexedDB du benchmark. Le commit `fdeba24` corrige l’attente sur `blocked` avec une limite de cinq secondes; son run `48914920928` était en cours lors de ce checkpoint. Les corrections REST Wix travaillées depuis ce run doivent être validées par le workflow du SHA courant; ne pas extrapoler un résultat antérieur.
- Contrôles précédemment enregistrés : Worker SQLite synthétique 91/91, synchroniseur 21/21, UI 12/12, IndexedDB 38/38, import 12/12, réconciliation SQLite mémoire 4/4, restauration de dump synthétique 3/3, paquet Pages 1/1. Ces nombres ne doivent pas être extrapolés aux commits ultérieurs ni à D1 distante.
- Workflow de déploiement GitHub `48898706727` : succès sur le commit marqueur `bbb6cfe`; Cloudflare API confirme le déploiement `a9204836` et l’alias prévu. L’accès Access a été authentifié; l’accueil s’ouvre sur l’alias `v3-preprod` et l’URL par commit. Le navigateur cloud a ensuite refusé la navigation par un lien interne au motif de protocole; aucune page module n’a été déclarée testée. L’aperçu servi reste le paquet initial du commit `bbb6cfe`.
- Tests locaux ciblés après adaptation au contrat REST Wix officiel : ingestion/webhooks **5/5**, schéma/objectifs **4/4**, `node --check` Worker et tests, `git diff --check`. Le paquet Pages **3/3** et le build de 47 fichiers réussissaient sur le commit juste avant la correction du Worker. La suite complète **489/489** est antérieure à l’adaptation REST; le prochain CI doit valider tous les changements. Playwright local reste indisponible faute de navigateurs installés.
- Le stash local issu de l’ancien checkout contient un snapshot pré-Wix obsolète et n’est pas une source de restauration. Le HEAD de départ b211 a conservé les ajouts Wix existants; ne pas remplacer ses fichiers par la version du stash.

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

Commettre le code, ses tests et les documents de suivi sans toucher au marqueur. Après succès des validations locales et du CI sur ce SHA, créer un commit séparé qui ajoute/modifie `.github/v3-preprod-deploy.trigger` pour publier l’aperçu. Aucune étape ne doit ouvrir les écritures métier, paiements ou import réel.

## Prochaine réalisation

1. Pousser le correctif Wix REST et sa documentation sur la branche existante; consulter une fois le workflow complet du nouveau SHA. Le CI du correctif benchmark est séparé et n’autorise pas à extrapoler son résultat.
2. Après fondation et navigateur verts sur ce SHA, publier le paquet par le marqueur dédié seulement. Valider les ressources et URLs, l’API/CORS, le service worker, IndexedDB et les parcours synthétiques derrière Access. L’identité Access `lugdurum@gmail.com` est déjà confirmée; ne pas redemander l’OTP.
3. Continuer le rattrapage V2 : import CSV V3 et réconciliation, agrégats Wix multi-canal/annuels, détails produit/évènement, filtres, objectifs et journées tardives.
4. Poursuivre la synchronisation Wix : traiter l’inbox vérifiée, démontrer l’idempotence et la reprise, prévoir le déclenchement gratuit et ne jamais configurer le webhook V2. Worker `.45` et D1 `0008` restent inchangés jusqu’à une validation distincte.
5. Continuer synchronisation IDB→D1, conflits, import/rollback/tombstones, migration des appareils, export Sheets en lecture seule, benchmarks, quotas, sauvegardes/restauration et procédures de bascule/retour arrière; actualiser les documents à chaque checkpoint.

## Interdictions permanentes

Aucune fusion dans `main`, modification ou publication de production, écriture Sheets, redéploiement Apps Script, paiement réel SumUp, changement de configuration Wix ou de webhook V2, import réel, ouverture de gate en contournant ses protections, dépense ou utilisation du compte Cloudflare MSF. Le marché des 12–13 décembre reste sur Lugdurum V2. La bascule définitive nécessite toujours une autorisation explicite, même après fin des marchés et validation complète.
