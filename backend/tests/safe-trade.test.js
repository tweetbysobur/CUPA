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
  assert.deepEqual(r.unavailableChecks.map((u) => u.reason).sort(), ['not_available', 'rate_limited', 'rate_limited', 'rate_limited']);
});

test('unknown network, EVM fields on Solana and bad input are validation errors', async () => {
  const { svc, calls } = service(() => ok({}));
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'nope', to: TOKEN }), /supported network/);
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'solana-mainnet', to: TOKEN }), /serialized transaction/);
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'ethereum', to: 'x' }), /to must be/);
  await assert.rejects(svc.check(null, { networkId: 'ethereum', to: TOKEN }), /Authentication is required/);
  assert.equal(calls.length, 0);
});
