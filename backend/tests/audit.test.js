// Account audit history: catalog, detail sanitising, query parsing, DTO. Fakes only (MOCK).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, CATEGORIES, createAudit, parseAuditQuery, safeDetail, toDto } from '../src/modules/audit/audit.js';

const USER = '3f1f8c3e-8a7b-4c55-9a51-6d1f5d2b9c01';

test('every action belongs to a known category and its detail keys never name a secret', () => {
  for (const [name, def] of Object.entries(ACTIONS)) {
    assert.ok(name in ACTIONS && /^[a-z_]+\.[a-z_]+$/.test(name), name);
    assert.ok(def.category in CATEGORIES, `${name} category`);
    for (const key of Object.keys(def.keys)) assert.doesNotMatch(key, /(secret|token|password|private|seed|mnemonic|cookie|authorization|apikey|signature|address|email|label)/i, `${name}.${key}`);
  }
});

test('detail keeps only allowed keys and valid values, and drops everything else', () => {
  const d = safeDetail('wallet.added', { ecosystem: 'evm', networks: ['ethereum', 'base'], address: '0xabc', label: 'my wallet', email: 'a@b.c', extra: 'x' });
  assert.deepEqual(d, { ecosystem: 'evm', networks: ['ethereum', 'base'] });
  assert.deepEqual(safeDetail('wallet.added', { ecosystem: 'bitcoin', networks: ['ETH; DROP'] }), {});
  assert.deepEqual(safeDetail('auth.sign_in', { method: 'password', password: 'hunter2', token: 'abc' }), { method: 'password' });
  assert.deepEqual(safeDetail('unknown.action', { a: 1 }), {});
  assert.deepEqual(safeDetail('auth.sign_in', null), {});
  assert.deepEqual(safeDetail('auth.sign_in', ['password']), {});
});

test('a 64 hex value is accepted only as a transaction hash on protective action events', () => {
  const key = 'ab'.repeat(32);
  assert.deepEqual(safeDetail('protective_action.submission_recorded', { txHash: `0x${key}` }), { txHash: `0x${key}` });
  assert.deepEqual(safeDetail('protective_action.failed', { reason: `0x${key}` }), {});
  assert.deepEqual(safeDetail('wallet.added', { networks: [key] }), {});
  assert.deepEqual(safeDetail('auth.sign_in_failed', { reason: key }), {});
  assert.deepEqual(safeDetail('protective_action.submission_recorded', { txHash: 'not a hash' }), {});
});

const rec = () => {
  const rows = [];
  const prisma = { auditLog: { create: async ({ data }) => { rows.push(data); return { id: 'x' }; } } };
  return { rows, prisma };
};

test('record writes the catalog category, defaults the actor to the user and sanitises detail', async () => {
  const { rows, prisma } = rec();
  const audit = createAudit({ prisma, now: () => new Date('2026-12-09T00:00:00Z') });
  await audit.record({ action: 'wallet.added', subjectUserId: USER, target: { type: 'wallet', id: 'w1' }, detail: { ecosystem: 'evm', address: '0x1' } });
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].category, rows[0].actorType, rows[0].actorId, rows[0].outcome, rows[0].targetType], ['wallet', 'user', USER, 'success', 'wallet']);
  assert.deepEqual(rows[0].detail, { ecosystem: 'evm' });
});

test('record never throws: an unknown action, a missing subject or a database failure is logged and dropped', async () => {
  const warnings = [];
  const logger = { warn: (...a) => warnings.push(a) };
  const { rows, prisma } = rec();
  const audit = createAudit({ prisma, logger });
  await audit.record({ action: 'nope.nope', subjectUserId: USER });
  await audit.record({ action: 'auth.sign_in' });
  await audit.record({ action: 'auth.sign_in', subjectUserId: 'not-a-uuid' });
  await createAudit({ prisma: { auditLog: { create: async () => { throw new Error('db down'); } } }, logger }).record({ action: 'auth.sign_in', subjectUserId: USER });
  assert.equal(rows.length, 0);
  assert.equal(warnings.length, 4);
  assert.ok(warnings.every((w) => !JSON.stringify(w).includes('hunter2')));
});

test('query parsing: defaults, bounds, unknown parameters, bad filters and cursors', () => {
  const q = parseAuditQuery({});
  assert.deepEqual([q.limit, q.category, q.action, q.cursor], [25, null, null, null]);
  assert.equal(parseAuditQuery({ limit: '100' }).limit, 100);
  for (const bad of [{ limit: '0' }, { limit: '101' }, { limit: 'x' }, { category: 'nope' }, { action: 'nope.nope' }, { outcome: 'maybe' }, { from: 'yesterday' }, { from: '2026-12-09', to: '2026-12-01' }, { cursor: 'abc' }, { user: 'x' }, { subjectUserId: USER }, { category: ['wallet', 'auth'] }]) {
    assert.throws(() => parseAuditQuery(bad), (e) => e.name === 'ValidationError' || e.status === 400, JSON.stringify(bad));
  }
  const cursor = Buffer.from(`2026-12-09T00:00:00.000Z|${USER}`).toString('base64url');
  assert.equal(parseAuditQuery({ cursor }).cursor.id, USER);
  assert.equal(parseAuditQuery({ category: 'wallet', outcome: 'failure', from: '2026-12-01', to: '2026-12-09T23:00:00Z' }).from.getUTCDate(), 1);
});

test('list always filters by the signed-in user and builds a keyset page', async () => {
  const seen = [];
  const day = (n) => new Date(Date.UTC(2026, 11, n));
  const rows = [3, 2, 1].map((n) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, occurredAt: day(n), action: 'wallet.added', category: 'wallet', actorType: 'user', outcome: 'success', targetType: 'wallet', targetId: 'w', detail: {}, isModelGenerated: false }));
  const prisma = { auditLog: { findMany: async (args) => { seen.push(args); return rows.slice(0, args.take); } } };
  const audit = createAudit({ prisma });
  const page = await audit.list({ userId: USER }, parseAuditQuery({ limit: '2', category: 'wallet' }));
  assert.equal(seen[0].where.subjectUserId, USER);
  assert.equal(seen[0].take, 3);
  assert.equal(page.items.length, 2);
  assert.ok(page.nextCursor);
  const next = parseAuditQuery({ cursor: page.nextCursor }).cursor;
  assert.equal(next.id, rows[1].id);
  await assert.rejects(audit.list({}, parseAuditQuery({})), (e) => e.status === 401 || /authenticat/i.test(e.message));
});

test('the DTO shows label, resource and detail, and never the subject user id or the actor id', () => {
  const dto = toDto({ id: 'i', occurredAt: new Date('2026-12-09T00:00:00Z'), action: 'wallet.removed', category: 'wallet', actorType: 'user', actorId: USER, subjectUserId: USER, outcome: 'success', targetType: 'wallet', targetId: 'w1', detail: {}, isModelGenerated: false });
  assert.equal(dto.label, 'Wallet removed');
  assert.deepEqual(dto.resource, { type: 'wallet', id: 'w1' });
  assert.ok(!JSON.stringify(dto).includes(USER));
});
