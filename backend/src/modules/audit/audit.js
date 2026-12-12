// Account audit history (capability: account audit history, SECURITY_MODEL.md 17).
//
// record():  appends one event. Best effort: a failure to write is logged and never blocks the action it
//            describes. Callers must not rely on an event existing.
// list():    reads the signed-in user's own events, newest first, with filters and keyset pagination.
//
// What is stored: event type, actor type and id, time, subject user, one resource (type and id), outcome, and a
// small detail object. The detail keys are an allow list per action. Unknown keys are dropped. Values are short
// codes, numbers, booleans or network ids. Never an address, label, email, token, signature, key or free text.
// The only identifier-like value allowed is a transaction hash on protective action events.
import { AuthenticationRequiredError, ValidationError } from '../../utils/errors.js';

const CODE = /^[a-z0-9_]{1,40}$/;
const NETWORK = /^[a-z0-9-]{1,40}$/;
const EVM_HASH = /^0x[0-9a-fA-F]{64}$/;
const SOL_SIG = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const FORBIDDEN_KEY = /(secret|token|password|private|seed|mnemonic|cookie|authorization|apikey|api_key|signature|address|email|label)/i;

// Value rules. An array of strings is an enum.
const RULES = {
  code: (v) => typeof v === 'string' && CODE.test(v),
  int: (v) => Number.isInteger(v) && v >= 0 && v <= 1_000_000,
  bool: (v) => typeof v === 'boolean',
  networks: (v) => Array.isArray(v) && v.length <= 8 && v.every((n) => typeof n === 'string' && NETWORK.test(n)),
  txhash: (v) => typeof v === 'string' && (EVM_HASH.test(v) || SOL_SIG.test(v)),
};

export const CATEGORIES = Object.freeze({
  authentication: 'Authentication',
  session: 'Sessions',
  wallet: 'Wallets',
  ownership: 'Wallet ownership',
  monitoring: 'Monitoring',
  protective_action: 'Protective actions',
  notification: 'Notifications',
  security_settings: 'Security settings',
});

const a = (category, label, keys = {}) => ({ category, label, keys });
// Every event type CUPA can record. A type not listed here cannot be written.
export const ACTIONS = Object.freeze({
  'auth.registered': a('authentication', 'Account created', { method: ['password', 'google', 'wallet_solana', 'wallet_evm'] }),
  'auth.sign_in': a('authentication', 'Signed in', { method: ['password', 'google', 'wallet_solana', 'wallet_evm'] }),
  'auth.sign_in_failed': a('authentication', 'Sign-in failed', { method: ['password', 'google', 'wallet_solana', 'wallet_evm'], reason: 'code' }),
  'auth.email_verified': a('authentication', 'Email verified'),
  'auth.password_reset_requested': a('authentication', 'Password reset requested'),
  'auth.password_reset': a('authentication', 'Password reset'),
  'auth.google_linked': a('authentication', 'Google sign-in linked'),
  'auth.google_unlinked': a('authentication', 'Google sign-in unlinked'),
  'auth.wallet_linked': a('authentication', 'Sign-in wallet linked', { ecosystem: ['evm', 'solana'] }),
  'auth.wallet_unlinked': a('authentication', 'Sign-in wallet unlinked', { ecosystem: ['evm', 'solana'] }),
  'session.signed_out': a('session', 'Signed out'),
  'wallet.added': a('wallet', 'Wallet added (watch-only)', { ecosystem: ['evm', 'solana'], networks: 'networks' }),
  'wallet.label_changed': a('wallet', 'Wallet label changed'),
  'wallet.networks_added': a('wallet', 'Networks added to a wallet', { networks: 'networks' }),
  'wallet.network_deselected': a('wallet', 'Network removed from monitoring selection', { networks: 'networks' }),
  'wallet.disconnected': a('wallet', 'Wallet disconnected'),
  'wallet.removed': a('wallet', 'Wallet removed'),
  'ownership.challenge_issued': a('ownership', 'Ownership check started'),
  'ownership.verified': a('ownership', 'Wallet ownership verified', { connector: 'code' }),
  'ownership.verification_failed': a('ownership', 'Wallet ownership check failed', { reason: 'code' }),
  'monitoring.enabled': a('monitoring', 'Monitoring enabled', { networks: 'networks' }),
  'monitoring.disabled': a('monitoring', 'Monitoring disabled', { networks: 'networks' }),
  'protective_action.prepared': a('protective_action', 'Protective action prepared', { kind: 'code', networkId: 'code' }),
  'protective_action.presented': a('protective_action', 'Protective action shown for signing'),
  'protective_action.submission_recorded': a('protective_action', 'Transaction hash recorded', { txHash: 'txhash' }),
  'protective_action.rejected': a('protective_action', 'Protective action rejected'),
  'protective_action.cancelled': a('protective_action', 'Protective action cancelled'),
  'protective_action.verified': a('protective_action', 'Protective action verified on chain', { txHash: 'txhash' }),
  'protective_action.failed': a('protective_action', 'Protective action failed', { reason: 'code', txHash: 'txhash' }),
  'notification.preferences_changed': a('notification', 'Notification settings changed', { channel: ['in_app', 'email', 'telegram'], enabled: 'bool', minSeverity: 'code' }),
  'notification.telegram_link_started': a('notification', 'Telegram link started'),
  'notification.telegram_linked': a('notification', 'Telegram linked'),
  'notification.telegram_unlinked': a('notification', 'Telegram unlinked'),
  'security.assessment_requested': a('security_settings', 'Security assessment requested', { networks: 'networks' }),
});

