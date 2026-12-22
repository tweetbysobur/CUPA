import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGoPlusAdapter, flag, GOPLUS_NETWORKS } from '../src/modules/wallets/providers/goplus.js';
import { createProviderRegistry } from '../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../src/modules/wallets/providers/retrieval.js';

// Fixtures shaped like live GoPlus responses recorded on 7 December 2026. No test calls GoPlus.
const USDT = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const WALLET = '0xd8da6bf26964af9d7eed9e03e53415d37aa96045';
const SPENDER = '0x000000000022d473030f116ddee9f6b43ac78ba3';
const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const NET = {
  ethereum: { id: 'ethereum', ecosystem: 'evm', chainId: 1 },
  base: { id: 'base', ecosystem: 'evm', chainId: 8453 },
  'solana-mainnet': { id: 'solana-mainnet', ecosystem: 'solana', chainId: null },
};

function json(status, body, headers = {}) {
  return { status, ok: status >= 200 && status < 300, headers: new Headers(headers), json: async () => body };
}
function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: new URL(url), init });
    return handler(new URL(url), init, calls.length);
  };
  fn.calls = calls;
  return fn;
}
const adapterWith = (fetchImpl, extra = {}) => createGoPlusAdapter({ fetchImpl, sleep: async () => {}, ...extra });
const ok = (result) => json(200, { code: 1, message: 'OK', result });

const tokenRow = {
  is_honeypot: '0', is_open_source: '1', is_proxy: '1', is_mintable: '1', hidden_owner: '0', is_blacklisted: '1',
  buy_tax: '0', sell_tax: '0', holder_count: '9518307', token_symbol: 'USDT', owner_address: '0xc6cde7c39eb2f0f0095f41570af89efc2c1ea828',
  brand_new_field: 'x',
};

async function rejectsWith(promise, errorType) {
  await assert.rejects(promise, (err) => err.errorType === errorType);
}

test('flags: "1" true, "0" false, anything else unknown', () => {
  assert.equal(flag('1'), true);
  assert.equal(flag(1), true);
  assert.equal(flag('0'), false);
  assert.equal(flag(''), null);
  assert.equal(flag(undefined), null);
  assert.equal(flag('yes'), null);
});

test('coverage: token checks on every network; address checks on EVM; approvals on EVM except Monad', () => {
  const a = adapterWith(mockFetch(() => ok({})));
  assert.deepEqual(Object.keys(a.coverage).sort(), Object.keys(GOPLUS_NETWORKS).sort());
  assert.deepEqual(a.coverage['solana-mainnet'], ['token_security']);
  assert.deepEqual(a.coverage.ethereum, ['token_security', 'address_security', 'approvals']);
  assert.deepEqual(a.coverage.monad, ['token_security', 'address_security']);
  assert.equal(GOPLUS_NETWORKS.monad.chainId, 143);
});

test('EVM token security: raw signals, unknown kept unknown, unrecognised fields kept raw', async () => {
  const f = mockFetch(() => ok({ [USDT]: tokenRow }));
  const d = await adapterWith(f).tokenSecurity({ network: NET.ethereum, address: USDT.toUpperCase().replace('0X', '0x') });
  assert.equal(f.calls[0].url.pathname, '/api/v1/token_security/1');
  assert.equal(f.calls[0].url.searchParams.get('contract_addresses'), USDT);
  assert.equal(f.calls[0].init.redirect, 'error');
  const s = Object.fromEntries(d.signals.map((x) => [x.name, x.value]));
  assert.equal(s.is_honeypot, false);
  assert.equal(s.is_blacklisted, true);
  assert.equal(s.cannot_sell_all, null, 'absent signal is unknown, never false');
  assert.equal(d.attributes.holder_count, '9518307');
  assert.deepEqual(d.unrecognised, { brand_new_field: 'x' });
  assert.equal(d.complete, true);
  assert.equal('score' in d || 'risk' in d || 'outcome' in d, false, 'adapter never scores');
});

test('token not known to GoPlus is missing data, not a clean result', async () => {
  await rejectsWith(adapterWith(mockFetch(() => ok({}))).tokenSecurity({ network: NET.ethereum, address: USDT }), 'missing_data');
});

