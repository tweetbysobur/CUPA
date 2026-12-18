// Daily balance snapshots (Decision 1). Runs in the worker only.
//
//   portfolio.snapshot.schedule: once per UTC day. Self-renewing like monitoring.schedule. Finds wallet
//     networks that have no snapshot for today and enqueues one job each, spread out so a large
//     number of wallets does not burst the provider limit. A wallet network that already has today's
//     snapshot costs no provider call.
//   portfolio.snapshot: reads native and token balances for one wallet network. A wallet network the
//     provider reports as holding nothing is skipped for the day (no snapshot, no retry). It stores a snapshot
//     only when both reads are complete, or when the token read is partial only because the wallet has
//     more holdings than one read pages (stored as PARTIAL, see history.js). Otherwise the job fails and is retried a few times. If it
//     still fails the day has a gap. A gap is never filled.
//
// These are the same two provider reads the portfolio page makes. Nothing else is called.
import { exponentialBackoff, PermanentJobError } from '../../infrastructure/queue/job-registry.js';
import { captureFloor, dayOf, partialSnapshotItems, snapshotItems, snapshotVerdict } from './history.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86400000;
const PERMANENT = new Set(['unsupported_capability', 'unsupported_network', 'unsupported_asset']);
export const SNAPSHOT_DEFAULTS = Object.freeze({ spreadMs: 1500, batch: 200, maxAttempts: 3 });

export function scheduleDay(at) {
  const day = Math.floor(at.getTime() / DAY_MS);
  return { dedupKey: `portfolio.snapshot.schedule:${day}`, availableAt: new Date(day * DAY_MS) };
}
export async function enqueueSnapshotSchedule(queue, at) {
  const { dedupKey, availableAt } = scheduleDay(at);
  return queue.enqueue('portfolio.snapshot.schedule', {}, { dedupKey, availableAt });
}

const targetOf = (wn) => ({
  network: { id: wn.network.id, ecosystem: wn.network.ecosystem, chainId: wn.network.chainId === null ? null : Number(wn.network.chainId) },
  address: wn.wallet.address,
});

// Counts and reasons only (no addresses, amounts or provider text), so a failed snapshot can be
// explained from the worker log.
export function snapshotDiag(n, t) {
  const d = t?.data ?? {};
  return [
    `native=${n?.status ?? 'none'}/${n?.reason ?? '-'}`,
    `tokens=${t?.status ?? 'none'}/${t?.reason ?? '-'}`,
    `reported=${d.holdingsReported ?? '-'}`,
    `returned=${Array.isArray(d.items) ? d.items.length : '-'}`,
    `malformed=${d.malformedRows ?? '-'}`,
    `duplicates=${d.duplicateRows ?? '-'}`,
    `freshness=${d.freshness ?? '-'}`,
  ].join(';');
}

// True only when the native read found no native row and the token read is complete, timestamped
// and reports zero holdings: the wallet holds nothing on this network as far as the provider knows.
export function holdsNothing(n, t) {
  const d = t?.data;
  return n?.status === 'unavailable' && n.reason === 'missing_data'
    && t?.status === 'available' && !!d && d.holdingsReported === 0
    && Array.isArray(d.items) && d.items.length === 0
    && d.malformedRows === 0 && d.duplicateRows === 0 && d.freshness === 'provider_timestamp';
}

