// Token market data as shown on the token page. Plain functions, no React.
// A missing value is a dash. It is never zero.
export function formatPrice(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  // Six significant digits under $1000, so a stablecoin at 0.999915 does not read as exactly $1.00.
  if (n >= 1000) return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumSignificantDigits: 6 });
}

export function formatCap(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

export const MARKET_REASON = {
  missing_data: "CoinGecko has no market data for this token.",
  unsupported_network: "CoinGecko market data does not cover this network.",
  unsupported_capability: "No market data provider is configured on this CUPA instance.",
  rate_limited: "CoinGecko is rate limiting requests. Try again in a minute.",
  provider_timeout: "CoinGecko did not answer in time.",
  provider_error: "CoinGecko could not be reached.",
  invalid_response: "CoinGecko returned data CUPA could not read.",
};

export const marketReason = (reason) => MARKET_REASON[reason] ?? "Market data could not be retrieved.";

export const BASIS_NOTE = {
  coin_total: "Market cap is for the whole CoinGecko coin. A token on several chains shows the same figure on each.",
  dex_estimate: "Market cap is estimated from DEX data.",
};

// Which timestamp to show, and how to word it. The provider's time wins. Otherwise only CUPA's read time.
export function marketTimes(m) {
  if (m.providerUpdatedAt) return { label: "Updated by CoinGecko", at: m.providerUpdatedAt };
  return { label: "Read by CUPA", at: m.retrievedAt };
}

export function marketSourceNote(m) {
  return m.priceSource === "coingecko_onchain" ? "Price is derived from DEX pools. CoinGecko gives no update time for it." : "Price is the CoinGecko coin price.";
}
