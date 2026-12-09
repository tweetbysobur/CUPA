// Provider registry: which adapter serves which capability on which network.
//
// Adapter contract (API_INTEGRATION.md 5.2 to 5.4):
//   {
//     id: 'provider-slug',
//     coverage: { [networkId]: ['native_balance', 'token_balances', 'activity', 'dex_trades'] },
//     async nativeBalance({ network, address, signal }) -> { rawAmount: '123', decimals, symbol, blockRef, dataTimestamp }
//     async tokenBalances({ network, address, signal })  -> { items: [{ contract, rawAmount, decimals, symbol }], complete: boolean, blockRef }
//     async activity({ network, address, cursor, window, signal }) -> { items: [...], nextCursor, complete: boolean, window }
//     async dexTrades({ network, address, cursor, window, signal }) -> { items: [...], nextCursor, complete: boolean, window }
//     async nativeTransfers({ network, address, cursor, window, signal }) -> { items: [...], nextCursor, complete: boolean, window }
//     async tokenSecurity({ network, address, signal })    -> { signals: [{ name, value: true|false|null, raw }], complete }
//     async addressSecurity({ network, address, signal })  -> { signals: [...], dataSources, complete }
//     async approvals({ network, address, signal })        -> { items: [...], complete }
//   }
// Security signals are provider evidence. Adapters report them raw; they never
// score, decide findings or read a missing signal as safe.
// Adapters run on the server only and receive credentials from their own
// configuration, never from requests. They must check the returned chain or
// cluster matches `network` and throw ProviderError on any failure.
//
// Registered adapters: CoinGecko (coingecko.js) when COINGECKO_API_KEY is set,
// Alchemy (alchemy.js) when ALCHEMY_API_KEY is set, GoPlus (goplus.js) always
// (public API, no key). For a capability no adapter covers, the result is an
// unavailable check with reason `unsupported_capability`.
export const CAPABILITIES = [
  'native_balance', 'token_balances', 'activity', 'dex_trades', 'native_transfers', 'token_security', 'address_security', 'approvals', 'allowance', 'tx_receipt',
  'token_accounts', 'solana_tx', 'lookup_tables', 'latest_blockhash', 'evm_contract', 'mint_info', 'simulation', 'token_market',
];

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
