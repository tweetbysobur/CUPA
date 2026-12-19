import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { createProviderRegistry } from './providers/registry.js';
import { createWalletDataRetrieval } from './providers/retrieval.js';
import { createMonitoringService } from '../monitoring/monitoring.service.js';
import { createWalletService } from './wallet.service.js';
import * as v from './wallet.validation.js';
import { mountWalletSecurityRoutes } from '../security/security.routes.js';
import { mountWalletProtectionRoutes } from '../protection/protection.routes.js';
import { createTokenIntelService } from '../token-intel/token-intel.service.js';
import { createContractAnalysisService } from '../contract-analysis/contract-analysis.service.js';
import { apiQueue } from '../security/security.routes.js';
import { enqueueAssessment } from '../security/jobs.js';

// /api/v1/wallets. Every route requires a signed-in user with a verified email (D-17).
// A network added to a wallet on its own (a new EVM network) gets its first security check, like any other add.
export const queueChecksFor = (prisma, queue = null) => async (walletNetworkIds) => {
  const q = queue ?? apiQueue(prisma);
  for (const id of walletNetworkIds) await enqueueAssessment(q, id);
};

const serviceFor = ({ prisma, walletService, providerAdapters = [], audit, queue = null }) =>
  walletService ??
  createWalletService({
    prisma,
    audit,
    retrieval: createWalletDataRetrieval({ registry: createProviderRegistry(providerAdapters) }),
    onNetworksAdded: queueChecksFor(prisma, queue),
  });

