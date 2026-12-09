# Sauvegarde et restauration D1 — Lugdurum V3

État : procédure documentée, aucune sauvegarde distante exportée et aucune restauration exécutée.

## Périmètre sûr

- Cette procédure vise exclusivement la base de développement `lugdurum-v3-dev` de l’environnement `development`, dans le compte Cloudflare Lugdurum (`lugdurum@gmail.com`). Ne jamais sélectionner le compte MSF ni une base de production.
- La D1 distante est identifiée dans `worker/wrangler.toml` par son nom et son UUID. Vérifier les deux avant chaque commande distante; ne pas se fier au compte Wrangler actif sans vérifier le profil.
- Les exports SQL peuvent contenir des données métier et des informations personnelles. Les conserver dans un dossier chiffré hors du dépôt, ne jamais les ajouter aux commits, à un artefact CI, à un ticket ou à la conversation. Le dossier local conventionnel `v3-backups/` est ignoré par Git.
- Aucune sauvegarde réelle ne doit être réalisée avant que le jeu D1 soit autorisé et que le stockage chiffré hors dépôt soit prêt. Aucun quota gratuit ne doit être dépassé volontairement; arrêter si le coût ou le quota ne peut pas être vérifié.

## Retour arrière court — Cloudflare Time Travel

D1 Free conserve des points Time Travel jusqu’à 7 jours. Cette fonction permet de restaurer la base à un bookmark antérieur et n’ajoute pas de coût pour la restauration. Elle ne remplace pas un export durable.

1. Arrêter les opérations de migration en cours et conserver les gates métier/import/paiement fermés.
2. Vérifier que Wrangler est authentifié dans le compte Lugdurum et que la cible est `lugdurum-v3-dev`.
3. Lire le bookmark courant avec `npx wrangler@4.172.1 d1 time-travel info lugdurum-v3-dev --config=worker/wrangler.toml` et noter le bookmark ainsi que l’heure UTC.
4. Choisir le bookmark correspondant au point de retour approuvé. La commande de retour arrière est `npx wrangler@4.172.1 d1 time-travel restore lugdurum-v3-dev --bookmark=<bookmark> --config=worker/wrangler.toml`. Vérifier une dernière fois le compte, le nom/UUID et le bookmark; la restauration est une mutation destructive, ne pas l’exécuter dans le cadre d’un diagnostic.
5. Après restauration, vérifier le schéma `0008`, le health Worker, les tables et les invariants synthétiques. Le bookmark précédent permet de revenir à l’état antérieur à la restauration.

Cloudflare indique que Time Travel ne clone pas une base. Une répétition de restauration réellement isolée doit donc se faire sur SQLite locale à partir d’un export synthétique; ne pas essayer de « tester » le retour arrière en restaurant la base distante existante.

## Export durable

Une fois un export autorisé, utiliser Wrangler pour écrire le dump localement :

```sh
npx wrangler@4.172.1 d1 export lugdurum-v3-dev --remote --config=worker/wrangler.toml --output=./v3-backups/lugdurum-v3-dev-YYYYMMDDThhmmssZ.sql
```

Avant la commande, vérifier explicitement le compte Cloudflare actif, le nom et l’UUID de D1 ainsi que le quota gratuit disponible. Après l’export, calculer une empreinte SHA-256, relever l’heure UTC et le schéma, chiffrer et déplacer le fichier vers le stockage sécurisé hors dépôt. Ne pas automatiser une cadence pouvant dépasser les quotas gratuits.

## Répétition de restauration

- Le contrôle recommandé lit l’export dans une base SQLite en mémoire, vérifie `integrity_check`, les relations et le schéma `0008`, et ne renvoie que des métadonnées agrégées. Il refuse les instructions SQL qui pourraient écrire hors de cette base et les dumps de plus de 128 Mio :

  ```sh
  npm run verify:v3:backup -- ./v3-backups/lugdurum-v3-dev-YYYYMMDDThhmmssZ.sql
  ```

- Pour une restauration d’exercice, importer le dump dans SQLite locale, jamais dans la D1 distante :

  ```sh
  npx wrangler@4.172.1 d1 execute lugdurum-v3-dev --config=worker/wrangler.toml --local --persist-to=/tmp/lugdurum-v3-restore-check-YYYYMMDDThhmmssZ --file=./v3-backups/lugdurum-v3-dev-YYYYMMDDThhmmssZ.sql
  ```

- Dans le dossier local Wrangler isolé, vérifier les versions de schéma, les clés métier, les lots et les relations; comparer uniquement des totaux anonymisés au manifeste de sauvegarde.
- Restaurer vers D1 avec `wrangler d1 execute --remote --file=...` réécrit des tables et peut détruire ou dupliquer des données. Cette commande n’est jamais une étape automatique de CI et ne doit viser qu’une base de développement explicitement réinitialisable après vérification de son UUID et de son état.
- La restauration définitive demeure bloquée tant que la procédure de bascule et son retour arrière n’ont pas été répétées sur données synthétiques et documentées.

## Réconciliation d’un import

Après un import synthétique local, comparer l’export JSON source au dump SQL D1 avec :

```sh
node ops/reconcile-v3-import.cjs \
  --source /chemin-securise/export.json \
  --dump /chemin-securise/lugdurum-v3-dev.sql \
  --import-id <identifiant-import> \
  --expected-version 0008
```

Le script ne contacte ni Google Sheets ni Cloudflare. Il restaure le dump validé uniquement dans SQLite en mémoire, vérifie le schéma, le reçu complet et les empreintes des lots, l’identité/révision source, les éventuels tombstones, les lignes manquantes ou surnuméraires, puis compare toutes les colonnes métier et les valeurs brutes `_source_values_json`. Le rapport ne révèle aucune ligne, clé métier, valeur source ou empreinte : il se limite aux compteurs par table et aux noms de champs modifiés. Le comportement est couvert par quatre jeux de test synthétiques, incluant la ligne exacte, un champ altéré, un reçu incorrect et un import annulé. Ne jamais déposer les exports réels dans le dépôt ou un artefact CI.

## Quotas et limites de dépense

Les sauvegardes Time Travel intégrées et les exports CLI ne constituent pas un plafond financier. Le connecteur ne peut pas lire Billing; aucune alerte disponible ne garantit une limite de dépense. Vérifier les quotas gratuits avant les exports, conserver le budget mensuel à 0 € et ne jamais activer d’option payante.

## Références officielles

- [Cloudflare — D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- [Cloudflare — Exporter et importer des données D1](https://developers.cloudflare.com/d1/best-practices/import-export-data/)
- [Cloudflare — commandes Wrangler D1](https://developers.cloudflare.com/d1/wrangler-commands/)
