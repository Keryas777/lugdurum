const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseInventory, buildWorkerSchema } = require('../ops/generate-v3-schema.cjs');

const root = path.join(__dirname, '..');
const inventoryText = fs.readFileSync(path.join(root, 'docs/architecture/lugdurum-v3-sheets-inventory.md'), 'utf8');
const wixSource = fs.readFileSync(path.join(root, 'apps-script/15_wix_sales.js'), 'utf8');
const generatedSchema = fs.readFileSync(path.join(root, 'worker/source-schema.generated.mjs'), 'utf8');
const baseMigration = fs.readFileSync(path.join(root, 'db/migrations/0001_v3_schema.sql'), 'utf8');

function sourceHeaders() {
  const block = wixSource.match(/const WIX_SALES_HEADERS_\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(block, 'la source Apps Script définit les colonnes Wix');
  return [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

test('la source Wix est inventoriée sans créer une table brute redondante', () => {
  const tables = parseInventory(inventoryText);
  assert.equal(tables.length, 27);
  assert.equal(tables.specialSources.length, 1);

  const wix = tables.specialSources[0];
  assert.equal(wix.name, 'ventes_site_wix');
  assert.equal(wix.keyField, 'vente_site_id');
  assert.deepEqual(wix.columns.map((column) => column.header), sourceHeaders());
  assert.deepEqual(wix.canonicalTables, ['wix_orders', 'wix_order_lines']);

  const workerSchema = buildWorkerSchema(tables);
  assert.match(workerSchema, /export const SPECIAL_SOURCE_SHEETS/);
  assert.match(workerSchema, /"name": "ventes_site_wix"/);
  assert.match(workerSchema, /"canonicalTables": \[/);
  assert.equal(workerSchema, generatedSchema);
  assert.doesNotMatch(baseMigration, /CREATE TABLE IF NOT EXISTS "ventes_site_wix"/);
  assert.match(baseMigration, /CREATE TABLE IF NOT EXISTS "transactions"/);
});
