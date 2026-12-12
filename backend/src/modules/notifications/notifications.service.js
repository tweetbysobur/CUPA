// In-app notifications API (Phase 10). Users read only their own notifications
// and may only mark them read. Preferences: in-app on or off, and a minimum
// severity, plus the wallet activity switch (routine send, receive and swap alerts).
// Other alert thresholds wait for D-23.
import { noopAudit } from '../audit/audit.js';
import { AuthenticationRequiredError, NotFoundError, ServiceUnavailableError, ValidationError } from '../../utils/errors.js';
import { DEFAULT_MIN_SEVERITY } from './notifier.js';

const CHANNELS = ['in_app', 'email', 'telegram'];
const SEVERITIES = ['informational', 'low', 'medium', 'high', 'critical'];
const MAX_LIMIT = 50;
const iso = (d) => d?.toISOString() ?? null;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUser(auth) {
  if (!auth?.userId) throw new AuthenticationRequiredError();
  return auth.userId;
}

const dto = (n) => ({
  id: n.id, kind: n.kind, severity: n.severity, title: n.title, body: n.body, link: n.link, findingId: n.findingId,
  read: n.readAt !== null, readAt: iso(n.readAt), createdAt: iso(n.createdAt),
});

function cursorOf(c) {
  if (c === undefined) return null;
  const [t, id] = Buffer.from(String(c), 'base64url').toString('utf8').split('|');
  const d = new Date(t);
  if (Number.isNaN(d.getTime()) || !UUID_RE.test(id ?? '')) throw new ValidationError('The cursor is invalid.', [{ field: 'cursor', code: 'INVALID_CURSOR' }]);
  return { createdAt: d, id };
}

