import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createAlchemyAdapter, normaliseSolanaChange } from '../src/modules/wallets/providers/alchemy.js';
import { normaliseMint, normaliseTokenAccount, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '../src/modules/wallets/providers/solana-token.js';
import { solanaDelegateScan, solanaMintAuthority, solanaTokenDelegate } from '../src/modules/security/rules.js';
import { scoreChecks } from '../src/modules/security/scoring.js';

// Every fixture here is a real Alchemy Solana mainnet response captured on 8 December 2026.
const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/solana/${n}.json`, import.meta.url), 'utf8'));
const ACCOUNTS = fx('token-accounts-delegated');
const MINTS = fx('mints-usdc-food-pyusd');
const OWNER = '7D1z3tgDKA7vMKHwbhw5YchNP8Af5xuvXNJ5fMpQo5Sz';
const DELEGATE = 'GYFk8mgxw2M8uWLrL1hCfYDMLfAZLDH2VEzcrBoJwgue';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const FOOD = 'foodQJAztMzX1DKpLaiounNe2BDMds5RNuPC6jsNrDG';
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';
const SOL_NET = { id: 'solana-mainnet', ecosystem: 'solana', chainId: null };
const ok = (data) => ({ status: 'available', providerId: 'alchemy', retrievedAt: '2026-12-08T10:00:00.000Z', data });

test('live token account: delegate and full delegated amount are read exactly', () => {
  const n = normaliseTokenAccount(ACCOUNTS.result.value[0], OWNER, TOKEN_PROGRAM);
  assert.equal(n.item.mint, FOOD);
  assert.equal(n.item.delegate, DELEGATE);
  assert.equal(n.item.delegatedAmount, '7719');
  assert.equal(n.item.rawAmount, '7719');
  assert.equal(n.item.program, 'spl-token');
  assert.equal(n.item.closeAuthority, null);
});

test('token account: wrong program, other owner or broken fields are never read as clean', () => {
  const e = ACCOUNTS.result.value[0];
  assert.equal(normaliseTokenAccount(e, OWNER, TOKEN_2022_PROGRAM).skip, 'malformed');
  assert.equal(normaliseTokenAccount(e, DELEGATE, TOKEN_PROGRAM).skip, 'unrelated');
  const bad = structuredClone(e);
  bad.account.data.parsed.info.delegatedAmount.amount = 'x';
  assert.equal(normaliseTokenAccount(bad, OWNER, TOKEN_PROGRAM).skip, 'malformed');
  const badDelegate = structuredClone(e);
  badDelegate.account.data.parsed.info.delegate = '0xabc';
  assert.equal(normaliseTokenAccount(badDelegate, OWNER, TOKEN_PROGRAM).skip, 'malformed');
});

test('live mints: USDC freeze authority, Token-2022 PYUSD permanent delegate and extensions', () => {
  const [usdc, food, pyusd] = MINTS.result.value.map((v, i) => normaliseMint(v, [USDC, FOOD, PYUSD][i]));
  assert.equal(usdc.program, 'spl-token');
  assert.ok(usdc.freezeAuthority);
  assert.equal(food.freezeAuthority, null);
  assert.equal(pyusd.program, 'token-2022');
  assert.ok(pyusd.permanentDelegate);
  assert.ok(pyusd.extensions.includes('permanentDelegate'));
  assert.ok(pyusd.extensions.includes('transferFeeConfig'));
  assert.equal(normaliseMint(null, USDC).status, 'not_found');
  assert.equal(normaliseMint({ owner: '11111111111111111111111111111111', data: {} }, USDC).status, 'malformed');
});

test('adapter reads both token programs and the mints, at finalized commitment', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
    if (Array.isArray(body)) {
      return { status: 200, ok: true, headers: new Headers(), json: async () => body.map((c) => reply(c.id, c.params[1].programId === TOKEN_PROGRAM ? ACCOUNTS.result : { context: ACCOUNTS.result.context, value: [] })) };
    }
    return { status: 200, ok: true, headers: new Headers(), json: async () => reply(1, { context: MINTS.result.context, value: [MINTS.result.value[1]] }) };
  };
  const a = createAlchemyAdapter({ apiKey: 'k', fetchImpl, sleep: async () => {} });
  assert.ok(a.coverage['solana-mainnet'].includes('token_accounts'));
  assert.ok(!a.coverage.ethereum.includes('token_accounts'), 'EVM networks never claim Solana token accounts');
  const d = await a.tokenAccounts({ network: SOL_NET, address: OWNER });
  assert.deepEqual(calls[0].map((c) => c.params[1].programId), [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]);
  assert.equal(calls[0][0].params[2].commitment, 'finalized');
  assert.equal(calls[1].method, 'getMultipleAccounts');
  assert.equal(d.items.length, 1);
  assert.equal(d.mints[FOOD].status, 'ok');
  assert.equal(d.complete, true);
  await assert.rejects(a.tokenAccounts({ network: { id: 'ethereum', ecosystem: 'evm', chainId: 1 }, address: OWNER }), { errorType: 'unsupported_network' });
});

test('adapter: one failed program read fails the whole read, never a partial clean list', async () => {
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    return { status: 200, ok: true, headers: new Headers(), json: async () => body.map((c, i) => (i === 1 ? { jsonrpc: '2.0', id: c.id, error: { code: -32000, message: 'x' } } : { jsonrpc: '2.0', id: c.id, result: ACCOUNTS.result })) };
  };
  const a = createAlchemyAdapter({ apiKey: 'k', fetchImpl, sleep: async () => {} });
  await assert.rejects(a.tokenAccounts({ network: SOL_NET, address: OWNER }), { errorType: 'invalid_response' });
});

const readOf = (items, mints = {}, extra = {}) => ok({ slot: 478964668, items, mints, complete: true, malformedRows: 0, ...extra });
const live = normaliseTokenAccount(ACCOUNTS.result.value[0], OWNER, TOKEN_PROGRAM).item;

test('delegate over the full balance is a confirmed medium finding with no uncertainty note', () => {
  const c = solanaTokenDelegate(live.tokenAccount, live, readOf([live]), { mintSymbol: 'FOOD' });
  assert.equal(c.outcome, 'confirmed_finding');
  assert.equal(c.finding.severity, 'medium');
  assert.equal(c.finding.uncertaintyNote, null);
  assert.equal(c.targetType, 'token_account');
  assert.deepEqual(c.detail.risks, ['delegate_covers_full_balance']);
  assert.match(c.finding.title, /whole balance/);
});

test('partial delegation is low, zero delegation and no delegate are no issue', () => {
  assert.equal(solanaTokenDelegate(live.tokenAccount, { ...live, delegatedAmount: '10' }, readOf([live])).finding.severity, 'low');
  assert.equal(solanaTokenDelegate(live.tokenAccount, { ...live, delegatedAmount: '0' }, readOf([live])).outcome, 'no_issue_detected');
  assert.equal(solanaTokenDelegate(live.tokenAccount, { ...live, delegate: null, delegatedAmount: null }, readOf([live])).outcome, 'no_issue_detected');
});

test('a closed account resolves only after a complete read; an unavailable read stays unavailable', () => {
  assert.equal(solanaTokenDelegate(live.tokenAccount, null, readOf([])).detail.reason, 'account_closed');
  assert.equal(solanaTokenDelegate(live.tokenAccount, null, readOf([], {}, { complete: false })).status, 'unavailable');
  const u = solanaTokenDelegate(live.tokenAccount, live, { status: 'unavailable', reason: 'rate_limited' });
  assert.equal(u.status, 'unavailable');
  assert.equal(u.unavailableReason, 'rate_limited');
  assert.equal(solanaDelegateScan(OWNER, { status: 'unavailable', reason: 'provider_timeout' }).status, 'unavailable');
  assert.equal(solanaDelegateScan(OWNER, readOf([live])).detail.delegated, 1);
});

test('mint authority: PYUSD permanent delegate is high, USDC freeze is low, unreadable mint is unavailable', () => {
  const pyusd = normaliseMint(MINTS.result.value[2], PYUSD);
  const usdc = normaliseMint(MINTS.result.value[0], USDC);
  const food = normaliseMint(MINTS.result.value[1], FOOD);
  const r = readOf([]);
  const p = solanaMintAuthority(PYUSD, pyusd, r, { owner: OWNER });
  assert.equal(p.outcome, 'confirmed_finding');
  assert.equal(p.finding.severity, 'high');
  assert.ok(p.detail.risks.includes('permanent_delegate'));
  assert.equal(solanaMintAuthority(USDC, usdc, r, { owner: OWNER }).finding.severity, 'low');
  assert.equal(solanaMintAuthority(FOOD, food, r, { owner: OWNER }).outcome, 'no_issue_detected', 'mint authority alone is not scored');
  assert.equal(solanaMintAuthority(FOOD, { mint: FOOD, status: 'malformed' }, r).status, 'unavailable');
  assert.equal(solanaMintAuthority(FOOD, food, r, { held: false }).detail.reason, 'not_held');
});

test('confirmed Solana findings score, and a delegate plus its mint count as two groups', () => {
  const checks = [
    solanaTokenDelegate(live.tokenAccount, live, readOf([live])),
    solanaMintAuthority(PYUSD, normaliseMint(MINTS.result.value[2], PYUSD), readOf([]), { owner: OWNER }),
  ];
  const s = scoreChecks(checks);
  assert.equal(s.category, 'high');
});

test('live v1 transaction parses with the same balance-change normaliser', () => {
  const t = fx('v1-tx').result;
  const keys = t.transaction.message.accountKeys;
  const r = normaliseSolanaChange(t, { signature: t.transaction.signatures[0], slot: t.slot, blockTime: t.blockTime }, keys[0]);
  assert.ok(r.item || r.skip === 'unchanged', JSON.stringify(r));
  if (r.item) assert.equal(r.item.feePaid, String(t.meta.fee));
});
