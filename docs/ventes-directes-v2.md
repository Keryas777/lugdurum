# Ventes directes — V2

## Parcours

Depuis l’accueil, ouvrir Ventes directes puis Nouvelle vente. Le bouton ouvre le même écran Vente rapide que les marchés. Les tuiles, coffrets, offres, panier, remises, ticket et composants de paiement restent communs. Le contexte direct utilise le catalogue actif sans journée ni mission de stock. La date commerciale et la date de règlement sont distinctes de la création technique. Le vendeur connecté est sélectionné par défaut. Un administrateur peut choisir un autre vendeur.

La sélection du règlement propose un encaissement immédiat, la déclaration d’un règlement déjà reçu, une vente à régler ou un règlement partiel. Une CB déclarée ne lance pas SumUp. Pour un encaissement réel, le parcours SumUp existant conserve ses protections et son retour manuel. Un règlement ultérieur crée une ligne de paiement liée à la vente. Il ne crée pas une vente supplémentaire. L’historique propose les filtres par dates inclusives, vendeur et statut, le détail, le partage et une correction motivée de la date, du client, du commentaire ou du total après remise. Le bouton Corriger les produits ouvre Vente rapide avec le ticket enregistré. Les quantités, formats, parfums, coffrets et prix peuvent être corrigés. Le motif est obligatoire. Les lignes précédentes restent conservées et le ticket actif est versionné. Une correction ne rembourse aucun paiement et le total ne peut pas descendre sous le montant reçu.

Le profil utilisateur reste celui de la V2, une préférence locale du navigateur. Les contrôles serveur vérifient les identifiants actifs et le rôle administrateur pour agir pour un autre vendeur. Cette identité locale ne constitue pas une authentification forte. Une sécurisation de l’identité et de l’accès API devra être traitée séparément avant une exposition plus large.

## Données

Quatre nouveaux onglets indépendants sont créés par l’installation explicite. Aucun onglet existant n’est renommé ou réécrit. Les identifiants sont produits par la WebApp. Les montants sont en euros, avec calculs de contrôle en centimes. Les dates métier sont des chaînes YYYY-MM-DD en Europe/Paris et les horodatages techniques des chaînes ISO 8601. Les champs non renseignés restent vides.

### ventes_directes

| Colonne | Type | Obligatoire | Valeur ou relation |
| --- | --- | --- | --- |
| transaction_id | texte | oui | clé stable unique |
| date_vente | date ISO | oui | date commerciale |
| date_heure | horodatage ISO | oui | instant du ticket |
| user_id | texte | oui | utilisateurs.user_id, vendeur |
| recorded_by | texte | oui | utilisateurs.user_id, auteur |
| canal | texte | oui | DIRECT |
| client | texte | non | vide par défaut |
| note | texte | non | vide par défaut |
| total_catalogue_ttc | nombre | oui | total avant remise |
| remise_totale | nombre | oui | zéro par défaut |
| total_vente_ttc | nombre | oui | total après remise |
| detail_ticket | texte JSON | oui | composition historique du panier |
| statut | texte | oui | validee |
| revision | entier | oui | 1 à la création |
| created_at | horodatage ISO | oui | création |
| updated_at | horodatage ISO | oui | dernière modification |
| source | texte | oui | VENTE_DIRECTE |
| lignes_version_id | texte | non | correction_id de la version des lignes, vide pour la version initiale |

### ventes_directes_lignes

