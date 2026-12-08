// Phase 8 against real PostgreSQL with every migration and grants script applied.
// The API service runs as cupa_api, the verifier as cupa_worker. Providers are fakes.
// Skipped unless all three URLs are set. Never point them at a shared or production database.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { clearDependents } from './cleanup.js';
import { createJobQueue } from '../../src/infrastructure/queue/job-queue.js';
import { createJobRegistry } from '../../src/infrastructure/queue/job-registry.js';
import { registerProtectionJobTypesForApi } from '../../src/modules/protection/jobs.js';
import { canonicalIntent, revokeCalldata } from '../../src/modules/protection/intent.js';
import { createProtectionService } from '../../src/modules/protection/protection.service.js';
import { createVerifier } from '../../src/modules/protection/verifier.js';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { createWalletService } from '../../src/modules/wallets/wallet.service.js';
import { keccak256 } from '../../src/modules/wallets/keccak.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const skip = url && apiUrl && workerUrl ? false : 'TEST_DATABASE_URL, TEST_API_DATABASE_URL and TEST_WORKER_DATABASE_URL not set';
let owner;
let api;
let wk;
let wallets;
let alice;
let bob;

const KEY = Buffer.from('4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318', 'hex');
const ADDRESS = '0x2c7536e3605d9c16a7a3d7b1898e529396a65c23';
const TOKEN = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const SPENDER = '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45';
const HASH = `0x${'cd'.repeat(32)}`;

function sign(message, key = KEY) {
  const body = Buffer.from(message, 'utf8');
  const h = Buffer.from(keccak256(Buffer.concat([Buffer.from(`\x19Ethereum Signed Message:\n${body.length}`), body])), 'hex');
  const sig = secp256k1.sign(h, key, { prehash: false, format: 'recovered' });
  return `0x${Buffer.from(sig.subarray(1)).toString('hex')}${(sig[0] + 27).toString(16)}`;
}

// allowance: the raw allowance the fake chain reports; receipt: the tx lookup result.
function world() {
  const state = { allowance: '1000', allowanceDown: false, tx: null };
  const adapter = {
    id: 'fake',
    coverage: { ethereum: ['approvals', 'allowance', 'tx_receipt'] },
    approvals: async () => ({ items: [{ token: { address: TOKEN, symbol: 'USDC' }, spender: { address: SPENDER, name: 'Router' } }], complete: false }),
    allowances: async ({ pairs }) => {
      if (state.allowanceDown) throw Object.assign(new Error('down'), { category: 'provider_timeout' });
      return { blockRef: '100', items: pairs.map((p) => ({ token: p.token, spender: p.spender, rawAllowance: state.allowance })), complete: true };
    },
    txReceipt: async () => state.tx,
  };
  const retrieval = createWalletDataRetrieval({ registry: createProviderRegistry([adapter]), timeoutMs: 2000 });
  const registry = createJobRegistry();
  registerProtectionJobTypesForApi(registry);
  const queue = createJobQueue({ prisma: api, registry });
  return {
    state,
    service: createProtectionService({ prisma: api, retrieval, queue, appUrl: 'http://localhost:3000' }),
    verifier: createVerifier({ prisma: wk, retrieval }),
  };
}

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  wk = new PrismaClient({ datasources: { db: { url: workerUrl } } });
  wallets = createWalletService({ prisma: api, retrieval: null });
});
beforeEach(async () => {
  if (skip) return;
  await clearDependents(owner);
  for (const t of ['monitoring_event', 'monitoring_run', 'job', 'user_session', 'auth_token', 'user_password', 'oauth_identity', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) {
    await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  }
  const verified = (n) => ({ data: { email: `${n}@example.com`, name: n, emailVerifiedAt: new Date() } });
  alice = { userId: (await api.user.create(verified('alice'))).id };
  bob = { userId: (await api.user.create(verified('bob'))).id };
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect(), wk?.$disconnect()]));

async function connectedWallet(w) {
  const wallet = await wallets.registerWatchOnly(alice, { address: ADDRESS, networks: ['ethereum'] });
  const c = await w.service.ownershipChallenge(alice, wallet.id);
  await w.service.verifyOwnership(alice, wallet.id, { challengeId: c.challengeId, signature: sign(c.message), connector: 'injected' });
  return wallet;
}

async function prepared(w) {
  const wallet = await connectedWallet(w);
  const g = await w.service.approvals(alice, wallet.id);
  const approval = g.networks[0].items[0];
  const action = await w.service.prepareRevocation(alice, { approvalId: approval.id, idempotencyKey: `key-${approval.id}` });
  return { wallet, approval, action };
}