test('token result for a different address is invalid', async () => {
  const other = '0x0000000000000000000000000000000000000abc';
  await rejectsWith(adapterWith(mockFetch(() => ok({ [other]: tokenRow }))).tokenSecurity({ network: NET.ethereum, address: USDT }), 'invalid_response');
});

test('Solana token security uses the Solana endpoint and exact-case mint', async () => {
  const f = mockFetch(() => ok({ [MINT]: { mintable: { authority: [{ address: 'x', malicious_address: 0 }], status: '1' }, freezable: { authority: [], status: '0' }, default_account_state: '1' } }));
  const d = await adapterWith(f).tokenSecurity({ network: NET['solana-mainnet'], address: MINT });
  assert.equal(f.calls[0].url.pathname, '/api/v1/solana/token_security');
  const s = Object.fromEntries(d.signals.map((x) => [x.name, x.value]));
  assert.equal(s.mintable, true);
  assert.equal(s.freezable, false);
  assert.equal(s.closable, null);
  await rejectsWith(adapterWith(mockFetch(() => ok({ [MINT.toLowerCase()]: {} }))).tokenSecurity({ network: NET['solana-mainnet'], address: MINT }), 'invalid_response');
});

test('address security keeps flags and data sources; all zeros is not a verdict', async () => {
  const f = mockFetch(() => ok({ cybercrime: '0', stealing_attack: '1', sanctioned: '1', data_source: 'SlowMist,BlockSec', contract_address: '0' }));
  const d = await adapterWith(f).addressSecurity({ network: NET.ethereum, address: WALLET });
  assert.equal(f.calls[0].url.pathname, `/api/v1/address_security/${WALLET}`);
  assert.equal(f.calls[0].url.searchParams.get('chain_id'), '1');
  const s = Object.fromEntries(d.signals.map((x) => [x.name, x.value]));
  assert.equal(s.stealing_attack, true);
  assert.equal(s.mixer, null);
  assert.deepEqual(d.dataSources, ['SlowMist', 'BlockSec']);
  await rejectsWith(adapterWith(mockFetch(() => ok({}))).addressSecurity({ network: NET.ethereum, address: WALLET }), 'missing_data');
});

test('approvals: normalised items, always partial, empty list is not "no approvals"', async () => {
  const row = {
    token_address: USDT, chain_id: '1', token_name: 'Tether', token_symbol: 'USDT', decimals: 6, malicious_address: 0, is_open_source: 1, malicious_behavior: [],
    approved_list: [{ approved_contract: SPENDER, approved_amount: 'Unlimited', approved_time: 1700000000, hash: '0xabc', address_info: { contract_name: 'Permit2', is_contract: 1, is_open_source: 1, doubt_list: 0, trust_list: 1, tag: 'Uniswap', malicious_behavior: [] } }],
  };
  const d = await adapterWith(mockFetch(() => ok([row, { junk: true }]))).approvals({ network: NET.ethereum, address: WALLET });
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].spender.address, SPENDER);
  assert.equal(d.items[0].amountAsReported, 'Unlimited');
  assert.equal(d.items[0].approvedAt, '2023-11-14T22:13:20.000Z');
  assert.equal(d.malformedRows, 1);
  assert.equal(d.complete, false);
  assert.ok(d.limitations.includes('provider_index_not_verified'));
  const empty = await adapterWith(mockFetch(() => ok([]))).approvals({ network: NET.ethereum, address: WALLET });
  assert.deepEqual(empty.items, []);
  assert.equal(empty.complete, false);
});

test('approvals for a different chain are rejected', async () => {
  await rejectsWith(adapterWith(mockFetch(() => ok([{ token_address: USDT, chain_id: '56', approved_list: [] }]))).approvals({ network: NET.ethereum, address: WALLET }), 'invalid_response');
});

