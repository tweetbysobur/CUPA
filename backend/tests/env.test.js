import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, loadConfig } from '../src/config/env.js';

const valid = { NODE_ENV: 'production', PORT: '8080', DATABASE_URL: 'postgresql://u:p@db:5432/cupa', LOG_LEVEL: 'info', CORS_ORIGIN: 'https://app.example.com', APP_URL: 'https://app.example.com', SESSION_SECRET: 's'.repeat(32) };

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

test('production requires APP_URL over https and a SESSION_SECRET of 32+ characters', () => {
  assert.throws(() => loadConfig({ ...valid, APP_URL: '' }), /APP_URL is required in production/);
  assert.throws(() => loadConfig({ ...valid, APP_URL: 'http://app.example.com' }), /must use https/);
  assert.throws(() => loadConfig({ ...valid, SESSION_SECRET: '' }), /SESSION_SECRET is required/);
  assert.throws(() => loadConfig({ ...valid, SESSION_SECRET: 'short' }), /at least 32/);
});

test('Google settings are all-or-none; email provider is none, resend or postmark', () => {
  assert.equal(loadConfig(valid).google, null);
  assert.throws(() => loadConfig({ ...valid, GOOGLE_CLIENT_ID: 'id' }), /must be set together/);
  const c = loadConfig({ ...valid, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'sec', GOOGLE_REDIRECT_URI: 'https://app.example.com/api/v1/auth/google/callback' });
  assert.equal(c.google.clientId, 'id');
  const padded = loadConfig({ ...valid, GOOGLE_CLIENT_ID: ' id\n', GOOGLE_CLIENT_SECRET: 'sec \r\n', GOOGLE_REDIRECT_URI: '\thttps://app.example.com/api/v1/auth/google/callback ' });
  assert.deepEqual({ ...padded.google }, { clientId: 'id', clientSecret: 'sec', redirectUri: 'https://app.example.com/api/v1/auth/google/callback' });
  assert.equal(loadConfig({ ...valid, GOOGLE_CLIENT_ID: '  ', GOOGLE_CLIENT_SECRET: '', GOOGLE_REDIRECT_URI: '' }).google, null);
  assert.equal(c.email.provider, 'none');
  assert.throws(() => loadConfig({ ...valid, EMAIL_PROVIDER: 'smtp' }), /EMAIL_PROVIDER/);
});

test('configuration errors never include the session secret', () => {
  try {
    loadConfig({ ...valid, SESSION_SECRET: 'tooshort-secretvalue', PORT: 'x' });
  } catch (err) {
    assert.ok(!err.message.includes('secretvalue'));
  }
});

test('a Vercel preview without APP_URL uses its branch link', () => {
  const env = { ...valid, APP_URL: '', VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'cupa-git-feature-omnichatdev.vercel.app' };
  assert.equal(loadConfig(env).appUrl, 'https://cupa-git-feature-omnichatdev.vercel.app');
});

test('APP_URL wins over the preview branch link, and production never uses the branch link', () => {
  assert.equal(loadConfig({ ...valid, VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'cupa-git-x-omnichatdev.vercel.app' }).appUrl, 'https://app.example.com');
  assert.throws(() => loadConfig({ ...valid, APP_URL: '', VERCEL_ENV: 'production', VERCEL_BRANCH_URL: 'cupa-git-main-omnichatdev.vercel.app' }), /APP_URL is required in production/);
});

test('a malformed branch link is ignored', () => {
  assert.throws(() => loadConfig({ ...valid, APP_URL: '', VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'evil.com/path?x' }), /APP_URL is required in production/);
});
