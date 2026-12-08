import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestId } from '../src/middleware/request-id.js';
import { approvalEvents, delegateEvents, historyEvent, monitoredFor } from '../src/modules/monitoring/events.js';
import { enqueueSchedule, registerMonitoringJobs, scheduleSlot } from '../src/modules/monitoring/jobs.js';
import { backoffMs, statusFor } from '../src/modules/monitoring/monitor.js';
import { effectiveStatus } from '../src/modules/monitoring/monitoring.service.js';
import { createJobRegistry } from '../src/infrastructure/queue/job-registry.js';
import { createWalletRouter } from '../src/modules/wallets/wallet.routes.js';
import { loadConfig } from '../src/config/env.js';
import { memoryLogger } from './helpers/fixtures.js';

const TX = `0x${'a'.repeat(64)}`;
const token = (over = {}) => ({ txHash: TX.toUpperCase().replace('0X', '0x'), blockNumber: 10, timestamp: '2026-12-07T00:00:00.000Z', direction: 'in', from: '0xAAA', to: '0xBBB', token: { address: '0xCcC' }, rawAmount: '5', ...over });

test('dedup keys: same provider item gives the same key; EVM case ignored; different amount differs', () => {
  const a = historyEvent('activity', token(), { ecosystem: 'evm' });
  const b = historyEvent('activity', { ...token(), from: '0xaaa', token: { address: '0xccc' } }, { ecosystem: 'evm' });
  const c = historyEvent('activity', token({ rawAmount: '6' }), { ecosystem: 'evm' });
  assert.equal(a.dedupKey, b.dedupKey);
  assert.notEqual(a.dedupKey, c.dedupKey);
  assert.equal(a.txHash, TX);
  assert.equal(a.eventType, 'token_transfer');
  assert.equal(a.blockRef, '10');
});

test('dedup keys: Solana is case-sensitive, native uses the provider unique id, long keys are hashed', () => {
  const sol = historyEvent('native_transfers', { txHash: 'AbC', uniqueId: 'AbC', blockNumber: 1, timestamp: '2026-12-07T00:00:00.000Z', direction: 'out' }, { ecosystem: 'solana' });
  assert.equal(sol.dedupKey, 'native:AbC');
  assert.equal(sol.txHash, 'AbC');
  const long = historyEvent('activity', token({ rawAmount: '9'.repeat(600) }), { ecosystem: 'evm' });
  assert.match(long.dedupKey, /^sha256:[0-9a-f]{64}$/);
  const trade = historyEvent('dex_trades', { txHash: TX, blockNumber: 2, timestamp: null, pool: { address: '0xP' }, from: { token: '0x1', amount: '1' }, to: { token: '0x2', amount: '2' } }, { ecosystem: 'evm' });
  assert.equal(trade.occurredAt, null, 'a missing time stays missing');
  assert.equal(trade.direction, null);
});

const approval = (t, s, over = {}) => ({ token: { address: t }, spender: { address: s }, txHash: null, approvedAt: null, ...over });

test('approvals: first run is a marked baseline; later runs record only additions and removals', () => {
  const first = approvalEvents([approval('t1', 's1'), approval('t2', 's2', { txHash: '0xh' })], null, { runId: 'r1' });
  assert.equal(first.events.length, 2);
  assert.ok(first.events.every((e) => e.eventType === 'approval_observed' && e.evidence.baseline === true));
  const same = approvalEvents([approval('t1', 's1'), approval('t2', 's2')], first.keys, { runId: 'r2' });
  assert.equal(same.events.length, 0);
  const next = approvalEvents([approval('t1', 's1'), approval('t3', 's3')], first.keys, { runId: 'r3' });
  assert.deepEqual(next.events.map((e) => e.eventType).sort(), ['approval_observed', 'approval_removed']);
  const removed = next.events.find((e) => e.eventType === 'approval_removed');
  assert.equal(removed.occurredAt, null, 'revocation time is not invented');
  assert.equal(next.events.find((e) => e.eventType === 'approval_observed').evidence.baseline, false);
});

test('status rules: never active before a success; failure is unavailable; lateness is delayed', () => {
  const nowMs = Date.parse('2026-12-07T01:00:00Z');
  const recent = '2026-12-07T00:59:00Z';
  assert.equal(statusFor({ lastSuccessAt: null, outcome: 'ok', nowMs, expectedDelayMs: 900000 }), 'not_started');
  assert.equal(statusFor({ lastSuccessAt: null, outcome: 'failed', nowMs, expectedDelayMs: 900000 }), 'not_started');
  assert.equal(statusFor({ lastSuccessAt: recent, outcome: 'failed', nowMs, expectedDelayMs: 900000 }), 'unavailable');
  assert.equal(statusFor({ lastSuccessAt: recent, outcome: 'degraded', nowMs, expectedDelayMs: 900000 }), 'degraded');
  assert.equal(statusFor({ lastSuccessAt: recent, outcome: 'ok', nowMs, expectedDelayMs: 900000 }), 'active');
  assert.equal(statusFor({ lastSuccessAt: '2026-12-06T00:00:00Z', outcome: 'ok', nowMs, expectedDelayMs: 900000 }), 'delayed');
});

test('backoff doubles per consecutive failure and is capped', () => {
  const o = { intervalMs: 300000, maxBackoffMs: 3600000 };
  assert.deepEqual([1, 2, 3, 10].map((f) => backoffMs(f, o)), [600000, 1200000, 2400000, 3600000]);
});

