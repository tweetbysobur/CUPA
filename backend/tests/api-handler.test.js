import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createApiHandler } from '../src/config/api-handler.js';

const valid = { NODE_ENV: 'production', API_DATABASE_URL: 'postgresql://u:p@db:5432/cupa', APP_URL: 'https://app.example.com', SESSION_SECRET: 's'.repeat(32) };

function fakeLogger() {
  const lines = [];
  return { lines, fatal: (obj, msg) => lines.push({ obj, msg }) };
}

async function request(handler, path) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: res.status, headers: res.headers, body: await res.json() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('missing API_DATABASE_URL answers 503 instead of throwing at startup', async () => {
  const logger = fakeLogger();
  const handler = createApiHandler({ env: { ...valid, API_DATABASE_URL: '' }, logger, build: () => assert.fail('build must not run') });
  for (const path of ['/api/health', '/api/health/ready', '/api/wallets']) {
    const res = await request(handler, path);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(res.body, { success: false, error: { code: 'SERVICE_NOT_CONFIGURED', message: 'The service is not configured for this deployment.' } });
  }
  assert.equal(logger.lines.length, 1);
  assert.deepEqual(logger.lines[0].obj.problems, ['API_DATABASE_URL is required for the API on Vercel']);
});

test('invalid configuration is logged by name and never reaches the response', async () => {
  const logger = fakeLogger();
  const handler = createApiHandler({ env: { ...valid, SESSION_SECRET: 'short-secret-value' }, logger, build: () => assert.fail('build must not run') });
  const res = await request(handler, '/api/health');
  assert.equal(res.status, 503);
  assert.ok(!JSON.stringify(res.body).includes('SESSION_SECRET'));
  assert.ok(!JSON.stringify(logger.lines).includes('short-secret-value'));
  assert.ok(logger.lines[0].obj.problems.some((p) => p.includes('SESSION_SECRET')));
});

test('valid configuration builds the real handler with API_DATABASE_URL', () => {
  const real = () => {};
  let seen;
  const handler = createApiHandler({ env: { ...valid, DATABASE_URL: 'postgresql://owner:x@db:5432/cupa' }, logger: fakeLogger(), build: (config) => { seen = config; return real; } });
  assert.equal(handler, real);
  assert.equal(seen.databaseUrl, valid.API_DATABASE_URL);
});

test('errors other than configuration errors still fail the start', () => {
  assert.throws(() => createApiHandler({ env: valid, logger: fakeLogger(), build: () => { throw new TypeError('boom'); } }), TypeError);
});
