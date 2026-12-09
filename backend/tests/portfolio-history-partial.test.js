// Partial balance snapshots. Pure functions, fixture data only (MOCK).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildChanges, captureFloor, coverageFor, diffSnapshots, partialSnapshotItems, PARTIAL_MAX_HOLDINGS, selectPair, snapshotVerdict, valueOrdered } from '../src/modules/portfolio/history.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const item = (key, raw, price, over = {}) => ({ assetKey: key, contract: key === 'native' ? null : key, symbol: key.toUpperCase(), name: null, decimals: 0, rawAmount: String(raw), priceUsd: price === null ? null : String(price), valueUsd: price === null ? null : String(raw * price), ...over });
const snap = (date, items, over = {}) => ({ id: `s-${date}`, snapshotDate: date, takenAt: `${date}T01:00:00.000Z`, valueUsd: String(items.reduce((t, i) => t + Number(i.valueUsd ?? 0), 0)), completeness: 'complete', assetCount: items.length, holdingsDiscovered: items.length, holdingsCaptured: items.length, captureFloorUsd: null, items, ...over });
const part = (date, items, discovered, over = {}) => snap(date, items, { completeness: 'partial', holdingsDiscovered: discovered, holdingsCaptured: items.length, captureFloorUsd: String(Math.min(...items.filter((i) => i.assetKey !== 'native' && i.valueUsd !== null).map((i) => Number(i.valueUsd)))), ...over });
const pair = (start, end) => ({ start, end, spanDays: 7 });
const net = (start, end, id = 'wn1') => ({ walletId: 'w1', networkId: 'ethereum', walletNetworkId: id, snaps: [start, end], pair: pair(start, end) });
const byKey = (assets, k) => assets.find((a) => a.assetKey === k);

const row = (contract, value) => ({ contract, rawAmount: '1', decimals: 0, decimalsKnown: true, valuation: value === null ? { status: 'unavailable' } : { status: 'available', priceUsd: String(value), valueUsd: String(value) } });
const partialTokens = (rows, reported = 8535) => ({ status: 'partial', reason: 'missing_data', data: { items: rows, holdingsStatus: 'partial', holdingsReported: reported, holdingsReturned: rows.length, malformedRows: 0, duplicateRows: 0, freshness: 'provider_timestamp' } });

test('verdict: a token read that is partial only because of the holdings cap makes a PARTIAL snapshot', () => {
  const v = snapshotVerdict({ status: 'available' }, partialTokens([row('0xa', 90), row('0xb', 10), row('0xc', null)]));
  assert.deepEqual(v, { ok: true, reason: null, completeness: 'partial', discovered: 8536 });
  assert.equal(snapshotVerdict({ status: 'available' }, { status: 'available' }).completeness, 'complete');
});

test('verdict: other partial reads still store nothing', () => {
  const ok = [row('0xa', 90)];
  const bad = (over) => snapshotVerdict({ status: 'available' }, { ...partialTokens(ok), data: { ...partialTokens(ok).data, ...over } });
  assert.equal(bad({ malformedRows: 1 }).ok, false);
  assert.equal(bad({ duplicateRows: 1 }).ok, false);
  assert.equal(bad({ freshness: 'unknown' }).ok, false);
  assert.equal(bad({ holdingsReported: 1 }).ok, false);
  assert.equal(bad({ items: [] }).ok, false);
  assert.equal(bad({ holdingsStatus: 'complete' }).ok, false);
  assert.equal(snapshotVerdict({ status: 'partial', reason: 'missing_data' }, partialTokens(ok)).ok, false);
  assert.equal(snapshotVerdict({ status: 'unavailable', reason: 'rate_limited' }, partialTokens(ok)).reason, 'rate_limited');
});

test('verdict: rows out of value order are not trusted as the top holdings', () => {
  assert.equal(valueOrdered([row('a', 9), row('b', 5), row('c', 5), row('d', null)]), true);
  assert.equal(valueOrdered([row('a', 5), row('b', 9)]), false);
  assert.equal(valueOrdered([row('a', null), row('b', 9)]), false);
  const v = snapshotVerdict({ status: 'available' }, partialTokens([row('0xa', 5), row('0xb', 9)]));
  assert.deepEqual(v, { ok: false, reason: 'unverified_order' });
});

test('selection keeps native and at most 500 token rows in provider order, and records the floor', () => {
  const rows = Array.from({ length: 520 }, (_, i) => row(`0x${i}`, 1000 - i));
  const native = { rawAmount: '5', decimals: 0, symbol: 'ETH', valuation: { status: 'available', priceUsd: '1', valueUsd: '5' } };
  const items = partialSnapshotItems(native, { items: rows });
  assert.equal(items.length, PARTIAL_MAX_HOLDINGS + 1);
  assert.equal(items[1].assetKey, '0x0');
  assert.equal(items.at(-1).assetKey, '0x499');
  assert.equal(captureFloor(items), 501);
  assert.equal(captureFloor([items[0]]), null);
});

test('coverage shows the latest snapshot completeness and how many holdings were captured', () => {
  const c = coverageFor([snap('2026-12-08', [item('a', 1, 1)]), part('2026-12-09', [item('native', 1, 1), item('a', 9, 1)], 8536)], { now: NOW });
  assert.equal(c.partialSnapshots, 1);
  assert.deepEqual(c.latest, { completeness: 'partial', holdingsDiscovered: 8536, holdingsCaptured: 2, captureFloorUsd: 9 });
  assert.equal(coverageFor([], { now: NOW }).latest, null);
});

