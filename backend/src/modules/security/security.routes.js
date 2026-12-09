// Security routes (Phases 5, 6 and 9). Verified users only (D-17).
//   GET  /api/v1/wallets/:walletId/security         latest assessment, open findings, unavailable checks
//   POST /api/v1/wallets/:walletId/security/assess  queue a fresh assessment (owner only)
//   GET  /api/v1/threats?status=open|resolved        Threat Centre feed across the user's wallets
//   GET  /api/v1/findings/:findingId                 one finding with checks and evidence provenance
import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { createJobQueue } from '../../infrastructure/queue/job-queue.js';
import { createJobRegistry } from '../../infrastructure/queue/job-registry.js';
import { sendSuccess } from '../../utils/response.js';
import { ValidationError } from '../../utils/errors.js';
import * as v from '../wallets/wallet.validation.js';
import { registerSecurityJobTypesForApi } from './jobs.js';
import { registerProtectionJobTypesForApi } from '../protection/jobs.js';
import { registerInvestigationJobTypesForApi } from '../investigator/jobs.js';
import { registerContractAnalysisJobTypesForApi } from '../contract-analysis/jobs.js';
import { registerNotificationJobTypesForApi } from '../notifications/jobs.js';
import { createSecurityService } from './security.service.js';

export function apiQueue(prisma) {
  const registry = createJobRegistry();
  registerSecurityJobTypesForApi(registry);
  registerProtectionJobTypesForApi(registry);
  registerInvestigationJobTypesForApi(registry);
  registerNotificationJobTypesForApi(registry);
  registerContractAnalysisJobTypesForApi(registry);
  return createJobQueue({ prisma, registry });
}

const serviceFor = (deps) => deps.securityService ?? createSecurityService({ prisma: deps.prisma, audit: deps.audit, queue: deps.queue ?? apiQueue(deps.prisma) });

export function mountWalletSecurityRoutes(router, deps) {
  const service = serviceFor(deps);
  router.get('/:walletId/security', async (req, res) => {
    v.noQuery(req.query);
    sendSuccess(res, await service.walletSecurity(req.auth, v.walletId(req.params.walletId)));
  });
  router.post('/:walletId/security/assess', async (req, res) => {
    if (req.body && Object.keys(req.body).length) throw new ValidationError('No body is accepted.', [{ field: 'body', code: 'UNEXPECTED_FIELD' }]);
    sendSuccess(res, await service.requestAssessment(req.auth, v.walletId(req.params.walletId)), 202);
  });
}

export function createThreatRouter(deps) {
  const service = serviceFor(deps);
  const router = Router();
  router.use(requireVerifiedUser());
  router.get('/', async (req, res) => {
    const extra = Object.keys(req.query).filter((k) => k !== 'status');
    if (extra.length) throw new ValidationError('Unknown query parameter.', extra.map((field) => ({ field, code: 'UNEXPECTED_FIELD' })));
    sendSuccess(res, await service.threats(req.auth, { status: req.query.status ?? 'open' }));
  });
  return router;
}

export function createFindingRouter(deps) {
  const service = serviceFor(deps);
  const router = Router();
  router.use(requireVerifiedUser());
  router.get('/:findingId', async (req, res) => {
    v.noQuery(req.query);
    sendSuccess(res, await service.finding(req.auth, req.params.findingId));
  });
  return router;
}
