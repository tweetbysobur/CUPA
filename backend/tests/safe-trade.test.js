// Safe Trade: decoding and the three output classes. No database, fake providers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeTransaction, DecodeError } from '../src/modules/safe-trade/decode.js';
import { createSafeTradeService } from '../src/modules/safe-trade/safe-trade.service.js';

const TOKEN = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const SPENDER = '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45';
const pad = (h) => h.replace(/^0x/, '').padStart(64, '0');
const MAX = 'f'.repeat(64);

test('decodes approve, unlimited approve, transfer and setApprovalForAll by exact selector and length', () => {
  const unl = decodeTransaction({ to: TOKEN, data: `0x095ea7b3${pad(SPENDER)}${MAX}` });
  assert.equal(unl.function.name, 'approve');
  assert.equal(unl.args.spender, SPENDER);
  assert.equal(unl.args.unlimited, true);
  const revoke = decodeTransaction({ to: TOKEN, data: `0x095ea7b3${pad(SPENDER)}${pad('0')}` });
  assert.match(revoke.facts[0], /revocation/);
  const t = decodeTransaction({ to: TOKEN, data: `0xa9059cbb${pad(SPENDER)}${pad('64')}` });
  assert.equal(t.args.recipient, SPENDER);
  assert.equal(t.args.amount, '100');
  const nft = decodeTransaction({ to: TOKEN, data: `0xa22cb465${pad(SPENDER)}${pad('1')}` });
  assert.equal(nft.args.approved, true);
});

test('unknown selectors, wrong lengths and dirty arguments are not decoded, never guessed', () => {
  assert.equal(decodeTransaction({ to: TOKEN, data: '0xdeadbeef' }).kind, 'unknown_call');
  assert.equal(decodeTransaction({ to: TOKEN, data: `0x095ea7b3${pad(SPENDER)}` }).kind, 'unknown_call', 'missing amount');
  assert.equal(decodeTransaction({ to: TOKEN, data: `0x095ea7b3${'1'.repeat(64)}${MAX}` }).kind, 'unknown_call', 'dirty address word');
  assert.equal(decodeTransaction({ to: TOKEN, data: `0xa22cb465${pad(SPENDER)}${pad('2')}` }).kind, 'unknown_call', 'bool out of range');
  assert.equal(decodeTransaction({ to: TOKEN, value: '0xde0b6b3a7640000' }).kind, 'native_transfer');
});

test('rejects malformed input before any provider call', () => {
  assert.throws(() => decodeTransaction({ to: '0x12', data: '0x' }), DecodeError);
  assert.throws(() => decodeTransaction({ to: TOKEN, data: '0xabc' }), DecodeError);
  assert.throws(() => decodeTransaction({ to: TOKEN, value: '-1' }), DecodeError);
  assert.throws(() => decodeTransaction({ to: TOKEN, value: '1.5' }), DecodeError);
});

const sigs = (o) => Object.entries(o).map(([name, value]) => ({ name, value, raw: value === null ? null : value ? '1' : '0' }));
function service(results) {
  const calls = [];
  const prisma = { network: { findUnique: async ({ where }) => (where.id === 'ethereum' ? { id: 'ethereum', name: 'Ethereum', ecosystem: 'evm', chainId: 1n } : where.id === 'solana-mainnet' ? { id: 'solana-mainnet', ecosystem: 'solana' } : null) } };
  const retrieval = {
    retrieve: async ([t], cap) => {
      calls.push([cap, t.address]);
      return { networks: [results(cap, t.address)] };
    },
  };
  return { svc: createSafeTradeService({ prisma, retrieval }), calls };
}
const ok = (data) => ({ status: 'available', providerId: 'goplus', retrievedAt: 't', data });

test('an unlimited approval to a flagged spender: confirmed fact, potential risk, simulation unavailable', async () => {
  const { svc, calls } = service((cap, addr) => {
    if (cap === 'token_security') return ok({ signals: sigs({ is_honeypot: false }), attributes: { token_symbol: 'USDC' } });
    if (addr === SPENDER) return ok({ signals: sigs({ phishing_activities: true }), dataSources: ['SlowMist'] });
    return ok({ signals: sigs({ phishing_activities: false }) });
  });
  const r = await svc.check({ userId: 'u' }, { networkId: 'ethereum', to: TOKEN, data: `0x095ea7b3${pad(SPENDER)}${MAX}` });
  assert.deepEqual(r.confirmed.map((c) => c.title), ['Grants an unlimited token allowance']);
  assert.equal(r.potentialRisks.length, 1);
  assert.equal(r.potentialRisks[0].role, 'spender');
  assert.match(r.potentialRisks[0].note, /not independently confirmed/);
  assert.deepEqual(r.unavailableChecks.map((u) => u.role), ['simulation']);
  assert.deepEqual(calls.map((c) => c[0]).sort(), ['address_security', 'address_security', 'token_security']);
  assert.match(r.note, /not a guarantee/);
});