export function createWalletRouter(deps) {
  const service = serviceFor(deps);
  const monitoring = deps.monitoringService ?? createMonitoringService({ prisma: deps.prisma, audit: deps.audit });
  const router = Router();
  router.use(requireVerifiedUser());

  // A new wallet or network gets its first security check right away, whether or not background monitoring
  // is on, so the Overview, Wallet Security and the Investigator have a result to show. Best effort: a queue
  // problem never fails the add. Never forced: the assessor skips a network assessed within its interval.
  let queue = deps.queue ?? null;
  async function queueFirstChecks(walletId, networkIds = null) {
    try {
      if (!deps.prisma?.walletNetwork) return;
      queue ??= apiQueue(deps.prisma);
      const wns = await deps.prisma.walletNetwork.findMany({
        where: { walletId, monitoringSelected: true, ...(networkIds ? { networkId: { in: networkIds } } : {}) },
        select: { id: true },
      });
      for (const wn of wns) await enqueueAssessment(queue, wn.id);
    } catch {
      // ignored on purpose: the add already succeeded
    }
  }

  router.get('/', async (req, res) => sendSuccess(res, await service.listWallets(req.auth, v.listQuery(req.query))));

  router.post('/', async (req, res) => {
    const body = v.registerBody(req.body);
    const wallet = body.accessType === 'connected' ? await service.registerConnected(req.auth, body) : await service.registerWatchOnly(req.auth, body);
    if (wallet?.id) await queueFirstChecks(wallet.id);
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

  router.post('/:walletId/networks', async (req, res) => {
    const walletId = v.walletId(req.params.walletId);
    const body = v.networksBody(req.body);
    const result = await service.addNetworks(req.auth, walletId, body);
    await queueFirstChecks(walletId, Array.isArray(body) ? body : null);
    sendSuccess(res, result);
  });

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

  // Native coin transfers (Alchemy), kept apart from token transfers. Same window and cursor rules.
  router.get('/:walletId/native-transfers', async (req, res) => {
    const id = v.walletId(req.params.walletId);
    sendSuccess(res, await service.walletData(req.auth, id, 'native_transfers', v.historyQuery(req.query, { walletId: id, capability: 'native_transfers' })));
  });

  // ERC-20 approvals as reported by GoPlus. Not an on-chain allowance read, so always partial.
  router.get('/:walletId/approvals', async (req, res) => {
    const id = v.walletId(req.params.walletId);
    v.noQuery(req.query);
    sendSuccess(res, await service.walletData(req.auth, id, 'approvals'));
  });

  // Address reputation signals from GoPlus. Evidence only, never a verdict.
  router.get('/:walletId/address-security', async (req, res) => {
    const id = v.walletId(req.params.walletId);
    v.noQuery(req.query);
    sendSuccess(res, await service.walletData(req.auth, id, 'address_security'));
  });

  // Continuous Monitoring (Phase 4). Status and events come from the worker's
  // stored checks, not from a live provider call.
  router.get('/:walletId/monitoring', async (req, res) => {
    v.noQuery(req.query);
    sendSuccess(res, await monitoring.status(req.auth, v.walletId(req.params.walletId)));
  });

  router.patch('/:walletId/monitoring', async (req, res) =>
    sendSuccess(res, await monitoring.setEnabled(req.auth, v.walletId(req.params.walletId), v.monitoringBody(req.body))));

  router.get('/:walletId/monitoring/events', async (req, res) =>
    sendSuccess(res, await monitoring.events(req.auth, v.walletId(req.params.walletId), v.monitoringEventsQuery(req.query))));

  // Threat Detection and Risk Assessment (Phases 5 and 6).
  mountWalletSecurityRoutes(router, deps);

  // Approval Guardian and ownership proof (Phase 8).
  mountWalletProtectionRoutes(router, deps);

  return router;
}

// /api/v1/tokens. Token security signals. Verified users only (D-17), since every call spends provider quota.
export function createTokenRouter(deps) {
  const service = serviceFor(deps);
  const router = Router();
  router.use(requireVerifiedUser());

  // A new wallet or network gets its first security check right away, whether or not background monitoring
  // is on, so the Overview, Wallet Security and the Investigator have a result to show. Best effort: a queue
  // problem never fails the add. Never forced: the assessor skips a network assessed within its interval.
  let queue = deps.queue ?? null;
  async function queueFirstChecks(walletId, networkIds = null) {
    try {
      if (!deps.prisma?.walletNetwork) return;
      queue ??= apiQueue(deps.prisma);
      const wns = await deps.prisma.walletNetwork.findMany({
        where: { walletId, monitoringSelected: true, ...(networkIds ? { networkId: { in: networkIds } } : {}) },
        select: { id: true },
      });
      for (const wn of wns) await enqueueAssessment(queue, wn.id);
    } catch {
      // ignored on purpose: the add already succeeded
    }
  }
  // Token and Contract Intelligence (PRD 7.3): one token or contract, GoPlus evidence plus an on-chain read.
  const intel = deps.tokenIntelService ?? createTokenIntelService({
    prisma: deps.prisma,
    retrieval: deps.retrieval ?? createWalletDataRetrieval({ registry: createProviderRegistry(deps.providerAdapters ?? []) }),
  });
  router.get('/:networkId/:address', async (req, res) => {
    v.noQuery(req.query);
    const networkId = v.networkId(req.params.networkId);
    const address = v.tokenAddress(req.params.address);
    await deps.limiter?.hit('token_lookup_user', req.auth.userId);
    sendSuccess(res, await intel.lookup(req.auth, networkId, address));
  });
  // Slither analysis of verified source (EVM). Queued for the worker. Poll the GET for the result.
  const analysis = deps.contractAnalysisService ?? createContractAnalysisService({ prisma: deps.prisma, queue: apiQueue(deps.prisma) });
  router.post('/:networkId/:address/analysis', async (req, res) => {
    v.noQuery(req.query);
    const networkId = v.networkId(req.params.networkId);
    const address = v.tokenAddress(req.params.address);
    await deps.limiter?.hit('contract_analysis_user', req.auth.userId);
    sendSuccess(res, await analysis.request(req.auth, networkId, address));
  });
  router.get('/:networkId/:address/analysis', async (req, res) => {
    v.noQuery(req.query);
    sendSuccess(res, await analysis.get(req.auth, v.networkId(req.params.networkId), v.tokenAddress(req.params.address)));
  });
  router.get('/:networkId/:address/security', async (req, res) => {
    v.noQuery(req.query);
    sendSuccess(res, await service.tokenSecurity(req.auth, v.networkId(req.params.networkId), v.tokenAddress(req.params.address)));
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
