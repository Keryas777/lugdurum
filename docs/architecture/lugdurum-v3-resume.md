# Reprise autonome Lugdurum V3

Dernière mise à jour : 9 décembre 2026. Document de passation pour reprendre PR #78 sans répéter les contrôles historiques ni perdre les garde-fous.

## État distant à vérifier avant toute modification

- Dépôt `Keryas777/lugdurum`, branche `work/lugdurum-v3-indexeddb-d1`, PR #78 ouverte en brouillon, jamais fusionnée.
- Dernier SHA de code vérifié : `e1e7873012fb6354c53fb8974f055b26104ff2c0`. Le lot .46d ajoute l’archivage local et révisionné des lots épuisés; Worker **91/91**, synchroniseur **21/21**, UI **12/12**, paquet Pages **1/1**. Le navigateur n’a pas été relancé faute de binaire Chromium local et aucun run Actions n’est associé à ce commit au dernier relevé. Des commits de journalisation peuvent être plus récents : lire impérativement le HEAD GitHub avant d’agir.
- Au relevé précédent, PR #78 comptait 580 commits en avance, 0 en retard et 134 fichiers modifiés. Ces nombres précèdent les commits de passation; le statut GitHub prime toujours.
- Ne pas utiliser `git push`, `reset` ou un push forcé depuis un checkout de reprise potentiellement ancien. Créer les commits sur la branche existante avec une vérification `expected_sha`; si la tête a bougé, relire et rebaser le changement avant toute nouvelle tentative.

## Ressources isolées

- Compte Cloudflare autorisé : celui de `lugdurum@gmail.com` uniquement.
- Worker `lugdurum-api-v3-dev`, dernière version vérifiée `.45`.
- D1 `lugdurum-v3-dev`, schéma `0008`.
- Access OTP protège `lugdurum-v3-preprod.pages.dev` et `*.lugdurum-v3-preprod.pages.dev`; deux adresses autorisées, durée de session 8 heures.
- Projet Pages `lugdurum-v3-preprod` existant, Direct Upload, sans déploiement. Sa branche Pages de production configurée reste `main`; le workflow prévu n’envoie que l’alias preview `v3-preprod`.

Ces informations sont des derniers états vérifiés, pas des garanties de fraîcheur. Lire le journal de migration avant toute action Cloudflare. Ne jamais utiliser le compte MSF.

## Contrôles et résultats à ne pas confondre

- L’utilisateur a confirmé cinq workflows verts au SHA `5976c6ef846a248422d12d3eadd7b40e2e2400e7`.
- Au run observable du SHA `7d20592da76f21491449bf0fa77a84f9dbfd5c52`, quatre workflows réussissaient; le navigateur échouait dans le test du shell évènement car il attendait le cache `production-v1` tandis que `docs/sw.js` utilise `production-v2`.
- Le test avait été corrigé dans `d1f65c7`; le garde statique a été ajouté dans `71efd5a`. Le lot .46d incrémente ensuite le cache production à `v3` et met à jour l’E2E. Les tests Node UI passent **12/12**, mais aucun run navigateur ne vérifie encore le nouveau shell; le test Playwright local ne démarre pas, car Chromium n’est pas installé. Ne pas annoncer ce scénario E2E comme validé avant un nouveau run navigateur.
- Contrôles synthétiques locaux : Worker **91/91**, synchronisation **21/21**, UI production **12/12**, réconciliation source→dump **4/4**, restauration **3/3**, migration IndexedDB **38/38**, import **12/12**, paquet Pages **1/1**. Voir le journal et la matrice pour les limites de chaque résultat.
- La réconciliation est locale en SQLite mémoire. Aucun export réel Sheets, import distant, dump réel ou restore Cloudflare n’a été réalisé.

## Déploiement de la préproduction

Le projet Pages est en Direct Upload. Cloudflare ne permet pas de convertir ce projet en projet Git-integrated. Le chemin retenu est le workflow GitHub Actions manuel qui reconstruit et rescane le paquet, puis cible uniquement le projet préproduction et l’alias `v3-preprod`. Il n’écrit ni dans `main`, ni dans le Worker/D1.

La seule manipulation humaine encore nécessaire pour lancer ce workflow est la création et le dépôt sécurisé du jeton :

1. Dans le compte Cloudflare Lugdurum, créer un API token personnalisé avec uniquement la permission `Account → Cloudflare Pages → Edit`. Ce droit est au niveau du compte et peut agir sur les projets Pages du compte; il n’est pas limité au seul projet préproduction. Il ne donne pas accès à Workers, D1, Zones ou Billing.
2. Dans GitHub, ouvrir `Keryas777/lugdurum → Settings → Environments`, créer `lugdurum-v3-preprod`, limiter les branches à `work/lugdurum-v3-indexeddb-d1` et enregistrer le token sous le secret `CLOUDFLARE_API_TOKEN`.
3. Ne pas placer le jeton dans le dépôt, un artefact, une issue ou cette conversation. Lancer ensuite manuellement `Déployer l’aperçu Lugdurum V3 sur Pages`.
4. Après le déploiement, vérifier le challenge Access anonyme, le parcours OTP autorisé, les chemins statiques, l’hôte Pages racine et un alias preview, puis l’API, le service worker, l’offline et IndexedDB. Utiliser uniquement des données synthétiques.

Workers Static Assets est un autre produit, mais le remplacerait par un Worker et une origine distincts, qui exigeraient une nouvelle application Access. Ce n’est pas un remplacement transparent du projet Pages existant. Ne pas créer cette ressource sans raison technique démontrée. Aucune option payante ni dépense n’est permise; une alerte ne constitue pas un plafond financier.

## Ordre de reprise

1. Lire `lugdurum-v3-migration-status.md`, `lugdurum-v3-coverage-matrix.md`, `lugdurum-v3-api-contract.md`, `lugdurum-v3-backup-restore.md` et `lugdurum-v3-preprod-deployment.md`.
2. Lire l’état courant de la branche, de la PR et des workflows une fois; ne pas interroger les workflows en boucle.
3. Relancer le test navigateur corrigé sur le nouveau SHA dès qu’un run est disponible ou qu’un moyen de dispatch autorisé existe. Ne pas relancer les suites anciennes inchangées.
4. Poursuivre les parcours partiels, la synchronisation IndexedDB→D1, les conflits/idempotence, l’import/rollback/tombstones et la migration navigateur dans les tests synthétiques isolés.
5. Continuer l’export Sheets en lecture seule, les benchmarks comparatifs, la surveillance des quotas gratuits, les sauvegardes/restauration et les procédures de bascule/retour arrière.
6. Après l’étape humaine de secret, déployer et valider l’aperçu protégé. Ne pas ouvrir les gates métier ou paiement pour réussir le déploiement.
7. Mettre à jour ce document, le journal, la matrice et la description de la PR après chaque checkpoint significatif. Conserver la PR #78 en brouillon.

## Interdictions permanentes

Pas de fusion dans `main`, modification ou redéploiement de la production, écriture Google Sheets, déploiement Apps Script, paiement réel SumUp, dépense, compte Cloudflare MSF, donnée réelle en préproduction, ni ouverture de gate en contournant ses protections. La seule approbation humaine volontairement réservée est la bascule définitive en production.
