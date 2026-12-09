// Token and Contract Intelligence: builders, the new on-chain reads and the route. No network access.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTokenLookup, capabilityRows, holderConcentration, liquidity } from '../src/modules/token-intel/token-intel.js';
import { proxyOf } from '../src/modules/wallets/providers/alchemy.js';
import { createTokenIntelService } from '../src/modules/token-intel/token-intel.service.js';

const TOKEN = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const IMPL = '0x43506849d7c04f9138d1a2050bbf3a0c054402dd';
const at = '2026-12-09T10:00:00.000Z';
const evmNet = { id: 'ethereum', ecosystem: 'evm', chainId: 1, name: 'Ethereum' };
const solNet = { id: 'solana-mainnet', ecosystem: 'solana', chainId: null, name: 'Solana' };
const sigs = (o) => Object.entries(o).map(([name, value]) => ({ name, value, raw: value === null ? null : value ? '1' : '0' }));
const gp = (signals, attributes = {}) => ({ status: 'available', providerId: 'goplus', retrievedAt: at, data: { kind: 'token_security', signals: sigs(signals), attributes, unrecognised: {} } });
const ch = (data) => ({ status: 'available', providerId: 'alchemy', retrievedAt: at, data });
const down = (reason, providerId = 'goplus') => ({ status: 'unavailable', reason, providerId, retrievedAt: null, data: null });
const fixed = () => new Date('2026-12-09T11:00:00.000Z');
const byId = (r, id) => r.checks.find((c) => c.id === id);

test('proxyOf: EIP-1167 bytecode and an EIP-1967 slot are proven, anything else is not a proxy', () => {
  const code = `0x363d3d373d3d3d363d73${IMPL.slice(2)}5af43d82803e903d91602b57fd5bf3`;
  assert.deepEqual(proxyOf(code, null), { kind: 'eip1167', implementation: IMPL });
  const slot = `0x${'0'.repeat(24)}${IMPL.slice(2)}`;
  assert.deepEqual(proxyOf('0x6080', slot), { kind: 'eip1967', implementation: IMPL });
  assert.equal(proxyOf('0x6080', `0x${'0'.repeat(64)}`), null);
  assert.equal(proxyOf('0x6080', null), null);
  assert.deepEqual(proxyOf('0x6080', null, `0x${'0'.repeat(24)}${IMPL.slice(2)}`), { kind: 'legacy_slot', implementation: IMPL });
  assert.equal(proxyOf('0x6080', '0x12'), null);
});

test('EVM clean token: every source answered, no risk, and what is not covered is named', () => {
  const r = buildTokenLookup({
    network: evmNet, address: TOKEN, now: fixed,
    security: gp({ is_honeypot: false, is_open_source: true, is_mintable: false, transfer_pausable: false, is_blacklisted: false, is_proxy: false, hidden_owner: false }, { token_name: 'USD Coin', token_symbol: 'USDC', holder_count: '1000' }),
    chain: ch({ kind: 'evm_contract', blockRef: '100', isContract: true, codeBytes: 2000, proxy: null, decimals: 6, totalSupply: '1000000000' }),
  });
  assert.equal(r.status, 'complete');
  assert.equal(r.identity.symbol, 'USDC');
  assert.equal(r.identity.decimals, 6);
  assert.equal(r.identity.supplySource, 'on_chain');
  assert.equal(r.outcomes.potential_risk + r.outcomes.confirmed_finding, 0);
  assert.equal(byId(r, 'provider_flags').outcome, 'no_issue_detected');
  assert.equal(byId(r, 'evm_contract').outcome, 'no_issue_detected');
  assert.equal(byId(r, 'evm_contract').source, 'on_chain');
  assert.ok(r.notCovered.some((n) => n.id === 'contract_analysis'));
  assert.equal(r.capabilities.find((c) => c.id === 'source_verified').concern, false);
});

test('EVM risky token: provider flags are a potential risk, a proxy is a confirmed on-chain finding', () => {
  const r = buildTokenLookup({
    network: evmNet, address: TOKEN, now: fixed,
    security: gp({ is_honeypot: true, is_mintable: true, is_open_source: false }, { token_symbol: 'SCAM' }),
    chain: ch({ kind: 'evm_contract', blockRef: '100', isContract: true, codeBytes: 100, proxy: { kind: 'eip1967', implementation: IMPL }, decimals: 18, totalSupply: '5' }),
  });
  const flags = byId(r, 'provider_flags');
  assert.equal(flags.outcome, 'potential_risk');
  assert.equal(flags.severity, 'high');
  assert.equal(flags.source, 'goplus');
  assert.match(flags.uncertaintyNote, /not independently confirmed/);
  const proxy = byId(r, 'evm_contract');
  assert.equal(proxy.outcome, 'confirmed_finding');
  assert.equal(proxy.severity, 'medium');
  assert.match(proxy.title, new RegExp(IMPL));
  assert.equal(r.capabilities.find((c) => c.id === 'mintable').concern, true);
  assert.equal(r.capabilities.find((c) => c.id === 'source_verified').concern, true);
});

