const fs = require('node:fs'), acorn = require('acorn');
const source = fs.readFileSync('apps-script/03_get_data.js', 'utf8');
const roots = acorn.parse(source, { ecmaVersion: 'latest', locations: true }).body.filter(n => n.type === 'FunctionDeclaration');
const port = acorn.parse(fs.readFileSync('worker/legacy-sale-reads.mjs', 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
const names = new Set(port.body.map(n => n.declaration?.id?.name).filter(Boolean));
const descriptions = {
  resolveVenteRapideContextGetData_: 'Résout la mission de stock et la journée pour la vente rapide.',
  findStockMissionForStockOrEventIdGetData_: 'Recherche une mission de stock par identifiant de stock puis évènement.',
  isValidPaidTransactionForVenteRapideGetData_: 'Détermine si une transaction est payée et utilisable pour la vente rapide.',
  buildVenteRapideResumeGetData_: 'Calcule le total de vente et la ventilation des paiements mixtes.',
  getStockMissionIdGetData_: 'Extrait l’identifiant d’une mission de stock.',
  getStockMissionEventIdGetData_: 'Extrait l’identifiant de l’évènement lié au stock.',
  getMissionJourneesGetData_: 'Filtre et trie les journées liées au stock.',
  getTransactionAmountGetData_: 'Extrait le montant encaissé avec les anciens champs de secours.',
  isCancelledStatusGetData_: 'Reconnaît les statuts historiques annulés ou refusés.',
  isClosedStatusGetData_: 'Reconnaît les statuts historiques clôturés ou terminés.',
  isHistoricalSourceGetData_: 'Reconnaît la source de saisie historique.',
  isHistoricalDayGetData_: 'Détecte une journée historique par source et identifiants.',
  roundAmountGetData_: 'Arrondit un montant à deux décimales.',
  toNumberGetData_: 'Convertit un nombre français avec valeur de secours.',
  normalizeStatusGetData_: 'Normalise un statut pour comparaison.',
  normalizeKeyGetData_: 'Normalise une clé et ses séparateurs.',
  isValidClotureTransaction_: 'Exclut les transactions annulées, refusées, remboursées ou en attente pour la clôture.',
  hasCompleteClotureTicketDetail_: 'Vérifie les identifiants produit dans les lignes ou la composition du ticket.'
};
const callbacks = {
  resolveVenteRapideContextGetData_: ['Recherche la journée demandée.', 'Nettoie un identifiant candidat.', 'Recherche la journée en cours.', 'Recherche une journée ouverte.'],
  findStockMissionForStockOrEventIdGetData_: ['Recherche par identifiant de stock.', 'Recherche par identifiant d’évènement.'],
  buildVenteRapideResumeGetData_: ['Additionne les montants.', 'Ventile chaque transaction par mode.', 'Détecte une ventilation renseignée.', 'Construit une ventilation pour un mode simple.', 'Additionne les montants par mode.'],
  getMissionJourneesGetData_: ['Exclut les journées historiques.', 'Exclut les journées annulées.', 'Sélectionne les journées liées.', 'Trie les journées par date.'],
  isValidClotureTransaction_: ['Normalise le texte des statuts.', 'Recherche un statut interdit.', 'Recherche un paiement interdit.'],
  hasCompleteClotureTicketDetail_: ['Vérifie les lignes du ticket.', 'Vérifie chaque élément du détail.', 'Vérifie les composants d’un coffret.']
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
      out.push({ line: n.loc.start.line, column: n.loc.start.column + 1, description,
        dependencies: [...deps].join(', ') || 'Aucune dépendance directe du lot',
        destination: 'worker/legacy-sale-reads.mjs: ' + name });
    }
    for (const y of Object.values(n)) if (Array.isArray(y)) y.forEach(visit); else if (y?.type) visit(y);
  }
  visit(root);
}
console.log(JSON.stringify(out));
