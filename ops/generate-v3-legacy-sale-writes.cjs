const fs = require('node:fs'), acorn = require('acorn');
const source = fs.readFileSync('apps-script/06_write_bundles_vente.js', 'utf8');
const roots = acorn.parse(source, { ecmaVersion: 'latest' }).body.filter(n => n.type === 'FunctionDeclaration');
const names = new Set(['NormalizeLine', 'ExtractLines', 'ShouldWriteLine', 'BuildStockMovementsFromTransaction',
  'ShouldCreateStockMovementsForTransaction', 'ShouldCreateStockMovementForLine', 'NormalizeStockMovement',
  'NormalizeRow', 'SerializeCellValue', 'Clone', 'CloneWithoutKeys', 'Array', 'HasOwn', 'NowIso',
  'RandomSuffix', 'ToNumber', 'NormalizeStatus', 'IsCancelledStatus'].map(x => 'writeVente' + x + '_'));
const selected = roots.filter(n => names.has(n.id.name));
if (selected.length !== names.size) throw Error('Fonction absente');
function check(n) {
  if (!n?.type) return;
  if (n.type === 'CallExpression' && n.callee.type === 'Identifier' &&
      n.callee.name.startsWith('writeVente') && !names.has(n.callee.name)) throw Error('Dépendance absente ' + n.callee.name);
  for (const v of Object.values(n)) if (Array.isArray(v)) v.forEach(check); else if (v?.type) check(v);
}
selected.forEach(check);
const output = '// Généré par ops/generate-v3-legacy-sale-writes.cjs.\n' +
  selected.map(n => 'export ' + source.slice(n.start, n.end)).join('\n\n') + '\n';
const target = 'worker/legacy-sale-writes.mjs';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(target, 'utf8') !== output) throw Error('Transposition désynchronisée');
} else fs.writeFileSync(target, output);
