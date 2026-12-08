import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ed25519 } from '@noble/curves/ed25519.js';
import { base58Decode } from '../src/modules/wallets/address.js';
import { IntentError } from '../src/modules/protection/intent.js';
import {
  base58Encode, buildRevokeTransaction, COMPUTE_BUDGET_PROGRAM, intentFromTransaction, revokeIntent, solanaCanonicalIntent, verifySolanaSignature,
} from '../src/modules/protection/solana.js';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '../src/modules/wallets/providers/solana-token.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/solana/${n}.json`, import.meta.url), 'utf8'));
// Live mainnet data (8 December 2026): this owner's token account has an active delegate.
const OWNER = '7D1z3tgDKA7vMKHwbhw5YchNP8Af5xuvXNJ5fMpQo5Sz';
const ACCOUNT = fx('token-accounts-delegated').result.value[0].pubkey;
const BLOCKHASH = fx('v1-tx').result.transaction.message.recentBlockhash;

test('base58 round-trips keys, including leading zero bytes', () => {
  for (const k of [OWNER, ACCOUNT, TOKEN_PROGRAM, '11111111111111111111111111111111']) assert.equal(base58Encode(base58Decode(k)), k);
});

test('canonical intent: fixed key order, no blockhash, invalid keys refused', () => {
  const i = solanaCanonicalIntent(revokeIntent({ tokenAccount: ACCOUNT, owner: OWNER, programId: TOKEN_PROGRAM }));
  assert.equal(i, `{"accounts":["${ACCOUNT}","${OWNER}"],"cluster":"mainnet-beta","data":"05","feePayer":"${OWNER}","programId":"${TOKEN_PROGRAM}"}`);
  assert.throws(() => revokeIntent({ tokenAccount: ACCOUNT, owner: OWNER, programId: COMPUTE_BUDGET_PROGRAM }), IntentError);
  assert.throws(() => solanaCanonicalIntent({ programId: TOKEN_PROGRAM, accounts: ['0xabc'], data: '05', feePayer: OWNER }), IntentError);
  assert.throws(() => solanaCanonicalIntent({ programId: TOKEN_PROGRAM, accounts: [ACCOUNT], data: '0X5', feePayer: OWNER }), IntentError);
});

test('unsigned revoke transaction: one empty signature slot, owner first, Revoke on the token account', () => {
  const { transaction, message } = buildRevokeTransaction({ owner: OWNER, tokenAccount: ACCOUNT, programId: TOKEN_PROGRAM, blockhash: BLOCKHASH });
  assert.equal(transaction[0], 1, 'one signature');
  assert.ok(transaction.subarray(1, 65).every((b) => b === 0), 'the signature slot is empty: CUPA never signs');
  assert.deepEqual([...message.subarray(0, 4)], [1, 0, 1, 3]);
  assert.equal(base58Encode(message.subarray(4, 36)), OWNER);
  assert.equal(base58Encode(message.subarray(36, 68)), ACCOUNT);
  assert.equal(base58Encode(message.subarray(68, 100)), TOKEN_PROGRAM);
  assert.equal(base58Encode(message.subarray(100, 132)), BLOCKHASH);
  assert.deepEqual([...message.subarray(132)], [1, 2, 2, 1, 0, 1, 5]);
});

// The built transaction, as getTransaction (json) would return it once landed.
const landed = (programId, extra = []) => ({
  slot: 1,
  meta: { err: null, fee: 5000, loadedAddresses: { writable: [], readonly: [] } },
  transaction: {
    message: {
      accountKeys: [OWNER, ACCOUNT, programId, COMPUTE_BUDGET_PROGRAM, '11111111111111111111111111111111'],
      instructions: [{ programIdIndex: 3, accounts: [], data: base58Encode(Uint8Array.from([2, 0, 0, 1, 0])) }, { programIdIndex: 2, accounts: [1, 0], data: base58Encode(Uint8Array.from([5])) }, ...extra],
    },
  },
});

test('verification: the landed revoke matches the prepared intent; ComputeBudget is allowed', () => {
  const prepared = solanaCanonicalIntent(revokeIntent({ tokenAccount: ACCOUNT, owner: OWNER, programId: TOKEN_2022_PROGRAM }));
  const r = intentFromTransaction(landed(TOKEN_2022_PROGRAM));
  assert.equal(r.intent, prepared);
  assert.equal(r.computeBudgetInstructions, 1);
  assert.equal(r.failed, false);
});

test('verification: an extra instruction, a different program or a failed result never verifies', () => {
  const prepared = solanaCanonicalIntent(revokeIntent({ tokenAccount: ACCOUNT, owner: OWNER, programId: TOKEN_PROGRAM }));
  const extra = intentFromTransaction(landed(TOKEN_PROGRAM, [{ programIdIndex: 4, accounts: [0, 1], data: base58Encode(Uint8Array.from([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0])) }]));
  assert.notEqual(extra.intent, prepared, 'a transfer beside the revoke is a mismatch');
  assert.equal(extra.extraInstructions, 1);
  assert.notEqual(intentFromTransaction(landed(TOKEN_2022_PROGRAM)).intent, prepared);
  const failed = landed(TOKEN_PROGRAM);
  failed.meta.err = { InstructionError: [1, 'Custom'] };
  assert.equal(intentFromTransaction(failed).failed, true);
  assert.throws(() => intentFromTransaction({ transaction: { message: { accountKeys: [OWNER], instructions: [{ programIdIndex: 9, accounts: [] }] } }, meta: { err: null } }), IntentError);
});

test('verification reads a real mainnet transaction, including v0 loaded addresses', () => {
  const t = fx('approve-tx').result;
  const r = intentFromTransaction(t);
  const parsed = JSON.parse(r.intent);
  assert.equal(parsed.feePayer, t.transaction.message.accountKeys[0]);
  assert.equal(parsed.cluster, 'mainnet-beta');
  assert.equal(typeof r.failed, 'boolean');
});

// RFC 8032 section 7.1, TEST 2: a published ed25519 vector, message 0x72 ("r").
const RFC_PUB = base58Encode(Buffer.from('3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c', 'hex'));
const RFC_SIG = Buffer.from('92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00', 'hex');

test('ownership: the RFC 8032 vector verifies as base64 and base58; tampering fails', () => {
  assert.equal(verifySolanaSignature('r', RFC_SIG.toString('base64'), RFC_PUB), true);
  assert.equal(verifySolanaSignature('r', base58Encode(RFC_SIG), RFC_PUB), true);
  assert.equal(verifySolanaSignature('R', RFC_SIG.toString('base64'), RFC_PUB), false);
  assert.equal(verifySolanaSignature('r', RFC_SIG.toString('base64'), OWNER), false, 'another key');
  assert.equal(verifySolanaSignature('r', 'not-a-signature', RFC_PUB), false);
  assert.equal(verifySolanaSignature('r', Buffer.alloc(64).toString('base64'), RFC_PUB), false);
});

test('ownership: a signMessage signature over the challenge text verifies only for its own key', () => {
  // A throwaway test key, generated here. CUPA never sees a user key.
  const sk = ed25519.utils.randomSecretKey();
  const pub = base58Encode(ed25519.getPublicKey(sk));
  const msg = 'localhost:3000 asks you to prove you control this wallet.\n\nWallet: x';
  const sig = Buffer.from(ed25519.sign(new TextEncoder().encode(msg), sk)).toString('base64');
  assert.equal(verifySolanaSignature(msg, sig, pub), true);
  assert.equal(verifySolanaSignature(`${msg} `, sig, pub), false);
});
