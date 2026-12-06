import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler } from './middleware/error-handler.js';
import { resolveIdentity } from './middleware/auth.js';
import { notFound } from './middleware/not-found.js';
import { requestId } from './middleware/request-id.js';
import { requestLogger } from './middleware/request-logger.js';
import { createApiRouter } from './routes/index.js';

// Builds the Express application without opening a port, so tests can use it directly.
export function createApp({ config, logger, prisma }) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use(requestId());
  app.use(requestLogger(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin ? false : config.corsOrigins.includes(origin)),
      credentials: false,
    }),
  );
  app.use(express.json({ limit: config.requestBodyLimit, strict: true }));
  app.use(resolveIdentity());

  app.use('/api', createApiRouter({ config, logger, prisma }));

  app.use(notFound());
  app.use(errorHandler(logger, config));
  return app;
}
