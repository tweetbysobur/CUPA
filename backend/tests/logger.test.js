import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REDACTED, isSensitiveKey } from '../src/config/logger.js';
import { memoryLogger } from './helpers/fixtures.js';

test('sensitive keys are redacted at any depth', () => {
  const { logger, lines } = memoryLogger();
  logger.info(
    {
      privateKey: 'abc',
      wallet: { seed_phrase: 'word word word', mnemonic: 'x', address: '0xabc' },
      headers: { Authorization: 'Bearer t', cookie: 'c' },
      provider: { apiKey: 'k', 'x-api-key': 'k2' },
      list: [{ password: 'p' }],
      signature: '0xsig',
    },
    'event',
  );
  const line = lines[0];
  assert.equal(line.privateKey, REDACTED);
  assert.equal(line.wallet.seed_phrase, REDACTED);
  assert.equal(line.wallet.mnemonic, REDACTED);
  assert.equal(line.wallet.address, '0xabc');
  assert.equal(line.headers.Authorization, REDACTED);
  assert.equal(line.provider.apiKey, REDACTED);
  assert.equal(line.provider['x-api-key'], REDACTED);
  assert.equal(line.list[0].password, REDACTED);
  assert.equal(line.signature, REDACTED);
});

test('secret-shaped values are redacted under innocent keys and in messages', () => {
  const { logger, lines } = memoryLogger();
  const key = `0x${'a'.repeat(64)}`;
  logger.info({ note: `value ${key}`, url: 'postgresql://user:pw@host/db' }, `connecting to postgresql://user:pw@host/db with ${key}`);
  const text = JSON.stringify(lines[0]);
  assert.ok(!text.includes('a'.repeat(64)));
  assert.ok(!text.includes('user:pw'));
});

test('error objects are serialised with redaction', () => {
  const { logger, lines } = memoryLogger();
  logger.error({ err: new Error('failed for postgresql://u:secret@h/d') }, 'boom');
  assert.ok(!JSON.stringify(lines[0]).includes('secret@'));
});

test('every line has timestamp, level and service', () => {
  const { logger, lines } = memoryLogger();
  logger.child({ module: 'test' }).warn({ errorCategory: 'x' }, 'm');
  assert.ok(lines[0].time);
  assert.equal(lines[0].level, 'warn');
  assert.equal(lines[0].service, 'cupa-backend');
  assert.equal(lines[0].module, 'test');
});

test('key matcher covers common spellings', () => {
  for (const k of ['PRIVATE_KEY', 'recoveryPhrase', 'client_secret', 'refreshToken', 'DATABASE_URL']) assert.ok(isSensitiveKey(k), k);
  for (const k of ['address', 'network', 'status']) assert.ok(!isSensitiveKey(k), k);
});
