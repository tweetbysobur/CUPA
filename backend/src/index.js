// Vercel Functions entry point. Exports the Express app without opening a port.
// Local development and tests keep using server.js and createApp().
import { createApp } from './app.js';
import { createApiHandler } from './config/api-handler.js';
import { getPrismaClient } from './config/database.js';
import { createLogger } from './config/logger.js';
import { startupDiagnostics, logStartupDiagnostics } from './config/diagnostics.js';

// On Vercel the API reads API_DATABASE_URL only (see apiEnv).
// Invalid configuration answers every request with 503 instead of exiting the process.
// ConfigError names variables, never values.
export default createApiHandler({
  env: process.env,
  logger: createLogger(),
  build: (config) => {
    const logger = createLogger({ level: config.logLevel });
    logStartupDiagnostics(logger, startupDiagnostics(config, process.env, { role: 'api' }));
    const prisma = getPrismaClient(config);
    return createApp({ config, logger, prisma });
  },
});
