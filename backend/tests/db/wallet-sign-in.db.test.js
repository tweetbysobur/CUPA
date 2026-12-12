// Wallet sign-in end to end: the real Express app as cupa_api against a real database with all
// migrations and grants. Solana first, then EVM.
// TEST_DATABASE_URL (cupa_migrate) and TEST_API_DATABASE_URL (cupa_api). Never a shared database.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { ed25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { base58Encode } from '../../src/modules/protection/solana.js';
import { keccak256 } from '../../src/modules/wallets/keccak.js';
import { fakeGoogle } from '../helpers/google-fake.js';
import { memoryLogger, testConfig } from '../helpers/fixtures.js';
import { clearDependents } from './cleanup.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const skip = url && apiUrl ? false : 'TEST_DATABASE_URL and TEST_API_DATABASE_URL not set';
const ORIGIN = 'http://localhost:3001';

let owner;
let api;
let app;
let fg;

const solKey = () => {
  const sk = ed25519.utils.randomSecretKey();
  return { sk, address: base58Encode(ed25519.getPublicKey(sk)) };
};
const solSign = (message, sk) => Buffer.from(ed25519.sign(new TextEncoder().encode(message), sk)).toString('base64');

const EVM_KEY = Buffer.from('4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318', 'hex');
const EVM_ADDRESS = '0x2c7536e3605d9c16a7a3d7b1898e529396a65c23';
function evmSign(message, key = EVM_KEY) {
  const body = Buffer.from(message, 'utf8');
  const h = Buffer.from(keccak256(Buffer.concat([Buffer.from(`\x19Ethereum Signed Message:\n${body.length}`), body])), 'hex');
  const sig = secp256k1.sign(h, key, { prehash: false, format: 'recovered' });
  return `0x${Buffer.from(sig.subarray(1)).toString('hex')}${(sig[0] + 27).toString(16)}`;
}

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
});
beforeEach(async () => {
  if (skip) return;
  await clearDependents(owner);
  for (const t of ['rate_limit_bucket', 'user_session', 'auth_token', 'user_password', 'oauth_identity', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) {
    await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  }
  fg = fakeGoogle();
  const { logger } = memoryLogger();
  const config = testConfig({
    DATABASE_URL: apiUrl, APP_URL: ORIGIN, SESSION_SECRET: 'x'.repeat(40),
    GOOGLE_CLIENT_ID: fg.clientId, GOOGLE_CLIENT_SECRET: 'google-secret', GOOGLE_REDIRECT_URI: `${ORIGIN}/api/v1/auth/google/callback`,
  });
  app = createApp({ config, logger, prisma: api, emailProvider: { configured: false }, googleFetch: fg.fetchImpl });
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect()]));

const post = (agent, path, body, csrf) => {
  const r = agent.post(path).set('Origin', ORIGIN);
  if (csrf) r.set('X-CSRF-Token', csrf);
  return r.send(body);
};

// Signs in with a wallet. sign(message) returns the signature.
async function walletSignIn(agent, ecosystem, address, sign, status = 200) {
  const c = (await post(agent, '/api/v1/auth/wallet/challenge', { ecosystem, address }).expect(201)).body.data;
  return post(agent, '/api/v1/auth/wallet/sign-in', { challengeId: c.challengeId, signature: sign(c.message) }).expect(status);
}

async function linkWallet(agent, csrf, ecosystem, address, sign, status = 200) {
  const c = (await post(agent, '/api/v1/auth/wallet/link/challenge', { ecosystem, address }, csrf).expect(201)).body.data;
  return post(agent, '/api/v1/auth/wallet/link', { challengeId: c.challengeId, signature: sign(c.message) }, csrf).expect(status);
}

async function googleUser(subject = 'g-1', email = 'gina@example.com') {
  const agent = request.agent(app);
  const loc = (await agent.get('/api/v1/auth/google').expect(303)).headers.location;
  const u = new URL(loc);
  fg.state.next = () => fg.sign(fg.claims({ sub: subject, email, name: 'Gina', nonce: u.searchParams.get('nonce') }));
  const done = await agent.get(`/api/v1/auth/google/callback?state=${u.searchParams.get('state')}&code=c`).expect(303);
  assert.equal(done.headers.location, `${ORIGIN}/`);
  const me = (await agent.get('/api/v1/auth/me').expect(200)).body.data;
  return { agent, csrf: me.csrfToken, user: me.user };
}

