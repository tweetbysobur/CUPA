// GET /api/v1/portfolio            all of the user's wallets
// GET /api/v1/portfolio?walletId=  one wallet
// GET /api/v1/portfolio/history?days=7|30|90|1&walletId=  stored snapshots, changes and coverage
// Verified users only (D-17). Portfolio balances are read from providers on each call.
// History is read from daily snapshots the worker stored. No provider is called for it.
import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { ValidationError } from '../../utils/errors.js';
import { createProviderRegistry } from '../wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../wallets/providers/retrieval.js';
import * as v from '../wallets/wallet.validation.js';
import { createPortfolioService } from './portfolio.service.js';
import { createHistoryService, parseHistoryQuery } from './history.service.js';
import { createLogoLookup } from './logos.js';

export function createPortfolioRouter(deps) {
  const service = deps.portfolioService ?? createPortfolioService({
    prisma: deps.prisma,
    retrieval: deps.retrieval ?? createWalletDataRetrieval({ registry: createProviderRegistry(deps.providerAdapters ?? []) }),
    logos: createLogoLookup(deps.providerAdapters ?? []),
  });
  const history = deps.historyService ?? createHistoryService({ prisma: deps.prisma });
  const router = Router();
  router.use(requireVerifiedUser());
  router.get('/history', async (req, res) => {
    const q = parseHistoryQuery(req.query);
    const walletId = q.walletId === null ? null : v.walletId(q.walletId);
    await deps.limiter?.hit('portfolio_user', req.auth.userId);
    sendSuccess(res, await history.history(req.auth, { days: q.days, walletId }));
  });
  router.get('/', async (req, res) => {
    const extra = Object.keys(req.query ?? {}).filter((k) => k !== 'walletId');
    if (extra.length) throw new ValidationError('The request contains unsupported parameters.', extra.map((field) => ({ field, code: 'UNSUPPORTED_FIELD' })));
    const walletId = req.query.walletId === undefined ? null : v.walletId(String(req.query.walletId));
    await deps.limiter?.hit('portfolio_user', req.auth.userId);
    sendSuccess(res, await service.portfolio(req.auth, { walletId }));
  });
  return router;
}
