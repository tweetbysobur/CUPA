// Vercel Functions entry point. Exports the Express app without opening a port.
// Local development and tests keep using server.js and createApp().
import { createApp } from './app.js';
import { getPrismaClient } from './config/database.js';
import { apiEnv, loadConfig } from './config/env.js';
import { createLogger } from './config/logger.js';
import { startupDiagnostics, logStartupDiagnostics } from './config/diagnostics.js';

// Fails the cold start on invalid configuration. ConfigError names variables, never values.
// On Vercel the API reads API_DATABASE_URL only (see apiEnv).
const config = loadConfig(apiEnv());
const logger = createLogger({ level: config.logLevel });
logStartupDiagnostics(logger, startupDiagnostics(config, process.env, { role: 'api' }));
const prisma = getPrismaClient(config);

export default createApp({ config, logger, prisma });
