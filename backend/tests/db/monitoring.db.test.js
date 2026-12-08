// Continuous Monitoring against a real PostgreSQL database with every
// migration and grants script applied (prisma/sql/README.md).
// The API service runs as cupa_api, the worker logic as cupa_worker; the
// owner connection is used only for setup, cleanup and clock control.
// Providers are fakes: no test calls a real provider.
// Skipped unless all three URLs are set. Never point them at a shared or
// production database: the tests delete every wallet, user, job and event row.
import assert from 'node:assert/strict';
import { clearDependents } from './cleanup.js';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { createJobQueue } from '../../src/infrastructure/queue/job-queue.js';
import { createJobRegistry } from '../../src/infrastructure/queue/job-registry.js';
import { createWorker } from '../../src/infrastructure/queue/worker.js';
import { enqueueSchedule, registerMonitoringJobs } from '../../src/modules/monitoring/jobs.js';
import { createMonitor } from '../../src/modules/monitoring/monitor.js';
import { createMonitoringService } from '../../src/modules/monitoring/monitoring.service.js';
import { ProviderError } from '../../src/modules/wallets/providers/provider-error.js';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { createWalletService } from '../../src/modules/wallets/wallet.service.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const skip = url && apiUrl && workerUrl ? false : 'TEST_DATABASE_URL, TEST_API_DATABASE_URL and TEST_WORKER_DATABASE_URL not set';
let owner;
let api;
let wk;
let wallets;
let monitoring;
let alice;
let bob;

const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const EVM2 = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';
const SOL = 'So11111111111111111111111111111111111111112';
const OTHER = '0x1111111111111111111111111111111111111111';
const silent = { info() {}, warn() {}, error() {}, child() { return silent; } };

// Fake provider: per capability, a function of the request returning data or throwing.
function fakeAdapter(script, coverage = { ethereum: ['native_transfers', 'activity', 'dex_trades', 'approvals'], base: ['native_transfers', 'activity', 'approvals'], 'solana-mainnet': ['native_transfers'] }) {
  const calls = [];
  const call = (cap) => async (req) => {
    calls.push({ cap, network: req.network.id, window: req.window, cursor: req.cursor ?? null });
    const fn = script[cap];
    if (!fn) return { items: [], nextCursor: null, complete: true };
    return fn(req, calls.filter((c) => c.cap === cap).length);
  };
  return { id: 'fake', coverage, calls, nativeTransfers: call('native_transfers'), activity: call('activity'), dexTrades: call('dex_trades'), approvals: call('approvals'), tokenAccounts: call('token_accounts') };
}

const native = (n, ts, over = {}) => ({ txHash: `0x${String(n).padStart(64, '0')}`, uniqueId: `u${n}`, blockNumber: n, timestamp: ts, direction: 'in', kind: 'external', from: OTHER, to: EVM.toLowerCase(), rawAmount: String(n), decimals: 18, ...over });

let clock;
function monitorWith(adapter, options = {}, { timeoutMs = 2000 } = {}) {
  const registry = createProviderRegistry([adapter]);
  const jobRegistry = createJobRegistry();
  const queue = createJobQueue({ prisma: wk, registry: jobRegistry });
  const monitor = createMonitor({ prisma: wk, retrieval: createWalletDataRetrieval({ registry, timeoutMs, now: () => clock }), registry, queue, options: { intervalMs: 300000, overlapMs: 600000, maxPagesPerRun: 2, ...options }, now: () => clock });
  registerMonitoringJobs(jobRegistry, { monitor, queue, scheduleIntervalMs: 60000, now: () => clock });
  return { monitor, queue, jobRegistry };
}
const at = (iso) => { clock = new Date(iso); return clock; };
const wnRow = (walletId, networkId) => owner.walletNetwork.findFirst({ where: { walletId, networkId } });
const events = (wnId) => owner.monitoringEvent.findMany({ where: { walletNetworkId: wnId }, orderBy: { dedupKey: 'asc' } });
// Make every enabled row due, as if the clock had moved past its next check.
const makeDue = () => owner.$executeRaw`UPDATE wallet_network SET next_scheduled_check_at = ${new Date(clock.getTime() - 1000)} WHERE monitoring_enabled`;
async function cycle(m) {
  await m.monitor.schedule();
  const jobs = await owner.job.findMany({ where: { jobType: 'monitoring.check', status: 'pending' } });
  for (const j of jobs) {
    await m.monitor.check({ ...j.payload, jobId: j.id });
    await owner.$executeRaw`UPDATE job SET status = 'succeeded', completed_at = now() WHERE id = ${j.id}::uuid`;
  }
  return jobs.length;
}

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  wk = new PrismaClient({ datasources: { db: { url: workerUrl } } });
  wallets = createWalletService({ prisma: api, retrieval: null });
  monitoring = createMonitoringService({ prisma: api });
});
beforeEach(async () => {
  if (skip) return;
  await clearDependents(owner);
  for (const t of ['monitoring_event', 'monitoring_run', 'job', 'user_session', 'auth_token', 'user_password', 'oauth_identity', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) {
    await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  }
  const verified = (n) => ({ data: { email: `${n}@example.com`, name: n, emailVerifiedAt: new Date() } });
  alice = { userId: (await api.user.create(verified('alice'))).id };
  bob = { userId: (await api.user.create(verified('bob'))).id };
  at('2026-12-07T12:00:00.000Z');
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect(), wk?.$disconnect()]));

