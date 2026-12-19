import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config/env.js';
import { ALCHEMY_NETWORKS, createAlchemyAdapter, decodeCursor, encodeCursor } from '../src/modules/wallets/providers/alchemy.js';
import { createProviderRegistry } from '../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../src/modules/wallets/providers/retrieval.js';

// Fixtures shaped like the documented alchemy_getAssetTransfers response.
// No test calls Alchemy. Live checks run separately.
const KEY = 'alchemy-test-key-do-not-log';
const WALLET = '0xd8da6bf26964af9d7eed9e03e53415d37aa96045';
const OTHER = '0x1111111111111111111111111111111111111111';
const NET = {
  ethereum: { id: 'ethereum', ecosystem: 'evm', chainId: 1 },
  arbitrum: { id: 'arbitrum', ecosystem: 'evm', chainId: 42161 },
  bsc: { id: 'bnb-smart-chain', ecosystem: 'evm', chainId: 56 },
  monad: { id: 'monad', ecosystem: 'evm', chainId: 143 },
};
const WINDOW = { from: '2026-11-30T00:00:00.000Z', to: '2026-12-07T00:00:00.000Z' };
const NOW = Date.parse('2026-12-07T00:00:00.000Z');

function json(status, body, headers = {}) {
  return { status, ok: status >= 200 && status < 300, headers: new Headers(headers), json: async () => body };
}
function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), init, body });
    return handler(body, calls.length, String(url));
  };
  fn.calls = calls;
  return fn;
}
const adapterWith = (fetchImpl, extra = {}) => createAlchemyAdapter({ apiKey: KEY, fetchImpl, sleep: async () => {}, now: () => NOW, ...extra });
const rpc = (result) => json(200, { jsonrpc: '2.0', id: 1, result });
let n = 0;
function transfer({ from = OTHER, to = WALLET, ts = '2026-12-05T10:00:00.000Z', value = '0x6f05b59d3b20000', category = 'external', block } = {}) {
  n += 1;
  return {
    blockNum: `0x${(block ?? 1000 + n).toString(16)}`, uniqueId: `u${n}`, hash: `0x${n.toString(16).padStart(64, '0')}`,
    from, to, value: 0.5, asset: 'ETH', category, rawContract: { value, address: null, decimal: '0x12' }, metadata: { blockTimestamp: ts },
  };
}
const side = (body) => (body.params[0].fromAddress ? 'out' : 'in');

async function rejectsWith(promise, errorType) {
  await assert.rejects(promise, (err) => err.errorType === errorType);
}

test('config: key optional, malformed key refused', () => {
  const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };
  assert.equal(loadConfig(base).alchemy, null);
  assert.equal(loadConfig({ ...base, ALCHEMY_API_KEY: 'abc_DEF-123' }).alchemy.apiKey, 'abc_DEF-123');
  assert.throws(() => loadConfig({ ...base, ALCHEMY_API_KEY: 'bad key/../' }), /ALCHEMY_API_KEY is malformed/);
});

test('coverage: six EVM networks including BNB and Monad; wrong chain id refused', async () => {
  const f = mockFetch(() => rpc({ transfers: [] }));
  const a = adapterWith(f);
  assert.deepEqual(Object.keys(a.coverage).sort(), ['arbitrum', 'base', 'bnb-smart-chain', 'ethereum', 'monad', 'polygon', 'solana-mainnet']);
  const d = await a.nativeTransfers({ network: NET.bsc, address: WALLET, window: WINDOW });
  assert.equal(f.calls[0].url, 'https://bnb-mainnet.g.alchemy.com/v2');
  assert.equal(d.symbol, 'BNB');
  assert.equal(d.complete, true);
  await rejectsWith(a.nativeTransfers({ network: { ...NET.bsc, chainId: 97 }, address: WALLET, window: WINDOW }), 'unsupported_network');
  await rejectsWith(a.nativeTransfers({ network: { ...NET.ethereum, chainId: 5 }, address: WALLET, window: WINDOW }), 'unsupported_network');
});