test('ownership proof: wrong signer, reuse and another user are refused; a valid signature connects', { skip }, async () => {
  const w = world();
  const wallet = await wallets.registerWatchOnly(alice, { address: ADDRESS, networks: ['ethereum'] });
  const c = await w.service.ownershipChallenge(alice, wallet.id);
  assert.match(c.message, new RegExp(ADDRESS));
  await assert.rejects(w.service.verifyOwnership(alice, wallet.id, { challengeId: c.challengeId, signature: sign(c.message, Buffer.alloc(32, 7)), connector: 'injected' }), /different wallet/);
  await assert.rejects(w.service.verifyOwnership(bob, wallet.id, { challengeId: c.challengeId, signature: sign(c.message), connector: 'injected' }), /not found/i);
  const ok = await w.service.verifyOwnership(alice, wallet.id, { challengeId: c.challengeId, signature: sign(c.message), connector: 'injected' });
  assert.equal(ok.accessType, 'connected');
  await assert.rejects(w.service.verifyOwnership(alice, wallet.id, { challengeId: c.challengeId, signature: sign(c.message), connector: 'injected' }), /already used/);
  const stored = await owner.$queryRawUnsafe('SELECT count(*)::int AS n FROM wallet_connection WHERE status = $1::wallet_connection_status', 'connected');
  assert.equal(stored[0].n, 1);
});

