// Integration tests against a real PostgreSQL database that already has the
// job queue migration and prisma/sql/grants_job.sql applied.
// TEST_DATABASE_URL: owner (cupa_migrate) connection, used only for cleanup.
// TEST_WORKER_DATABASE_URL and TEST_API_DATABASE_URL: runtime role connections.
// Skipped unless all three are set. Never point them at a shared or
// production database: the tests delete every row in `job`.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { createJobQueue } from '../../src/infrastructure/queue/job-queue.js';
import { createJobRegistry, exponentialBackoff } from '../../src/infrastructure/queue/job-registry.js';

const url = process.env.TEST_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const skip = url && workerUrl && apiUrl ? false : 'TEST_DATABASE_URL, TEST_WORKER_DATABASE_URL and TEST_API_DATABASE_URL not set';
let prisma; // owner, cleanup only
let worker; // cupa_worker
let api; // cupa_api
let queue;

before(async () => {
  if (skip) return;
  prisma = new PrismaClient({ datasources: { db: { url } } });
  worker = new PrismaClient({ datasources: { db: { url: workerUrl } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  const registry = createJobRegistry();
  registry.register('test.job', { handler: async () => {}, maxAttempts: 2, backoff: exponentialBackoff({ baseMs: 10, maxMs: 10 }) });
  queue = createJobQueue({ prisma: worker, registry });
  await prisma.$executeRaw`DELETE FROM job`;
});
after(async () => Promise.all([prisma?.$disconnect(), worker?.$disconnect(), api?.$disconnect()]));

test('duplicate enqueue with the same dedup key is a no-op while active', { skip }, async () => {
  const a = await queue.enqueue('test.job', { id: 1 }, { dedupKey: 'k1' });
  const b = await queue.enqueue('test.job', { id: 1 }, { dedupKey: 'k1' });
  assert.ok(a);
  assert.equal(b, null);
});

test('concurrent claims never return the same job', { skip }, async () => {
  await prisma.$executeRaw`DELETE FROM job`;
  for (let i = 0; i < 5; i += 1) await queue.enqueue('test.job', { i });
  const results = await Promise.all(
    Array.from({ length: 5 }, (_, i) => queue.claim({ workerId: `w${i}`, jobTypes: ['test.job'], limit: 5, lockDurationMs: 60000 })),
  );
  const ids = results.flat().map((j) => j.id);
  assert.equal(ids.length, 5);
  assert.equal(new Set(ids).size, 5);
});

test('failure retries then fails permanently; lock columns follow status', { skip }, async () => {
  await prisma.$executeRaw`DELETE FROM job`;
  const id = await queue.enqueue('test.job', {});
  let [job] = await queue.claim({ workerId: 'w', jobTypes: ['test.job'], lockDurationMs: 60000 });
  await queue.fail(job.id, 'w', new Error('transient'), { retryable: true, retryDelayMs: 0 });
  let [row] = await prisma.$queryRaw`SELECT status::text, locked_by, attempts FROM job WHERE id = ${id}::uuid`;
  assert.equal(row.status, 'pending');
  assert.equal(row.locked_by, null);
  [job] = await queue.claim({ workerId: 'w', jobTypes: ['test.job'], lockDurationMs: 60000 });
  await queue.fail(job.id, 'w', new Error('transient'), { retryable: true, retryDelayMs: 0 });
  [row] = await prisma.$queryRaw`SELECT status::text, attempts, last_error FROM job WHERE id = ${id}::uuid`;
  assert.equal(row.status, 'failed');
  assert.equal(row.attempts, 2);
  assert.equal(row.last_error, 'transient');
});

test('expired locks are recovered', { skip }, async () => {
  await prisma.$executeRaw`DELETE FROM job`;
  const id = await queue.enqueue('test.job', {});
  await queue.claim({ workerId: 'w', jobTypes: ['test.job'], lockDurationMs: 5000 });
  await prisma.$executeRaw`UPDATE job SET lock_expires_at = now() - interval '1 second' WHERE id = ${id}::uuid`;
  await queue.recoverExpired({ retryDelayMs: 0 });
  const [row] = await prisma.$queryRaw`SELECT status::text, locked_by FROM job WHERE id = ${id}::uuid`;
  assert.equal(row.status, 'pending');
  assert.equal(row.locked_by, null);
});

test('the database rejects a running job without lock columns', { skip }, async () => {
  await assert.rejects(worker.$executeRaw`INSERT INTO job (job_type, max_attempts, status) VALUES ('test.job', 1, 'running')`);
});

test('only the owning worker can complete a job', { skip }, async () => {
  await prisma.$executeRaw`DELETE FROM job`;
  await queue.enqueue('test.job', {});
  const [job] = await queue.claim({ workerId: 'owner', jobTypes: ['test.job'], lockDurationMs: 60000 });
  assert.equal(await queue.complete(job.id, 'intruder'), false);
  assert.equal(await queue.complete(job.id, 'owner'), true);
});

test('cupa_api can enqueue and read but cannot update or delete jobs', { skip }, async () => {
  await prisma.$executeRaw`DELETE FROM job`;
  await api.$executeRaw`INSERT INTO job (job_type, max_attempts) VALUES ('test.job', 1)`;
  assert.equal((await api.$queryRaw`SELECT count(*)::int AS n FROM job`)[0].n, 1);
  await assert.rejects(api.$executeRaw`UPDATE job SET status = 'succeeded', completed_at = now()`, /permission denied/);
  await assert.rejects(api.$executeRaw`DELETE FROM job`, /permission denied/);
});

test('cupa_worker cannot delete jobs or update columns outside its grant', { skip }, async () => {
  await assert.rejects(worker.$executeRaw`DELETE FROM job`, /permission denied/);
  await assert.rejects(worker.$executeRaw`UPDATE job SET job_type = 'other', payload = '{}'::jsonb`, /permission denied/);
  await assert.rejects(worker.$executeRaw`TRUNCATE job`, /permission denied/);
});

test('runtime roles cannot create objects in the schema', { skip }, async () => {
  await assert.rejects(api.$executeRaw`CREATE TABLE should_fail (id int)`, /permission denied/);
  await assert.rejects(worker.$executeRaw`CREATE TABLE should_fail (id int)`, /permission denied/);
});
