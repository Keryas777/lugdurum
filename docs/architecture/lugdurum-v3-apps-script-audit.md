# Inventaire initial des fonctions Apps Script V2

Baseline source : dépôt Keryas777/lugdurum, branche main, commit 9a628825235bbf1990766d796d71452ab2036b89. Les 14 fichiers JavaScript/Apps Script présents dans apps-script/ ont été lus, ainsi que le manifeste appsscript.json.

Le relevé lexical recense 817 constructions de fonction dans les 13 fichiers source : 502 fonctions nommées avec le mot-clé `function`, 2 flèches affectées à un identifiant, 36 flèches anonymes et 277 fonctions anonymes avec le mot-clé `function` (313 constructions anonymes). Le total est bien 817. Le CSV fournit une ligne par emplacement avec fichier, ligne, colonne, type et les colonnes exigées pour la matrice finale. Il existe un identifiant nommé en doublon, `withDocumentLock_`, défini dans `02_sheets_core.js` et `09_utils.js`.

## Limites de cet inventaire

La comparaison du baseline `9a628825235bbf1990766d796d71452ab2036b89` avec `main` au commit `53af26698073c2655606f8e4724a8a53a39221d3` couvre 24 commits et ne trouve aucun fichier `apps-script/` modifié : ce baseline correspond encore aux sources Apps Script les plus récentes de `main`. Le statut de migration des 817 lignes reste « inventoriée; audit non réalisé »; les compteurs d’inventaire ne sont pas des compteurs de parité.

Ce relevé est une base de contrôle, pas l’audit de couverture demandé. La description comportementale, les appels directs, l’équivalent V3, la destination, les tests, les résultats et les écarts restent à remplir et à démontrer. Chaque ligne est explicitement en état « audit non réalisé »; aucune fonction n’est déclarée inutile ou migrée par défaut. Une validation par parseur AST et une revue des constructions dynamiques sont requises pour confirmer qu’aucun cas de fonction dans une interpolation de gabarit ou un motif dynamique ne manque.

## Qualification individuelle — lots HTTP, Wix et SumUp

Le lot HTTP de `apps-script/01_http_router.js` a été examiné construction par construction : 33/33 lignes décrites (24 fonctions nommées et 9 callbacks). Les équivalents proposés restent candidats; les écarts du routeur sont détaillés ligne par ligne dans le CSV et aucun comportement du lot n’est déclaré qualifié en parité.

Le lot Wix `apps-script/15_wix_sales.js` a été examiné : la fonction `prepareWixSalesSheet_` crée ou prépare l’onglet, initialise les 33 en-têtes, refuse une clé métier absente et ajoute les colonnes manquantes. Ses deux callbacks nettoient les en-têtes et trouvent les colonnes absentes. D1 remplace la réparation dynamique de colonnes par une migration versionnée; les équivalences de mapping des 33 colonnes et les tests directs de parité restent ouverts.

Le lot SumUp `apps-script/10_sumup_verification.gs` a été examiné : vérification du paiement, callback d’enveloppe de timing, diagnostic manuel à deux lectures et callback de requête. La vérification principale a un équivalent existant substantiel dans `worker/sumup.mjs`; l’enveloppe temporelle V2 reste un écart documenté. Le diagnostic manuel a maintenant un équivalent Worker réservé aux administrateurs dans `worker/sumup-diagnostic.mjs`, sans création/modification/remboursement et sans sortie des secrets, des identifiants ou de la réponse brute. Les nouveaux tests utilisent un `fetch` synthétique; leur résultat CI n’est pas encore disponible. Aucun test n’appelle SumUp réel.

Le lot des objectifs collectifs `apps-script/11_collective_goals.js` a ensuite été lu construction par construction : 32/32 fonctions et callbacks décrits dans le CSV, dont résolution du périmètre, agrégats, périodes vendeur, normalisation des paiements, montants hérités et décomposition des coffrets. La comparaison a trouvé deux écarts concrets à qualifier : le SQL du total collectif omettait les anciens champs `total_encaisse` et `total_catalogue` (corrigé dans le Worker, avec un test synthétique ajouté); la normalisation SQL des statuts ne retirait pas tous les accents comme la V2. Les deux écarts sont maintenant corrigés dans la branche : fallback de montants restauré et normalisation SQL étendue aux accents latins usuels et aux marques combinantes françaises; tests synthétiques soumis au CI. Le CTE V3 exclut aussi les journées annulées, comportement absent du résolveur de périmètre V2; son effet métier reste à confirmer. Aucune correction n’est qualifiée avant le résultat CI.

