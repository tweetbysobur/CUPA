// Account audit history against a real PostgreSQL database with the real application roles.
// Skipped unless the four database URLs are set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { clearDependents } from './cleanup.js';
import { createAudit, parseAuditQuery } from '../../src/modules/audit/audit.js';
import { createRetention, policyFromEnv } from '../../src/modules/retention/retention.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const retUrl = process.env.TEST_RETENTION_DATABASE_URL;
const skip = url && apiUrl && workerUrl && retUrl ? false : 'database URLs not set';
let owner; let api; let worker; let ret; let alice; let bob;
const DAY = 86400000;

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  worker = new PrismaClient({ datasources: { db: { url: workerUrl } } });
  ret = new PrismaClient({ datasources: { db: { url: retUrl } } });
});
beforeEach(async () => {
  if (skip) return;
  for (const t of ['user_session', 'auth_token', 'user_password', 'oauth_identity', 'rate_limit_bucket']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  await clearDependents(owner);
  await owner.$executeRaw`DELETE FROM job`;
  for (const t of ['monitoring_event', 'monitoring_run', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  alice = await owner.user.create({ data: { email: 'alice@example.com', name: 'a', emailVerifiedAt: new Date() } });
  bob = await owner.user.create({ data: { email: 'bob@example.com', name: 'b', emailVerifiedAt: new Date() } });
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect(), worker?.$disconnect(), ret?.$disconnect()]));

const audit = () => createAudit({ prisma: api });
const insertOld = (userId, days, action = 'wallet.added') => owner.$executeRaw`
  INSERT INTO audit_log (occurred_at, actor_type, actor_id, subject_user_id, action, category, outcome)
  VALUES (now() - make_interval(days => ${days}::int), 'user', ${userId}, ${userId}::uuid, ${action}, 'wallet', 'success')`;
const count = () => owner.$queryRaw`SELECT count(*)::int AS n FROM audit_log`.then((r) => r[0].n);

test('api and worker roles can insert and read, never update, delete or truncate', { skip }, async () => {
  for (const [name, c] of [['api', api], ['worker', worker]]) {
    await c.auditLog.create({ data: { actorType: name === 'api' ? 'user' : 'worker', subjectUserId: alice.id, action: 'wallet.added', category: 'wallet', outcome: 'success' } });
    assert.ok((await c.auditLog.findMany()).length >= 1);
    await assert.rejects(c.$executeRawUnsafe(`UPDATE audit_log SET outcome = 'failure'`), /permission denied|append-only/i);
    await assert.rejects(c.$executeRawUnsafe('DELETE FROM audit_log'), /permission denied|append-only|retention/i);
    await assert.rejects(c.$executeRawUnsafe('TRUNCATE audit_log'), /permission denied|not allowed|append-only/i);
  }
  assert.equal(await count(), 2);
});

test('the guard trigger stops the table owner from updating or deleting recent rows', { skip }, async () => {
  await audit().record({ action: 'wallet.added', subjectUserId: alice.id });
  await assert.rejects(owner.$executeRawUnsafe(`UPDATE audit_log SET outcome = 'failure'`), /append-only|not allowed|audit/i);
  await assert.rejects(owner.$executeRawUnsafe('DELETE FROM audit_log'), /append-only|not allowed|audit|retention/i);
  await assert.rejects(owner.$executeRawUnsafe('TRUNCATE audit_log'), /append-only|not allowed|audit/i);
  assert.equal(await count(), 1);
});

test('retention role deletes only rows older than 365 days, whatever period it is told', { skip }, async () => {
  await insertOld(alice.id, 400);
  await insertOld(alice.id, 364);
  await insertOld(alice.id, 1);
  // Direct delete by the retention role: the old row goes, a younger row refuses the statement.
  await assert.rejects(ret.$executeRawUnsafe(`DELETE FROM audit_log WHERE occurred_at > now() - interval '2 days'`), /append-only|not allowed|retention|audit/i);
  await assert.rejects(ret.$executeRawUnsafe(`UPDATE audit_log SET outcome = 'failure'`), /permission denied|append-only/i);
  assert.equal(await count(), 3);
  await ret.$executeRawUnsafe(`DELETE FROM audit_log WHERE occurred_at < now() - interval '366 days'`);
  assert.equal(await count(), 2);
  // An app policy of one day cannot reach younger rows, because the minimum is enforced twice.
  assert.throws(() => policyFromEnv({ RETENTION_AUDIT_LOG_DAYS: '1' }), /RETENTION_AUDIT_LOG_DAYS/);
  assert.throws(() => policyFromEnv({ RETENTION_AUDIT_LOG_DAYS: '364' }), /RETENTION_AUDIT_LOG_DAYS/);
  assert.equal(policyFromEnv({ RETENTION_AUDIT_LOG_DAYS: '400' }).audit_log, 400);
  await assert.rejects(ret.$executeRawUnsafe(`DELETE FROM audit_log WHERE occurred_at < now() - interval '1 day'`), /append-only|not allowed|retention|audit/i);
  assert.equal(await count(), 2);
});

test('retention service dry run counts, apply deletes only expired audit rows', { skip }, async () => {
  await insertOld(alice.id, 500);
  await insertOld(bob.id, 400);
  await insertOld(alice.id, 200);
  await audit().record({ action: 'wallet.added', subjectUserId: alice.id });
  const svc = createRetention({ prisma: ret, batchSize: 1 });
  const dry = await svc.run({ policy: { audit_log: 365 }, apply: false });
  const row = dry.find((r) => r.class === 'audit_log');
  assert.equal(row.matched, 2);
  assert.equal(row.deleted, 0);
  assert.equal(await count(), 4);
  await svc.run({ policy: { audit_log: 365 }, apply: true });
  assert.equal(await count(), 2);
  const left = await owner.$queryRaw`SELECT occurred_at FROM audit_log`;
  for (const r of left) assert.ok(Date.now() - new Date(r.occurred_at).getTime() < 365 * DAY);
});

test('a user sees only their own events, newest first', { skip }, async () => {
  const a = audit();
  await a.record({ action: 'wallet.added', subjectUserId: alice.id });
  await a.record({ action: 'wallet.removed', subjectUserId: bob.id });
  await a.record({ action: 'monitoring.enabled', subjectUserId: alice.id });
  const mine = await a.list({ userId: alice.id }, parseAuditQuery({}));
  assert.equal(mine.items.length, 2);
  assert.deepEqual(mine.items.map((i) => i.action), ['monitoring.enabled', 'wallet.added']);
  const theirs = await a.list({ userId: bob.id }, parseAuditQuery({}));
  assert.equal(theirs.items.length, 1);
  assert.equal(theirs.items[0].action, 'wallet.removed');
  assert.equal(JSON.stringify(mine).includes(bob.id), false);
  await assert.rejects(a.list({}, parseAuditQuery({})));
});

test('filters by category, action, outcome and date range', { skip }, async () => {
  const a = audit();
  await a.record({ action: 'wallet.added', subjectUserId: alice.id });
  await a.record({ action: 'auth.sign_in_failed', subjectUserId: alice.id, outcome: 'failure' });
  await a.record({ action: 'monitoring.enabled', subjectUserId: alice.id });
  await insertOld(alice.id, 30, 'wallet.removed');
  const q = (o) => a.list({ userId: alice.id }, parseAuditQuery(o));
  assert.equal((await q({ category: 'wallet' })).items.length, 2);
  assert.equal((await q({ action: 'wallet.added' })).items.length, 1);
  assert.equal((await q({ outcome: 'failure' })).items.length, 1);
  const to = new Date(Date.now() - 10 * DAY).toISOString();
  const old = await q({ to });
  assert.deepEqual(old.items.map((i) => i.action), ['wallet.removed']);
  const from = new Date(Date.now() - 10 * DAY).toISOString();
  assert.equal((await q({ from })).items.length, 3);
});

test('keyset pagination has no duplicates or gaps and rejects a tampered cursor', { skip }, async () => {
  const a = audit();
  for (let i = 0; i < 7; i += 1) await a.record({ action: 'wallet.added', subjectUserId: alice.id });
  await a.record({ action: 'wallet.added', subjectUserId: bob.id });
  const seen = [];
  let cursor;
  let pages = 0;
  do {
    const page = await a.list({ userId: alice.id }, parseAuditQuery({ limit: '3', ...(cursor ? { cursor } : {}) }));
    seen.push(...page.items.map((i) => i.id));
    cursor = page.nextCursor ?? undefined;
    pages += 1;
  } while (cursor && pages < 10);
  assert.equal(pages, 3);
  assert.equal(seen.length, 7);
  assert.equal(new Set(seen).size, 7);
  assert.throws(() => parseAuditQuery({ cursor: 'not-a-cursor' }), /cursor/);
  // A cursor that names another user's row still returns only the caller's rows.
  const bobRow = await owner.auditLog.findFirst({ where: { subjectUserId: bob.id } });
  const forged = Buffer.from(`${bobRow.occurredAt.toISOString()}|${bobRow.id}`).toString('base64url');
  const out = await a.list({ userId: alice.id }, parseAuditQuery({ cursor: forged }));
  assert.ok(out.items.every((i) => seen.includes(i.id)));
});

test('detail never holds addresses, labels, emails or tokens', { skip }, async () => {
  const a = audit();
  await a.record({
    action: 'wallet.added',
    subjectUserId: alice.id,
    target: { type: 'wallet', id: 'w1' },
    detail: { address: '0x' + 'a'.repeat(40), label: 'My cold wallet', email: 'alice@example.com', token: 'secret-token', networkCount: 2 },
  });
  const row = await owner.auditLog.findFirst();
  const text = JSON.stringify(row);
  for (const bad of ['0x' + 'a'.repeat(40), 'My cold wallet', 'alice@example.com', 'secret-token']) assert.equal(text.includes(bad), false, bad);
});

test('database refuses an oversized or malformed event', { skip }, async () => {
  const big = JSON.stringify({ x: 'y'.repeat(4000) });
  await assert.rejects(api.$executeRawUnsafe(`INSERT INTO audit_log (actor_type, action, category, outcome, detail) VALUES ('user','wallet.added','wallet','success','${big}'::jsonb)`), /audit_log_detail|check/i);
  await assert.rejects(api.$executeRawUnsafe(`INSERT INTO audit_log (actor_type, action, category, outcome) VALUES ('user','BAD ACTION','wallet','success')`), /audit_log_action|check/i);
  await assert.rejects(api.$executeRawUnsafe(`INSERT INTO audit_log (actor_type, action, category, outcome) VALUES ('hacker','wallet.added','wallet','success')`), /audit_log_actor|check/i);
  await assert.rejects(api.$executeRawUnsafe(`INSERT INTO audit_log (actor_type, action, category, outcome, target_type) VALUES ('user','wallet.added','wallet','success','wallet')`), /audit_log_target|check/i);
  assert.equal(await count(), 0);
});
