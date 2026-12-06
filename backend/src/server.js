import { pathToFileURL } from 'node:url';
import { createApp } from './app.js';
import { disconnectPrisma, getPrismaClient } from './config/database.js';
import { ConfigError, loadConfig } from './config/env.js';
import { createLogger, redactString } from './config/logger.js';

// Start the HTTP server and return a handle with an idempotent shutdown.
export async function startServer({ config, logger, prisma, disconnect = () => prisma.$disconnect() }) {
  const app = createApp({ config, logger, prisma });
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(config.port, () => resolve(s));
    s.on('error', reject);
  });
  logger.info({ module: 'server', port: server.address().port, nodeEnv: config.nodeEnv }, 'server started');

  let shuttingDown;
  async function shutdown(reason) {
    if (shuttingDown) return shuttingDown;
    shuttingDown = (async () => {
      logger.info({ module: 'server', reason }, 'shutdown started');
      const timer = setTimeout(() => {
        logger.error({ module: 'server' }, 'shutdown timed out, closing open connections');
        server.closeAllConnections();
      }, config.shutdownTimeoutMs);
      timer.unref();
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
      });
      clearTimeout(timer);
      try {
        await disconnect();
      } catch (err) {
        logger.error({ module: 'server', err }, 'database disconnect failed');
      }
      logger.info({ module: 'server' }, 'shutdown complete');
    })();
    return shuttingDown;
  }

  return { app, server, shutdown };
}

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      // Problems name variables, never their values.
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }
  const logger = createLogger({ level: config.logLevel });
  const prisma = getPrismaClient(config);

  const { shutdown } = await startServer({ config, logger, prisma, disconnect: disconnectPrisma });
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, async () => {
      await shutdown(signal);
      process.exit(0);
    });
  }
  process.on('unhandledRejection', (err) => {
    logger.fatal({ module: 'server', err }, 'unhandled rejection');
    shutdown('unhandledRejection').finally(() => process.exit(1));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('Startup failed:', redactString(String(err?.message)));
    process.exit(1);
  });
}
