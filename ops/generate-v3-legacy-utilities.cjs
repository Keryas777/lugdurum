const fs = require('node:fs'), acorn = require('acorn');
const source = fs.readFileSync('apps-script/09_utils.js', 'utf8');
const ast = acorn.parse(source, { ecmaVersion: 'latest', locations: true });
const pure = acorn.parse(fs.readFileSync('worker/legacy-utils.mjs', 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
const exported = pure.body.find(n => n.type === 'ExportNamedDeclaration').specifiers.map(n => n.exported.name);
const excluded = new Set([...exported, 'withScriptLock', 'withDocumentLock', 'withScriptLock_', 'withDocumentLock_']);
const roots = ast.body.filter(n => n.type === 'FunctionDeclaration' && !excluded.has(n.id.name));
const prelude = `// Généré par ops/generate-v3-legacy-utilities.cjs depuis 09_utils.js.
import { ${exported.join(', ')} } from "./legacy-utils.mjs";
const UTILS_VERSION = "V16_UTILS_SPLIT";
const Session = { getScriptTimeZone: () => "Europe/Paris" };
const Utilities = {
  getUuid: () => crypto.randomUUID(),
  formatDate(date, zone, pattern) {
    if (pattern !== "yyyy-MM-dd") throw new TypeError("unsupported_date_pattern");
    const parts = Object.fromEntries(new Intl.DateTimeFormat("fr-CA", { timeZone: zone,
      year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date).map(p => [p.type, p.value]));
    return parts.year + "-" + parts.month + "-" + parts.day;
  }
};
const ContentService = {
  MimeType: { JSON: "application/json", TEXT: "text/plain", JAVASCRIPT: "application/javascript" },
  createTextOutput(text) {
    return { setMimeType(type) { return new Response(text, { headers: {
      "content-type": type + "; charset=utf-8", "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    } }); } };
  }
};
`;
const output = prelude + roots.map(n => 'export ' + source.slice(n.start, n.end)).join('\n\n') + `
// Adaptation préalable d’une requête HTTP à l’évènement synchrone historique.
export async function legacyEventFromRequest(request, maxBytes = 65536) {
  const parameter = Object.fromEntries(new URL(request.url).searchParams);
  if (request.method === "GET" || request.method === "HEAD") return { parameter };
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new RangeError("request_body_too_large");
  const reader = request.body?.getReader();
  if (!reader) return { parameter };
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new RangeError("request_body_too_large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return { parameter, postData: { contents: new TextDecoder().decode(bytes) } };
}
`;
const target = 'worker/legacy-http-utils.mjs';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(target, 'utf8') !== output) throw Error('Transposition désynchronisée');
} else fs.writeFileSync(target, output);
console.log(roots.length + ' fonctions nommées');
