# Reprise autonome Lugdurum V3

Dernière mise à jour : 12 décembre 2026. Document de passation PR #78; vérifier la tête GitHub avant chaque mutation.

## Références courantes

- Dépôt Keryas777/lugdurum, branche work/lugdurum-v3-indexeddb-d1.
- Dernier code/workflow déployé : bf8faf916aba8b0292601feb784d79d185ab3277; dernier contrôle de fondation avant le checkpoint documentaire : 1f82d0badf1747c54d8fe1ac3d0ccda60ec66e59. PR #78 ouverte, en brouillon et non fusionnée; relire son HEAD courant avant toute mutation. main = 3f709e90364d0aecfe749c4cf1fae5436679485b; rattrapage #86–#97 dans lugdurum-v3-main-catchup.md.
- Worker isolé lugdurum-api-v3-dev .45; D1 lugdurum-v3-dev au schéma 0008; migration 0009 non appliquée.
- Cloudflare Pages lugdurum-v3-preprod : aperçu preview par commit f626961b-0529-453e-8dc3-c56f8567725d, URL https://f626961b.lugdurum-v3-preprod.pages.dev, alias https://v3-preprod.lugdurum-v3-preprod.pages.dev. Branche de production Cloudflare toujours main.
- Aucun changement de Worker, D1 distante, main, production, Sheets, Apps Script, paiements ou commandes Wix réelles. Budget autorisé : 0 €.

## Validations acquises et limites

- Workflow Pages 48919034738 réussi sur bf8faf9; Wrangler a publié le paquet assaini sur l’aperçu. Le contrôle anonyme a challengé la racine et 47 fichiers sur les trois origines, soit 144 requêtes. L’API Cloudflare confirme l’identifiant, l’étape success et les URLs.
- Access OTP a confirmé l’identité autorisée. L’accueil avec 12 modules s’ouvre sur l’alias et l’URL directe. La politique du navigateur cloud a bloqué l’ouverture d’un lien interne; aucun module live ne doit être déclaré validé.
- E2E synthétique du frontend fdeba24 : PWA hors ligne, ventes Wix et parcours WebKit iPhone, Chromium Android, desktop. Aucun frontend n’a changé depuis; cela ne démontre pas les données métier ou l’authentification applicative live.
- Le paquet local après le correctif du workflow passe 3/3; tests du vérificateur Access 4/4. Fondation 48920182429 réussie sur 1f82d0b : health HTTP 200, environment development, API .45, D1 0008 ready; CORS accepte quatre origines (dont f626961b) et rejette trois origines non conformes. Le checkpoint documentaire suit ce run.
- La valeur du secret CLOUDFLARE_API_TOKEN n’est ni visible ni demandée; le job déploiement l’injecte uniquement dans l’étape Wrangler. Ne jamais la révéler ou la journaliser.

## Cloudflare Access et secret de déploiement

Le connecteur Cloudflare est lié explicitement au compte `lugdurum@gmail.com`. Les lectures confirment les deux applications Access existantes : domaine Pages racine et wildcard preview; elles autorisent les deux adresses configurées, utilisent One-time PIN et des sessions de huit heures. Les challenges anonymes ont été observés avant publication. Ne pas recréer ou modifier ces applications.

L’utilisateur confirme avoir créé le jeton `Cloudflare Pages:Edit`, l’environnement GitHub `lugdurum-v3-preprod` limité à la branche V3 et le secret d’environnement `CLOUDFLARE_API_TOKEN`. Ne jamais demander ou lire la valeur. Le connecteur GitHub n’expose pas les secrets; la commande Wrangler prouvera la présence/validité sans afficher la valeur.

## Déploiement Pages déjà effectué

Le workflow .github/workflows/v3-preprod-pages-deploy.yml est limité à un push sur la branche V3 et au seul marqueur .github/v3-preprod-deploy.trigger. Il a publié le commit bf8faf916aba8b0292601feb784d79d185ab3277 par le run 48919034738; Cloudflare confirme le déploiement preview f626961b-0529-453e-8dc3-c56f8567725d. Le contrôle statique a testé 48 chemins sur l’URL par commit, l’alias preview et l’origine principale. Ne pas retoucher le marqueur sauf après un nouveau paquet contrôlé.

La prochaine correction workflow de fondation étend le health/CORS live au push de la branche exacte; elle ne déploie pas Pages. Après publication de cette mise à jour documentaire, vérifier une seule fois ce run et ses étapes.

L’Access OTP root est validé. Le navigateur cloud a bloqué une navigation interne, donc l’interface module live reste à vérifier si une voie officiellement permise devient disponible; aucun workaround. Les E2E synthétiques restent la validation du frontend.

## Prochaine réalisation

1. Vérifier une seule fois la fondation du checkpoint documentaire courant; la fondation précédente confirme déjà Worker .45, D1 0008 et CORS live.
2. Continuer les fonctionnalités récentes de main et les modules partiels : Wix CSV/API/inbox/réconciliation, statistiques multi-canal, filtres/détails, objectifs et autres corrections récentes.
3. Poursuivre auth métier, synchronisation IndexedDB→D1, conflits, idempotence, reprise, import synthétique, rollback/tombstones/rejeu, migration appareil, sauvegardes/restauration, benchmarks et quotas.
4. Maintenir les gates d’écriture/import/paiement fermés; préparer les procédures de bascule et retour arrière sans basculer.
5. Mettre à jour la matrice, le statut, les décisions, résultats et instructions après chaque checkpoint et refaire la comparaison avec main avant de déclarer la migration prête.

## Interdictions permanentes

Aucune fusion dans `main`, modification ou publication de production, écriture Sheets, redéploiement Apps Script, paiement réel SumUp, changement de configuration Wix ou de webhook V2, import réel, ouverture de gate en contournant ses protections, dépense ou utilisation du compte Cloudflare MSF. Le marché des 12–13 décembre reste sur Lugdurum V2. La bascule définitive nécessite toujours une autorisation explicite, même après fin des marchés et validation complète.

