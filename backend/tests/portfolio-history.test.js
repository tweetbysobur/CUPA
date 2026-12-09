// Balance history calculations (Decision 1). Pure functions, fixture data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildChanges, coverageFor, diffSnapshots, selectPair, snapshotItems, snapshotVerdict } from '../src/modules/portfolio/history.js';

const snap = (date, items = [], over = {}) => ({ id: `s-${date}`, snapshotDate: date, takenAt: `${date}T01:00:00.000Z`, valueUsd: items.some((i) => i.valueUsd) ? String(items.reduce((t, i) => t + Number(i.valueUsd ?? 0), 0)) : null, items, ...over });
const item = (key, raw, decimals, price, over = {}) => ({ assetKey: key, contract: key === 'native' ? null : key, symbol: key.toUpperCase(), name: null, decimals, rawAmount: raw, priceUsd: price === null ? null : String(price), valueUsd: price === null ? null : String((Number(raw) / 10 ** decimals) * price), ...over });
const NOW = new Date('2026-12-09T12:00:00Z');
const net = (snaps, pair, extra = {}) => ({ walletId: 'w1', networkId: 'ethereum', walletNetworkId: 'wn1', snaps, pair, ...extra });

test('snapshotItems keeps non-zero balances, marks unpriced ones, and never invents a price', () => {
  const native = { rawAmount: '2000000000000000000', decimals: 18, symbol: 'ETH', valuation: { status: 'available', priceUsd: '2000', valueUsd: '4000' } };
  const tokens = { items: [
    { contract: '0xaa', rawAmount: '5', decimals: 0, decimalsKnown: true, symbol: 'A', valuation: { status: 'unavailable', priceUsd: null, valueUsd: null } },
    { contract: '0xbb', rawAmount: '0', decimals: 6, symbol: 'B', valuation: { status: 'available', priceUsd: '1', valueUsd: '0' } },
    { contract: '0xcc', rawAmount: '9', decimals: 6, decimalsKnown: false, symbol: 'C', valuation: { status: 'available', priceUsd: '1', valueUsd: '9' } },
  ] };
  const out = snapshotItems(native, tokens);
  assert.deepEqual(out.map((i) => i.assetKey), ['native', '0xaa', '0xcc']);
  assert.equal(out[1].priceUsd, null);
  assert.equal(out[1].valueUsd, null);
  assert.equal(out[2].decimals, null);
  assert.equal(out[0].valueUsd, '4000');
});

test('a snapshot needs both reads complete. Partial and unavailable reads store nothing', () => {
  assert.equal(snapshotVerdict({ status: 'available' }, { status: 'available' }).ok, true);
  assert.deepEqual(snapshotVerdict({ status: 'available' }, { status: 'partial', reason: 'missing_data' }), { ok: false, reason: 'missing_data' });
  assert.deepEqual(snapshotVerdict({ status: 'unavailable', reason: 'rate_limited' }, { status: 'available' }), { ok: false, reason: 'rate_limited' });
  assert.equal(snapshotVerdict(null, null).ok, false);
});

test('selectPair takes the widest span inside the period and nothing for a single snapshot', () => {
  const s = ['2026-11-25', '2026-12-01', '2026-12-02', '2026-12-08', '2026-12-09'].map((d) => snap(d));
  assert.equal(selectPair(s, 7).start.snapshotDate, '2026-12-02');
  assert.equal(selectPair(s, 1).start.snapshotDate, '2026-12-08');
  assert.equal(selectPair(s, 30).start.snapshotDate, '2026-11-25');
  assert.equal(selectPair(s, 7).spanDays, 7);
  assert.equal(selectPair([snap('2026-12-09')], 7), null);
  assert.equal(selectPair([snap('2026-11-01'), snap('2026-12-09')], 7), null);
});

test('coverage reports gaps, staleness and never fills a missing day', () => {
  const c = coverageFor([snap('2026-12-01'), snap('2026-12-02'), snap('2026-12-05')], { now: NOW });
  assert.deepEqual([c.snapshots, c.spanDays, c.missingDays, c.stale, c.status], [3, 4, 2, true, 'ok']);
  assert.equal(coverageFor([], { now: NOW }).status, 'none');
  assert.equal(coverageFor([snap('2026-12-09')], { now: NOW }).status, 'single');
  assert.equal(coverageFor([snap('2026-12-08'), snap('2026-12-09')], { now: NOW }).stale, false);
});

test('balance change and price change are separated and add up to the value change', () => {
  // 1 ETH at 2000 becomes 1.5 ETH at 3000. Balance effect 0.5 x 2000 = 1000. Price effect 1.5 x 1000 = 1500. Total 2500.
  const start = snap('2026-12-02', [item('native', '1000000000000000000', 18, 2000)]);
  const end = snap('2026-12-09', [item('native', '1500000000000000000', 18, 3000)]);
  const [a] = diffSnapshots(start, end);
  assert.deepEqual([a.status, a.balance.change, a.balance.changePct], ['changed', '0.5', 50]);
  assert.deepEqual([a.value.changeUsd, a.value.balanceEffectUsd, a.value.priceEffectUsd, a.value.priceChangePct, a.value.changePct], [2500, 1000, 1500, 50, 125]);
});

test('price move only: the balance did not change, so the whole value change is price', () => {
  const [a] = diffSnapshots(snap('2026-12-02', [item('0xaa', '100', 0, 10)]), snap('2026-12-09', [item('0xaa', '100', 0, 12)]));
  assert.deepEqual([a.status, a.balance.change, a.value.balanceEffectUsd, a.value.priceEffectUsd, a.value.changeUsd], ['unchanged', '0', 0, 200, 200]);
});

