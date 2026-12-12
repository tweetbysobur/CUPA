// Unit tests for transaction hash lookup. MOCK: retrieval is a scripted fake.
// Real chain evidence is recorded separately in RELEASE_READINESS.md.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTxLookupService, summariseEvm, summariseSolana } from '../src/modules/investigator/tx-lookup.js';
import { createToolRegistry } from '../src/modules/investigator/tools.js';
import { buildReport } from '../src/modules/investigator/report.js';

const H = `0x${'ab'.repeat(32)}`;
const SPENDER = '0x1111111111111111111111111111111111111111';
const TOKEN = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const approve = (amt) => `0x095ea7b3${'0'.repeat(24)}${SPENDER.slice(2)}${amt}`;
const MAX = 'f'.repeat(64);

const evmData = (over = {}) => ({ found: true, tx: { from: SPENDER, to: TOKEN, value: '0', data: approve(MAX), blockNumber: '5' }, receipt: { status: 'success', blockNumber: '5' }, ...over });

function svc(retrieved, ecosystem = 'evm') {
  const prisma = { network: { findUnique: async (q) => (q.where.id === 'nope' ? null : { id: q.where.id, ecosystem, chainId: ecosystem === 'evm' ? 1n : null }) } };
  const retrieval = { retrieve: async () => ({ networks: [retrieved] }) };
  return createTxLookupService({ prisma, retrieval });
}

test('unlimited approval in a successful transaction is a confirmed fact', () => {
  const s = summariseEvm(evmData());
  assert.equal(s.executionStatus, 'success');
  assert.equal(s.confirmed.length, 1);
  assert.match(s.confirmed[0].title, /unlimited/i);
});

test('a reverted approval is not reported as granted', () => {
  const s = summariseEvm(evmData({ receipt: { status: 'reverted' } }));
  assert.equal(s.confirmed.length, 0);
  assert.ok(s.facts.some((f) => /reverted/.test(f)));
});

test('missing receipt is pending only when unmined, contract creation and unknown calldata do not throw', () => {
  const unmined = evmData({ receipt: null });
  unmined.tx.blockNumber = null;
  assert.equal(summariseEvm(unmined).executionStatus, 'pending');
  // Mined (it has a block) but the receipt could not be read, or carries no status field (pre-Byzantium).
  assert.equal(summariseEvm(evmData({ receipt: null })).executionStatus, 'unknown');
  const old = summariseEvm(evmData({ receipt: { root: '0xabc' } }));
  assert.equal(old.executionStatus, 'unknown');
  assert.ok(old.facts.some((f) => /mined/.test(f)));
  const c = summariseEvm(evmData({ tx: { from: SPENDER, to: null, value: '0', data: '0x60', blockNumber: '1' } }));
  assert.ok(c.facts.some((f) => /Creates a contract/.test(f)));
  const u = summariseEvm(evmData({ tx: { from: SPENDER, to: TOKEN, value: '0', data: '0xdeadbeef', blockNumber: '1' } }));
  assert.equal(u.decoded.kind, 'unknown_call');
});

test('solana summary reads status, signers and programs, and treats err as failed', () => {
  const tx = { slot: 9, blockTime: 1700000000, meta: { fee: 5000, err: null }, transaction: { message: { header: { numRequiredSignatures: 1 }, accountKeys: ['W', 'P1', 'P2'], instructions: [{ programIdIndex: 1 }, { programIdIndex: 2 }, { programIdIndex: 1 }] } } };
  const s = summariseSolana({ found: true, tx });
  assert.deepEqual(s.signers, ['W']);
  assert.deepEqual(s.programs, ['P1', 'P2']);
  assert.equal(s.executionStatus, 'success');
  assert.equal(summariseSolana({ found: true, tx: { ...tx, meta: { fee: 1, err: { InstructionError: [0, 'X'] } } } }).executionStatus, 'failed');
});

test('lookup: not found, provider failure, bad input and unknown network', async () => {
  const ok = { networkId: 'ethereum', status: 'available', reason: null, providerId: 'alchemy', retrievedAt: 't', data: { found: false } };
  const nf = await svc(ok).lookup({}, { networkId: 'ethereum', hash: H });
  assert.equal(nf.status, 'not_found');
  assert.equal(nf.found, false);
  const down = await svc({ networkId: 'ethereum', status: 'unavailable', reason: 'timeout', providerId: 'alchemy', retrievedAt: null, data: null }).lookup({}, { networkId: 'ethereum', hash: H });
  assert.equal(down.status, 'unavailable');
  assert.equal(down.found, null);
  await assert.rejects(svc(ok).lookup({}, { networkId: 'ethereum', hash: '0x12' }));
  await assert.rejects(svc(ok).lookup({}, { networkId: 'nope', hash: H }));
  await assert.rejects(svc(ok, 'solana').lookup({}, { networkId: 'solana-mainnet', hash: H }));
});

test('tool rejects extra input, and the report keeps a failed lookup unavailable', async () => {
  const txLookup = svc({ networkId: 'ethereum', status: 'available', reason: null, providerId: 'alchemy', retrievedAt: 't', data: evmData() });
  const reg = createToolRegistry({ prisma: {}, txLookup });
  assert.ok(reg.has('lookup_transaction'));
  assert.equal((await reg.execute('lookup_transaction', { networkId: 'ethereum', hash: H, extra: 'x' }, { auth: {} })).status, 'rejected');
  const done = await reg.execute('lookup_transaction', { networkId: 'ethereum', hash: H }, { auth: {} });
  assert.equal(done.status, 'completed');
  const rep = buildReport({ entities: {}, calls: [{ seq: 1, tool: 'lookup_transaction', input: {}, status: 'completed', error: null, result: done.result }] });
  assert.equal(rep.confirmed.length, 1);
  const bad = buildReport({ entities: {}, calls: [{ seq: 1, tool: 'lookup_transaction', input: {}, status: 'completed', error: null, result: { networkId: 'ethereum', status: 'unavailable', reason: 'timeout', confirmed: [] } }] });
  assert.equal(bad.unavailable.length, 1);
  assert.equal(bad.confirmed.length, 0);
});
