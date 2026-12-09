import { AuthenticationRequiredError, NotFoundError } from '../../utils/errors.js';
import { buildPortfolio } from './portfolio.js';

// Reads the signed-in user's own wallets and their selected networks, asks the providers for balances
// (nothing is stored), and hands the results to the pure calculation. Another user's wallet is a 404.
export function createPortfolioService({ prisma, retrieval, maxWallets = 25, now = () => new Date() }) {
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
      return {
        ...result,
        wallets: out.map((w) => ({ id: w.id, label: w.label, address: w.address, ecosystem: w.ecosystem, accessType: w.accessType })),
        truncated,
      };
    },
  };
}
