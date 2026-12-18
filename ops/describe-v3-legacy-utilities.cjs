const fs = require('node:fs'), acorn = require('acorn');
const source = fs.readFileSync('apps-script/09_utils.js', 'utf8');
const roots = acorn.parse(source, { ecmaVersion: 'latest', locations: true }).body.filter(n => n.type === 'FunctionDeclaration');
const port = acorn.parse(fs.readFileSync('worker/legacy-http-utils.mjs', 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
const names = new Set(port.body.map(n => n.declaration?.id?.name).filter(Boolean));
const descriptions = {
  makeSuccessResponse: 'Construit une réponse positive avec données et métadonnées.',
  makeErrorResponse: 'Construit une réponse d’erreur avec détails et pile historique.',
  outputJson: 'Produit une réponse JSON.',
  outputText: 'Produit une réponse texte.',
  outputJsonp: 'Produit une réponse JSONP après validation du callback.',
  sanitizeJsonpCallback: 'Valide la syntaxe du nom de callback.',
  respondSuccess: 'Construit et sérialise une réponse positive.',
  respondError: 'Construit et sérialise une réponse d’erreur.',
  getRequestParams: 'Copie les paramètres de l’évènement HTTP.',
  getRequestAction: 'Résout l’action des paramètres ou du corps.',
  getRequestCallback: 'Résout le callback JSONP historique.',
  parsePostBody: 'Décode le corps JSON avec valeur de secours.',
  parsePostPayload: 'Décode le corps JSON avec objet vide de secours.',
  getParam: 'Lit un paramètre avec valeur de secours.',
  getParamArray: 'Lit un paramètre sous forme de liste.',
  splitCsv: 'Découpe une liste séparée par des virgules.',
  nowIso: 'Produit un horodatage ISO UTC.',
  todayIso: 'Produit la date courante en Europe/Paris.',
  formatDateIso: 'Formate une date en jour ISO parisien.',
  formatDateTimeIso: 'Formate un horodatage ISO UTC.',
  toDate: 'Convertit une valeur en date avec traitement des jours ISO.',
  addDays: 'Ajoute des jours calendaires à une date.',
  getDateRangeIso: 'Construit une plage de jours inclusive et bornée.',
  isIsoDate: 'Vérifie la forme textuelle d’une date ISO.',
  generateId: 'Génère un identifiant à partir de segments et d’un UUID.',
  generateTimestampId: 'Génère un identifiant à partir de segments et de l’heure.',
  logInfo: 'Journalise un message et ses données sérialisées.',
  logError: 'Journalise une erreur avec sa pile si disponible.',
  buildDebugInfo: 'Construit les informations de diagnostic et versions disponibles.',
  ok_: 'Alias de réponse positive.', error_: 'Alias de réponse d’erreur.',
  json_: 'Alias de sortie JSON.', jsonp_: 'Alias de sortie JSONP.',
  successResponse_: 'Alias de construction de réponse positive.', errorResponse_: 'Alias de construction de réponse d’erreur.',
  nowIso_: 'Alias d’horodatage ISO.', todayIso_: 'Alias de date courante.',
  formatDateIso_: 'Alias de formatage de date.', formatDateTimeIso_: 'Alias de formatage d’horodatage.',
  generateId_: 'Alias de génération d’identifiant.'
};
const callbacks = {
  makeSuccessResponse: 'Ajoute une métadonnée à la réponse.',
  makeErrorResponse: 'Ajoute un détail à la réponse d’erreur.',
  getRequestParams: 'Copie une propriété des paramètres.',
  splitCsv: 'Nettoie un élément de la liste.',
  generateId: 'Normalise un segment d’identifiant.',
  generateTimestampId: 'Normalise un segment d’identifiant horodaté.',
  buildDebugInfo: 'Ajoute une propriété au diagnostic.'
};
const out = [];
for (const root of roots) {
  const name = root.id.name;
  if (!names.has(name)) continue;
  function visit(n) {
    if (!n?.type) return;
    if (n === root || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
      const description = n === root ? descriptions[name] : callbacks[name];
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
        destination: 'worker/legacy-http-utils.mjs: ' + name });
    }
    for (const y of Object.values(n)) if (Array.isArray(y)) y.forEach(visit); else if (y?.type) visit(y);
  }
  visit(root);
}
console.log(JSON.stringify(out));