test('request: both directions, desc, metadata, key only in the Authorization header', async () => {
  const f = mockFetch(() => rpc({ transfers: [] }));
  await adapterWith(f).nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW });
  assert.equal(f.calls.length, 2);
  for (const c of f.calls) {
    assert.equal(c.url, 'https://eth-mainnet.g.alchemy.com/v2');
    assert.equal(c.init.headers.authorization, `Bearer ${KEY}`);
    assert.equal(c.init.redirect, 'error');
    assert.equal(c.body.method, 'alchemy_getAssetTransfers');
    const p = c.body.params[0];
    assert.deepEqual(p.category, ['external', 'internal']);
    assert.equal(p.order, 'desc');
    assert.equal(p.withMetadata, true);
    assert.equal(p.maxCount, '0x64');
    assert.equal(c.url.includes(KEY), false);
  }
  assert.deepEqual(f.calls.map((c) => side(c.body)).sort(), ['in', 'out']);
});

test('success: exact amounts from raw hex, direction, sorted, window filtered, complete', async () => {
  const sent = transfer({ from: WALLET, to: OTHER, ts: '2026-12-06T00:00:00.000Z', value: '0xde0b6b3a7640001', block: 3000 });
  const recv = transfer({ ts: '2026-12-01T00:00:00.000Z', block: 2000 });
  const old = transfer({ ts: '2026-11-01T00:00:00.000Z', block: 10 });
  const f = mockFetch((body) => rpc({ transfers: side(body) === 'out' ? [sent] : [recv, old] }));
  const d = await adapterWith(f).nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW });
  assert.deepEqual(d.items.map((i) => i.direction), ['out', 'in']);
  assert.equal(d.items[0].rawAmount, '1000000000000000001', 'exact, not the float');
  assert.equal(d.items[1].rawAmount, '500000000000000000');
  assert.equal(d.items[0].decimals, 18);
  assert.equal(d.symbol, 'ETH');
  assert.equal(d.nextCursor, null);
  assert.equal(d.windowComplete, true);
  assert.equal(d.complete, true);
});

test('empty window is complete and empty, not unavailable', async () => {
  const d = await adapterWith(mockFetch(() => rpc({ transfers: [] }))).nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW });
  assert.deepEqual(d.items, []);
  assert.equal(d.complete, true);
});

test('Arbitrum is always partial: internal transfers not covered', async () => {
  const f = mockFetch(() => rpc({ transfers: [] }));
  const d = await adapterWith(f).nativeTransfers({ network: NET.arbitrum, address: WALLET, window: WINDOW });
  assert.deepEqual(f.calls[0].body.params[0].category, ['external']);
  assert.ok(d.limitations.includes('internal_transfers_not_covered'));
  assert.equal(d.complete, false);
});

test('pagination: cursor carries per-direction page keys and stops at the window start', async () => {
  const f = mockFetch((body) => {
    const p = body.params[0];
    if (side(body) === 'out') return rpc({ transfers: [transfer({ from: WALLET, to: OTHER })], pageKey: p.pageKey ? '' : 'out-page-2' });
    return rpc({ transfers: [transfer({ ts: '2026-11-01T00:00:00.000Z' })], pageKey: 'in-page-2' });
  });
  const a = adapterWith(f);
  const first = await a.nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW });
  assert.ok(first.nextCursor);
  assert.deepEqual(decodeCursor(first.nextCursor), { out: 'out-page-2', in: 'done' });
  assert.equal(first.complete, false);
  const second = await a.nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW, cursor: first.nextCursor });
  assert.equal(f.calls.length, 3, 'only the unfinished direction is fetched');
  assert.equal(f.calls[2].body.params[0].pageKey, 'out-page-2');
  assert.equal(second.nextCursor, null);
  await rejectsWith(a.nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW, cursor: encodeCursor({ out: '../x', in: null }) }), 'invalid_response');
});

