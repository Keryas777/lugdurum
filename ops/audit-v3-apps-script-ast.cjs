const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');

const root = path.resolve(__dirname, '..');
const inventoryPath = 'docs/architecture/lugdurum-v3-apps-script-function-inventory.csv';

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && !field) quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (quoted) throw new Error('CSV non terminé');
  if (field || row.length) { row.push(field); rows.push(row); }
  const headers = rows.shift();
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] || ''])));
}

function audit() {
  const inventory = parseCsv(fs.readFileSync(path.join(root, inventoryPath), 'utf8'));
  const keys = new Map(inventory.map(r => [r.source_file + ':' + r.line + ':' + r.column, r]));
  const found = [], dynamic = [], globals = new Map();
  for (const filename of fs.readdirSync(path.join(root, 'apps-script')).sort()) {
    if (!/\.(js|gs)$/.test(filename)) continue;
    const file = 'apps-script/' + filename;
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const tokens = [];
    const ast = acorn.parse(source, { ecmaVersion: 'latest', locations: true, onToken: tokens });
    function visit(node, parent) {
      if (!node || typeof node.type !== 'string') return;
      if (['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node.type)) {
        const arrow = node.type === 'ArrowFunctionExpression';
        const token = tokens.findLast(t => t.start >= node.start && t.start < (arrow ? node.body.start : node.start + 12) &&
          (arrow ? t.type.label === '=>' : t.type.label === 'function'));
        const pos = token?.loc.start || node.loc.start;
        const key = file + ':' + pos.line + ':' + (pos.column + 1);
        found.push({ key, type: node.type, inventoried: keys.has(key) });
        if (node.type === 'FunctionDeclaration' && parent === ast) {
          const name = node.id.name;
          globals.set(name, [...(globals.get(name) || []), key]);
        }
      }
      if ((node.type === 'CallExpression' || node.type === 'NewExpression') &&
          ((node.callee.type === 'Identifier' && ['eval', 'Function'].includes(node.callee.name)) ||
           (node.callee.type === 'MemberExpression' && node.callee.property.name === 'newTrigger'))) {
        dynamic.push({ file, line: node.loc.start.line, expression: source.slice(node.start, Math.min(node.end, node.start + 100)) });
      }
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(v => visit(v, node));
        else if (value && typeof value === 'object' && value.type) visit(value, node);
      }
    }
    visit(ast, null);
  }
  const foundKeys = new Set(found.map(r => r.key));
  return {
    ast_count: found.length, csv_count: inventory.length,
    ast_missing_from_csv: found.filter(r => !r.inventoried),
    csv_missing_from_ast: [...keys.keys()].filter(k => !foundKeys.has(k)),
    duplicate_csv_locations: inventory.length - keys.size,
    duplicate_globals: [...globals].filter(([, locations]) => locations.length > 1).map(([name, locations]) => ({ name, locations })),
    dynamic_calls: dynamic
  };
}

if (require.main === module) {
  const result = audit();
  console.log(JSON.stringify(result, null, 2));
  if (result.ast_missing_from_csv.length || result.csv_missing_from_ast.length || result.duplicate_csv_locations) process.exitCode = 1;
}
module.exports = { audit, parseCsv };
