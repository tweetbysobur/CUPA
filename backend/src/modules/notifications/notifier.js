// Turns finding changes into in-app notifications (Phase 10). Runs in the worker.
//
// One notification per material change of a finding: opened, escalated to a
// higher severity, or resolved. The (user, dedup_key) unique key means a
// repeated run never notifies twice for the same change (PRD 7.9).
// Email and Telegram deliveries are queued here too (delivery.js) for users who opted in.
// Text is built from stored finding fields only: no provider payload, no
// address beyond what the finding title already shows, no secrets.

import { planDeliveries } from './delivery.js';
import { guardianPathForFinding } from './guardian-link.js';

const RANK = { informational: 0, low: 1, medium: 2, high: 3, critical: 4 };
const LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', informational: 'Informational' };
const CLASS = { confirmed_finding: 'Confirmed finding', potential_risk: 'Potential risk' };

export const DEFAULT_MIN_SEVERITY = 'medium';

// A finding title has no full stop of its own, so one is added before the note that follows it.
const sentence = (t) => (/[.!?]$/.test(t) ? t : `${t}.`);

export function buildNotifications({ userId, walletId, networkName, opened = [], escalated = [], resolved = [] }) {
  const link = `/wallets/${walletId}`;
  const where = networkName ? ` on ${networkName}` : '';
  const out = [];
  // A finding about one approval or delegate opens Approval Guardian on it; the rest open the wallet.
  const linkFor = (f) => guardianPathForFinding(f, walletId) ?? link;
  for (const f of opened) {
    out.push({ userId, findingId: f.id, kind: 'finding_opened', severity: f.severity, link: linkFor(f), dedupKey: `finding:${f.id}:opened`,
      title: `${LABEL[f.severity]} ${CLASS[f.classification].toLowerCase()}${where}`, body: `${sentence(f.title)}${f.uncertaintyNote ? ` ${f.uncertaintyNote}` : ''}` });
  }
  for (const f of escalated) {
    out.push({ userId, findingId: f.id, kind: 'finding_escalated', severity: f.severity, link: linkFor(f), dedupKey: `finding:${f.id}:severity:${f.severity}`,
      title: `Now ${LABEL[f.severity].toLowerCase()}${where}`, body: f.title });
  }
  for (const f of resolved) {
    out.push({ userId, findingId: f.id, kind: 'finding_resolved', severity: f.severity, link, dedupKey: `finding:${f.id}:resolved`,
      title: `Resolved${where}`, body: `A later completed check no longer shows this: ${f.title}` });
  }
  return out.map((n) => ({ ...n, title: n.title.slice(0, 300), body: n.body.slice(0, 2000) }));
}

/**
 * Writes notifications for finding changes, inside the caller's transaction.
 * Respects the user's in-app preference and minimum severity.
 */
export async function notifyFindingChanges(tx, { userId, walletNetwork, opened = [], escalated = [], resolved = [] }) {
  const pref = await tx.notificationPreference.findUnique({ where: { userId_channel: { userId, channel: 'in_app' } } });
  if (pref && !pref.enabled) return 0;
  const min = RANK[pref?.settings?.minSeverity] ?? RANK[DEFAULT_MIN_SEVERITY];
  const keep = (list) => list.filter((f) => RANK[f.severity] >= min);
  const rows = buildNotifications({
    userId, walletId: walletNetwork.walletId, networkName: walletNetwork.network?.name ?? null,
    opened: keep(opened), escalated: keep(escalated), resolved: keep(resolved),
  });
  if (!rows.length) return 0;
  const created = (await tx.notification.createMany({ data: rows, skipDuplicates: true })).count;
  // Email and Telegram ride on the same notification rows. Turning the in-app feed off stops all of them.
  await planDeliveries(tx, { userId, dedupKeys: rows.map((r) => r.dedupKey) });
  return created;
}
