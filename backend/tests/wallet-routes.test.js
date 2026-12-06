import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestId } from '../src/middleware/request-id.js';
import { createWalletRouter } from '../src/modules/wallets/wallet.routes.js';
import { createWalletService } from '../src/modules/wallets/wallet.service.js';
import { fakePrisma, memoryLogger, testConfig } from './helpers/fixtures.js';

const ID = '3f1f8c3e-8a7b-4c55-9a51-6d1f5d2b9c01';
const ROUTES = [
  ['get', '/api/v1/wallets'], ['post', '/api/v1/wallets'], ['get', `/api/v1/wallets/${ID}`], ['patch', `/api/v1/wallets/${ID}`],
  ['delete', `/api/v1/wallets/${ID}`], ['post', `/api/v1/wallets/${ID}/disconnect`], ['get', `/api/v1/wallets/${ID}/networks`],
  ['post', `/api/v1/wallets/${ID}/networks`], ['delete', `/api/v1/wallets/${ID}/networks/base`], ['get', `/api/v1/wallets/${ID}/balances`],
  ['get', `/api/v1/wallets/${ID}/activity`],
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

test('connected registration waits on D-1 and D-9 and writes nothing', async () => {
  const service = createWalletService({ prisma: new Proxy({}, { get: () => { throw new Error('no database access expected'); } }), retrieval: null });
  const res = await request(withIdentity(service)).post('/w').send({ address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', accessType: 'connected', networks: ['ethereum'] }).expect(501);
  assert.equal(res.body.error.code, 'DECISION_PENDING');
  assert.deepEqual(res.body.error.details.decisions, ['D-1', 'D-9']);
});

test('an invalid address is rejected with a reason and is not echoed back', async () => {
  const service = createWalletService({ prisma: new Proxy({}, { get: () => { throw new Error('no database access expected'); } }), retrieval: null });
  const secretLooking = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
  const res = await request(withIdentity(service)).post('/w').send({ address: secretLooking.slice(0, 64), accessType: 'watch_only', networks: ['solana-mainnet'] }).expect(400);
  assert.equal(res.body.error.details[0].code, 'INVALID_SOLANA_ADDRESS');
  assert.ok(!JSON.stringify(res.body).includes('abandon'));
});
