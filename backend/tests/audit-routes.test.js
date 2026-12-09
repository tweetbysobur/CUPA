// /api/v1/account/audit. Identity, query validation, rate limit and read-only behaviour.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestId } from '../src/middleware/request-id.js';
import { createAuditRouter } from '../src/modules/audit/audit.routes.js';
import { createAudit } from '../src/modules/audit/audit.js';

const ME = '3f1f8c3e-8a7b-4c55-9a51-6d1f5d2b9c01';
const OTHER = '3f1f8c3e-8a7b-4c55-9a51-6d1f5d2b9c02';

function build({ auth = { userId: ME, emailVerified: true }, rows = [], limiter = null } = {}) {
  const calls = [];
  const prisma = { auditLog: { findMany: async (args) => { calls.push(args); return rows; } } };
  const app = express();
  app.use(requestId(), express.json());
  app.use((req, _res, next) => { if (auth) req.auth = auth; next(); });
  app.use('/a', createAuditRouter({ audit: createAudit({ prisma }), limiter }));
  app.use(errorHandler({ error() {}, warn() {}, info() {} }, { isProduction: false }));
  return { app, calls };
}
const row = (n) => ({ id: `3f1f8c3e-8a7b-4c55-9a51-6d1f5d2b9c${String(10 + n)}`, occurredAt: new Date(Date.UTC(2026, 11, 9, 12, 0, n)), actorType: 'user', actorId: ME, subjectUserId: ME, action: 'wallet.added', category: 'wallet', targetType: 'wallet', targetId: 'w1', outcome: 'success', detail: {}, isModelGenerated: false });

test('lists only the caller, never reads a user id from the request', async () => {
  const { app, calls } = build({ rows: [row(1)] });
  const res = await request(app).get('/a').set('X-User-Id', OTHER).query({ userId: OTHER });
  assert.equal(res.status, 400);
  const ok = await request(app).get('/a').set('X-User-Id', OTHER);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['cache-control'], 'no-store');
  assert.equal(calls.at(-1).where.subjectUserId, ME);
  assert.equal(ok.body.data.items.length, 1);
  assert.equal(JSON.stringify(ok.body).includes(ME), false);
  assert.equal(ok.body.data.retentionDays, 365);
});

test('refuses unauthenticated and unverified users', async () => {
  assert.equal((await request(build({ auth: null }).app).get('/a')).status, 401);
  const unverified = await request(build({ auth: { userId: ME, emailVerified: false } }).app).get('/a');
  assert.ok([401, 403].includes(unverified.status));
});

test('rejects bad filters and unknown parameters', async () => {
  const { app } = build();
  for (const q of ['category=nope', 'action=wallet.nope', 'outcome=maybe', 'from=yesterday', 'limit=0', 'limit=101', 'cursor=zzz', 'extra=1', 'from=2026-12-09&to=2026-12-01']) {
    const res = await request(app).get(`/a?${q}`);
    assert.equal(res.status, 400, q);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR', q);
  }
});

test('is read only', async () => {
  const { app } = build();
  for (const m of ['post', 'put', 'patch', 'delete']) assert.equal((await request(app)[m]('/a').send({})).status, 404, m);
});

test('applies the audit_user rate limit', async () => {
  const hits = [];
  const { app } = build({ limiter: { hit: async (bucket, key) => { hits.push([bucket, key]); } } });
  await request(app).get('/a');
  assert.deepEqual(hits, [['audit_user', ME]]);
});

test('types endpoint lists categories and event types', async () => {
  const res = await request(build().app).get('/a/types');
  assert.equal(res.status, 200);
  assert.ok(res.body.data.categories.some((c) => c.id === 'protective_action'));
  assert.ok(res.body.data.actions.every((a) => a.id && a.label && a.category));
});
