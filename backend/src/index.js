// Vercel Functions entry point. Exports the Express app without opening a port.
// Local development and tests keep using server.js and createApp().
import { createApp } from './app.js';
import { getPrismaClient } from './config/database.js';
import { loadConfig } from './config/env.js';
import { createLogger } from './config/logger.js';

// Fails the cold start on invalid configuration. ConfigError names variables, never values.
const config = loadConfig();
const logger = createLogger({ level: config.logLevel });
const prisma = getPrismaClient(config);

export default createApp({ config, logger, prisma });
