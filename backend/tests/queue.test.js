import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeErrorMessage } from '../src/infrastructure/queue/job-queue.js';
import { createJobRegistry, exponentialBackoff, PermanentJobError } from '../src/infrastructure/queue/job-registry.js';
import { createWorker } from '../src/infrastructure/queue/worker.js';
import { memoryLogger, testConfig } from './helpers/fixtures.js';

const backoff = exponentialBackoff({ baseMs: 1000, maxMs: 8000 });

test('registry rejects unregistered types and bad definitions', () => {
  const r = createJobRegistry();
  assert.throws(() => r.get('missing.type'), /Unregistered job type/);
  assert.throws(() => r.register('Bad Name', { handler() {}, maxAttempts: 1, backoff }), /Invalid job type/);
  assert.throws(() => r.register('ok.type', { handler() {}, maxAttempts: 0, backoff }), /maxAttempts/);
  r.register('ok.type', { handler() {}, maxAttempts: 3, backoff });
  assert.throws(() => r.register('ok.type', { handler() {}, maxAttempts: 3, backoff }), /already registered/);
});

test('backoff grows and stays within bounds', () => {
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const d = backoff(attempt);
    assert.ok(d >= 0 && d <= 8000);
  }
});

test('stored job errors are bounded and redacted', () => {
  const msg = safeErrorMessage(new Error(`fail postgresql://u:pw@h/d ${'x'.repeat(5000)}`));
  assert.ok(!msg.includes('u:pw'));
  assert.ok(msg.length <= 1000);
});

function fakeQueue(jobs) {
  const calls = { complete: [], fail: [], recover: 0 };
  return {
    calls,
    async recoverExpired() {
      calls.recover += 1;
    },
    async claim({ jobTypes }) {
      return jobs.splice(0).filter((j) => jobTypes.includes(j.jobType));
    },
    async complete(id) {
      calls.complete.push(id);
      return true;
    },
    async fail(id, _w, err, opts) {
      calls.fail.push({ id, message: err.message, ...opts });
      return true;
    },
  };
}

test('worker completes a successful job and only then', async () => {
  const registry = createJobRegistry();
  let ran = 0;
  registry.register('test.ok', { handler: async () => { ran += 1; }, maxAttempts: 3, backoff });
  const queue = fakeQueue([{ id: 'j1', jobType: 'test.ok', payload: {}, attempts: 1 }]);
  const { logger } = memoryLogger();
  const worker = createWorker({ queue, registry, logger, config: testConfig() });
  assert.equal(await worker.tick(), 1);
  assert.equal(ran, 1);
  assert.deepEqual(queue.calls.complete, ['j1']);
  assert.equal(queue.calls.fail.length, 0);
  assert.equal(queue.calls.recover, 1);
});

test('worker records retryable and permanent failures, never success', async () => {
  const registry = createJobRegistry();
  registry.register('test.retry', { handler: async () => { throw new Error('timeout'); }, maxAttempts: 3, backoff });
  registry.register('test.perm', { handler: async () => { throw new PermanentJobError('referenced row missing'); }, maxAttempts: 3, backoff });
  const queue = fakeQueue([
    { id: 'a', jobType: 'test.retry', payload: {}, attempts: 1 },
    { id: 'b', jobType: 'test.perm', payload: {}, attempts: 1 },
  ]);
  const { logger } = memoryLogger();
  await createWorker({ queue, registry, logger, config: testConfig() }).tick();
  assert.equal(queue.calls.complete.length, 0);
  assert.equal(queue.calls.fail.find((f) => f.id === 'a').retryable, true);
  assert.equal(queue.calls.fail.find((f) => f.id === 'b').retryable, false);
});

test('worker with no registered job types claims nothing', async () => {
  const queue = fakeQueue([{ id: 'x', jobType: 'anything', payload: {}, attempts: 1 }]);
  const { logger } = memoryLogger();
  const worker = createWorker({ queue, registry: createJobRegistry(), logger, config: testConfig() });
  assert.equal(await worker.tick(), 0);
  worker.start();
  await worker.stop();
});
