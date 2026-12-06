// A stand-in for Google's token and JWKS endpoints, for tests only. It signs ID
// tokens with a locally generated RSA key, so token validation runs for real
// against signatures this test controls. It never contacts Google.
import { createSign, generateKeyPairSync } from 'node:crypto';
import { GOOGLE } from '../../src/modules/auth/google.js';

export function fakeGoogle({ clientId = 'test-client-id' } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = 'test-kid';
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

  function sign(claims, { key = privateKey, header = { alg: 'RS256', kid, typ: 'JWT' } } = {}) {
    const input = `${b64(header)}.${b64(claims)}`;
    return `${input}.${createSign('RSA-SHA256').update(input).sign(key).toString('base64url')}`;
  }

  const now = () => Math.floor(Date.now() / 1000);
  const claims = (overrides = {}) => ({
    iss: 'https://accounts.google.com', aud: clientId, sub: '1000001', email: 'person@example.com', email_verified: true,
    name: 'Test Person', iat: now(), exp: now() + 600, ...overrides,
  });

  // next: what the token endpoint returns for the next code exchange.
  const state = { next: null, lastTokenRequest: null };
  async function fetchImpl(url, init = {}) {
    if (url === GOOGLE.jwks) return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { 'cache-control': 'max-age=3600' } });
    if (url === GOOGLE.token) {
      state.lastTokenRequest = Object.fromEntries(new URLSearchParams(init.body));
      const idToken = typeof state.next === 'function' ? state.next(state.lastTokenRequest) : state.next;
      return idToken ? new Response(JSON.stringify({ id_token: idToken, access_token: 'unused' }), { status: 200 }) : new Response('{"error":"invalid_grant"}', { status: 400 });
    }
    throw new Error(`unexpected fetch ${url}`);
  }
  return { clientId, sign, claims, fetchImpl, state, otherKey: other.privateKey };
}