| Colonne | Type | Obligatoire | Valeur ou relation |
| --- | --- | --- | --- |
| ligne_id | texte | oui | clé unique stable |
| transaction_id | texte | oui | ventes_directes.transaction_id |
| revision | entier | oui | 1 initialement, puis révision de la correction |
| sku_id | texte | oui | identifiant catalogue |
| parfum_code | texte | oui | code historique |
| parfum_nom | texte | oui | nom historique |
| format_cl | nombre | oui | contenance |
| quantite | entier | oui | strictement positif |
| prix_unitaire_ttc | nombre | oui | prix historique |
| prix_unitaire_ht | nombre | oui | prix historique |
| taux_tva | nombre | non | taux historique |
| total_catalogue_ligne_ttc | nombre | oui | montant historique avant remise globale |
| total_catalogue_ligne_ht | nombre | oui | montant historique |
| cout_unitaire | nombre | non | coût disponible au moment de la vente |
| marge_brute_ligne | nombre | non | marge avant remise globale si coût connu |
| note | texte | non | offre ou composition |
| created_at | horodatage ISO | oui | création |

### ventes_directes_reglements

| Colonne | Type | Obligatoire | Valeur ou relation |
| --- | --- | --- | --- |
| paiement_id | texte | oui | clé stable unique |
| transaction_id | texte | oui | ventes_directes.transaction_id |
| date_paiement | date ISO | oui | date effective |
| mode_paiement | texte | oui | ESP, CB, CHQ, VIR ou MIXTE |
| montant | nombre | oui | montant strictement positif |
| repartition_json | texte JSON | oui | montants par moyen |
| provider | texte | non | SUMUP, EXTERNE ou vide |
| reference | texte | non | référence technique si disponible |
| recorded_by | texte | oui | utilisateurs.user_id |
| created_at | horodatage ISO | oui | création |

### ventes_directes_corrections

| Colonne | Type | Obligatoire | Valeur ou relation |
| --- | --- | --- | --- |
| correction_id | texte | oui | clé stable unique |
| transaction_id | texte | oui | ventes_directes.transaction_id |
| revision | entier | oui | nouvelle révision |
| motif | texte | oui | motif saisi |
| recorded_by | texte | oui | utilisateurs.user_id |
| created_at | horodatage ISO | oui | création |
| avant_json | texte JSON | oui | instantané JSON de la vente et des lignes avant correction |
| apres_json | texte JSON | oui | instantané JSON de la vente et des lignes après correction |

Les paiements et les lignes sont séparés de l’en-tête. Cette séparation permet des règlements successifs et évite les identifiants événementiels fictifs. L’en-tête est écrit après les lignes. Le verrou Apps Script et les identifiants stables permettent le rejeu après interruption. Les corrections sont journalisées et contrôlées par révision. Sheets ne fournit pas de transaction multi-onglets atomique, une interruption peut laisser des lignes sans en-tête jusqu’au rejeu.

Les corrections écrivent de nouvelles lignes sous des identifiants dérivés de correction_id, puis le journal et enfin le pointeur lignes_version_id de l’en-tête. Les anciennes lignes restent dans Sheets. Les lectures commerciales ne renvoient que la version active. Les anciens journaux contenant directement un en-tête restent lisibles lors d’un rejeu. Une correction de métadonnées conserve le pointeur courant. Le total ne peut pas être inférieur aux règlements reçus. Une correction n’effectue aucune opération SumUp et ne crée aucun règlement. Un supplément éventuel apparaît dans le reste dû.

## Synchronisation

La file V2 conserve le bundle direct ou le paiement ou la correction avant l’envoi. Les écritures sont rejouées par identifiant et les erreurs restent en attente. Aucun appel de paiement bancaire n’est effectué par la file de synchronisation. Le brouillon de panier utilise une seule entrée locale. Le cache catalogue existant est réutilisé. Un petit cache de fichiers PWA permet de rouvrir les deux écrans après une première visite en ligne. Les données commerciales déjà synchronisées sont consultées en ligne, les écritures locales encore en attente restent visibles hors ligne. Le stockage local peut être refusé par le navigateur. En cas d’échec de sauvegarde, ne pas effacer le panier et ne pas relancer un paiement bancaire déjà effectué.

## Statistiques

