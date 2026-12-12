// End-to-end authentication tests: the real Express app, running as cupa_api
// against a real PostgreSQL database with all migrations and grants applied.
// Email delivery uses a capturing provider (no email provider exists, D-7) and
// Google's endpoints are replaced by tests/helpers/google-fake.js.
// TEST_DATABASE_URL: owner (cupa_migrate), used for cleanup and to age records.
// TEST_API_DATABASE_URL: cupa_api. Never point either at a shared database.
import assert from 'node:assert/strict';
import { clearDependents } from './cleanup.js';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { fakeGoogle } from '../helpers/google-fake.js';
import { memoryLogger, testConfig } from '../helpers/fixtures.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const skip = url && apiUrl ? false : 'TEST_DATABASE_URL and TEST_API_DATABASE_URL not set';
const ORIGIN = 'http://localhost:3001';
const PASSWORD = 'a long enough password';
const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';

let owner;
let api;
let app;
let mail;
let fg;
let logLines;

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
});
beforeEach(async () => {
  if (skip) return;
  await clearDependents(owner);
  for (const t of ['rate_limit_bucket', 'user_session', 'auth_token', 'user_password', 'oauth_identity', 'monitoring_event', 'monitoring_run', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) {
    await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  }
  mail = { configured: true, sent: [], async send(m) { this.sent.push(m); } };
  fg = fakeGoogle();
  const { logger, lines } = memoryLogger();
  logLines = lines;
  const config = testConfig({
    DATABASE_URL: apiUrl, APP_URL: ORIGIN, SESSION_SECRET: 'x'.repeat(40),
    GOOGLE_CLIENT_ID: fg.clientId, GOOGLE_CLIENT_SECRET: 'google-secret', GOOGLE_REDIRECT_URI: `${ORIGIN}/api/v1/auth/google/callback`,
  });
  app = createApp({ config, logger, prisma: api, emailProvider: mail, googleFetch: fg.fetchImpl });
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect()]));

const tokenFrom = (m) => /#token=([A-Za-z0-9_-]{43})/.exec(m.text)?.[1];
const post = (agent, path, body, csrf) => {
  const r = agent.post(path).set('Origin', ORIGIN);
  if (csrf) r.set('X-CSRF-Token', csrf);
  return r.send(body);
};

async function verifiedUser(email = 'alice@example.com', name = 'Alice') {
  const agent = request.agent(app);
  await post(agent, '/api/v1/auth/register', { name, email, password: PASSWORD }).expect(202);
  await post(agent, '/api/v1/auth/verify-email', { token: tokenFrom(mail.sent.at(-1)) }).expect(200);
  const res = await post(agent, '/api/v1/auth/login', { email, password: PASSWORD }).expect(200);
  return { agent, csrf: res.body.data.csrfToken, user: res.body.data.user, cookie: res.headers['set-cookie'].find((c) => c.startsWith('cupa_session=')) };
}

async function googleStart(agent, { linkCsrf } = {}) {
  let location;
  if (linkCsrf) location = (await post(agent, '/api/v1/auth/google/link', {}, linkCsrf).expect(200)).body.data.authorizationUrl;
  else location = (await agent.get('/api/v1/auth/google').expect(303)).headers.location;
  const u = new URL(location);
  return { state: u.searchParams.get('state'), nonce: u.searchParams.get('nonce'), challenge: u.searchParams.get('code_challenge') };
}

// ---------- email and password ----------

test('registration stores an Argon2id hash, sends a verification link and returns no secrets', { skip }, async () => {
  const res = await post(request(app), '/api/v1/auth/register', { name: 'Alice', email: 'Alice@Example.com', password: PASSWORD }).expect(202);
  assert.deepEqual(res.body.data, { emailDelivery: 'accepted' });
  assert.equal(mail.sent.length, 1);
  assert.equal(mail.sent[0].to, 'alice@example.com');
  assert.ok(tokenFrom(mail.sent[0]));
  const [row] = await owner.$queryRaw`SELECT u.email, u.email_verified_at, p.password_hash FROM app_user u JOIN user_password p ON p.user_id = u.id`;
  assert.equal(row.email, 'alice@example.com');
  assert.equal(row.email_verified_at, null);
  assert.match(row.password_hash, /^\$argon2id\$/);
  const [tok] = await owner.$queryRaw`SELECT token_hash FROM auth_token`;
  assert.notEqual(tok.token_hash, tokenFrom(mail.sent[0]), 'only the hash is stored');
  assert.ok(!JSON.stringify(logLines).includes(PASSWORD));
  assert.ok(!JSON.stringify(logLines).includes(tokenFrom(mail.sent[0])));
});

