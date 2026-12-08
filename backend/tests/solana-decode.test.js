import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { base58Encode, buildRevokeTransaction } from '../src/modules/protection/solana.js';
import {
  decodeInstructions, parseTransaction, resolveAccounts, SolanaDecodeError, solanaConfirmedFacts, solanaOutflows, SYSTEM_PROGRAM, transactionBytes,
} from '../src/modules/safe-trade/solana-decode.js';
import { TOKEN_PROGRAM } from '../src/modules/wallets/providers/solana-token.js';

// Real mainnet transactions (8 December 2026): raw bytes plus the node's own jsonParsed view.
const TXS = JSON.parse(readFileSync(new URL('./fixtures/solana/safe-trade-txs.json', import.meta.url), 'utf8'));
const tablesOf = (c) => Object.fromEntries((c.tableKeys ?? []).map((k, i) => [k, c.tables.value[i].data.parsed.info.addresses]));

for (const name of ['approve', 'legacyTransfer', 'v0Lookup']) {
  test(`real ${name} transaction: accounts, signer and writable flags match the node exactly`, () => {
    const c = TXS[name];
    const parsed = parseTransaction(transactionBytes(c.raw));
    const accounts = resolveAccounts(parsed, tablesOf(c));
    const node = c.parsed.transaction.message.accountKeys;
    assert.deepEqual(accounts.map((a) => a.key), node.map((k) => k.pubkey));
    assert.deepEqual(accounts.map((a) => a.signer), node.map((k) => k.signer));
    assert.deepEqual(accounts.map((a) => a.writable), node.map((k) => k.writable));
    assert.equal(parsed.recentBlockhash, c.parsed.transaction.message.recentBlockhash);
    const ixs = decodeInstructions(parsed, accounts);
    assert.deepEqual(ixs.map((i) => i.programId), c.parsed.transaction.message.instructions.map((i) => i.programId));
  });
}

test('real legacy transfer: the System Transfer decodes to the same lamports and accounts as the node', () => {
  const c = TXS.legacyTransfer;
  const parsed = parseTransaction(transactionBytes(c.raw));
  const ixs = decodeInstructions(parsed, resolveAccounts(parsed));
  const nodeIx = c.parsed.transaction.message.instructions.find((i) => i.program === 'system' && i.parsed?.type === 'transfer');
  const mine = ixs.find((i) => i.programId === SYSTEM_PROGRAM && i.instruction === 'Transfer');
  assert.equal(mine.args.lamports, String(nodeIx.parsed.info.lamports));
  assert.equal(mine.args.from, nodeIx.parsed.info.source);
  assert.equal(mine.args.to, nodeIx.parsed.info.destination);
  const out = solanaOutflows(ixs, nodeIx.parsed.info.source);
  assert.ok(out.some((o) => o.kind === 'SOL' && o.lamports === String(nodeIx.parsed.info.lamports)));
});

test('real v0 transaction: without its lookup table, those accounts stay unresolved rather than guessed', () => {
  const c = TXS.v0Lookup;
  const parsed = parseTransaction(transactionBytes(c.raw));
  assert.equal(parsed.version, 0);
  const accounts = resolveAccounts(parsed, {});
  assert.ok(accounts.some((a) => a.fromLookup && a.key === null));
});

const OWNER = '9VVqfXgHahk6vv2JaoT6DJHodZhCLzQvMue4h8dzWNk7';
const ACC = 'J4j6EyR4huKcWoVisjMn5zQh57p1DaLQ6XwyvWdSRLw4';
const ATTACKER = 'GYFk8mgxw2M8uWLrL1hCfYDMLfAZLDH2VEzcrBoJwgue';
const BLOCKHASH = 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N';

