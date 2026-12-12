import { Router } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { createProviderRegistry } from '../wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../wallets/providers/retrieval.js';
import * as v from '../wallets/wallet.validation.js';
import { createPublicScanService } from './public-scan.service.js';

// /api/v1/scan/:networkId/:input. The input is an address (wallet, token or contract) or a transaction
// hash; the service works out which. Public: no account needed. Each scan spends provider calls (a few
// Alchemy reads on Solana, two GoPlus calls on EVM), so it is limited per visitor and in total, which
// keeps the shared quotas for signed-in users.
export function createPublicScanRouter(deps) {
  const service = deps.publicScanService ?? createPublicScanService({
    prisma: deps.prisma,
    retrieval: deps.retrieval ?? createWalletDataRetrieval({ registry: createProviderRegistry(deps.providerAdapters ?? []) }),
  });
  const clientIp = (req) => (deps.config?.clientIpHeader && String(req.headers[deps.config.clientIpHeader] ?? '').split(',')[0].trim()) || req.ip || 'unknown';
  const router = Router();
  router.get('/:networkId/:address', async (req, res) => {
    v.noQuery(req.query);
    const networkId = v.networkId(req.params.networkId);
    const address = v.scanInputShape(req.params.address);
    await deps.limiter?.hit('public_scan_ip', clientIp(req));
    await deps.limiter?.hit('public_scan_all', 'all');
    sendSuccess(res, await service.scan(networkId, address));
  });
  return router;
}