test('effective status: off unless enabled; turned on but not yet picked up is not_started, never active', () => {
  assert.equal(effectiveStatus({ monitoringEnabled: false, monitoringStatus: 'active' }), 'off');
  assert.equal(effectiveStatus({ monitoringEnabled: true, monitoringStatus: 'paused' }), 'not_started');
  assert.equal(effectiveStatus({ monitoringEnabled: true, monitoringStatus: 'degraded' }), 'degraded');
});

test('scheduler slots: one dedup key per slot; the next slot is chained even when scheduling fails', async () => {
  const at = new Date('2026-12-07T00:00:30Z');
  assert.deepEqual(scheduleSlot(at, 60000), { dedupKey: `monitoring.schedule:${Math.floor(at.getTime() / 60000)}`, availableAt: new Date('2026-12-07T00:00:00Z') });
  const calls = [];
  const queue = { enqueue: async (type, payload, opts) => { calls.push({ type, ...opts }); return 'id'; } };
  await enqueueSchedule(queue, at, 60000);
  const registry = createJobRegistry();
  registerMonitoringJobs(registry, { monitor: { schedule: async () => { throw new Error('db down'); } }, queue, scheduleIntervalMs: 60000, now: () => at });
  await assert.rejects(registry.get('monitoring.schedule').handler({}, { jobId: 'j' }), /db down/);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].dedupKey, `monitoring.schedule:${Math.floor(at.getTime() / 60000) + 1}`);
  assert.throws(() => registry.get('monitoring.check').validatePayload({ walletNetworkId: 'x' }), /walletNetworkId/);
});

test('config: monitoring defaults and bounds', () => {
  const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };
  const c = loadConfig(base);
  assert.deepEqual({ ...c.monitoring }, { intervalMs: 300000, overlapMs: 1800000, scheduleIntervalMs: 60000, maxPagesPerRun: 5 });
  assert.equal(c.worker.concurrency, 4);
  assert.throws(() => loadConfig({ ...base, MONITORING_INTERVAL_MS: '1000' }), /MONITORING_INTERVAL_MS/);
});

const ID = '3f1f8c3e-8a7b-4c55-9a51-6d1f5d2b9c01';
function appWith(monitoringService) {
  const { logger } = memoryLogger();
  const app = express();
  app.use(requestId(), express.json());
  app.use((req, res, next) => { req.auth = { userId: ID, emailVerified: true }; next(); });
  app.use('/w', createWalletRouter({ walletService: {}, monitoringService }));
  app.use(errorHandler(logger, { isProduction: true }));
  return app;
}

test('monitoring routes validate input before any database call', async () => {
  const calls = [];
  const svc = { status: async (...a) => { calls.push(['status', ...a]); return {}; }, setEnabled: async (...a) => { calls.push(['set', ...a]); return {}; }, events: async (...a) => { calls.push(['events', ...a]); return {}; } };
  const app = appWith(svc);
  await request(app).get('/w/not-a-uuid/monitoring').expect(400);
  await request(app).get(`/w/${ID}/monitoring?x=1`).expect(400);
  for (const body of [{}, { enabled: 'yes' }, { enabled: true, networks: [] }, { enabled: true, privateKey: 'x' }]) {
    await request(app).patch(`/w/${ID}/monitoring`).send(body).expect(400);
  }
  await request(app).get(`/w/${ID}/monitoring/events?limit=500`).expect(400);
  await request(app).get(`/w/${ID}/monitoring/events?other=1`).expect(400);
  assert.equal(calls.length, 0);
  await request(app).patch(`/w/${ID}/monitoring`).send({ enabled: true, networks: ['base'] }).expect(200);
  await request(app).get(`/w/${ID}/monitoring/events?network=base&limit=10`).expect(200);
  assert.deepEqual(calls[0].slice(2), [ID, { enabled: true, networks: ['base'] }]);
  assert.deepEqual(calls[1].slice(3), [{ networkId: 'base', cursor: undefined, limit: 10 }]);
});

test('solana delegates: baseline, removal is a fact of the complete read, zero-amount delegates are ignored', () => {
  const a = (delegate, amount = '5') => ({ tokenAccount: 'Acc1111111111111111111111111111111111111111', mint: 'M', program: 'spl-token', delegate, delegatedAmount: delegate ? amount : null, rawAmount: '5', decimals: 0 });
  const first = delegateEvents({ slot: 10, items: [a('D111111111111111111111111111111111111111111')] }, null, { runId: 'r1' });
  assert.equal(first.events[0].eventType, 'delegate_observed');
  assert.equal(first.events[0].evidence.baseline, true);
  const next = delegateEvents({ slot: 11, items: [a(null)] }, first.keys, { runId: 'r2' });
  assert.deepEqual(next.events.map((e) => e.eventType), ['delegate_removed']);
  assert.equal(delegateEvents({ slot: 12, items: [a('D111111111111111111111111111111111111111111', '0')] }, [], { runId: 'r3' }).events.length, 0);
});

test('monitored capabilities depend on the ecosystem', () => {
  assert.ok(monitoredFor('solana').includes('token_accounts') && !monitoredFor('solana').includes('approvals'));
  assert.ok(monitoredFor('evm').includes('approvals') && !monitoredFor('evm').includes('token_accounts'));
});
