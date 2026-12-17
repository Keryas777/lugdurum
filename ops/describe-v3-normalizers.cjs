const fs = require('node:fs');
const acorn = require('acorn');
const source = fs.readFileSync('apps-script/08_normalizers.js', 'utf8');
const ast = acorn.parse(source, { ecmaVersion: 'latest', locations: true });
const descriptions = {
  normalizeRowsForTable: 'Délègue la normalisation des lignes selon la table.',
  normalizeRowsForSheetKey: 'Délègue la normalisation selon la clé de feuille.',
  normalizeSheetRows: 'Normalise une collection pour la table demandée.',
  normalizeSheetRows_: 'Convertit la collection en tableau et normalise chaque ligne avec son index.',
  normalizeSheetRow: 'Normalise une ligne avec un index par défaut nul.',
  normalizeSheetRow_: 'Sélectionne le normaliseur métier selon les alias de table, avec repli générique.',
  normalizeInscriptionEvenementRow: 'Normalise inscription, dates, paiement, équipements, vendeurs et références Agenda.',
  normalizeMissionVenteRow: 'Normalise évènement confirmé, période, vendeurs, état et montants.',
  normalizeMissionStockRow: 'Normalise mission de stock, évènement lié, préparation et agrégats.',
  normalizeJourneeVenteRow: 'Normalise journée, liens évènement et stock, état et agrégats.',
  normalizeCatalogueRow: 'Normalise SKU, parfum, format, disponibilité et ordre du catalogue.',
  normalizeOffreVenteRow: 'Normalise offre, prix, TVA, quantité et supplément.',
  normalizeTransactionRow: 'Normalise transaction, paiement, références, montants et détail du ticket.',
  normalizeVenteLigneRow: 'Normalise ligne de vente, liens, produit, quantités, prix et marge.',
  normalizeMouvementStockRow: 'Normalise mouvement, sens, produit, quantité et liens de vente.',
  normalizeFraisRow: 'Normalise frais, catégorie, montant, payeur et justificatif.',
  normalizeStockPreparationRow: 'Normalise en-tête de préparation et relations de stock.',
  normalizeStockPreparationLineRow: 'Normalise ligne de préparation, produit, quantité et liens.',
  normalizeClientRow: 'Normalise client, coordonnées, statut et pays par défaut.',
  normalizeCommandeProRow: 'Normalise commande professionnelle, client, montants et paiement.',
  normalizeCommandeProLigneRow: 'Normalise ligne professionnelle, produit, quantités et prix.',
  normalizeDocumentRow: 'Normalise document, commande, client, date et montants.',
  normalizeReferentielRow: 'Normalise référence, catégorie, valeur, état et ordre.',
  normalizeRecetteRow: 'Normalise recette, version, volume et degrés.',
  normalizeRecetteLigneRow: 'Normalise ingrédient de recette, quantité, unité et ordre.',
  normalizeGenericRow: 'Copie les propriétés avec clés nettoyées, ignore les clés vides et les entrées non objets.',
  normalizeBoolean: 'Expose la conversion booléenne avec valeur de secours.',
  normalizeNumber: 'Expose la conversion numérique avec valeur de secours.',
  normalizeString: 'Expose la conversion en chaîne.',
  normalizeIsoDate: 'Expose la conversion en date ISO locale.',
  normalizeIsoDateTime: 'Expose la conversion en horodatage ISO.',
  parseJsonCell: 'Décode une cellule JSON avec valeur de secours.',
  parseJsonArrayCell: 'Décode une cellule JSON en tableau.',
  parseJsonObjectCell: 'Décode une cellule JSON en objet.',
  normalizeCoreDataPayload: 'Expose la normalisation des collections principales.',
  normalizeCoreDataPayload_: 'Normalise les collections principales et leurs alias historiques.',
  normalizersArray_: 'Conserve un tableau ou retourne un tableau vide.',
  normalizersHasOwn_: 'Vérifie une propriété propre.',
  normalizersString_: 'Convertit en chaîne nettoyée avec traitement des dates.',
  normalizersNumber_: 'Convertit les nombres avec virgule décimale et valeur de secours.',
  normalizersBoolean_: 'Interprète les booléens et libellés historiques.',
  normalizersIsoDate_: 'Convertit une date en jour parisien ou conserve le texte non interprétable.',
  normalizersIsoDateTime_: 'Convertit un horodatage en ISO ou conserve le texte non interprétable.',
  normalizersParseJson_: 'Décode JSON avec repli et conservation des objets.',
  normalizersParseJsonArray_: 'Décode JSON et conserve uniquement les tableaux.',
  normalizersParseJsonObject_: 'Décode JSON et conserve uniquement les objets non tableaux.',
  normalizersSerializeJsonIfObject_: 'Sérialise les objets en JSON et conserve les chaînes.',
  normalizersNormalizeTableKey_: 'Normalise la clé de table pour le routage.',
  normalizersPaymentStatusLabel_: 'Traduit les statuts de paiement historiques.',
  normalizersCleanObject_: 'Copie les propriétés définies dans un nouvel objet.'
};
const callbacks = {
  normalizeSheetRows_: 'Normalise chaque ligne avec son index.',
  normalizeGenericRow: 'Nettoie une clé et copie sa valeur si elle est renseignée.',
  normalizersCleanObject_: 'Copie une propriété lorsque sa valeur est définie.'
};
const roots = ast.body.filter(n => n.type === 'FunctionDeclaration');
const names = new Set(roots.map(n => n.id.name));
const result = [];
for (const root of roots) {
  function visit(n) {
    if (!n || !n.type) return;
    if (n === root || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
      const description = n === root ? descriptions[root.id.name] : callbacks[root.id.name];
      if (!description) throw new Error('Description absente ' + root.id.name);
      const deps = new Set();
      function calls(x) {
        if (!x || !x.type) return;
        if (x.type === 'CallExpression' && x.callee.type === 'Identifier' && names.has(x.callee.name)) deps.add(x.callee.name);
        for (const y of Object.values(x)) if (Array.isArray(y)) y.forEach(calls); else if (y?.type) calls(y);
      }
      calls(n);
      result.push({ line: n.loc.start.line, column: n.loc.start.column + 1, description,
        dependencies: [...deps].join(', ') || 'Aucune dépendance utilitaire directe',
        destination: 'worker/legacy-normalizers.mjs: ' + root.id.name });
    }
    for (const y of Object.values(n)) if (Array.isArray(y)) y.forEach(visit); else if (y?.type) visit(y);
  }
  visit(root);
}
console.log(JSON.stringify(result));
