// Partial balance snapshots against real PostgreSQL with the real cupa_api and cupa_worker roles.
// Provider reads are fakes (MOCK). Skipped unless the database URLs are set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { clearDependents } from './cleanup.js';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { createWalletService } from '../../src/modules/wallets/wallet.service.js';
import { createSnapshotter } from '../../src/modules/portfolio/snapshots.js';
import { createHistoryService } from '../../src/modules/portfolio/history.service.js';
import { createPortfolioService } from '../../src/modules/portfolio/portfolio.service.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const skip = url && apiUrl && workerUrl ? false : 'database URLs not set';
const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const DAY = 86400000;
let owner; let api; let worker; let alice; let wallets; let clock;

const ok = (data) => ({ status: 'available', reason: null, providerId: 'coingecko', retrievedAt: new Date().toISOString(), data });
const nat = { rawAmount: '1000000000000000000', decimals: 18, symbol: 'ETH', valuation: { priceUsd: '2000', valueUsd: '2000', status: 'available' }, freshness: 'provider_timestamp', dataTimestamp: '2026-12-09T00:00:00.000Z', complete: true };
const addr = (i) => `0x${i.toString(16).padStart(40, '0')}`;
// n token rows in value order, highest first. Each is worth (1000 - i) dollars.
const rows = (n, from = 0) => Array.from({ length: n }, (_, k) => {
  const i = from + k;
  return { contract: addr(i + 1), providerTokenAddress: addr(i + 1), tokenType: 'non_native', isNative: false, rawAmount: '1000000', decimals: 6, decimalsKnown: true, symbol: `T${i}`, valuation: { priceUsd: String(1000 - i), valueUsd: String(1000 - i), status: 'available' } };
});
const partialRead = (items, over = {}) => ({ status: 'partial', reason: 'missing_data', providerId: 'coingecko', retrievedAt: new Date().toISOString(), data: { items, holdingsStatus: 'partial', holdingsReported: 8535, holdingsReturned: items.length, malformedRows: 0, duplicateRows: 0, freshness: 'provider_timestamp', dataTimestamp: '2026-12-09T00:00:00.000Z', complete: false, ...over } });
const completeRead = (items) => ok({ items, holdingsStatus: 'complete', holdingsReported: items.length, holdingsReturned: items.length, malformedRows: 0, duplicateRows: 0, freshness: 'provider_timestamp', dataTimestamp: '2026-12-09T00:00:00.000Z', complete: true });
function retrievalOf(tokens) {
  const calls = [];
  return { calls, async retrieve(targets, capability) { calls.push(capability); return { capability, overall: 'complete', networks: targets.map(() => (capability === 'native_balance' ? ok(nat) : tokens)) }; } };
}
const snapshotter = (retrieval) => createSnapshotter({ prisma: worker, retrieval, queue: { enqueue: async () => {} }, now: () => clock, options: {} });

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  worker = new PrismaClient({ datasources: { db: { url: workerUrl } } });
  wallets = createWalletService({ prisma: api, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([]) }) });
});
beforeEach(async () => {
  if (skip) return;
  clock = new Date();
  for (const t of ['user_session', 'auth_token', 'user_password', 'oauth_identity']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  await clearDependents(owner);
  for (const t of ['monitoring_event', 'monitoring_run', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  alice = { userId: (await api.user.create({ data: { email: 'alice@example.com', name: 'alice', emailVerifiedAt: new Date() } })).id };
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect(), worker?.$disconnect()]));

const setup = async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'], label: 'w' });
  const wn = (await owner.walletNetwork.findMany({ where: { walletId: w.id } }))[0];
  return { w, wn };
};
// Stores a snapshot on a past day through the real snapshotter by moving its clock.
async function snapshotOn(wnId, daysAgo, tokens) {
  clock = new Date(Date.now() - daysAgo * DAY);
  return snapshotter(retrievalOf(tokens)).snapshot({ walletNetworkId: wnId });
}

test('a wallet over the holdings cap stores a PARTIAL snapshot: 500 tokens plus native, with discovered and captured counts', { skip }, async () => {
  const { wn } = await setup();
  const r = retrievalOf(partialRead(rows(500)));
  const out = await snapshotter(r).snapshot({ walletNetworkId: wn.id });
  assert.deepEqual(out, { stored: true, reason: null, assets: 501, completeness: 'partial' });
  const s = await owner.balanceSnapshot.findFirst({ include: { items: true } });
  assert.equal(s.completeness, 'partial');
  assert.equal(s.holdingsDiscovered, 8536);
  assert.equal(s.holdingsCaptured, 501);
  assert.equal(s.items.length, 501);
  assert.equal(s.captureFloorUsd.toFixed(0), '501');
  // The stored value is the captured part. It is labelled partial, never a portfolio total.
  assert.ok(s.items.some((i) => i.assetKey === 'native'));
  // A repeat the same day costs no provider call.
  const before = r.calls.length;
  assert.equal((await snapshotter(r).snapshot({ walletNetworkId: wn.id })).reason, 'exists');
  assert.equal(r.calls.length, before);
});

test('a complete wallet is still stored as complete with equal counts', { skip }, async () => {
  const { wn } = await setup();
  await snapshotter(retrievalOf(completeRead(rows(3)))).snapshot({ walletNetworkId: wn.id });
  const s = await owner.balanceSnapshot.findFirst();
  assert.deepEqual([s.completeness, s.holdingsDiscovered, s.holdingsCaptured, s.captureFloorUsd], ['complete', 4, 4, null]);
});

test('rows out of value order, malformed rows or an unknown timestamp store nothing and fail the job for retry', { skip }, async () => {
  const { wn } = await setup();
  const asc = [...rows(5)].reverse();
  for (const tokens of [partialRead(asc), partialRead(rows(5), { malformedRows: 2 }), partialRead(rows(5), { freshness: 'unknown' })]) {
    await assert.rejects(snapshotter(retrievalOf(tokens)).snapshot({ walletNetworkId: wn.id }), /incomplete/);
  }
  assert.equal(await owner.balanceSnapshot.count(), 0);
});

test('the database rejects a snapshot whose partial flag and counts disagree', { skip }, async () => {
  const { wn } = await setup();
  const base = { walletNetworkId: wn.id, snapshotDate: new Date('2026-12-01T00:00:00Z'), assetCount: 2, pricedCount: 2 };
  await assert.rejects(owner.balanceSnapshot.create({ data: { ...base, completeness: 'partial', holdingsDiscovered: 2, holdingsCaptured: 2 } }), /balance_snapshot_partial/);
  await assert.rejects(owner.balanceSnapshot.create({ data: { ...base, completeness: 'complete', holdingsDiscovered: 9, holdingsCaptured: 2 } }), /balance_snapshot_partial/);
  await assert.rejects(owner.balanceSnapshot.create({ data: { ...base, completeness: 'maybe', holdingsDiscovered: 2, holdingsCaptured: 2 } }), /balance_snapshot_completeness/);
});

test('history: complete then partial. Ranked-out assets are not captured, never removed. Totals come from complete data only', { skip }, async () => {
  const { w, wn } = await setup();
  const dropped = rows(3);
  await snapshotOn(wn.id, 7, completeRead(dropped)); // holds T0, T1, T2
  // Later the wallet grows past the cap. T2 ranks out, T5 appears.
  const later = [rows(2)[0], rows(2)[1], ...rows(1, 5)];
  await snapshotOn(wn.id, 0, partialRead(later));
  const h = await createHistoryService({ prisma: api, now: () => new Date() }).history(alice, { days: 7, walletId: w.id });
  const c = h.changes;
  assert.equal(c.status, 'available');
  assert.equal(c.basis, 'partial');
  assert.equal(c.totals, null);
  assert.equal(c.partial.networks, 1);
  const a = (sym) => c.assets.find((x) => x.symbol === sym);
  assert.equal(a('T2').status, 'not_comparable');
  assert.equal(a('T2').reason, 'not_captured_end');
  assert.equal(a('T5').status, 'new'); // the earlier snapshot was complete, so it really is new
  assert.equal(a('T0').status, 'unchanged');
  assert.equal(c.counts.removed, 0);
  assert.equal(c.networks[0].partial, true);
  assert.deepEqual(c.networks[0].holdings.end, { completeness: 'partial', holdingsDiscovered: 8536, holdingsCaptured: 4, captureFloorUsd: 995 });
  const cov = h.coverage[0];
  assert.equal(cov.partialSnapshots, 1);
  assert.equal(cov.latest.completeness, 'partial');
  assert.equal(cov.latest.holdingsDiscovered, 8536);
});

test('history: partial then complete. A missing asset is removed, an asset the partial start lacked is not new', { skip }, async () => {
  const { w, wn } = await setup();
  await snapshotOn(wn.id, 7, partialRead(rows(3))); // T0, T1, T2
  await snapshotOn(wn.id, 0, completeRead([rows(1)[0], ...rows(1, 9)])); // T0, T9
  const c = (await createHistoryService({ prisma: api, now: () => new Date() }).history(alice, { days: 7, walletId: w.id })).changes;
  const a = (sym) => c.assets.find((x) => x.symbol === sym);
  assert.equal(a('T1').status, 'removed');
  assert.equal(a('T9').status, 'not_comparable');
  assert.equal(a('T9').reason, 'not_captured_start');
  assert.equal(c.totals, null);
});

test('portfolio response: a partial pair yields no portfolio change and says why. Two complete snapshots still do', { skip }, async () => {
  const { w, wn } = await setup();
  await snapshotOn(wn.id, 7, completeRead(rows(2)));
  await snapshotOn(wn.id, 0, partialRead(rows(2)));
  const empty = { retrieve: async (targets, capability) => ({ capability, overall: 'complete', networks: targets.map((t) => ({ networkId: t.network.id, status: 'unavailable', reason: 'provider_unavailable', providerId: null, retrievedAt: null, data: null })) }) };
  const p = await createPortfolioService({ prisma: api, retrieval: empty }).portfolio(alice, { walletId: w.id });
  assert.equal(p.changes.available, true);
  assert.equal(p.changes.basis, 'partial');
  assert.equal(p.changes.totals, null);
  assert.equal(p.changes.partial.networks, 1);
  assert.match(p.changes.partial.note, /not a portfolio total/);
});

test('grants: the worker still cannot change or delete partial snapshots', { skip }, async () => {
  const { wn } = await setup();
  await snapshotter(retrievalOf(partialRead(rows(3)))).snapshot({ walletNetworkId: wn.id });
  await assert.rejects(worker.balanceSnapshot.updateMany({ data: { completeness: 'complete' } }), /permission denied/);
  await assert.rejects(worker.balanceSnapshot.deleteMany({}), /permission denied/);
});