test('malformed and unrelated rows are skipped, counted and make the window partial', async () => {
  const bad = transfer();
  bad.rawContract.value = null;
  const token = { ...transfer(), category: 'erc20' };
  const unrelated = transfer({ from: OTHER, to: OTHER });
  const noTime = transfer();
  delete noTime.metadata;
  const f = mockFetch((body) => rpc({ transfers: side(body) === 'in' ? [bad, token, unrelated, noTime, transfer()] : [] }));
  const d = await adapterWith(f).nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW });
  assert.equal(d.items.length, 1);
  assert.equal(d.malformedRows, 3);
  assert.equal(d.unrelatedRows, 1);
  assert.equal(d.complete, false);
});

test('self transfers appear once', async () => {
  const self = transfer({ from: WALLET, to: WALLET });
  const d = await adapterWith(mockFetch(() => rpc({ transfers: [self] }))).nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW });
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].direction, 'self');
});

test('rate limits: HTTP 429 and JSON-RPC 429 start a cooldown per network', async () => {
  let t = NOW;
  const f = mockFetch(() => json(429, {}, { 'retry-after': '10' }));
  const a = adapterWith(f, { now: () => t });
  await rejectsWith(a.nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW }), 'rate_limited');
  const calls = f.calls.length;
  await rejectsWith(a.nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW }), 'rate_limited');
  assert.equal(f.calls.length, calls, 'no calls during cooldown');
  const g = mockFetch(() => json(200, { jsonrpc: '2.0', id: 1, error: { code: 429, message: 'exceeded' } }));
  await rejectsWith(adapterWith(g).nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW }), 'rate_limited');
});

test('provider failures: auth, 5xx, JSON-RPC errors, bad shape, timeout', async () => {
  const call = (f) => adapterWith(f).nativeTransfers({ network: NET.ethereum, address: WALLET, window: WINDOW });
  await rejectsWith(call(mockFetch(() => json(401, {}))), 'auth_failed');
  const down = mockFetch(() => json(500, {}));
  await rejectsWith(call(down), 'outage');
  await rejectsWith(call(mockFetch(() => json(200, { jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'method not found' } }))), 'unsupported_network');
  await rejectsWith(call(mockFetch(() => json(200, { jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'bad params' } }))), 'invalid_response');
  await rejectsWith(call(mockFetch(() => rpc({ nope: [] }))), 'invalid_response');
  await rejectsWith(call(async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); }), 'timeout');
});

test('retrieval: errors never leak the key and map to unavailable', async () => {
  const retrieval = createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(mockFetch(() => json(503, {})))]) });
  const tron = { id: 'tron', ecosystem: 'tron', chainId: null };
  const r = await retrieval.retrieve([{ network: NET.ethereum, address: WALLET }, { network: tron, address: WALLET }], 'native_transfers', { window: WINDOW });
  assert.equal(r.networks[0].status, 'unavailable');
  assert.equal(r.networks[0].reason, 'provider_error');
  assert.equal(r.networks[1].reason, 'unsupported_capability');
  assert.equal(JSON.stringify(r).includes(KEY), false);
});

// Solana: shapes match live getSignaturesForAddress and getTransaction responses (7 December 2026).
const SOL_NET = { id: 'solana-mainnet', ecosystem: 'solana', chainId: null };
const SOL_WALLET = '9VVqfXgHahk6vv2JaoT6DJHodZhCLzQvMue4h8dzWNk7';
const SOL_OTHER = '11111111111111111111111111111111';
const sigOf = (k) => `${'5'.repeat(80)}${String(k).padStart(8, 'A').replace(/0/g, 'z')}`.slice(0, 88);
const sigRow = (k, iso, extra = {}) => ({ signature: sigOf(k), slot: 1000 + k, blockTime: Date.parse(iso) / 1000, err: null, ...extra });
const solTx = (k, { pre, post, payer = true, fee = 5000, err = null, keys } = {}) => {
  const accountKeys = keys ?? (payer ? [SOL_WALLET, SOL_OTHER] : [SOL_OTHER, SOL_WALLET]);
  const preBalances = payer ? [pre, 10] : [10, pre];
  const postBalances = payer ? [post, 10] : [10, post];
  return { slot: 1000 + k, meta: { err, fee, preBalances, postBalances, loadedAddresses: { writable: [], readonly: [] } }, transaction: { message: { accountKeys } } };
};
function solFetch(sigs, txs) {
  return mockFetch((body) => {
    if (Array.isArray(body)) return json(200, body.map((c) => ({ jsonrpc: '2.0', id: c.id, result: txs[c.params[0]] })));
    return rpc(sigs);
  });
}

