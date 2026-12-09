// Approval Guardian and protective actions (Phase 8). Verified users only (D-17).
//   POST /api/v1/wallets/:walletId/ownership/challenge   one-time message to sign in the wallet
//   POST /api/v1/wallets/:walletId/ownership/verify      signature check; marks the wallet connected
//   GET  /api/v1/wallets/:walletId/guardian              approvals, each allowance read on-chain now
//   GET  /api/v1/actions                                 action history
//   POST /api/v1/actions/revocations                     prepare an unsigned revocation
//   GET  /api/v1/actions/:actionId                       one action with its lifecycle events
//   POST /api/v1/actions/:actionId/present               owner opens it in the wallet
//   POST /api/v1/actions/:actionId/submission            hash returned by the owner's wallet
//   POST /api/v1/actions/:actionId/reject                owner declined in the wallet
//   POST /api/v1/actions/:actionId/cancel                owner cancelled before sending
import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { ValidationError } from '../../utils/errors.js';
import { createProviderRegistry } from '../wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../wallets/providers/retrieval.js';
import * as v from '../wallets/wallet.validation.js';
import { apiQueue } from '../security/security.routes.js';
import { createProtectionService } from './protection.service.js';

function body(req, allowed) {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new ValidationError('A JSON object body is required.', [{ field: 'body', code: 'INVALID_BODY' }]);
  const extra = Object.keys(b).filter((k) => !allowed.includes(k));
  if (extra.length) throw new ValidationError('The body has unknown fields.', extra.map((field) => ({ field, code: 'UNKNOWN_FIELD' })));
  return b;
}

const serviceFor = (deps) =>
  deps.protectionService ??
  createProtectionService({
    prisma: deps.prisma,
    retrieval: createWalletDataRetrieval({ registry: createProviderRegistry(deps.providerAdapters ?? []) }),
    queue: deps.queue ?? apiQueue(deps.prisma),
    audit: deps.audit,
    appUrl: deps.config?.appUrl ?? 'http://localhost:3000',
  });

export function mountWalletProtectionRoutes(router, deps) {
  const service = serviceFor(deps);
  router.post('/:walletId/ownership/challenge', async (req, res) => {
    v.noQuery(req.query);
    await deps.limiter?.hit('ownership_challenge_user', req.auth.userId);
    sendSuccess(res, await service.ownershipChallenge(req.auth, v.walletId(req.params.walletId)), 201);
  });
  router.post('/:walletId/ownership/verify', async (req, res) => {
    const b = body(req, ['challengeId', 'signature', 'connector']);
    sendSuccess(res, await service.verifyOwnership(req.auth, v.walletId(req.params.walletId), b));
  });
  router.get('/:walletId/guardian', async (req, res) => {
    v.noQuery(req.query);
    await deps.limiter?.hit('guardian_user', req.auth.userId);
    sendSuccess(res, await service.approvals(req.auth, v.walletId(req.params.walletId)));
  });
}

export function createActionRouter(deps) {
  const service = serviceFor(deps);
  const router = Router();
  router.use(requireVerifiedUser());
  router.get('/', async (req, res) => {
    v.noQuery(req.query);
    sendSuccess(res, await service.history(req.auth));
  });
  router.post('/revocations', async (req, res) => sendSuccess(res, await service.prepareRevocation(req.auth, body(req, ['approvalId', 'idempotencyKey'])), 201));
  router.get('/:actionId', async (req, res) => sendSuccess(res, await service.action(req.auth, req.params.actionId)));
  router.post('/:actionId/present', async (req, res) => sendSuccess(res, await service.present(req.auth, req.params.actionId)));
  router.post('/:actionId/submission', async (req, res) => sendSuccess(res, await service.recordSubmission(req.auth, req.params.actionId, body(req, ['txHash']))));
  router.post('/:actionId/reject', async (req, res) => sendSuccess(res, await service.reject(req.auth, req.params.actionId)));
  router.post('/:actionId/cancel', async (req, res) => sendSuccess(res, await service.cancel(req.auth, req.params.actionId)));
  return router;
}
