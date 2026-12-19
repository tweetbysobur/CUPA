import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config/env.js';
import {
  COINGECKO_NETWORKS,
  createCoinGeckoAdapter,
  normaliseBalance,
  parseRetryAfter,
} from '../src/modules/wallets/providers/coingecko.js';
import { createProviderRegistry } from '../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../src/modules/wallets/providers/retrieval.js';

// Mocked fixtures shaped like the responses recorded during live validation on
// 7 December 2026. No test calls CoinGecko.
const KEY = 'CG-test-key-do-not-log-12345';
const EVM = '0xd8da6bf26964aF9D7eEd9e03E53415D37aA96045'.toLowerCase();
const SOL = '9VVqfXgHahk6vv2JaoT6DJHodZhCLzQvMue4h8dzWNk7';
const NET = {
  ethereum: { id: 'ethereum', ecosystem: 'evm', chainId: 1 },
  base: { id: 'base', ecosystem: 'evm', chainId: 8453 },
  'bnb-smart-chain': { id: 'bnb-smart-chain', ecosystem: 'evm', chainId: 56 },
  arbitrum: { id: 'arbitrum', ecosystem: 'evm', chainId: 42161 },
  polygon: { id: 'polygon', ecosystem: 'evm', chainId: 137 },
  'solana-mainnet': { id: 'solana-mainnet', ecosystem: 'solana', chainId: null },
  monad: { id: 'monad', ecosystem: 'evm', chainId: 143 },
};
const WINDOW = { from: '2026-11-30T00:00:00.000Z', to: '2026-12-07T00:00:00.000Z' };

function json(status, body, headers = {}) {
  return { status, ok: status >= 200 && status < 300, headers: new Headers(headers), json: async () => body };
}

// Records every request and answers from a handler.
function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: new URL(url), init });
    return handler(new URL(url), init, calls.length);
  };
  fn.calls = calls;
  return fn;
}

const adapterWith = (fetchImpl, extra = {}) => createCoinGeckoAdapter({ apiKey: KEY, fetchImpl, sleep: async () => {}, ...extra });

function balanceRow(i, over = {}) {
  return {
    network: 'eth', address: `0x${String(i).padStart(40, '0')}`, token_type: 'erc20', name: `T${i}`, symbol: `T${i}`, decimals: 18,
    coingecko_coin_id: null, balance_raw: `${i + 1}000`, balance: '0.000000000000001', price_usd: '1.5', value_usd: '0.1', ...over,
  };
}

function balanceBody({ cg = 'eth', address = EVM, holdings, rows, networks, ...rest }) {
  const updated = 'updated' in rest ? rest.updated : '2026-12-07T06:43:00Z';
  return {
    data: {
      id: address, type: 'wallet_balance',
      attributes: {
        wallet_address: address, total_value_usd: '1', total_holdings: holdings,
        networks: networks ?? [{ network: cg, value_usd: '1', holdings, last_updated_at: updated }],
        balances: rows,
      },
    },
  };
}

const transfer = (i, over = {}) => ({
  id: `t${i}`, type: 'transfer',
  attributes: {
    block_number: 26577236 + i, tx_hash: `0x${String(i).padStart(64, 'a')}`, direction: 'in', token_address: '0xf0f9d895aca5c8678f706fb8216fa22957685a13',
    amount_raw: '10452942177854387034301709', amount: '10452942.177854387034301709', block_timestamp: '2026-12-07T08:47:23Z',
    from_address: '0xd49b8997ad2247a6b9059e3f7f0f95536c2aa92f', to_address: EVM, name: 'Cult DAO', symbol: 'CULT', decimals: 18, ...over,
  },
});

const trade = (i, over = {}) => ({
  id: `x${i}`, type: 'trade',
  attributes: {
    pool_address: '0x882df4b0fb50a229c3b4124eb18c759911485bfb', pool_dex: 'quickswap', block_number: 98614706, block_timestamp: '2026-12-07T07:12:35Z',
    tx_hash: `0x${String(i).padStart(64, 'b')}`, tx_from_address: EVM, kind: 'sell', from_token_address: '0xeb51', to_token_address: '0x8f3c',
    from_token_amount: '517.75', to_token_amount: '99.7557936594549', price_from_in_usd: '0.186588378570958', price_to_in_usd: '0.968426288451037',
    volume_in_usd: '96.6061330051134', is_anomalous: false, ...over,
  },
});

test('every CUPA network maps to its documented CoinGecko network id', () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(COINGECKO_NETWORKS).map(([id, m]) => [id, m.cg])),
    { ethereum: 'eth', base: 'base', 'bnb-smart-chain': 'bsc', arbitrum: 'arbitrum', polygon: 'polygon_pos', 'solana-mainnet': 'solana', monad: 'monad' },
  );
  const a = adapterWith(mockFetch(() => json(200, {})));
  for (const id of Object.keys(NET).filter((n) => n !== 'monad')) assert.deepEqual(a.coverage[id], ['native_balance', 'token_balances', 'activity', 'dex_trades', 'token_market']);
  // CoinGecko documents Monad for wallet balances only: no token transfers, no trades.
  assert.deepEqual(a.coverage.monad, ['native_balance', 'token_balances', 'token_market']);
});

test('Monad: transfers and trades are refused before any call, never shown as an empty window', async () => {
  const f = mockFetch(() => json(200, { data: [], meta: { next_cursor: null } }));
  const a = adapterWith(f);
  await assert.rejects(a.activity({ network: NET.monad, address: EVM, window: WINDOW }), (e) => e.errorType === 'unsupported_network');
  await assert.rejects(a.dexTrades({ network: NET.monad, address: EVM, window: WINDOW }), (e) => e.errorType === 'unsupported_network');
  assert.equal(f.calls.length, 0);
});

test('Monad: token market skips the undocumented coin platform and reads the on-chain token', async () => {
  const f = mockFetch(() => json(200, onchainBody()));
  const r = await adapterWith(f).tokenMarket({ network: NET.monad, address: USDC });
  assert.equal(f.calls.length, 1);
  assert.equal(new URL(f.calls[0].url).pathname, `/api/v3/onchain/networks/monad/tokens/${USDC.toLowerCase()}`);
  assert.equal(r.source, 'coingecko_onchain');
});

