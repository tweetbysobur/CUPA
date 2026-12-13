// External delivery of notifications (email and Telegram). Opt-in per channel.
// planDeliveries runs inside the notifier's transaction and writes one queued row per
// notification and channel. The deliverer sends them from the worker, retries a few times,
// and records the outcome. A delivery failure never changes the notification or the finding.
// Messages are built from the stored notification only, plus a link to the app.
import { b } from './telegram-format.js';
import { alertButtons } from './guardian-link.js';

const RANK = { informational: 0, low: 1, medium: 2, high: 3, critical: 4 };
export const MAX_ATTEMPTS = 3;
const BATCH = 50;

export async function planDeliveries(tx, { userId, dedupKeys }) {
  if (!dedupKeys.length) return 0;
  const prefs = await tx.notificationPreference.findMany({ where: { userId, channel: { in: ['email', 'telegram'] }, enabled: true } });
  if (!prefs.length) return 0;
  const notes = await tx.notification.findMany({ where: { userId, dedupKey: { in: dedupKeys } }, select: { id: true, severity: true, kind: true } });
  const link = prefs.some((p) => p.channel === 'telegram') ? await tx.telegramLink.findUnique({ where: { userId } }) : null;
  const rows = [];
  for (const p of prefs) {
    if (p.channel === 'telegram' && !link) continue;
    const min = RANK[p.settings?.minSeverity] ?? RANK.medium;
    // Routine wallet activity has no risk level: the user chose it with the activity switch, so
    // Telegram gets it whatever the minimum severity. Risky activity is high and passes anyway.
    for (const n of notes) {
      if ((RANK[n.severity] ?? 0) >= min || (n.kind === 'activity' && p.channel === 'telegram')) rows.push({ notificationId: n.id, channel: p.channel });
    }
  }
  if (!rows.length) return 0;
  return (await tx.notificationDelivery.createMany({ data: rows, skipDuplicates: true })).count;
}

export function messageFor(notification, appUrl) {
  const open = notification.link ? `\n\nOpen in CUPA: ${appUrl}${notification.link}` : '';
  return { subject: `CUPA: ${notification.title}`.slice(0, 200), text: `${notification.title}\n\n${notification.body}${open}\n\nCUPA reads public data only. It never signs or sends transactions.` };
}

// The same alert for Telegram: the title in bold, then the body, the link and the read-only line.
export function telegramAlertText(notification, appUrl) {
  const open = notification.link ? `\n\n${b('Open in CUPA:')} ${appUrl}${notification.link}` : '';
  return `${b(notification.title)}\n\n${notification.body}${open}\n\nCUPA reads public data only. It never signs or sends transactions.`;
}

export function createDeliverer({ prisma, email, telegram, appUrl, from, now = () => new Date(), log = null }) {
  async function settle(id, attempts, error, permanent) {
    if (!error) return prisma.notificationDelivery.update({ where: { id }, data: { status: 'sent', attempts, lastError: null, sentAt: now() } });
    const failed = permanent || attempts >= MAX_ATTEMPTS;
    return prisma.notificationDelivery.update({ where: { id }, data: { status: failed ? 'failed' : 'queued', attempts, lastError: String(error).slice(0, 300) } });
  }

  return {
    async run() {
      const rows = await prisma.notificationDelivery.findMany({ where: { status: 'queued' }, orderBy: { createdAt: 'asc' }, take: BATCH });
      let sent = 0;
      let failed = 0;
      for (const d of rows) {
        const attempts = d.attempts + 1;
        const n = await prisma.notification.findUnique({ where: { id: d.notificationId } });
        if (!n) { await settle(d.id, attempts, 'notification_missing', true); failed += 1; continue; }
        const msg = messageFor(n, appUrl);
        try {
          if (d.channel === 'email') {
            if (!email?.configured) { await settle(d.id, attempts, 'email_provider_not_configured', true); failed += 1; continue; }
            const user = await prisma.user.findUnique({ where: { id: n.userId } });
            if (!user?.emailVerifiedAt) { await settle(d.id, attempts, 'email_not_verified', true); failed += 1; continue; }
            await email.send({ to: user.email, from, subject: msg.subject, text: msg.text });
          } else if (d.channel === 'telegram') {
            if (!telegram?.configured) { await settle(d.id, attempts, 'telegram_not_configured', true); failed += 1; continue; }
            const link = await prisma.telegramLink.findUnique({ where: { userId: n.userId } });
            if (!link) { await settle(d.id, attempts, 'telegram_not_linked', true); failed += 1; continue; }
            await telegram.sendMessage(link.chatId.toString(), telegramAlertText(n, appUrl), { buttons: alertButtons(n, appUrl) });
          }
          await settle(d.id, attempts, null, false);
          sent += 1;
        } catch (err) {
          log?.warn?.({ channel: d.channel, attempt: attempts }, 'notification delivery failed');
          const permanent = err?.permanent === true;
          const row = await settle(d.id, attempts, err?.message ?? 'delivery_failed', permanent);
          if (row.status === 'failed') failed += 1;
        }
      }
      return { processed: rows.length, sent, failed };
    },
  };
}
