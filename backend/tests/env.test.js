import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, loadConfig } from '../src/config/env.js';

const valid = { NODE_ENV: 'production', PORT: '8080', DATABASE_URL: 'postgresql://u:p@db:5432/cupa', LOG_LEVEL: 'info', CORS_ORIGIN: 'https://app.example.com' };

test('accepts a valid environment', () => {
  const c = loadConfig(valid);
  assert.equal(c.port, 8080);
  assert.equal(c.isProduction, true);
  assert.deepEqual(c.corsOrigins, ['https://app.example.com']);
  assert.ok(Object.isFrozen(c));
});

test('fails clearly when DATABASE_URL is missing', () => {
  assert.throws(() => loadConfig({ ...valid, DATABASE_URL: '' }), (err) => err instanceof ConfigError && /DATABASE_URL is required/.test(err.message));
});

test('rejects invalid values and lists every problem', () => {
  assert.throws(
    () => loadConfig({ ...valid, PORT: 'abc', NODE_ENV: 'staging', LOG_LEVEL: 'loud', DATABASE_URL: 'mysql://x/y' }),
    (err) => err instanceof ConfigError && err.problems.length === 4,
  );
});

test('rejects wildcard CORS', () => {
  assert.throws(() => loadConfig({ ...valid, CORS_ORIGIN: '*' }), /explicit origins/);
});

test('configuration errors never include secret values', () => {
  try {
    loadConfig({ ...valid, DATABASE_URL: 'notaurl-secretvalue' });
    assert.fail('expected error');
  } catch (err) {
    assert.ok(!err.message.includes('secretvalue'));
  }
});

test('workerEnv uses WORKER_DATABASE_URL and never falls back to DATABASE_URL', async () => {
  const { workerEnv, ConfigError: CE } = await import('../src/config/env.js');
  const api = 'postgresql://cupa_api:x@h:5432/d';
  const worker = 'postgresql://cupa_worker:x@h:5432/d';
  assert.equal(workerEnv({ DATABASE_URL: api, WORKER_DATABASE_URL: worker }).DATABASE_URL, worker);
  assert.throws(() => workerEnv({ DATABASE_URL: api }), CE);
});

test('apiEnv uses API_DATABASE_URL and never falls back to DATABASE_URL', async () => {
  const { apiEnv, ConfigError: CE } = await import('../src/config/env.js');
  const owner = 'postgresql://neondb_owner:x@h:5432/d';
  const api = 'postgresql://cupa_api:x@h:5432/d';
  assert.equal(apiEnv({ DATABASE_URL: owner, API_DATABASE_URL: api }).DATABASE_URL, api);
  assert.throws(() => apiEnv({ DATABASE_URL: owner }), CE);
});
