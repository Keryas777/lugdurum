# Ventes du site Wix — historique et comptabilisation

Le module `ventes-site.html` est accessible depuis l’accueil, entre les tuiles **Facturation pro** et **Atelier recettes**, et depuis le dashboard. Les commandes en ligne restent séparées des ventes terrain, journées, missions et stocks.

## Import historique CSV

1. Choisir le CSV exporté depuis Wix.
2. Associer les colonnes obligatoires : identifiant de commande, date, statut de paiement, total TTC.
3. Associer les champs disponibles pour le client, le règlement, les produits et la livraison.
4. Vérifier l’aperçu puis lancer l’import.
5. Les lignes sont écrites dans `ventes_site_wix` par lots de 100 et mises à jour par `vente_site_id`.

Le lecteur accepte les séparateurs virgule, point-virgule et tabulation. Les données client conservées sont le prénom, le nom et l’adresse de livraison (lignes d’adresse, code postal, ville et pays). Les champs de contact non demandés, notamment l’e-mail et le téléphone, ne sont pas importés.

L’identifiant de ligne est déterministe à partir de l’identifiant de commande et de l’identifiant de ligne Wix lorsqu’il est disponible ; sinon le SKU/produit et son occurrence sont utilisés. Si le CSV ne donne aucune ligne produit, le numéro de ligne sert de repère. Réimporter le même fichier met à jour les mêmes lignes.

## Paiement et port : ne pas confondre les montants

Wix distingue le statut de paiement et les transactions de paiement/remboursement. Le CSV peut fournir le montant réglé, le montant remboursé et le moyen de paiement. Si aucun montant de paiement n’est fourni, le total de commande n’est considéré comme encaissé que pour un statut « payé » complet. Un statut de remboursement partiel sans montant de remboursement explicite n’est pas estimé.

Les données sont conservées séparément :

- `montant_total_ttc` : total de la commande ;
- `montant_regle_ttc` et `montant_rembourse_ttc` : encaissements et remboursements ;
- `frais_port_client_ttc` : livraison facturée au client ;
- `cout_expedition_boxtal_ttc` : coût réel du bordereau acheté par Lugdurum ;
- `montant_produits_ttc`, `remise_ttc` et `montant_tva_ttc` : sous-total et détails du prix lorsqu’ils sont présents dans le CSV.

La tuile affiche les paiements des clients moins les remboursements recensés, les ports facturés et les coûts Boxtal dans des indicateurs distincts. Il ne s’agit pas du virement net du prestataire de paiement : les commissions et éventuels décalages de versement restent à rapprocher du relevé du prestataire. Elle ne comptabilise pas le port facturé au client comme un coût transporteur, et ne déduit pas le coût Boxtal du montant encaissé.

Boxtal sert à importer les commandes Wix dans son espace d’expédition et à acheter les étiquettes. Le prix de transport payé par le client dans la commande Wix et le prix du bordereau facturé à Lugdurum sont deux montants différents. Le coût Boxtal n’est pas déduit du CSV Wix par défaut : il ne sera affiché que s’il est fourni dans le fichier importé. Une future importation Boxtal pourra le rapprocher au numéro de commande ou à l’identifiant d’expédition.

Pour la synchronisation API future, Wix expose les détails du prix dans [`priceSummary`](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/orders/orders/get-order) : `subtotal` produits et `shipping` sont avant remises et taxes, tandis que `total` est après remises et taxes. Le montant de port client final est disponible via `shippingInfo.cost.totalPriceAfterTax`. Ce montant reste le prix facturé au client, pas la dépense du bordereau Boxtal. Wix expose aussi les transactions de paiement/remboursement via l’[Order Transactions API](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/orders/order-transactions/list-transactions-for-single-order). Le statut « payé » seul ne constitue donc ni le montant net après remboursements ni le relevé bancaire du prestataire de paiement. La documentation Boxtal confirme son connecteur Wix pour importer les commandes dans son espace d’expédition : [connecteurs Boxtal](https://www.boxtal.com/fr/fr/preuves/integrations-marketplaces).

## Structure de l’onglet `ventes_site_wix`

| Colonne | Usage |
| --- | --- |
| `vente_site_id` | Clé d’upsert générée par l’importeur |
| `commande_wix_id`, `numero_commande` | Identifiant stable et numéro lisible de commande |
| `date_commande`, `statut_commande`, `statut_paiement` | Date et états de la commande |
| `devise`, `montant_total_ttc` | Devise et total de commande |
| `montant_regle_ttc`, `montant_rembourse_ttc`, `mode_reglement` | Détail du règlement |
| `montant_produits_ttc`, `remise_ttc`, `montant_tva_ttc` | Détail du prix |
| `frais_port_client_ttc`, `cout_expedition_boxtal_ttc` | Port facturé et dépense d’expédition distincts |
| `client_prenom`, `client_nom` | Identité du destinataire |
| `adresse_livraison_ligne1`, `adresse_livraison_ligne2`, `code_postal_livraison`, `ville_livraison`, `pays_livraison` | Adresse de livraison |
| `ligne_externe_id`, `sku`, `produit`, `quantite`, `montant_ligne_ttc` | Détail d’article |
| `source_import`, `fichier_import`, `imported_at` | Traçabilité de l’import |

L’action `prepareWixSalesSheet` crée l’onglet à la première configuration. Si l’onglet existe déjà, elle ajoute à droite les nouveaux en-têtes sans supprimer ni déplacer les données existantes.

## Déploiement Apps Script depuis GitHub

Le dépôt a déjà un workflow de déploiement contrôlé : `.github/workflows/apps-script-deploy-candidate.yml`. Depuis GitHub Actions, il prend le SHA exact de la PR, vérifie le numéro de version de production et offre les modes `preflight`, `verify` et `deploy`. Le mode `deploy` publie sur le déploiement Apps Script de production existant avec confirmation du SHA complet.

Le workflow `.github/workflows/apps-script-deploy.yml` historique déploie depuis `main` avec la confirmation `DEPLOYER_LUGDURUM`. Le workflow candidat utilise par défaut la version de production 30, dernier état connu au 6 décembre 2026 ; si une version a été publiée depuis, il faut saisir la version réellement affichée par le déploiement. Le déploiement de cette PR suit le workflow candidat contrôlé, sans mise à jour Apps Script manuelle.
