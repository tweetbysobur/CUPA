// /api/v1/notifications. Verified users only (D-17).
import { Router } from 'express';
import { requireVerifiedUser } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { ValidationError } from '../../utils/errors.js';
import { createTelegramLinks, createTelegramSender } from './telegram.js';
import { createTelegramBot } from './telegram-bot.js';
import { createWalletService } from '../wallets/wallet.service.js';
import { queueChecksFor } from '../wallets/wallet.routes.js';
import { createProviderRegistry } from '../wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../wallets/providers/retrieval.js';
import { createSecurityService } from '../security/security.service.js';
import { apiQueue } from '../security/security.routes.js';
import { createPublicScanService } from '../public-scan/public-scan.service.js';
import { createMonitoringService } from '../monitoring/monitoring.service.js';
import { createInvestigatorService } from '../investigator/investigator.service.js';
import { createNotificationsService, parseListQuery, parsePreferences } from './notifications.service.js';
import { createPortfolioService } from '../portfolio/portfolio.service.js';
import { createProtectionService } from '../protection/protection.service.js';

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

// The bot's commands read the account through the same services as the app.
function botFor(deps) {
  const { prisma, audit } = deps;
  const appUrl = deps.config?.appUrl ?? null;
  const retrieval = () => deps.retrieval ?? createWalletDataRetrieval({ registry: createProviderRegistry(deps.providerAdapters ?? []) });
  return createTelegramBot({
    prisma,
    appUrl,
    limiter: deps.limiter,
    log: deps.logger?.child?.({ module: 'telegram' }) ?? deps.logger,
    services: {
      wallets: deps.walletService ?? createWalletService({ prisma, audit, retrieval: null, onNetworksAdded: queueChecksFor(prisma, deps.queue ?? null) }),
      security: deps.securityService ?? createSecurityService({ prisma, audit, queue: deps.queue ?? apiQueue(prisma) }),
      publicScan: deps.publicScanService ?? createPublicScanService({ prisma, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry(deps.providerAdapters ?? []) }) }),
      investigator: deps.investigatorService ?? createInvestigatorService({ prisma, queue: deps.queue ?? apiQueue(prisma) }),
      notifications: deps.notificationsService ?? createNotificationsService({ prisma, config: deps.config, audit }),
      portfolio: deps.portfolioService ?? createPortfolioService({ prisma, retrieval: retrieval() }),
      monitoring: deps.monitoringService ?? createMonitoringService({ prisma, audit }),
      protection: deps.protectionService ?? createProtectionService({ prisma, retrieval: retrieval(), queue: deps.queue ?? apiQueue(prisma), audit, appUrl: appUrl ?? 'http://localhost:3000' }),
    },
  });
}

// Public. Telegram calls this with its secret header. Only the secret authenticates the request.
// With the bot token set, every message goes out through the Bot API in order and the response is
// empty. Without it, the first text goes back in the webhook response, which needs no token.
export function createTelegramWebhookRouter(deps) {
  const sender = deps.telegramSender ?? createTelegramSender({ botToken: deps.config?.telegram?.botToken });
  const telegram = deps.telegramLinks ?? createTelegramLinks({ prisma: deps.prisma, config: deps.config, audit: deps.audit, bot: deps.telegramBot ?? botFor(deps) });
  const router = Router();
  router.post('/webhook', async (req, res) => {
    const out = await telegram.handleUpdate(req.body, req.get('x-telegram-bot-api-secret-token'), { canSendFiles: sender.configured });
    if (out.status === 401) return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized.' } });
    if (!sender.configured || !out.messages?.length) return res.status(200).json(out.reply ?? { ok: true });
    let sent = 0;
    try {
      for (const m of out.messages) {
        if (m.document) await sender.sendDocument(out.chatId, m.document, m.caption);
        else await sender.sendMessage(out.chatId, m.text, { buttons: m.buttons ?? null });
        sent += 1;
      }
    } catch (err) {
      deps.logger?.warn?.({ err: String(err?.message) }, 'telegram reply failed');
      // Nothing went out: answer in the webhook response instead, which needs no outbound call.
      if (sent === 0 && out.reply) return res.status(200).json(out.reply);
    }
    return res.status(200).json({ ok: true });
  });
  return router;
}