// Drops every key the action does not allow, and every value that fails its rule. Never throws.
export function safeDetail(action, detail) {
  const def = ACTIONS[action];
  const out = {};
  if (!def || !detail || typeof detail !== 'object' || Array.isArray(detail)) return out;
  for (const [key, rule] of Object.entries(def.keys)) {
    const v = detail[key];
    if (v === undefined || v === null || (FORBIDDEN_KEY.test(key) && key !== 'txHash')) continue;
    const ok = Array.isArray(rule) ? rule.includes(v) : RULES[rule]?.(v);
    if (ok) out[key] = v;
  }
  return out;
}

export const noopAudit = Object.freeze({ record: async () => {}, list: async () => ({ items: [], nextCursor: null }) });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LIMIT = 100;

export function parseAuditQuery(q) {
  const allowed = ['category', 'action', 'outcome', 'from', 'to', 'cursor', 'limit'];
  const extra = Object.keys(q ?? {}).filter((k) => !allowed.includes(k));
  if (extra.length) throw new ValidationError('Unknown query parameter.', extra.map((field) => ({ field, code: 'UNEXPECTED_FIELD' })));
  const bad = (field, message) => new ValidationError(message, [{ field, code: 'INVALID' }]);
  for (const k of allowed) if (q[k] !== undefined && typeof q[k] !== 'string') throw bad(k, `${k} must be a single value.`);
  if (q.category !== undefined && !(q.category in CATEGORIES)) throw bad('category', 'category is not a known category.');
  if (q.action !== undefined && !(q.action in ACTIONS)) throw bad('action', 'action is not a known event type.');
  if (q.outcome !== undefined && !['success', 'failure', 'refused'].includes(q.outcome)) throw bad('outcome', 'outcome must be success, failure or refused.');
  const date = (field) => {
    if (q[field] === undefined) return null;
    const d = new Date(q[field]);
    if (Number.isNaN(d.getTime()) || !/^\d{4}-\d{2}-\d{2}/.test(q[field])) throw bad(field, `${field} must be an ISO 8601 date or time.`);
    return d;
  };
  const from = date('from');
  const to = date('to');
  if (from && to && from > to) throw bad('from', 'from must not be after to.');
  const limit = q.limit === undefined ? 25 : Number(q.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw bad('limit', `limit must be 1 to ${MAX_LIMIT}.`);
  let cursor = null;
  if (q.cursor !== undefined) {
    const [t, id] = Buffer.from(q.cursor, 'base64url').toString('utf8').split('|');
    const when = new Date(t);
    if (!id || !UUID.test(id) || Number.isNaN(when.getTime())) throw bad('cursor', 'cursor is not valid.');
    cursor = { occurredAt: when, id };
  }
  return { category: q.category ?? null, action: q.action ?? null, outcome: q.outcome ?? null, from, to, limit, cursor };
}

const encodeCursor = (row) => Buffer.from(`${row.occurredAt.toISOString()}|${row.id}`).toString('base64url');

export const toDto = (r) => ({
  id: r.id,
  occurredAt: r.occurredAt.toISOString(),
  action: r.action,
  label: ACTIONS[r.action]?.label ?? r.action,
  category: r.category,
  categoryLabel: CATEGORIES[r.category] ?? r.category,
  actorType: r.actorType,
  outcome: r.outcome,
  resource: r.targetType ? { type: r.targetType, id: r.targetId } : null,
  detail: r.detail ?? {},
  isModelGenerated: r.isModelGenerated,
});

export function createAudit({ prisma, logger = null, now = () => new Date() }) {
  return {
    // entry: { action, subjectUserId, actorType = 'user', actorId, target: { type, id }, outcome = 'success', detail }
    async record(entry) {
      try {
        const def = ACTIONS[entry?.action];
        if (!def) throw new Error(`unknown audit action ${entry?.action}`);
        if (!entry.subjectUserId || !UUID.test(entry.subjectUserId)) throw new Error('audit event needs a subject user');
        const actorType = entry.actorType ?? 'user';
        const target = entry.target && entry.target.type && entry.target.id ? { type: String(entry.target.type).slice(0, 40), id: String(entry.target.id).slice(0, 80) } : null;
        await prisma.auditLog.create({
          data: {
            occurredAt: now(),
            actorType,
            actorId: entry.actorId ?? (actorType === 'user' ? entry.subjectUserId : null),
            subjectUserId: entry.subjectUserId,
            action: entry.action,
            category: def.category,
            targetType: target?.type ?? null,
            targetId: target?.id ?? null,
            outcome: entry.outcome ?? 'success',
            detail: safeDetail(entry.action, entry.detail),
          },
          select: { id: true },
        });
      } catch (err) {
        logger?.warn?.({ err: err?.message, action: entry?.action }, 'audit event not recorded');
      }
    },

    // Only the signed-in user's own events. The filter on subjectUserId is not optional.
    async list(auth, query) {
      if (!auth?.userId) throw new AuthenticationRequiredError();
      const where = {
        subjectUserId: auth.userId,
        ...(query.category ? { category: query.category } : {}),
        ...(query.action ? { action: query.action } : {}),
        ...(query.outcome ? { outcome: query.outcome } : {}),
        ...(query.from || query.to ? { occurredAt: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } } : {}),
        ...(query.cursor ? { OR: [{ occurredAt: { lt: query.cursor.occurredAt } }, { occurredAt: query.cursor.occurredAt, id: { lt: query.cursor.id } }] } : {}),
      };
      const rows = await prisma.auditLog.findMany({ where, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take: query.limit + 1 });
      const page = rows.slice(0, query.limit);
      return { items: page.map(toDto), nextCursor: rows.length > query.limit ? encodeCursor(page[page.length - 1]) : null, retentionDays: 365 };
    },
  };
}
