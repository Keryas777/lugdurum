const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('apps-script/05_recettes_data.js', 'utf8');
const fixtures = {
  recettes: [{ recette_id: 'R1', nom: 'Orange', actif: 'oui' }, { recette_id: 'R2', actif: 'non' }],
  recettes_ingredients: [{ recette_id: 'R1', ingredient_id: 'I1' }],
  ingredients: [{ ingredient_id: 'I1', nom: 'Orange' }],
  cuvees: [{ cuvee_id: 'C1', statut: 'en_cours', date_debut: '2026-01-03' },
    { cuvee_id: 'C2', statut: 'clôturée', date_debut: '2026-01-02' }],
  cuvees_ingredients_reels: [{ cuvee_id: 'C1', ingredient_id: 'I1' }],
  matieres_premieres: [{ matiere_id: 'M1', stock_actuel: '1,5', seuil_alerte: '2' }],
  matieres_lots: [{ lot_id: 'L1', stock_restant: 0, seuil_min: 1, actif: 'oui' }]
};

for (const [name, rows] of Object.entries(fixtures)) {
  const headers = [...new Set(rows.flatMap(row => Object.keys(row)))];
  fixtures[name] = rows.map(row => Object.fromEntries(headers.map(h => [h, row[h] ?? ''])));
}

test('les vues recettes V3 reproduisent les résultats Apps Script sur des données synthétiques', async () => {
  const { readRecettesData } = await import('../worker/recettes-data.mjs');
  const ctx = vm.createContext({ SpreadsheetApp: { getActiveSpreadsheet: () => ({
    getSheetByName: name => ({ getDataRange: () => ({ getValues: () => {
      const rows = fixtures[name] || [];
      const headers = [...new Set(rows.flatMap(row => Object.keys(row)))];
      return [headers, ...rows.map(row => headers.map(h => row[h] ?? ''))];
    } }) })
  }) } });
  vm.runInContext(source, ctx);
  for (const view of ['dashboard', 'historique', 'production', 'matieres', 'prod', 'history', 'matière', 'inconnu']) {
    const expected = ctx.getRecettesData(view);
    const requested = [];
    const actual = await readRecettesData(view, async name => { requested.push(name); return fixtures[name] || []; });
    const clean = value => JSON.parse(JSON.stringify(value));
    delete expected.generated_at; delete expected.duration_ms;
    delete actual.generated_at; delete actual.duration_ms;
    assert.deepEqual(clean(actual), clean(expected), view);
    assert.equal(new Set(requested).size, requested.length);
  }
});
