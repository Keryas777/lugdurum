# Inventaire initial des fonctions Apps Script V2

Baseline source : dépôt Keryas777/lugdurum, branche main, commit 9a628825235bbf1990766d796d71452ab2036b89. Les 14 fichiers JavaScript/Apps Script présents dans apps-script/ ont été lus, ainsi que le manifeste appsscript.json.

Le relevé lexical recense 817 constructions de fonction dans les 13 fichiers source : 502 fonctions nommées avec le mot-clé `function`, 2 flèches affectées à un identifiant, 36 flèches anonymes et 277 fonctions anonymes avec le mot-clé `function` (313 constructions anonymes). Le total est bien 817. Le CSV fournit une ligne par emplacement avec fichier, ligne, colonne, type et les colonnes exigées pour la matrice finale. Il existe un identifiant nommé en doublon, `withDocumentLock_`, défini dans `02_sheets_core.js` et `09_utils.js`.

## Limites de cet inventaire

La comparaison du baseline `9a628825235bbf1990766d796d71452ab2036b89` avec `main` au commit `53af26698073c2655606f8e4724a8a53a39221d3` couvre 24 commits et ne trouve aucun fichier `apps-script/` modifié : ce baseline correspond encore aux sources Apps Script les plus récentes de `main`. Le statut de migration des 817 lignes reste « inventoriée; audit non réalisé »; les compteurs d’inventaire ne sont pas des compteurs de parité.

Ce relevé est une base de contrôle, pas l’audit de couverture demandé. La description comportementale, les appels directs, l’équivalent V3, la destination, les tests, les résultats et les écarts restent à remplir et à démontrer. Chaque ligne est explicitement en état « audit non réalisé »; aucune fonction n’est déclarée inutile ou migrée par défaut. Une validation par parseur AST et une revue des constructions dynamiques sont requises pour confirmer qu’aucun cas de fonction dans une interpolation de gabarit ou un motif dynamique ne manque.

Le symbole global withDocumentLock_ apparaît dans deux fichiers différents (02_sheets_core.js et 09_utils.js) : le risque de collision selon l’ordre de chargement doit être caractérisé. Les fonctions terminées par un trait de soulignement sont des conventions de nommage, pas une preuve d’inaccessibilité dans Apps Script.

## Déclencheurs et services d’exécution

Le manifeste appsscript.json utilise le runtime V8 et ne déclare aucune dépendance ou déclencheur. Une première recherche des motifs ScriptApp.newTrigger, onEdit, onOpen, onFormSubmit et onChange dans les sources ne trouve pas de déclencheur évident. Cette recherche textuelle ne remplace pas l’inspection des déclencheurs installés dans le projet Apps Script; ceux-ci restent à inventorier.

Le manifeste configure une Web App exécutée comme l’utilisateur qui déploie et accessible anonymement. Cette frontière d’accès V2 doit être remplacée explicitement par l’authentification et les rôles côté Worker, avec tests dédiés; elle ne doit pas être reproduite implicitement.

## Définition de fin

Le lot est clos seulement lorsque chacune des 817 lignes possède une description et des dépendances revues, un équivalent V3 ou une exception justifiée et validée, des tests associés avec résultats reproductibles, et aucun écart métier non résolu. Le contrôle final doit comparer l’inventaire au SHA de main le plus récent juste avant la bascule.
