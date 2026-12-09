import { ProviderError, unavailableReason } from './provider-error.js';

// Runs one capability across a wallet's networks and reports each network
// separately. A failure, timeout or missing provider is an unavailable result
// with a reason, never an empty or zero result (PRD 7.1, AGENTS.md 9).
const METHOD = {
  native_balance: 'nativeBalance',
  token_balances: 'tokenBalances',
  activity: 'activity',
  dex_trades: 'dexTrades',
  native_transfers: 'nativeTransfers',
  token_security: 'tokenSecurity',
  address_security: 'addressSecurity',
  approvals: 'approvals',
  allowance: 'allowances',
  tx_receipt: 'txReceipt',
  token_accounts: 'tokenAccounts',
  solana_tx: 'solanaTx',
  lookup_tables: 'lookupTables',
  latest_blockhash: 'latestBlockhash',
  evm_contract: 'evmContract',
  mint_info: 'mintInfo',
  simulation: 'simulation',
  token_market: 'tokenMarket',
};
const HISTORY = new Set(['activity', 'dex_trades', 'native_transfers']);

export function createWalletDataRetrieval({ registry, timeoutMs = 10000, now = () => new Date() }) {
  async function one({ network, address }, capability, params) {
    const adapter = registry.adapterFor(network.id, capability);
    if (!adapter) {
      return { networkId: network.id, status: 'unavailable', reason: 'unsupported_capability', providerId: null, retrievedAt: null, data: null };
    }
    const controller = new AbortController();
    let timer;
    try {
      const data = await Promise.race([
        adapter[METHOD[capability]]({ network, address, signal: controller.signal, ...params }),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new ProviderError('timeout', 'Provider did not answer in time.'));
          }, timeoutMs);
        }),
      ]);
      const complete = data?.complete !== false;
      return {
        networkId: network.id,
        status: complete ? 'available' : 'partial',
        reason: complete ? null : HISTORY.has(capability) ? 'incomplete_indexing' : 'missing_data',
        providerId: adapter.id,
        retrievedAt: now().toISOString(),
        data,
      };
    } catch (err) {
      return {
        networkId: network.id,
        status: 'unavailable',
        reason: unavailableReason(err, { historyOperation: HISTORY.has(capability) }),
        providerId: adapter.id,
        retrievedAt: null,
        data: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    // targets: [{ network: { id, ecosystem, chainId }, address }]
    async retrieve(targets, capability, params = {}) {
      const results = await Promise.all(targets.map((t) => one(t, capability, params)));
      const ok = results.filter((r) => r.status === 'available').length;
      const overall = results.length === 0 ? 'unavailable' : ok === results.length ? 'complete' : results.some((r) => r.status !== 'unavailable') ? 'partial' : 'unavailable';
      return { capability, overall, networks: results };
    },
  };
}
