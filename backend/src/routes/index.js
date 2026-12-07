import { Router } from 'express';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import { createHealthRouter } from '../modules/health/health.routes.js';
import { createNetworkRouter, createTokenRouter, createWalletRouter } from '../modules/wallets/wallet.routes.js';

// Central route registration. Product modules are added here once built.
export function createApiRouter(deps) {
  const router = Router();
  router.use('/health', createHealthRouter(deps));
  router.use('/v1/auth', createAuthRouter(deps));
  router.use('/v1/networks', createNetworkRouter(deps));
  router.use('/v1/wallets', createWalletRouter(deps));
  router.use('/v1/tokens', createTokenRouter(deps));
  return router;
}