test('an address with no code is a confirmed finding, not a clean result', () => {
  const r = buildTokenLookup({ network: evmNet, address: TOKEN, now: fixed, security: down('missing_data'), chain: ch({ kind: 'evm_contract', blockRef: '1', isContract: false, codeBytes: 0, proxy: null, decimals: null, totalSupply: null }) });
  assert.equal(byId(r, 'evm_contract').outcome, 'confirmed_finding');
  assert.equal(byId(r, 'evm_contract').severity, 'high');
  assert.equal(r.status, 'partial');
});

test('both providers down: everything is unavailable with the reason, and nothing reads as safe', () => {
  const r = buildTokenLookup({ network: evmNet, address: TOKEN, now: fixed, security: down('provider_timeout'), chain: down('rate_limited', 'alchemy') });
  assert.equal(r.status, 'unavailable');
  assert.equal(r.outcomes.no_issue_detected, 0);
  assert.equal(r.outcomes.unavailable, 3);
  assert.equal(byId(r, 'provider_flags').reason, 'provider_timeout');
  assert.equal(byId(r, 'evm_contract').reason, 'rate_limited');
  assert.ok(r.capabilities.every((c) => c.value === null && c.concern === null));
  assert.equal(r.onChain.status, 'unavailable');
});

test('unknown signals stay unknown, never false', () => {
  const rows = capabilityRows('evm', { signals: sigs({ is_mintable: null }) });
  assert.equal(rows.find((c) => c.id === 'mintable').value, null);
  assert.equal(rows.find((c) => c.id === 'pausable').value, null);
});

test('holders: top ten share is summed, a lone large holder is a potential risk with low confidence', () => {
  const holders = [{ address: '0x1', percent: '0.6', is_contract: 0, is_locked: 0 }, { address: '0x2', percent: '0.1', is_contract: 1 }, { address: '0x3', percent: '0.05' }];
  const h = holderConcentration('evm', { holders, holder_count: '42' });
  assert.equal(h.topTenShare, 0.75);
  assert.equal(h.holderCount, 42);
  const r = buildTokenLookup({ network: evmNet, address: TOKEN, now: fixed, security: gp({ is_honeypot: false }, { holders }), chain: ch({ kind: 'evm_contract', blockRef: '1', isContract: true, codeBytes: 9, proxy: null, decimals: 18, totalSupply: '1' }) });
  const c = byId(r, 'holders');
  assert.equal(c.outcome, 'potential_risk');
  assert.equal(c.confidence, 'low');
  // A locked or contract holder over the line is not raised.
  const locked = buildTokenLookup({ network: evmNet, address: TOKEN, now: fixed, security: gp({ is_honeypot: false }, { holders: [{ address: '0x1', percent: '0.9', is_locked: 1 }] }), chain: ch({ kind: 'evm_contract', blockRef: '1', isContract: true, codeBytes: 9, proxy: null, decimals: 18, totalSupply: '1' }) });
  assert.equal(byId(locked, 'holders').outcome, 'no_issue_detected');
  assert.equal(holderConcentration('evm', {}).status, 'unavailable');
});

test('liquidity sums only the pools that report a number and counts the rest', () => {
  const l = liquidity('evm', { dex: [{ name: 'Uniswap', pair: '0xp', liquidity: '1000.5' }, { name: 'Other', liquidity: '' }, { name: 'Sushi', liquidity: '250' }] });
  assert.equal(l.totalLiquidityUsd, 1250.5);
  assert.equal(l.poolsWithoutLiquidity, 1);
  assert.equal(liquidity('evm', {}).status, 'unavailable');
});

const mint = (over = {}) => ({ mint: 'MINT', status: 'ok', program: 'spl-token', decimals: 6, supply: '1000', mintAuthority: null, freezeAuthority: null, extensions: [], permanentDelegate: null, transferHookProgram: null, transferHookAuthority: null, transferFeeAuthority: null, transferFeeBasisPoints: null, mintCloseAuthority: null, defaultAccountState: null, pauseAuthority: null, paused: null, ...over });
const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

