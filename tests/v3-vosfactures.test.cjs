const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

async function harness() {
  const { handleVosFactures } = await import('../worker/vosfactures/integration.mjs');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE documents(document_id TEXT PRIMARY KEY, commande_id TEXT, statut TEXT, prestataire TEXT,
    prestataire_document_id TEXT, numero_document TEXT, montant_ttc TEXT, email_envoye_at TEXT, updated_at TEXT, _revision INTEGER);
    CREATE TABLE sync_operations(operation_id TEXT PRIMARY KEY,operation_type TEXT,user_id TEXT,payload_json TEXT,
    payload_fingerprint TEXT,status TEXT,result_json TEXT,created_at TEXT,updated_at TEXT);
    INSERT INTO documents VALUES ('D1','ORDER1','brouillon','','','','12.50','','','1');`);
  const statement = (sql, args = []) => ({
    bind(...values) { return statement(sql, values); },
    async first() { return db.prepare(sql).get(...args); },
    async run() { return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; }
  });
  const env = { ENVIRONMENT: 'development', VOSFACTURES_WRITE_ENABLED: 'true', VOSFACTURES_API_TOKEN: 'synthetic',
    LUGDURUM_SELLER_NAME: 'Vendeur test', LUGDURUM_SELLER_SIRET: '123', LUGDURUM_SELLER_STREET: 'Rue test',
    LUGDURUM_SELLER_POST_CODE: '69000', LUGDURUM_SELLER_CITY: 'Lyon', LUGDURUM_SELLER_COUNTRY: 'France',
    DB: { prepare: statement, async batch(stmts) { const result = []; for (const stmt of stmts) result.push(await stmt.run()); return result; } } };
  const invoice = { buyer_name: 'Client test', issue_date: '2026-12-17', positions: [{ name: 'Produit test', quantity: 1, total_price_gross: 12.5 }] };
  const request = (path, method = 'GET', body) => new Request('https://example.test/api/v3/admin/vosfactures' + path,
    { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
  const calls = []; let providerInvoice = null; let timeout = false;
  const fetch = async (url, options) => {
    const path = new URL(url).pathname; calls.push({ path, method: options.method });
    if (path.endsWith('.pdf')) return new Response('%PDF-test', { headers: { 'content-type': 'application/pdf' } });
    if (path.endsWith('/send_by_email.json')) return Response.json({ sent: true });
    if (path === '/invoices.json' && options.method === 'POST') {
      const body = JSON.parse(options.body); providerInvoice = { ...body.invoice, id: 'VF1', full_number: 'F1' };
      if (timeout) throw Error('timeout after acceptance');
      return Response.json(providerInvoice);
    }
    if (path === '/invoices.json') return Response.json(providerInvoice ? [providerInvoice] : []);
    return Response.json(providerInvoice);
  };
  const call = (path, method, body, role = 'admin') => handleVosFactures(request(path, method, body), env, { role, user_id: 'U1' }, fetch);
  return { db, env, invoice, calls, call, setTimeout: () => { timeout = true; } };
}

test('facturation simulée : contrôle des rôles, franchise, références et idempotence', async () => {
  const h = await harness();
  try {
    assert.equal((await h.call('/connection', 'GET', null, 'vendeur')).status, 403);
    assert.equal((await h.call('/connection')).status, 200);
    const payload = { document_id: 'D1', invoice: h.invoice };
    const first = await h.call('/invoices', 'POST', payload);
    assert.equal(first.status, 200);
    assert.equal((await first.json()).invoice.oid, 'ORDER1');
    assert.equal(h.db.prepare('SELECT prestataire_document_id FROM documents').get().prestataire_document_id, 'VF1');
    assert.equal((await (await h.call('/invoices', 'POST', payload)).json()).reused, true);
    assert.equal(h.calls.filter(c => c.method === 'POST' && c.path === '/invoices.json').length, 1);
    assert.equal((await h.call('/invoices/VF1/pdf')).headers.get('content-type'), 'application/pdf');
    assert.equal((await h.call('/invoices/VF1/send', 'POST')).status, 200);
    assert.equal((await h.call('/invoices/VF1/send', 'POST')).status, 200);
    assert.equal(h.calls.filter(c => c.path.endsWith('/send_by_email.json')).length, 1);
    h.env.VOSFACTURES_WRITE_ENABLED = 'false';
    assert.equal((await h.call('/invoices', 'POST', payload)).status, 403);
  } finally { h.db.close(); }
});

test('acceptation suivie d’un timeout : réconciliation sans nouvelle émission', async () => {
  const h = await harness(); h.setTimeout();
  try {
    const payload = { document_id: 'D1', invoice: h.invoice };
    assert.equal((await h.call('/invoices', 'POST', payload)).status, 409);
    assert.equal((await h.call('/invoices', 'POST', payload)).status, 409);
    assert.equal((await h.call('/documents/D1/reconcile', 'POST', { expected_revision: 1 })).status, 200);
    assert.equal(h.calls.filter(c => c.method === 'POST' && c.path === '/invoices.json').length, 1);
  } finally { h.db.close(); }
});

test('une facture au montant ou à la TVA divergents est refusée avant appel fournisseur', async () => {
  const h = await harness();
  try {
    const invalid = { ...h.invoice, positions: [{ name: 'Test', quantity: 1, tax: 20, total_price_gross: 12.5 }] };
    assert.equal((await h.call('/invoices', 'POST', { document_id: 'D1', invoice: invalid })).status, 400);
    const wrong = { ...h.invoice, positions: [{ name: 'Test', quantity: 1, total_price_gross: 11 }] };
    assert.equal((await h.call('/invoices', 'POST', { document_id: 'D1', invoice: wrong })).status, 400);
    assert.equal(h.calls.length, 0);
  } finally { h.db.close(); }
});

test('une facture historique ne peut pas être réémise', async () => {
  const h = await harness();
  try {
    h.db.exec("UPDATE documents SET statut='facturee',numero_document='HIST-1',prestataire='historique'");
    const result = await h.call('/invoices', 'POST', { document_id: 'D1', invoice: h.invoice });
    assert.equal(result.status, 409);
    assert.equal((await result.json()).error, 'document_not_eligible_for_issue');
    assert.equal(h.calls.length, 0);
  } finally { h.db.close(); }
});

test('deux demandes concurrentes réservent une seule émission', async () => {
  const h = await harness();
  try {
    const payload = { document_id: 'D1', invoice: h.invoice };
    const responses = await Promise.all([h.call('/invoices', 'POST', payload), h.call('/invoices', 'POST', payload)]);
    assert.ok(responses.every(r => [200, 409].includes(r.status)));
    assert.equal(h.calls.filter(c => c.method === 'POST' && c.path === '/invoices.json').length, 1);
  } finally { h.db.close(); }
});
