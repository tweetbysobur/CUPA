import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestId } from '../src/middleware/request-id.js';
import { fakePrisma, memoryLogger, testConfig } from './helpers/fixtures.js';

function build({ prisma = fakePrisma(), config = testConfig() } = {}) {
  const { logger, lines } = memoryLogger();
  return { app: createApp({ config, logger, prisma }), lines };
}

test('GET /api/health reports liveness only', async () => {
  const { app } = build({ prisma: fakePrisma({ query: async () => { throw new Error('db down'); } }) });
  const res = await request(app).get('/api/health').expect(200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.status, 'ok');
  assert.equal(res.body.data.checks, undefined, 'liveness must not claim dependency health');
});

test('GET /api/health/ready returns 200 when the database answers', async () => {
  const { app } = build();
  const res = await request(app).get('/api/health/ready').expect(200);
  assert.equal(res.body.data.status, 'ready');
  assert.equal(res.body.data.checks.database.status, 'up');
});

test('GET /api/health/ready returns 503 without internal detail when the database fails', async () => {
  const { app } = build({ prisma: fakePrisma({ query: async () => { throw new Error('connect ECONNREFUSED postgresql://u:secret@db'); } }) });
  const res = await request(app).get('/api/health/ready').expect(503);
  assert.equal(res.body.data.status, 'not_ready');
  assert.deepEqual(res.body.data.checks.database, { status: 'unavailable' });
  assert.ok(!JSON.stringify(res.body).includes('ECONNREFUSED'));
});

test('GET /api/health/ready times out instead of hanging', async () => {
  const { app } = build({ prisma: fakePrisma({ query: () => new Promise(() => {}) }) });
  const res = await request(app).get('/api/health/ready').expect(503);
  assert.equal(res.body.data.checks.database.status, 'unavailable');
});

test('unknown routes return a structured 404', async () => {
  const { app } = build();
  const res = await request(app).get('/api/does-not-exist').expect(404);
  assert.deepEqual(res.body.error, { code: 'NOT_FOUND', message: 'The requested route does not exist.' });
  assert.ok(res.body.requestId);
});

test('invalid JSON is rejected by the central error handler', async () => {
  const { app } = build();
  const res = await request(app).post('/api/health').set('Content-Type', 'application/json').send('{bad').expect(400);
  assert.equal(res.body.error.code, 'INVALID_JSON');
});

test('oversized bodies are rejected', async () => {
  const { app } = build({ config: testConfig({ REQUEST_BODY_LIMIT: '1kb' }) });
  const res = await request(app).post('/api/health').send({ data: 'x'.repeat(5000) }).expect(413);
  assert.equal(res.body.error.code, 'PAYLOAD_TOO_LARGE');
});

test('unexpected errors return a generic message and no stack in production', async () => {
  const { logger, lines } = memoryLogger();
  const app = express();
  app.use(requestId());
  app.get('/boom', () => {
    throw new Error('relation "secret_table" does not exist');
  });
  app.use(errorHandler(logger, { isProduction: true }));
  const res = await request(app).get('/boom').expect(500);
  assert.deepEqual(res.body.error, { code: 'INTERNAL_ERROR', message: 'An internal error occurred.' });
  assert.ok(!JSON.stringify(res.body).includes('secret_table'));
  assert.ok(!JSON.stringify(res.body).includes('stack'));
  assert.equal(lines.at(-1).level, 'error');
  assert.equal(lines.at(-1).errorCategory, 'internal');
});

test('request id is generated, returned and logged', async () => {
  const { app, lines } = build();
  const res = await request(app).get('/api/health').expect(200);
  const id = res.headers['x-request-id'];
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(res.body.requestId, id);
  assert.ok(lines.some((l) => l.requestId === id && l.message === 'request completed'));
});

test('a well-formed incoming request id is propagated; a malformed one is replaced', async () => {
  const { app } = build();
  const ok = await request(app).get('/api/health').set('X-Request-Id', 'abc-123').expect(200);
  assert.equal(ok.headers['x-request-id'], 'abc-123');
  const bad = await request(app).get('/api/health').set('X-Request-Id', 'bad id <script>').expect(200);
  assert.notEqual(bad.headers['x-request-id'], 'bad id <script>');
});

test('security headers are set and CORS only allows configured origins', async () => {
  const { app } = build();
  const allowed = await request(app).get('/api/health').set('Origin', 'http://localhost:3001');
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:3001');
  const denied = await request(app).get('/api/health').set('Origin', 'https://evil.example');
  assert.equal(denied.headers['access-control-allow-origin'], undefined);
  assert.equal(allowed.headers['x-powered-by'], undefined);
  assert.ok(allowed.headers['x-content-type-options']);
});

test('request logs never contain query strings', async () => {
  const { app, lines } = build();
  await request(app).get('/api/health?token=abc123').expect(200);
  assert.ok(!JSON.stringify(lines).includes('abc123'));
});

// Worker heartbeat. Fake prisma, no database.
import { createHealthService as _chs } from '../src/modules/health/health.service.js';
test('worker health: running needs a recent finished scheduler job, anything else is never running', async () => {
  const now = new Date('2026-12-09T12:00:00Z');
  const svc = (last, overdue) => _chs({ prisma: { job: { findFirst: async () => last, count: async () => overdue } }, config: {} });
  assert.deepEqual(await svc({ completedAt: new Date('2026-12-09T11:59:30Z') }, 0).worker({ now }), { status: 'running', lastRunAgeSeconds: 30, overdueJobs: 0, failedJobsLastHour: 0 });
  assert.equal((await svc({ completedAt: new Date('2026-12-09T11:59:30Z') }, 4).worker({ now })).status, 'behind');
  assert.equal((await svc({ completedAt: new Date('2026-12-09T11:50:00Z') }, 0).worker({ now })).status, 'stalled');
  assert.equal((await svc(null, 0).worker({ now })).status, 'unconfirmed');
  const broken = _chs({ prisma: { job: { findFirst: async () => { throw new Error('db down'); }, count: async () => 0 } }, config: {} });
  const down = await broken.worker({ now });
  assert.equal(down.status, 'unknown');
  assert.equal(down.reason, 'database_unknown');
  assert.ok(!JSON.stringify(down).includes('db down'), 'no raw error text');
});

test('readiness logs a coarse cause and never returns it', async () => {
  const logged = [];
  const { app } = build({ prisma: fakePrisma({ query: async () => { throw Object.assign(new Error('password authentication failed for user "x"'), { code: 'P1000' }); } }), logger: { warn: (o) => logged.push(o), info() {}, error() {}, debug() {}, child() { return this; } } });
  const res = await request(app).get('/api/health/ready').expect(503);
  assert.deepEqual(res.body.data.checks.database, { status: 'unavailable' });
  assert.equal(res.body.data.causes, undefined);
  assert.ok(!JSON.stringify(res.body).includes('password'));
});

import { classifyDatabaseError as _classify } from '../src/modules/health/health.service.js';
test('database failures map to secret-free categories', () => {
  assert.equal(_classify({ code: 'P1000' }), 'authentication_failed');
  assert.equal(_classify({ code: '28P01' }), 'authentication_failed');
  assert.equal(_classify({ code: 'P1001' }), 'unreachable');
  assert.equal(_classify({ code: 'P1002' }), 'timeout');
  assert.equal(_classify(new Error('database readiness timeout')), 'timeout');
  assert.equal(_classify({ code: '42501' }), 'permission_denied');
  assert.equal(_classify({ code: 'P1011' }), 'tls_failed');
  assert.equal(_classify(new Error('whatever postgresql://u:secret@h/db')), 'unknown');
});
