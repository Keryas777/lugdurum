const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { IDBFactory } = require('fake-indexeddb');
const { create } = require('../docs/lugdurum-reference-sync-v3.js');
const storageApi = require('../docs/lugdurum-storage-v3.js');

async function database() {
  const { SOURCE_TABLES } = await import('../worker/source-schema.generated.mjs');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE change_log(cursor INTEGER PRIMARY KEY, entity_type TEXT, record_id TEXT, change_type TEXT)');
  for (const name of ['catalogue', 'offres_vente', 'clients']) {
    const cols = SOURCE_TABLES[name].columns.map(c => '"' + c + '" TEXT');
    db.exec('CREATE TABLE "' + name + '" (' + cols.join(',') + ', _source_row_number INTEGER, _revision INTEGER)');
  }
  db.exec("INSERT INTO catalogue(sku_id,parfum_nom,_revision) VALUES ('SKU1','Orange',2);" +
    "INSERT INTO clients(client_id,nom_commercial,_revision) VALUES ('C1','Client',3);" +
    "INSERT INTO change_log VALUES (1,'catalogue','SKU1','admin_update'),(2,'clients','C1','admin_update'),(3,'catalogue','SKU1','sale');");
  return { db, env: { DB: { prepare(sql) { let args; return {
    bind(...values) { args = values; return this; },
    async all() { return { results: db.prepare(sql).all(...args) }; }
  }; } } } };
}

test('flux administratif limité au rôle et aux changements autorisés', async () => {
  const { readReferenceChanges } = await import('../worker/reference-changes.mjs');
  const { db, env } = await database();
  try {
    const url = new URL('https://example.test/api/v3/reference-changes');
    const seller = await (await readReferenceChanges(url, env, { role: 'vendeur' })).json();
    assert.deepEqual(Object.keys(seller.records), ['catalogue']);
    assert.equal(seller.records.catalogue[0]._server_revision, 2);
    assert.equal(seller.next_cursor, 1);
    const admin = await (await readReferenceChanges(url, env, { role: 'admin' })).json();
    assert.deepEqual(Object.keys(admin.records), ['catalogue', 'clients']);
    assert.equal((await readReferenceChanges(url, env, { role: 'unknown' })).status, 403);
    url.searchParams.set('cursor', '-1');
    assert.equal((await readReferenceChanges(url, env, { role: 'admin' })).status, 400);
    db.exec("DELETE FROM catalogue WHERE sku_id='SKU1'");
    url.searchParams.delete('cursor');
    assert.equal((await readReferenceChanges(url, env, { role: 'admin' })).status, 503);
  } finally { db.close(); }
});

test('la synchronisation conserve les opérations locales et avance le curseur après écriture', async () => {
  const storage = storageApi.create({ indexedDB: new IDBFactory(), name: 'reference-test' });
  await storage.putEntities({ catalogue: [{ sku_id: 'SKU1', parfum_nom: 'Local', _server_revision: 1 }] }, { syncState: 'pending' });
  const session = { user: { user_id: 'U1', role: 'vendeur' } };
  const syncer = create({ storage, getSession: () => session, getAccessToken: () => 'synthetic',
    baseUrl: 'https://example.test', fetch: async () => ({ ok: true, json: async () => ({
      ok: true, records: { catalogue: [{ sku_id: 'SKU1', parfum_nom: 'Distant', _server_revision: 2 },
        { sku_id: 'SKU2', parfum_nom: 'Citron', _server_revision: 1 }] }, next_cursor: 4, has_more: false
    }) }) });
  assert.equal((await syncer.sync()).written, 1);
  assert.equal((await storage.get('catalogue', 'SKU1')).parfum_nom, 'Local');
  assert.equal((await storage.get('catalogue', 'SKU2')).parfum_nom, 'Citron');
  assert.equal(await storage.get('sync_meta', 'admin-reference-cursor:U1:vendeur'), undefined);
  await storage.putEntities({ catalogue: [{ sku_id: 'SKU1', parfum_nom: 'Résolu', _server_revision: 1 }] }, { syncState: 'synced' });
  assert.equal((await syncer.sync()).ok, true);
  assert.equal((await storage.get('sync_meta', 'admin-reference-cursor:U1:vendeur')).value, 4);
  assert.equal((await storage.get('catalogue', 'SKU1')).parfum_nom, 'Distant');
  await storage.putEntities({ catalogue: [{ sku_id: 'SKU2', parfum_nom: 'Ancien', _server_revision: 0 }] },
    { preservePending: true, newerRevisionOnly: true });
  assert.equal((await storage.get('catalogue', 'SKU2')).parfum_nom, 'Citron');
  await storage.close();
});

test('une erreur locale ou une session changée ne valide pas le curseur', async () => {
  let saved = false;
  const syncer = create({
    storage: { get: async () => null, putEntities: async () => { throw Error('quota'); }, putMeta: async () => { saved = true; } },
    getSession: () => ({ user: { user_id: 'U', role: 'admin' } }), getAccessToken: () => 'synthetic',
    baseUrl: 'https://example.test', fetch: async () => ({ ok: true, json: async () => ({
      ok: true, records: { catalogue: [{ sku_id: 'S', _server_revision: 1 }] }, next_cursor: 1
    }) })
  });
  await assert.rejects(syncer.sync(), /quota/);
  assert.equal(saved, false);
});