test('a new Solana wallet signs up with no email, is verified, and the same wallet opens the same account', { skip }, async () => {
  const { sk, address } = solKey();
  const agent = request.agent(app);
  const first = await walletSignIn(agent, 'solana', address, (m) => solSign(m, sk));
  assert.equal(first.body.data.created, true);
  const user = first.body.data.user;
  assert.equal(user.email, null);
  assert.equal(user.verified, true);
  assert.equal(user.emailVerified, false);
  assert.deepEqual(user.wallets.map((w) => [w.ecosystem, w.address]), [['solana', address]]);
  assert.match(user.name, /^Solana wallet \w{4}…\w{4}$/);
  assert.ok(first.headers['set-cookie'].some((c) => c.startsWith('cupa_session=')));

  // Verified accounts can use wallet features.
  await agent.get('/api/v1/wallets').expect(200);

  const again = await walletSignIn(request.agent(app), 'solana', address, (m) => solSign(m, sk));
  assert.equal(again.body.data.created, false);
  assert.equal(again.body.data.user.id, user.id);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM app_user`;
  assert.equal(count, 1, 'one wallet, one account');
  const [{ c }] = await owner.$queryRaw`SELECT count(*)::int AS c FROM audit_log WHERE action = 'auth.registered' AND detail->>'method' = 'wallet_solana'`;
  assert.equal(c, 1);
});

test('an EVM wallet signs in with personal_sign; a signature from another key is refused', { skip }, async () => {
  const ok = await walletSignIn(request.agent(app), 'evm', EVM_ADDRESS.toUpperCase().replace('0X', '0x'), (m) => evmSign(m));
  assert.equal(ok.body.data.user.wallets[0].address.toLowerCase(), EVM_ADDRESS);
  const other = Buffer.from('59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', 'hex');
  const bad = await walletSignIn(request.agent(app), 'evm', EVM_ADDRESS, (m) => evmSign(m, other), 400);
  assert.equal(bad.body.error.details[0].code, 'INVALID_SIGNATURE');
});

test('a challenge is single use, expires, and a forged or wrong-wallet signature creates nothing', { skip }, async () => {
  const { sk, address } = solKey();
  const agent = request.agent(app);
  const c = (await post(agent, '/api/v1/auth/wallet/challenge', { ecosystem: 'solana', address }).expect(201)).body.data;
  assert.match(c.message, /sign in to CUPA with this wallet/);
  assert.match(c.message, /does not send a transaction/);
  const forged = solSign(c.message, ed25519.utils.randomSecretKey());
  await post(agent, '/api/v1/auth/wallet/sign-in', { challengeId: c.challengeId, signature: forged }).expect(400);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM app_user`;
  assert.equal(count, 0);
  await post(agent, '/api/v1/auth/wallet/sign-in', { challengeId: c.challengeId, signature: solSign(c.message, sk) }).expect(200);
  const replay = await post(request.agent(app), '/api/v1/auth/wallet/sign-in', { challengeId: c.challengeId, signature: solSign(c.message, sk) }).expect(409);
  assert.equal(replay.body.error.code, 'CHALLENGE_USED');

  const fresh = request.agent(app);
  const c2 = (await post(fresh, '/api/v1/auth/wallet/challenge', { ecosystem: 'solana', address }).expect(201)).body.data;
  await owner.$executeRaw`UPDATE wallet_sign_in_challenge SET created_at = now() - interval '20 minutes', expires_at = now() - interval '10 minutes' WHERE id = ${c2.challengeId}::uuid`;
  const expired = await post(fresh, '/api/v1/auth/wallet/sign-in', { challengeId: c2.challengeId, signature: solSign(c2.message, sk) }).expect(409);
  assert.equal(expired.body.error.code, 'CHALLENGE_EXPIRED');
});

test('bad input is refused before any row is written', { skip }, async () => {
  const bad = await post(request(app), '/api/v1/auth/wallet/challenge', { ecosystem: 'solana', address: '0xnot' }).expect(400);
  assert.equal(bad.body.error.details[0].code, 'INVALID_SOLANA_ADDRESS');
  await post(request(app), '/api/v1/auth/wallet/challenge', { ecosystem: 'bitcoin', address: 'x' }).expect(400);
  await post(request(app), '/api/v1/auth/wallet/challenge', { ecosystem: 'solana', address: 'x', extra: 1 }).expect(400);
  await post(request(app), '/api/v1/auth/wallet/sign-in', { challengeId: 'nope', signature: 'x' }).expect(400);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM wallet_sign_in_challenge`;
  assert.equal(count, 0);
});

test('Google and wallet accounts stay separate; a Google account links a wallet in Settings', { skip }, async () => {
  const { sk, address } = solKey();
  const g = await googleUser();
  assert.deepEqual(g.user.wallets, []);
  const linked = await linkWallet(g.agent, g.csrf, 'solana', address, (m) => solSign(m, sk));
  assert.deepEqual(linked.body.data.user.wallets.map((w) => w.address), [address]);
  assert.equal(linked.body.data.user.email, 'gina@example.com');

  // The linked wallet now opens the Google account, and never a second one.
  const viaWallet = await walletSignIn(request.agent(app), 'solana', address, (m) => solSign(m, sk));
  assert.equal(viaWallet.body.data.user.id, g.user.id);
  assert.equal(viaWallet.body.data.created, false);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM app_user`;
  assert.equal(count, 1);
});