test('solana: exact lamport changes, fee and failure marked, unchanged and old skipped', async () => {
  const sigs = [
    sigRow(1, '2026-12-08T00:00:00.000Z'), // after the window
    sigRow(2, '2026-12-06T00:00:00.000Z'),
    sigRow(3, '2026-12-05T00:00:00.000Z'),
    sigRow(4, '2026-12-04T00:00:00.000Z'),
    sigRow(5, '2026-11-01T00:00:00.000Z'), // before the window: stop
  ];
  const txs = {
    [sigOf(2)]: solTx(2, { pre: 1_000_000_000, post: 981_609_969 }),
    [sigOf(3)]: solTx(3, { pre: 5, post: 2_000_000_005, payer: false }),
    [sigOf(4)]: solTx(4, { pre: 7, post: 7, payer: false }),
  };
  const f = solFetch(sigs, txs);
  const d = await adapterWith(f).nativeTransfers({ network: SOL_NET, address: SOL_WALLET, window: WINDOW });
  assert.equal(f.calls[0].url, 'https://solana-mainnet.g.alchemy.com/v2');
  assert.equal(f.calls[0].body.method, 'getSignaturesForAddress');
  assert.equal(f.calls[1].body.length, 3, 'one batch for the in-window signatures');
  assert.equal(d.symbol, 'SOL');
  assert.deepEqual(d.items.map((i) => [i.direction, i.rawAmount, i.feePaid, i.decimals]), [['out', '18390031', '5000', 9], ['in', '2000000000', '0', 9]]);
  assert.equal(d.items[0].kind, 'balance_change');
  assert.equal(d.unchangedRows, 1);
  assert.equal(d.nextCursor, null);
  assert.equal(d.complete, true);
  assert.ok(d.limitations.includes('balance_changes_include_fees'));
});

test('solana: failed transactions are kept and marked', async () => {
  const sigs = [sigRow(1, '2026-12-05T00:00:00.000Z', { err: { InstructionError: [0, 'Custom'] } })];
  const txs = { [sigOf(1)]: solTx(1, { pre: 100000, post: 95000, err: { InstructionError: [0, 'Custom'] } }) };
  const d = await adapterWith(solFetch(sigs, txs)).nativeTransfers({ network: SOL_NET, address: SOL_WALLET, window: WINDOW });
  assert.equal(d.items[0].failed, true);
  assert.equal(d.items[0].rawAmount, '5000');
});

test('solana: full page gives a before-cursor; bad rows make the window partial', async () => {
  const sigs = Array.from({ length: 50 }, (_, k) => sigRow(k + 1, '2026-12-05T00:00:00.000Z'));
  const txs = Object.fromEntries(sigs.map((s, k) => [s.signature, solTx(k + 1, { pre: 10, post: 20 })]));
  txs[sigOf(2)] = solTx(2, { pre: 10, post: 20, keys: [SOL_OTHER, SOL_OTHER] });
  txs[sigOf(3)] = { slot: 1003, meta: null };
  const f = solFetch(sigs, txs);
  const a = adapterWith(f);
  const d = await a.nativeTransfers({ network: SOL_NET, address: SOL_WALLET, window: WINDOW });
  assert.ok(d.nextCursor);
  assert.equal(d.items.length, 48);
  assert.equal(d.unrelatedRows, 1);
  assert.equal(d.malformedRows, 1);
  assert.equal(d.complete, false);
  await a.nativeTransfers({ network: SOL_NET, address: SOL_WALLET, window: WINDOW, cursor: d.nextCursor });
  assert.equal(f.calls[2].body.params[1].before, sigOf(50));
  await rejectsWith(a.nativeTransfers({ network: SOL_NET, address: SOL_WALLET, window: WINDOW, cursor: encodeCursor({ before: '../x' }) }), 'invalid_response');
});

