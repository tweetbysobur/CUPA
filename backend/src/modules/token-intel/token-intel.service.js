import { AddressError, normaliseAddress } from '../wallets/address.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { buildTokenLookup } from './token-intel.js';

// One lookup is three provider reads: GoPlus security data, one on-chain read and CoinGecko market data.
// Market data is cached by the adapter for a minute. Nothing is stored here.
export function createTokenIntelService({ prisma, retrieval, now = () => new Date() }) {
  return {
    async lookup(auth, networkId, tokenAddress) {
      const network = await prisma.network.findUnique({ where: { id: networkId } });
      if (!network) throw new NotFoundError('Network not found.');
      let normalised;
      try {
        normalised = normaliseAddress(network.ecosystem, tokenAddress);
      } catch (err) {
        if (err instanceof AddressError) throw new ValidationError(err.message, [{ field: 'address', code: err.code }]);
        throw err;
      }
      const net = { id: network.id, ecosystem: network.ecosystem, chainId: network.chainId === null ? null : Number(network.chainId) };
      const target = { network: net, address: normalised.address };
      const chainCapability = network.ecosystem === 'solana' ? 'mint_info' : 'evm_contract';
      const [security, chain, market] = await Promise.all([retrieval.retrieve([target], 'token_security'), retrieval.retrieve([target], chainCapability), retrieval.retrieve([target], 'token_market')]);
      return buildTokenLookup({
        network: { ...net, name: network.name },
        address: normalised.display,
        security: security.networks[0],
        chain: chain.networks[0],
        market: market.networks[0],
        now,
      });
    },
  };
}