test('lifecycle: starts off, turning on is never active before a success, turning off pauses', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum', 'base'] });
  let s = await monitoring.status(alice, w.id);
  assert.deepEqual(s.networks.map((n) => [n.networkId, n.enabled, n.status]), [['base', false, 'off'], ['ethereum', false, 'off']]);

  s = await monitoring.setEnabled(alice, w.id, { enabled: true, networks: ['ethereum'] });
  assert.deepEqual(s.networks.map((n) => [n.networkId, n.status]), [['base', 'off'], ['ethereum', 'not_started']]);

  const m = monitorWith(fakeAdapter({ native_transfers: () => ({ items: [native(1, '2026-12-07T11:55:00.000Z')], nextCursor: null, complete: true }) }));
  await m.monitor.schedule();
  const before = await wnRow(w.id, 'ethereum');
  assert.equal(before.monitoringStatus, 'not_started');
  assert.equal(await owner.job.count({ where: { jobType: 'monitoring.check', status: 'pending' } }), 1, 'only the enabled network is queued');
  assert.equal(await cycle(m), 1);

  s = await monitoring.status(alice, w.id);
  const eth = s.networks.find((n) => n.networkId === 'ethereum');
  assert.equal(eth.status, 'active');
  assert.equal(eth.coverage, 'complete');
  assert.ok(eth.lastSuccessfulCheckAt && eth.nextScheduledCheckAt);
  assert.equal(eth.latestRun.status, 'completed');
  assert.equal(eth.latestRun.eventsRecorded, 1);
  assert.equal((await monitoring.events(alice, w.id, {})).items.length, 1);

  await monitoring.setEnabled(alice, w.id, { enabled: false });
  s = await monitoring.status(alice, w.id);
  assert.ok(s.networks.every((n) => n.status === 'off'));
  await m.monitor.schedule();
  assert.equal((await wnRow(w.id, 'ethereum')).monitoringStatus, 'paused');
  assert.equal((await wnRow(w.id, 'ethereum')).nextScheduledCheckAt, null);
});

test('overlapping windows and repeated runs never duplicate events; checkpoints advance', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  const seen = [native(1, '2026-12-07T11:58:00.000Z'), native(2, '2026-12-07T11:59:00.000Z')];
  const adapter = fakeAdapter({ native_transfers: ({ window }) => ({ items: seen.filter((i) => i.timestamp >= window.from && i.timestamp <= window.to), nextCursor: null, complete: true }) });
  const m = monitorWith(adapter);
  await cycle(m);
  const wn = await wnRow(w.id, 'ethereum');
  assert.equal((await events(wn.id)).length, 2);
  assert.equal(wn.checkpoint.native_transfers.through, '2026-12-07T12:00:00.000Z');

  at('2026-12-07T12:05:00.000Z');
  seen.push(native(3, '2026-12-07T12:03:00.000Z'));
  await makeDue();
  await cycle(m);
  const last = adapter.calls.filter((c) => c.cap === 'native_transfers').at(-1);
  assert.equal(last.window.from, '2026-12-07T11:50:00.000Z', 'window starts one overlap before the checkpoint');
  assert.deepEqual((await events(wn.id)).map((e) => e.dedupKey), ['native:u1', 'native:u2', 'native:u3']);

  // A late event inside the overlap is still caught, once.
  at('2026-12-07T12:10:00.000Z');
  seen.push(native(4, '2026-12-07T12:04:30.000Z'));
  await makeDue();
  await cycle(m);
  assert.equal((await events(wn.id)).length, 4);
  const runs = await owner.monitoringRun.findMany({ where: { walletNetworkId: wn.id } });
  assert.equal(runs.length, 3);
});