test('provider failures are unavailable checks, never a clean result', async () => {
  const { svc } = service(() => ({ status: 'unavailable', reason: 'rate_limited', providerId: 'goplus', retrievedAt: null, data: null }));
  const r = await svc.check({ userId: 'u' }, { networkId: 'ethereum', to: TOKEN, data: `0xa9059cbb${pad(SPENDER)}${pad('1')}` });
  assert.equal(r.noIssueDetected.length, 0);
  assert.equal(r.potentialRisks.length, 0);
  assert.deepEqual(r.unavailableChecks.map((u) => u.reason).sort(), ['missing_data', 'rate_limited', 'rate_limited', 'rate_limited']);
});

test('unknown network, EVM fields on Solana and bad input are validation errors', async () => {
  const { svc, calls } = service(() => ok({}));
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'nope', to: TOKEN }), /supported network/);
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'solana-mainnet', to: TOKEN }), /serialized transaction/);
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'ethereum', to: 'x' }), /to must be/);
  await assert.rejects(svc.check(null, { networkId: 'ethereum', to: TOKEN }), /Authentication is required/);
  assert.equal(calls.length, 0);
});

// MOCK provider results. Live simulation evidence is recorded in RELEASE_READINESS.md.
const FROM = '0x1111111111111111111111111111111111111111';
const simOk = (over = {}) => ({ status: 'available', providerId: 'alchemy', retrievedAt: 't', data: { kind: 'simulation', ecosystem: 'evm', success: true, error: null, changes: [{ assetType: 'ERC20', changeType: 'TRANSFER', from: FROM, to: SPENDER, contractAddress: TOKEN, symbol: 'USDC', decimals: 6, rawAmount: '100', tokenId: null }], logs: [], unitsConsumed: 50000, slot: null, complete: true, ...over } });

test('EVM with a sending wallet: the simulation runs and its result is shown as provider evidence', async () => {
  const { svc, calls } = service((cap) => (cap === 'simulation' ? simOk() : ok({ signals: sigs({ phishing_activities: false }), attributes: {} })));
  const r = await svc.check({ userId: 'u' }, { networkId: 'ethereum', to: TOKEN, from: FROM, data: `0xa9059cbb${pad(SPENDER)}${pad('64')}` });
  assert.equal(r.simulation.status, 'available');
  assert.equal(r.simulation.changes[0].rawAmount, '100');
  assert.match(r.simulation.note, /not a guarantee/);
  assert.ok(!r.unavailableChecks.some((u) => u.role === 'simulation'));
  assert.ok(calls.some((c) => c[0] === 'simulation'));
});

test('a reverted simulation is a potential risk, never clean', async () => {
  const { svc } = service((cap) => (cap === 'simulation' ? simOk({ success: false, error: 'execution reverted', changes: [] }) : ok({ signals: sigs({ phishing_activities: false }), attributes: {} })));
  const r = await svc.check({ userId: 'u' }, { networkId: 'ethereum', to: TOKEN, from: FROM, data: `0xa9059cbb${pad(SPENDER)}${pad('64')}` });
  const sim = r.potentialRisks.find((p) => p.role === 'simulation');
  assert.ok(sim);
  assert.equal(sim.classification, 'potential_risk');
  assert.match(sim.note, /execution reverted/);
});

test('a simulation that could not run stays unavailable with the provider reason, and there is no simulation block', async () => {
  const { svc } = service((cap) => (cap === 'simulation' ? { status: 'unavailable', reason: 'unsupported_network', providerId: 'alchemy', retrievedAt: null, data: null } : ok({ signals: sigs({ phishing_activities: false }), attributes: {} })));
  const r = await svc.check({ userId: 'u' }, { networkId: 'ethereum', to: TOKEN, from: FROM, data: '0x' });
  assert.equal(r.simulation, null);
  assert.deepEqual(r.unavailableChecks.filter((u) => u.role === 'simulation').map((u) => u.reason), ['unsupported_network']);
});

test('without a sending wallet no simulation call is made and the reason is missing_data', async () => {
  const { svc, calls } = service(() => ok({ signals: sigs({ phishing_activities: false }), attributes: {} }));
  const r = await svc.check({ userId: 'u' }, { networkId: 'ethereum', to: TOKEN, data: '0x' });
  assert.ok(!calls.some((c) => c[0] === 'simulation'));
  assert.equal(r.unavailableChecks.find((u) => u.role === 'simulation').reason, 'missing_data');
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'ethereum', to: TOKEN, from: 'nope' }), /from must be/);
});

test('the route accepts from, rejects unknown fields, and passes from to the service', async () => {
  const express = (await import('express')).default;
  const request = (await import('supertest')).default;
  const { createSafeTradeRouter } = await import('../src/modules/safe-trade/safe-trade.routes.js');
  const { errorHandler } = await import('../src/middleware/error-handler.js');
  const seen = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.auth = { userId: 'u', emailVerified: true }; next(); });
  app.use('/s', createSafeTradeRouter({ safeTradeService: { check: async (_a, b) => { seen.push(b); return { ok: true }; } } }));
  app.use(errorHandler);
  const good = await request(app).post('/s/check').send({ networkId: 'ethereum', to: TOKEN, from: FROM });
  assert.equal(good.status, 200);
  assert.equal(seen[0].from, FROM);
  const bad = await request(app).post('/s/check').send({ networkId: 'ethereum', to: TOKEN, spender: 'x' });
  assert.equal(bad.status, 400);
});
