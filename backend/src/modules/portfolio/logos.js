// Token logos for portfolio assets. Cosmetic only: a missing or failed logo never
// changes a value, a status or a finding, and the client draws a lettered chip instead.
// The lookup has a short time budget so logos can never slow the portfolio down.
export const LOGO_TIMEOUT_MS = 2500;

export const assetKeyFor = (networkId, native, contract) => `${networkId}:${native ? 'native' : String(contract).toLowerCase()}`;

// The adapter that can look logos up, if any is configured.
export function createLogoLookup(adapters = [], { timeoutMs = LOGO_TIMEOUT_MS } = {}) {
  const adapter = adapters.find((a) => typeof a?.tokenLogos === 'function') ?? null;
  return {
    // tokens: [{ networkId, native, contract, coinId }] -> Map(key -> url or null). Never throws.
    async lookup(tokens) {
      if (!adapter || tokens.length === 0) return new Map();
      const controller = new AbortController();
      let timer;
      try {
        return await Promise.race([
          adapter.tokenLogos({ tokens, signal: controller.signal }),
          new Promise((resolve) => {
            timer = setTimeout(() => {
              controller.abort();
              resolve(new Map());
            }, timeoutMs);
          }),
        ]);
      } catch {
        return new Map();
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

// Logo requests from the raw retrieval results, one per asset key, with CoinGecko's coin id when known.
export function logoRequests(wallets) {
  const byKey = new Map();
  for (const w of wallets) {
    for (const r of w.results ?? []) {
      if (r.native?.data && r.native.data.rawAmount !== '0') {
        const key = assetKeyFor(r.networkId, true, null);
        if (!byKey.has(key)) byKey.set(key, { networkId: r.networkId, native: true, contract: null, coinId: null });
      }
      for (const item of r.tokens?.data?.items ?? []) {
        if (item.rawAmount === '0') continue;
        const native = item.isNative === true;
        const contract = native ? null : (item.contract ?? item.providerTokenAddress ?? null);
        if (!native && !contract) continue;
        const key = assetKeyFor(r.networkId, native, contract);
        const prev = byKey.get(key);
        if (!prev) byKey.set(key, { networkId: r.networkId, native, contract, coinId: native ? null : (item.coingeckoCoinId ?? null) });
        else if (!prev.coinId && !native && item.coingeckoCoinId) prev.coinId = item.coingeckoCoinId;
      }
    }
  }
  return [...byKey.values()];
}