test('complete to partial: an asset ranked out is not captured, not removed. A new asset is new', () => {
  const start = snap('2026-12-02', [item('native', 2, 100), item('a', 10, 1), item('b', 3, 1)]);
  const end = part('2026-12-09', [item('native', 2, 100), item('a', 12, 1), item('c', 7, 1)], 9000);
  const d = diffSnapshots(start, end);
  assert.equal(byKey(d, 'a').status, 'changed');
  assert.equal(byKey(d, 'b').status, 'not_comparable');
  assert.equal(byKey(d, 'b').reason, 'not_captured_end');
  assert.equal(byKey(d, 'b').value.status, 'unavailable');
  assert.equal(byKey(d, 'c').status, 'new');
  assert.equal(byKey(d, 'native').status, 'unchanged');
});

test('partial to complete: an asset missing from the complete end snapshot is removed. One missing from the partial start is not new', () => {
  const start = part('2026-12-02', [item('native', 2, 100), item('a', 10, 1), item('b', 3, 1)], 9000);
  const end = snap('2026-12-09', [item('native', 2, 100), item('a', 10, 1), item('c', 7, 1)]);
  const d = diffSnapshots(start, end);
  assert.equal(byKey(d, 'b').status, 'removed');
  assert.equal(byKey(d, 'c').status, 'not_comparable');
  assert.equal(byKey(d, 'c').reason, 'not_captured_start');
  assert.equal(byKey(d, 'a').status, 'unchanged');
});

test('partial to partial: rankings change, nothing is new or removed unless in both', () => {
  const start = part('2026-12-02', [item('a', 10, 5), item('b', 10, 4), item('c', 10, 3)], 9000);
  const end = part('2026-12-09', [item('a', 10, 6), item('c', 10, 3), item('d', 10, 2)], 9100);
  const d = diffSnapshots(start, end);
  assert.deepEqual(d.map((x) => `${x.assetKey}:${x.status}`).sort(), ['a:unchanged', 'b:not_comparable', 'c:unchanged', 'd:not_comparable']);
  assert.equal(byKey(d, 'a').value.priceEffectUsd, 10);
  assert.equal(byKey(d, 'a').value.balanceEffectUsd, 0);
  assert.equal(byKey(d, 'b').reason, 'not_captured_end');
  assert.equal(byKey(d, 'd').reason, 'not_captured_start');
});

test('a partial pair never feeds portfolio totals and has no portfolio percentage', () => {
  const start = part('2026-12-02', [item('native', 1, 100), item('a', 10, 5)], 9000);
  const end = part('2026-12-09', [item('native', 1, 100), item('a', 10, 6), item('z', 5, 1)], 9000);
  const out = buildChanges([net(start, end)], { days: 7, now: NOW });
  assert.equal(out.status, 'available');
  assert.equal(out.totals, null);
  assert.equal(out.basis, 'partial');
  assert.equal(out.partial.networks, 1);
  assert.equal(out.partial.comparedAssets, 2);
  assert.equal(out.partial.changeUsd, 10);
  assert.match(out.partial.note, /not a portfolio total/);
  assert.equal(out.networks[0].partial, true);
  assert.deepEqual(out.networks[0].holdings.end, { completeness: 'partial', holdingsDiscovered: 9000, holdingsCaptured: 3, captureFloorUsd: 5 });
});

test('totals use complete networks only when a partial network is also present', () => {
  const whole = net(snap('2026-12-02', [item('native', 1, 100)]), snap('2026-12-09', [item('native', 1, 150)]), 'wn1');
  const big = { ...net(part('2026-12-02', [item('native', 1, 100), item('a', 9, 1)], 9000), part('2026-12-09', [item('native', 1, 300), item('a', 9, 1)], 9000), 'wn2'), walletId: 'w2' };
  const out = buildChanges([whole, big], { days: 7, now: NOW });
  assert.equal(out.totals.scope, 'complete_networks_only');
  assert.equal(out.totals.startValueUsd, 100);
  assert.equal(out.totals.endValueUsd, 150);
  assert.equal(out.totals.changePct, 50);
  assert.equal(out.totals.networksIncluded, 1);
  assert.equal(out.totals.networksPartial, 1);
  assert.equal(out.basis, 'partial');
  assert.equal(out.partial.changeUsd, 200);
});

test('complete to complete is unchanged by the new rules', () => {
  const out = buildChanges([net(snap('2026-12-02', [item('native', 1, 100), item('a', 2, 5)]), snap('2026-12-09', [item('native', 1, 100)]))], { days: 7, now: NOW });
  assert.equal(out.basis, 'complete');
  assert.equal(out.totals.scope, 'all_networks');
  assert.equal(out.partial, null);
  assert.equal(out.assets.find((a) => a.assetKey === 'a').status, 'removed');
});

test('the same asset across two wallets is not merged when one wallet did not capture it', () => {
  const w1 = net(snap('2026-12-02', [item('a', 5, 1)]), snap('2026-12-09', [item('a', 6, 1)]), 'wn1');
  const w2 = { ...net(snap('2026-12-02', [item('a', 4, 1)]), part('2026-12-09', [item('x', 1, 1)], 9000), 'wn2'), walletId: 'w2' };
  const out = buildChanges([w1, w2], { days: 7, now: NOW });
  const a = out.assets.find((x) => x.assetKey === 'a');
  assert.equal(a.status, 'not_comparable');
  assert.equal(a.reason, 'not_captured_end');
  assert.equal(a.value.status, 'unavailable');
  assert.equal(a.balance.change, null);
});

test('selectPair still works with partial snapshots in the list', () => {
  const s = [snap('2026-12-01', []), part('2026-12-09', [item('a', 1, 1)], 9000)];
  assert.equal(selectPair(s, 30).end.completeness, 'partial');
});
