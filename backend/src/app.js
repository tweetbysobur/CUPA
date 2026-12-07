import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler } from './middleware/error-handler.js';
import { csrfProtection, resolveIdentity } from './middleware/auth.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createEmailProvider } from './modules/auth/email.js';
import { createGoogleClient } from './modules/auth/google.js';
import { createRateLimiter } from './modules/auth/rate-limit.js';
import { createSessionStore } from './modules/auth/sessions.js';
import { notFound } from './middleware/not-found.js';
import { requestId } from './middleware/request-id.js';
import { requestLogger } from './middleware/request-logger.js';
import { createAlchemyAdapter } from './modules/wallets/providers/alchemy.js';
import { createCoinGeckoAdapter } from './modules/wallets/providers/coingecko.js';
import { createGoPlusAdapter } from './modules/wallets/providers/goplus.js';
import { createApiRouter } from './routes/index.js';

// Builds the Express application without opening a port, so tests can use it directly.
// emailProvider, googleFetch and providerAdapters can be replaced in tests; production uses the configured ones.
export function createApp({ config, logger, prisma, emailProvider, googleFetch, providerAdapters }) {
  const app = express();
  const sessions = createSessionStore({ prisma, config });
  const limiter = createRateLimiter({ prisma });
  const email = emailProvider ?? createEmailProvider(config);
  const google = createGoogleClient({ config, ...(googleFetch ? { fetchImpl: googleFetch } : {}) });
  const auth = createAuthService({ prisma, config, sessions, email, google, logger });
  // Each capability is served by the first adapter covering it; coverage does not overlap today.
  const adapters = providerAdapters ?? [
    ...(config.coingecko ? [createCoinGeckoAdapter(config.coingecko)] : []),
    ...(config.alchemy ? [createAlchemyAdapter(config.alchemy)] : []),
    createGoPlusAdapter(config.goplus ?? {}),
  ];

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
  app.use(resolveIdentity({ sessions, config }));
  app.use('/api', csrfProtection(config));

  app.use('/api', createApiRouter({ config, logger, prisma, sessions, limiter, google, auth, providerAdapters: adapters }));

  app.use(notFound());
  app.use(errorHandler(logger, config));
  return app;
}