test('each network is queried with its own CoinGecko id, the key header and nothing else', async () => {
  for (const [id, m] of Object.entries(COINGECKO_NETWORKS)) {
    const address = m.ecosystem === 'solana' ? SOL : EVM;
    const f = mockFetch(() => json(200, balanceBody({ cg: m.cg, address, holdings: 0, rows: [] })));
    await adapterWith(f).tokenBalances({ network: NET[id], address });
    const { url, init } = f.calls[0];
    assert.equal(url.origin + url.pathname, `https://pro-api.coingecko.com/api/v3/onchain/wallets/${address}/balances`);
    assert.equal(url.searchParams.get('networks'), m.cg, 'one network per call, so EVM and Solana are never mixed');
    assert.equal(url.searchParams.get('token_type'), 'non_native');
    assert.equal(init.headers['x-cg-pro-api-key'], KEY);
    assert.ok(!url.href.includes(KEY), 'the key is never in the URL');
  }
});

test('a network row that does not match the mapping is never queried', async () => {
  const f = mockFetch(() => json(200, {}));
  const a = adapterWith(f);
  for (const network of [{ id: 'ethereum', ecosystem: 'evm', chainId: 56 }, { id: 'solana-mainnet', ecosystem: 'evm', chainId: null }, { id: 'optimism', ecosystem: 'evm', chainId: 10 }]) {
    await assert.rejects(a.nativeBalance({ network, address: EVM }), (e) => e.errorType === 'unsupported_network');
  }
  assert.equal(f.calls.length, 0);
});

test('balances keep balance_raw and decimals as the amount, and USD apart', () => {
  const n = normaliseBalance(balanceRow(1, { balance_raw: '0005836636564042253784', balance: '5.8', price_usd: '1503.25', value_usd: '8773.92' }));
  assert.equal(n.rawAmount, '5836636564042253784');
  assert.equal(n.decimals, 18);
  assert.deepEqual(n.valuation, { priceUsd: '1503.25', valueUsd: '8773.92', status: 'available' });
  assert.equal(normaliseBalance(balanceRow(1, { balance_raw: '1.5' })), null, 'a non-integer raw amount is malformed');
  assert.equal(normaliseBalance(balanceRow(1, { balance_raw: undefined })), null);
  assert.equal(normaliseBalance(balanceRow(1, { decimals: '18' })), null);
  assert.equal(normaliseBalance(balanceRow(1, { decimals: -1 })), null);
});

test('unknown token decimals keep the exact raw amount and are marked unknown', () => {
  const n = normaliseBalance(balanceRow(1, { decimals: null, balance_raw: '20000000000000000', price_usd: null, value_usd: null }));
  assert.deepEqual([n.rawAmount, n.decimals, n.decimalsKnown, n.valuation.status], ['20000000000000000', null, false, 'unavailable']);
  assert.equal(normaliseBalance(balanceRow(1)).decimalsKnown, true);
});

test('native and token balances are classified by token_type', () => {
  const native = normaliseBalance(balanceRow(0, { token_type: 'native', address: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee' }));
  assert.equal(native.isNative, true);
  assert.equal(native.contract, null);
  const sol = normaliseBalance(balanceRow(0, { network: 'solana', token_type: 'native', address: '11111111111111111111111111111111', decimals: 9 }));
  assert.equal(sol.isNative, true);
  for (const t of ['erc20', 'spl']) {
    const tok = normaliseBalance(balanceRow(1, { token_type: t }));
    assert.equal(tok.isNative, false);
    assert.equal(tok.contract, tok.providerTokenAddress);
  }
});

test('missing prices and values are unavailable, never zero', () => {
  for (const over of [{ price_usd: null }, { value_usd: null }, { price_usd: 'n/a' }, { price_usd: undefined, value_usd: undefined }]) {
    const n = normaliseBalance(balanceRow(1, over));
    assert.equal(n.valuation.status, 'unavailable');
    assert.notEqual(n.valuation.priceUsd, '0');
    assert.notEqual(n.valuation.valueUsd, '0');
  }
});

test('native balance returns the row with its data timestamp', async () => {
  const f = mockFetch(() => json(200, balanceBody({ holdings: 1, rows: [balanceRow(0, { token_type: 'native', address: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', balance_raw: '5836636564042253784', symbol: 'ETH' })] })));
  const r = await adapterWith(f).nativeBalance({ network: NET.ethereum, address: EVM });
  assert.equal(f.calls[0].url.searchParams.get('token_type'), 'native');
  assert.equal(r.rawAmount, '5836636564042253784');
  assert.equal(r.dataTimestamp, '2026-12-07T06:43:00.000Z');
});

const nativeRow = (over = {}) => balanceRow(0, { token_type: 'native', address: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', symbol: 'ETH', ...over });
const retrieveNative = (f) => createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(f)]) })
  .retrieve([{ network: NET.ethereum, address: EVM }], 'native_balance');

test('native zero is returned only when a native row says balance_raw 0', async () => {
  const f = mockFetch(() => json(200, balanceBody({ holdings: 1, rows: [nativeRow({ balance_raw: '0', price_usd: '1503.25', value_usd: '0' })] })));
  const out = await retrieveNative(f);
  assert.deepEqual([out.networks[0].status, out.networks[0].data.rawAmount, out.networks[0].data.decimals], ['available', '0', 18]);
});

test('no native holding record is unavailable, never a zero balance', async () => {
  for (const holdings of [0, 1]) {
    const out = await retrieveNative(mockFetch(() => json(200, balanceBody({ holdings, rows: [] }))));
    assert.deepEqual([out.overall, out.networks[0].status, out.networks[0].reason, out.networks[0].data], ['unavailable', 'unavailable', 'missing_data', null], `holdings ${holdings}`);
  }
});

test('a missing network in the native response is unavailable', async () => {
  const out = await retrieveNative(mockFetch(() => json(200, balanceBody({ holdings: 0, rows: [], networks: [] }))));
  assert.deepEqual([out.networks[0].status, out.networks[0].reason, out.networks[0].data], ['unavailable', 'missing_data', null]);
});

test('a malformed native balance is invalid_response, never zero', async () => {
  for (const row of [nativeRow({ balance_raw: '1.5' }), nativeRow({ balance_raw: null }), nativeRow({ decimals: 'x' }), nativeRow({ token_type: 'erc20' })]) {
    const out = await retrieveNative(mockFetch(() => json(200, balanceBody({ holdings: 1, rows: [row] }))));
    assert.deepEqual([out.networks[0].status, out.networks[0].reason, out.networks[0].data], ['unavailable', 'invalid_response', null]);
  }
  const two = await retrieveNative(mockFetch(() => json(200, balanceBody({ holdings: 2, rows: [nativeRow(), nativeRow()] }))));
  assert.equal(two.networks[0].reason, 'invalid_response');
});

test('more than 500 tokens stays partial at the default five-page limit, with both counts', async () => {
  const f = mockFetch((url) => json(200, balanceBody({ holdings: 8525,
    rows: Array.from({ length: 100 }, (_, i) => balanceRow((Number(url.searchParams.get('page')) - 1) * 100 + i)) })));
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(f)]) })
    .retrieve([{ network: NET.ethereum, address: EVM }], 'token_balances');
  const n = out.networks[0];
  assert.equal(f.calls.length, 5);
  assert.deepEqual([out.overall, n.status, n.reason], ['partial', 'partial', 'missing_data']);
  assert.deepEqual([n.data.holdingsStatus, n.data.holdingsReported, n.data.holdingsReturned, n.data.complete], ['partial', 8525, 500, false]);
  const full = mockFetch(() => json(200, balanceBody({ holdings: 2, rows: [balanceRow(1), balanceRow(2)] })));
  const ok = await createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(full)]) })
    .retrieve([{ network: NET.ethereum, address: EVM }], 'token_balances');
  assert.deepEqual([ok.networks[0].status, ok.networks[0].data.holdingsStatus], ['available', 'complete']);
});