test('duplicate registration answers identically, creates nothing and never merges', { skip }, async () => {
  await post(request(app), '/api/v1/auth/register', { name: 'Alice', email: 'alice@example.com', password: PASSWORD }).expect(202);
  const second = await post(request(app), '/api/v1/auth/register', { name: 'Mallory', email: 'ALICE@example.com', password: 'another long password' }).expect(202);
  assert.deepEqual(second.body.data, { emailDelivery: 'accepted' });
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM app_user`;
  assert.equal(count, 1);
  assert.match(mail.sent[1].subject, /tried to create/);
  assert.equal(tokenFrom(mail.sent[1]), undefined);
});

test('without an email provider, password sign-up is refused before any account exists, and the methods say so', { skip }, async () => {
  const { logger } = memoryLogger();
  const noMail = createApp({ config: testConfig({ DATABASE_URL: apiUrl, APP_URL: ORIGIN }), logger, prisma: api });
  const a = await post(request(noMail), '/api/v1/auth/register', { name: 'A', email: 'a@example.com', password: PASSWORD }).expect(503);
  assert.equal(a.body.error.code, 'PASSWORD_SIGNUP_UNAVAILABLE');
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM app_user`;
  assert.equal(count, 0, 'no stranded unverified account');
  const b = await post(request(noMail), '/api/v1/auth/forgot-password', { email: 'nobody@example.com' }).expect(202);
  assert.equal(b.body.data.emailDelivery, 'unavailable');
  const m = await request(noMail).get('/api/v1/auth/methods').expect(200);
  assert.deepEqual(m.body.data, { password: false, google: false, wallet: true });
  const withMail = await request(app).get('/api/v1/auth/methods').expect(200);
  assert.deepEqual(withMail.body.data, { password: true, google: true, wallet: true });
});

test('sign-in: wrong password and unknown email get the same answer; unverified accounts are refused', { skip }, async () => {
  await post(request(app), '/api/v1/auth/register', { name: 'Alice', email: 'alice@example.com', password: PASSWORD }).expect(202);
  const unverified = await post(request(app), '/api/v1/auth/login', { email: 'alice@example.com', password: PASSWORD }).expect(403);
  assert.equal(unverified.body.error.code, 'EMAIL_NOT_VERIFIED');
  assert.equal(unverified.headers['set-cookie'], undefined);
  const wrong = await post(request(app), '/api/v1/auth/login', { email: 'alice@example.com', password: 'not the password' }).expect(401);
  const unknown = await post(request(app), '/api/v1/auth/login', { email: 'nobody@example.com', password: PASSWORD }).expect(401);
  assert.deepEqual(wrong.body.error, unknown.body.error);
  assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');
});

test('verification links are single-use, expire, and are superseded by a resend', { skip }, async () => {
  await post(request(app), '/api/v1/auth/register', { name: 'Alice', email: 'alice@example.com', password: PASSWORD }).expect(202);
  const first = tokenFrom(mail.sent[0]);
  await post(request(app), '/api/v1/auth/resend-verification', { email: 'alice@example.com' }).expect(202);
  const second = tokenFrom(mail.sent[1]);
  const old = await post(request(app), '/api/v1/auth/verify-email', { token: first }).expect(400);
  assert.equal(old.body.error.code, 'INVALID_OR_EXPIRED_TOKEN');
  await owner.$executeRaw`UPDATE auth_token SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE used_at IS NULL`;
  await post(request(app), '/api/v1/auth/verify-email', { token: second }).expect(400);
  await post(request(app), '/api/v1/auth/resend-verification', { email: 'alice@example.com' }).expect(202);
  const third = tokenFrom(mail.sent[2]);
  await post(request(app), '/api/v1/auth/verify-email', { token: third }).expect(200);
  await post(request(app), '/api/v1/auth/verify-email', { token: third }).expect(400);
  await post(request(app), '/api/v1/auth/verify-email', { token: 'x'.repeat(43) }).expect(400);
});

