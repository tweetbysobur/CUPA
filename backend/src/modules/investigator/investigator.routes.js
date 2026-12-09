//   POST /api/v1/investigations        ask a question (202, runs in the worker)
//   GET  /api/v1/investigations        the user's history
//   GET  /api/v1/investigations/:id    one investigation with its tool calls
// Verified users only (D-17).
import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { ValidationError } from '../../utils/errors.js';
import { apiQueue } from '../security/security.routes.js';
import { createInvestigatorService } from './investigator.service.js';

export function createInvestigatorRouter(deps) {
  const service = deps.investigatorService ?? createInvestigatorService({ prisma: deps.prisma, queue: deps.queue ?? apiQueue(deps.prisma) });
  const router = Router();
  router.use(requireVerifiedUser());
  router.post('/', async (req, res) => {
    await deps.limiter?.hit('investigation_user', req.auth.userId);
    sendSuccess(res, await service.create(req.auth, req.body ?? {}), 202);
  });
  router.get('/', async (req, res) => {
    if (Object.keys(req.query ?? {}).length) throw new ValidationError('No query is accepted.', Object.keys(req.query).map((field) => ({ field, code: 'UNSUPPORTED_FIELD' })));
    sendSuccess(res, await service.list(req.auth));
  });
  router.get('/:id', async (req, res) => {
    sendSuccess(res, await service.get(req.auth, req.params.id));
  });
  return router;
}