test('pagination: unfinished windows resume from the saved cursor in the next run', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  const pages = { null: ['p2', [native(1, '2026-12-07T11:59:00.000Z')]], p2: ['p3', [native(2, '2026-12-07T11:58:00.000Z')]], p3: ['p4', [native(3, '2026-12-07T11:57:00.000Z')]], p4: [null, [native(4, '2026-12-07T11:56:00.000Z')]] };
  const adapter = fakeAdapter({ native_transfers: ({ cursor }) => { const [next, items] = pages[cursor ?? 'null']; return { items, nextCursor: next, complete: !next }; } });
  const m = monitorWith(adapter, { maxPagesPerRun: 2 });
  await cycle(m);
  let wn = await wnRow(w.id, 'ethereum');
  assert.equal((await events(wn.id)).length, 2);
  assert.equal(wn.checkpoint.native_transfers.pending.cursor, 'p3');
  assert.equal(wn.monitoringStatus, 'degraded', 'an unfinished window is not reported as complete');
  const nat = () => adapter.calls.filter((c) => c.cap === 'native_transfers');
  const window1 = nat()[0].window;

  at('2026-12-07T12:05:00.000Z');
  await makeDue();
  await cycle(m);
  wn = await wnRow(w.id, 'ethereum');
  assert.deepEqual(nat().slice(2).map((c) => [c.cursor, c.window.to]), [['p3', window1.to], ['p4', window1.to]]);
  assert.equal((await events(wn.id)).length, 4);
  assert.equal(wn.checkpoint.native_transfers.pending, undefined);
  assert.equal(wn.checkpoint.native_transfers.through, window1.to);
  assert.equal(wn.monitoringStatus, 'active');
});

test('provider failures: timeout and rate limit are recorded, never as no activity, with backoff', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  let mode = 'ok';
  const adapter = fakeAdapter({
    native_transfers: async () => {
      if (mode === 'rate') throw new ProviderError('rate_limited', 'slow down');
      if (mode === 'hang') return new Promise(() => {});
      return { items: [], nextCursor: null, complete: true };
    },
    activity: async () => {
      if (mode !== 'ok') throw new ProviderError('rate_limited', 'slow down');
      return { items: [], nextCursor: null, complete: false };
    },
  });
  const m = monitorWith(adapter, {}, { timeoutMs: 50 });
  await cycle(m);
  let wn = await wnRow(w.id, 'ethereum');
  assert.equal(wn.monitoringStatus, 'active');
  assert.equal(wn.coverage, 'partial', 'structural provider limits show as partial coverage');
  const through = wn.checkpoint.native_transfers.through;

  mode = 'rate';
  at('2026-12-07T12:06:00.000Z');
  await makeDue();
  await cycle(m);
  wn = await wnRow(w.id, 'ethereum');
  assert.equal(wn.monitoringStatus, 'degraded', 'some checks still worked (trades, approvals)');
  assert.equal(wn.lastErrorType, 'rate_limited');
  assert.equal(wn.checkpoint.native_transfers.through, through, 'a failed capability does not advance its checkpoint');

  // Every capability fails: unavailable, consecutive failures grow the delay.
  const all = fakeAdapter({ native_transfers: async () => new Promise(() => {}), activity: async () => { throw new ProviderError('outage', 'down'); }, dex_trades: async () => { throw new ProviderError('rate_limited', 'x'); }, approvals: async () => { throw new ProviderError('timeout', 'x'); } });
  const m2 = monitorWith(all, {}, { timeoutMs: 50 });
  for (const t of ['2026-12-07T12:12:00.000Z', '2026-12-07T12:30:00.000Z']) {
    at(t);
    await makeDue();
    await cycle(m2);
  }
  wn = await wnRow(w.id, 'ethereum');
  assert.equal(wn.monitoringStatus, 'unavailable');
  assert.equal(wn.coverage, 'unavailable');
  assert.equal(wn.consecutiveFailures, 2);
  assert.equal(wn.nextScheduledCheckAt.getTime() - clock.getTime(), 1200000, 'backoff: interval x 2^2');
  const run = await owner.monitoringRun.findFirst({ where: { walletNetworkId: wn.id }, orderBy: { finishedAt: 'desc' } });
  assert.equal(run.status, 'failed');
  assert.equal(run.capabilities.native_transfers.reason, 'provider_timeout');
  assert.equal((await events(wn.id)).length, 0);
});