test('sessions: HttpOnly Lax cookie, /me, rotation on sign-in, revocation on logout', { skip }, async () => {
  const { agent, csrf, cookie, user } = await verifiedUser();
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  assert.equal(user.email, 'alice@example.com');
  assert.equal(user.hasPassword, true);
  assert.equal(user.passwordHash, undefined);
  const me = await agent.get('/api/v1/auth/me').expect(200);
  assert.equal(me.body.data.csrfToken, csrf);
  assert.equal(me.headers['cache-control'], 'no-store');

  const oldCookie = cookie.split(';')[0];
  const again = await post(agent, '/api/v1/auth/login', { email: 'alice@example.com', password: PASSWORD }, csrf).expect(200);
  assert.notEqual(again.body.data.csrfToken, csrf);
  await request(app).get('/api/v1/auth/me').set('Cookie', oldCookie).expect(401);

  const current = again.headers['set-cookie'][0].split(';')[0];
  await post(agent, '/api/v1/auth/logout', {}, again.body.data.csrfToken).expect(204);
  await request(app).get('/api/v1/auth/me').set('Cookie', current).expect(401);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM user_session WHERE revoked_at IS NULL`;
  assert.equal(count, 0);
});

test('expired sessions are refused', { skip }, async () => {
  const { agent } = await verifiedUser();
  await owner.$executeRaw`UPDATE user_session SET created_at = now() - interval '10 days', expires_at = now() - interval '1 second'`;
  await agent.get('/api/v1/auth/me').expect(401);
});

test('logout without the CSRF token is refused and the session survives', { skip }, async () => {
  const { agent } = await verifiedUser();
  const res = await post(agent, '/api/v1/auth/logout', {}).expect(403);
  assert.equal(res.body.error.code, 'CSRF_REJECTED');
  await agent.get('/api/v1/auth/me').expect(200);
  await request(app).post('/api/v1/auth/login').set('Origin', 'https://evil.example').send({ email: 'alice@example.com', password: PASSWORD }).expect(403);
});

test('password reset: single-use, expiring, revokes every session, old password stops working', { skip }, async () => {
  const { agent } = await verifiedUser();
  const second = await verifiedUserSession();
  const unknown = await post(request(app), '/api/v1/auth/forgot-password', { email: 'nobody@example.com' }).expect(202);
  const known = await post(request(app), '/api/v1/auth/forgot-password', { email: 'alice@example.com' }).expect(202);
  assert.deepEqual(unknown.body, { ...known.body, requestId: unknown.body.requestId });
  const resetToken = tokenFrom(mail.sent.at(-1));
  await post(request(app), '/api/v1/auth/reset-password', { token: resetToken, password: 'short' }).expect(400);
  await post(request(app), '/api/v1/auth/reset-password', { token: resetToken, password: 'a brand new password' }).expect(200);
  await post(request(app), '/api/v1/auth/reset-password', { token: resetToken, password: 'yet another password' }).expect(400);
  await agent.get('/api/v1/auth/me').expect(401);
  await request(app).get('/api/v1/auth/me').set('Cookie', second).expect(401);
  await post(request(app), '/api/v1/auth/login', { email: 'alice@example.com', password: PASSWORD }).expect(401);
  await post(request(app), '/api/v1/auth/login', { email: 'alice@example.com', password: 'a brand new password' }).expect(200);

  await post(request(app), '/api/v1/auth/forgot-password', { email: 'alice@example.com' }).expect(202);
  await owner.$executeRaw`UPDATE auth_token SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE used_at IS NULL`;
  await post(request(app), '/api/v1/auth/reset-password', { token: tokenFrom(mail.sent.at(-1)), password: 'expired link password' }).expect(400);
});
async function verifiedUserSession() {
  const res = await post(request(app), '/api/v1/auth/login', { email: 'alice@example.com', password: PASSWORD }).expect(200);
  return res.headers['set-cookie'][0].split(';')[0];
}

test('authentication endpoints are rate limited per email', { skip }, async () => {
  for (let i = 0; i < 10; i += 1) await post(request(app), '/api/v1/auth/login', { email: 'target@example.com', password: 'wrong password!' }).expect(401);
  const res = await post(request(app), '/api/v1/auth/login', { email: 'target@example.com', password: 'wrong password!' }).expect(429);
  assert.equal(res.body.error.code, 'RATE_LIMITED');
  assert.ok(Number(res.headers['retry-after']) > 0);
  const [{ keys }] = await owner.$queryRaw`SELECT string_agg(key, ',') AS keys FROM rate_limit_bucket`;
  assert.ok(!keys.includes('target@example.com'), 'keys are hashed');
});

// ---------- Google ----------

test('Google sign-up: PKCE, state and nonce checked; verified account created; session issued', { skip }, async () => {
  const agent = request.agent(app);
  const flow = await googleStart(agent);
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow.nonce, email: 'gina@example.com', name: 'Gina', sub: 'g-1' }));
  const cb = await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  assert.equal(cb.headers.location, `${ORIGIN}/`);
  const { createHash } = await import('node:crypto');
  assert.equal(createHash('sha256').update(fg.state.lastTokenRequest.code_verifier).digest('base64url'), flow.challenge);
  const me = await agent.get('/api/v1/auth/me').expect(200);
  assert.deepEqual([me.body.data.user.email, me.body.data.user.emailVerified, me.body.data.user.hasPassword, me.body.data.user.google.linked], ['gina@example.com', true, false, true]);

  // Signing in again finds the same account.
  const again = request.agent(app);
  const flow2 = await googleStart(again);
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow2.nonce, email: 'gina@example.com', sub: 'g-1' }));
  await again.get(`/api/v1/auth/google/callback?state=${flow2.state}&code=abc`).expect(303);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM app_user`;
  assert.equal(count, 1);
});

