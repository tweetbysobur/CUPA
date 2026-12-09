import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config/env.js';
import { startupDiagnostics } from '../src/config/diagnostics.js';

const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db', NODE_ENV: 'test' };
const diag = (extra, role = 'worker') => { const env = { ...base, ...extra }; return startupDiagnostics(loadConfig(env), env, { role }); };
const find = (items, name) => items.find((i) => i.component === name);

test('investigator: nothing set is disabled and lists what to set', () => {
  const i = find(diag({}), 'investigator');
  assert.equal(i.status, 'disabled');
  assert.deepEqual(i.missing, ['INVESTIGATOR_MODEL_PROVIDER', 'INVESTIGATOR_MODEL', 'INVESTIGATOR_API_KEY']);
});

test('investigator: a partial set names the missing variables and is misconfigured', () => {
  const i = find(diag({ INVESTIGATOR_MODEL_PROVIDER: 'openai-compatible', INVESTIGATOR_MODEL: 'm' }), 'investigator');
  assert.equal(i.status, 'misconfigured');
  assert.deepEqual(i.missing.sort(), ['INVESTIGATOR_API_KEY', 'INVESTIGATOR_BASE_URL']);
});

test('investigator: an http base URL is reported invalid instead of silently dropped', () => {
  const i = find(diag({ INVESTIGATOR_MODEL_PROVIDER: 'openai-compatible', INVESTIGATOR_MODEL: 'm', INVESTIGATOR_API_KEY: 'k', INVESTIGATOR_BASE_URL: 'http://api.example.com/v1' }), 'investigator');
  assert.equal(i.status, 'misconfigured');
  assert.ok(i.invalid.some((x) => x.startsWith('INVESTIGATOR_BASE_URL')));
});

test('investigator: complete configuration is ready, shows host and model, never the key', () => {
  const secret = 'sk-very-secret-value';
  const items = diag({ INVESTIGATOR_MODEL_PROVIDER: 'openai-compatible', INVESTIGATOR_MODEL: 'deepseek/deepseek-v4.1-flash-1017', INVESTIGATOR_API_KEY: secret, INVESTIGATOR_BASE_URL: 'https://api.fortytwo.network/v1' });
  const i = find(items, 'investigator');
  assert.equal(i.status, 'ready');
  assert.equal(i.host, 'api.fortytwo.network');
  assert.deepEqual(i.warnings, []);
  assert.ok(!JSON.stringify(items).includes(secret));
  assert.ok(!JSON.stringify(items).includes('/v1'), 'no full URL');
});

test('investigator: a free model id is flagged', () => {
  const i = find(diag({ INVESTIGATOR_MODEL_PROVIDER: 'openai-compatible', INVESTIGATOR_MODEL: 'deepseek/x:free', INVESTIGATOR_API_KEY: 'k', INVESTIGATOR_BASE_URL: 'https://a.example/v1' }), 'investigator');
  assert.equal(i.status, 'ready');
  assert.equal(i.warnings.length, 1);
});

test('the API does not report the investigator', () => {
  assert.equal(find(diag({}, 'api'), 'investigator'), undefined);
});

test('telegram: a malformed token is reported, a valid set is ready, none is disabled', () => {
  assert.equal(find(diag({}), 'telegram').status, 'disabled');
  const bad = find(diag({ TELEGRAM_BOT_TOKEN: 'nope' }), 'telegram');
  assert.equal(bad.status, 'misconfigured');
  assert.ok(bad.invalid[0].startsWith('TELEGRAM_BOT_TOKEN'));
  const ok = find(diag({ TELEGRAM_BOT_TOKEN: '123456:' + 'a'.repeat(35) }), 'telegram');
  assert.equal(ok.status, 'ready');
});

test('providers: missing keys are named, nothing leaks', () => {
  const items = diag({});
  assert.deepEqual(find(items, 'coingecko').missing, ['COINGECKO_API_KEY']);
  const withKeys = diag({ COINGECKO_API_KEY: 'abc123secret', ALCHEMY_API_KEY: 'alchsecret' });
  assert.equal(find(withKeys, 'coingecko').status, 'ready');
  assert.ok(!JSON.stringify(withKeys).includes('abc123secret'));
});
