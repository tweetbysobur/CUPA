// Reads stored balance snapshots for the signed-in user's own wallets and turns them into changes.
// No provider is called. Another user's wallet is a 404.
import { AuthenticationRequiredError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { buildChanges, coverageFor, HISTORY_DAYS, RETENTION_DAYS, selectPair } from './history.js';

const dec = (d) => (d === null || d === undefined ? null : d.toFixed());

export function parseHistoryQuery(q) {
  const extra = Object.keys(q ?? {}).filter((k) => !['days', 'walletId'].includes(k));
  if (extra.length) throw new ValidationError('The request contains unsupported parameters.', extra.map((field) => ({ field, code: 'UNSUPPORTED_FIELD' })));
  const days = q.days === undefined ? 7 : Number(q.days);
  if (!HISTORY_DAYS.includes(days)) throw new ValidationError(`days must be one of ${HISTORY_DAYS.join(', ')}.`, [{ field: 'days', code: 'INVALID' }]);
  return { days, walletId: q.walletId === undefined ? null : String(q.walletId) };
}

export function createHistoryService({ prisma, now = () => new Date(), maxWallets = 25 }) {
  return {
    async history(auth, { days = 7, walletId = null } = {}) {
      if (!auth?.userId) throw new AuthenticationRequiredError();
      const wallets = await prisma.wallet.findMany({
        where: { userId: auth.userId, removedAt: null, ...(walletId ? { id: walletId } : {}) },
        include: { walletNetworks: { where: { monitoringSelected: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: maxWallets,
      });
      if (walletId && wallets.length === 0) throw new NotFoundError('Wallet not found.');
      const nets = wallets.flatMap((w) => w.walletNetworks.map((wn) => ({ walletId: w.id, networkId: wn.networkId, walletNetworkId: wn.id })));
      const since = new Date(now().getTime() - (RETENTION_DAYS + 2) * 86400000);
      const headers = nets.length
        ? await prisma.balanceSnapshot.findMany({ where: { walletNetworkId: { in: nets.map((n) => n.walletNetworkId) }, takenAt: { gte: since } }, orderBy: { snapshotDate: 'asc' } })
        : [];
      const by = new Map();
      for (const h of headers) by.set(h.walletNetworkId, [...(by.get(h.walletNetworkId) ?? []), h]);
      const withPairs = nets.map((n) => {
        const snaps = by.get(n.walletNetworkId) ?? [];
        return { ...n, snaps, pair: selectPair(snaps, days) };
      });
      // Items are loaded only for the two snapshots that are compared.
      const ids = withPairs.flatMap((n) => (n.pair ? [n.pair.start.id, n.pair.end.id] : []));
      const items = ids.length ? await prisma.balanceSnapshotItem.findMany({ where: { snapshotId: { in: ids } } }) : [];
      const itemsOf = new Map();
      for (const i of items) {
        itemsOf.set(i.snapshotId, [...(itemsOf.get(i.snapshotId) ?? []), { assetKey: i.assetKey, contract: i.contract, symbol: i.symbol, name: i.name, decimals: i.decimals, rawAmount: dec(i.rawAmount), priceUsd: dec(i.priceUsd), valueUsd: dec(i.valueUsd) }]);
      }
      const load = (s) => ({ ...s, valueUsd: dec(s.valueUsd), captureFloorUsd: dec(s.captureFloorUsd), items: itemsOf.get(s.id) ?? [] });
      const networks = withPairs.map((n) => ({ ...n, pair: n.pair ? { start: load(n.pair.start), end: load(n.pair.end), spanDays: n.pair.spanDays } : null }));
      const changes = buildChanges(networks, { days, now: now() });
      return {
        asOf: now().toISOString(),
        days,
        schedule: 'One snapshot per wallet network per day (UTC). Stored when both balance reads are complete, or as PARTIAL (the top 500 token holdings by USD value) when the wallet has more holdings than one read covers.',
        retentionDays: RETENTION_DAYS,
        changes,
        coverage: networks.map((n) => ({ walletId: n.walletId, networkId: n.networkId, ...coverageFor(n.snaps, { now: now() }) })),
      };
    },
  };
}
