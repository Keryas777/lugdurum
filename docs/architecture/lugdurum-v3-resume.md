# Reprise autonome Lugdurum V3

Dernière mise à jour : 12 décembre 2026, lot import CSV Wix `.51`. Document de passation PR #78; vérifier la tête GitHub avant chaque mutation.

## Références courantes

- Vérification GitHub : PR #78 ouverte, brouillon et non fusionnée; commit fonctionnel `.51` `c438402faf5604dfc2d44d53d58593237ca20cf4`. `main` est `9a628825235bbf1990766d796d71452ab2036b89` après #99; son intégration est préparée dans l’arbre local. La matrice main→V3 explique pourquoi le secours de cache local V2 n’est pas copié dans le shell IndexedDB V3.
- Migration `0009` appliquée uniquement à `lugdurum-v3-dev`; Worker `.50` de développement `lugdurum-api-v3-dev`, déploiement `02204526-fe71-4125-85e6-acbeba14895d`, D1 `0009`; gates Wix fermés, sans secret Wix ni écriture métier.
- Dernier Pages preview publié : `.50`, déploiement `44f0b625-4fd4-42fc-bd98-c4b71999e671`, URL directe https://44f0b625.lugdurum-v3-preprod.pages.dev; alias https://v3-preprod.lugdurum-v3-preprod.pages.dev. Les workflows `49011036026` et `49011035993` sont verts sur `c438402`; après intégration de `main`, lancer le CI complet du nouvel arbre avant le déclencheur dédié.
- Écran CSV `.51` : mapping automatique/manuel, préflight local, aucune PII affichée/persistée, confirmation avant envoi et reprise idempotente par reçus. Le gate reste fermé; aucun CSV, Wix réel ou write D1 métier n’a été utilisé. Remboursement partiel sans montant explicite bloqué; remboursement total sans colonne de montant dérivé à zéro net.
- Suite locale après intégration de `main` `531/531`, paquet Pages `3/3`, build assaini de 71 fichiers, syntaxe et `git diff --check` réussis. Le nouveau CI de fusion est encore requis. Aucun login applicatif live, synchronisation métier distante, validation physique iPhone ou navigation interne cloud n’est acquis.
- Aucun changement de production, Sheets, Apps Script, Wix, paiements ou PWA installée. Budget strict : `0 €`; aucune bascule sans autorisation explicite.

## Validations acquises et limites

- Workflow Pages `49004821991` : build assaini, Wrangler `4.172.1`, déploiement preview réussi; Access a challengé 67 chemins sur trois origines (201 requêtes).
- Worker `.50` : déploiement `02204526-fe71-4125-85e6-acbeba14895d`, version `3ed55b68-ca6d-4ce4-953e-e8e4f840e528`; upload content-only, bindings préexistants conservés. Workflow fondations `49003869990` valide health/CORS et D1 `0009`.
- Résultats annuels Wix : SQL par canal et par mois; commandes professionnelles payées, net Wix EUR après remboursement. Le Worker `.50` ajoute un diagnostic admin en lecture seule et la page Wix affiche séparément les compteurs d’inbox, d’import, de synchronisation et l’état des gates. Aucun identifiant, curseur, commande, fichier ou PII n’est renvoyé. Tests Node `520/520`, navigateur `366/366`; aucun parcours métier distant testé.
- Statistiques produits : tests SQLite synthétiques `4/4`; navigateur CI `48985042317` réussi sur WebKit mobile, Chromium mobile et desktop.
- Session Access OTP et accueil avec 12 modules avaient été vérifiés sur l’ancienne publication. Le nouveau déploiement a 13 modules dans le paquet, mais sa navigation live n’est pas déclarée validée : la politique URL du navigateur a bloqué le clic interne, et aucun workaround n’a été tenté.
- Aucun import, webhook, paiement, appel Wix réel, synchronisation métier distante ou ouverture de gate. Aucune vente ni aucun mouvement D1 modifié; la migration ajoute le schéma Wix et le périmètre d’objectif. Le préflight n’a lu que les versions de schéma, les seuils configurés et le nombre de transactions.

## Cloudflare Access et secret de déploiement

Le connecteur Cloudflare est lié explicitement au compte `lugdurum@gmail.com`. Les lectures confirment les deux applications Access existantes : domaine Pages racine et wildcard preview; elles autorisent les deux adresses configurées, utilisent One-time PIN et des sessions de huit heures. Les challenges anonymes ont été observés avant publication. Ne pas recréer ou modifier ces applications.

L’utilisateur confirme avoir créé le jeton `Cloudflare Pages:Edit`, l’environnement GitHub `lugdurum-v3-preprod` limité à la branche V3 et le secret d’environnement `CLOUDFLARE_API_TOKEN`. Ne jamais demander ou lire la valeur. Le connecteur GitHub n’expose pas les secrets; la commande Wrangler prouvera la présence/validité sans afficher la valeur.

## Déploiement Pages déjà effectué

Le workflow `.github/workflows/v3-preprod-pages-deploy.yml` ne publie qu’après modification du marqueur dédié sur la branche V3. Le run `49004821991` a publié le commit marqueur `fd2612658db6cd4717962740df41219bfc3254fe`, déploiement preview `44f0b625-4fd4-42fc-bd98-c4b71999e671`. Le contrôle a testé 67 chemins sur trois origines (201 challenges Access). La production Pages reste liée à `main`.

Le Worker de développement `.50` est publié séparément; son déploiement est `02204526-fe71-4125-85e6-acbeba14895d`. Le workflow fondations `49003869990` confirme health/CORS et D1 `0009`. Aucun contenu métier distant n’a été lu.

## Prochaine réalisation

1. Enregistrer l’intégration de `main` `9a628825` dans PR #78 et attendre le CI complet sur ce nouvel arbre.
2. Après réussite, publier `.51` avec le déclencheur dédié vers le seul preview protégé.
3. Poursuivre les essais synthétiques autorisés d’authentification, IndexedDB/file→Worker/D1 et reprise; compléter réconciliation, rollback, sauvegarde/restauration et benchmarks. Garder PR #78 en brouillon; aucune mise en production sans autorisation explicite.

## Interdictions permanentes

Aucune fusion dans `main`, modification ou publication de production, écriture Sheets, redéploiement Apps Script, paiement réel SumUp, changement de configuration Wix ou de webhook V2, import réel, ouverture de gate en contournant ses protections, dépense ou utilisation du compte Cloudflare MSF. Le marché des 12–13 décembre reste sur Lugdurum V2. La bascule définitive nécessite toujours une autorisation explicite, même après fin des marchés et validation complète.