test('a token repeated across pages is dropped and the list stays partial', async () => {
  const f = mockFetch((url) => {
    const page = Number(url.searchParams.get('page'));
    const rows = page === 1 ? Array.from({ length: 100 }, (_, i) => balanceRow(i)) : [balanceRow(99), ...Array.from({ length: 29 }, (_, i) => balanceRow(100 + i)), balanceRow(129)];
    return json(200, balanceBody({ holdings: 131, rows }));
  });
  const r = await adapterWith(f).tokenBalances({ network: NET.ethereum, address: EVM });
  assert.deepEqual([r.holdingsReturned, r.duplicateRows, r.holdingsStatus, r.complete], [130, 1, 'partial', false]);
  const dupEqual = mockFetch((url) => json(200, balanceBody({ holdings: 101,
    rows: Number(url.searchParams.get('page')) === 1 ? Array.from({ length: 100 }, (_, i) => balanceRow(i)) : [balanceRow(5)] })));
  const d = await adapterWith(dupEqual).tokenBalances({ network: NET.ethereum, address: EVM });
  assert.deepEqual([d.holdingsReturned, d.duplicateRows, d.complete], [100, 1, false], 'a duplicate never fills the reported count');
});

test('a missing or invalid provider timestamp is unknown freshness, never complete', async () => {
  for (const updated of [null, 'not a date', undefined]) {
    const tokens = mockFetch(() => json(200, balanceBody({ holdings: 1, rows: [balanceRow(1)], updated })));
    const out = await createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(tokens)]) })
      .retrieve([{ network: NET.ethereum, address: EVM }], 'token_balances');
    assert.deepEqual([out.networks[0].status, out.networks[0].data.freshness, out.networks[0].data.holdingsStatus], ['partial', 'unknown', 'partial'], String(updated));
    const native = mockFetch(() => json(200, balanceBody({ holdings: 1, rows: [balanceRow(0, { token_type: 'native', balance_raw: '5' })], updated })));
    const n = await createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(native)]) })
      .retrieve([{ network: NET.ethereum, address: EVM }], 'native_balance');
    assert.deepEqual([n.networks[0].status, n.networks[0].reason, n.networks[0].data.rawAmount, n.networks[0].data.freshness], ['partial', 'missing_data', '5', 'unknown']);
  }
  const ok = mockFetch(() => json(200, balanceBody({ holdings: 1, rows: [balanceRow(1)] })));
  assert.equal((await adapterWith(ok).tokenBalances({ network: NET.ethereum, address: EVM })).freshness, 'provider_timestamp');
});

