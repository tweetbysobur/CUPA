// /api/v1/notifications. Verified users only (D-17).
import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { ValidationError } from '../../utils/errors.js';
import { createTelegramLinks } from './telegram.js';
import { createNotificationsService, parseListQuery, parsePreferences } from './notifications.service.js';

const noBody = (b) => {
  if (b && Object.keys(b).length) throw new ValidationError('No body is accepted.', [{ field: 'body', code: 'UNEXPECTED_FIELD' }]);
};

export function createNotificationsRouter(deps) {
  const service = deps.notificationsService ?? createNotificationsService({ prisma: deps.prisma, config: deps.config, audit: deps.audit });
  const telegram = deps.telegramLinks ?? createTelegramLinks({ prisma: deps.prisma, config: deps.config, audit: deps.audit });
  const router = Router();
  router.use(requireVerifiedUser());
  router.get('/', async (req, res) => sendSuccess(res, await service.list(req.auth, parseListQuery(req.query))));
  router.get('/unread-count', async (req, res) => sendSuccess(res, await service.unreadCount(req.auth)));
  router.post('/read-all', async (req, res) => {
    noBody(req.body);
    sendSuccess(res, await service.markAllRead(req.auth));
  });
  router.get('/preferences', async (req, res) => sendSuccess(res, await service.preferences(req.auth)));
  router.patch('/preferences', async (req, res) => sendSuccess(res, await service.setPreferences(req.auth, parsePreferences(req.body))));
  router.post('/telegram/link', async (req, res) => {
    noBody(req.body);
    await deps.limiter?.hit('telegram_link_user', req.auth.userId);
    sendSuccess(res, await telegram.startLink(req.auth));
  });
  router.delete('/telegram', async (req, res) => sendSuccess(res, await telegram.unlink(req.auth)));
  router.post('/:id/read', async (req, res) => {
    noBody(req.body);
    sendSuccess(res, await service.markRead(req.auth, req.params.id));
  });
  return router;
}

// Public. Telegram calls this with its secret header. Only the secret authenticates the request.
export function createTelegramWebhookRouter(deps) {
  const telegram = deps.telegramLinks ?? createTelegramLinks({ prisma: deps.prisma, config: deps.config, audit: deps.audit });
  const router = Router();
  router.post('/webhook', async (req, res) => {
    const out = await telegram.handleUpdate(req.body, req.get('x-telegram-bot-api-secret-token'));
    if (out.status === 401) return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized.' } });
    return res.status(200).json(out.reply ?? { ok: true });
  });
  return router;
}
