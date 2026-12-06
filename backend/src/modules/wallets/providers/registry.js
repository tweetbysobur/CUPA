// Provider registry: which adapter serves which capability on which network.
//
// Adapter contract (API_INTEGRATION.md 5.2 to 5.4):
//   {
//     id: 'provider-slug',
//     coverage: { [networkId]: ['native_balance', 'token_balances', 'activity'] },
//     async nativeBalance({ network, address, signal }) -> { rawAmount: '123', decimals, symbol, blockRef, dataTimestamp }
//     async tokenBalances({ network, address, signal })  -> { items: [{ contract, rawAmount, decimals, symbol }], complete: boolean, blockRef }
//     async activity({ network, address, cursor, signal }) -> { items: [...], nextCursor, complete: boolean, blockRef }
//   }
// Adapters run on the server only and receive credentials from their own
// configuration, never from requests. They must check the returned chain or
// cluster matches `network` and throw ProviderError on any failure.
//
// No adapter is registered in production: RPC and indexing providers are not
// selected (D-2) and coverage is unverified, so every capability is an
// unavailable check with reason `unsupported_capability`.
export const CAPABILITIES = ['native_balance', 'token_balances', 'activity'];

export function createProviderRegistry(adapters = []) {
  for (const a of adapters) {
    if (!a?.id || typeof a.coverage !== 'object') throw new Error('provider adapter needs id and coverage');
  }
  return {
    adapterFor(networkId, capability) {
      return adapters.find((a) => a.coverage[networkId]?.includes(capability)) ?? null;
    },
  };
}
