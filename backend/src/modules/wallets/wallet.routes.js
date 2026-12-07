import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { createProviderRegistry } from './providers/registry.js';
import { createWalletDataRetrieval } from './providers/retrieval.js';
import { createWalletService } from './wallet.service.js';
import * as v from './wallet.validation.js';

// /api/v1/wallets. Every route requires a signed-in user with a verified email (D-17).
export function createWalletRouter({ prisma, walletService, providerAdapters = [] }) {
  const service =
    walletService ?? createWalletService({ prisma, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry(providerAdapters) }) });
  const router = Router();
  router.use(requireVerifiedUser());

  router.get('/', async (req, res) => sendSuccess(res, await service.listWallets(req.auth, v.listQuery(req.query))));

  router.post('/', async (req, res) => {
    const body = v.registerBody(req.body);
    const wallet = body.accessType === 'connected' ? await service.registerConnected(req.auth, body) : await service.registerWatchOnly(req.auth, body);
    sendSuccess(res, wallet, 201);
  });

  router.get('/:walletId', async (req, res) => sendSuccess(res, await service.getWallet(req.auth, v.walletId(req.params.walletId))));

  router.patch('/:walletId', async (req, res) =>
    sendSuccess(res, await service.updateLabel(req.auth, v.walletId(req.params.walletId), v.labelBody(req.body))));

  router.delete('/:walletId', async (req, res) => {
    await service.removeWallet(req.auth, v.walletId(req.params.walletId));
    res.status(204).end();
  });

  router.post('/:walletId/disconnect', async (req, res) => sendSuccess(res, await service.disconnect(req.auth, v.walletId(req.params.walletId))));

  router.get('/:walletId/networks', async (req, res) => {
    const wallet = await service.getWallet(req.auth, v.walletId(req.params.walletId));
    sendSuccess(res, { walletId: wallet.id, networks: wallet.networks });
  });

  router.post('/:walletId/networks', async (req, res) =>
    sendSuccess(res, await service.addNetworks(req.auth, v.walletId(req.params.walletId), v.networksBody(req.body))));

  router.delete('/:walletId/networks/:networkId', async (req, res) =>
    sendSuccess(res, await service.deselectNetwork(req.auth, v.walletId(req.params.walletId), v.networkId(req.params.networkId))));

  router.get('/:walletId/balances', async (req, res) => {
    const id = v.walletId(req.params.walletId);
    const [native, tokens] = await Promise.all([
      service.walletData(req.auth, id, 'native_balance'),
      service.walletData(req.auth, id, 'token_balances'),
    ]);
    sendSuccess(res, { walletId: id, native, tokens });
  });

  // Token transfers only. Native coin transfers are not covered, so results are always partial.
  router.get('/:walletId/activity', async (req, res) => {
    const id = v.walletId(req.params.walletId);
    sendSuccess(res, await service.walletData(req.auth, id, 'activity', v.historyQuery(req.query, { walletId: id, capability: 'activity' })));
  });

  // DEX trades, kept apart from transfers. Anomaly flags are provider evidence, not CUPA findings.
  router.get('/:walletId/trades', async (req, res) => {
    const id = v.walletId(req.params.walletId);
    sendSuccess(res, await service.walletData(req.auth, id, 'dex_trades', v.historyQuery(req.query, { walletId: id, capability: 'dex_trades' })));
  });

  return router;
}

// /api/v1/networks: public reference data, no account needed.
export function createNetworkRouter({ prisma, walletService }) {
  const service = walletService ?? createWalletService({ prisma, retrieval: null });
  const router = Router();
  router.get('/', async (req, res) => sendSuccess(res, { items: await service.listNetworks() }));
  return router;
}