// A one-instruction transaction with the owner as the only signer, built byte by byte.
function oneIx({ program, accounts, data }) {
  const keys = [OWNER, ...accounts.filter((k) => k !== OWNER), program];
  const idx = (k) => keys.indexOf(k);
  const keyBytes = keys.flatMap((k) => [...Buffer.from(require58(k))]);
  const message = [1, 0, 1, keys.length, ...keyBytes, ...require58(BLOCKHASH), 1, idx(program), accounts.length, ...accounts.map(idx), data.length, ...data];
  return Buffer.from([1, ...new Array(64).fill(0), ...message]).toString('base64');
}
function require58(k) {
  const B = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n = 0n;
  for (const ch of k) n = n * 58n + BigInt(B.indexOf(ch));
  const out = [];
  while (n > 0n) {
    out.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  while (out.length < 32) out.unshift(0);
  return out;
}
const decodeAll = (b64, wallet = OWNER) => {
  const parsed = parseTransaction(transactionBytes(b64));
  const accounts = resolveAccounts(parsed);
  const ixs = decodeInstructions(parsed, accounts);
  return { ixs, facts: solanaConfirmedFacts(ixs, accounts, wallet) };
};

test('drain pattern: SetAuthority AccountOwner on your token account is a confirmed high finding', () => {
  const data = [6, 2, 1, ...require58(ATTACKER)];
  const { ixs, facts } = decodeAll(oneIx({ program: TOKEN_PROGRAM, accounts: [ACC, OWNER], data }));
  assert.equal(ixs[0].instruction, 'SetAuthority');
  assert.equal(ixs[0].args.authorityType, 'AccountOwner');
  assert.equal(ixs[0].args.newAuthority, ATTACKER);
  assert.equal(facts[0].severity, 'high');
  assert.match(facts[0].title, /Hands ownership/);
});

test('drain pattern: System Assign of your own account is a confirmed high finding', () => {
  const data = [1, 0, 0, 0, ...require58(ATTACKER)];
  const { facts } = decodeAll(oneIx({ program: SYSTEM_PROGRAM, accounts: [OWNER], data }));
  assert.equal(facts[0].severity, 'high');
  assert.match(facts[0].title, /Reassigns your account/);
});

test('Approve: maximum amount is medium, a bounded amount is low; Revoke and CloseAccount to yourself raise nothing', () => {
  const max = [4, 255, 255, 255, 255, 255, 255, 255, 255];
  const ten = [4, 10, 0, 0, 0, 0, 0, 0, 0];
  assert.equal(decodeAll(oneIx({ program: TOKEN_PROGRAM, accounts: [ACC, ATTACKER, OWNER], data: max })).facts[0].severity, 'medium');
  const t = decodeAll(oneIx({ program: TOKEN_PROGRAM, accounts: [ACC, ATTACKER, OWNER], data: ten }));
  assert.equal(t.facts[0].severity, 'low');
  assert.equal(t.ixs[0].args.amount, '10');
  assert.equal(decodeAll(oneIx({ program: TOKEN_PROGRAM, accounts: [ACC, OWNER], data: [5] })).facts.length, 0);
  assert.equal(decodeAll(oneIx({ program: TOKEN_PROGRAM, accounts: [ACC, OWNER, OWNER], data: [9] })).facts.length, 0);
  assert.equal(decodeAll(oneIx({ program: TOKEN_PROGRAM, accounts: [ACC, ATTACKER, OWNER], data: [9] })).facts[0].severity, 'medium');
});

test('an unknown program is reported as not decoded, never as safe', () => {
  const { ixs, facts } = decodeAll(oneIx({ program: ATTACKER, accounts: [ACC], data: [1, 2, 3] }));
  assert.equal(ixs[0].known, false);
  assert.match(facts[0].title, /cannot decode/);
});

test('the revoke CUPA itself builds decodes as one Revoke', () => {
  const { transaction } = buildRevokeTransaction({ owner: OWNER, tokenAccount: ACC, programId: TOKEN_PROGRAM, blockhash: BLOCKHASH });
  const { ixs, facts } = decodeAll(Buffer.from(transaction).toString('base64'));
  assert.deepEqual(ixs.map((i) => i.instruction), ['Revoke']);
  assert.equal(facts.length, 0);
});

test('bad input: truncated, trailing bytes, wrong encoding, oversized and version 1 are refused', () => {
  const ok = Buffer.from(buildRevokeTransaction({ owner: OWNER, tokenAccount: ACC, programId: TOKEN_PROGRAM, blockhash: BLOCKHASH }).transaction);
  assert.throws(() => parseTransaction(ok.subarray(0, ok.length - 1)), SolanaDecodeError);
  assert.throws(() => parseTransaction(Buffer.concat([ok, Buffer.from([0])])), SolanaDecodeError);
  assert.throws(() => transactionBytes('0xdeadbeef'), SolanaDecodeError);
  assert.throws(() => transactionBytes(Buffer.alloc(1300, 1).toString('base64')), SolanaDecodeError);
  const v1 = Buffer.from(ok);
  v1[65] = 0x81;
  assert.throws(() => parseTransaction(v1), /version 1/);
  assert.equal(base58Encode(Buffer.from(require58(OWNER))), OWNER);
});

// Safe Trade service, Solana branch, with a recorded retrieval.
const { createSafeTradeService } = await import('../src/modules/safe-trade/safe-trade.service.js');
function solService(results) {
  const calls = [];
  const prisma = { network: { findUnique: async () => ({ id: 'solana-mainnet', name: 'Solana', ecosystem: 'solana' }) } };
  const retrieval = { retrieve: async ([t], cap, params) => { calls.push([cap, t.address, params]); return { networks: [results(cap, t.address, params)] }; } };
  return { svc: createSafeTradeService({ prisma, retrieval }), calls };
}

test('Safe Trade on Solana: real v0 transaction, tables resolved on-chain, no simulation and no address check claimed', async () => {
  const c = TXS.approve;
  const { svc, calls } = solService((cap) => (cap === 'lookup_tables'
    ? { status: 'available', providerId: 'alchemy', retrievedAt: 't', data: { kind: 'lookup_tables', tables: tablesOf(c), complete: true } }
    : { status: 'unavailable', reason: 'rate_limited', providerId: 'goplus', retrievedAt: null, data: null }));
  const r = await svc.check({ userId: 'u' }, { networkId: 'solana-mainnet', transaction: c.raw });
  assert.equal(calls[0][0], 'lookup_tables');
  assert.deepEqual(calls[0][2].addresses, c.tableKeys);
  assert.equal(r.decoded.kind, 'solana_transaction');
  assert.deepEqual(r.decoded.signers, c.parsed.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey));
  assert.ok(r.unavailableChecks.some((u) => u.check === 'simulation'));
  assert.ok(r.unavailableChecks.some((u) => u.check === 'address_security'));
  assert.equal(r.noIssueDetected.length, 0);
});

test('Safe Trade on Solana: unreadable lookup table is unavailable and flagged, never guessed', async () => {
  const { svc } = solService(() => ({ status: 'unavailable', reason: 'timeout', providerId: 'alchemy', retrievedAt: null, data: null }));
  const r = await svc.check({ userId: 'u' }, { networkId: 'solana-mainnet', transaction: TXS.v0Lookup.raw });
  assert.ok(r.unavailableChecks.some((u) => u.check === 'lookup_tables' && u.reason === 'timeout'));
  assert.ok(r.confirmed.some((f) => /could not be resolved/.test(f.title)));
});

test('Safe Trade on Solana: EVM fields, bad wallet and bad bytes are validation errors before any provider call', async () => {
  const { svc, calls } = solService(() => ({}));
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'solana-mainnet', to: OWNER }), /serialized transaction/);
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'solana-mainnet', transaction: TXS.approve.raw, wallet: '0xabc' }), /wallet/);
  await assert.rejects(svc.check({ userId: 'u' }, { networkId: 'solana-mainnet', transaction: 'zz' }), /./);
  assert.equal(calls.length, 0);
});