test('Google: state mismatch, missing state cookie, nonce mismatch and bad tokens create no session', { skip }, async () => {
  const agent = request.agent(app);
  let flow = await googleStart(agent);
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow.nonce }));
  let cb = await agent.get('/api/v1/auth/google/callback?state=wrong&code=abc').expect(303);
  assert.equal(cb.headers.location, `${ORIGIN}/sign-in?error=oauth_state`);

  cb = await request(app).get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  assert.equal(cb.headers.location, `${ORIGIN}/sign-in?error=oauth_state`, 'no state cookie');

  flow = await googleStart(agent);
  fg.state.next = () => fg.sign(fg.claims({ nonce: 'not-the-nonce' }));
  cb = await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  assert.equal(cb.headers.location, `${ORIGIN}/sign-in?error=google_failed`);

  flow = await googleStart(agent);
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow.nonce }), { key: fg.otherKey });
  cb = await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  assert.equal(cb.headers.location, `${ORIGIN}/sign-in?error=google_failed`);

  flow = await googleStart(agent);
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow.nonce, email_verified: false }));
  await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);

  flow = await googleStart(agent);
  fg.state.next = null; // token endpoint rejects the code
  await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);

  // The state cookie is cleared after use, so a replayed callback fails too.
  flow = await googleStart(agent);
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow.nonce, sub: 'replay', email: 'replay@example.com' }));
  await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  cb = await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  assert.equal(cb.headers.location, `${ORIGIN}/sign-in?error=oauth_state`);

  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM user_session`;
  assert.equal(count, 1, 'only the final valid sign-in created a session');
});

test('Google never merges into an existing email account', { skip }, async () => {
  await verifiedUser('alice@example.com');
  const agent = request.agent(app);
  const flow = await googleStart(agent);
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow.nonce, email: 'alice@example.com', sub: 'g-alice' }));
  const cb = await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  assert.equal(cb.headers.location, `${ORIGIN}/sign-in?error=account_exists`);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM oauth_identity`;
  assert.equal(count, 0);
  await agent.get('/api/v1/auth/me').expect(401);
});

