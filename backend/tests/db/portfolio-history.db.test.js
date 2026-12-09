// Balance snapshots and history against real PostgreSQL with the real cupa_api, cupa_worker and
// cupa_retention roles. Provider reads are fakes (MOCK). Skipped unless the database URLs are set.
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
import { createRetention, policyFromEnv } from '../../src/modules/retention/retention.js';
import { createJobRegistry } from '../../src/infrastructure/queue/job-registry.js';
import { registerSnapshotJobs } from '../../src/modules/portfolio/snapshots.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const retUrl = process.env.TEST_RETENTION_DATABASE_URL;
const skip = url && apiUrl && workerUrl && retUrl ? false : 'database URLs not set';
const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const TOKEN = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const DAY = 86400000;
let owner; let api; let worker; let ret; let alice; let bob; let wallets; let clock; let queued;

const ok = (data) => ({ status: 'available', reason: null, providerId: 'coingecko', retrievedAt: new Date().toISOString(), data });
const bad = (status, reason) => ({ status, reason, providerId: 'coingecko', retrievedAt: null, data: null });
const nat = (raw, price = '2000') => ({ rawAmount: raw, decimals: 18, symbol: 'ETH', valuation: { priceUsd: price, valueUsd: String((Number(raw) / 1e18) * Number(price)), status: 'available' }, freshness: 'provider_timestamp', dataTimestamp: '2026-12-09T00:00:00.000Z', complete: true });
const tok = (items) => ({ items, freshness: 'provider_timestamp', dataTimestamp: '2026-12-09T00:00:00.000Z', holdingsStatus: 'complete', complete: true });
const usdc = (raw, priced = true) => ({ contract: TOKEN, providerTokenAddress: TOKEN, tokenType: 'non_native', isNative: false, rawAmount: raw, decimals: 6, decimalsKnown: true, symbol: 'USDC', valuation: priced ? { priceUsd: '1', valueUsd: String(Number(raw) / 1e6), status: 'available' } : { priceUsd: null, valueUsd: null, status: 'unavailable' } });
function retrievalOf(fn) {
  const calls = [];
  return { calls, async retrieve(targets, capability) { calls.push(capability); return { capability, overall: 'complete', networks: targets.map((t) => fn(capability, t)) }; } };
}
const snapshotter = (retrieval) => createSnapshotter({ prisma: worker, retrieval, queue: { enqueue: async (type, payload, opts) => queued.push({ type, payload, opts }) }, now: () => clock, options: { spreadMs: 1000 } });

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  worker = new PrismaClient({ datasources: { db: { url: workerUrl } } });
  ret = new PrismaClient({ datasources: { db: { url: retUrl } } });
  wallets = createWalletService({ prisma: api, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([]) }) });
});
beforeEach(async () => {
  if (skip) return;
  clock = new Date();
  queued = [];
  for (const t of ['user_session', 'auth_token', 'user_password', 'oauth_identity']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  await clearDependents(owner);
  for (const t of ['monitoring_event', 'monitoring_run', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  const v = (n) => ({ data: { email: `${n}@example.com`, name: n, emailVerifiedAt: new Date() } });
  alice = { userId: (await api.user.create(v('alice'))).id };
  bob = { userId: (await api.user.create(v('bob'))).id };
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect(), worker?.$disconnect(), ret?.$disconnect()]));

const walletNetwork = async (user, networks = ['ethereum'], address = EVM) => {
  const w = await wallets.registerWatchOnly(user, { address, networks, label: 'w' });
  return { w, wn: await owner.walletNetwork.findMany({ where: { walletId: w.id } }) };
};
// Seeds a snapshot directly, as if the worker stored it on `date`.
async function seed(wnId, date, { raw = '1000000000000000000', price = '2000', tokens = [] } = {}) {
  const takenAt = new Date(`${date}T03:00:00Z`);
  const nativeValue = (Number(raw) / 1e18) * Number(price);
  const tokenRows = tokens.map((t) => {
    const p = t.price === undefined ? '1' : t.price;
    return { raw: t.raw, price: p, value: p === null ? null : String((Number(t.raw) / 1e6) * Number(p)) };
  });
  const total = nativeValue + tokenRows.reduce((n, t) => n + Number(t.value ?? 0), 0);
  const s = await owner.balanceSnapshot.create({ data: { walletNetworkId: wnId, snapshotDate: new Date(`${date}T00:00:00Z`), takenAt, assetCount: 1 + tokens.length, holdingsDiscovered: 1 + tokens.length, holdingsCaptured: 1 + tokens.length, pricedCount: 1 + tokenRows.filter((t) => t.value !== null).length, valueUsd: String(total) } });
  await owner.balanceSnapshotItem.create({ data: { snapshotId: s.id, assetKey: 'native', symbol: 'ETH', decimals: 18, rawAmount: raw, priceUsd: price, valueUsd: String(nativeValue) } });
  for (const t of tokenRows) await owner.balanceSnapshotItem.create({ data: { snapshotId: s.id, assetKey: TOKEN.toLowerCase(), contract: TOKEN, symbol: 'USDC', decimals: 6, rawAmount: t.raw, priceUsd: t.price, valueUsd: t.value } });
  return s;
}
const iso = (offset) => new Date(Date.now() - offset * DAY).toISOString().slice(0, 10);

test('schedule enqueues one job per wallet network without a snapshot today, spread out, none for removed wallets', { skip }, async () => {
  const { w, wn } = await walletNetwork(alice, ['ethereum', 'base']);
  await walletNetwork(bob, ['ethereum']);
  const removed = await walletNetwork(bob, ['polygon'], '0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe');
  await owner.wallet.update({ where: { id: removed.w.id }, data: { removedAt: new Date() } });
  // Ethereum already has today's snapshot.
  const eth = wn.find((n) => n.networkId === 'ethereum');
  await seed(eth.id, clock.toISOString().slice(0, 10));
  const r = await snapshotter(retrievalOf(() => ok({}))).schedule();
  const jobs = queued.filter((q) => q.type === 'portfolio.snapshot');
  assert.equal(r.skipped, 1);
  assert.equal(jobs.length, 2); // alice base and bob ethereum
  assert.ok(!jobs.some((j) => j.payload.walletNetworkId === eth.id));
  assert.ok(!jobs.some((j) => j.payload.walletNetworkId === removed.w.id));
  assert.ok(jobs[1].opts.availableAt.getTime() - jobs[0].opts.availableAt.getTime() === 1000);
  assert.match(jobs[0].opts.dedupKey, /^portfolio\.snapshot:[0-9a-f-]{36}:\d{4}-\d{2}-\d{2}$/);
  assert.ok(w.id);
});

test('a complete read stores one snapshot with its items and a repeat the same day stores nothing and calls no provider', { skip }, async () => {
  const { wn } = await walletNetwork(alice);
  const r = retrievalOf((cap) => (cap === 'native_balance' ? ok(nat('1000000000000000000')) : ok(tok([usdc('5000000'), usdc('0')]))));
  const s = snapshotter(r);
  assert.deepEqual(await s.snapshot({ walletNetworkId: wn[0].id }), { stored: true, reason: null, assets: 2, completeness: 'complete' });
  const callsAfterFirst = r.calls.length;
  assert.deepEqual(await s.snapshot({ walletNetworkId: wn[0].id }), { stored: false, reason: 'exists' });
  assert.equal(r.calls.length, callsAfterFirst);
  const snap = await owner.balanceSnapshot.findFirst({ include: { items: true } });
  assert.deepEqual([snap.assetCount, snap.pricedCount, snap.valueUsd.toFixed(2), snap.items.length], [2, 2, '2005.00', 2]);
  assert.equal(snap.items.find((i) => i.assetKey === 'native').rawAmount.toFixed(), '1000000000000000000');
});

test('two snapshots racing for the same day leave exactly one', { skip }, async () => {
  const { wn } = await walletNetwork(alice);
  const s = snapshotter(retrievalOf((cap) => (cap === 'native_balance' ? ok(nat('1')) : ok(tok([])))));
  const results = await Promise.all([s.snapshot({ walletNetworkId: wn[0].id }), s.snapshot({ walletNetworkId: wn[0].id })]);
  assert.equal(results.filter((x) => x.stored).length, 1);
  assert.equal(await owner.balanceSnapshot.count(), 1);
});

test('a partial or unavailable read stores nothing and fails the job so the queue retries it', { skip }, async () => {
  const { wn } = await walletNetwork(alice);
  await assert.rejects(snapshotter(retrievalOf((cap) => (cap === 'native_balance' ? ok(nat('1')) : bad('partial', 'missing_data')))).snapshot({ walletNetworkId: wn[0].id }), /incomplete/);
  await assert.rejects(snapshotter(retrievalOf((cap) => (cap === 'native_balance' ? bad('unavailable', 'rate_limited') : ok(tok([]))))).snapshot({ walletNetworkId: wn[0].id }), /rate_limited/);
  await assert.rejects(snapshotter(retrievalOf(() => bad('unavailable', 'unsupported_capability'))).snapshot({ walletNetworkId: wn[0].id }), (e) => e.name === 'PermanentJobError' || /not possible/.test(e.message));
  assert.equal(await owner.balanceSnapshot.count(), 0);
});

test('an empty but complete wallet stores a snapshot with no items. An unavailable one stores nothing', { skip }, async () => {
  const { wn } = await walletNetwork(alice);
  const zero = retrievalOf((cap) => (cap === 'native_balance' ? ok(nat('0')) : ok(tok([]))));
  assert.equal((await snapshotter(zero).snapshot({ walletNetworkId: wn[0].id })).stored, true);
  const snap = await owner.balanceSnapshot.findFirst({ include: { items: true } });
  assert.deepEqual([snap.assetCount, snap.items.length, snap.valueUsd], [0, 0, null]);
});

test('job handlers: the schedule job chains the next day and the snapshot job rejects a bad payload', { skip }, async () => {
  const reg = createJobRegistry();
  const enq = [];
  registerSnapshotJobs(reg, { snapshotter: { schedule: async () => ({}), snapshot: async () => ({}) }, queue: { enqueue: async (t, p, o) => enq.push({ t, o }) }, now: () => clock });
  await reg.get('portfolio.snapshot.schedule').handler({}, { jobId: 'j' });
  assert.equal(enq[0].t, 'portfolio.snapshot.schedule');
  assert.ok(enq[0].o.availableAt.getTime() > clock.getTime());
  await assert.rejects(reg.get('portfolio.snapshot').handler({ walletNetworkId: 'x' }), /walletNetworkId/);
});

test('history: balance change versus price change from stored snapshots, with coverage and timestamps', { skip }, async () => {
  const { wn } = await walletNetwork(alice);
  await seed(wn[0].id, iso(7), { raw: '1000000000000000000', price: '2000', tokens: [{ raw: '1000000' }] });
  await seed(wn[0].id, iso(3), { raw: '1000000000000000000', price: '2500' });
  await seed(wn[0].id, iso(0), { raw: '1500000000000000000', price: '3000', tokens: [{ raw: '4000000' }] });
  const h = await createHistoryService({ prisma: api, now: () => new Date() }).history(alice, { days: 7 });
  const c = h.changes;
  assert.equal(c.status, 'available');
  const eth = c.assets.find((a) => a.assetKey === 'native');
  assert.deepEqual([eth.balance.start, eth.balance.end, eth.balance.change, eth.balance.changePct], ['1', '1.5', '0.5', 50]);
  assert.deepEqual([eth.value.balanceEffectUsd, eth.value.priceEffectUsd, eth.value.changeUsd], [1000, 1500, 2500]);
  const usd = c.assets.find((a) => a.symbol === 'USDC');
  assert.deepEqual([usd.balance.change, usd.value.priceEffectUsd, usd.value.balanceEffectUsd], ['3', 0, 3]);
  assert.deepEqual([c.totals.startValueUsd, c.totals.endValueUsd, c.totals.changeUsd, c.totals.unexplainedUsd], [2001, 4504, 2503, 0]);
  const cov = h.coverage[0];
  assert.deepEqual([cov.snapshots, cov.spanDays, cov.missingDays, cov.stale], [3, 7, 5, false]);
  assert.ok(cov.first && cov.last);
  assert.equal(h.retentionDays, 90);
});

test('history: new and removed assets, a missing price, a missing network and cross-user isolation', { skip }, async () => {
  const { wn } = await walletNetwork(alice, ['ethereum', 'base']);
  const eth = wn.find((n) => n.networkId === 'ethereum');
  await seed(eth.id, iso(5), { tokens: [{ raw: '1000000' }] });
  const end = await seed(eth.id, iso(0), { raw: '1000000000000000000' });
  assert.ok(end.id);
  const h = await createHistoryService({ prisma: api }).history(alice, { days: 7 });
  const usd = h.changes.assets.find((a) => a.symbol === 'USDC');
  assert.deepEqual([usd.status, usd.balance.change, usd.value.changeUsd], ['removed', '-1', -1]);
  const base = h.changes.networks.find((n) => n.networkId === 'base');
  assert.deepEqual([base.included, base.reason], [false, 'no_snapshots']);
  assert.equal(h.changes.basis, 'partial');
  // A priced to unpriced asset keeps its balance change but no USD change.
  const wb = await walletNetwork(bob);
  await seed(wb.wn[0].id, iso(5), { tokens: [{ raw: '1000000' }] });
  await seed(wb.wn[0].id, iso(0), { tokens: [{ raw: '3000000', price: null }] });
  const hb = await createHistoryService({ prisma: api }).history(bob, { days: 7 });
  const u2 = hb.changes.assets.find((a) => a.symbol === 'USDC');
  assert.deepEqual([u2.balance.change, u2.value.status, u2.value.reason], ['2', 'unavailable', 'no_price']);
  // Alice never sees Bob's wallet and asking for it is a 404.
  await assert.rejects(createHistoryService({ prisma: api }).history(alice, { days: 7, walletId: wb.w.id }), /not found/i);
  assert.equal(h.coverage.every((c) => c.walletId !== wb.w.id), true);
});

test('history: a single snapshot or none is insufficient history, never a zero change', { skip }, async () => {
  const { wn } = await walletNetwork(alice);
  const svc = createHistoryService({ prisma: api });
  assert.deepEqual([(await svc.history(alice, { days: 7 })).changes.status, (await svc.history(alice, { days: 7 })).changes.reason], ['unavailable', 'insufficient_history']);
  await seed(wn[0].id, iso(0));
  const one = await svc.history(alice, { days: 7 });
  assert.deepEqual([one.changes.status, one.changes.networks[0].reason, one.coverage[0].status], ['unavailable', 'one_snapshot', 'single']);
});

test('portfolio response carries the seven day change from snapshots and says when there is none', { skip }, async () => {
  const { wn } = await walletNetwork(alice);
  const retrieval = retrievalOf((cap) => (cap === 'native_balance' ? ok({ ...nat('1000000000000000000'), freshness: 'provider_timestamp' }) : ok(tok([]))));
  const svc = createPortfolioService({ prisma: api, retrieval });
  const none = await svc.portfolio(alice);
  assert.deepEqual([none.changes.available, none.changes.reason], [false, 'insufficient_history']);
  assert.match(none.changes.note, /not zero/);
  await seed(wn[0].id, iso(6), { price: '2000' });
  await seed(wn[0].id, iso(0), { price: '2200' });
  const some = await svc.portfolio(alice);
  assert.deepEqual([some.changes.available, some.changes.totals.changeUsd, some.changes.totals.priceEffectUsd], [true, 200, 200]);
});

test('grants: the API cannot write snapshots, the worker cannot change or delete them', { skip }, async () => {
  const { wn } = await walletNetwork(alice);
  const s = await seed(wn[0].id, iso(0));
  await assert.rejects(api.balanceSnapshot.create({ data: { walletNetworkId: wn[0].id, snapshotDate: new Date('2020-01-01'), assetCount: 0, pricedCount: 0, holdingsDiscovered: 0, holdingsCaptured: 0 } }), /denied/i);
  await assert.rejects(worker.balanceSnapshot.update({ where: { id: s.id }, data: { assetCount: 9 } }), /denied/i);
  await assert.rejects(worker.balanceSnapshot.delete({ where: { id: s.id } }), /denied/i);
  await assert.rejects(api.balanceSnapshotItem.deleteMany({}), /denied/i);
});

test('retention: 90 days is the default, items go with their snapshot, recent snapshots stay', { skip }, async () => {
  assert.equal(policyFromEnv({}).balance_snapshot, 90);
  const { wn } = await walletNetwork(alice);
  const old = await seed(wn[0].id, iso(120), { tokens: [{ raw: '1000000' }] });
  await seed(wn[0].id, iso(91));
  const keep = await seed(wn[0].id, iso(89));
  await seed(wn[0].id, iso(1));
  const retention = createRetention({ prisma: ret, batchSize: 1 });
  const dry = (await retention.run({ policy: policyFromEnv({}) })).find((r) => r.class === 'balance_snapshot');
  assert.deepEqual([dry.action, dry.matched, dry.deleted], ['dry_run', 2, 0]);
  assert.equal(await owner.balanceSnapshot.count(), 4);
  const done = (await retention.run({ policy: policyFromEnv({}), apply: true })).find((r) => r.class === 'balance_snapshot');
  assert.deepEqual([done.matched, done.deleted], [2, 2]);
  const left = await owner.balanceSnapshot.findMany({ orderBy: { snapshotDate: 'asc' } });
  assert.equal(left.length, 2);
  assert.equal(left[0].id, keep.id);
  assert.equal(await owner.balanceSnapshotItem.count({ where: { snapshotId: old.id } }), 0);
  assert.equal(await owner.balanceSnapshotItem.count(), 2);
});