export function createSnapshotter({ prisma, retrieval, queue, now = () => new Date(), options = {}, log = null }) {
  const o = { ...SNAPSHOT_DEFAULTS, ...options };

  async function schedule() {
    const today = dayOf(now());
    let cursor = null;
    let enqueued = 0;
    let skipped = 0;
    for (;;) {
      const rows = await prisma.walletNetwork.findMany({
        where: {
          monitoringSelected: true,
          wallet: { removedAt: null },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: { id: true, snapshots: { where: { snapshotDate: new Date(`${today}T00:00:00Z`) }, select: { id: true } } },
        orderBy: { id: 'asc' },
        take: o.batch,
      });
      if (!rows.length) break;
      for (const r of rows) {
        if (r.snapshots.length) { skipped += 1; continue; }
        const availableAt = new Date(now().getTime() + enqueued * o.spreadMs);
        await queue.enqueue('portfolio.snapshot', { walletNetworkId: r.id, date: today }, { dedupKey: `portfolio.snapshot:${r.id}:${today}`, availableAt });
        enqueued += 1;
      }
      cursor = rows[rows.length - 1].id;
    }
    return { enqueued, skipped };
  }

  // Returns { stored, reason }. Throws on a provider failure so the queue retries it.
  async function snapshot({ walletNetworkId }) {
    const wn = await prisma.walletNetwork.findUnique({ where: { id: walletNetworkId }, include: { network: true, wallet: true } });
    if (!wn || wn.wallet.removedAt || !wn.monitoringSelected) return { stored: false, reason: 'not_selected' };
    const takenAt = now();
    const date = new Date(`${dayOf(takenAt)}T00:00:00Z`);
    if (await prisma.balanceSnapshot.findUnique({ where: { walletNetworkId_snapshotDate: { walletNetworkId, snapshotDate: date } }, select: { id: true } })) return { stored: false, reason: 'exists' };

    const target = targetOf(wn);
    const [native, tokens] = await Promise.all([retrieval.retrieve([target], 'native_balance'), retrieval.retrieve([target], 'token_balances')]);
    const n = native.networks[0];
    const t = tokens.networks[0];
    const verdict = snapshotVerdict(n, t);
    if (!verdict.ok && holdsNothing(n, t)) {
      // The provider answered, with a timestamp, that this wallet holds no tokens on this network and
      // has no native balance row. There is nothing to store. No zero snapshot is written, because a
      // missing native row is not proof of a zero balance, and retrying would only get the same answer.
      log?.info?.({ snapshotDiag: snapshotDiag(n, t) }, 'balance snapshot skipped: no holdings');
      return { stored: false, reason: 'no_holdings' };
    }
    if (!verdict.ok) {
      log?.warn?.({ reason: verdict.reason, snapshotDiag: snapshotDiag(n, t) }, 'balance snapshot not stored');
      if (PERMANENT.has(verdict.reason)) throw new PermanentJobError(`snapshot not possible: ${verdict.reason}`);
      throw new Error(`snapshot read incomplete: ${verdict.reason}`);
    }
    const partial = verdict.completeness === 'partial';
    const items = partial ? partialSnapshotItems(n.data, t.data) : snapshotItems(n.data, t.data);
    const discovered = partial ? verdict.discovered : items.length;
    const floor = partial ? captureFloor(items) : null;
    const priced = items.filter((i) => i.valueUsd !== null);
    const value = priced.length ? priced.reduce((s, i) => s + Number(i.valueUsd), 0) : null;
    const times = [n.data?.dataTimestamp, t.data?.dataTimestamp].filter(Boolean).sort();
    try {
      await prisma.$transaction(async (tx) => {
        const snap = await tx.balanceSnapshot.create({
          data: { walletNetworkId, snapshotDate: date, takenAt, providerDataAt: times[0] ? new Date(times[0]) : null, assetCount: items.length, pricedCount: priced.length, valueUsd: value === null ? null : value.toFixed(6), completeness: partial ? 'partial' : 'complete', holdingsDiscovered: discovered, holdingsCaptured: items.length, captureFloorUsd: floor === null ? null : floor.toFixed(6) },
        });
        if (items.length) await tx.balanceSnapshotItem.createMany({ data: items.map((i) => ({ ...i, snapshotId: snap.id })) });
      });
    } catch (err) {
      // A parallel job won the day. The unique key makes the second one a no-op.
      if (err?.code === 'P2002') return { stored: false, reason: 'exists' };
      throw err;
    }
    return { stored: true, reason: null, assets: items.length, completeness: partial ? 'partial' : 'complete' };
  }

  return { schedule, snapshot };
}

export function registerSnapshotJobs(registry, { snapshotter, queue, now = () => new Date() }) {
  registry.register('portfolio.snapshot.schedule', {
    maxAttempts: 3,
    backoff: exponentialBackoff({ baseMs: 5000, maxMs: 60000 }),
    async handler() {
      try {
        await snapshotter.schedule();
      } finally {
        await enqueueSnapshotSchedule(queue, new Date(now().getTime() + DAY_MS));
      }
    },
  });
  registry.register('portfolio.snapshot', {
    maxAttempts: SNAPSHOT_DEFAULTS.maxAttempts,
    backoff: exponentialBackoff({ baseMs: 60000, maxMs: 900000 }),
    validatePayload(p) {
      if (!UUID_RE.test(p?.walletNetworkId ?? '')) throw new PermanentJobError('walletNetworkId is required');
    },
    async handler(payload) {
      if (!UUID_RE.test(payload?.walletNetworkId ?? '')) throw new PermanentJobError('walletNetworkId is required');
      await snapshotter.snapshot({ walletNetworkId: payload.walletNetworkId });
    },
  });
}
