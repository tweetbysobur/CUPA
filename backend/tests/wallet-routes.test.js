import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestId } from '../src/middleware/request-id.js';
import { createTokenRouter, createWalletRouter } from '../src/modules/wallets/wallet.routes.js';
import { createWalletService } from '../src/modules/wallets/wallet.service.js';
import { createProviderRegistry } from '../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../src/modules/wallets/providers/retrieval.js';
import { fakePrisma, memoryLogger, testConfig } from './helpers/fixtures.js';

const ID = '3f1f8c3e-8a7b-4c55-9a51-6d1f5d2b9c01';
const ROUTES = [
  ['get', '/api/v1/wallets'], ['post', '/api/v1/wallets'], ['get', `/api/v1/wallets/${ID}`], ['patch', `/api/v1/wallets/${ID}`],
  ['delete', `/api/v1/wallets/${ID}`], ['post', `/api/v1/wallets/${ID}/disconnect`], ['get', `/api/v1/wallets/${ID}/networks`],
  ['post', `/api/v1/wallets/${ID}/networks`], ['delete', `/api/v1/wallets/${ID}/networks/base`], ['get', `/api/v1/wallets/${ID}/balances`],
  ['get', `/api/v1/wallets/${ID}/activity`], ['get', `/api/v1/wallets/${ID}/trades`],
  ['get', `/api/v1/wallets/${ID}/native-transfers`], ['get', `/api/v1/wallets/${ID}/approvals`], ['get', `/api/v1/wallets/${ID}/address-security`],
  ['get', '/api/v1/tokens/ethereum/0xdac17f958d2ee523a2206206994597c13d831ec7/security'],
  ['get', `/api/v1/wallets/${ID}/monitoring`], ['patch', `/api/v1/wallets/${ID}/monitoring`], ['get', `/api/v1/wallets/${ID}/monitoring/events`],
  ['get', `/api/v1/wallets/${ID}/security`], ['post', `/api/v1/wallets/${ID}/security/assess`], ['get', '/api/v1/threats'], ['get', `/api/v1/findings/${ID}`],
  ['get', '/api/v1/notifications'], ['get', '/api/v1/notifications/unread-count'], ['post', '/api/v1/notifications/read-all'],
  ['get', '/api/v1/notifications/preferences'], ['patch', '/api/v1/notifications/preferences'], ['post', `/api/v1/notifications/${ID}/read`],
  ['post', `/api/v1/wallets/${ID}/ownership/challenge`], ['post', `/api/v1/wallets/${ID}/ownership/verify`], ['get', `/api/v1/wallets/${ID}/guardian`],
  ['get', '/api/v1/actions'], ['post', '/api/v1/actions/revocations'], ['get', `/api/v1/actions/${ID}`], ['post', `/api/v1/actions/${ID}/present`],
  ['post', `/api/v1/actions/${ID}/submission`], ['post', `/api/v1/actions/${ID}/reject`], ['post', `/api/v1/actions/${ID}/cancel`],
  ['post', '/api/v1/safe-trade/check'],
  ['get', '/api/v1/investigations'], ['post', '/api/v1/investigations'], ['get', `/api/v1/investigations/${ID}`],
  ['get', '/api/v1/portfolio'], ['get', '/api/v1/tokens/ethereum/0xdac17f958d2ee523a2206206994597c13d831ec7'],
  ['get', '/api/v1/account/audit'], ['get', '/api/v1/account/audit/types'],
];

test('every wallet route answers 401 without a session cookie, and ignores user-id headers', async () => {
  const { logger } = memoryLogger();
  const app = createApp({ config: testConfig(), logger, prisma: fakePrisma() });
  for (const [method, path] of ROUTES) {
    const res = await request(app)[method](path).set('X-User-Id', ID).send({});
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.equal(res.body.error.code, 'AUTHENTICATION_REQUIRED');
  }
});

// Router with a fixed test identity, to test validation before any database call.
function withIdentity(walletService) {
  const { logger } = memoryLogger();
  const app = express();
  app.use(requestId(), express.json());
  app.use((req, res, next) => { req.auth = { userId: ID, emailVerified: true }; next(); });
  app.use('/w', createWalletRouter({ walletService }));
  app.use(errorHandler(logger, { isProduction: true }));
  return app;
}
const untouched = new Proxy({}, { get: (_, name) => () => { throw new Error(`service.${String(name)} must not be called`); } });

