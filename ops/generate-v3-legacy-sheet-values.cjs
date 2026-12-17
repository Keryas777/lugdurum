const fs = require('node:fs'), acorn = require('acorn');
const source = fs.readFileSync('apps-script/02_sheets_core.js', 'utf8');
const roots = acorn.parse(source, { ecmaVersion: 'latest' }).body.filter(n => n.type === 'FunctionDeclaration');
const selected = new Set(['normalizeBatchOperation_', 'buildSheetRowValues_', 'mergeExistingRowWithPatch_',
  'normalizeReadValue_', 'normalizeWriteValue_', 'formatDateForHeader_', 'normalizeTableList_',
  'normalizeLookupKey_', 'findValueByNormalizedKey_']);
const prelude = `// Généré par ops/generate-v3-legacy-sheet-values.cjs.
function getSpreadsheetTimezone_() { return "Europe/Paris"; }
const Utilities = {
  formatDate(date, timeZone, pattern) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric",
      month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
      hourCycle: "h23", timeZoneName: "longOffset" }).formatToParts(date).map(p => [p.type, p.value]));
    const day = parts.year + "-" + parts.month + "-" + parts.day;
    if (pattern === "yyyy-MM-dd") return day;
    if (pattern !== "yyyy-MM-dd'T'HH:mm:ssXXX") throw new TypeError("unsupported_date_pattern");
    const offset = parts.timeZoneName === "GMT" ? "Z" : parts.timeZoneName.replace(/^GMT/, "");
    return day + "T" + parts.hour + ":" + parts.minute + ":" + parts.second + offset;
  }
};
`;
const output = prelude + roots.filter(n => selected.has(n.id.name))
  .map(n => 'export ' + source.slice(n.start, n.end)).join('\n\n') + '\n';
if (roots.filter(n => selected.has(n.id.name)).length !== selected.size) throw Error('Fonction absente');
const target = 'worker/legacy-sheet-values.mjs';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(target, 'utf8') !== output) throw Error('Transposition désynchronisée');
} else fs.writeFileSync(target, output);
