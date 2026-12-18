const test = require('node:test');
const assert = require('node:assert/strict');
const { handleSumupCorrelationDiagnostic, diagnoseSumupCorrelation } =
  require('../worker/sumup-diagnostic.mjs');

const input = {
  transaction_code: 'ABCD123456',
  foreign_tx_id: 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000',
  amount: '33,99'
};
const env = {
  SUMUP_API_KEY: 'synthetic-secret-never-return-this',
  SUMUP_MERCHANT_CODE: 'MERCHANT_001'
};
const transaction = {
  transaction_code: 'ABCD123456',
  foreign_transaction_id: input.foreign_tx_id,
  merchant_code: env.SUMUP_MERCHANT_CODE,
  amount: 33.99,
  currency: 'EUR',
  status: 'SUCCESSFUL',
  simple_status: 'PAID_OUT'
};

test('SumUp correlation diagnostic requires an administrator and performs no request when denied', async () => {
  let calls = 0;
  const request = new Request('https://dev.example/api/v3/admin/sumup/correlation-diagnostic', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input)
  });
  const response = await handleSumupCorrelationDiagnostic(request, env, { role: 'vendeur' }, async () => {
    calls += 1;
    throw new Error('must not be called');
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'admin_required');
  assert.equal(calls, 0);
});

test('SumUp correlation diagnostic compares both synthetic identifiers without returning secrets or identifiers', async () => {
  const calls = [];
  const request = new Request('https://dev.example/api/v3/admin/sumup/correlation-diagnostic', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input)
  });
  const response = await handleSumupCorrelationDiagnostic(request, env, { role: 'admin' }, async (url, options) => {
    calls.push({ url: new URL(url), options });
    return new Response(JSON.stringify(transaction), { status: 200 });
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.diagnostic, 'SUMUP_CORRELATION_READ_ONLY');
  assert.equal(body.by_transaction_code.code_matches, true);
  assert.equal(body.by_foreign_transaction_id.foreign_id_matches, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.searchParams.get('transaction_code'), input.transaction_code);
  assert.equal(calls[1].url.searchParams.get('foreign_transaction_id'), input.foreign_tx_id);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.redirect, 'manual');
  assert.equal(calls[0].options.headers.authorization, 'Bearer ' + env.SUMUP_API_KEY);
  const serialized = JSON.stringify(body);
  assert.equal(serialized.includes(env.SUMUP_API_KEY), false);
  assert.equal(serialized.includes(input.foreign_tx_id), false);
  assert.equal(serialized.includes(input.transaction_code), false);
});

test('SumUp diagnostic rejects invalid parameters and missing credentials before making requests', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; throw new Error('must not be called'); };
  assert.deepEqual(await diagnoseSumupCorrelation({ ...input, foreign_tx_id: 'legacy' }, env, fetchImpl),
    { ok: false, error: 'invalid_diagnostic_parameters' });
  assert.deepEqual(await diagnoseSumupCorrelation(input, {}, fetchImpl),
    { ok: false, error: 'sumup_not_configured' });
  assert.equal(calls, 0);
});

test('SumUp diagnostic reports network and response failures without leaking response content', async () => {
  const results = [
    { http_status: 0, found: false, error: 'NETWORK_ERROR' },
    { http_status: 502, found: false }
  ];
  let index = 0;
  const result = await diagnoseSumupCorrelation(input, env, async () => {
    if (index++ === 0) throw new Error('synthetic network failure');
    return new Response('synthetic upstream detail', { status: 502 });
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.by_transaction_code, results[0]);
  assert.deepEqual(result.by_foreign_transaction_id, results[1]);
  assert.equal(JSON.stringify(result).includes('synthetic upstream detail'), false);
});