Le Dashboard inclut les ventes directes, les commandes professionnelles facturées et les commandes Wix payées nettes de remboursement dans son chiffre d’affaires annuel. Les statistiques annuelles incluent aussi les commandes professionnelles facturées. Les ventes directes présentent leur répartition par vendeur et moyen de paiement. Les statistiques annuelles séparent le chiffre d’affaires à la date de vente et les paiements à leur date de réception. Les statistiques produits ventilent le total après remise entre les lignes au prorata, avec affectation du reste en centimes à la dernière ligne. Les journées et missions événementielles restent inchangées. Les objectifs spécifiquement événementiels, dont l’objectif collectif de Noël, conservent leur périmètre. Une erreur de lecture du canal direct ne doit pas bloquer les autres canaux. La barre bleue « Objectif Noël 2026 » utilise les journées des marchés de Noël du 28 novembre au 13 décembre 2026. Le serveur agrège les transactions liées aux identifiants de ces journées. Les ventes directes restent hors de ce périmètre. Les paliers 15 000 €, 17 500 € et 20 000 € sont conservés. Le chiffre d’affaires annuel global du Dashboard inclut les ventes directes. Aucun objectif annuel global distinct n’a été identifié dans cette version.

## Qualification

Les captures comparatives utilisent des données synthétiques, avec le même panier dans les deux contextes. Elles sont disponibles dans [qualification-ventes-directes](qualification-ventes-directes/).

- [Produits directs](qualification-ventes-directes/direct-produits.jpg) et [produits événementiels](qualification-ventes-directes/evenement-produits.jpg)
- [Panier direct](qualification-ventes-directes/direct-panier.jpg) et [panier événementiel](qualification-ventes-directes/evenement-panier.jpg)

- [Coffret direct](qualification-ventes-directes/direct-coffret.jpg) et [coffret événementiel](qualification-ventes-directes/evenement-coffret.jpg)
- [Règlement direct](qualification-ventes-directes/direct-reglement.jpg) et [règlement événementiel](qualification-ventes-directes/evenement-reglement.jpg)
- [Paiement mixte direct](qualification-ventes-directes/direct-mixte.jpg) et [paiement mixte événementiel](qualification-ventes-directes/evenement-mixte.jpg)

Le [rapport de qualification](qualification-ventes-directes/rapport.md) détaille les résultats et les limites.

Les tests Node se lancent avec `node --test tests/*.test.cjs`. Les tests navigateur se lancent avec `npx playwright test` après installation de Playwright. Les tests directs utilisent des données isolées. La qualification WebKit est automatisée et ne constitue pas une validation physique sur iPhone.

## Publication après autorisation

1. Examiner la PR et son SHA final. Sauvegarder le classeur et relever le déploiement Apps Script de production. Vérifier qu’aucun changement incompatible n’est intervenu sur main.
2. Exécuter le workflow « Deploiement Apps Script - candidat verifie » en mode `preflight`, avec la PR, le SHA complet, la version de production vérifiée et la confirmation `DEPLOYER_LUGDURUM:<SHA>`. Ce mode ne publie rien. Le contrôle compare les sources de production à main et vérifie le delta déclaré dans `ops/apps-script-release-scope.json`. En cas de divergence, rapprocher les sources avant toute publication. La version numérique du déploiement doit être vérifiée dans Apps Script, le libellé de l’API ne suffit pas.
3. Après autorisation de publication, exécuter le même workflow en mode `deploy`. Il conserve l’URL du déploiement existant. Vérifier la version publiée et lancer le mode `verify` avec la nouvelle version attendue.
4. Dans l’éditeur Apps Script lié au classeur Lugdurum, exécuter `installerVentesDirectes` une fois. La fonction ajoute les quatre onglets et vérifie les en-têtes existants. Si les onglets de la première version existent déjà, elle ajoute uniquement lignes_version_id à la fin de ventes_directes. Une deuxième exécution ne change aucune donnée. Elle ne crée aucune vente. Si une structure existante diffère, arrêter et examiner les en-têtes.
5. Vérifier en lecture seule `getVentesDirectes` avec `ready: true`, puis fusionner la PR uniquement après validation explicite. Vérifier la publication GitHub Pages et le rafraîchissement du service worker. Qualifier sur un environnement de test avant toute saisie réelle.