test('a reported holding that is missing makes the native balance unavailable, not zero', async () => {
  const f = mockFetch(() => json(200, balanceBody({ holdings: 1, rows: [] })));
  await assert.rejects(adapterWith(f).nativeBalance({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'missing_data');
});

test('a network missing from the response is unavailable, not an empty wallet', async () => {
  const f = mockFetch(() => json(200, balanceBody({ holdings: 0, rows: [], networks: [] })));
  await assert.rejects(adapterWith(f).tokenBalances({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'missing_data');
});

test('a response for another network or address is rejected', async () => {
  const other = mockFetch(() => json(200, balanceBody({ cg: 'base', holdings: 0, rows: [] })));
  await assert.rejects(adapterWith(other).tokenBalances({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'invalid_response');
  const addr = mockFetch(() => json(200, balanceBody({ address: '0x0000000000000000000000000000000000000001', holdings: 0, rows: [] })));
  await assert.rejects(adapterWith(addr).tokenBalances({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'invalid_response');
});

test('token balances page until the reported holdings are read', async () => {
  const f = mockFetch((url) => {
    const page = Number(url.searchParams.get('page'));
    const rows = page === 1 ? Array.from({ length: 100 }, (_, i) => balanceRow(i)) : Array.from({ length: 30 }, (_, i) => balanceRow(100 + i));
    return json(200, balanceBody({ holdings: 130, rows }));
  });
  const r = await adapterWith(f).tokenBalances({ network: NET.ethereum, address: EVM });
  assert.equal(f.calls.length, 2);
  assert.deepEqual([r.holdingsReported, r.holdingsReturned, r.complete], [130, 130, true]);
});

test('holdings beyond the page limit are reported partial, never complete', async () => {
  const pageRows = (url) => Array.from({ length: 100 }, (_, i) => balanceRow((Number(url.searchParams.get('page')) - 1) * 100 + i));
  const f = mockFetch((url) => json(200, balanceBody({ holdings: 8525, rows: pageRows(url) })));
  const r = await adapterWith(f, { maxBalancePages: 3 }).tokenBalances({ network: NET.ethereum, address: EVM });
  assert.equal(f.calls.length, 3, 'paging stops at the limit to protect the credit budget');
  assert.deepEqual([r.holdingsReported, r.holdingsReturned, r.complete], [8525, 300, false]);
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(f, { maxBalancePages: 1 })]) })
    .retrieve([{ network: NET.ethereum, address: EVM }], 'token_balances');
  assert.deepEqual([out.overall, out.networks[0].status, out.networks[0].reason], ['partial', 'partial', 'missing_data']);
});

test('fewer rows than reported, or malformed rows, make balances partial', async () => {
  const short = mockFetch(() => json(200, balanceBody({ holdings: 5, rows: [balanceRow(1), balanceRow(2)] })));
  assert.equal((await adapterWith(short).tokenBalances({ network: NET.ethereum, address: EVM })).complete, false);
  const bad = mockFetch(() => json(200, balanceBody({ holdings: 2, rows: [balanceRow(1), balanceRow(2, { balance_raw: null })] })));
  const r = await adapterWith(bad).tokenBalances({ network: NET.ethereum, address: EVM });
  assert.deepEqual([r.holdingsReturned, r.malformedRows, r.complete], [1, 1, false]);
});

test('an empty wallet with zero reported holdings is a complete empty result', async () => {
  const f = mockFetch(() => json(200, balanceBody({ holdings: 0, rows: [] })));
  const r = await adapterWith(f).tokenBalances({ network: NET.base, address: EVM }).catch((e) => e);
  assert.equal(r.errorType, 'invalid_response', 'eth answer for base is rejected');
  const g = mockFetch(() => json(200, balanceBody({ cg: 'base', holdings: 0, rows: [] })));
  const ok = await adapterWith(g).tokenBalances({ network: NET.base, address: EVM });
  assert.deepEqual([ok.items.length, ok.complete], [0, true]);
});

test('token transfers keep every field, the window and the token-only scope', async () => {
  const f = mockFetch(() => json(200, { data: [transfer(1), transfer(2, { direction: 'out', from_address: EVM, to_address: '0xd49b8997ad2247a6b9059e3f7f0f95536c2aa92f' })], meta: { next_cursor: null } }));
  const r = await adapterWith(f).activity({ network: NET.ethereum, address: EVM, window: WINDOW });
  const { url } = f.calls[0];
  assert.equal(url.pathname, `/api/v3/onchain/networks/eth/wallets/${EVM}/transfers`);
  assert.equal(url.searchParams.get('from'), String(Date.parse(WINDOW.from) / 1000));
  assert.equal(url.searchParams.get('to'), String(Date.parse(WINDOW.to) / 1000));
  assert.deepEqual(r.items[0], {
    txHash: transfer(1).attributes.tx_hash, blockNumber: '26577237', timestamp: '2026-12-07T08:47:23.000Z', direction: 'in',
    from: '0xd49b8997ad2247a6b9059e3f7f0f95536c2aa92f', to: EVM,
    token: { address: '0xf0f9d895aca5c8678f706fb8216fa22957685a13', symbol: 'CULT', name: 'Cult DAO', decimals: 18, decimalsKnown: true }, rawAmount: '10452942177854387034301709',
  });
  assert.equal(r.items[1].direction, 'out');
  assert.equal(r.kind, 'token_transfers');
  assert.deepEqual(r.coverage, { tokenTransfers: true, nativeTransfers: false });
  assert.ok(r.limitations.includes('native_transfers_not_covered'));
  assert.equal(r.windowComplete, true);
  assert.equal(r.complete, false, 'activity never claims full coverage without native transfers');
});

test('a successful empty history is partial with an empty list, never unavailable', async () => {
  const f = mockFetch(() => json(200, { data: [], meta: { next_cursor: null } }));
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(f)]) })
    .retrieve([{ network: NET.ethereum, address: EVM }], 'activity', { window: WINDOW });
  const n = out.networks[0];
  assert.equal(n.status, 'partial');
  assert.deepEqual(n.data.items, []);
  assert.equal(n.data.windowComplete, true);
  const t = await createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(f)]) })
    .retrieve([{ network: NET.ethereum, address: EVM }], 'dex_trades', { window: WINDOW });
  assert.deepEqual([t.overall, t.networks[0].status, t.networks[0].data.items.length], ['complete', 'available', 0]);
});

test('history follows the provider cursor and marks more pages', async () => {
  const f = mockFetch((url) => json(200, url.searchParams.get('cursor')
    ? { data: [trade(2)], meta: { next_cursor: null } }
    : { data: [trade(1)], meta: { next_cursor: 'eyJidCI6IjIwMjYifQ==' } }));
  const a = adapterWith(f);
  const p1 = await a.dexTrades({ network: NET.polygon, address: EVM, window: WINDOW });
  assert.deepEqual([p1.nextCursor, p1.windowComplete, p1.complete], ['eyJidCI6IjIwMjYifQ==', false, false]);
  assert.ok(p1.limitations.includes('more_pages'));
  const p2 = await a.dexTrades({ network: NET.polygon, address: EVM, window: WINDOW, cursor: p1.nextCursor });
  assert.equal(f.calls[1].url.searchParams.get('cursor'), 'eyJidCI6IjIwMjYifQ==');
  assert.deepEqual([p2.nextCursor, p2.complete], [null, true]);
  await assert.rejects(a.dexTrades({ network: NET.polygon, address: EVM, window: WINDOW, cursor: 'bad cursor&x=1' }), (e) => e.errorType === 'invalid_response');
});

