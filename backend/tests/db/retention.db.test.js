// Retention against a real PostgreSQL database with the real cupa_retention role.
// Skipped unless TEST_DATABASE_URL and TEST_RETENTION_DATABASE_URL are set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { clearDependents } from './cleanup.js';
import { createRetention, policyFromEnv } from '../../src/modules/retention/retention.js';

const url = process.env.TEST_DATABASE_URL;
const retUrl = process.env.TEST_RETENTION_DATABASE_URL;
const skip = url && retUrl ? false : 'database URLs not set';
const NOW = new Date('2026-12-09T12:00:00Z');
const ago = (days) => new Date(NOW.getTime() - days * 86400000);
let owner; let ret; let user;

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  ret = new PrismaClient({ datasources: { db: { url: retUrl } } });
});
beforeEach(async () => {
  if (skip) return;
  for (const t of ['user_session', 'auth_token', 'user_password', 'oauth_identity', 'rate_limit_bucket']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  await clearDependents(owner);
  await owner.$executeRaw`DELETE FROM job`;
  for (const t of ['monitoring_event', 'monitoring_run', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  user = await owner.user.create({ data: { email: 'r@example.com', name: 'r', emailVerifiedAt: new Date() } });
});
after(async () => Promise.all([owner?.$disconnect(), ret?.$disconnect()]));

const retention = () => createRetention({ prisma: ret, now: () => NOW, batchSize: 2 });

test('policy: unset means keep, bad values are refused', () => {
  assert.deepEqual(policyFromEnv({}), { balance_snapshot: 90, audit_log: 365, monitoring_event: 90 });
  assert.deepEqual(policyFromEnv({ RETENTION_JOB_DAYS: '30' }), { balance_snapshot: 90, audit_log: 365, monitoring_event: 90, job: 30 });
  assert.deepEqual(policyFromEnv({ RETENTION_BALANCE_SNAPSHOT_DAYS: '30' }), { balance_snapshot: 30, audit_log: 365, monitoring_event: 90 });
  assert.throws(() => policyFromEnv({ RETENTION_JOB_DAYS: '0' }), /RETENTION_JOB_DAYS/);
  assert.throws(() => policyFromEnv({ RETENTION_JOB_DAYS: 'abc' }), /RETENTION_JOB_DAYS/);
  assert.throws(() => policyFromEnv({ RETENTION_JOB_DAYS: '99999' }), /RETENTION_JOB_DAYS/);
});

test('a dry run counts and deletes nothing; with no period nothing is touched even when applying', { skip }, async () => {
  for (let i = 0; i < 5; i += 1) await owner.job.create({ data: { jobType: 'x', maxAttempts: 1, status: 'succeeded', completedAt: ago(40) } });
  const dry = await retention().run({ policy: { job: 30 }, apply: false });
  assert.equal(dry.find((r) => r.class === 'job').matched, 5);
  assert.equal(await owner.job.count(), 5);
  const none = await retention().run({ policy: {}, apply: true });
  assert.ok(none.every((r) => r.action === 'kept' && r.deleted === 0));
  assert.equal(await owner.job.count(), 5);
});

test('apply deletes only finished jobs older than the period, in batches, and keeps pending, running and recent ones', { skip }, async () => {
  for (let i = 0; i < 5; i += 1) await owner.job.create({ data: { jobType: 'x', maxAttempts: 1, status: 'succeeded', completedAt: ago(40) } });
  await owner.job.create({ data: { jobType: 'x', maxAttempts: 1, status: 'succeeded', completedAt: ago(2) } });
  await owner.job.create({ data: { jobType: 'x', maxAttempts: 1, status: 'pending' } });
  await owner.job.create({ data: { jobType: 'x', maxAttempts: 1, status: 'failed', completedAt: ago(90) } });
  const r = await retention().run({ policy: { job: 30 }, apply: true });
  assert.equal(r.find((x) => x.class === 'job').deleted, 5);
  assert.deepEqual((await owner.job.findMany({ select: { status: true } })).map((j) => j.status).sort(), ['failed', 'pending', 'succeeded']);
});

test('sessions, tokens, rate limit windows and read notifications: only the expired or read ones go', { skip }, async () => {
  const mk = (h, expires, revoked = null) => owner.userSession.create({ data: { userId: user.id, tokenHash: h, createdAt: ago(30), lastSeenAt: ago(30), expiresAt: expires, revokedAt: revoked } });
  const H = (c) => c.repeat(64);
  await mk(H('a'), ago(10)); await mk(H('b'), new Date(NOW.getTime() + 86400000)); await mk(H('c'), new Date(NOW.getTime() + 86400000), ago(9));
  await owner.authToken.create({ data: { userId: user.id, purpose: 'email_verification', tokenHash: H('1'), createdAt: ago(30), expiresAt: ago(8) } });
  await owner.authToken.create({ data: { userId: user.id, purpose: 'email_verification', tokenHash: H('2'), createdAt: new Date(NOW.getTime() - 1000), expiresAt: new Date(NOW.getTime() + 3600000) } });
  await owner.rateLimitBucket.create({ data: { key: `k:${'a'.repeat(64)}`, windowStart: ago(5), count: 1 } });
  await owner.rateLimitBucket.create({ data: { key: `k:${'a'.repeat(64)}`, windowStart: new Date(NOW.getTime() - 60000), count: 1 } });
  await owner.notification.create({ data: { userId: user.id, kind: 'finding_opened', title: 't', body: 'b', dedupKey: 'd1', readAt: ago(20) } });
  await owner.notification.create({ data: { userId: user.id, kind: 'finding_opened', title: 't', body: 'b', dedupKey: 'd2' } });
  await retention().run({ policy: { user_session: 7, auth_token: 7, rate_limit_bucket: 2, notification: 7 }, apply: true });
  assert.deepEqual((await owner.userSession.findMany({ orderBy: { tokenHash: 'asc' } })).map((s) => s.tokenHash), ['b'.repeat(64)]);
  assert.deepEqual((await owner.authToken.findMany()).map((t) => t.tokenHash), ['2'.repeat(64)]);
  assert.equal(await owner.rateLimitBucket.count(), 1);
  assert.deepEqual((await owner.notification.findMany()).map((n) => n.dedupKey), ['d2']);
});

test('investigations: old finished ones go with their tool calls, parents wait for their follow-ups, recent and running stay', { skip }, async () => {
  const old = (q, over = {}) => owner.investigation.create({ data: { userId: user.id, question: q, status: 'completed', createdAt: ago(100), ...over } });
  const parent = await old('parent question');
  const child = await old('child question', { parentInvestigationId: parent.id });
  const lone = await old('lone question');
  await owner.investigationToolCall.create({ data: { investigationId: lone.id, seq: 1, tool: 't', status: 'completed' } });
  await owner.investigation.create({ data: { userId: user.id, question: 'recent question', status: 'completed', createdAt: ago(1) } });
  await owner.investigation.create({ data: { userId: user.id, question: 'running question', status: 'running', createdAt: ago(100) } });
  assert.ok(child);
  await retention().run({ policy: { investigation: 30 }, apply: true });
  assert.deepEqual((await owner.investigation.findMany({ orderBy: { question: 'asc' } })).map((i) => i.question), ['recent question', 'running question']);
  assert.equal(await owner.investigationToolCall.count(), 0);
});

test('the retention role cannot touch findings, assessments, wallets or protective actions, and cannot insert or update anything', { skip }, async () => {
  for (const t of ['security_finding', 'security_check', 'risk_assessment', 'evidence', 'wallet', 'wallet_network', 'protective_action', 'protective_action_event', 'approval', 'app_user']) {
    await assert.rejects(() => ret.$executeRawUnsafe(`DELETE FROM ${t}`), /permission denied/, `${t} delete`);
  }
  await assert.rejects(() => ret.$executeRawUnsafe(`INSERT INTO rate_limit_bucket (key, window_start) VALUES ('x', now())`), /permission denied/);
  await assert.rejects(() => ret.$executeRawUnsafe(`UPDATE job SET status = 'pending'`), /permission denied/);
});

test('read notifications go with their deliveries, and expired Telegram link codes go', { skip }, async () => {
  const mk = (key, readAt) => owner.notification.create({ data: { userId: user.id, kind: 'finding_opened', title: 't', body: 'b', dedupKey: key, readAt } });
  const old = await mk('o', ago(20));
  const fresh = await mk('f', null);
  await owner.notificationDelivery.createMany({ data: [{ notificationId: old.id, channel: 'email' }, { notificationId: fresh.id, channel: 'email' }] });
  const H = (c) => c.repeat(64);
  await owner.telegramLinkCode.create({ data: { userId: user.id, codeHash: H('a'), expiresAt: ago(10), createdAt: ago(11) } });
  await owner.telegramLinkCode.create({ data: { userId: user.id, codeHash: H('b'), expiresAt: new Date(NOW.getTime() + 600000), createdAt: NOW } });
  await retention().run({ policy: { notification: 7, telegram_link_code: 1 }, apply: true });
  assert.deepEqual((await owner.notification.findMany()).map((n) => n.dedupKey), ['f']);
  assert.deepEqual((await owner.notificationDelivery.findMany()).map((d) => d.notificationId), [fresh.id]);
  assert.deepEqual((await owner.telegramLinkCode.findMany()).map((c) => c.codeHash), [H('b')]);
});
