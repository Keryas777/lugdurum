const fs = require('node:fs'), acorn = require('acorn');
const source = fs.readFileSync('apps-script/06_write_bundles_vente.js', 'utf8');
const roots = acorn.parse(source, { ecmaVersion: 'latest', locations: true }).body.filter(n => n.type === 'FunctionDeclaration');
const port = acorn.parse(fs.readFileSync('worker/legacy-sale-writes.mjs', 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
const names = new Set(port.body.map(n => n.declaration?.id?.name).filter(Boolean));
const descriptions = {
  NormalizeLine: 'Complète les identifiants, relations et dates d’une ligne de vente.',
  ExtractLines: 'Extrait les lignes depuis les alias ou une liste JSON.',
  ShouldWriteLine: 'Vérifie si une ligne possède une clé de vente.',
  BuildStockMovementsFromTransaction: 'Construit les sorties de stock depuis les lignes admissibles.',
  ShouldCreateStockMovementsForTransaction: 'Vérifie le statut de la transaction et du paiement avant sortie.',
  ShouldCreateStockMovementForLine: 'Vérifie identité produit, quantité et statut de ligne.',
  NormalizeStockMovement: 'Complète les identifiants, types et dates d’un mouvement.',
  NormalizeRow: 'Nettoie les noms de propriétés d’une ligne.',
  SerializeCellValue: 'Sérialise une valeur de cellule historique.',
  Clone: 'Copie les propriétés d’une ligne.',
  CloneWithoutKeys: 'Copie une ligne en retirant les clés indiquées.',
  Array: 'Lit une liste native ou JSON.',
  HasOwn: 'Vérifie la présence d’une propriété propre.',
  NowIso: 'Produit un horodatage ISO.',
  RandomSuffix: 'Produit un suffixe historique aléatoire.',
  ToNumber: 'Convertit un nombre avec virgule et valeur de secours.',
  NormalizeStatus: 'Normalise les accents et séparateurs d’un statut.',
  IsCancelledStatus: 'Reconnaît les statuts historiques annulés ou refusés.'
};
const callbacks = {
  BuildStockMovementsFromTransaction: ['Construit le mouvement de chaque ligne admissible.'],
  NormalizeStockMovement: ['Nettoie les composants de l’identifiant du mouvement.'],
  NormalizeRow: ['Copie une propriété sous sa clé nettoyée.'],
  Clone: ['Copie une propriété.'],
  CloneWithoutKeys: ['Indexe une clé à exclure.', 'Copie une propriété non exclue.']
};
const out = [];
for (const root of roots) {
  const name = root.id.name;
  if (!names.has(name)) continue;
  const key = name.slice('writeVente'.length, -1);
  let index = 0;
  function visit(n) {
    if (!n?.type) return;
    if (n === root || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
      const description = n === root ? descriptions[key] : callbacks[key]?.[index++];
      if (!description) throw Error('Description absente ' + name);
      const deps = new Set();
      function calls(x) {
        if (!x?.type) return;
        if (x.type === 'CallExpression' && x.callee.type === 'Identifier' && names.has(x.callee.name)) deps.add(x.callee.name);
        for (const y of Object.values(x)) if (Array.isArray(y)) y.forEach(calls); else if (y?.type) calls(y);
      }
      calls(n);
      out.push({ line: n.loc.start.line, column: n.loc.start.column + 1, description,
        dependencies: [...deps].join(', ') || 'Aucune dépendance directe du lot',
        destination: 'worker/legacy-sale-writes.mjs: ' + name });
    }
    for (const y of Object.values(n)) if (Array.isArray(y)) y.forEach(visit); else if (y?.type) visit(y);
  }
  visit(root);
}
console.log(JSON.stringify(out));
