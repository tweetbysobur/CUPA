// Phase 8: canonical intent, ownership proof and verification outcomes. No database.
import assert from 'node:assert/strict';
import test from 'node:test';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { canonicalIntent, IntentError, revokeCalldata } from '../src/modules/protection/intent.js';
import { challengeMessage, recoverSigner } from '../src/modules/protection/ownership.js';
import { approvalState } from '../src/modules/protection/protection.service.js';
import { createVerifier, RetryLater } from '../src/modules/protection/verifier.js';
import { keccak256 } from '../src/modules/wallets/keccak.js';

const TOKEN = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const SPENDER = '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45';
const OWNER = '0x2c7536e3605d9c16a7a3d7b1898e529396a65c23';
// Published web3.js vector: this key signs "Some data" to the signature below.
const KEY = Buffer.from('4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318', 'hex');
const SOME_DATA_SIG = '0xb91467e570a6466aa9e9876cbcd013baba02900b8979d43fe208a4a4f339f5fd6007e74cd82e037b800186422fc2da167c747ef045e5d18a5f5d4300f8e1a0291c';

function personalSign(message, key = KEY) {
  const body = Buffer.from(message, 'utf8');
  const h = Buffer.from(keccak256(Buffer.concat([Buffer.from(`\x19Ethereum Signed Message:\n${body.length}`), body])), 'hex');
  const sig = secp256k1.sign(h, key, { prehash: false, format: 'recovered' });
  return `0x${Buffer.from(sig.subarray(1)).toString('hex')}${(sig[0] + 27).toString(16)}`;
}

test('revocation calldata is approve(spender, 0)', () => {
  assert.equal(revokeCalldata(SPENDER), `0x095ea7b3000000000000000000000000${SPENDER.slice(2)}${'0'.repeat(64)}`);
  assert.throws(() => revokeCalldata('0x123'), IntentError);
});

test('canonical intent: fixed key order, lowercase, exact decimals, hex converted exactly', () => {
  const data = revokeCalldata(SPENDER);
  const prepared = canonicalIntent({ chainId: '1', data, from: OWNER, to: TOKEN, value: '0' });
  assert.equal(prepared, `{"chainId":"1","data":"${data}","from":"${OWNER}","to":"${TOKEN}","value":"0"}`);
  const submitted = canonicalIntent({ chainId: '0x1', data: data.toUpperCase().replace('0X', '0x'), from: OWNER.toUpperCase().replace('0X', '0x'), to: TOKEN, value: '0x0' });
  assert.equal(submitted, prepared);
  assert.equal(canonicalIntent({ chainId: 1, data: '0x', from: OWNER, to: TOKEN, value: '0xde0b6b3a7640000' }).endsWith('"value":"1000000000000000000"}'), true);
});

test('canonical intent: a missing or malformed field makes comparison impossible', () => {
  const ok = { chainId: '1', data: '0x', from: OWNER, to: TOKEN, value: '0' };
  for (const [k, v] of [['to', null], ['chainId', null], ['chainId', '0'], ['data', '0xabc'], ['from', 'nope'], ['value', '-1'], ['value', 1.5]]) {
    assert.throws(() => canonicalIntent({ ...ok, [k]: v }), IntentError, `${k}=${v}`);
  }
});

test('ownership: recovers the published vector and our own signatures; rejects junk', () => {
  assert.equal(recoverSigner('Some data', SOME_DATA_SIG), OWNER);
  const msg = challengeMessage({ appUrl: 'http://localhost:3000', address: OWNER, nonce: 'ab', issuedAt: 'x', expiresAt: 'y' });
  assert.match(msg, /does not send a transaction/);
  assert.equal(recoverSigner(msg, personalSign(msg)), OWNER);
  assert.notEqual(recoverSigner(`${msg} `, personalSign(msg)), OWNER, 'a different message recovers a different signer');
  assert.equal(recoverSigner(msg, '0x1234'), null);
  assert.equal(recoverSigner(msg, `${SOME_DATA_SIG.slice(0, -2)}05`), null);
});

