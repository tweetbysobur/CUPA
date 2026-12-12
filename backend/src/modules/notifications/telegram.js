// Telegram channel. Two parts:
//   createTelegramSender: sends a text message or a file through the Bot API.
//   createTelegramLinks:  API side, links a chat to a user with a single-use code, and
//                          handles the bot's webhook. Commands go to telegram-bot.js.
// A chat is linked only by the user opening a link CUPA gave them while signed in. The webhook
// is accepted only with the secret Telegram echoes back. Messages go out in HTML mode, escaped in
// telegram-format.js, so only CUPA's own bold marks become tags.
import { noopAudit } from '../audit/audit.js';
import { toTelegramHtml } from './telegram-format.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AuthenticationRequiredError, ServiceUnavailableError } from '../../utils/errors.js';

export class TelegramDeliveryError extends Error {
  constructor(message, { permanent = false } = {}) {
    super(message);
    this.permanent = permanent;
  }
}

export function createTelegramSender({ botToken, fetchImpl = fetch, timeoutMs = 15000 }) {
  return {
    configured: Boolean(botToken),
    async sendMessage(chatId, text) {
      if (!botToken) throw new TelegramDeliveryError('Telegram is not configured.', { permanent: true });
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      let res;
      try {
        res = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: String(chatId), text: toTelegramHtml(String(text).slice(0, 4000)), parse_mode: 'HTML', disable_web_page_preview: true }),
          signal: ctl.signal,
        });
      } catch {
        // The URL holds the token. The error text is never passed on.
        throw new TelegramDeliveryError('Telegram could not be reached.');
      } finally {
        clearTimeout(timer);
      }
      if (res.ok) return;
      // 400 and 403: the chat is gone or the user blocked the bot. Retrying will not help.
      throw new TelegramDeliveryError(`Telegram answered HTTP ${res.status}.`, { permanent: res.status === 400 || res.status === 403 || res.status === 404 });
    },
    // One file, such as an Investigator PDF. Same error rules as sendMessage.
    async sendDocument(chatId, { filename, buffer, contentType = 'application/pdf' }, caption = '') {
      if (!botToken) throw new TelegramDeliveryError('Telegram is not configured.', { permanent: true });
      const form = new FormData();
      form.set('chat_id', String(chatId));
      if (caption) { form.set('caption', toTelegramHtml(caption.slice(0, 1000))); form.set('parse_mode', 'HTML'); }
      form.set('document', new Blob([buffer], { type: contentType }), filename);
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      let res;
      try {
        res = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendDocument`, { method: 'POST', body: form, signal: ctl.signal });
      } catch {
        throw new TelegramDeliveryError('Telegram could not be reached.');
      } finally {
        clearTimeout(timer);
      }
      if (res.ok) return;
      throw new TelegramDeliveryError(`Telegram answered HTTP ${res.status}.`, { permanent: res.status === 400 || res.status === 403 || res.status === 404 });
    },
  };
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const CODE_TTL_MS = 15 * 60 * 1000;
const START_RE = /^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{20,64})$/;

function safeEq(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createTelegramLinks({ prisma, config, audit = noopAudit, bot = null, now = () => new Date() }) {
  const tg = config.telegram;
  const requireUser = (auth) => {
    if (!auth?.userId) throw new AuthenticationRequiredError();
    return auth.userId;
  };
  return {
    // Whether the API can offer linking at all.
    available: Boolean(tg.botUsername && tg.webhookSecret),

    async status(auth) {
      const userId = requireUser(auth);
      const link = await prisma.telegramLink.findUnique({ where: { userId } });
      return { linked: Boolean(link), linkedAt: link?.linkedAt.toISOString() ?? null };
    },

    // A new single-use code. The code is shown once inside the link and only its hash is stored.
    async startLink(auth) {
      const userId = requireUser(auth);
      if (!tg.botUsername || !tg.webhookSecret) throw new ServiceUnavailableError('Telegram is not set up on this CUPA instance.');
      const code = randomBytes(24).toString('base64url');
      const expiresAt = new Date(now().getTime() + CODE_TTL_MS);
      await prisma.telegramLinkCode.create({ data: { userId, codeHash: sha256(code), expiresAt, createdAt: now() } });
      await audit.record({ action: 'notification.telegram_link_started', subjectUserId: userId });
      return { url: `https://t.me/${tg.botUsername}?start=${code}`, expiresAt: expiresAt.toISOString() };
    },

    async unlink(auth) {
      const userId = requireUser(auth);
      await prisma.telegramLink.deleteMany({ where: { userId } });
      await prisma.notificationPreference.updateMany({ where: { userId, channel: 'telegram' }, data: { enabled: false } });
      await audit.record({ action: 'notification.telegram_unlinked', subjectUserId: userId });
      return { linked: false };
    },

    // Returns the messages to send back. `reply` is the first text in the form Telegram accepts as
    // the webhook response. `messages` is every message, for sending through the Bot API.
    // A wrong secret is a 401. Only private chats get an answer.
    async handleUpdate(update, secretHeader, { canSendFiles = false } = {}) {
      if (!tg.webhookSecret || !safeEq(secretHeader, tg.webhookSecret)) return { status: 401, reply: null, messages: [] };
      const msg = update?.message;
      if (!msg || msg.chat?.type !== 'private' || typeof msg.text !== 'string' || !Number.isSafeInteger(msg.chat.id)) return { status: 200, reply: null, messages: [] };
      const chatId = msg.chat.id;
      const out = (messages) => {
        const first = messages.find((x) => x.text);
        return { status: 200, chatId, messages, reply: first ? { method: 'sendMessage', chat_id: chatId, text: toTelegramHtml(first.text), parse_mode: 'HTML' } : null };
      };
      const send = (text) => out([{ text }]);
      const m = START_RE.exec(msg.text.trim());
      if (!m) return bot ? out(await bot.handle({ chatId, text: msg.text, canSendFiles })) : send('To link this chat, open the link in CUPA settings.');
      const codeHash = sha256(m[1]);
      const row = await prisma.telegramLinkCode.findUnique({ where: { codeHash } });
      if (!row || row.usedAt || row.expiresAt <= now()) return send('This link has expired or was already used. Create a new one in CUPA settings.');
      // Single use: only the request that flips used_at may link.
      const claimed = await prisma.telegramLinkCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now() } });
      if (claimed.count !== 1) return send('This link has expired or was already used. Create a new one in CUPA settings.');
      try {
        await prisma.telegramLink.deleteMany({ where: { userId: row.userId } });
        await prisma.telegramLink.create({ data: { userId: row.userId, chatId: BigInt(msg.chat.id), linkedAt: now() } });
      } catch {
        return send('This Telegram chat is already linked to another CUPA account.');
      }
      await audit.record({ action: 'notification.telegram_linked', subjectUserId: row.userId, actorType: 'system' });
      return send('Linked. Send /alerts_on to get your CUPA alerts here, or /help to see what else this chat can do.');
    },
  };
}