test('unsupported networks are marked unsupported, not clean', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: SOL, networks: ['solana-mainnet'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  const m = monitorWith(fakeAdapter({}, { ethereum: ['native_transfers'] }));
  await cycle(m);
  const s = await monitoring.status(alice, w.id);
  assert.equal(s.networks[0].status, 'unsupported');
  assert.equal(s.networks[0].coverage, 'unavailable');
  assert.equal(s.networks[0].latestRun.status, 'skipped_unsupported');
});

test('approvals: baseline, then additions and removals, stored once', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['base'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  let list = [{ token: { address: '0xt1' }, spender: { address: '0xs1' }, txHash: '0xa', approvedAt: '2026-12-01T00:00:00.000Z' }];
  const m = monitorWith(fakeAdapter({ approvals: () => ({ kind: 'approvals', items: list, complete: false, limitations: ['provider_index_not_verified'] }) }));
  await cycle(m);
  const wn = await wnRow(w.id, 'base');
  let ev = await events(wn.id);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].evidence.baseline, true);
  list = [{ token: { address: '0xt2' }, spender: { address: '0xs2' }, txHash: '0xb', approvedAt: '2026-12-07T11:00:00.000Z' }];
  at('2026-12-07T12:06:00.000Z');
  await makeDue();
  await cycle(m);
  at('2026-12-07T12:12:00.000Z');
  await makeDue();
  await cycle(m);
  ev = await events(wn.id);
  assert.deepEqual(ev.map((e) => e.eventType).sort(), ['approval_observed', 'approval_observed', 'approval_removed']);
  assert.equal(ev.find((e) => e.eventType === 'approval_removed').occurredAt, null);
});

test('multi-wallet, multi-network: one job per wallet network, isolated checkpoints', { skip }, async () => {
  const w1 = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum', 'base'] });
  const w2 = await wallets.registerWatchOnly(bob, { address: EVM2, networks: ['ethereum'] });
  await monitoring.setEnabled(alice, w1.id, { enabled: true });
  await monitoring.setEnabled(bob, w2.id, { enabled: true });
  const adapter = fakeAdapter({ native_transfers: ({ network, address }) => ({ items: [native(network.id === 'base' ? 7 : 8, '2026-12-07T11:59:00.000Z', { to: address.toLowerCase() })], nextCursor: null, complete: true }) });
  const m = monitorWith(adapter);
  await m.monitor.schedule();
  await m.monitor.schedule(); // a second scheduler pass adds nothing while checks are pending
  assert.equal(await owner.job.count({ where: { jobType: 'monitoring.check' } }), 3);
  await cycle(m);
  const rows = await owner.walletNetwork.findMany({ include: { events: true } });
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.events.length === 1 && r.monitoringStatus === 'active'));
  // Same transaction seen by two wallets is stored once per wallet network.
  assert.equal(await owner.monitoringEvent.count(), 3);
});