test('solana: batch errors and rate limits fail the request, never a partial list', async () => {
  const sigs = [sigRow(1, '2026-12-05T00:00:00.000Z')];
  const f = mockFetch((body) => (Array.isArray(body) ? json(200, [{ jsonrpc: '2.0', id: 1, error: { code: 429, message: 'limit' } }]) : rpc(sigs)));
  await rejectsWith(adapterWith(f).nativeTransfers({ network: SOL_NET, address: SOL_WALLET, window: WINDOW }), 'rate_limited');
  const g = mockFetch((body) => (Array.isArray(body) ? json(200, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'bad' } }) : rpc(sigs)));
  await rejectsWith(adapterWith(g).nativeTransfers({ network: SOL_NET, address: SOL_WALLET, window: WINDOW }), 'invalid_response');
});

// Token and Contract Intelligence reads.
const batchOf = (answers) => (body) => json(200, body.map((b, i) => (answers[i] instanceof Error ? { jsonrpc: '2.0', id: b.id, error: { code: 3, message: 'execution reverted' } } : { jsonrpc: '2.0', id: b.id, result: answers[i] })));
const word = (n) => `0x${BigInt(n).toString(16).padStart(64, '0')}`;
const evmFetch = (answers) => mockFetch((body) => (Array.isArray(body) ? batchOf(answers)(body) : rpc('0x64')));

test('evmContract: code, EIP-1967 proxy, decimals and supply are read at one block', async () => {
  const impl = '43506849d7c04f9138d1a2050bbf3a0c054402dd';
  const f = evmFetch(['0x6080604052', `0x${'0'.repeat(24)}${impl}`, word(0), word(6), word(1000000)]);
  const r = await adapterWith(f).evmContract({ network: NET.ethereum, address: WALLET });
  assert.equal(r.isContract, true);
  assert.equal(r.codeBytes, 5);
  assert.deepEqual(r.proxy, { kind: 'eip1967', implementation: `0x${impl}` });
  assert.equal(r.decimals, 6);
  assert.equal(r.totalSupply, '1000000');
  assert.equal(r.blockRef, '100');
  const batch = f.calls.at(-1).body;
  assert.deepEqual(batch.map((c) => c.method), ['eth_getCode', 'eth_getStorageAt', 'eth_getStorageAt', 'eth_call', 'eth_call']);
  assert.ok(batch.every((c) => c.params.at(-1) === '0x64'));
});

test('evmContract: an address with no code is not a contract, and a failing eth_call is null, not zero', async () => {
  const r = await adapterWith(evmFetch(['0x', word(0), word(0), new Error('x'), new Error('x')])).evmContract({ network: NET.ethereum, address: WALLET });
  assert.equal(r.isContract, false);
  assert.equal(r.proxy, null);
  assert.equal(r.decimals, null);
  assert.equal(r.totalSupply, null);
  const noAnswer = await adapterWith(evmFetch(['0x6080', null, null, '0x', '0x'])).evmContract({ network: NET.ethereum, address: WALLET });
  assert.equal(noAnswer.decimals, null);
});

test('evmContract: unreadable code, a bad address and a Solana network are refused', async () => {
  await assert.rejects(adapterWith(evmFetch(['nonsense', null, null, null, null])).evmContract({ network: NET.ethereum, address: WALLET }), /unreadable contract code/);
  await assert.rejects(adapterWith(evmFetch([])).evmContract({ network: NET.ethereum, address: 'abc' }), /Not an EVM address/);
  await assert.rejects(adapterWith(evmFetch([])).evmContract({ network: { id: 'solana-mainnet', ecosystem: 'solana', chainId: null }, address: WALLET }), /not covered/);
});