test('unsupported chain, unsupported capability and envelope errors', async () => {
  await rejectsWith(adapterWith(mockFetch(() => json(200, { code: 2022, message: 'The main chain is not supported', result: null }))).tokenSecurity({ network: NET.ethereum, address: USDT }), 'unsupported_network');
  await rejectsWith(adapterWith(mockFetch(() => ok({}))).approvals({ network: NET['solana-mainnet'], address: MINT }), 'unsupported_network');
  await rejectsWith(adapterWith(mockFetch(() => ok({}))).tokenSecurity({ network: { id: 'ethereum', ecosystem: 'evm', chainId: 5 }, address: USDT }), 'unsupported_network');
  await rejectsWith(adapterWith(mockFetch(() => json(200, { code: 5000, message: 'system error', result: null }))).tokenSecurity({ network: NET.ethereum, address: USDT }), 'outage');
  await rejectsWith(adapterWith(mockFetch(() => json(200, { nope: 1 }))).tokenSecurity({ network: NET.ethereum, address: USDT }), 'invalid_response');
  await rejectsWith(adapterWith(mockFetch(() => ({ status: 200, ok: true, headers: new Headers(), json: async () => { throw new Error('bad'); } }))).tokenSecurity({ network: NET.ethereum, address: USDT }), 'invalid_response');
});

test('Monad approvals: not claimed, so no call is made', async () => {
  const f = mockFetch(() => ok([]));
  await rejectsWith(adapterWith(f).approvals({ network: { id: 'monad', ecosystem: 'evm', chainId: 143 }, address: WALLET }), 'unsupported_network');
  assert.equal(f.calls.length, 0);
});

test('code 2018 (chain not supported, as GoPlus answered for Monad approvals) is an unsupported network', async () => {
  await rejectsWith(adapterWith(mockFetch(() => json(200, { code: 2018, message: 'Main chain does not exist!', result: null }))).approvals({ network: NET.ethereum, address: WALLET }), 'unsupported_network');
});

test('code 2 (partial data, as GoPlus answered for one Arbitrum wallet) is partial, not clean and not an outage', async () => {
  const f = mockFetch(() => json(200, { code: 2, message: 'partial data obtained', result: [] }));
  await rejectsWith(adapterWith(f).approvals({ network: NET.ethereum, address: WALLET }), 'partial_response');
  assert.equal(f.calls.length, 1, 'not retried at once: GoPlus asks for about 15 seconds');
  const retrieval = createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(f)]) });
  const n = (await retrieval.retrieve([{ network: NET.ethereum, address: WALLET }], 'approvals')).networks[0];
  assert.equal(n.status, 'unavailable');
  assert.equal(n.reason, 'missing_data');
});

test('a GoPlus system error (code 5000) is retried once, then reported as an outage', async () => {
  const always = mockFetch(() => json(200, { code: 5000, message: 'system error', result: null }));
  await rejectsWith(adapterWith(always).approvals({ network: NET.ethereum, address: WALLET }), 'outage');
  assert.equal(always.calls.length, 2);
  const recover = mockFetch((u, i, n) => (n === 1 ? json(200, { code: 5000, message: 'system error', result: null }) : ok([])));
  const r = await adapterWith(recover).approvals({ network: NET.ethereum, address: WALLET });
  assert.equal(recover.calls.length, 2);
  assert.ok(r);
});

test('rate limits: HTTP 429 and code 4029 start a cooldown with no further calls', async () => {
  let t = 0;
  const f = mockFetch(() => json(429, {}, { 'retry-after': '30' }));
  const a = adapterWith(f, { now: () => t });
  await rejectsWith(a.tokenSecurity({ network: NET.ethereum, address: USDT }), 'rate_limited');
  await rejectsWith(a.tokenSecurity({ network: NET.ethereum, address: USDT }), 'rate_limited');
  assert.equal(f.calls.length, 1);
  t = 31_000;
  await rejectsWith(a.tokenSecurity({ network: NET.ethereum, address: USDT }), 'rate_limited');
  assert.equal(f.calls.length, 2);
  const g = mockFetch(() => json(200, { code: 4029, message: 'too many requests', result: null }));
  await rejectsWith(adapterWith(g).tokenSecurity({ network: NET.ethereum, address: USDT }), 'rate_limited');
});

