import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestId } from '../src/middleware/request-id.js';
import { createPublicScanRouter } from '../src/modules/public-scan/public-scan.routes.js';
import { createPublicScanService } from '../src/modules/public-scan/public-scan.service.js';
import { memoryLogger } from './helpers/fixtures.js';

const OWNER = '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed';
const TOKEN = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const SPENDER_BAD = '0x1111111111111111111111111111111111111111';
const SPENDER_OK = '0x2222222222222222222222222222222222222222';

// Only the network read is allowed: the scan stores nothing.
const prisma = { network: { findUnique: async ({ where }) => (where.id === 'ethereum' ? { id: 'ethereum', ecosystem: 'evm', chainId: 1n, name: 'Ethereum' } : null) } };

const sig = (name, value) => ({ name, value, raw: value === null ? null : value ? '1' : '0' });
function approval(spender, { doubt = false, unlimited = false } = {}) {
  return {
    token: { address: TOKEN, symbol: 'USDT', signals: [sig('malicious_address', false)], maliciousBehavior: [] },
    spender: { address: spender, name: null, signals: [sig('is_contract', true), sig('is_open_source', !unlimited), sig('doubt_list', doubt)], maliciousBehavior: [] },
    amountAsReported: unlimited ? 'Unlimited' : '100',
    approvedAt: null,
    txHash: null,
  };
}

function fakeRetrieval({ approvals = 'ok' } = {}) {
  const calls = [];
  return {
    calls,
    async retrieve(targets, capability) {
      calls.push([targets[0].network.id, targets[0].address, capability]);
      if (capability === 'address_security') {
        return { networks: [{ networkId: 'ethereum', status: 'available', providerId: 'goplus', retrievedAt: 't', data: { signals: [sig('phishing_activities', false), sig('sanctioned', false)], dataSources: [] } }] };
      }
      if (approvals === 'down') return { networks: [{ networkId: 'ethereum', status: 'unavailable', reason: 'rate_limited', providerId: 'goplus', data: null }] };
      return { networks: [{ networkId: 'ethereum', status: 'available', providerId: 'goplus', retrievedAt: 't', data: { items: [approval(SPENDER_OK), approval(SPENDER_BAD, { doubt: true, unlimited: true })] } }] };
    },
  };
}

test('quick scan flags risky approvals first, gives no score and reads only the network table', async () => {
  const retrieval = fakeRetrieval();
  const r = await createPublicScanService({ prisma, retrieval }).scan('ethereum', OWNER);
  assert.deepEqual(retrieval.calls.map((c) => c[2]).sort(), ['address_security', 'approvals']);
  assert.equal(r.reputation.outcome, 'no_issue_detected');
  assert.equal(r.summary.approvals, 2);
  assert.equal(r.summary.flagged, 1);
  assert.equal(r.summary.unlimited, 1);
  assert.equal(r.approvals[0].spender.address, SPENDER_BAD);
  assert.equal(r.approvals[0].severity, 'high');
  assert.match(r.approvals[0].uncertaintyNote, /not read on-chain/);
  assert.ok(!('score' in r));
  assert.ok(r.limits.includes('nothing_stored'));
});

test('a failed approval list is an unavailable check, never an empty safe list', async () => {
  const r = await createPublicScanService({ prisma, retrieval: fakeRetrieval({ approvals: 'down' }) }).scan('ethereum', OWNER);
  assert.equal(r.approvalList.status, 'unavailable');
  assert.equal(r.approvalList.unavailableReason, 'rate_limited');
  assert.equal(r.summary.approvals, 0);
});

test('quick scan refuses Solana, unknown networks and bad addresses before calling a provider', async () => {
  const retrieval = fakeRetrieval();
  const s = createPublicScanService({ prisma, retrieval });
  await assert.rejects(s.scan('solana-mainnet', OWNER), /quick scan covers/);
  await assert.rejects(s.scan('optimism', OWNER), /quick scan covers/);
  await assert.rejects(s.scan('ethereum', '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD'), /checksum/);
  assert.equal(retrieval.calls.length, 0);
});

test('the route needs no account and is limited per visitor and in total', async () => {
  const hits = [];
  const limiter = { hit: async (scope, id) => hits.push([scope, id]) };
  const { logger } = memoryLogger();
  const app = express();
  app.use(requestId());
  app.use('/scan', createPublicScanRouter({ prisma, limiter, retrieval: fakeRetrieval(), config: {} }));
  app.use(errorHandler(logger, { isProduction: true }));
  const res = await request(app).get(`/scan/ethereum/${OWNER}`).expect(200);
  assert.equal(res.body.data.summary.flagged, 1);
  assert.deepEqual(hits.map((h) => h[0]), ['public_scan_ip', 'public_scan_all']);
  await request(app).get('/scan/ethereum/not-an-address').expect(400);
  await request(app).get(`/scan/ethereum/${OWNER}?x=1`).expect(400);
  assert.equal(hits.length, 2, 'invalid requests spend no limit');
});