test('mintInfo: reads one finalized mint and decodes its authorities', async () => {
  const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const f = mockFetch(() => rpc({
    context: { slot: 777 },
    value: [{ owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { type: 'mint', info: { isInitialized: true, decimals: 6, supply: '123', mintAuthority: null, freezeAuthority: 'Gh9ZwEmdLJ8DscKNTkTqPbNwLNNBjuSzaG9Vp2KGtKJr' } } } }],
  }));
  const r = await adapterWith(f).mintInfo({ network: { id: 'solana-mainnet', ecosystem: 'solana', chainId: null }, address: MINT });
  assert.equal(r.slot, 777);
  assert.equal(r.mint.status, 'ok');
  assert.equal(r.mint.freezeAuthority, 'Gh9ZwEmdLJ8DscKNTkTqPbNwLNNBjuSzaG9Vp2KGtKJr');
  assert.equal(r.mint.mintAuthority, null);
  assert.deepEqual(f.calls.at(-1).body.params, [[MINT], { encoding: 'jsonParsed', commitment: 'finalized' }]);
  const none = await adapterWith(mockFetch(() => rpc({ context: { slot: 1 }, value: [null] }))).mintInfo({ network: { id: 'solana-mainnet', ecosystem: 'solana', chainId: null }, address: MINT });
  assert.equal(none.mint.status, 'not_found');
});

test('evmContract: the older OpenZeppelin slot is read too, which Circle USDC proxies use', async () => {
  const impl = 'a2327a938febf5fec13bacfb16ae10ecbc4cbdcf';
  const r = await adapterWith(evmFetch(['0x6080', word(0), `0x${'0'.repeat(24)}${impl}`, word(6), word(1)])).evmContract({ network: NET.ethereum, address: WALLET });
  assert.deepEqual(r.proxy, { kind: 'legacy_slot', implementation: `0x${impl}` });
});

test('evmContract: an EIP-7702 delegation designator is an account, not a contract', async () => {
  const target = '63c0c19a282a1b52b07dd5a65b58948a07dae32b';
  const r = await adapterWith(evmFetch([`0xef0100${target}`, word(0), word(0), new Error('x'), new Error('x')])).evmContract({ network: NET.ethereum, address: WALLET });
  assert.equal(r.isContract, false);
  assert.equal(r.delegatedTo, `0x${target}`);
  assert.equal(r.codeBytes, 23);
  assert.equal(r.proxy, null);
});

// MOCK responses shaped like the documented alchemy_simulateAssetChanges and simulateTransaction results.
test('simulation EVM: changes are parsed and malformed ones are dropped and counted', async () => {
  const f = mockFetch((b) => rpc({ changes: [
    { assetType: 'ERC20', changeType: 'TRANSFER', from: WALLET, to: OTHER, contractAddress: OTHER, symbol: 'USDC', decimals: 6, rawAmount: '100' },
    { assetType: 'WEIRD', changeType: 'TRANSFER' },
    null,
  ] }));
  const r = await adapterWith(f).simulation({ network: NET.ethereum, from: WALLET, to: OTHER, value: '5', data: '0x1234' });
  assert.equal(f.calls[0].body.method, 'alchemy_simulateAssetChanges');
  assert.deepEqual(f.calls[0].body.params[0], { from: WALLET, to: OTHER, value: '0x5', data: '0x1234' });
  assert.equal(r.success, true);
  assert.equal(r.changes.length, 1);
  assert.equal(r.droppedChanges, 2);
});

test('simulation EVM: a revert is success false with the message, a missing wallet is missing_data, an unsupported network is typed', async () => {
  const rev = await adapterWith(mockFetch(() => rpc({ changes: [], error: { message: 'execution reverted' } }))).simulation({ network: NET.ethereum, from: WALLET, to: OTHER });
  assert.equal(rev.success, false);
  assert.equal(rev.error, 'execution reverted');
  await assert.rejects(adapterWith(mockFetch(() => rpc({ changes: [] }))).simulation({ network: NET.ethereum, to: OTHER }), (e) => e.errorType === 'missing_data');
  await assert.rejects(adapterWith(mockFetch(() => json(200, { jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'x' } }))).simulation({ network: NET.bsc, from: WALLET, to: OTHER }), (e) => e.errorType === 'unsupported_network');
  await assert.rejects(adapterWith(mockFetch(() => rpc({ nope: true }))).simulation({ network: NET.ethereum, from: WALLET, to: OTHER }), (e) => e.errorType === 'invalid_response');
});

