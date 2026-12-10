// Phase 8 against real PostgreSQL with every migration and grants script applied.
// The API service runs as cupa_api, the verifier as cupa_worker. Providers are fakes.
// Skipped unless all three URLs are set. Never point them at a shared or production database.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { ed25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { clearDependents } from './cleanup.js';
import { createJobQueue } from '../../src/infrastructure/queue/job-queue.js';
import { createJobRegistry } from '../../src/infrastructure/queue/job-registry.js';
import { registerProtectionJobTypesForApi } from '../../src/modules/protection/jobs.js';
import { canonicalIntent, revokeCalldata } from '../../src/modules/protection/intent.js';
import { base58Encode, solanaCanonicalIntent } from '../../src/modules/protection/solana.js';
import { createProtectionService } from '../../src/modules/protection/protection.service.js';
import { createVerifier } from '../../src/modules/protection/verifier.js';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { readOnlyApprovals } from '../../src/modules/investigator/wiring.js';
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
    retrieval,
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

// ---- Solana: ed25519 ownership proof and SPL Token Revoke ----
// Keys here are throwaway test keys generated for this run. The fake chain answers in the
// shapes of the live fixtures (tests/fixtures/solana). CUPA never sees a user's key.

const SOL_SK = ed25519.utils.randomSecretKey();
const SOL_OWNER = base58Encode(ed25519.getPublicKey(SOL_SK));
const SOL_ACCOUNT = base58Encode(ed25519.getPublicKey(ed25519.utils.randomSecretKey()));
const SOL_DELEGATE = base58Encode(ed25519.getPublicKey(ed25519.utils.randomSecretKey()));
const SOL_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const BLOCKHASH = 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N';
const SOL_SIG = base58Encode(Buffer.alloc(64, 7));
const solSign = (message) => Buffer.from(ed25519.sign(new TextEncoder().encode(message), SOL_SK)).toString('base64');

function solWorld() {
  const state = { delegate: SOL_DELEGATE, tokenDown: false, tx: null, blockHeight: 100 };
  const adapter = {
    id: 'fake',
    coverage: { 'solana-mainnet': ['token_accounts', 'latest_blockhash', 'solana_tx'] },
    tokenAccounts: async () => {
      if (state.tokenDown) throw new Error('down');
      return {
        slot: 500,
        items: [{ tokenAccount: SOL_ACCOUNT, program: 'spl-token', programId: TOKEN_PROGRAM, mint: SOL_MINT, owner: SOL_OWNER, rawAmount: '1000', decimals: 6, state: 'initialized', isNative: false, delegate: state.delegate, delegatedAmount: state.delegate ? '1000' : null, closeAuthority: null, extensions: [] }],
        mints: {},
        malformedRows: 0,
        complete: true,
      };
    },
    latestBlockhash: async () => ({ blockhash: BLOCKHASH, lastValidBlockHeight: 150, slot: 501, complete: true }),
    solanaTx: async () => ({ found: state.tx !== null, tx: state.tx, blockHeight: state.blockHeight, complete: true }),
  };
  const retrieval = createWalletDataRetrieval({ registry: createProviderRegistry([adapter]), timeoutMs: 2000 });
  const registry = createJobRegistry();
  registerProtectionJobTypesForApi(registry);
  const queue = createJobQueue({ prisma: api, registry });
  return { state, service: createProtectionService({ prisma: api, retrieval, queue, appUrl: 'http://localhost:3000' }), verifier: createVerifier({ prisma: wk, retrieval }) };
}

// The landed transaction as getTransaction (json) returns it.
const landedRevoke = ({ programIndex = 2, extra = [], err = null } = {}) => ({
  slot: 600,
  blockTime: 1765180000,
  meta: { err, fee: 5000, loadedAddresses: { writable: [], readonly: [] } },
  transaction: { message: { accountKeys: [SOL_OWNER, SOL_ACCOUNT, TOKEN_PROGRAM, '11111111111111111111111111111111'], instructions: [{ programIdIndex: programIndex, accounts: [1, 0], data: '6' }, ...extra] } },
});

async function solConnected(w) {
  const wallet = await wallets.registerWatchOnly(alice, { address: SOL_OWNER, networks: ['solana-mainnet'] });
  const c = await w.service.ownershipChallenge(alice, wallet.id);
  await w.service.verifyOwnership(alice, wallet.id, { challengeId: c.challengeId, signature: solSign(c.message), connector: 'wallet_standard' });
  return wallet;
}

