const fs = require('node:fs'), acorn = require('acorn');
const source = fs.readFileSync('apps-script/04_home_data.js', 'utf8');
const roots = acorn.parse(source, { ecmaVersion: 'latest', locations: true }).body.filter(n => n.type === 'FunctionDeclaration');
const descriptions = {
  getHomeData_: 'Orchestre le contexte vendeur, le résumé, la progression et les données de l’accueil.',
  isTrueHomeData_: 'Interprète les valeurs booléennes de contexte.',
  isDayAuthorizedHomeData_: 'Vérifie l’affectation du vendeur à une journée, y compris les vendeurs JSON.',
  isOpenDayHomeData_: 'Vérifie qu’une journée n’est ni clôturée ni annulée.',
  buildPersonalWorkContextHomeData_: 'Sélectionne les journées autorisées et construit le contexte de travail personnel.',
  loadHomeTablesHomeData_: 'Charge les six collections nécessaires à l’accueil.',
  readOptionalHomeTableHomeData_: 'Lit une collection facultative et retourne une liste vide en cas d’erreur.',
  buildUpcomingItemsHomeData_: 'Construit et trie les évènements et inscriptions à venir.',
  resolveSelectedItemHomeData_: 'Résout la sélection explicite ou la sélection liée au vendeur.',
  getSelectedContextHomeData_: 'Extrait le type et l’identifiant du contexte sélectionné.',
  buildActiveContextHomeData_: 'Résout évènement, mission de stock, journée, transactions et mouvements actifs.',
  buildResumeHomeData_: 'Calcule les totaux de journée, d’évènement et de mission de stock.',
  buildSelectedSummaryHomeData_: 'Construit le résumé de l’élément sélectionné.',
  buildProgressHomeData_: 'Construit les étapes de progression métier.',
  buildProgressRowHomeData_: 'Construit une étape de progression avec état et libellé.',
  buildUiStateHomeData_: 'Détermine l’état de l’interface d’accueil.',
  buildNextActionHomeData_: 'Détermine la prochaine action proposée par l’accueil.',
  buildHomeWatchItemsHomeData_: 'Construit les messages de diagnostic du contexte actif.',
  getSelectedItemIdHomeData_: 'Extrait l’identifiant historique de l’élément sélectionné.',
  getSelectedItemTypeHomeData_: 'Normalise le type de l’élément sélectionné.',
  inferTypeFromIdHomeData_: 'Déduit le type d’élément à partir du préfixe de son identifiant.',
  getSelectedItemTitleHomeData_: 'Extrait le titre de l’élément sélectionné.',
  getEventIdHomeData_: 'Extrait l’identifiant de l’évènement.',
  getStockMissionIdHomeData_: 'Extrait l’identifiant de mission de stock.',
  getStockMissionEventIdHomeData_: 'Extrait l’identifiant de l’évènement lié au stock.',
  findStockMissionForEventHomeData_: 'Recherche la mission de stock liée aux journées d’un évènement.',
  getMissionJourneesHomeData_: 'Sélectionne et trie les journées liées à une mission de stock.',
  getMovementMissionIdHomeData_: 'Extrait l’identifiant de mission associé à un mouvement.',
  isAcceptedInscriptionHomeData_: 'Détermine si une inscription est acceptée.',
  isCancelledStatusHomeData_: 'Reconnaît les statuts historiques annulés.',
  isClosedStatusHomeData_: 'Reconnaît les statuts historiques clôturés.',
  isHistoricalSourceHomeData_: 'Reconnaît une provenance historique.',
  isHistoricalEventHomeData_: 'Détecte un évènement historique.',
  isHistoricalDayHomeData_: 'Détecte une journée historique.',
  isUpcomingOrCurrentHomeData_: 'Vérifie que la période est en cours ou à venir.',
  isItemRelatedToUserHomeData_: 'Vérifie le lien entre un élément et un vendeur.',
  isStockPreparedHomeData_: 'Détecte une préparation de stock à partir de la mission et des mouvements.',
  isInitialStockMovementHomeData_: 'Reconnaît un mouvement de stock initial.',
  getMovementTypeHomeData_: 'Normalise le type d’un mouvement de stock.',
  getMovementQuantityHomeData_: 'Extrait la quantité d’un mouvement.',
  getTransactionAmountHomeData_: 'Extrait le montant encaissé d’une transaction avec ses replis.',
  getInscriptionStatusLabelHomeData_: 'Traduit le statut d’une inscription pour l’interface.',
  getStockMissionStatusLabelHomeData_: 'Traduit le statut d’une mission de stock.',
  buildMetaHomeData_: 'Construit les métadonnées descriptives d’un élément.',
  buildMissionStockMetaHomeData_: 'Construit les métadonnées d’une mission de stock.',
  buildDayMetaHomeData_: 'Construit les métadonnées d’une journée.',
  getDayTitleHomeData_: 'Construit le titre d’une journée.',
  getDateLabelHomeData_: 'Construit le libellé d’une période.',
  formatDisplayDateHomeData_: 'Formate une date pour l’affichage français.',
  formatShortDateHomeData_: 'Formate le jour et le mois.',
  formatCurrencyHomeData_: 'Formate un montant en euros.',
  roundAmountHomeData_: 'Arrondit un montant à deux décimales.',
  toNumberHomeData_: 'Convertit un nombre français avec valeur de secours.',
  toBooleanHomeData_: 'Interprète un booléen historique avec valeur de secours.',
  normalizeStatusHomeData_: 'Normalise un statut.',
  normalizeKeyHomeData_: 'Normalise une clé en retirant accents et séparateurs.',
  getTodayIsoHomeData_: 'Calcule la date courante dans le fuseau de référence.',
  getTimezoneHomeData_: 'Détermine le fuseau horaire de référence.'
};
const callbacks = {
  getHomeData_: ['Extrait les identifiants des transactions.'],
  isDayAuthorizedHomeData_: ['Recherche un vendeur correspondant.'],
  buildPersonalWorkContextHomeData_: ['Filtre les journées autorisées et ouvertes.', 'Trie par date puis identifiant.', 'Recherche la journée demandée.', 'Sélectionne les journées du jour.', 'Recherche la journée préférée.', 'Sélectionne les journées futures.', 'Regroupe les journées de la première date.', 'Recherche l’évènement lié.', 'Recherche la mission de stock liée.', 'Recherche les journées liées au stock.', 'Sélectionne les transactions de la journée.', 'Sélectionne les mouvements du stock.'],
  buildUpcomingItemsHomeData_: ['Exclut les évènements historiques.', 'Exclut les évènements annulés.', 'Garde les évènements à venir.', 'Construit la projection d’un évènement.', 'Exclut les inscriptions annulées.', 'Exclut les inscriptions acceptées.', 'Garde les inscriptions à venir.', 'Exclut les inscriptions liées à un évènement présent.', 'Construit la projection d’une inscription.', 'Extrait la clé de déduplication.', 'Trie les éléments par vendeur et date.'],
  resolveSelectedItemHomeData_: ['Recherche un élément selon type et identifiant.', 'Recherche un identifiant sans type.', 'Sélectionne un élément lié au vendeur.'],
  buildActiveContextHomeData_: ['Recherche l’évènement sélectionné.', 'Recherche la mission de stock sélectionnée.', 'Recherche son évènement.', 'Recherche l’évènement lié au stock.', 'Recherche la mission liée à la sélection.', 'Filtre les journées ouvertes.', 'Recherche la journée en cours.', 'Recherche la journée à la date cible.', 'Filtre les transactions actives.', 'Filtre les mouvements actifs.'],
  buildResumeHomeData_: ['Additionne les montants des transactions du jour.', 'Sélectionne les journées de l’évènement non annulées.', 'Extrait leurs identifiants.', 'Sélectionne les transactions de l’évènement.', 'Additionne les montants de l’évènement.'],
  findStockMissionForEventHomeData_: ['Exclut les missions annulées.', 'Sélectionne les journées liées à l’évènement.', 'Extrait les identifiants de stock liés.', 'Recherche une mission liée aux journées.', 'Recherche une mission par identifiant.', 'Recherche une mission par évènement.'],
  getMissionJourneesHomeData_: ['Exclut les journées historiques.', 'Exclut les journées annulées.', 'Sélectionne les journées liées à la mission.', 'Trie les journées par date.'],
  isStockPreparedHomeData_: ['Recherche un mouvement initial correspondant.']
};
const destinations = {
  getHomeData_: 'worker/index.mjs: readHomeData et worker/home-data.mjs: buildHomeDataResponse_',
  loadHomeTablesHomeData_: 'worker/index.mjs: readHomeData et readHomeRows',
  readOptionalHomeTableHomeData_: 'worker/index.mjs: readHomeRows'
};
const names = new Set(roots.map(n => n.id.name)), out = [];
for (const root of roots) {
  const name = root.id.name;
  let index = 0;
  function visit(n) {
    if (!n?.type) return;
    if (n === root || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
      const description = n === root ? descriptions[name] : callbacks[name]?.[index++];
      if (!description) throw Error('Description absente ' + name + ' ligne ' + n.loc.start.line);
      const deps = new Set();
      function calls(x) {
        if (!x?.type) return;
        if (x.type === 'CallExpression' && x.callee.type === 'Identifier' && names.has(x.callee.name)) deps.add(x.callee.name);
        for (const y of Object.values(x)) if (Array.isArray(y)) y.forEach(calls); else if (y?.type) calls(y);
      }
      calls(n);
      out.push({ line: n.loc.start.line, column: n.loc.start.column + 1, description,
        dependencies: [...deps].join(', ') || 'Aucune dépendance directe du lot',
        destination: destinations[name] || 'worker/home-data.mjs: ' + name });
    }
    for (const y of Object.values(n)) if (Array.isArray(y)) y.forEach(visit); else if (y?.type) visit(y);
  }
  visit(root);
}
console.log(JSON.stringify(out));