test('Google claims an unverified password account with the same email and locks out the old password', { skip }, async () => {
  // Someone registers the address with a password and never verifies it (possibly not the address owner).
  await post(request(app), '/api/v1/auth/register', { name: 'Squatter', email: 'alice@example.com', password: PASSWORD }).expect(202);
  const [{ id }] = await owner.$queryRaw`SELECT id FROM app_user WHERE email = 'alice@example.com'`;

  const agent = request.agent(app);
  const flow = await googleStart(agent);
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow.nonce, email: 'alice@example.com', sub: 'g-alice' }));
  const cb = await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  assert.ok(!cb.headers.location.includes('error='), cb.headers.location);
  const me = await agent.get('/api/v1/auth/me').expect(200);
  assert.equal(me.body.data.user.id, id, 'same account, no duplicate');
  assert.equal(me.body.data.user.emailVerified, true);
  assert.deepEqual(me.body.data.user.google, { linked: true, email: 'alice@example.com' });

  // The password set before the claim no longer opens the account.
  const old = await post(request(app), '/api/v1/auth/login', { email: 'alice@example.com', password: PASSWORD }).expect(401);
  assert.equal(old.body.error.code, 'INVALID_CREDENTIALS');
});

test('linking: explicit, CSRF-protected, bound to the session; one Google identity per account', { skip }, async () => {
  await request(app).post('/api/v1/auth/google/link').set('Origin', ORIGIN).expect(401);
  const alice = await verifiedUser('alice@example.com', 'Alice');
  await post(alice.agent, '/api/v1/auth/google/link', {}).expect(403); // no CSRF token

  const flow = await googleStart(alice.agent, { linkCsrf: alice.csrf });
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow.nonce, email: 'alice.personal@gmail.com', sub: 'g-alice' }));
  const cb = await alice.agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  assert.equal(cb.headers.location, `${ORIGIN}/settings?linked=google`);
  const me = await alice.agent.get('/api/v1/auth/me').expect(200);
  assert.deepEqual(me.body.data.user.google, { linked: true, email: 'alice.personal@gmail.com' });

  // The linked Google identity now signs Alice in.
  const g = request.agent(app);
  const gflow = await googleStart(g);
  fg.state.next = () => fg.sign(fg.claims({ nonce: gflow.nonce, email: 'alice.personal@gmail.com', sub: 'g-alice' }));
  await g.get(`/api/v1/auth/google/callback?state=${gflow.state}&code=abc`).expect(303);
  assert.equal((await g.get('/api/v1/auth/me').expect(200)).body.data.user.id, alice.user.id);

  // Bob cannot link the same Google identity.
  const bob = await verifiedUser('bob@example.com', 'Bob');
  const bflow = await googleStart(bob.agent, { linkCsrf: bob.csrf });
  fg.state.next = () => fg.sign(fg.claims({ nonce: bflow.nonce, email: 'alice.personal@gmail.com', sub: 'g-alice' }));
  const bcb = await bob.agent.get(`/api/v1/auth/google/callback?state=${bflow.state}&code=abc`).expect(303);
  assert.equal(bcb.headers.location, `${ORIGIN}/settings?error=identity_in_use`);

  // A link flow finished after signing out is refused.
  const lflow = await googleStart(bob.agent, { linkCsrf: bob.csrf });
  await post(bob.agent, '/api/v1/auth/logout', {}, bob.csrf).expect(204);
  fg.state.next = () => fg.sign(fg.claims({ nonce: lflow.nonce, sub: 'g-bob', email: 'bob@gmail.com' }));
  const lcb = await bob.agent.get(`/api/v1/auth/google/callback?state=${lflow.state}&code=abc`).expect(303);
  assert.equal(lcb.headers.location, `${ORIGIN}/settings?error=link_session`);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM oauth_identity WHERE unlinked_at IS NULL`;
  assert.equal(count, 1);
});

test('unlinking needs a password; database refuses a second active identity', { skip }, async () => {
  const agent = request.agent(app);
  const flow = await googleStart(agent);
  fg.state.next = () => fg.sign(fg.claims({ nonce: flow.nonce, email: 'gina@example.com', sub: 'g-1' }));
  await agent.get(`/api/v1/auth/google/callback?state=${flow.state}&code=abc`).expect(303);
  const csrf = (await agent.get('/api/v1/auth/me')).body.data.csrfToken;
  const res = await agent.delete('/api/v1/auth/google/link').set('Origin', ORIGIN).set('X-CSRF-Token', csrf).expect(409);
  assert.equal(res.body.error.code, 'PASSWORD_REQUIRED');

  const alice = await verifiedUser();
  const [gina] = await owner.$queryRaw`SELECT id FROM app_user WHERE email = 'gina@example.com'`;
  await assert.rejects(api.$executeRaw`INSERT INTO oauth_identity (user_id, provider, subject, email) VALUES (${alice.user.id}::uuid, 'google', 'g-1', 'x@example.com')`, /23505/);
  await assert.rejects(api.$executeRaw`INSERT INTO oauth_identity (user_id, provider, subject, email) VALUES (${gina.id}::uuid, 'google', 'g-2', 'x@example.com')`, /23505/);
  await assert.rejects(api.$executeRaw`UPDATE oauth_identity SET user_id = ${alice.user.id}::uuid`, /permission denied/);
  await assert.rejects(api.$executeRaw`SELECT 1 FROM user_password WHERE false`.then(() => api.$executeRaw`DELETE FROM user_session`), /permission denied/);
  await assert.rejects(api.$executeRaw`UPDATE app_user SET email = 'new@example.com'`, /permission denied/);
});

// ---------- wallets ----------

test('wallets: signed-in verified users manage their own; others and anonymous users cannot', { skip }, async () => {
  await request(app).get('/api/v1/wallets').expect(401);
  const alice = await verifiedUser('alice@example.com');
  const bob = await verifiedUser('bob@example.com');

  await post(alice.agent, '/api/v1/wallets', { address: EVM, accessType: 'watch_only', networks: ['ethereum'] }).expect(403); // no CSRF
  const created = await post(alice.agent, '/api/v1/wallets', { address: EVM, accessType: 'watch_only', networks: ['ethereum', 'base'], label: 'Treasury' }, alice.csrf).expect(201);
  const id = created.body.data.id;
  assert.equal(created.body.data.address, EVM);

  const list = await alice.agent.get('/api/v1/wallets').expect(200);
  assert.equal(list.body.data.items.length, 1);
  assert.equal((await bob.agent.get('/api/v1/wallets').expect(200)).body.data.items.length, 0);
  await bob.agent.get(`/api/v1/wallets/${id}`).expect(404);
  await bob.agent.patch(`/api/v1/wallets/${id}`).set('Origin', ORIGIN).set('X-CSRF-Token', bob.csrf).send({ label: 'mine' }).expect(404);
  await bob.agent.delete(`/api/v1/wallets/${id}`).set('Origin', ORIGIN).set('X-CSRF-Token', bob.csrf).expect(404);
  await bob.agent.get(`/api/v1/wallets/${id}/balances`).expect(404);

  const renamed = await alice.agent.patch(`/api/v1/wallets/${id}`).set('Origin', ORIGIN).set('X-CSRF-Token', alice.csrf).send({ label: 'Cold storage' }).expect(200);
  assert.equal(renamed.body.data.label, 'Cold storage');
  await alice.agent.delete(`/api/v1/wallets/${id}/networks/base`).set('Origin', ORIGIN).set('X-CSRF-Token', alice.csrf).expect(200);
  await post(alice.agent, `/api/v1/wallets/${id}/networks`, { networks: ['polygon'] }, alice.csrf).expect(200);
  const bal = await alice.agent.get(`/api/v1/wallets/${id}/balances`).expect(200);
  assert.equal(bal.body.data.native.overall, 'unavailable');
  assert.ok(bal.body.data.native.networks.every((n) => n.status === 'unavailable' && n.reason === 'unsupported_capability' && n.data === null));
  const act = await alice.agent.get(`/api/v1/wallets/${id}/activity`).expect(200);
  assert.equal(act.body.data.overall, 'unavailable');
  await post(alice.agent, `/api/v1/wallets/${id}/disconnect`, {}, alice.csrf).expect(409);
  await alice.agent.delete(`/api/v1/wallets/${id}`).set('Origin', ORIGIN).set('X-CSRF-Token', alice.csrf).expect(204);
  await alice.agent.get(`/api/v1/wallets/${id}`).expect(404);
});