test('worker restart: an abandoned check is recovered and finishes without duplicates', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  const adapter = fakeAdapter({ native_transfers: () => ({ items: [native(1, '2026-12-07T11:59:00.000Z')], nextCursor: null, complete: true }) });
  const m = monitorWith(adapter);
  await m.monitor.schedule();
  // Worker A claims the job and dies: lock expires.
  const [claimed] = await m.queue.claim({ workerId: 'worker-a', jobTypes: ['monitoring.check'], limit: 1, lockDurationMs: 60000 });
  assert.ok(claimed);
  await owner.$executeRaw`UPDATE job SET lock_expires_at = now() - interval '1 second' WHERE id = ${claimed.id}::uuid`;
  // A partly finished earlier run already stored the event.
  await m.monitor.check({ ...claimed.payload, jobId: claimed.id });

  // Worker B starts, recovers the lock and runs the job again.
  const worker = createWorker({ queue: m.queue, registry: m.jobRegistry, logger: silent, config: { worker: { id: 'worker-b', pollIntervalMs: 10, lockDurationMs: 60000, concurrency: 2 } } });
  await m.queue.recoverExpired({ retryDelayMs: 0 });
  await owner.$executeRaw`UPDATE job SET available_at = now() - interval '1 second' WHERE status = 'pending'`;
  let n = 0;
  while ((await worker.tick()) > 0 && n < 5) n += 1;
  const job = await owner.job.findUnique({ where: { id: claimed.id } });
  assert.equal(job.status, 'succeeded');
  assert.equal(job.attempts, 2);
  const wn = await wnRow(w.id, 'ethereum');
  assert.equal((await events(wn.id)).length, 1, 'the retried run did not duplicate the event');
  const runs = await owner.monitoringRun.findMany({ where: { walletNetworkId: wn.id } });
  assert.deepEqual(runs.map((r) => r.eventsRecorded).sort(), [0, 1], 'two runs, and the repeat stored nothing new');

  // Start-up enqueues the scheduler for the current slot exactly once.
  assert.ok(await enqueueSchedule(m.queue, new Date(), 60000));
  assert.equal(await enqueueSchedule(m.queue, new Date(), 60000), null);
});

test('ownership: another user cannot read, change or page through monitoring', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  for (const call of [() => monitoring.status(bob, w.id), () => monitoring.setEnabled(bob, w.id, { enabled: true }), () => monitoring.events(bob, w.id, {})]) {
    await assert.rejects(call(), (e) => e.status === 404);
  }
  assert.equal((await wnRow(w.id, 'ethereum')).monitoringEnabled, false);
  await assert.rejects(monitoring.setEnabled(alice, w.id, { enabled: true, networks: ['base'] }), (e) => e.status === 400);
  await assert.rejects(monitoring.status(null, w.id), (e) => e.status === 401);
  // A removed wallet is never monitored.
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  await wallets.removeWallet(alice, w.id);
  const m = monitorWith(fakeAdapter({}));
  assert.equal(await cycle(m), 0);
  assert.equal((await wnRow(w.id, 'ethereum')).monitoringStatus, 'paused');
});

test('events page newest first with a stable cursor', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  const items = Array.from({ length: 5 }, (_, i) => native(i + 1, '2026-12-07T11:59:00.000Z'));
  await cycle(monitorWith(fakeAdapter({ native_transfers: () => ({ items, nextCursor: null, complete: true }) })));
  const p1 = await monitoring.events(alice, w.id, { limit: 3 });
  const p2 = await monitoring.events(alice, w.id, { limit: 3, cursor: p1.nextCursor });
  assert.equal(p1.items.length, 3);
  assert.equal(p2.items.length, 2);
  assert.equal(p2.nextCursor, null);
  assert.equal(new Set([...p1.items, ...p2.items].map((e) => e.id)).size, 5);
  assert.equal(p1.items[0].providerId, 'fake');
  assert.ok(p1.items[0].evidence.txHash);
  await assert.rejects(monitoring.events(alice, w.id, { cursor: 'nope' }), (e) => e.status === 400);
});

test('database rules: events and runs are append-only; the API role cannot write monitoring state', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  await cycle(monitorWith(fakeAdapter({ native_transfers: () => ({ items: [native(1, '2026-12-07T11:59:00.000Z')], nextCursor: null, complete: true }) })));
  await assert.rejects(owner.$executeRaw`UPDATE monitoring_event SET tx_hash = 'x'`, /append-only/);
  await assert.rejects(owner.$executeRaw`UPDATE monitoring_run SET status = 'completed'`, /append-only/);
  await assert.rejects(api.$executeRaw`UPDATE wallet_network SET monitoring_status = 'active'`, /permission denied/);
  await assert.rejects(api.$executeRaw`DELETE FROM monitoring_event`, /permission denied/);
  await assert.rejects(wk.$executeRaw`UPDATE wallet_network SET monitoring_enabled = true`, /permission denied/);
  await assert.rejects(wk.$executeRaw`DELETE FROM monitoring_event`, /permission denied/);
  await assert.rejects(owner.$executeRaw`UPDATE wallet_network SET monitoring_status = 'active', last_successful_check_at = NULL`, /wallet_network_active_needs_success/);
});

