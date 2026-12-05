const test = require('node:test');
const assert = require('node:assert/strict');
const { handleRequest } = require('../worker/index.mjs');

test('health reports the isolated D1 schema without exposing business data', async () => {
  const queries = [];
  const DB = {
    prepare(sql) {
      queries.push(sql);
      return { first: async () => sql.includes('schema_versions')
        ? { version: '0001', applied_at: '2026-12-05T00:00:00.000Z' }
        : { ready: 1 } };
    }
  };
  const response = await handleRequest(new Request('https://dev.example/api/v3/health'), {
    DB, ENVIRONMENT: 'development'
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.environment, 'development');
  assert.equal(body.schema_version, '0001');
  assert.equal(queries.length, 2);
});

test('health fails closed when D1 is missing or not migrated', async () => {
  const noBinding = await handleRequest(new Request('https://dev.example/api/v3/health'), {});
  assert.equal(noBinding.status, 503);
  assert.equal((await noBinding.json()).error, 'd1_binding_missing');

  const brokenBinding = await handleRequest(new Request('https://dev.example/api/v3/health'), {
    DB: { prepare: () => ({ first: async () => { throw new Error('no schema'); } }) }
  });
  assert.equal(brokenBinding.status, 503);
  assert.equal((await brokenBinding.json()).error, 'd1_not_ready');
});

test('business endpoints reject unauthenticated callers', async () => {
  const response = await handleRequest(new Request('https://dev.example/api/v3/bootstrap'), {
    ENVIRONMENT: 'development', AUTH_SECRET: 'test-secret'
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, 'authentication_required');
});

test('business endpoints fail closed until server authentication is configured', async () => {
  const response = await handleRequest(new Request('https://dev.example/api/v3/bootstrap'), {
    ENVIRONMENT: 'development'
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'auth_not_configured');
});

test('CORS only reflects an explicitly configured origin', async () => {
  const accepted = await handleRequest(new Request('https://dev.example/api/v3/health', {
    headers: { Origin: 'https://lugdurum-test.example' }
  }), {
    DB: { prepare: (sql) => ({ first: async () => sql.includes('schema_versions')
      ? { version: '0001' } : { ready: 1 } }) },
    CORS_ORIGINS: 'https://lugdurum-test.example'
  });
  assert.equal(accepted.headers.get('access-control-allow-origin'), 'https://lugdurum-test.example');

  const rejected = await handleRequest(new Request('https://dev.example/api/v3/health', {
    headers: { Origin: 'https://unrelated.example' }
  }), {
    DB: { prepare: () => ({ first: async () => ({ version: '0001' }) }) },
    CORS_ORIGINS: 'https://lugdurum-test.example'
  });
  assert.equal(rejected.status, 403);
  assert.equal((await rejected.json()).error, 'origin_not_allowed');
});