export function parseListQuery(q) {
  const allowed = ['unread', 'cursor', 'limit'];
  const extra = Object.keys(q).filter((k) => !allowed.includes(k));
  if (extra.length) throw new ValidationError('Unknown query parameter.', extra.map((field) => ({ field, code: 'UNEXPECTED_FIELD' })));
  if (q.unread !== undefined && !['true', 'false'].includes(q.unread)) throw new ValidationError('unread must be true or false.', [{ field: 'unread', code: 'INVALID' }]);
  const limit = q.limit === undefined ? 20 : Number(q.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw new ValidationError(`limit must be 1 to ${MAX_LIMIT}.`, [{ field: 'limit', code: 'INVALID' }]);
  return { unread: q.unread === 'true', cursor: q.cursor, limit };
}

export function parsePreferences(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('A JSON object is required.');
  const extra = Object.keys(body).filter((k) => !['channel', 'enabled', 'minSeverity', 'activity'].includes(k));
  if (body.channel !== undefined && !CHANNELS.includes(body.channel)) throw new ValidationError('channel must be in_app, email or telegram.', [{ field: 'channel', code: 'INVALID' }]);
  if (extra.length) throw new ValidationError('Unknown field.', extra.map((field) => ({ field, code: 'UNEXPECTED_FIELD' })));
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') throw new ValidationError('enabled must be a boolean.', [{ field: 'enabled', code: 'INVALID' }]);
  if (body.minSeverity !== undefined && !SEVERITIES.includes(body.minSeverity)) throw new ValidationError('minSeverity is not a severity.', [{ field: 'minSeverity', code: 'INVALID' }]);
  if (body.activity !== undefined && typeof body.activity !== 'boolean') throw new ValidationError('activity must be a boolean.', [{ field: 'activity', code: 'INVALID' }]);
  if (body.activity !== undefined && (body.channel ?? 'in_app') !== 'in_app') throw new ValidationError('activity is set on the in-app channel only.', [{ field: 'activity', code: 'INVALID' }]);
  if (body.enabled === undefined && body.minSeverity === undefined && body.activity === undefined) throw new ValidationError('Nothing to change.');
  return body;
}

export function createNotificationsService({ prisma, now = () => new Date(), config = null, audit = noopAudit }) {
  const emailReady = () => Boolean(config && config.email.provider !== 'none');
  const telegramReady = () => Boolean(config?.telegram.botToken && config.telegram.botUsername && config.telegram.webhookSecret);

  async function external(userId) {
    const [prefs, link, user] = await Promise.all([
      prisma.notificationPreference.findMany({ where: { userId, channel: { in: ['email', 'telegram'] } } }),
      prisma.telegramLink.findUnique({ where: { userId } }),
      prisma.user.findUnique({ where: { id: userId }, select: { emailVerifiedAt: true } }),
    ]);
    const by = Object.fromEntries(prefs.map((p) => [p.channel, p]));
    const row = (channel, available, linked) => ({
      channel, available, linked,
      enabled: Boolean(by[channel]?.enabled) && available && linked,
      minSeverity: by[channel]?.settings?.minSeverity ?? 'medium',
    });
    // An account opened with a wallet has no email, so email alerts have nowhere to go.
    return [row('email', emailReady(), Boolean(user?.emailVerifiedAt)), row('telegram', telegramReady(), Boolean(link))];
  }

  async function preferences(userId) {
    const p = await prisma.notificationPreference.findUnique({ where: { userId_channel: { userId, channel: 'in_app' } } });
    return { channel: 'in_app', enabled: p?.enabled ?? true, minSeverity: p?.settings?.minSeverity ?? DEFAULT_MIN_SEVERITY, activity: p?.settings?.activity !== false, externalChannels: await external(userId) };
  }

  return {
    async list(auth, { unread, cursor, limit }) {
      const userId = requireUser(auth);
      const after = cursorOf(cursor);
      const rows = await prisma.notification.findMany({
        where: {
          userId,
          ...(unread ? { readAt: null } : {}),
          ...(after ? { OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return { items: page.map(dto), nextCursor: rows.length > limit ? Buffer.from(`${last.createdAt.toISOString()}|${last.id}`).toString('base64url') : null };
    },

    async unreadCount(auth) {
      return { unread: await prisma.notification.count({ where: { userId: requireUser(auth), readAt: null } }) };
    },

    async markRead(auth, id) {
      const userId = requireUser(auth);
      if (!UUID_RE.test(id ?? '')) throw new ValidationError('The notification id is invalid.', [{ field: 'id', code: 'INVALID_ID' }]);
      const r = await prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: now() } });
      if (r.count === 0 && !(await prisma.notification.findFirst({ where: { id, userId }, select: { id: true } }))) throw new NotFoundError('Notification not found.');
      return { id, read: true };
    },

    async markAllRead(auth) {
      const r = await prisma.notification.updateMany({ where: { userId: requireUser(auth), readAt: null }, data: { readAt: now() } });
      return { marked: r.count };
    },

    preferences: (auth) => preferences(requireUser(auth)),

    async setPreferences(auth, body) {
      const userId = requireUser(auth);
      const channel = body.channel ?? 'in_app';
      const current = await preferences(userId);
      const cur = channel === 'in_app' ? current : current.externalChannels.find((c) => c.channel === channel);
      if (channel !== 'in_app' && body.enabled === true) {
        if (!cur.available) throw new ServiceUnavailableError(`${channel === 'email' ? 'Email' : 'Telegram'} is not set up on this CUPA instance.`);
        if (!cur.linked) throw new ValidationError(channel === 'email' ? 'This account has no verified email to send alerts to.' : 'Link Telegram before turning it on.', [{ field: 'channel', code: 'NOT_LINKED' }]);
      }
      const stored = channel === 'in_app' ? current.enabled : (await prisma.notificationPreference.findUnique({ where: { userId_channel: { userId, channel } } }))?.enabled ?? false;
      const enabled = body.enabled ?? stored;
      const minSeverity = body.minSeverity ?? cur.minSeverity;
      const settings = channel === 'in_app' ? { minSeverity, activity: body.activity ?? current.activity } : { minSeverity };
      await prisma.notificationPreference.upsert({
        where: { userId_channel: { userId, channel } },
        create: { userId, channel, enabled, settings },
        update: { enabled, settings, updatedAt: now() },
      });
      await audit.record({ action: 'notification.preferences_changed', subjectUserId: userId, detail: { channel, enabled, ...settings } });
      return preferences(userId);
    },
  };
}