test('a watch-only wallet cannot prepare a revocation, in the service or the database', { skip }, async () => {
  const w = world();
  const wallet = await wallets.registerWatchOnly(alice, { address: ADDRESS, networks: ['ethereum'] });
  const g = await w.service.approvals(alice, wallet.id);
  assert.equal(g.connected, false);
  const approvalId = g.networks[0].items[0].id;
  await assert.rejects(w.service.prepareRevocation(alice, { approvalId, idempotencyKey: 'watch-only-key-0001' }), /Connect this wallet/);
  const wn = await owner.walletNetwork.findFirst({ where: { walletId: wallet.id } });
  const intent = canonicalIntent({ chainId: '1', data: revokeCalldata(SPENDER), from: ADDRESS, to: TOKEN, value: '0' });
  await assert.rejects(
    api.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('cupa.actor', 'user', true)`;
      await tx.protectiveAction.create({ data: { walletNetworkId: wn.id, approvalId, actionType: 'evm_approval_revocation', status: 'prepared', payload: {}, payloadHash: 'a'.repeat(64), preview: {}, idempotencyKey: 'direct-insert-0001', preparedIntent: intent } });
    }),
    /connected, active wallet/,
  );
});

test('approval guardian reads the allowance on-chain and stores what it read', { skip }, async () => {
  const w = world();
  const wallet = await connectedWallet(w);
  let g = await w.service.approvals(alice, wallet.id);
  assert.equal(g.connected, true);
  assert.equal(g.networks[0].items[0].state, 'active');
  assert.equal(g.networks[0].items[0].blockRef, '100');
  w.state.allowanceDown = true;
  g = await w.service.approvals(alice, wallet.id);
  assert.equal(g.networks[0].items[0].state, 'unknown', 'an unread allowance is unknown, never revoked');
  assert.equal(g.networks[0].allowanceRead.status, 'unavailable');
  await assert.rejects(w.service.approvals(bob, wallet.id), /not found/i);
});

test('prepare: fresh read required, idempotent by key, one open action per approval, no prepare when already zero', { skip }, async () => {
  const w = world();
  const { approval, action } = await prepared(w);
  assert.equal(action.status, 'prepared');
  assert.equal(action.preparedIntent, canonicalIntent({ chainId: '1', data: revokeCalldata(SPENDER), from: ADDRESS, to: TOKEN, value: '0' }));
  assert.equal(action.preview.parameters.amount, '0');
  const again = await w.service.prepareRevocation(alice, { approvalId: approval.id, idempotencyKey: `key-${approval.id}` });
  assert.equal(again.id, action.id);
  const other = await w.service.prepareRevocation(alice, { approvalId: approval.id, idempotencyKey: 'a-different-key-0001' });
  assert.equal(other.id, action.id, 'the open action is returned, not a second one');
  await w.service.cancel(alice, action.id);
  w.state.allowance = '0';
  await assert.rejects(w.service.prepareRevocation(alice, { approvalId: approval.id, idempotencyKey: 'after-zero-key-0001' }), /already zero/);
  w.state.allowanceDown = true;
  await assert.rejects(w.service.prepareRevocation(alice, { approvalId: approval.id, idempotencyKey: 'when-down-key-0001' }), /could not be read/);
  await assert.rejects(w.service.prepareRevocation(bob, { approvalId: approval.id, idempotencyKey: 'bob-tries-key-0001' }), /not found/i);
});

test('lifecycle: present, submit, verify; events written by the database with the actor', { skip }, async () => {
  const w = world();
  const { action } = await prepared(w);
  const shown = await w.service.present(alice, action.id);
  assert.equal(shown.transaction.data, revokeCalldata(SPENDER));
  assert.equal(shown.transaction.value, '0x0');
  const sub = await w.service.recordSubmission(alice, action.id, { txHash: HASH });
  assert.equal(sub.status, 'verification_pending');
  const job = await owner.job.findFirst({ where: { dedupKey: `protective.verify:${action.id}` } });
  assert.ok(job, 'verification queued');

  w.state.tx = { found: true, tx: { chainId: '1', from: ADDRESS, to: TOKEN, value: '0', data: revokeCalldata(SPENDER), blockNumber: '101' }, receipt: { status: 'success', blockNumber: '101' } };
  await w.verifier.verify({ actionId: action.id });
  const done = await w.service.action(alice, action.id);
  assert.equal(done.status, 'verified_successful');
  assert.equal(done.payloadMismatch, false, 'computed by the database');
  assert.deepEqual(done.events.map((e) => [e.to, e.actor]), [
    ['prepared', 'user'], ['presented', 'user'], ['submitted_by_owner', 'user'], ['verification_pending', 'user'], ['verified_successful', 'system'],
  ]);
  await assert.rejects(w.service.cancel(alice, action.id), /unsent/);
  await assert.rejects(w.service.action(bob, action.id), /not found/i);
});

test('a mismatched transaction ends verified_failed and the database flags the mismatch', { skip }, async () => {
  const w = world();
  const { action } = await prepared(w);
  await w.service.present(alice, action.id);
  await w.service.recordSubmission(alice, action.id, { txHash: HASH });
  w.state.tx = { found: true, tx: { chainId: '1', from: ADDRESS, to: TOKEN, value: '0', data: revokeCalldata(TOKEN), blockNumber: '101' }, receipt: { status: 'success', blockNumber: '101' } };
  await w.verifier.verify({ actionId: action.id });
  const row = await owner.protectiveAction.findUnique({ where: { id: action.id } });
  assert.equal(row.status, 'verified_failed');
  assert.equal(row.payloadMismatch, true);
  assert.notEqual(row.submittedPayloadHash, row.preparedIntentHash);
});

test('database guards: no skipped steps, no API verification, no event writes, no forged hashes, immutable payload', { skip }, async () => {
  const w = world();
  const { action } = await prepared(w);
  const asUser = (client, fn) => client.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('cupa.actor', 'user', true)`;
    return fn(tx);
  });
  // prepared -> submitted_by_owner skips the owner seeing it.
  await assert.rejects(asUser(api, (tx) => tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'submitted_by_owner', txHash: HASH } })), /cannot move/);
  // The API role cannot record a verification outcome.
  await assert.rejects(asUser(api, (tx) => tx.protectiveAction.update({ where: { id: action.id }, data: { verifiedAt: new Date() } })), /permission denied/);
  // No runtime role writes events directly.
  await assert.rejects(api.protectiveActionEvent.create({ data: { protectiveActionId: action.id, toStatus: 'verified_successful', actor: 'system', occurredAt: new Date() } }), /permission denied/);
  await assert.rejects(wk.protectiveActionEvent.create({ data: { protectiveActionId: action.id, toStatus: 'verified_successful', actor: 'system', occurredAt: new Date() } }), /permission denied/);
  // A missing actor rolls back the change.
  await assert.rejects(api.protectiveAction.update({ where: { id: action.id }, data: { status: 'presented' } }), /cupa.actor/);
  assert.equal((await owner.protectiveAction.findUnique({ where: { id: action.id } })).status, 'prepared');
  // The prepared payload cannot change, even for the owner role.
  await assert.rejects(owner.protectiveAction.update({ where: { id: action.id }, data: { preparedIntent: action.preparedIntent.replace('"value":"0"', '"value":"1"') } }), /immutable/);
  // Supplied hashes are overwritten by the database.
  await owner.$executeRawUnsafe(`SELECT set_config('cupa.actor', 'system', false)`);
  await owner.$executeRawUnsafe(`UPDATE protective_action SET prepared_intent_hash = 'forged', updated_at = now() WHERE id = '${action.id}'`);
  await owner.$executeRawUnsafe(`SELECT set_config('cupa.actor', '', false)`);
  const row = await owner.protectiveAction.findUnique({ where: { id: action.id } });
  assert.match(row.preparedIntentHash, /^[0-9a-f]{64}$/);
  // A signature-like key can never be stored in the evidence.
  await asUser(api, (tx) => tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'presented' } }));
  await asUser(api, (tx) => tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'submitted_by_owner', txHash: HASH } }));
  await asUser(api, (tx) => tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'verification_pending' } }));
  await assert.rejects(
    wk.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('cupa.actor', 'system', true)`;
      await tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'unverified', verifiedAt: new Date(), submittedTxDetails: { raw: '0x00' } } });
    }),
    /protective_action_tx_details_safe/,
  );
  // verified_successful without a match and success is impossible.
  await assert.rejects(
    wk.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('cupa.actor', 'system', true)`;
      await tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'verified_successful', verifiedAt: new Date() } });
    }),
    /protective_action_successful/,
  );
});
