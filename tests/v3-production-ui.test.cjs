const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const math = require('../docs/production-v3.js');

const root = path.resolve(__dirname, '..');

test('production V3 controller parses and keeps its public preview guard', () => {
  const source = fs.readFileSync(path.join(root, 'docs/production-v3.js'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(source));
  assert.match(source, /\["localhost", "127\.0\.0\.1"\]/);
  assert.match(source, /config\.modules\?\.production === "v3"/);
});

test('recipe costs scale per litre and ignore mismatched units', () => {
  const result = math.recipeCost([
    { ingredient_id: 'A', quantite_par_litre_rhum: 12, unite: 'g' },
    { ingredient_id: 'B', quantite_par_litre_rhum: 3, unite: 'ml' }
  ], new Map([
    ['A', { cout_unitaire_estime: 0.02, unite_defaut: 'g' }],
    ['B', { cout_unitaire_estime: 0.5, unite_defaut: 'L' }]
  ]), 10);
  assert.equal(result.total, 2.4);
  assert.equal(result.unknown, 1);
  assert.equal(result.details[0].quantity, 120);
  assert.equal(math.round6(10 / 3), 3.333333);
});

test('mixed bottle counts require explicit values and preserve both formats', () => {
  assert.deepEqual(math.bottleCounts('mixte', 8, 11), { bottles50: 8, bottles20: 11, total: 19 });
  assert.throws(() => math.bottleCounts('mixte', 0, 0), /au moins une bouteille/);
  assert.deepEqual(math.bottleCounts('50', 9, 99), { bottles50: 9, bottles20: 0, total: 9 });
  assert.deepEqual(math.bottleCounts('20', 99, 7), { bottles50: 0, bottles20: 7, total: 7 });
});

test('production bundle cap rejects too many atomic rows', () => {
  assert.equal(math.assertBundleRows([{ table: 'recettes', row: {} }]), 1);
  assert.throws(() => math.assertBundleRows(Array.from({ length: 41 }, () => ({}))), /entre 1 et 40/);
});

test('cuvée confirmée produit un archivage versionné sans lignes de consommation', () => {
  const archived = math.buildCuveeArchiveUpdate({
    cuvee_id: 'TEST_CUVEE_001',
    statut: 'brouillon',
    cout_total: 12.5,
    _server_revision: 4,
    _v3_sync_state: 'confirmed'
  }, '2026-12-09T12:00:00.000Z');
  assert.deepEqual(archived, {
    table: 'cuvees',
    row: {
      cuvee_id: 'TEST_CUVEE_001',
      statut: 'archivee',
      cout_total: 12.5,
      closed_at: '2026-12-09T12:00:00.000Z',
      updated_at: '2026-12-09T12:00:00.000Z'
    },
    expected_revision: 4
  });
});

test('lot matière épuisé confirmé produit un archivage versionné sans modifier le mouvement', () => {
  const exhaustedLot = {
    lot_id: 'TEST_LOT_ARCHIVE_001',
    matiere_id: 'TEST_MAT_ARCHIVE_001',
    quantite_initiale: '10',
    quantite_restante: '0',
    statut: 'epuise',
    cout_unitaire: '10',
    _server_revision: 2,
    _v3_sync_state: 'confirmed'
  };
  const archived = math.buildMaterialLotArchiveUpdate(exhaustedLot, '2026-12-09T12:00:00.000Z');
  assert.deepEqual(archived, {
    table: 'matieres_lots',
    row: {
      lot_id: 'TEST_LOT_ARCHIVE_001',
      matiere_id: 'TEST_MAT_ARCHIVE_001',
      quantite_initiale: '10',
      quantite_restante: '0',
      statut: 'archivee',
      cout_unitaire: '10',
      updated_at: '2026-12-09T12:00:00.000Z'
    },
    expected_revision: 2
  });
  assert.throws(() => math.buildMaterialLotArchiveUpdate({ ...exhaustedLot, quantite_restante: '0.5' }, '2026-12-09T12:00:00.000Z'), /Seul un lot épuisé/);
  assert.throws(() => math.buildMaterialLotArchiveUpdate({ ...exhaustedLot, statut: 'archivee' }, '2026-12-09T12:00:00.000Z'), /déjà archivé/);
  assert.throws(() => math.buildMaterialLotArchiveUpdate({ ...exhaustedLot, _server_revision: 0 }, '2026-12-09T12:00:00.000Z'), /confirmé dans D1/);
  assert.throws(() => math.buildMaterialLotArchiveUpdate({ ...exhaustedLot, _v3_sync_state: 'pending' }, '2026-12-09T12:00:00.000Z'), /confirmé dans D1/);
  assert.throws(() => math.buildMaterialLotArchiveUpdate({ ...exhaustedLot, lot_id: '' }, '2026-12-09T12:00:00.000Z'), /Identifiant du lot/);
  assert.throws(() => math.buildMaterialLotArchiveUpdate(exhaustedLot, 'invalid'), /Date d’archivage invalide/);
});

test('cuvée locale, révision absente, date invalide et cuvée déjà archivée sont refusées', () => {
  assert.throws(() => math.buildCuveeArchiveUpdate({ cuvee_id: 'LOCAL', _server_revision: 0 }, '2026-12-09T12:00:00.000Z'), /confirmée dans D1/);
  assert.throws(() => math.buildCuveeArchiveUpdate({ cuvee_id: 'MISSING_REVISION' }, '2026-12-09T12:00:00.000Z'), /confirmée dans D1/);
  assert.throws(() => math.buildCuveeArchiveUpdate({ cuvee_id: 'PENDING', _server_revision: 3, _v3_sync_state: 'pending' }, '2026-12-09T12:00:00.000Z'), /confirmée dans D1/);
  assert.throws(() => math.buildCuveeArchiveUpdate({ cuvee_id: 'ARCHIVED', statut: 'archivee', _server_revision: 3 }, '2026-12-09T12:00:00.000Z'), /déjà archivée/);
  assert.throws(() => math.buildCuveeArchiveUpdate({ cuvee_id: 'INVALID_DATE', _server_revision: 3 }, 'not-a-date'), /Date d’archivage invalide/);
});

test('production V3 shell assets are precached and matched by the shared offline worker', () => {
  const sw = fs.readFileSync(path.join(root, 'docs', 'sw.js'), 'utf8');
  for (const asset of ['production-dashboard-v3.html', 'recipes-v3.html', 'cuvees-v3.html', 'materials-v3.html', 'production-v3.js', 'production-v3.css']) {
    assert.ok(sw.includes('"' + asset + '"'), 'service worker must cache ' + asset);
  }
  assert.match(sw, /V3_PRODUCTION_CACHE_NAME/);
  assert.match(sw, /V3_PRODUCTION_SHELL_PATHS/);
});

test('the event offline E2E tracks the production cache version defined by the service worker', () => {
  const sw = fs.readFileSync(path.join(root, 'docs', 'sw.js'), 'utf8');
  const e2e = fs.readFileSync(path.join(root, 'tests', 'e2e', 'v3-event-offline-shell.spec.cjs'), 'utf8');
  const productionCacheName = sw.match(/const V3_PRODUCTION_CACHE_NAME = "([^"]+)";/)?.[1];
  assert.ok(productionCacheName, 'le service worker doit nommer son cache production');
  assert.equal(e2e.split(productionCacheName).length - 1, 2,
    'le test doit contrôler le cache production actuel au premier chargement et après reload');
});