test('solana ownership: an ed25519 signature by the wallet key connects it; another key or connector is refused', { skip }, async () => {
  const w = solWorld();
  const wallet = await wallets.registerWatchOnly(alice, { address: SOL_OWNER, networks: ['solana-mainnet'] });
  const c = await w.service.ownershipChallenge(alice, wallet.id);
  const other = ed25519.utils.randomSecretKey();
  const forged = Buffer.from(ed25519.sign(new TextEncoder().encode(c.message), other)).toString('base64');
  await assert.rejects(w.service.verifyOwnership(alice, wallet.id, { challengeId: c.challengeId, signature: forged, connector: 'wallet_standard' }), (e) => e.details?.[0]?.code === 'INVALID_SIGNATURE');
  await assert.rejects(w.service.verifyOwnership(alice, wallet.id, { challengeId: c.challengeId, signature: solSign(c.message), connector: 'injected' }), (e) => e.details?.[0]?.code === 'INVALID_CONNECTOR');
  const r = await w.service.verifyOwnership(alice, wallet.id, { challengeId: c.challengeId, signature: solSign(c.message), connector: 'wallet_standard' });
  assert.equal(r.accessType, 'connected');
  await assert.rejects(w.service.verifyOwnership(alice, wallet.id, { challengeId: c.challengeId, signature: solSign(c.message), connector: 'wallet_standard' }), (e) => e.code === 'CHALLENGE_USED');
});

test('solana revoke: delegate listed, prepared from a fresh read, opened with a fresh blockhash, verified on-chain', { skip }, async () => {
  const w = solWorld();
  const wallet = await solConnected(w);
  const g = await w.service.approvals(alice, wallet.id);
  assert.equal(g.ecosystem, 'solana');
  const item = g.networks[0].items[0];
  assert.equal(item.kind, 'delegate');
  assert.equal(item.spender.address, SOL_DELEGATE);
  assert.equal(item.token.mint, SOL_MINT);

  const a = await w.service.prepareRevocation(alice, { approvalId: item.id, idempotencyKey: 'sol-revoke-key-0001' });
  assert.equal(a.actionType, 'solana_delegate_revocation');
  assert.equal(a.preparedIntent, solanaCanonicalIntent({ programId: TOKEN_PROGRAM, accounts: [SOL_ACCOUNT, SOL_OWNER], data: '05', feePayer: SOL_OWNER }));
  assert.equal(a.preview.function, 'Revoke');

  const p = await w.service.present(alice, a.id);
  assert.equal(p.transaction.kind, 'solana');
  const bytes = Buffer.from(p.transaction.transactionBase64, 'base64');
  assert.ok(bytes.subarray(1, 65).every((b) => b === 0), 'unsigned');
  assert.equal(p.transaction.lastValidBlockHeight, 150);

  await assert.rejects(w.service.recordSubmission(alice, a.id, { txHash: `0x${'ab'.repeat(32)}` }), (e) => e.details?.[0]?.code === 'INVALID_TX_HASH');
  const s = await w.service.recordSubmission(alice, a.id, { txHash: SOL_SIG });
  assert.equal(s.status, 'verification_pending');
  assert.equal(s.txHash, SOL_SIG, 'base58 signature kept exactly');

  w.state.tx = landedRevoke();
  w.state.delegate = null; // the chain after the revoke
  const v = await w.verifier.verify({ actionId: a.id });
  assert.equal(v.status, 'verified_successful');
  const after = (await owner.protectiveAction.findUnique({ where: { id: a.id } })).submittedTxDetails.stateAfter;
  assert.deepEqual([after.read, after.delegate, after.slot], ['completed', null, 500], 'token account re-read after the revoke');
  assert.equal(v.payloadMismatch, false);
  const row = await owner.protectiveAction.findUnique({ where: { id: a.id } });
  assert.equal(row.submittedPayloadHash, row.preparedIntentHash);
  const ev = await owner.protectiveActionEvent.findMany({ where: { protectiveActionId: a.id }, orderBy: { occurredAt: 'asc' } });
  assert.equal(ev.find((e) => e.toStatus === 'presented').detail.lastValidBlockHeight, 150);
});

