// Monitoring API service (Phase 4). Runs in the API process.
//
// The API records the user's on/off choice only. The worker owns monitoring
// status, checkpoints and events (grants_monitoring.sql). Until the worker
// has acted on a new choice, the status is reported as `not_started` or
// `off`, never as active.
import { noopAudit } from '../audit/audit.js';
import { AuthenticationRequiredError, NotFoundError, ValidationError } from '../../utils/errors.js';

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 50;

function requireUser(auth) {
  if (!auth?.userId) throw new AuthenticationRequiredError();
  return auth.userId;
}

const iso = (d) => d?.toISOString() ?? null;

// What the user sees. `off` is not a stored status: it means the user has not turned monitoring on.
export function effectiveStatus(wn) {
  if (!wn.monitoringEnabled) return 'off';
  if (wn.monitoringStatus === 'paused') return 'not_started'; // turned on, worker has not picked it up yet
  return wn.monitoringStatus;
}

function toNetworkDto(wn, latestRun) {
  return {
    networkId: wn.networkId,
    name: wn.network?.name ?? null,
    enabled: wn.monitoringEnabled,
    status: effectiveStatus(wn),
    statusReason: wn.monitoringEnabled ? wn.statusReason : null,
    coverage: wn.monitoringEnabled ? wn.coverage : null,
    coverageReason: wn.monitoringEnabled ? wn.coverageReason : null,
    expectedDelaySeconds: wn.expectedDelaySeconds,
    lastSuccessfulCheckAt: iso(wn.lastSuccessfulCheckAt),
    lastAttemptedCheckAt: iso(wn.lastAttemptedCheckAt),
    nextScheduledCheckAt: wn.monitoringEnabled ? iso(wn.nextScheduledCheckAt) : null,
    consecutiveFailures: wn.consecutiveFailures,
    lastError: wn.lastErrorType ? { type: wn.lastErrorType, at: iso(wn.lastErrorAt), message: wn.lastErrorMessage } : null,
    latestRun: latestRun
      ? { status: latestRun.status, finishedAt: iso(latestRun.finishedAt), eventsRecorded: latestRun.eventsRecorded, capabilities: latestRun.capabilities }
      : null,
  };
}

function toEventDto(e) {
  return {
    id: e.id,
    networkId: e.networkId,
    type: e.eventType,
    txHash: e.txHash,
    blockRef: e.blockRef,
    occurredAt: iso(e.occurredAt),
    direction: e.direction,
    providerId: e.providerId,
    retrievedAt: iso(e.retrievedAt),
    observedAt: iso(e.createdAt),
    evidence: e.evidence,
  };
}

function decodeCursor(cursor) {
  if (cursor === undefined) return null;
  try {
    const [createdAt, id] = Buffer.from(String(cursor), 'base64url').toString('utf8').split('|');
    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime()) || !/^[0-9a-f-]{36}$/.test(id)) throw new Error('bad');
    return { createdAt: date, id };
  } catch {
    throw new ValidationError('The cursor is invalid.', [{ field: 'cursor', code: 'INVALID_CURSOR' }]);
  }
}
const encodeCursor = (e) => Buffer.from(`${e.createdAt.toISOString()}|${e.id}`).toString('base64url');

export function createMonitoringService({ prisma, audit = noopAudit, now = () => new Date() }) {
  async function ownedWallet(userId, walletId) {
    const wallet = await prisma.wallet.findFirst({
      where: { id: walletId, userId, removedAt: null },
      include: { walletNetworks: { where: { monitoringSelected: true }, include: { network: true }, orderBy: [{ createdAt: 'asc' }, { networkId: 'asc' }] } },
    });
    if (!wallet) throw new NotFoundError('Wallet not found.');
    return wallet;
  }

  async function latestRuns(ids) {
    if (!ids.length) return new Map();
    const runs = await prisma.monitoringRun.findMany({
      where: { walletNetworkId: { in: ids } },
      orderBy: { finishedAt: 'desc' },
      distinct: ['walletNetworkId'],
    });
    return new Map(runs.map((r) => [r.walletNetworkId, r]));
  }

  async function status(auth, walletId) {
    const wallet = await ownedWallet(requireUser(auth), walletId);
    const runs = await latestRuns(wallet.walletNetworks.map((wn) => wn.id));
    return { walletId, networks: wallet.walletNetworks.map((wn) => toNetworkDto(wn, runs.get(wn.id))) };
  }

  return {
    status,

    /** Turn monitoring on or off for some or all of a wallet's selected networks. */
    async setEnabled(auth, walletId, { enabled, networks }) {
      const userId = requireUser(auth);
      const wallet = await ownedWallet(userId, walletId);
      const selected = wallet.walletNetworks.map((wn) => wn.networkId);
      const chosen = networks ?? selected;
      const unknown = chosen.filter((id) => !selected.includes(id));
      if (unknown.length) {
        throw new ValidationError('One or more networks are not part of this wallet.', unknown.map((networkId) => ({ field: 'networks', code: 'NETWORK_NOT_SELECTED', networkId })));
      }
      const ids = wallet.walletNetworks.filter((wn) => chosen.includes(wn.networkId)).map((wn) => wn.id);
      await prisma.walletNetwork.updateMany({ where: { id: { in: ids }, walletId, monitoringSelected: true }, data: { monitoringEnabled: enabled, updatedAt: now() } });
      await audit.record({ action: enabled ? 'monitoring.enabled' : 'monitoring.disabled', subjectUserId: userId, target: { type: 'wallet', id: walletId }, detail: { networks: chosen } });
      return status(auth, walletId);
    },

    /** Observed events, newest first. Observations only, never findings. */
    async events(auth, walletId, { networkId, cursor, limit }) {
      const wallet = await ownedWallet(requireUser(auth), walletId);
      const scope = wallet.walletNetworks.filter((wn) => !networkId || wn.networkId === networkId);
      if (networkId && !scope.length) throw new NotFoundError('This wallet does not include that network.');
      const take = Math.min(limit ?? DEFAULT_LIMIT, MAX_LIMIT);
      const after = decodeCursor(cursor);
      const rows = await prisma.monitoringEvent.findMany({
        where: {
          walletNetworkId: { in: scope.map((wn) => wn.id) },
          ...(after ? { OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: take + 1,
      });
      const page = rows.slice(0, take);
      return { walletId, items: page.map(toEventDto), nextCursor: rows.length > take ? encodeCursor(page[page.length - 1]) : null };
    },
  };
}
