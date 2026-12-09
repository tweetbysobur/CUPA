// Portfolio Intelligence calculations. Inputs are hand-built provider results, expected numbers are worked out by hand.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPortfolio, concentration, formatAmount } from '../src/modules/portfolio/portfolio.js';

const at = '2026-12-09T10:00:00.000Z';
const ok = (data) => ({ status: 'available', reason: null, providerId: 'coingecko', retrievedAt: at, data });
const down = (reason) => ({ status: 'unavailable', reason, providerId: 'coingecko', retrievedAt: null, data: null });
const val = (priceUsd, valueUsd) => ({ priceUsd, valueUsd, status: priceUsd === null ? 'unavailable' : 'available' });
const native = (rawAmount, decimals, symbol, valuation) => ok({ rawAmount, decimals, symbol, valuation, freshness: 'provider_timestamp', complete: true });
const tokens = (items) => ok({ items, freshness: 'provider_timestamp', holdingsStatus: 'complete', complete: true });
const tok = (contract, symbol, rawAmount, decimals, valuation) => ({ contract, providerTokenAddress: contract, isNative: false, symbol, name: symbol, rawAmount, decimals, decimalsKnown: true, valuation });
const fixed = () => new Date('2026-12-09T11:00:00.000Z');

test('formatAmount is exact for large and small raw amounts and refuses unknown decimals', () => {
  assert.equal(formatAmount('1500000000000000000', 18), '1.5');
  assert.equal(formatAmount('1', 18), '0.000000000000000001');
  assert.equal(formatAmount('123456789', 6), '123.456789');
  assert.equal(formatAmount('100', 0), '100');
  assert.equal(formatAmount('2000000', 6), '2');
  assert.equal(formatAmount('5', null), null);
  assert.equal(formatAmount('abc', 6), null);
});

const wallets = () => [
  {
    id: 'w1', label: 'Main', results: [
      { networkId: 'ethereum', native: native('2000000000000000000', 18, 'ETH', val('2000', '4000')), tokens: tokens([tok('0xaaa1', 'USDC', '3000000000', 6, val('1', '3000')), tok('0xbbb2', 'JUNK', '5', 0, val(null, null))]) },
      { networkId: 'base', native: native('0', 18, 'ETH', val('2000', '0')), tokens: tokens([]) },
    ],
  },
  { id: 'w2', label: 'Second', results: [{ networkId: 'ethereum', native: native('1000000000000000000', 18, 'ETH', val('2000', '2000')), tokens: tokens([tok('0xAAA1', 'USDC', '1000000000', 6, val('1', '1000'))]) }] },
];

test('totals, shares and aggregation across wallets are computed from the provider values', () => {
  const p = buildPortfolio(wallets(), { now: fixed });
  // 4000 + 3000 + 2000 + 1000 = 10000, JUNK has no price
  assert.equal(p.totals.valuedUsd, 10000);
  assert.equal(p.totals.valuedAssets, 2);
  assert.equal(p.totals.unpricedAssets, 1);
  assert.equal(p.basis, 'partial');
  const eth = p.assets.find((a) => a.symbol === 'ETH');
  assert.equal(eth.valueUsd, 6000);
  assert.equal(eth.amount, '3');
  assert.deepEqual(eth.walletIds.sort(), ['w1', 'w2']);
  assert.equal(eth.share, 0.6);
  // The same token under different letter case is one asset.
  const usdc = p.assets.find((a) => a.symbol === 'USDC');
  assert.equal(usdc.valueUsd, 4000);
  assert.equal(usdc.amount, '4000');
  assert.equal(usdc.share, 0.4);
  const junk = p.assets.find((a) => a.symbol === 'JUNK');
  assert.equal(junk.valued, false);
  assert.equal(junk.valueUsd, null);
  assert.equal(junk.share, null);
  assert.deepEqual(junk.issues, ['no_price']);
  assert.deepEqual(p.assets.map((a) => a.symbol), ['ETH', 'USDC', 'JUNK']);
});

test('a zero balance is not a holding', () => {
  const p = buildPortfolio(wallets(), { now: fixed });
  assert.equal(p.assets.some((a) => a.networkId === 'base'), false);
});

test('breakdown by network and by wallet adds up to the total', () => {
  const p = buildPortfolio(wallets(), { now: fixed });
  assert.deepEqual(p.byNetwork, [{ networkId: 'ethereum', valueUsd: 10000, share: 1 }]);
  assert.deepEqual(p.byWallet, [{ walletId: 'w1', valueUsd: 7000, share: 0.7 }, { walletId: 'w2', valueUsd: 3000, share: 0.3 }]);
  assert.equal(p.byWallet.reduce((s, w) => s + w.valueUsd, 0), p.totals.valuedUsd);
});

