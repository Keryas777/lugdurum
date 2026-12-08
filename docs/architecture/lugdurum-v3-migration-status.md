# État de la migration Lugdurum V3 — 8 décembre 2026

## Reprise autonome — checkpoint actuel

La mission reste active sur la PR #78, branche `work/lugdurum-v3-indexeddb-d1`, ouverte en brouillon. Le code vérifié est au commit `a037e371789213c67d7012fe698415c7f3446df1`; les commits documentaires peuvent avancer le HEAD. À toute reprise, lire le HEAD réel et ne jamais réinitialiser la branche sur un ancien SHA.

### Préproduction vérifiée

- Compte Cloudflare utilisé exclusivement : `lugdurum@gmail.com`. Worker `lugdurum-api-v3-dev` API `.44`, déploiement `47fc63a1-8a5a-4e10-a8e1-52ac424c3bef`, version `b2f35347-66e7-4635-b59c-137541c6ab29`, trafic 100 %.
- Workflow de migration relancé `47947030398` : HTTP 200, `environment=development`, API `.44`, D1 schéma `0007`, base prête. La liste des secrets ne contient que `AUTH_SECRET`; `IMPORT_WRITE_ENABLED` et les autres gates de vente, métier, production et paiement sont absents.
- D1 `lugdurum-v3-dev` comporte 41 tables au dernier relevé. Le lot strictement synthétique `TEST_V3_IMPORT_20261207` est toujours présent : run terminé, un reçu de lot et une ligne synthétique dans `ingredients`. Aucun tombstone de rollback n’est confirmé.
- Aucun enregistrement réel de Sheets n’a été écrit dans D1. Production, GitHub Pages, Google Sheets et Apps Script n’ont pas été modifiés.

### Préflight Sheets — lecture seule

Export du classeur `Lugdurum WebApp` : 27 onglets, 3 287 lignes, 75 lots de 50 lignes au plus, 27/27 en-têtes conformes, 599 dates numériques normalisées. Aucun doublon, identifiant source manquant, date invalide, colonne hors contrat, collision D1 ou lien inter-table bloquant. Sept orphelins historiques sont consignés : un `inscriptions_evenements.responsable_user_id` et six `commandes_pro_lignes.commande_id`. Aucun lot source n’est appliqué.

### Validations acquises

- CI fondations `47947030398` après relance : **433/433 tests**, génération déterministe et health Worker `.44` réussies. Le premier essai avait interrogé `.43` pendant la propagation du déploiement `.44`; la relance a supprimé cette course.
- E2E navigateur `47947030507` : **312/312** sur WebKit iPhone, Chromium Android et desktop. Les scénarios incluent la saturation quota, cinq répétitions hors ligne et cinq reprises de file après réouverture.
- Vente rapide `47947030375` et simulation Apps Script sans écriture `47947030369` réussies.
- Smoke `47947030485` vert sans preuve de login réel si les secrets synthétiques Actions sont absents. Le credential admin temporaire d’une session précédente a expiré et doit être renouvelé uniquement pour le test synthétique, puis supprimé.
- Tests ciblés Worker/import antérieurs : **100/100**; aucun paiement réel ni écriture métier source n’a été réalisé.

## Objectif et règles métier

Transposer intégralement Lugdurum V2 vers IndexedDB pour les données métier locales, Cloudflare Worker pour l’API et D1 pour la base centrale. Conserver le fonctionnement existant, les relations et l’usage hors ligne; mesurer un gain de performance significatif; budget récurrent maximal : **0 €**. Le frontend reste une PWA statique mobile-first, sans secret côté client. La V2 de production reste inchangée jusqu’à la validation humaine de la mise en production.

Parcours métier : inscription évènement → évènement confirmé → journées réelles de vente → mission de stock partagée → préparation/report/réapprovisionnement → vente rapide → frais → clôture → analyse.

- `missions_vente` représente un évènement confirmé.
- `journees_vente` représente une journée réelle de vente.
- `missions_stock` représente le stock emporté, pouvant couvrir plusieurs jours ou évènements.
- Dans `journees_vente`, `mission_id` est l’évènement d’origine et `stock_mission_id` la mission de stock associée.
- Conserver les noms exacts d’onglets/colonnes, les identifiants générés côté webapp, l’upsert, les dates ISO 8601, la file offline et la reprise idempotente.

## Correctif en cours — dérive du schéma SumUp et rollback synthétique

Le Worker `.43` avait isolé l’échec de rollback sur `delete_source:missions_stock`. La lecture seule de `sqlite_master` dans D1 dev a confirmé la cause : `sumup_payment_attempts.stock_mission_id` référence `missions_stock(stock_mission_id)`, mais `missions_stock` n’a que `mission_id` comme clé primaire. Le schéma live a en outre `checked_at`/`check_count` et n’a pas les colonnes actuellement attendues par le Worker : `last_checked_at`, `verify_count`, `sumup_status`, `transaction_code`.

Requête de comptage en lecture seule : 0 ligne dans `sumup_payment_attempts`, 0 dans `sumup_payment_cancellations`, `rows_written=0`, `changed_db=false`. L’import synthétique `TEST_V3_IMPORT_20261207` reste distinct : une ligne marquée dans `ingredients` et un reçu de lot; rollback non confirmé.