test('a wallet that signs in to one account cannot be linked to another', { skip }, async () => {
  const { sk, address } = solKey();
  await walletSignIn(request.agent(app), 'solana', address, (m) => solSign(m, sk));
  const g = await googleUser();
  const res = await linkWallet(g.agent, g.csrf, 'solana', address, (m) => solSign(m, sk), 409);
  assert.equal(res.body.error.code, 'WALLET_IN_USE');
  const again = await linkWallet(g.agent, g.csrf, 'evm', EVM_ADDRESS, (m) => evmSign(m));
  assert.equal(again.body.data.user.wallets.length, 1);
  const same = await linkWallet(g.agent, g.csrf, 'evm', EVM_ADDRESS, (m) => evmSign(m), 409);
  assert.equal(same.body.error.code, 'ALREADY_LINKED');
  const second = solKey();
  await linkWallet(g.agent, g.csrf, 'solana', second.address, (m) => solSign(m, second.sk));
  const third = solKey();
  const full = await linkWallet(g.agent, g.csrf, 'solana', third.address, (m) => solSign(m, third.sk), 409);
  assert.equal(full.body.error.code, 'ECOSYSTEM_LINKED');
});

test('linking needs a session and CSRF token, and a challenge from another account is not found', { skip }, async () => {
  const { address } = solKey();
  await post(request(app), '/api/v1/auth/wallet/link/challenge', { ecosystem: 'solana', address }).expect(401);
  const a = await googleUser('g-a', 'a@example.com');
  const b = await googleUser('g-b', 'b@example.com');
  await post(a.agent, '/api/v1/auth/wallet/link/challenge', { ecosystem: 'solana', address }).expect(403);
  const c = (await post(a.agent, '/api/v1/auth/wallet/link/challenge', { ecosystem: 'solana', address }, a.csrf).expect(201)).body.data;
  await post(b.agent, '/api/v1/auth/wallet/link', { challengeId: c.challengeId, signature: 'x' }, b.csrf).expect(404);
  // A link challenge cannot be used to sign in.
  await post(request(app), '/api/v1/auth/wallet/sign-in', { challengeId: c.challengeId, signature: 'x' }).expect(404);
});

test('the last sign-in method cannot be removed; Google can be unlinked once a wallet is linked', { skip }, async () => {
  const { sk, address } = solKey();
  const agent = request.agent(app);
  const csrf = (await walletSignIn(agent, 'solana', address, (m) => solSign(m, sk))).body.data.csrfToken;
  const last = await agent.delete('/api/v1/auth/wallet/link/solana').set('Origin', ORIGIN).set('X-CSRF-Token', csrf).expect(409);
  assert.equal(last.body.error.code, 'LAST_SIGN_IN_METHOD');

  const g = await googleUser();
  const w = solKey();
  await linkWallet(g.agent, g.csrf, 'solana', w.address, (m) => solSign(m, w.sk));
  const unlinked = await g.agent.delete('/api/v1/auth/google/link').set('Origin', ORIGIN).set('X-CSRF-Token', g.csrf).expect(200);
  assert.equal(unlinked.body.data.user.google.linked, false);
  const nowLast = await g.agent.delete('/api/v1/auth/wallet/link/solana').set('Origin', ORIGIN).set('X-CSRF-Token', g.csrf).expect(409);
  assert.equal(nowLast.body.error.code, 'LAST_SIGN_IN_METHOD');
});

test('an unlinked wallet signs up fresh; the database keeps one active owner per wallet', { skip }, async () => {
  const g = await googleUser();
  const w = solKey();
  await linkWallet(g.agent, g.csrf, 'solana', w.address, (m) => solSign(m, w.sk));
  const removed = await g.agent.delete('/api/v1/auth/wallet/link/solana').set('Origin', ORIGIN).set('X-CSRF-Token', g.csrf).expect(200);
  assert.deepEqual(removed.body.data.user.wallets, []);
  const fresh = await walletSignIn(request.agent(app), 'solana', w.address, (m) => solSign(m, w.sk));
  assert.equal(fresh.body.data.created, true);
  assert.notEqual(fresh.body.data.user.id, g.user.id);

  // Constraints hold even for the table owner.
  const [{ id: other }] = await owner.$queryRaw`SELECT id FROM app_user WHERE id <> ${g.user.id}::uuid`;
  await assert.rejects(owner.$executeRaw`INSERT INTO wallet_identity (user_id, ecosystem, address) VALUES (${g.user.id}::uuid, 'solana', ${w.address})`, /already exists/);
  await assert.rejects(owner.$executeRaw`UPDATE wallet_identity SET user_id = ${g.user.id}::uuid WHERE user_id = ${other}::uuid`, /immutable/);
  await assert.rejects(owner.$executeRaw`INSERT INTO wallet_identity (user_id, ecosystem, address) VALUES (${g.user.id}::uuid, 'evm', '0xABC')`, /wallet_identity_address_format/);
});

test('cupa_api cannot rewrite a wallet identity or read a challenge it may not change', { skip }, async () => {
  const { sk, address } = solKey();
  await walletSignIn(request.agent(app), 'solana', address, (m) => solSign(m, sk));
  await assert.rejects(api.$executeRaw`UPDATE wallet_identity SET address = 'x'`, /permission denied/);
  await assert.rejects(api.$executeRaw`UPDATE wallet_sign_in_challenge SET message = 'x'`, /permission denied/);
  await assert.rejects(api.$executeRaw`DELETE FROM wallet_identity`, /permission denied/);
});
