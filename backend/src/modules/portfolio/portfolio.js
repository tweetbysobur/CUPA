// Portfolio Intelligence (PRD 7.2), pure calculations. Nothing here calls a provider or a database.
//
// Rules:
//   * Value is informational, never a security verdict.
//   * A total only counts assets that have a provider price and value. Assets without one are listed
//     as unpriced and counted apart. An unavailable network is listed as unavailable. Neither is zero.
//   * Shares and concentration are computed over valued assets only, and say so.
//   * This module stores nothing. Balance history comes from stored daily snapshots (history.js).

export const CONCENTRATION_THRESHOLDS = {
  // Provisional, in the same spirit as D-23. They only choose the wording of an insight.
  dominantAssetShare: 0.5,
  topThreeShare: 0.8,
  dominantNetworkShare: 0.8,
};
export const CHANGES_NOTE = 'Balance changes need at least two daily snapshots of the same wallet network. CUPA takes one snapshot a day from the day a network is first monitored. Until then no change is shown. It is not zero.';

const usd = (s) => {
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

// Raw integer amount to a decimal string, without floating point. null when decimals are unknown.
export function formatAmount(rawAmount, decimals) {
  if (typeof rawAmount !== 'string' || !/^\d+$/.test(rawAmount) || !Number.isInteger(decimals) || decimals < 0) return null;
  if (decimals === 0) return rawAmount;
  const p = rawAmount.padStart(decimals + 1, '0');
  const whole = p.slice(0, -decimals);
  const frac = p.slice(-decimals).replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole;
}

const round = (n, dp) => Number(n.toFixed(dp));

function holdingFrom(item, { wallet, network, native, freshness }) {
  const v = item.valuation ?? {};
  const price = v.status === 'available' ? usd(v.priceUsd) : null;
  const value = v.status === 'available' ? usd(v.valueUsd) : null;
  const valued = price !== null && value !== null;
  const decimals = item.decimalsKnown === false ? null : (item.decimals ?? null);
  const issues = [];
  if (!valued) issues.push('no_price');
  if (decimals === null) issues.push('unknown_decimals');
  if (valued && freshness !== 'provider_timestamp') issues.push('unknown_freshness');
  return {
    walletId: wallet.id,
    networkId: network,
    native,
    contract: native ? null : (item.contract ?? item.providerTokenAddress ?? null),
    symbol: item.symbol ?? null,
    name: item.name ?? null,
    rawAmount: item.rawAmount,
    decimals,
    amount: formatAmount(item.rawAmount, decimals),
    priceUsd: valued ? price : null,
    valueUsd: valued ? value : null,
    valued,
    issues,
  };
}

/**
 * wallets: [{ id, label, address, ecosystem, results: [{ networkId, native, tokens }] }]
 *   native / tokens: one retrieval entry { status, reason, providerId, retrievedAt, data } or null
 */
export const MAX_ASSETS = 250;

export function buildPortfolio(wallets, { now = () => new Date(), maxAssets = MAX_ASSETS } = {}) {
  const holdings = [];
  const networkIssues = [];
  const networkStatus = []; // per wallet and network
  let oldest = null;

  for (const w of wallets) {
    for (const r of w.results) {
      const parts = [['native', r.native], ['tokens', r.tokens]];
      const states = parts.map(([, e]) => e?.status ?? 'unavailable');
      for (const [kind, e] of parts) {
        if (!e || e.status === 'unavailable') {
          networkIssues.push({ walletId: w.id, networkId: r.networkId, part: kind, status: 'unavailable', reason: e?.reason ?? 'unsupported_capability' });
        } else if (e.status === 'partial') {
          networkIssues.push({ walletId: w.id, networkId: r.networkId, part: kind, status: 'partial', reason: e.reason ?? 'missing_data' });
        }
        if (e?.retrievedAt && (!oldest || e.retrievedAt < oldest)) oldest = e.retrievedAt;
      }
      const status = states.every((s) => s === 'available') ? 'complete' : states.every((s) => s === 'unavailable') ? 'unavailable' : 'partial';
      networkStatus.push({ walletId: w.id, networkId: r.networkId, status });
      if (r.native?.data) holdings.push(holdingFrom({ ...r.native.data, contract: null }, { wallet: w, network: r.networkId, native: true, freshness: r.native.data.freshness }));
      for (const item of r.tokens?.data?.items ?? []) {
        holdings.push(holdingFrom(item, { wallet: w, network: r.networkId, native: item.isNative === true, freshness: r.tokens.data.freshness }));
      }
    }
  }

  // Zero balances are not holdings.
  const live = holdings.filter((h) => h.rawAmount !== '0');

  // One line per asset per network, across wallets.
  const byKey = new Map();
  for (const h of live) {
    const key = `${h.networkId}:${h.native ? 'native' : String(h.contract).toLowerCase()}`;
    const a = byKey.get(key) ?? { key, networkId: h.networkId, native: h.native, contract: h.contract, symbol: h.symbol, name: h.name, wallets: [], valueUsd: 0, valued: true, rawTotal: 0n, decimals: h.decimals, issues: new Set() };
    a.wallets.push(h.walletId);
    a.rawTotal += BigInt(h.rawAmount);
    if (h.valued) a.valueUsd += h.valueUsd;
    else a.valued = false;
    if (a.decimals !== h.decimals) a.decimals = null;
    for (const i of h.issues) a.issues.add(i);
    byKey.set(key, a);
  }
  const assets = [...byKey.values()].map((a) => ({
    key: a.key,
    networkId: a.networkId,
    native: a.native,
    contract: a.contract,
    symbol: a.symbol,
    name: a.name,
    walletIds: [...new Set(a.wallets)],
    amount: formatAmount(a.rawTotal.toString(), a.decimals),
    valueUsd: a.valued ? round(a.valueUsd, 2) : null,
    valued: a.valued,
    issues: [...a.issues],
    _v: a.valued ? a.valueUsd : 0,
  }));

  const valuedAssets = assets.filter((a) => a.valued);
  const total = valuedAssets.reduce((s, a) => s + a._v, 0);
  for (const a of assets) a.share = a.valued && total > 0 ? round(a._v / total, 4) : null;
  assets.sort((a, b) => (b._v - a._v) || String(a.symbol).localeCompare(String(b.symbol)));
  for (const a of assets) delete a._v;

  const sum = (rows) => {
    const m = new Map();
    for (const h of live.filter((x) => x.valued)) {
      const k = rows(h);
      m.set(k, (m.get(k) ?? 0) + h.valueUsd);
    }
    return [...m.entries()].map(([id, v]) => ({ id, valueUsd: round(v, 2), share: total > 0 ? round(v / total, 4) : null })).sort((a, b) => b.valueUsd - a.valueUsd);
  };
  const byNetwork = sum((h) => h.networkId).map(({ id, ...r }) => ({ networkId: id, ...r }));
  const byWallet = sum((h) => h.walletId).map(({ id, ...r }) => ({ walletId: id, ...r }));

  const unpriced = assets.filter((a) => !a.valued);
  const unavailable = networkStatus.filter((n) => n.status === 'unavailable').length;
  const partial = networkStatus.filter((n) => n.status === 'partial').length;
  const basis = unavailable === 0 && partial === 0 && unpriced.length === 0 ? 'complete' : 'partial';

  return {
    asOf: now().toISOString(),
    oldestDataAt: oldest,
    basis,
    totals: {
      valuedUsd: round(total, 2),
      valuedAssets: valuedAssets.length,
      unpricedAssets: unpriced.length,
      wallets: wallets.length,
      networks: networkStatus.length,
      networksComplete: networkStatus.filter((n) => n.status === 'complete').length,
      networksPartial: partial,
      networksUnavailable: unavailable,
    },
    // Largest first. The totals above are over every asset, the list is cut to the largest.
    assets: assets.slice(0, maxAssets),
    assetsTotal: assets.length,
    assetsOmitted: Math.max(0, assets.length - maxAssets),
    byNetwork,
    byWallet,
    networkStatus,
    issues: networkIssues,
    concentration: concentration(assets, byNetwork, total, basis),
    changes: { available: false, note: CHANGES_NOTE },
  };
}

export function concentration(assets, byNetwork, total, basis) {
  const valued = assets.filter((a) => a.valued && a.valueUsd > 0);
  const base = { basis, over: 'valued_assets_only', insights: [] };
  if (valued.length === 0 || !(total > 0)) return { ...base, status: 'unavailable', reason: 'no_valued_assets' };
  const shares = valued.map((a) => a.valueUsd / total);
  const sorted = [...shares].sort((x, y) => y - x);
  const hhi = shares.reduce((s, x) => s + x * x, 0);
  const t = CONCENTRATION_THRESHOLDS;
  const top = valued[0];
  const label = (a) => `${a.symbol ?? 'An unnamed token'} on ${a.networkId}`;
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  const insights = [];
  if (sorted[0] >= t.dominantAssetShare) insights.push({ code: 'dominant_asset', text: `${label(top)} is ${pct(sorted[0])} of the valued portfolio.`, assetKey: top.key });
  const top3 = sorted.slice(0, 3).reduce((s, x) => s + x, 0);
  if (valued.length > 3 && top3 >= t.topThreeShare) insights.push({ code: 'top_three', text: `The top three assets are ${pct(top3)} of the valued portfolio.` });
  const topNet = byNetwork[0];
  if (topNet && byNetwork.length > 1 && topNet.share >= t.dominantNetworkShare) insights.push({ code: 'dominant_network', text: `${pct(topNet.share)} of the valued portfolio is on ${topNet.networkId}.`, networkId: topNet.networkId });
  return {
    ...base,
    status: 'available',
    valuedAssets: valued.length,
    topAssetShare: round(sorted[0], 4),
    topThreeShare: round(top3, 4),
    herfindahl: round(hhi, 4),
    effectiveAssets: round(1 / hhi, 2),
    topNetworkShare: topNet ? topNet.share : null,
    thresholds: t,
    insights,
  };
}