test('registration rejects unknown fields, so secrets cannot be submitted', async () => {
  const app = withIdentity(untouched);
  for (const field of ['seedPhrase', 'privateKey', 'mnemonic', 'signature', 'userId']) {
    const res = await request(app).post('/w').send({ address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', accessType: 'watch_only', networks: ['ethereum'], [field]: 'x' }).expect(400);
    assert.equal(res.body.error.details[0].code, 'UNSUPPORTED_FIELD');
  }
});

test('registration validates address, access type, networks and label', async () => {
  const app = withIdentity(untouched);
  const good = { address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', accessType: 'watch_only', networks: ['ethereum'] };
  for (const body of [{ ...good, address: '' }, { ...good, accessType: 'custodial' }, { ...good, networks: [] }, { ...good, networks: ['Not A Slug'] }, { ...good, label: 'x'.repeat(65) }, { ...good, ecosystem: 'bitcoin' }]) {
    const res = await request(app).post('/w').send(body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  await request(app).get('/w/not-a-uuid').expect(400);
  await request(app).get('/w?limit=500').expect(400);
});

test('connected registration is refused, points to ownership proof (D-1) and writes nothing', async () => {
  const service = createWalletService({ prisma: new Proxy({}, { get: () => { throw new Error('no database access expected'); } }), retrieval: null });
  const res = await request(withIdentity(service)).post('/w').send({ address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', accessType: 'connected', networks: ['ethereum'] }).expect(501);
  assert.equal(res.body.error.code, 'DECISION_PENDING');
  assert.deepEqual(res.body.error.details.decisions, ['D-1']);
});

test('an invalid address is rejected with a reason and is not echoed back', async () => {
  const service = createWalletService({ prisma: new Proxy({}, { get: () => { throw new Error('no database access expected'); } }), retrieval: null });
  const secretLooking = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
  const res = await request(withIdentity(service)).post('/w').send({ address: secretLooking.slice(0, 64), accessType: 'watch_only', networks: ['solana-mainnet'] }).expect(400);
  assert.equal(res.body.error.details[0].code, 'INVALID_SOLANA_ADDRESS');
  assert.ok(!JSON.stringify(res.body).includes('abandon'));
});

// History routes: window and cursor handling, with a fake wallet store and a fake adapter.
function historyApp(adapterImpl) {
  const wallet = {
    id: ID, userId: ID, ecosystem: 'evm', address: '0xd8da6bf26964af9d7eed9e03e53415d37aa96045', removedAt: null, connections: [],
    walletNetworks: ['ethereum', 'base'].map((n, i) => ({ networkId: n, monitoringSelected: true, network: { id: n, ecosystem: 'evm', chainId: [1, 8453][i] } })),
  };
  const prisma = { wallet: { findFirst: async ({ where }) => (where.id === ID && where.userId === ID ? wallet : null) } };
  const calls = [];
  const adapter = {
    id: 'fake', coverage: { ethereum: ['activity', 'dex_trades'], base: ['activity', 'dex_trades'] },
    activity: async (args) => { calls.push(args); return adapterImpl(args); },
    dexTrades: async (args) => { calls.push(args); return adapterImpl(args); },
  };
  const service = createWalletService({ prisma, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([adapter]) }) });
  return { app: withIdentity(service), calls };
}

test('history routes validate the window and refuse unknown parameters', async () => {
  const { app, calls } = historyApp(async () => ({ items: [], nextCursor: null, complete: true }));
  for (const q of ['from=2026-11-01T00:00:00Z', 'from=2026-10-01T00:00:00Z&to=2026-12-01T00:00:00Z', 'from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z',
    'from=yesterday&to=today', 'limit=5', 'network=Not%20A%20Slug', 'cursor=x&network=base', 'cursor=bm90LWpzb24']) {
    for (const path of ['activity', 'trades']) {
      const res = await request(app).get(`/w/${ID}/${path}?${q}`);
      assert.equal(res.status, 400, `${path}?${q}`);
    }
  }
  assert.equal(calls.length, 0);
  await request(app).get(`/w/${ID}/activity?network=polygon`).expect(404);
});

test('history routes default to a 7-day window, page per network and pin the cursor', async () => {
  const { app, calls } = historyApp(async ({ network, cursor }) => ({ items: [], nextCursor: network.id === 'base' && !cursor ? 'provider-cursor-1' : null, complete: true }));
  const res = await request(app).get(`/w/${ID}/trades`).expect(200);
  const { window } = calls[0];
  assert.equal(Date.parse(window.to) - Date.parse(window.from), 7 * 24 * 60 * 60 * 1000);
  const base = res.body.data.networks.find((n) => n.networkId === 'base');
  assert.ok(base.data.nextCursor && base.data.nextCursor !== 'provider-cursor-1', 'the provider cursor is wrapped');
  calls.length = 0;
  await request(app).get(`/w/${ID}/trades?cursor=${base.data.nextCursor}`).expect(200);
  assert.deepEqual(calls.map((c) => [c.network.id, c.cursor, c.window.from]), [['base', 'provider-cursor-1', window.from]]);
  await request(app).get(`/w/${ID}/activity?cursor=${base.data.nextCursor}`).expect(400);
});

test('security routes take no query, validate input and pass the right capability', async () => {
  const seen = [];
  const service = {
    walletData: async (auth, id, capability, params) => { seen.push([capability, params]); return { walletId: id, capability, overall: 'unavailable', networks: [] }; },
    tokenSecurity: async (auth, networkId, address) => { seen.push(['token_security', networkId, address]); return { networkId, address, capability: 'token_security', overall: 'unavailable', networks: [] }; },
  };
  const { logger } = memoryLogger();
  const app = express();
  app.use(requestId(), express.json());
  app.use((req, res, next) => { req.auth = { userId: ID, emailVerified: true }; next(); });
  app.use('/w', createWalletRouter({ walletService: service }));
  app.use('/t', createTokenRouter({ walletService: service }));
  app.use(errorHandler(logger, { isProduction: true }));

  await request(app).get(`/w/${ID}/approvals?x=1`).expect(400);
  await request(app).get(`/w/${ID}/address-security?network=ethereum`).expect(400);
  await request(app).get(`/w/${ID}/approvals`).expect(200);
  await request(app).get(`/w/${ID}/address-security`).expect(200);
  await request(app).get(`/w/${ID}/native-transfers?from=2026-12-01T00:00:00Z`).expect(400);
  await request(app).get(`/w/${ID}/native-transfers`).expect(200);
  assert.deepEqual(seen.map((s) => s[0]), ['approvals', 'address_security', 'native_transfers']);
  assert.ok(seen[2][1].window.from);

  await request(app).get('/t/ethereum/not!an!address/security').expect(400);
  await request(app).get('/t/Not_A_Slug/0xdac17f958d2ee523a2206206994597c13d831ec7/security').expect(400);
  await request(app).get('/t/ethereum/0xdac17f958d2ee523a2206206994597c13d831ec7/security?force=1').expect(400);
  await request(app).get('/t/ethereum/0xdac17f958d2ee523a2206206994597c13d831ec7/security').expect(200);
  assert.deepEqual(seen.at(-1), ['token_security', 'ethereum', '0xdac17f958d2ee523a2206206994597c13d831ec7']);
});

test('token security service checks the network and the address format before any provider call', async () => {
  const prisma = { network: { findUnique: async ({ where }) => (where.id === 'ethereum' ? { id: 'ethereum', ecosystem: 'evm', chainId: 1n } : null) } };
  const calls = [];
  const svc = createWalletService({ prisma, retrieval: { retrieve: async (targets, cap) => { calls.push([targets, cap]); return { capability: cap, overall: 'complete', networks: [] }; } } });
  const auth = { userId: ID, emailVerified: true };
  await assert.rejects(svc.tokenSecurity(auth, 'nowhere', '0xdac17f958d2ee523a2206206994597c13d831ec7'), (e) => e.status === 404);
  await assert.rejects(svc.tokenSecurity(auth, 'ethereum', '9VVqfXgHahk6vv2JaoT6DJHodZhCLzQvMue4h8dzWNk7'), (e) => e.status === 400);
  assert.equal(calls.length, 0);
  const r = await svc.tokenSecurity(auth, 'ethereum', '0xdAC17F958D2ee523a2206206994597C13D831ec7');
  assert.equal(r.address, '0xdAC17F958D2ee523a2206206994597C13D831ec7');
  assert.deepEqual(calls[0][0][0].network, { id: 'ethereum', ecosystem: 'evm', chainId: 1 });
});