Aucune modification manuelle des cellules n’est nécessaire. L’installation crée les onglets manquants et complète la seule colonne de version ajoutée. Le contrôle préalable doit être arrêté si le classeur contient des en-têtes inattendus.

Après publication autorisée, vérifier sur iPhone la mise à jour de la PWA, l’accès depuis la tuile, la sélection des produits et coffrets, le retour arrière, la lisibilité et la synchronisation après reconnexion. Réserver toute création de vente ou tout paiement réel à une validation métier explicitement autorisée.

### Retour arrière

Suspendre les saisies directes et relever les écritures locales en attente sur chaque appareil. Conserver une sauvegarde du classeur, des quatre onglets et des versions de lignes. Restaurer le frontend précédent et le déploiement Apps Script compatible par les procédures de publication existantes. Vérifier les lectures et la version servie. Ne pas supprimer les onglets ni réutiliser l’ancien lecteur de lignes pour des ventes corrigées. Conserver les écritures en attente jusqu’à leur reprise avec le code compatible.

## Reprise V3 obligatoire

La [qualification corrective](qualification-ventes-directes-correctif/rapport.md) décrit le calcul en centimes, les filtres par dates, les répartitions et les tests à reprendre.

La PR #78 reste indépendante. Lors de sa reprise, importer le code partagé de Vente rapide, les écrans directs, les règles de validation et de règlement, les agrégations et les tests. Exporter aussi les quatre onglets V2 au moment de la bascule, y compris les corrections et tous les règlements. Conserver les identifiants et les horodatages.

| Google Sheets | D1 proposé | Relations |
| --- | --- | --- |
| ventes_directes | ventes_directes | clé transaction_id |
| ventes_directes_lignes | ventes_directes_lignes | transaction_id vers ventes_directes, version par revision et lignes_version_id |
| ventes_directes_reglements | ventes_directes_reglements | transaction_id vers ventes_directes |
| ventes_directes_corrections | ventes_directes_corrections | transaction_id vers ventes_directes |

Dans D1, conserver toutes les versions des lignes et le pointeur lignes_version_id, les instantanés avant et après correction ainsi que les règlements. Pour les ventes anciennes, un pointeur vide désigne les lignes de révision 1. Importer toutes les lignes Sheets, y compris les versions inactives, avec leurs identifiants. Vérifier la concordance des tickets et de leurs totaux après import. Les corrections en attente doivent conserver leur identifiant et leur révision lors de la reprise IndexedDB.

Ajouter les routes Worker de lecture et d’écriture, les contraintes d’unicité, la révision optimiste et les transactions D1. Migrer le brouillon et la file en attente vers les magasins IndexedDB appropriés avant leur suppression locale. Rejouer les écritures avec leurs identifiants d’origine. Vérifier les comptes, les sommes par date, les règlements, les corrections, l’absence d’orphelins et de doublons. Tester une interruption pendant l’import, un second import et une reconnexion après bascule. Aucun fichier de la branche V3 n’est modifié ici.

## Limites de ce chantier

La trésorerie individuelle, les fonds de caisse, reversements et remboursements restent à concevoir. La vente conserve séparément vendeur et auteur. La future trésorerie pourra rattacher des mouvements aux règlements sans supposer que le vendeur détient l’argent.

Les stocks physiques, transferts, inventaires, production et sorties par canal restent à développer. Aucun emplacement n’est déduit du vendeur. Un futur registre de mouvements pourra référencer transaction_id et ligne_id pour une ou plusieurs origines physiques. Aucune mission de stock ni sortie fictive n’est créée.

Un remboursement bancaire et une annulation complète nécessitent un traitement métier distinct. Une correction inférieure aux paiements reçus est refusée. Ce module ne revendique aucune certification fiscale.