test('provider failures: 5xx retried once then outage, network error, timeout, auth', async () => {
  const f = mockFetch(() => json(503, {}));
  await rejectsWith(adapterWith(f).tokenSecurity({ network: NET.ethereum, address: USDT }), 'outage');
  assert.equal(f.calls.length, 2);
  const recover = mockFetch((u, i, n) => (n === 1 ? json(502, {}) : ok({ [USDT]: tokenRow })));
  assert.equal((await adapterWith(recover).tokenSecurity({ network: NET.ethereum, address: USDT })).complete, true);
  await rejectsWith(adapterWith(async () => { throw new TypeError('fetch failed'); }).tokenSecurity({ network: NET.ethereum, address: USDT }), 'outage');
  const ac = new AbortController();
  ac.abort();
  await rejectsWith(adapterWith(async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); }).tokenSecurity({ network: NET.ethereum, address: USDT, signal: ac.signal }), 'timeout');
  await rejectsWith(adapterWith(mockFetch(() => json(403, {}))).tokenSecurity({ network: NET.ethereum, address: USDT }), 'auth_failed');
});

test('retrieval: per-network status, unavailable reasons, nothing reported as clean', async () => {
  const f = mockFetch((u) => (u.pathname.endsWith('/1') ? ok([]) : json(200, { code: 5000, message: 'system error', result: null })));
  const retrieval = createWalletDataRetrieval({ registry: createProviderRegistry([adapterWith(f)]) });
  const r = await retrieval.retrieve(
    [
      { network: NET.ethereum, address: WALLET },
      { network: NET.base, address: WALLET },
      { network: NET['solana-mainnet'], address: MINT },
    ],
    'approvals',
  );
  const by = Object.fromEntries(r.networks.map((n) => [n.networkId, n]));
  assert.equal(by.ethereum.status, 'partial');
  assert.equal(by.ethereum.providerId, 'goplus');
  assert.equal(by.base.status, 'unavailable');
  assert.equal(by.base.reason, 'provider_error');
  assert.equal(by['solana-mainnet'].status, 'unavailable');
  assert.equal(by['solana-mainnet'].reason, 'unsupported_capability');
  assert.equal(r.overall, 'partial');
});

test('optional access token: signed once, cached, sent as Bearer; keyless fallback on failure', async () => {
  const { createHash } = await import('node:crypto');
  let t = 1_800_000_000_000;
  const tokenCalls = [];
  const f = mockFetch((u, init) => {
    if (u.pathname.endsWith('/v1/token')) {
      tokenCalls.push(JSON.parse(init.body));
      return json(200, { code: 1, message: 'OK', result: { access_token: 'tok-1', expires_in: 7200 } });
    }
    return ok({ [USDT]: tokenRow });
  });
  const a = adapterWith(f, { appKey: 'k1', appSecret: 'secret-do-not-log', now: () => t });
  await a.tokenSecurity({ network: NET.ethereum, address: USDT });
  await a.tokenSecurity({ network: NET.ethereum, address: USDT });
  assert.equal(tokenCalls.length, 1, 'token cached');
  const sent = tokenCalls[0];
  assert.equal(sent.app_key, 'k1');
  assert.equal(sent.sign, createHash('sha1').update(`k1${sent.time}secret-do-not-log`).digest('hex'));
  assert.equal(JSON.stringify(sent).includes('secret-do-not-log'), false, 'secret never sent');
  const data = f.calls.filter((c) => !String(c.url).includes('/v1/token'));
  assert.ok(data.every((c) => c.init.headers.authorization === 'Bearer tok-1'));
  t += 7200 * 1000;
  await a.tokenSecurity({ network: NET.ethereum, address: USDT });
  assert.equal(tokenCalls.length, 2, 'refreshed after expiry');

  const g = mockFetch((u) => (u.pathname.endsWith('/v1/token') ? json(500, {}) : ok({ [USDT]: tokenRow })));
  const b = adapterWith(g, { appKey: 'k1', appSecret: 's1' });
  assert.equal((await b.tokenSecurity({ network: NET.ethereum, address: USDT })).complete, true);
  assert.equal(g.calls.at(-1).init.headers.authorization, undefined, 'keyless fallback');
});

test('config: GoPlus credentials optional, must come as a pair', async () => {
  const { loadConfig } = await import('../src/config/env.js');
  const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };
  assert.equal(loadConfig(base).goplus, null);
  assert.deepEqual({ ...loadConfig({ ...base, GOPLUS_APP_KEY: 'k', GOPLUS_APP_SECRET: 's' }).goplus }, { appKey: 'k', appSecret: 's' });
  assert.throws(() => loadConfig({ ...base, GOPLUS_APP_KEY: 'k' }), /must be set together/);
});
