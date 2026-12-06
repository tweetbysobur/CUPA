import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { startServer } from '../src/server.js';
import { fakePrisma, memoryLogger, testConfig } from './helpers/fixtures.js';

test('server starts, serves requests and shuts down gracefully', async () => {
  const { logger, lines } = memoryLogger();
  const prisma = fakePrisma();
  const { server, shutdown } = await startServer({ config: testConfig(), logger, prisma });
  const { port } = server.address();
  const res = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(res.status, 200);

  await Promise.all([shutdown('test'), shutdown('test-again')]);
  assert.equal(server.listening, false);
  assert.equal(prisma.disconnectCount, 1, 'disconnect runs exactly once');
  assert.ok(lines.some((l) => l.message === 'shutdown complete'));
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/health`));
});

test('shutdown completes even when database disconnect fails', async () => {
  const { logger, lines } = memoryLogger();
  const { shutdown } = await startServer({
    config: testConfig(),
    logger,
    prisma: fakePrisma(),
    disconnect: async () => {
      throw new Error('disconnect failed');
    },
  });
  await shutdown('test');
  assert.ok(lines.some((l) => l.message === 'database disconnect failed'));
  assert.ok(lines.some((l) => l.message === 'shutdown complete'));
});

test('an unreachable PostgreSQL makes readiness 503 without crashing the server', async () => {
  const config = testConfig(); // points at 127.0.0.1:1, where nothing listens
  const prisma = new PrismaClient({ datasources: { db: { url: config.databaseUrl } } });
  const { logger } = memoryLogger();
  const { server, shutdown } = await startServer({ config, logger, prisma });
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/health/ready`);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.deepEqual(body.data.checks.database, { status: 'unavailable' });
    const live = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(live.status, 200);
  } finally {
    await shutdown('test');
  }
});
