import { Writable } from 'node:stream';
import { loadConfig } from '../../src/config/env.js';
import { createLogger } from '../../src/config/logger.js';

export function testConfig(overrides = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'info',
    DATABASE_URL: 'postgresql://user:pass@127.0.0.1:1/cupa_test',
    CORS_ORIGIN: 'http://localhost:3001',
    DATABASE_READY_TIMEOUT_MS: '500',
    SHUTDOWN_TIMEOUT_MS: '1000',
    PORT: '0',
    ...overrides,
  });
}

// Logger that writes JSON lines into memory so tests can inspect them.
export function memoryLogger(level = 'info') {
  const lines = [];
  const destination = new Writable({
    write(chunk, _enc, cb) {
      for (const line of chunk.toString().split('\n').filter(Boolean)) lines.push(JSON.parse(line));
      cb();
    },
  });
  return { logger: createLogger({ level, destination }), lines };
}

export function fakePrisma({ query = async () => [{ '?column?': 1 }] } = {}) {
  let disconnected = 0;
  return {
    $queryRaw: (...args) => query(...args),
    $disconnect: async () => {
      disconnected += 1;
    },
    get disconnectCount() {
      return disconnected;
    },
  };
}