test('an unavailable network is listed and never counted as zero', () => {
  const w = wallets();
  w[0].results[1] = { networkId: 'base', native: down('provider_timeout'), tokens: down('provider_timeout') };
  const p = buildPortfolio(w, { now: fixed });
  assert.equal(p.totals.networksUnavailable, 1);
  assert.equal(p.totals.valuedUsd, 10000);
  assert.deepEqual(p.issues.filter((i) => i.networkId === 'base').map((i) => [i.part, i.status, i.reason]), [['native', 'unavailable', 'provider_timeout'], ['tokens', 'unavailable', 'provider_timeout']]);
  assert.equal(p.concentration.basis, 'partial');
});

test('every network unavailable: no total is invented and concentration is unavailable', () => {
  const p = buildPortfolio([{ id: 'w', results: [{ networkId: 'ethereum', native: down('rate_limited'), tokens: down('rate_limited') }] }], { now: fixed });
  assert.equal(p.totals.valuedUsd, 0);
  assert.equal(p.totals.valuedAssets, 0);
  assert.equal(p.totals.networksUnavailable, 1);
  assert.equal(p.concentration.status, 'unavailable');
  assert.equal(p.assets.length, 0);
});

test('no wallets gives an empty, honest portfolio', () => {
  const p = buildPortfolio([], { now: fixed });
  assert.equal(p.totals.wallets, 0);
  assert.equal(p.concentration.status, 'unavailable');
  assert.equal(p.basis, 'complete');
});

test('a partial token list is flagged, and unknown decimals or freshness are named', () => {
  const t = ok({ items: [{ ...tok('0xccc3', 'ODD', '7', null, val('1', '7')), decimalsKnown: false }], freshness: 'unknown', holdingsStatus: 'partial', complete: false });
  t.status = 'partial';
  t.reason = 'missing_data';
  const p = buildPortfolio([{ id: 'w', results: [{ networkId: 'ethereum', native: down('timeout'), tokens: t }] }], { now: fixed });
  const odd = p.assets[0];
  assert.equal(odd.amount, null);
  assert.deepEqual(odd.issues.sort(), ['unknown_decimals', 'unknown_freshness']);
  assert.equal(p.networkStatus[0].status, 'partial');
  assert.ok(p.issues.some((i) => i.part === 'tokens' && i.status === 'partial'));
});

test('concentration: dominant asset, top three and dominant network insights with exact shares', () => {
  const mk = (symbol, v, net = 'ethereum') => ({ key: `${net}:${symbol}`, networkId: net, symbol, valued: true, valueUsd: v });
  const assets = [mk('A', 700), mk('B', 150), mk('C', 100), mk('D', 50)];
  const byNetwork = [{ networkId: 'ethereum', valueUsd: 1000, share: 1 }, { networkId: 'base', valueUsd: 0, share: 0 }];
  const c = concentration(assets, byNetwork, 1000, 'complete');
  assert.equal(c.status, 'available');
  assert.equal(c.topAssetShare, 0.7);
  assert.equal(c.topThreeShare, 0.95);
  // 0.49 + 0.0225 + 0.01 + 0.0025 = 0.525
  assert.equal(c.herfindahl, 0.525);
  assert.equal(c.effectiveAssets, 1.9);
  assert.deepEqual(c.insights.map((i) => i.code), ['dominant_asset', 'top_three', 'dominant_network']);
  assert.match(c.insights[0].text, /A on ethereum is 70\.0% of the valued portfolio/);
});

test('concentration: a spread portfolio raises no insight', () => {
  const assets = ['A', 'B', 'C', 'D', 'E'].map((s) => ({ key: s, networkId: 'ethereum', symbol: s, valued: true, valueUsd: 200 }));
  const c = concentration(assets, [{ networkId: 'ethereum', share: 0.5 }, { networkId: 'base', share: 0.5 }], 1000, 'complete');
  assert.deepEqual(c.insights, []);
  assert.equal(c.herfindahl, 0.2);
  assert.equal(c.effectiveAssets, 5);
});

test('balance changes are reported as not available, not as zero', () => {
  const p = buildPortfolio(wallets(), { now: fixed });
  assert.equal(p.changes.available, false);
});

test('a long asset list is cut to the largest, while totals and counts stay over every asset', () => {
  const items = Array.from({ length: 30 }, (_, i) => tok(`0x${String(i + 1).padStart(40, '0')}`, `T${i}`, '1000000', 6, val('1', String(i + 1))));
  const p = buildPortfolio([{ id: 'w', results: [{ networkId: 'ethereum', native: down('missing_data'), tokens: tokens(items) }] }], { now: fixed, maxAssets: 10 });
  assert.equal(p.assets.length, 10);
  assert.equal(p.assetsTotal, 30);
  assert.equal(p.assetsOmitted, 20);
  assert.equal(p.assets[0].symbol, 'T29');
  // 1 + 2 + ... + 30
  assert.equal(p.totals.valuedUsd, 465);
  assert.equal(p.totals.valuedAssets, 30);
});