Compteurs de l’audit à ce commit : **817 constructions inventoriées; 72 analysées individuellement à la source (33 HTTP, 3 Wix, 4 SumUp, 32 objectifs collectifs); 1 comportement diagnostic transposé avec test synthétique en attente; 2 écarts fonctionnels concrets corrigés en branche avec tests en attente; 0 construction déclarée individuellement qualifiée en parité; 745 constructions restant à analyser.** Ces indicateurs distinguent l’analyse, la transposition, la couverture de test et la qualification; aucune suite V3 générale ne vaut preuve individuelle Apps Script sans assertions dédiées.

Le symbole global `withDocumentLock_` apparaît dans deux fichiers différents (`02_sheets_core.js` et `09_utils.js`) : le risque de collision selon l’ordre de chargement doit être caractérisé. Les fonctions terminées par un trait de soulignement sont des conventions de nommage, pas une preuve d’inaccessibilité dans Apps Script.

## Déclencheurs et services d’exécution

Le manifeste appsscript.json utilise le runtime V8 et ne déclare aucune dépendance ou déclencheur. Une première recherche des motifs ScriptApp.newTrigger, onEdit, onOpen, onFormSubmit et onChange dans les sources ne trouve pas de déclencheur évident. Cette recherche textuelle ne remplace pas l’inspection des déclencheurs installés dans le projet Apps Script; ceux-ci restent à inventorier.

Le manifeste configure une Web App exécutée comme l’utilisateur qui déploie et accessible anonymement. Cette frontière d’accès V2 doit être remplacée explicitement par l’authentification et les rôles côté Worker, avec tests dédiés; elle ne doit pas être reproduite implicitement.

## Définition de fin

Le lot est clos seulement lorsque chacune des 817 lignes possède une description et des dépendances revues, un équivalent V3 ou une exception justifiée et validée, des tests associés avec résultats reproductibles, et aucun écart métier non résolu. Le contrôle final doit comparer l’inventaire au SHA de main le plus récent juste avant la bascule.

## Reprise du 17 décembre 2026

Le parseur Acorn retrouve 817 emplacements et les associe aux 817 lignes du CSV sans écart. Le rapport `lugdurum-v3-apps-script-ast-report.json` indique l’unique doublon global et les appels dynamiques directs détectés. Cette recherche statique ne prouve pas l’absence de déclencheurs installés ni de code construit indirectement.

Les deux déclarations de `withDocumentLock_` diffèrent. Celle de `02_sheets_core.js` attend 30 secondes et ignore une erreur de libération. Celle de `09_utils.js` délègue à `withDocumentLock`, accepte un délai et laisse remonter l’erreur de libération. Le résultat dépend de la déclaration globale effectivement chargée. Les tests simulent les deux variantes. Le remplacement des verrous Sheets par les transactions D1 reste à qualifier pour chaque appelant.

Le périmètre des objectifs reprend les identifiants explicitement configurés et les journées du type d’évènement dans la période, y compris les journées annulées. La V2 ne filtre pas leur statut dans le résolveur. Les montants historiques sont récupérés depuis les valeurs source conservées en JSON lorsque les champs canoniques sont absents. L’import préparatoire accepte uniquement les deux colonnes historiques supplémentaires prévues.

Le lot `05_recettes_data.js` compte 52 constructions examinées et transposées en candidat dans `worker/recettes-data.mjs`, avec lecture D1 et route authentifiée. Les quatre vues et leurs alias sont comparés à la source exécutée sur des feuilles synthétiques. Le contrat de lecture, la limite de 5 000 lignes par table, les dates et les types restent à qualifier individuellement.

Compteurs de travail après ce lot

- Inventaire vérifié par AST, 817.
- Analyse individuelle documentée, 124. Reste à analyser, 693.
- Transposition candidate du lot recettes, 52. Le diagnostic SumUp dispose aussi d’une transposition candidate.
- Tests synthétiques partagés pour les vues recettes et les objectifs. Qualification individuelle complète déclarée, 0.
- Déclencheurs installés dans le projet Apps Script, inspection encore nécessaire.

Les résultats locaux et les résultats CI sont suivis séparément. Aucun test ne lance de paiement, de facture ou de modification de données métier distantes.

## Utilitaires purs — reprise du 17 décembre 2026

Le lot 09_utils.js ajoute 56 constructions analysées et transposées en candidat dans worker/legacy-utils.mjs, comprenant les fonctions de conversion, JSON, normalisation, collections, objets et leurs alias, ainsi que leurs callbacks. La lecture des nombres des recettes utilise maintenant cet utilitaire partagé. Les tests comparent les résultats au code Apps Script exécuté sur des valeurs synthétiques. Le script ops/describe-v3-legacy-utils.cjs expose les emplacements et dépendances pour vérifier la matrice. Les adaptateurs HTTP, dates, identifiants, verrous et journaux de ce fichier restent à examiner.

Compteurs de travail