test('materials UI queues archive locally and renders the lot archive action', () => {
  const source = fs.readFileSync(path.join(root, 'docs', 'production-v3.js'), 'utf8');
  assert.match(source, /data-material-lot-archive/);
  assert.match(source, /buildMaterialLotArchiveUpdate\(lot, nowIso\(\)\)/);
  assert.match(source, /saveLocalBundle\("materials", \[update\]\)/);
});

test('every V3 preview page has the same isolated API origin and backend guard', () => {
  const pages = [
    'production-dashboard-v3.html', 'recipes-v3.html', 'materials-v3.html', 'cuvees-v3.html'
  ];
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, 'docs', page), 'utf8');
    assert.match(html, /lugdurum-api-v3-dev\.lugdurum-v3-test\.workers\.dev/);
    assert.match(html, /modules: \{ production: 'v3' \}/);
    assert.match(html, /\?backend=v3/);
    assert.match(html, /id="v3AuthPanel"/);
    assert.doesNotMatch(html, /<form[^>]*>(?:(?!<\/form>)[\s\S])*<form[^>]*>/);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(ids).size, ids.length, page + " doit avoir des id uniques");
  }
});

test('le lot d’archivage invalide le shell hors ligne et les assets de production', () => {
  const sw = fs.readFileSync(path.join(root, 'docs', 'sw.js'), 'utf8');
  assert.match(sw, /V3_PRODUCTION_CACHE_NAME = "lugdurum-cache-v3-production-v4"/);
  for (const page of ['production-dashboard-v3.html', 'recipes-v3.html', 'cuvees-v3.html', 'materials-v3.html']) {
    const html = fs.readFileSync(path.join(root, 'docs', page), 'utf8');
    assert.match(html, /production-v3\.js\?v=3/);
    assert.match(html, /production-v3\.css\?v=2/);
    assert.match(html, /sw\.js\?v=v24-v3-preprod-gates-production/);
  }
});