test('Solana mint: a freeze authority and a permanent delegate are confirmed findings read from the chain', () => {
  const r = buildTokenLookup({
    network: solNet, address: MINT, now: fixed,
    security: gp({ mintable: false, freezable: true }, { metadata: { name: 'Coin', symbol: 'COIN' } }),
    chain: ch({ kind: 'mint_info', slot: 99, mint: mint({ freezeAuthority: 'FREEZE', permanentDelegate: 'DELEG', program: 'token-2022' }) }),
  });
  const m = byId(r, 'solana_mint');
  assert.equal(m.outcome, 'confirmed_finding');
  assert.equal(m.severity, 'high');
  assert.equal(m.source, 'on_chain');
  assert.equal(r.onChain.program, 'token-2022');
  assert.equal(r.onChain.freezeAuthority, 'FREEZE');
  assert.equal(r.identity.symbol, 'COIN');
  assert.equal(r.identity.decimals, 6);
  assert.equal(r.identity.supplySource, 'on_chain');
});

test('Solana: no mint account, or an account that is not a mint, is unavailable with a plain reason', () => {
  const missing = buildTokenLookup({ network: solNet, address: MINT, now: fixed, security: down('missing_data'), chain: ch({ kind: 'mint_info', slot: 1, mint: { mint: MINT, status: 'not_found' } }) });
  assert.equal(byId(missing, 'solana_mint').outcome, 'unavailable');
  assert.match(missing.onChain.note, /No account exists/);
  const bad = buildTokenLookup({ network: solNet, address: MINT, now: fixed, security: down('missing_data'), chain: ch({ kind: 'mint_info', slot: 1, mint: { mint: MINT, status: 'malformed' } }) });
  assert.match(bad.onChain.note, /not a readable/);
});

test('Solana mint with no authorities and no flags is no issue detected', () => {
  const r = buildTokenLookup({ network: solNet, address: MINT, now: fixed, security: gp({ mintable: false, freezable: false, closable: false }), chain: ch({ kind: 'mint_info', slot: 1, mint: mint() }) });
  assert.equal(byId(r, 'solana_mint').outcome, 'no_issue_detected');
  assert.equal(r.status, 'complete');
});

function service({ network = evmNet, results }) {
  const calls = [];
  const prisma = { network: { findUnique: async ({ where }) => (where.id === network.id ? network : null) } };
  const retrieval = { retrieve: async ([t], cap) => { calls.push([cap, t.address, t.network.id]); return { networks: [results[cap]] }; } };
  return { svc: createTokenIntelService({ prisma, retrieval, now: fixed }), calls };
}

test('service: validates the address before any provider call and picks the right on-chain read', async () => {
  const s = service({ results: { token_security: gp({ is_honeypot: false }), evm_contract: ch({ kind: 'evm_contract', blockRef: '1', isContract: true, codeBytes: 5, proxy: null, decimals: 6, totalSupply: '1' }) } });
  await assert.rejects(s.svc.lookup({ userId: 'u' }, 'ethereum', '0x123'), /./);
  await assert.rejects(s.svc.lookup({ userId: 'u' }, 'nowhere', TOKEN), /Network not found/);
  assert.equal(s.calls.length, 0);
  const r = await s.svc.lookup({ userId: 'u' }, 'ethereum', TOKEN.toUpperCase().replace('0X', '0x'));
  assert.deepEqual(s.calls.map((c) => c[0]).sort(), ['evm_contract', 'token_market', 'token_security']);
  assert.equal(r.networkId, 'ethereum');
  const sol = service({ network: solNet, results: { token_security: gp({ mintable: false }), mint_info: ch({ kind: 'mint_info', slot: 1, mint: mint() }) } });
  await sol.svc.lookup({ userId: 'u' }, 'solana-mainnet', MINT);
  assert.deepEqual(sol.calls.map((c) => c[0]).sort(), ['mint_info', 'token_market', 'token_security']);
});

test('GoPlus says proxy but no known pattern is found on-chain: a potential risk, not a clean result', () => {
  const r = buildTokenLookup({ network: evmNet, address: TOKEN, now: fixed, security: gp({ is_honeypot: false, is_proxy: true }), chain: ch({ kind: 'evm_contract', blockRef: '1', isContract: true, codeBytes: 9, proxy: null, decimals: 6, totalSupply: '1' }) });
  const c = byId(r, 'evm_contract');
  assert.equal(c.outcome, 'potential_risk');
  assert.equal(c.confidence, 'low');
  assert.match(c.title, /GoPlus reports this contract is a proxy/);
});

test('a clean on-chain proxy check is medium confidence and says what it did not look for', () => {
  const r = buildTokenLookup({ network: evmNet, address: TOKEN, now: fixed, security: gp({ is_honeypot: false, is_proxy: false }), chain: ch({ kind: 'evm_contract', blockRef: '1', isContract: true, codeBytes: 9, proxy: null, decimals: 6, totalSupply: '1' }) });
  const c = byId(r, 'evm_contract');
  assert.equal(c.confidence, 'medium');
  assert.match(c.title, /Other proxy designs would not be detected/);
});