test('purging a job keeps its runs: only the job link is cleared', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  await cycle(monitorWith(fakeAdapter({})));
  assert.equal(await owner.monitoringRun.count({ where: { jobId: { not: null } } }), 1);
  await owner.$executeRaw`DELETE FROM job`;
  const runs = await owner.monitoringRun.findMany();
  assert.equal(runs.length, 1);
  assert.equal(runs[0].jobId, null);
});

// Solana delegates: shapes from the live fixture in tests/fixtures/solana (owner 7D1z...o5Sz).
const SOL_OWNER = '7D1z3tgDKA7vMKHwbhw5YchNP8Af5xuvXNJ5fMpQo5Sz';
const SOL_ACC = 'J4j6EyR4huKcWoVisjMn5zQh57p1DaLQ6XwyvWdSRLw4';
const DELEGATE = 'GYFk8mgxw2M8uWLrL1hCfYDMLfAZLDH2VEzcrBoJwgue';
const acct = (delegate) => ({ tokenAccount: SOL_ACC, program: 'spl-token', mint: 'foodQJAztMzX1DKpLaiounNe2BDMds5RNuPC6jsNrDG', owner: SOL_OWNER, rawAmount: '7719', decimals: 0, state: 'initialized', delegate, delegatedAmount: delegate ? '7719' : null, closeAuthority: null });

test('solana: delegates are monitored on-chain, a revoke is a removal, and approvals are not expected', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: SOL_OWNER, networks: ['solana-mainnet'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  let slot = 100;
  let delegate = DELEGATE;
  const m = monitorWith(fakeAdapter({ token_accounts: () => ({ slot, items: [acct(delegate)], mints: {}, malformedRows: 0, complete: true }) }, { 'solana-mainnet': ['native_transfers', 'activity', 'dex_trades', 'token_accounts'] }));
  await cycle(m);
  const wn = await wnRow(w.id, 'solana-mainnet');
  let ev = await events(wn.id);
  assert.deepEqual(ev.map((e) => e.eventType), ['delegate_observed']);
  assert.equal(ev[0].evidence.baseline, true);
  assert.equal(ev[0].blockRef, '100');
  const s = await monitoring.status(alice, w.id);
  assert.notEqual(s.networks[0].coverage, 'partial', 'Solana is not partial for lacking EVM approvals');
  assert.equal(s.networks[0].latestRun.capabilities.approvals, undefined);

  delegate = null;
  slot = 200;
  at('2026-12-07T12:06:00.000Z');
  await makeDue();
  await cycle(m);
  ev = await events(wn.id);
  assert.deepEqual(ev.map((e) => e.eventType).sort(), ['delegate_observed', 'delegate_removed']);
  at('2026-12-07T12:12:00.000Z');
  await makeDue();
  await cycle(m);
  assert.equal((await events(wn.id)).length, 2, 'no repeat events');
});

test('solana: a token account read with skipped rows changes nothing and never records a removal', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: SOL_OWNER, networks: ['solana-mainnet'] });
  await monitoring.setEnabled(alice, w.id, { enabled: true });
  let complete = true;
  const m = monitorWith(fakeAdapter({ token_accounts: () => ({ slot: 1, items: complete ? [acct(DELEGATE)] : [], mints: {}, malformedRows: complete ? 0 : 1, complete }) }, { 'solana-mainnet': ['native_transfers', 'activity', 'dex_trades', 'token_accounts'] }));
  await cycle(m);
  complete = false;
  at('2026-12-07T12:06:00.000Z');
  await makeDue();
  await cycle(m);
  const wn = await wnRow(w.id, 'solana-mainnet');
  assert.deepEqual((await events(wn.id)).map((e) => e.eventType), ['delegate_observed']);
  const run = await owner.monitoringRun.findFirst({ where: { walletNetworkId: wn.id }, orderBy: { finishedAt: 'desc' } });
  assert.equal(run.capabilities.token_accounts.status, 'unavailable');
});
