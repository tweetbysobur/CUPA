// Display rules for Portfolio Intelligence. Plain functions, so they can be tested with node --test.

export const ISSUE_TEXT = {
  no_price: "No price from the provider, so it is not in the total",
  unknown_decimals: "Decimals unknown, so the amount is not shown",
  unknown_freshness: "The provider gave no timestamp for this balance",
};

export const issueText = (code) => ISSUE_TEXT[code] ?? code;

export function formatShare(share) {
  if (typeof share !== "number" || !Number.isFinite(share)) return "n/a";
  const pct = share * 100;
  return `${pct.toFixed(pct > 0 && pct < 0.1 ? 2 : 1)}%`;
}

// What the total covers, in one sentence. Never reads a partial total as the whole portfolio.
export function basisText(p) {
  const t = p.totals;
  const notes = [];
  if (t.unpricedAssets) notes.push(`${t.unpricedAssets} asset${t.unpricedAssets === 1 ? " has" : "s have"} no price`);
  if (t.networksUnavailable) notes.push(`${t.networksUnavailable} network${t.networksUnavailable === 1 ? " was" : "s were"} unavailable`);
  if (t.networksPartial) notes.push(`${t.networksPartial} network${t.networksPartial === 1 ? " was" : "s were"} partly read`);
  if (p.truncated) notes.push("only the newest wallets are included");
  if (!notes.length) return "Every selected network answered and every asset has a price.";
  return `This total covers only valued assets. ${notes.join(", ")}.`;
}

export function networkStatusTone(status) {
  return { complete: "success", partial: "warning", unavailable: "unavailable" }[status] ?? "unavailable";
}

// Link from a portfolio asset to its token investigation. Native coins have no contract to look up.
export function investigateHref(asset) {
  if (asset.native || !asset.contract) return null;
  return `/tokens?network=${encodeURIComponent(asset.networkId)}&address=${encodeURIComponent(asset.contract)}`;
}