test('simulation Solana: success and error come from simulateTransaction, signatures are not verified', async () => {
  const SOLN = { id: 'solana-mainnet', ecosystem: 'solana', chainId: null };
  const f = mockFetch(() => rpc({ context: { slot: 9 }, value: { err: null, logs: ['Program log: ok', 5], unitsConsumed: 1234 } }));
  const r = await adapterWith(f).simulation({ network: SOLN, transaction: 'AAAA' });
  assert.equal(f.calls[0].body.method, 'simulateTransaction');
  assert.equal(f.calls[0].body.params[1].sigVerify, false);
  assert.equal(f.calls[0].body.params[1].replaceRecentBlockhash, true);
  assert.deepEqual([r.success, r.unitsConsumed, r.slot, r.logs], [true, 1234, 9, ['Program log: ok']]);
  const bad = await adapterWith(mockFetch(() => rpc({ context: { slot: 9 }, value: { err: { InstructionError: [0, 'Custom'] }, logs: [] } }))).simulation({ network: SOLN, transaction: 'AAAA' });
  assert.equal(bad.success, false);
  assert.match(bad.error, /InstructionError/);
  await assert.rejects(adapterWith(mockFetch(() => rpc({}))).simulation({ network: SOLN, transaction: 'not base64!' }), (e) => e.errorType === 'invalid_response');
});

test('simulation EVM: when asset change simulation fails on the provider, a plain call still reports success or revert and says asset changes are unavailable', async () => {
  const internal = json(200, { jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'Internal server error' } });
  const f = mockFetch((b) => (b.method === 'alchemy_simulateAssetChanges' ? internal : json(200, { jsonrpc: '2.0', id: 1, result: '0x' })));
  const ok = await adapterWith(f).simulation({ network: NET.ethereum, from: WALLET, to: OTHER, data: '0x' });
  assert.deepEqual([ok.success, ok.changesUnavailable, ok.complete, ok.changes], [true, true, false, []]);
  const rev = mockFetch((b) => (b.method === 'alchemy_simulateAssetChanges' ? internal : json(200, { jsonrpc: '2.0', id: 1, error: { code: 3, message: 'execution reverted: ERC20: transfer amount exceeds balance' } })));
  const bad = await adapterWith(rev).simulation({ network: NET.ethereum, from: WALLET, to: OTHER, data: '0x' });
  assert.equal(bad.success, false);
  assert.match(bad.error, /exceeds balance/);
  // An unrelated error from the fallback is not read as success.
  const weird = mockFetch((b) => (b.method === 'alchemy_simulateAssetChanges' ? internal : json(200, { jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'boom' } })));
  await assert.rejects(adapterWith(weird).simulation({ network: NET.ethereum, from: WALLET, to: OTHER, data: '0x' }), (e) => e.errorType === 'invalid_response');
  // Rate limiting is not retried through the fallback.
  const rl = mockFetch(() => json(200, { jsonrpc: '2.0', id: 1, error: { code: 429, message: 'x' } }));
  await assert.rejects(adapterWith(rl).simulation({ network: NET.ethereum, from: WALLET, to: OTHER }), (e) => e.errorType === 'rate_limited');
});

test('Monad: monad-mainnet host, MON, external transfers only, so the result is always partial', async () => {
  const f = mockFetch(() => rpc({ transfers: [] }));
  const a = adapterWith(f);
  assert.deepEqual(a.coverage.monad, ['native_transfers', 'allowance', 'tx_receipt', 'evm_contract', 'simulation']);
  const d = await a.nativeTransfers({ network: NET.monad, address: WALLET, window: WINDOW });
  assert.equal(f.calls[0].url, 'https://monad-mainnet.g.alchemy.com/v2');
  for (const c of f.calls) assert.deepEqual(c.body.params[0].category, ['external']);
  assert.equal(d.symbol, 'MON');
  assert.equal(d.complete, false, 'no internal transfers on Monad, so never complete');
  await rejectsWith(a.nativeTransfers({ network: { ...NET.monad, chainId: 10143 }, address: WALLET, window: WINDOW }), 'unsupported_network');
});
