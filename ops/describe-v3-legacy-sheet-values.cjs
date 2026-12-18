const fs = require('node:fs'), acorn = require('acorn');
const source = fs.readFileSync('apps-script/02_sheets_core.js', 'utf8');
const roots = acorn.parse(source, { ecmaVersion: 'latest', locations: true }).body.filter(n => n.type === 'FunctionDeclaration');
const port = acorn.parse(fs.readFileSync('worker/legacy-sheet-values.mjs', 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
const names = new Set(port.body.map(n => n.declaration?.id?.name).filter(Boolean));
const descriptions = {
  normalizeBatchOperation_: 'Valide et normalise une opération batch historique.',
  buildSheetRowValues_: 'Construit les valeurs d’une ligne selon les en-têtes.',
  mergeExistingRowWithPatch_: 'Fusionne une ligne existante et les propriétés du correctif.',
  normalizeReadValue_: 'Normalise les valeurs lues, notamment les dates.',
  normalizeWriteValue_: 'Normalise les cellules à écrire et sérialise les objets.',
  formatDateForHeader_: 'Formate les dates selon la nature de la colonne.',
  normalizeTableList_: 'Normalise la liste des tables demandées.',
  normalizeLookupKey_: 'Normalise une clé de recherche de table.',
  findValueByNormalizedKey_: 'Recherche une valeur par clé ou valeur normalisée.'
};
const callbacks = {
  buildSheetRowValues_: ['Construit une cellule depuis son en-tête.'],
  mergeExistingRowWithPatch_: ['Copie une cellule existante.', 'Applique une propriété de correction autorisée.'],
  normalizeTableList_: ['Nettoie un nom de table.', 'Nettoie un nom de table séparé par une virgule.']
};
const out = [];
for (const root of roots) {
  const name = root.id.name;
  if (!names.has(name)) continue;
  let index = 0;
  function visit(n) {
    if (!n?.type) return;
    if (n === root || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
      const description = n === root ? descriptions[name] : callbacks[name]?.[index++];
      if (!description) throw Error('Description absente ' + name);
      const deps = new Set();
      function calls(x) {
        if (!x?.type) return;
        if (x.type === 'CallExpression' && x.callee.type === 'Identifier' && names.has(x.callee.name)) deps.add(x.callee.name);
        for (const y of Object.values(x)) if (Array.isArray(y)) y.forEach(calls); else if (y?.type) calls(y);
      }
      calls(n);
      const arrow = n.type === 'ArrowFunctionExpression' ? source.lastIndexOf('=>', n.body.start) : -1;
      const before = arrow >= 0 ? source.slice(0, arrow).split('\n') : null;
      const location = before ? { line: before.length, column: before.at(-1).length } : n.loc.start;
      out.push({ line: location.line, column: location.column + 1, description,
        dependencies: [...deps].join(', ') || 'Aucune dépendance directe du lot',
        destination: name === 'formatDateForHeader_' ? 'worker/legacy-sheet-values.mjs: ' + name + ' (Europe/Paris)' :
          'worker/legacy-sheet-values.mjs: ' + name });
    }
    for (const y of Object.values(n)) if (Array.isArray(y)) y.forEach(visit); else if (y?.type) visit(y);
  }
  visit(root);
}
console.log(JSON.stringify(out));