test('balance move only: a sell at an unchanged price is a balance effect, a decrease shows a negative change', () => {
  const [a] = diffSnapshots(snap('2026-12-02', [item('0xaa', '100', 0, 10)]), snap('2026-12-09', [item('0xaa', '40', 0, 10)]));
  assert.deepEqual([a.balance.change, a.balance.changePct, a.value.balanceEffectUsd, a.value.priceEffectUsd, a.value.changeUsd], ['-60', -60, -600, 0, -600]);
});

test('new and removed assets are labelled, with no percentage for a new one', () => {
  const start = snap('2026-12-02', [item('0xold', '10', 0, 5)]);
  const end = snap('2026-12-09', [item('0xnew', '4', 0, 5)]);
  const rows = Object.fromEntries(diffSnapshots(start, end).map((a) => [a.assetKey, a]));
  assert.deepEqual([rows['0xnew'].status, rows['0xnew'].balance.changePct, rows['0xnew'].value.balanceEffectUsd], ['new', null, 20]);
  assert.deepEqual([rows['0xold'].status, rows['0xold'].balance.changePct, rows['0xold'].value.changeUsd, rows['0xold'].value.changePct], ['removed', -100, -50, -100]);
});

test('a missing price keeps the balance change and makes the USD change unavailable, not zero', () => {
  const [a] = diffSnapshots(snap('2026-12-02', [item('0xaa', '100', 0, 10)]), snap('2026-12-09', [item('0xaa', '150', 0, null)]));
  assert.deepEqual([a.balance.change, a.value.status, a.value.reason, a.value.changeUsd, a.value.priceEffectUsd], ['50', 'unavailable', 'no_price', null, null]);
  const [u] = diffSnapshots(snap('2026-12-02', [item('0xaa', '100', null, 10)]), snap('2026-12-09', [item('0xaa', '150', null, 10)]));
  assert.deepEqual([u.balance.change, u.value.reason], [null, 'unknown_decimals']);
  assert.equal(u.balance.changeRaw, '50');
});

test('totals: unavailable networks and missing history are listed, never counted as zero', () => {
  const start = snap('2026-12-02', [item('native', '1000000000000000000', 18, 2000)]);
  const end = snap('2026-12-09', [item('native', '1000000000000000000', 18, 2200)]);
  const ok = net([start, end], { start, end, spanDays: 7 });
  const single = net([snap('2026-12-09')], null, { walletNetworkId: 'wn2', networkId: 'base' });
  const none = net([], null, { walletNetworkId: 'wn3', networkId: 'polygon' });
  const r = buildChanges([ok, single, none], { days: 7, now: NOW });
  assert.equal(r.status, 'available');
  assert.equal(r.basis, 'partial');
  assert.deepEqual([r.totals.startValueUsd, r.totals.endValueUsd, r.totals.changeUsd, r.totals.changePct, r.totals.priceEffectUsd, r.totals.balanceEffectUsd, r.totals.unexplainedUsd], [2000, 2200, 200, 10, 200, 0, 0]);
  assert.deepEqual([r.totals.networksIncluded, r.totals.networksExcluded], [1, 2]);
  assert.deepEqual(r.networks.filter((n) => !n.included).map((n) => [n.networkId, n.reason]), [['base', 'one_snapshot'], ['polygon', 'no_snapshots']]);
});

test('with no usable pair the answer is unavailable, not a zero change', () => {
  const r = buildChanges([net([snap('2026-12-09')], null)], { days: 7, now: NOW });
  assert.deepEqual([r.status, r.reason, r.totals], ['unavailable', 'insufficient_history', null]);
  assert.equal(buildChanges([], { days: 7, now: NOW }).reason, 'no_wallets');
});

test('an unpriced asset leaves an unexplained part in the total and a partial basis', () => {
  const start = snap('2026-12-02', [item('native', '1000000000000000000', 18, 2000), item('0xaa', '100', 0, null)]);
  const end = snap('2026-12-09', [item('native', '1000000000000000000', 18, 2000), item('0xaa', '100', 0, null)]);
  const r = buildChanges([net([start, end], { start, end, spanDays: 7 })], { days: 7, now: NOW });
  assert.deepEqual([r.basis, r.totals.unpricedAssets, r.totals.changeUsd], ['partial', 2, 0]);
});

test('the same asset in two wallets merges, and one unpriced wallet makes the merged value unavailable', () => {
  const s = (raw, p) => snap('2026-12-02', [item('0xaa', raw, 0, p)]);
  const e = (raw, p) => snap('2026-12-09', [item('0xaa', raw, 0, p)]);
  const a = { ...net([s('10', 1), e('20', 1)], { start: s('10', 1), end: e('20', 1), spanDays: 7 }), walletId: 'w1' };
  const b = { ...net([s('5', 1), e('5', 1)], { start: s('5', 1), end: e('5', 1), spanDays: 7 }), walletId: 'w2', walletNetworkId: 'wn2' };
  const m = buildChanges([a, b], { days: 7, now: NOW }).assets[0];
  assert.deepEqual([m.balance.start, m.balance.end, m.balance.change, m.value.changeUsd], ['15', '25', '10', 10]);
  const c = { ...b, pair: { start: s('5', null), end: e('5', null), spanDays: 7 } };
  const m2 = buildChanges([a, c], { days: 7, now: NOW }).assets[0];
  assert.deepEqual([m2.balance.change, m2.value.status], ['10', 'unavailable']);
});
