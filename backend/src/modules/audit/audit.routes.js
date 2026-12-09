// /api/v1/account/audit. Read only. A user sees only their own events (verified users only, D-17).
import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { createAudit, parseAuditQuery, CATEGORIES, ACTIONS } from './audit.js';

export function createAuditRouter(deps) {
  const audit = deps.audit ?? createAudit({ prisma: deps.prisma, logger: deps.logger });
  const router = Router();
  router.use(requireVerifiedUser());
  router.get('/', async (req, res) => {
    await deps.limiter?.hit('audit_user', req.auth.userId);
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, await audit.list(req.auth, parseAuditQuery(req.query)));
  });
  // The categories and event types the filters accept.
  router.get('/types', (_req, res) => sendSuccess(res, {
    categories: Object.entries(CATEGORIES).map(([id, label]) => ({ id, label })),
    actions: Object.entries(ACTIONS).map(([id, a]) => ({ id, label: a.label, category: a.category })),
  }));
  return router;
}