test('approval state: zero is revoked, positive is active, unread is unknown, max-uint is unlimited', () => {
  assert.deepEqual(approvalState('0'), { state: 'revoked', amountRaw: '0', isUnlimited: false });
  assert.equal(approvalState('5').state, 'active');
  assert.equal(approvalState(null).state, 'unknown');
  assert.equal(approvalState((2n ** 256n - 1n).toString()).isUnlimited, true);
});

// The verifier against a fake store and a fake receipt source.
function harness(receipt) {
  const prepared = canonicalIntent({ chainId: '1', data: revokeCalldata(SPENDER), from: OWNER, to: TOKEN, value: '0' });
  const action = { id: 'a1', status: 'verification_pending', walletNetworkId: 'wn1', txHash: `0x${'ab'.repeat(32)}`, preparedIntent: prepared };
  let saved = null;
  const tx = { protectiveAction: { update: async ({ data }) => (saved = { ...action, ...data }) }, $queryRaw: async () => [{ a: '', d: '' }] };
  const prisma = {
    protectiveAction: { findUnique: async () => action },
    walletNetwork: { findUnique: async () => ({ wallet: { address: OWNER }, network: { id: 'ethereum', ecosystem: 'evm', chainId: 1n } }) },
    $transaction: async (fn) => fn(tx),
  };
  const retrieval = { retrieve: async () => ({ networks: [receipt] }) };
  return { verifier: createVerifier({ prisma, retrieval }), saved: () => saved };
}
const found = (tx, status) => ({ status: 'available', providerId: 'alchemy', retrievedAt: 't', data: { found: true, tx: { chainId: '1', from: OWNER, to: TOKEN, value: '0', data: revokeCalldata(SPENDER), blockNumber: '9', ...tx }, receipt: status === undefined ? null : { status, blockNumber: '9' } } });

test('verification: match and success is the only path to verified_successful', async () => {
  const h = harness(found({}, 'success'));
  await h.verifier.verify({ actionId: 'a1' });
  assert.equal(h.saved().status, 'verified_successful');
  assert.equal(h.saved().onchainStatus, 'succeeded');
});

test('verification: a different spender, target or value is verified_failed even if it succeeded', async () => {
  for (const change of [{ to: SPENDER }, { data: revokeCalldata(TOKEN) }, { value: '1' }, { chainId: '8453' }]) {
    const h = harness(found(change, 'success'));
    await h.verifier.verify({ actionId: 'a1' });
    assert.equal(h.saved().status, 'verified_failed', JSON.stringify(change));
    assert.notEqual(h.saved().submittedPayload, null);
  }
});

test('verification: reverted is failed; pending or not found retries, then ends unverified', async () => {
  const rev = harness(found({}, 'reverted'));
  await rev.verifier.verify({ actionId: 'a1' });
  assert.equal(rev.saved().status, 'verified_failed');
  const pending = harness(found({}));
  await assert.rejects(pending.verifier.verify({ actionId: 'a1' }), RetryLater);
  await pending.verifier.verify({ actionId: 'a1', finalAttempt: true });
  assert.equal(pending.saved().status, 'unverified');
  assert.equal(pending.saved().onchainStatus, null);
  const missing = harness({ status: 'available', providerId: 'alchemy', retrievedAt: 't', data: { found: false, tx: null, receipt: null } });
  await assert.rejects(missing.verifier.verify({ actionId: 'a1' }), RetryLater);
  await missing.verifier.verify({ actionId: 'a1', finalAttempt: true });
  assert.equal(missing.saved().status, 'unverified');
  assert.equal(missing.saved().submittedPayload, null);
  const down = harness({ status: 'unavailable', reason: 'provider_timeout', providerId: 'alchemy', retrievedAt: null, data: null });
  await assert.rejects(down.verifier.verify({ actionId: 'a1' }), RetryLater);
});

test('verification: a contract-creation transaction (no to) cannot be compared and is unverified', async () => {
  const h = harness(found({ to: null }, 'success'));
  await h.verifier.verify({ actionId: 'a1' });
  assert.equal(h.saved().status, 'unverified');
  assert.equal(h.saved().submittedPayload, null);
  assert.equal(h.saved().submittedTxDetails.canonicalisationError, 'to');
});