test('solana revoke: an extra instruction is verified_failed; an expired blockhash ends unverified; a failed tx is verified_failed', { skip }, async () => {
  const w = solWorld();
  const wallet = await solConnected(w);
  const run = async (key, tx, blockHeight = 100) => {
    w.state.delegate = SOL_DELEGATE;
    const item = (await w.service.approvals(alice, wallet.id)).networks[0].items.find((i) => i.state === 'active');
    const a = await w.service.prepareRevocation(alice, { approvalId: item.id, idempotencyKey: key });
    await w.service.present(alice, a.id);
    await w.service.recordSubmission(alice, a.id, { txHash: SOL_SIG });
    w.state.tx = tx;
    w.state.blockHeight = blockHeight;
    return w.verifier.verify({ actionId: a.id });
  };
  const drain = await run('sol-revoke-key-0002', landedRevoke({ extra: [{ programIdIndex: 3, accounts: [0, 1], data: '3Bxs4Bc3VYuGVB19' }] }));
  assert.equal(drain.status, 'verified_failed');
  assert.equal(drain.payloadMismatch, true);
  const expired = await run('sol-revoke-key-0003', null, 151);
  assert.equal(expired.status, 'unverified');
  assert.match(expired.submittedTxDetails.reason, /expired/);
  const failed = await run('sol-revoke-key-0004', landedRevoke({ err: { InstructionError: [0, { Custom: 4 }] } }));
  assert.equal(failed.status, 'verified_failed');
  assert.equal(failed.onchainStatus, 'reverted');
});

test('solana revoke: refused without a delegate, for a watch-only wallet, and when the read is down', { skip }, async () => {
  const w = solWorld();
  const watch = await wallets.registerWatchOnly(alice, { address: SOL_OWNER, networks: ['solana-mainnet'] });
  const item = (await w.service.approvals(alice, watch.id)).networks[0].items[0];
  await assert.rejects(w.service.prepareRevocation(alice, { approvalId: item.id, idempotencyKey: 'sol-revoke-key-0005' }), (e) => e.code === 'WALLET_NOT_CONNECTED');
  const c = await w.service.ownershipChallenge(alice, watch.id);
  await w.service.verifyOwnership(alice, watch.id, { challengeId: c.challengeId, signature: solSign(c.message), connector: 'wallet_standard' });
  w.state.tokenDown = true;
  await assert.rejects(w.service.prepareRevocation(alice, { approvalId: item.id, idempotencyKey: 'sol-revoke-key-0006' }), (e) => e.status === 503 || e.code === 'SERVICE_UNAVAILABLE');
  w.state.tokenDown = false;
  w.state.delegate = null;
  await assert.rejects(w.service.prepareRevocation(alice, { approvalId: item.id, idempotencyKey: 'sol-revoke-key-0007' }), (e) => e.code === 'ALREADY_REVOKED');
  const after1 = (await w.service.approvals(alice, watch.id)).networks[0].items[0];
  assert.equal(after1.state, 'revoked', 'a complete read without the delegate records it as revoked');
});

test('solana database rules: a delegate row needs base58 addresses and a mint; EVM rows cannot carry a mint', { skip }, async () => {
  const wallet = await wallets.registerWatchOnly(alice, { address: SOL_OWNER, networks: ['solana-mainnet'] });
  const wn = await owner.walletNetwork.findFirst({ where: { walletId: wallet.id } });
  const row = (over) => owner.approval.create({ data: { walletNetworkId: wn.id, networkId: wn.networkId, ecosystem: 'solana', tokenAddress: SOL_ACCOUNT, tokenMint: SOL_MINT, spender: SOL_DELEGATE, kind: 'delegate', amountRaw: '1', state: 'active', coverage: 'complete', source: 'alchemy', retrievedAt: new Date(), ...over } });
  await assert.rejects(row({ spender: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45' }), /approval_solana_addresses/);
  await assert.rejects(row({ tokenMint: null }), /approval_solana_addresses/);
  await assert.rejects(row({ kind: 'allowance' }), /approval_kind_matches_ecosystem/);
  const ok = await row({});
  await assert.rejects(owner.approval.update({ where: { id: ok.id }, data: { tokenMint: 'So11111111111111111111111111111111111111112' } }), /immutable/);
});

test('the Investigator approvals read runs under the worker role, stores nothing and shows the on-chain allowance', { skip }, async () => {
  const w = world();
  const wallet = await wallets.registerWatchOnly(alice, { address: ADDRESS, networks: ['ethereum'] });
  const investigatorView = createProtectionService({ prisma: readOnlyApprovals(wk), retrieval: w.retrieval });
  const g = await investigatorView.approvals(alice, wallet.id);
  assert.equal(g.networks[0].items.length, 1);
  assert.equal(g.networks[0].items[0].state, 'active');
  assert.equal(g.networks[0].allowanceRead.status, 'available');
  assert.equal((await owner.approval.count()), 0);
  // The same read through the plain worker client is refused by the database, which is why the wrapper exists.
  const plain = createProtectionService({ prisma: wk, retrieval: w.retrieval });
  await assert.rejects(() => plain.approvals(alice, wallet.id), /permission denied/i);
  assert.equal((await owner.approval.count()), 0);
});
