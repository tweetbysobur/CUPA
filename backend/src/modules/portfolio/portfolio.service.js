import { AuthenticationRequiredError, NotFoundError } from '../../utils/errors.js';
import { buildPortfolio, CHANGES_NOTE } from './portfolio.js';
import { createHistoryService } from './history.service.js';
import { logoRequests } from './logos.js';

// Reads the signed-in user's own wallets and their selected networks, asks the providers for balances
// (nothing is stored), and hands the results to the pure calculation. Another user's wallet is a 404.
// logos is optional (createLogoLookup). With it, every asset carries logoUrl: an https CoinGecko image or null.
export function createPortfolioService({ prisma, retrieval, maxWallets = 25, now = () => new Date(), historyService = null, logos = null }) {
  const history = historyService ?? createHistoryService({ prisma, now, maxWallets });
  return {
    async portfolio(auth, { walletId = null } = {}) {
      if (!auth?.userId) throw new AuthenticationRequiredError();
      const userId = auth.userId;
      const wallets = await prisma.wallet.findMany({
        where: { userId, removedAt: null, ...(walletId ? { id: walletId } : {}) },
        include: { walletNetworks: { include: { network: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: maxWallets + 1,
      });
      if (walletId && wallets.length === 0) throw new NotFoundError('Wallet not found.');
      const truncated = wallets.length > maxWallets;
      const page = wallets.slice(0, maxWallets);
      const out = await Promise.all(page.map(async (w) => {
        const selected = w.walletNetworks.filter((wn) => wn.monitoringSelected);
        const targets = selected.map((wn) => ({
          network: { id: wn.network.id, ecosystem: wn.network.ecosystem, chainId: wn.network.chainId === null ? null : Number(wn.network.chainId) },
          address: w.address,
        }));
        const [native, tokens] = await Promise.all([retrieval.retrieve(targets, 'native_balance'), retrieval.retrieve(targets, 'token_balances')]);
        return {
          id: w.id,
          label: w.label,
          address: w.address,
          ecosystem: w.ecosystem,
          accessType: w.accessType,
          results: selected.map((wn, i) => ({ networkId: wn.networkId, native: native.networks[i], tokens: tokens.networks[i] })),
        };
      }));
      const result = buildPortfolio(out, { now });
      // Seven day change from stored snapshots, with its coverage. No snapshots: not available, never zero.
      // Logos are looked up at the same time, so they add no wait of their own.
      const [h, found] = await Promise.all([history.history(auth, { days: 7, walletId }), logos ? logos.lookup(logoRequests(out)) : null]);
      if (found) result.assets = result.assets.map((a) => ({ ...a, logoUrl: found.get(a.key) ?? null }));
      const changes = h.changes.status === 'available'
        ? { available: true, days: 7, basis: h.changes.basis, totals: h.changes.totals, partial: h.changes.partial, counts: h.changes.counts, networks: h.changes.networks, note: null }
        : { available: false, days: 7, reason: h.changes.reason, totals: null, networks: h.changes.networks, note: CHANGES_NOTE };
      return {
        ...result,
        changes,
        wallets: out.map((w) => ({ id: w.id, label: w.label, address: w.address, ecosystem: w.ecosystem, accessType: w.accessType })),
        truncated,
      };
    },
  };
}
