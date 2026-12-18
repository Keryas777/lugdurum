const fs = require('node:fs'), acorn = require('acorn');
const source = fs.readFileSync('apps-script/03_get_data.js', 'utf8');
const roots = new Map(acorn.parse(source, { ecmaVersion: 'latest', locations: true }).body
  .filter(n => n.type === 'FunctionDeclaration').map(n => [n.id.name, n]));
const selected = ['resolveVenteRapideContextGetData_', 'isValidPaidTransactionForVenteRapideGetData_',
  'buildVenteRapideResumeGetData_', 'isValidClotureTransaction_', 'hasCompleteClotureTicketDetail_'];
const included = new Set(), pending = [...selected];
while (pending.length) {
  const name = pending.pop();
  if (included.has(name)) continue;
  const root = roots.get(name);
  if (!root) throw Error('Fonction absente ' + name);
  included.add(name);
  function visit(node) {
    if (!node?.type) return;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && roots.has(node.callee.name)) {
      pending.push(node.callee.name);
    }
    for (const child of Object.values(node)) if (Array.isArray(child)) child.forEach(visit); else if (child?.type) visit(child);
  }
  visit(root);
}
const ordered = [...roots].filter(([name]) => included.has(name));
const output = '// Généré depuis apps-script/03_get_data.js par ops/generate-v3-legacy-sale-reads.cjs.\n' +
  ordered.map(([, node]) => 'export ' + source.slice(node.start, node.end)).join('\n\n') + '\n';
if (process.argv.includes('--check')) {
  if (fs.readFileSync('worker/legacy-sale-reads.mjs', 'utf8') !== output) throw Error('Transposition désynchronisée');
} else fs.writeFileSync('worker/legacy-sale-reads.mjs', output);
