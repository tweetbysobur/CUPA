// Worker process entry point. Separate from the API server.
import { pathToFileURL } from 'node:url';
import { disconnectPrisma, getPrismaClient } from './config/database.js';
import { ConfigError, loadConfig, workerEnv } from './config/env.js';
import { createLogger, redactString } from './config/logger.js';
import { createJobQueue } from './infrastructure/queue/job-queue.js';
import { createJobRegistry } from './infrastructure/queue/job-registry.js';
import { createWorker } from './infrastructure/queue/worker.js';

async function main() {
  let config;
  try {
    config = loadConfig(workerEnv());
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }
  const logger = createLogger({ level: config.logLevel });
  const prisma = getPrismaClient(config);
  const registry = createJobRegistry();
  // No product job types are registered in the foundation phase.
  const worker = createWorker({ queue: createJobQueue({ prisma, registry }), registry, logger, config });
  worker.start();

  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, async () => {
      await worker.stop();
      await disconnectPrisma();
      process.exit(0);
    });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('Worker startup failed:', redactString(String(err?.message)));
    process.exit(1);
  });
}
