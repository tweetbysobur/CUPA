import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { csrfProtection } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestId } from '../src/middleware/request-id.js';
import { parseCookies } from '../src/modules/auth/cookies.js';
import { pkceChallenge, seal, unseal } from '../src/modules/auth/crypto.js';
import { createGoogleClient } from '../src/modules/auth/google.js';
import { hashPassword, verifyPassword } from '../src/modules/auth/passwords.js';
import { fakeGoogle } from './helpers/google-fake.js';
import { memoryLogger, testConfig } from './helpers/fixtures.js';

const googleConfig = (clientId) => testConfig({ GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_REDIRECT_URI: 'http://localhost:3001/api/v1/auth/google/callback' });

test('passwords are Argon2id and verify only the right password', async () => {
  const h = await hashPassword('correct horse battery');
  assert.match(h, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(await verifyPassword(h, 'correct horse battery'), true);
  assert.equal(await verifyPassword(h, 'wrong horse battery'), false);
  assert.equal(await verifyPassword(null, 'anything'), false, 'missing account still takes a hash verification');
});

test('sealed OAuth state cannot be read or altered without the secret', () => {
  const s = seal('k'.repeat(32), 'oauth', { state: 'abc' });
  assert.deepEqual(unseal('k'.repeat(32), 'oauth', s), { state: 'abc' });
  assert.equal(unseal('x'.repeat(32), 'oauth', s), null);
  assert.equal(unseal('k'.repeat(32), 'other', s), null);
  const tampered = Buffer.from(s, 'base64url');
  tampered[tampered.length - 1] ^= 1;
  assert.equal(unseal('k'.repeat(32), 'oauth', tampered.toString('base64url')), null);
  assert.equal(unseal('k'.repeat(32), 'oauth', 'garbage'), null);
});

test('PKCE challenge is the RFC 7636 S256 example', () => {
  assert.equal(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('cookie parsing keeps the first value and ignores malformed ones', () => {
  assert.deepEqual(parseCookies('a=1; b=%ZZ; a=2; c=x%20y'), { a: '1', c: 'x y' });
});

test('Google authorization URL uses code flow with PKCE, state and nonce', () => {
  const g = createGoogleClient({ config: googleConfig('cid') });
  const u = new URL(g.authorizationUrl({ state: 's1', nonce: 'n1', codeVerifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk' }));
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('code_challenge'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  assert.equal(u.searchParams.get('state'), 's1');
  assert.equal(u.searchParams.get('nonce'), 'n1');
  assert.equal(u.searchParams.get('scope'), 'openid email profile');
});

test('a refused code exchange keeps only a safe Google error code', async () => {
  const reply = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const cases = [
    [401, { error: 'invalid_client', error_description: 'The OAuth client was not found.' }, 'invalid_client'],
    [400, { error: 'invalid_grant' }, 'invalid_grant'],
    [400, { error: 'secret=abc123 leaked' }, 'http_400'],
    [500, null, 'http_500'],
  ];
  for (const [status, body, detail] of cases) {
    const g = createGoogleClient({ config: googleConfig('cid'), fetchImpl: reply(status, body) });
    await assert.rejects(g.exchangeCode('code', 'verifier'), (err) => err.reason === 'code_exchange_failed' && err.detail === detail);
  }
});

test('Google ID token validation accepts a valid token and rejects every invalid variant', async () => {
  const fg = fakeGoogle();
  const g = createGoogleClient({ config: googleConfig(fg.clientId), fetchImpl: fg.fetchImpl });
  const ok = await g.verifyIdToken(fg.sign(fg.claims({ nonce: 'n', email: 'Person@Example.com ' })), 'n');
  assert.deepEqual(ok, { subject: '1000001', email: 'person@example.com', name: 'Test Person' });

  const now = Math.floor(Date.now() / 1000);
  const cases = [
    ['invalid_signature', fg.sign(fg.claims({ nonce: 'n' }), { key: fg.otherKey })],
    ['invalid_issuer', fg.sign(fg.claims({ nonce: 'n', iss: 'https://evil.example' }))],
    ['invalid_audience', fg.sign(fg.claims({ nonce: 'n', aud: 'someone-else' }))],
    ['expired', fg.sign(fg.claims({ nonce: 'n', exp: now - 3600 }))],
    ['issued_in_future', fg.sign(fg.claims({ nonce: 'n', iat: now + 3600 }))],
    ['nonce_mismatch', fg.sign(fg.claims({ nonce: 'other' }))],
    ['nonce_mismatch', fg.sign(fg.claims({}))],
    ['email_not_verified', fg.sign(fg.claims({ nonce: 'n', email_verified: false }))],
    ['email_not_verified', fg.sign(fg.claims({ nonce: 'n', email_verified: 'true' }))],
    ['unsupported_algorithm', fg.sign(fg.claims({ nonce: 'n' }), { header: { alg: 'none', kid: 'test-kid' } })],
    ['unknown_signing_key', fg.sign(fg.claims({ nonce: 'n' }), { header: { alg: 'RS256', kid: 'nope' } })],
    ['malformed_token', 'not.a.jwt'],
    ['malformed_token', 'onlyonepart'],
  ];
  for (const [reason, token] of cases) {
    await assert.rejects(g.verifyIdToken(token, 'n'), (e) => e.reason === reason, reason);
  }
  // An unsigned token with a forged payload is rejected even with a valid-looking signature segment.
  const [h, , sig] = fg.sign(fg.claims({ nonce: 'n' })).split('.');
  const forged = `${h}.${Buffer.from(JSON.stringify(fg.claims({ nonce: 'n', sub: 'attacker' }))).toString('base64url')}.${sig}`;
  await assert.rejects(g.verifyIdToken(forged, 'n'), (e) => e.reason === 'invalid_signature');
});

function csrfApp(auth) {
  const { logger } = memoryLogger();
  const app = express();
  app.use(requestId(), (req, res, next) => { req.auth = auth; next(); }, csrfProtection(testConfig()));
  app.all('/x', (req, res) => res.json({ ok: true }));
  app.use(errorHandler(logger, { isProduction: true }));
  return app;
}

test('CSRF: cross-site origins are refused; signed-in requests need the token', async () => {
  const anon = csrfApp(null);
  await request(anon).post('/x').set('Origin', 'https://evil.example').expect(403);
  await request(anon).post('/x').set('Sec-Fetch-Site', 'cross-site').expect(403);
  await request(anon).post('/x').set('Origin', 'http://localhost:3001').expect(200);
  await request(anon).get('/x').set('Origin', 'https://evil.example').expect(200);

  const signedIn = csrfApp({ userId: 'u', csrfToken: 'a'.repeat(64) });
  const res = await request(signedIn).post('/x').set('Origin', 'http://localhost:3001').expect(403);
  assert.equal(res.body.error.code, 'CSRF_REJECTED');
  await request(signedIn).delete('/x').set('X-CSRF-Token', 'b'.repeat(64)).expect(403);
  await request(signedIn).post('/x').set('X-CSRF-Token', 'a'.repeat(64)).expect(200);
});