test('the history window is limited to 30 days and defaults to 7', async () => {
  const f = mockFetch(() => json(200, { data: [], meta: { next_cursor: null } }));
  const now = Date.parse('2026-12-07T00:00:00Z');
  const a = adapterWith(f, { now: () => now });
  const r = await a.activity({ network: NET.base, address: EVM });
  assert.deepEqual(r.window, { from: '2026-11-30T00:00:00.000Z', to: '2026-12-07T00:00:00.000Z' });
  await assert.rejects(a.activity({ network: NET.base, address: EVM, window: { from: '2026-11-05T00:00:00Z', to: '2026-12-07T00:00:00Z' } }), (e) => e.errorType === 'invalid_response');
  assert.equal(f.calls.length, 1, 'an over-long window is refused before any call');
  const ok = await a.activity({ network: NET.base, address: EVM, window: { from: '2026-11-07T00:00:00Z', to: '2026-12-07T00:00:00Z' } });
  assert.equal(ok.window.from, '2026-11-07T00:00:00.000Z');
});

test('trades keep pool, DEX, tokens, amounts, prices, volume and the anomaly flag', async () => {
  const f = mockFetch(() => json(200, { data: [trade(1, { tx_from_address: SOL }), trade(2, { tx_from_address: SOL, is_anomalous: true }), trade(3, { tx_from_address: SOL, is_anomalous: undefined })], meta: { next_cursor: null } }));
  const r = await adapterWith(f).dexTrades({ network: NET['solana-mainnet'], address: SOL, window: WINDOW });
  assert.equal(f.calls[0].url.pathname, `/api/v3/onchain/networks/solana/wallets/${SOL}/trades`);
  assert.equal(f.calls[0].url.searchParams.get('include_anomalous'), 'true', 'flagged trades are requested, not hidden');
  assert.deepEqual(r.items[0].pool, { address: '0x882df4b0fb50a229c3b4124eb18c759911485bfb', dex: 'quickswap' });
  assert.deepEqual(r.items[0].from, { token: '0xeb51', amount: '517.75', priceUsd: '0.186588378570958' });
  assert.deepEqual(r.items[0].to, { token: '0x8f3c', amount: '99.7557936594549', priceUsd: '0.968426288451037' });
  assert.equal(r.items[0].volumeUsd, '96.6061330051134');
  assert.deepEqual(r.items.map((t) => t.providerFlags.anomalous), [false, true, null]);
  assert.equal(r.items[1].providerFlags.source, 'coingecko');
  assert.equal(r.kind, 'dex_trades');
  assert.ok(!('riskScore' in r.items[1]) && !('finding' in r.items[1]), 'no CUPA finding is derived from the flag');
});

test('transfers must involve the wallet on the side their direction names', async () => {
  const OTHER = '0x1111111111111111111111111111111111111111';
  const f = mockFetch(() => json(200, { data: [
    transfer(1),
    transfer(2, { direction: 'out', from_address: EVM.toUpperCase().replace('0X', '0x'), to_address: OTHER }),
    transfer(3, { to_address: OTHER }),
    transfer(4, { direction: 'out', from_address: OTHER }),
  ], meta: { next_cursor: null } }));
  const r = await adapterWith(f).activity({ network: NET.ethereum, address: EVM, window: WINDOW });
  assert.deepEqual(r.items.map((t) => t.txHash), [transfer(1).attributes.tx_hash, transfer(2).attributes.tx_hash]);
  assert.deepEqual([r.unrelatedRows, r.windowComplete], [2, false]);
  assert.ok(r.limitations.includes('unrelated_rows_skipped'));
});

test('every valid trade is kept, with walletRole tx_sender or unconfirmed', async () => {
  const RELAYER = '0x4337000000000000000000000000000000000001';
  const f = mockFetch(() => json(200, { data: [
    trade(1, { tx_from_address: EVM }),
    trade(2, { tx_from_address: EVM.toUpperCase().replace('0X', '0x') }),
    trade(3, { tx_from_address: '0x1111111111111111111111111111111111111111' }),
    trade(4, { tx_from_address: RELAYER }),
    trade(5, { tx_from_address: null }),
  ], meta: { next_cursor: null } }));
  const r = await adapterWith(f).dexTrades({ network: NET.base, address: EVM, window: WINDOW });
  assert.equal(r.items.length, 5, 'no valid trade is dropped');
  assert.deepEqual(r.items.map((t) => t.walletRole), ['tx_sender', 'tx_sender', 'unconfirmed', 'unconfirmed', 'unconfirmed']);
  assert.deepEqual(r.items.map((t) => t.txFrom), [EVM, EVM.toUpperCase().replace('0X', '0x'), '0x1111111111111111111111111111111111111111', RELAYER, null], 'the provider sender is preserved');
  assert.deepEqual([r.unrelatedRows, r.windowComplete, r.complete], [0, true, true], 'unconfirmed is not unrelated');
  assert.ok(!r.limitations.includes('unrelated_rows_skipped'));
  assert.deepEqual(r.items[3].pool, { address: '0x882df4b0fb50a229c3b4124eb18c759911485bfb', dex: 'quickswap' }, 'an unconfirmed trade keeps all its data');
  assert.ok(r.items.every((t) => !('riskScore' in t) && !('finding' in t)));
});

test('Solana trade senders match case-sensitively', async () => {
  const f = mockFetch(() => json(200, { data: [trade(1, { tx_from_address: SOL }), trade(2, { tx_from_address: SOL.toLowerCase() })], meta: { next_cursor: null } }));
  const r = await adapterWith(f).dexTrades({ network: NET['solana-mainnet'], address: SOL, window: WINDOW });
  assert.deepEqual(r.items.map((t) => t.walletRole), ['tx_sender', 'unconfirmed']);
  assert.deepEqual([r.items.length, r.unrelatedRows, r.complete], [2, 0, true]);
});

test('Solana token identity is case-sensitive when de-duplicating', async () => {
  const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const row = (address) => balanceRow(1, { network: 'solana', token_type: 'spl', address });
  const f = mockFetch(() => json(200, balanceBody({ cg: 'solana', address: SOL, holdings: 2, rows: [row(mint), row(mint.toLowerCase())] })));
  const r = await adapterWith(f).tokenBalances({ network: NET['solana-mainnet'], address: SOL });
  assert.deepEqual([r.holdingsReturned, r.duplicateRows, r.complete], [2, 0, true]);
  const g = mockFetch(() => json(200, balanceBody({ cg: 'solana', address: SOL, holdings: 2, rows: [row(mint), row(mint)] })));
  const d = await adapterWith(g).tokenBalances({ network: NET['solana-mainnet'], address: SOL });
  assert.deepEqual([d.holdingsReturned, d.duplicateRows, d.holdingsStatus], [1, 1, 'partial']);
});