test('lookup wording never says "held": a flagged token without a symbol reads as "This token"', () => {
  const r = buildTokenLookup({ network: evmNet, address: TOKEN, now: fixed, security: gp({ is_honeypot: true }), chain: ch({ kind: 'evm_contract', blockRef: '1', isContract: true, codeBytes: 9, proxy: null, decimals: 6, totalSupply: '1' }) });
  assert.match(byId(r, 'provider_flags').title, /^This token: GoPlus reports/);
});

test('Solana mint and freeze powers come from the chain, not from the provider', () => {
  const r = buildTokenLookup({ network: solNet, address: MINT, now: fixed, security: gp({ mintable: false, freezable: false }), chain: ch({ kind: 'mint_info', slot: 5, mint: mint({ mintAuthority: 'AUTH', freezeAuthority: null }) }) });
  const m = r.capabilities.find((c) => c.id === 'mintable');
  assert.equal(m.value, true);
  assert.equal(m.source, 'on_chain');
  const f = r.capabilities.find((c) => c.id === 'freezable');
  assert.equal(f.value, false);
  assert.equal(f.source, 'on_chain');
});

test('an EIP-7702 account is reported as a delegating account, never as a clean token contract', () => {
  const to = '0x63c0c19a282a1b52b07dd5a65b58948a07dae32b';
  const r = buildTokenLookup({ network: evmNet, address: TOKEN, now: fixed, security: down('missing_data'), chain: ch({ kind: 'evm_contract', blockRef: '1', isContract: false, delegatedTo: to, codeBytes: 23, proxy: null, decimals: null, totalSupply: null }) });
  const c = byId(r, 'evm_contract');
  assert.equal(c.outcome, 'confirmed_finding');
  assert.match(c.title, /EIP-7702/);
  assert.match(c.title, new RegExp(to));
  assert.equal(r.onChain.delegatedTo, to);
});

// Market data section (Decision 2). Provider results are fakes (MOCK).
test('market: an available price keeps its source, basis and timestamps, and null stays null', () => {
  const base = { network: evmNet, address: TOKEN, now: fixed, security: gp({ is_honeypot: false }), chain: ch({ kind: 'evm_contract', blockRef: '1', isContract: true, codeBytes: 5, proxy: null, decimals: 6, totalSupply: '1' }) };
  const coin = { status: 'available', providerId: 'coingecko', retrievedAt: '2026-12-09T12:00:00.000Z', data: { source: 'coingecko_coin', coinId: 'usd-coin', priceUsd: '1.0', marketCapUsd: '100', marketCapBasis: 'coin_total', fullyDilutedValueUsd: null, marketCapRank: 4, lastUpdatedAt: '2026-12-09T11:59:00.000Z' } };
  const m = buildTokenLookup({ ...base, market: coin }).market;
  assert.deepEqual([m.status, m.source, m.priceSource, m.priceUsd, m.marketCapUsd, m.marketCapBasis, m.fullyDilutedValueUsd, m.providerUpdatedAt, m.retrievedAt], ['available', 'coingecko', 'coingecko_coin', '1.0', '100', 'coin_total', null, '2026-12-09T11:59:00.000Z', '2026-12-09T12:00:00.000Z']);
  const dex = { ...coin, data: { ...coin.data, source: 'coingecko_onchain', coinId: null, marketCapUsd: null, marketCapBasis: 'dex_estimate', lastUpdatedAt: null } };
  const d = buildTokenLookup({ ...base, market: dex }).market;
  assert.deepEqual([d.marketCapUsd, d.marketCapBasis, d.providerUpdatedAt], [null, null, null]);
});

test('market: unavailable keeps the reason, never a zero price, and the lookup stays usable', () => {
  const base = { network: evmNet, address: TOKEN, now: fixed, security: gp({ is_honeypot: false }), chain: ch({ kind: 'evm_contract', blockRef: '1', isContract: true, codeBytes: 5, proxy: null, decimals: 6, totalSupply: '1' }) };
  const miss = buildTokenLookup({ ...base, market: { status: 'unavailable', reason: 'missing_data', providerId: 'coingecko', retrievedAt: null, data: null } });
  assert.deepEqual([miss.market.status, miss.market.reason, 'priceUsd' in miss.market], ['unavailable', 'missing_data', false]);
  assert.match(miss.market.note, /no market data/);
  assert.equal(miss.status, 'complete');
  const none = buildTokenLookup(base).market;
  assert.deepEqual([none.status, none.reason, none.source], ['unavailable', 'unsupported_capability', null]);
  assert.equal(buildTokenLookup({ ...base, market: { status: 'unavailable', reason: 'rate_limited', providerId: 'coingecko', data: null } }).market.reason, 'rate_limited');
});