Le commit candidat `a0bed89d7d765b5b4cbe3ea374317d5c65418dce` ajoute `db/migrations/0008_sumup_attempt_schema_alignment.sql` et `tests/v3-schema-alignment.test.cjs`. La migration reconstruit le schéma SumUp attendu, vise `missions_stock(mission_id)` et contient un garde fail-closed si tentative ou annulation non nulle. Elle n’a pas encore été appliquée; la CI est en cours. Ne pas modifier D1 avant résultat vert des tests et revue du SQL.

Après CI verte, appliquer `.0008` atomiquement à la D1 dev via une transaction/batch D1, puis vérifier le schéma/version et health. Ensuite, valider le rollback/rejeu/tombstone du lot synthétique au travers du Worker avec un credential temporaire admin et gate `IMPORT_WRITE_ENABLED` ouvert brièvement. Refermer le gate, supprimer le lot/utilisateur/credential de test, vérifier qu’aucune ligne taguée ni tombstone inattendu ne reste. Seulement après ces preuves, appliquer les 75 lots réels via le CLI Worker; ne pas exécuter de DELETE métier direct.
## Décisions techniques et contraintes permanentes

- Google Sheets demeure la source V2 jusqu’à migration explicitement prouvée; l’export et le préflight restent en lecture seule avant l’application contrôlée.
- IndexedDB porte les données métier, caches et file de reprise. `localStorage` reste limité aux préférences légères.
- D1 n’est accessible via les parcours applicatifs qu’au travers du Worker. Les bundles sont atomiques, idempotents, vérifient les révisions optimistes et alimentent `change_log`.
- Les gates de ventes, opérations métier, commandes, production et paiements restent fermés en préproduction sauf test synthétique explicitement autorisé, limité et refermé après usage.
- L’import n’écrase jamais de ligne préexistante; clés déterministes, empreintes, reçus et tombstones protègent les reprises et rollbacks.
- Aucun paiement réel, dépense, changement de production/Pages, modification Sheets ou redéploiement Apps Script. Ne jamais utiliser le compte Cloudflare MSF. Ne pas fusionner dans `main` ni fermer la PR.
- Aucune validation intermédiaire ne doit être demandée. Seule la mise en production attend la validation humaine.

## Couverture et complétude

Les domaines Accueil, Inscriptions/Évènements, journées, missions/préparation de stock, vente, paiements, frais, clôtures, dashboard/statistiques, clients, commandes professionnelles/documents, recettes/cuvées/production/matières, référentiels, offline/PWA, import et performance restent suivis dans [la matrice de couverture](lugdurum-v3-coverage-matrix.md). Le [contrat API](lugdurum-v3-api-contract.md), l’[inventaire Sheets](lugdurum-v3-sheets-inventory.md), les migrations `db/migrations/*.sql` et les tests `tests/v3-*.test.cjs` / `tests/e2e/*v3*.spec.cjs` sont les références de détail.

Les lots `.45a–.46b` fournissent des bundles, file IndexedDB et aperçus recettes/cuvées/matières; leurs gates Worker restent fermés et la synchronisation centrale complète est à prouver. La présence de fichiers ou de tests locaux ne signifie pas que toute la migration est terminée.

## Historique synthétique des jalons

- **Lot .14**, cité par la conversation précédente : préparation du stock développée, 319 tests et 35 tables D1 alors annoncés. Jalon dépassé; ne pas reprendre depuis ce point.
- **Lots .36–.40** : résumés/statistiques, shells hors ligne, caches et reprise locale; Worker/D1 jusqu’au schéma `0007`.
- **Lots .41–.44** : préflight/import idempotent, sonde de rollback, consultation/création client et commandes professionnelles. Le rollback live reste le verrou actif.
- **Lots .45a–.46b** : API candidate et file IndexedDB pour recettes/cuvées/matières, pages d’aperçu et shell PWA. Écritures D1 gated.
- Les historiques détaillés par lot et les preuves de tests sont conservés dans la matrice et le contrat API; ne pas les présenter comme preuve d’état courant.

## Instructions précises de reprise

1. Lire la PR #78 et vérifier son HEAD actuel, l’état ouvert/brouillon et l’absence de fusion. Continuer sur `work/lugdurum-v3-indexeddb-d1`; le code vérifié ici est `a037e371789213c67d7012fe698415c7f3446df1` avant les commits de documentation.
2. Lire ce journal, la matrice, le contrat API, l’inventaire Sheets, toutes les migrations `0001…0007` et les tests existants sur la branche. Relever le Worker et le schéma D1 réellement déployés.
3. Traiter le rollback synthétique `.44` comme le prochain jalon. Réutiliser les validations déjà acquises sauf nécessité technique; après chaque déploiement, vérifier la health distante et la version.
4. Après preuve du rollback/rejeu/tombstone et nettoyage synthétique, appliquer le plan source uniquement via `ops/apply-v3-import.cjs` et le Worker dev fixe; vérifier chaque reçu, fingerprint et compte. Refaire le préflight si Sheets a changé.
5. Compléter chaque domaine partiel de la matrice, les parcours Safari iOS/PWA offline, permissions, révisions et conflits. Produire un benchmark V2/V3 reproductible et une procédure de retour arrière.
6. Mettre à jour régulièrement ce journal, la matrice, le contrat API et le corps de PR. Si l’environnement d’exécution reste hors ligne, poursuivre avec les connecteurs GitHub et Cloudflare natifs; ne pas attendre une connexion manuelle au navigateur cloud.