test('malformed history rows are skipped and the window is not complete', async () => {
  const f = mockFetch(() => json(200, { data: [transfer(1), transfer(2, { amount_raw: '1.5' }), { attributes: null }, transfer(3, { decimals: null })], meta: { next_cursor: null } }));
  const r = await adapterWith(f).activity({ network: NET.arbitrum, address: EVM, window: WINDOW });
  assert.deepEqual([r.items.length, r.malformedRows, r.windowComplete], [2, 2, false]);
  assert.deepEqual([r.items[1].token.decimals, r.items[1].token.decimalsKnown, r.items[1].rawAmount], [null, false, '10452942177854387034301709']);
  const noMeta = mockFetch(() => json(200, { data: [] }));
  const m = await adapterWith(noMeta).dexTrades({ network: NET.arbitrum, address: EVM, window: WINDOW });
  assert.deepEqual([m.windowComplete, m.complete], [false, false]);
  assert.ok(m.limitations.includes('pagination_unknown'));
});

test('malformed or unreadable responses are invalid_response', async () => {
  for (const body of [null, {}, { data: {} }, { data: { attributes: { networks: 'x', balances: [] } } }]) {
    const f = mockFetch(() => json(200, body));
    await assert.rejects(adapterWith(f).tokenBalances({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'invalid_response');
  }
  const notJson = mockFetch(() => ({ status: 200, ok: true, headers: new Headers(), json: async () => { throw new SyntaxError('Unexpected token <'); } }));
  await assert.rejects(adapterWith(notJson).activity({ network: NET.ethereum, address: EVM, window: WINDOW }), (e) => e.errorType === 'invalid_response');
  const histObj = mockFetch(() => json(200, { data: { not: 'a list' } }));
  await assert.rejects(adapterWith(histObj).dexTrades({ network: NET.ethereum, address: EVM, window: WINDOW }), (e) => e.errorType === 'invalid_response');
});

test('429 is rate_limited, respects Retry-After and is not retried', async () => {
  let t = 1_000_000;
  const f = mockFetch(() => json(429, { status: { error_code: 429 } }, { 'retry-after': '30' }));
  const a = adapterWith(f, { now: () => t });
  await assert.rejects(a.nativeBalance({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'rate_limited');
  assert.equal(f.calls.length, 1, 'no retry on 429');
  t += 29_000;
  await assert.rejects(a.nativeBalance({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'rate_limited');
  assert.equal(f.calls.length, 1, 'no call during the Retry-After cooldown');
  t += 2_000;
  await assert.rejects(a.nativeBalance({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'rate_limited');
  assert.equal(f.calls.length, 2, 'calls resume after the cooldown');
  assert.equal(parseRetryAfter(null, 0), 60_000);
  assert.equal(parseRetryAfter('99999', 0), 300_000);
  assert.equal(parseRetryAfter('0', 0), 60_000);
  assert.equal(parseRetryAfter(new Date(10_000).toUTCString(), 0), 10_000);
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([a]) }).retrieve([{ network: NET.ethereum, address: EVM }], 'native_balance');
  assert.equal(out.networks[0].reason, 'rate_limited');
});

test('authentication failures are auth_failed and not retried', async () => {
  for (const [status, code] of [[401, 10002], [401, 10010], [403, 10005], [403, 1020]]) {
    const f = mockFetch(() => json(status, { status: { error_code: code, error_message: 'Invalid API Key' } }));
    await assert.rejects(adapterWith(f).tokenBalances({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'auth_failed');
    assert.equal(f.calls.length, 1);
  }
});

test('outages retry once, then fail as outage', async () => {
  const down = mockFetch(() => json(503, {}));
  await assert.rejects(adapterWith(down).nativeBalance({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'outage');
  assert.equal(down.calls.length, 2);
  const recover = mockFetch((_, __, n) => (n === 1 ? json(502, {}) : json(200, balanceBody({ holdings: 1, rows: [balanceRow(0, { token_type: 'native', balance_raw: '7' })] }))));
  const r = await adapterWith(recover).nativeBalance({ network: NET.ethereum, address: EVM });
  assert.deepEqual([recover.calls.length, r.rawAmount], [2, '7']);
  const refused = mockFetch(() => { throw new TypeError('fetch failed'); });
  await assert.rejects(adapterWith(refused).nativeBalance({ network: NET.ethereum, address: EVM }), (e) => e.errorType === 'outage');
  assert.equal(refused.calls.length, 2);
});

test('timeouts become provider_timeout through the retrieval layer', async () => {
  const hang = mockFetch((_, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))));
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(hang)]), timeoutMs: 30 })
    .retrieve([{ network: NET.ethereum, address: EVM }], 'native_balance');
  assert.deepEqual([out.overall, out.networks[0].reason], ['unavailable', 'provider_timeout']);
  const gw = mockFetch(() => json(408, {}));
  await assert.rejects(adapterWith(gw).activity({ network: NET.ethereum, address: EVM, window: WINDOW }), (e) => e.errorType === 'timeout');
});

test('unsupported networks and rejected requests map to safe errors', async () => {
  const net = mockFetch(() => json(400, { status: { error_code: 400, error_message: 'Invalid network: not_a_net.' } }));
  await assert.rejects(adapterWith(net).activity({ network: NET.ethereum, address: EVM, window: WINDOW }), (e) => e.errorType === 'unsupported_network');
  const cur = mockFetch(() => json(400, { status: { error_code: 400, error_message: 'Invalid cursor. Restart pagination without the cursor param.' } }));
  await assert.rejects(adapterWith(cur).activity({ network: NET.ethereum, address: EVM, window: WINDOW, cursor: 'abc' }), (e) => e.errorType === 'invalid_response');
});

test('the API key never appears in errors, results or the adapter object', async () => {
  const leaky = mockFetch(() => { throw new Error(`connect failed for x-cg-pro-api-key=${KEY}`); });
  const a = adapterWith(leaky);
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([a]) })
    .retrieve(Object.keys(NET).map((id) => ({ network: NET[id], address: id === 'solana-mainnet' ? SOL : EVM })), 'token_balances');
  assert.ok(!JSON.stringify(out).includes(KEY));
  const err = await a.nativeBalance({ network: NET.ethereum, address: EVM }).catch((e) => e);
  assert.ok(!String(err.message).includes(KEY) && !JSON.stringify(err).includes(KEY));
  assert.ok(!JSON.stringify(a).includes(KEY));
  assert.ok(!Object.values(a).some((v) => v === KEY));
});

test('config: the key is optional, trimmed, and the base URL is pinned to the Pro host', () => {
  const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x' };
  assert.equal(loadConfig(base).coingecko, null);
  const c = loadConfig({ ...base, COINGECKO_API_KEY: `  ${KEY}\n`, COINGECKO_BASE_URL: 'https://pro-api.coingecko.com/api/v3/' });
  assert.deepEqual(c.coingecko, { apiKey: KEY, baseUrl: 'https://pro-api.coingecko.com/api/v3' });
  for (const url of ['https://api.coingecko.com/api/v3', 'http://pro-api.coingecko.com/api/v3', 'https://evil.example/api/v3']) {
    assert.throws(() => loadConfig({ ...base, COINGECKO_API_KEY: KEY, COINGECKO_BASE_URL: url }), (e) => !e.message.includes(KEY) && /COINGECKO_BASE_URL/.test(e.message));
  }
  assert.throws(() => loadConfig({ ...base, COINGECKO_API_KEY: 'two words' }), (e) => !e.message.includes('two words'));
});

// Token market data (Decision 2). Fixtures shaped like the live responses of 9 December 2026 (MOCK).
const coinBody = (over = {}) => ({ id: 'usd-coin', symbol: 'usdc', name: 'USDC', market_cap_rank: 4, last_updated: '2026-12-09T12:33:55.000Z', market_data: { current_price: { usd: 0.999915 }, market_cap: { usd: 69532882792 }, fully_diluted_valuation: { usd: 69500000000 } }, ...over });
const onchainBody = (a = {}) => ({ data: { attributes: { symbol: 'XYZ', name: 'Xyz', price_usd: '0.0123', market_cap_usd: null, fdv_usd: '1000000', ...a } } });
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';

test('token market: every network asks its own CoinGecko platform with the lowercased address and the key header', async () => {
  const platforms = { ethereum: 'ethereum', base: 'base', 'bnb-smart-chain': 'binance-smart-chain', arbitrum: 'arbitrum-one', polygon: 'polygon-pos', 'solana-mainnet': 'solana' };
  for (const [id, platform] of Object.entries(platforms)) {
    const f = mockFetch(() => json(200, coinBody()));
    const addr = id === 'solana-mainnet' ? SOL : USDC;
    const r = await adapterWith(f).tokenMarket({ network: NET[id], address: addr });
    const u = new URL(f.calls[0].url);
    assert.equal(u.pathname, `/api/v3/coins/${platform}/contract/${id === 'solana-mainnet' ? SOL : USDC.toLowerCase()}`);
    assert.equal(f.calls[0].init.headers['x-cg-pro-api-key'], KEY);
    assert.equal(u.searchParams.get('tickers'), 'false');
    assert.equal(r.source, 'coingecko_coin');
    assert.equal(r.priceUsd, '0.999915');
    assert.equal(r.marketCapUsd, '69532882792');
    assert.equal(r.marketCapBasis, 'coin_total');
    assert.equal(r.lastUpdatedAt, '2026-12-09T12:33:55.000Z');
  }
});

test('token market: a coin 404 falls back to the on-chain price, with no provider timestamp and no market cap when absent', async () => {
  const f = mockFetch((url) => (url.pathname.includes('/coins/') ? json(404, { error: 'coin not found' }) : json(200, onchainBody())));
  const r = await adapterWith(f).tokenMarket({ network: NET.base, address: USDC });
  assert.equal(f.calls.length, 2);
  assert.equal(new URL(f.calls[1].url).pathname, `/api/v3/onchain/networks/base/tokens/${USDC.toLowerCase()}`);
  assert.deepEqual([r.source, r.priceUsd, r.marketCapUsd, r.fullyDilutedValueUsd, r.lastUpdatedAt], ['coingecko_onchain', '0.0123', null, '1000000', null]);
});

test('token market: no listing anywhere is missing_data, and a zero price or zero market cap is never a value', async () => {
  const none = mockFetch(() => json(404, {}));
  await assert.rejects(adapterWith(none).tokenMarket({ network: NET.ethereum, address: USDC }), (e) => e.errorType === 'missing_data');
  const zero = mockFetch((url) => (url.pathname.includes('/coins/') ? json(200, coinBody({ market_data: { current_price: { usd: 0 }, market_cap: { usd: 0 } } })) : json(404, {})));
  await assert.rejects(adapterWith(zero).tokenMarket({ network: NET.ethereum, address: USDC }), (e) => e.errorType === 'missing_data');
  const noCap = mockFetch(() => json(200, coinBody({ market_data: { current_price: { usd: 2 }, market_cap: { usd: 0 } } })));
  const r = await adapterWith(noCap).tokenMarket({ network: NET.ethereum, address: USDC });
  assert.equal(r.marketCapUsd, null);
});

test('token market: provider failures keep their type and are not cached', async () => {
  const f429 = mockFetch(() => json(429, {}, { 'retry-after': '5' }));
  await assert.rejects(adapterWith(f429).tokenMarket({ network: NET.ethereum, address: USDC }), (e) => e.errorType === 'rate_limited');
  const f500 = mockFetch(() => json(500, {}));
  const a = adapterWith(f500);
  await assert.rejects(a.tokenMarket({ network: NET.ethereum, address: USDC }), (e) => e.errorType === 'outage');
  const before = f500.calls.length;
  await assert.rejects(a.tokenMarket({ network: NET.ethereum, address: USDC }), (e) => e.errorType === 'outage');
  assert.ok(f500.calls.length > before);
  await assert.rejects(adapterWith(mockFetch(() => json(200, { id: 'x' }))).tokenMarket({ network: NET.ethereum, address: USDC }), (e) => e.errorType === 'invalid_response');
  await assert.rejects(adapterWith(mockFetch(() => json(200, {}))).tokenMarket({ network: { id: 'ethereum', ecosystem: 'evm', chainId: 5 }, address: USDC }), (e) => e.errorType === 'unsupported_network');
});

test('token market: repeat lookups inside a minute use the cache, and a new minute asks again', async () => {
  let t = 1_000_000;
  const f = mockFetch(() => json(200, coinBody()));
  const a = createCoinGeckoAdapter({ apiKey: KEY, fetchImpl: f, now: () => t, sleep: async () => {} });
  await Promise.all([a.tokenMarket({ network: NET.ethereum, address: USDC }), a.tokenMarket({ network: NET.ethereum, address: USDC.toLowerCase() })]);
  await a.tokenMarket({ network: NET.ethereum, address: USDC });
  assert.equal(f.calls.length, 1);
  await a.tokenMarket({ network: NET.base, address: USDC });
  assert.equal(f.calls.length, 2);
  t += 61_000;
  await a.tokenMarket({ network: NET.ethereum, address: USDC });
  assert.equal(f.calls.length, 3);
});

// Token logos. Mocked responses; no test calls CoinGecko.
import { logoUrlOrNull, NATIVE_COIN_IDS } from '../src/modules/wallets/providers/coingecko.js';

test('logoUrlOrNull accepts only https CoinGecko image hosts and drops the placeholder', () => {
  assert.equal(logoUrlOrNull('https://coin-images.coingecko.com/coins/images/279/large/ethereum.png?1696501628'), 'https://coin-images.coingecko.com/coins/images/279/large/ethereum.png?1696501628');
  assert.equal(logoUrlOrNull('https://assets.geckoterminal.com/abc/token.png'), 'https://assets.geckoterminal.com/abc/token.png');
  assert.equal(logoUrlOrNull('http://assets.coingecko.com/coins/images/1/large/a.png'), null);
  assert.equal(logoUrlOrNull('https://evil.example/coins/images/1/large/a.png'), null);
  assert.equal(logoUrlOrNull('https://assets.coingecko.com.evil.example/a.png'), null);
  assert.equal(logoUrlOrNull('https://user:pw@assets.coingecko.com/a.png'), null);
  assert.equal(logoUrlOrNull('https://assets.coingecko.com/coins/images/missing_small.png'), null);
  assert.equal(logoUrlOrNull('missing.png'), null);
  assert.equal(logoUrlOrNull(null), null);
  assert.equal(NATIVE_COIN_IDS.base, 'ethereum');
});

test('tokenLogos uses coin ids, natives and on-chain addresses, caches, and keeps the key in the header', async () => {
  let t = 0;
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const NEW = '0x1111111111111111111111111111111111111111';
  const fetchImpl = mockFetch((url) => {
    if (url.pathname.endsWith('/coins/markets')) {
      const ids = url.searchParams.get('ids').split(',');
      return json(200, ids.filter((id) => id !== 'gone-coin').map((id) => ({ id, image: `https://coin-images.coingecko.com/coins/images/1/large/${id}.png` })));
    }
    if (url.pathname.includes('/onchain/networks/eth/tokens/multi/')) {
      return json(200, { data: [{ id: 'x', type: 'token', attributes: { address: NEW, image_url: 'missing.png' } }] });
    }
    return json(404, {});
  });
  const a = adapterWith(fetchImpl, { now: () => t });
  const tokens = [
    { networkId: 'ethereum', native: true, contract: null },
    { networkId: 'base', native: true, contract: null },
    { networkId: 'ethereum', native: false, contract: USDC, coinId: 'usd-coin' },
    { networkId: 'ethereum', native: false, contract: NEW, coinId: null },
    { networkId: 'not-a-network', native: true, contract: null },
  ];
  const out = await a.tokenLogos({ tokens });
  assert.equal(out.get('ethereum:native'), 'https://coin-images.coingecko.com/coins/images/1/large/ethereum.png');
  assert.equal(out.get('base:native'), 'https://coin-images.coingecko.com/coins/images/1/large/ethereum.png');
  assert.equal(out.get(`ethereum:${USDC.toLowerCase()}`), 'https://coin-images.coingecko.com/coins/images/1/large/usd-coin.png');
  assert.equal(out.get(`ethereum:${NEW}`), null);
  assert.equal(out.size, 4);
  assert.equal(fetchImpl.calls.length, 2);
  for (const c of fetchImpl.calls) {
    assert.equal(c.init.headers['x-cg-pro-api-key'], KEY);
    assert.ok(!c.url.toString().includes(KEY));
  }
  // One markets call carries both coin ids once each.
  assert.deepEqual(fetchImpl.calls[0].url.searchParams.get('ids').split(',').sort(), ['ethereum', 'usd-coin']);

  // Cached: no new calls within the day.
  t += 60 * 60 * 1000;
  await a.tokenLogos({ tokens });
  assert.equal(fetchImpl.calls.length, 2);
  // A token with no logo is asked about again after six hours, a found logo is kept.
  t += 6 * 60 * 60 * 1000;
  await a.tokenLogos({ tokens });
  assert.equal(fetchImpl.calls.length, 3);
  assert.ok(fetchImpl.calls[2].url.pathname.includes('/tokens/multi/'));
});

test('tokenLogos falls back to the on-chain lookup when a coin id is unknown, and does not cache failures', async () => {
  const TOKEN = '0x2222222222222222222222222222222222222222';
  let fail500 = true;
  const fetchImpl = mockFetch((url) => {
    if (fail500) return json(500, {});
    if (url.pathname.endsWith('/coins/markets')) return json(200, []);
    return json(200, { data: [{ attributes: { address: TOKEN, image_url: 'https://assets.coingecko.com/coins/images/9/small/t.png' } }] });
  });
  const a = adapterWith(fetchImpl);
  const tokens = [{ networkId: 'arbitrum', native: false, contract: TOKEN, coinId: 'gone-coin' }];
  assert.equal((await a.tokenLogos({ tokens })).size, 0);
  fail500 = false;
  const out = await a.tokenLogos({ tokens });
  assert.equal(out.get(`arbitrum:${TOKEN}`), 'https://assets.coingecko.com/coins/images/9/small/t.png');
  assert.ok(fetchImpl.calls.at(-1).url.pathname.includes('/onchain/networks/arbitrum/tokens/multi/'));
});
