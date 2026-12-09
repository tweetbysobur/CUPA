// POST /api/v1/safe-trade/check  { networkId, to, from?, value?, data? } or { networkId: 'solana-mainnet', transaction, wallet? }. Verified users only (D-17).
import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { ValidationError } from '../../utils/errors.js';
import { createProviderRegistry } from '../wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../wallets/providers/retrieval.js';
import { createSafeTradeService } from './safe-trade.service.js';

export function createSafeTradeRouter(deps) {
  const service =
    deps.safeTradeService ??
    createSafeTradeService({ prisma: deps.prisma, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry(deps.providerAdapters ?? []), timeoutMs: 20000 }) });
  const router = Router();
  router.use(requireVerifiedUser());
  router.post('/check', async (req, res) => {
    const b = req.body;
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new ValidationError('A JSON object body is required.', [{ field: 'body', code: 'INVALID_BODY' }]);
    const extra = Object.keys(b).filter((k) => !['networkId', 'to', 'value', 'data', 'transaction', 'wallet', 'from'].includes(k));
    if (extra.length) throw new ValidationError('The body has unknown fields.', extra.map((field) => ({ field, code: 'UNKNOWN_FIELD' })));
    await deps.limiter?.hit('safe_trade_user', req.auth.userId);
    sendSuccess(res, await service.check(req.auth, b));
  });
  return router;
}
