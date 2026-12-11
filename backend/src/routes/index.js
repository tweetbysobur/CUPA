import { Router } from 'express';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import { createHealthRouter } from '../modules/health/health.routes.js';
import { createNetworkRouter, createTokenRouter, createWalletRouter } from '../modules/wallets/wallet.routes.js';
import { createFindingRouter, createThreatRouter } from '../modules/security/security.routes.js';
import { createNotificationsRouter, createTelegramWebhookRouter } from '../modules/notifications/notifications.routes.js';
import { createActionRouter } from '../modules/protection/protection.routes.js';
import { createPortfolioRouter } from '../modules/portfolio/portfolio.routes.js';
import { createInvestigatorRouter } from '../modules/investigator/investigator.routes.js';
import { createSafeTradeRouter } from '../modules/safe-trade/safe-trade.routes.js';
import { createAuditRouter } from '../modules/audit/audit.routes.js';
import { createPublicScanRouter } from '../modules/public-scan/public-scan.routes.js';

// Central route registration. Product modules are added here once built.
export function createApiRouter(deps) {
  const router = Router();
  router.use('/health', createHealthRouter(deps));
  router.use('/v1/auth', createAuthRouter(deps));
  router.use('/v1/networks', createNetworkRouter(deps));
  router.use('/v1/scan', createPublicScanRouter(deps));
  router.use('/v1/wallets', createWalletRouter(deps));
  router.use('/v1/tokens', createTokenRouter(deps));
  router.use('/v1/portfolio', createPortfolioRouter(deps));
  router.use('/v1/threats', createThreatRouter(deps));
  router.use('/v1/findings', createFindingRouter(deps));
  router.use('/v1/notifications', createNotificationsRouter(deps));
  router.use('/v1/telegram', createTelegramWebhookRouter(deps));
  router.use('/v1/actions', createActionRouter(deps));
  router.use('/v1/investigations', createInvestigatorRouter(deps));
  router.use('/v1/safe-trade', createSafeTradeRouter(deps));
  router.use('/v1/account/audit', createAuditRouter(deps));
  return router;
}
