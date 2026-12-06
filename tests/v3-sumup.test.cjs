const test = require('node:test');
const assert = require('node:assert/strict');
const { verifySumupTransaction } = require('../worker/sumup.mjs');

const attempt = {
  foreign_tx_id: 'LUG_1764928800000_123E4567-E89B-12D3-A456-426614174000',
  amount_cents: 1899,
  currency: 'EUR'
};
const env = { SUMUP_API_KEY: 'synthetic-key', SUMUP_MERCHANT_CODE: 'TESTMERCHANT' };

function response(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status });
}

function successful(overrides = {}) {
  return {
    foreign_transaction_id: attempt.foreign_tx_id,
    merchant_code: 'TESTMERCHANT', amount: 18.99, currency: 'EUR', status: 'SUCCESSFUL',
    transaction_code: 'TST123ABC', ...overrides
  };
}

test('SumUp verifier sends only a server-side bearer request using the external reference', async () => {
  let captured;
  const result = await verifySumupTransaction(attempt, env, async (url, init) => {
    captured = { url: new URL(url), init };
    return response(successful());
  });

  assert.equal(result.verified, true);
  assert.equal(result.status, 'SUCCESSFUL');
  assert.equal(result.transaction_code, 'TST123ABC');
  assert.equal(captured.url.origin, 'https://api.sumup.com');
  assert.equal(captured.url.pathname, '/v2.1/merchants/TESTMERCHANT/transactions');
  assert.equal(captured.url.searchParams.get('foreign_transaction_id'), attempt.foreign_tx_id);
  assert.equal(captured.init.headers.authorization, 'Bearer synthetic-key');
  assert.equal(captured.init.method, 'GET');
});

test('SumUp verifier fails closed on identity, amount, merchant, currency and reversal mismatches', async () => {
  for (const transaction of [
    successful({ foreign_transaction_id: 'OTHER_REFERENCE' }),
    successful({ amount: 19 }),
    successful({ merchant_code: 'OTHER_MERCHANT' }),
    successful({ currency: 'USD' }),
    successful({ status: 'REFUNDED' }),
    successful({ status: 'SUCCESSFUL', refunded_amount: 0.01 }),
    successful({ status: 'SUCCESSFUL', events: [{ type: 'REFUND' }] }),
    successful({ status: 'FAILED' })
  ]) {
    const result = await verifySumupTransaction(attempt, env, async () => response(transaction));
    assert.equal(result.verified, false);
  }
});

test('SumUp verifier does not authorize requests without server credentials and handles retryable failures', async () => {
  let calls = 0;
  const unconfigured = await verifySumupTransaction(attempt, {}, async () => { calls++; return response(successful()); });
  assert.deepEqual(unconfigured, { verified: false, status: 'NOT_CONFIGURED' });
  assert.equal(calls, 0);

  assert.equal((await verifySumupTransaction(attempt, env, async () => response({}, 404))).status, 'NOT_FOUND');
  assert.equal((await verifySumupTransaction(attempt, env, async () => response({}, 401))).status, 'NOT_AUTHORIZED');
  assert.deepEqual(await verifySumupTransaction(attempt, env, async () => { throw new Error('offline'); }), {
    verified: false, status: 'UNAVAILABLE', retryable: true
  });
});
