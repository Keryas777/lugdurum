# Historique des ventes Wix — import CSV

La page `ventes-site.html` ajoute un canal de vente distinct des ventes terrain. Les commandes Wix ne sont rattachées ni à une journée de vente, ni à une mission de vente, ni à une mission de stock.

## Fonctionnement

1. Depuis le dashboard, ouvrir **Ventes du site**.
2. Choisir le CSV exporté depuis Wix.
3. Vérifier les associations automatiques d’en-têtes ; corriger les quatre champs obligatoires : identifiant de commande, date, statut de paiement, total TTC.
4. Contrôler l’aperçu puis lancer l’import.
5. Les lignes sont écrites dans `ventes_site_wix` par lots de 100. Le même fichier peut être réimporté : les lignes existantes sont mises à jour par `vente_site_id`.

Le lecteur accepte les séparateurs virgule, point-virgule et tabulation. Il n’importe aucune donnée client. Les statuts sont conservés ; seuls les statuts de paiement reconnus comme payés alimentent les indicateurs. Les commandes remboursées et les paiements partiels ne sont pas inclus dans le chiffre d’affaires payé.

L’identifiant de ligne est déterministe à partir de la commande et de l’identifiant de ligne Wix lorsqu’il existe ; sinon le SKU et le produit sont utilisés, avec un numéro d’occurrence pour les lignes identiques. Si aucun détail produit n’est présent, l’ordre de la ligne dans le CSV sert de repère. Les exports répétés de même contenu ne créent donc pas de doublons.

## Structure de l’onglet

Le nouvel onglet `ventes_site_wix` est préparé à la première action de configuration ou au premier import.

| Colonne | Usage |
| --- | --- |
| `vente_site_id` | Clé d’upsert générée par l’importeur |
| `commande_wix_id` | Identifiant stable de commande Wix |
| `numero_commande` | Numéro lisible de commande |
| `date_commande` | Date de la commande en ISO 8601 |
| `statut_commande` | Statut de commande importé |
| `statut_paiement` | Statut de paiement importé |
| `devise` | Devise, EUR par défaut |
| `montant_total_ttc` | Total de commande, utilisé une seule fois par commande dans les indicateurs |
| `ligne_externe_id` | Identifiant de ligne Wix lorsqu’il est présent dans le CSV |
| `sku` | Référence produit si associée |
| `produit` | Libellé de produit si associé |
| `quantite` | Quantité de la ligne |
| `montant_ligne_ttc` | Montant de la ligne si présent dans l’export |
| `source_import` | Origine `WIX_CSV` |
| `fichier_import` | Nom du fichier source |
| `imported_at` | Date de l’import |

## Mise en service

Le changement de branche ajoute le mapping de table dans Apps Script et l’action `prepareWixSalesSheet`, qui crée l’onglet et ses en-têtes sans données. Pour utiliser le module après fusion, synchroniser puis déployer les fichiers Apps Script modifiés (`00_config.js`, `01_http_router.js` et `15_wix_sales.js`) avant de charger la page web.

L’import est volontairement synchrone et n’utilise pas la file locale offline : un export historique ne doit pas remplir le stockage local du téléphone en cas de réseau indisponible. Si une importation s’interrompt entre deux lots, relancer le même CSV est idempotent.