- Inventaire AST, 817.
- Analyse individuelle documentée, 180. Reste à analyser, 637.
- Transpositions candidates supplémentaires, 56.
- Qualification individuelle complète déclarée, 0.

## Vérification des déclencheurs installés

Le projet « Lugdurum API » ouvert depuis le classeur « Lugdurum WebApp » affiche zéro déclencheur dans la page Déclencheurs pour le compte Google connecté. Cette vue ne permet pas de confirmer l’absence de déclencheurs installés par d’autres comptes. Aucun déclencheur n’a été créé ou supprimé.

## Normaliseurs historiques — reprise du 17 décembre 2026

Les 53 constructions de 08_normalizers.js ont une transposition candidate dans worker/legacy-normalizers.mjs. L’adaptateur de dates utilise Europe/Paris comme le manifeste Apps Script. La route administrateur de prévisualisation normalise des lignes fournies sans écrire en base. Les tests comparent les fonctions et les alias au code historique sur des données synthétiques, y compris les dates proches de minuit. Les usages réels et les cas limites restent à qualifier.

Total documenté 233 constructions analysées, 584 restantes, zéro qualification individuelle complète. Le script ops/describe-v3-normalizers.cjs permet de vérifier les emplacements et dépendances.

## Accueil — lot candidat

Les 112 constructions de 04_home_data.js sont décrites dans la matrice. Une comparaison AST confirme l’identité de 51 des 58 fonctions nommées avec la projection V3. Les autres sont adaptées à D1, aux messages de diagnostic et au fuseau horaire. La lecture D1 est bornée et signale les erreurs, contrairement aux lectures facultatives Sheets. L’index historique complet des transactions reste volontairement indisponible côté V3.

Les tests différentiels comparent les parcours synthétiques d’accueil, de sélection et de contexte personnel. Le contexte V3 respecte maintenant la date et les alias utilisateur transmis à la projection. Les comportements sur données D1 et les limites de lecture restent à qualifier.

Total documenté 345 constructions analysées, 472 restantes, zéro qualification individuelle complète. Le script ops/describe-v3-home-data.cjs permet de retrouver les emplacements et dépendances.

## Lectures de vente et clôture — candidat

39 constructions de 03_get_data.js sont transposées dans worker/legacy-sale-reads.mjs. Le générateur ops/generate-v3-legacy-sale-reads.cjs vérifie les dépendances directes des fonctions sélectionnées et produit le module. Les validations de détail et de paiement sont utilisées dans le Worker. Les résolveurs historiques restent des candidats de comparaison, car le contexte D1 applique des contrôles d’accès plus stricts. Les 18 fonctions sont comparées sur des données synthétiques.

Total documenté 384 constructions analysées, 433 restantes, zéro qualification individuelle complète. Le contrôle de génération se lance avec node ops/generate-v3-legacy-sale-reads.cjs --check.

## Utilitaires HTTP et dates — candidat .60

47 constructions supplémentaires de 09_utils.js sont décrites et transposées dans worker/legacy-http-utils.mjs. Le générateur adapte ContentService aux réponses HTTP, le fuseau à Europe/Paris et les UUID au runtime Worker. L’adaptateur d’évènement HTTP borne la taille du corps. Le formatage de date est utilisé par le Worker. Les fonctions JSONP restent disponibles pour comparaison sans route publique associée. Les verrous génériques et leurs appelants restent à examiner avec les transactions D1.

Total documenté 431 constructions analysées, 386 restantes, zéro qualification individuelle complète. Le contrôle de génération se lance avec node ops/generate-v3-legacy-utilities.cjs --check.

## Valeurs et tables Sheets — candidat .61

14 constructions de 02_sheets_core.js sont transposées dans worker/legacy-sheet-values.mjs. Les dates sont formatées en Europe/Paris, avec décalage horaire pour les horodatages. La sélection des tables du Worker utilise le normaliseur historique. Les tests comparent les valeurs et opérations synthétiques à la source. Les upserts et verrous restent à qualifier avec les transactions D1.

Total documenté 445 constructions analysées, 372 restantes et zéro qualification individuelle complète. Le générateur ops/generate-v3-legacy-sheet-values.cjs vérifie la transposition.

## Règles d’écriture des ventes — candidat .62

24 constructions de 06_write_bundles_vente.js sont transposées dans worker/legacy-sale-writes.mjs et comparées à la source sur des cas synthétiques. Le Worker utilise les prédicats historiques avant de créer les mouvements, en conservant ses contrôles supplémentaires de paiement et de contexte. Les écritures restent atomiques dans D1. Les autres appelants et la qualification individuelle restent ouverts.

Total documenté 469 constructions analysées, 348 restantes, zéro qualification individuelle complète. Le générateur ops/generate-v3-legacy-sale-writes.cjs contrôle la transposition.
