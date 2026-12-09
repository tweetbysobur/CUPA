// GET /api/v1/portfolio            all of the user's wallets
// GET /api/v1/portfolio?walletId=  one wallet
// Verified users only (D-17). Balances are read from providers on each call, nothing is stored.
import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { ValidationError } from '../../utils/errors.js';
import { createProviderRegistry } from '../wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../wallets/providers/retrieval.js';
import * as v from '../wallets/wallet.validation.js';
import { createPortfolioService } from './portfolio.service.js';

export function createPortfolioRouter(deps) {
  const service = deps.portfolioService ?? createPortfolioService({
    prisma: deps.prisma,
    retrieval: deps.retrieval ?? createWalletDataRetrieval({ registry: createProviderRegistry(deps.providerAdapters ?? []) }),
  });
  const router = Router();
  router.use(requireVerifiedUser());
  router.get('/', async (req, res) => {
    const extra = Object.keys(req.query ?? {}).filter((k) => k !== 'walletId');
    if (extra.length) throw new ValidationError('The request contains unsupported parameters.', extra.map((field) => ({ field, code: 'UNSUPPORTED_FIELD' })));
    const walletId = req.query.walletId === undefined ? null : v.walletId(String(req.query.walletId));
    await deps.limiter?.hit('portfolio_user', req.auth.userId);
    sendSuccess(res, await service.portfolio(req.auth, { walletId }));
  });
  return router;
}
