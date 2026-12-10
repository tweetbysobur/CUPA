// Display rules for the Overview page. Plain functions with no imports, so they can be tested with node --test.
// Every figure comes from the CUPA API. Nothing here creates, rounds up or fills in data.

export const SEVERITY_ORDER = ["critical", "high", "medium", "low"];
export const SEVERITY_TONE = { critical: "danger", high: "danger", medium: "warning", low: "info", informational: "unavailable" };

export const APPROVAL_CHECK = "approval_spender_risk";

export function openCount(counts) {
  if (!counts) return null;
  return SEVERITY_ORDER.reduce((s, k) => s + (Number(counts[k]) || 0), 0);
}

// Open findings that come from the approval spender check.
export const approvalFindings = (items) => (items ?? []).filter((f) => f.checkId === APPROVAL_CHECK);

// Newest first by when the finding was last seen.
export function recentFindings(items, limit = 5) {
  return [...(items ?? [])].sort((a, b) => String(b.lastSeenAt ?? "").localeCompare(String(a.lastSeenAt ?? ""))).slice(0, limit);
}

// Monitoring across wallets. `rows` is [{ wallet, networks: [{ networkId, status }] | null }].
// A wallet whose status could not be read counts as unknown, never as active.
export function monitoringSummary(rows) {
  const s = { networks: 0, active: 0, attention: 0, off: 0, unknown: 0 };
  for (const r of rows ?? []) {
    if (!r.networks) {
      s.unknown += 1;
      continue;
    }
    for (const n of r.networks) {
      s.networks += 1;
      if (n.status === "active") s.active += 1;
      else if (n.status === "delayed" || n.status === "degraded" || n.status === "unavailable") s.attention += 1;
      else if (n.status === "off" || n.status === "paused" || n.status === "unsupported") s.off += 1;
      else s.unknown += 1;
    }
  }
  return s;
}

// Coverage per network across wallets: complete only when every wallet's read of it was complete.
export function networkCoverage(networkStatus, byNetwork) {
  const m = new Map();
  for (const n of networkStatus ?? []) {
    const c = m.get(n.networkId) ?? { networkId: n.networkId, wallets: 0, complete: 0, partial: 0, unavailable: 0 };
    c.wallets += 1;
    if (n.status === "complete") c.complete += 1;
    else if (n.status === "partial") c.partial += 1;
    else c.unavailable += 1;
    m.set(n.networkId, c);
  }
  const value = new Map((byNetwork ?? []).map((b) => [b.networkId, b]));
  return [...m.values()]
    .map((c) => ({
      ...c,
      status: c.complete === c.wallets ? "complete" : c.unavailable === c.wallets ? "unavailable" : "partial",
      valueUsd: value.get(c.networkId)?.valueUsd ?? null,
      share: value.get(c.networkId)?.share ?? null,
    }))
    .sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || a.networkId.localeCompare(b.networkId));
}

// Donut slices: the largest valued assets, then one "Other" slice for the rest of the valued total.
export function allocationSlices(assets, max = 5) {
  const valued = (assets ?? []).filter((a) => a.valued && typeof a.share === "number" && a.share > 0);
  const top = valued.slice(0, max).map((a) => ({ key: a.key, label: a.symbol ?? "Unnamed token", networkId: a.networkId, share: a.share }));
  const shown = top.reduce((s, a) => s + a.share, 0);
  const rest = Math.round((1 - shown) * 10000) / 10000;
  if (valued.length > max && rest > 0) top.push({ key: "other", label: "Other", networkId: null, share: rest });
  return top;
}

// What needs a look, from what CUPA actually read. Each item says what it is and where to go.
export function needsAttention({ counts, portfolio, monitoring, investigations }) {
  const out = [];
  const serious = (Number(counts?.critical) || 0) + (Number(counts?.high) || 0);
  if (serious > 0) out.push({ id: "serious", tone: "danger", text: `${serious} critical or high finding${serious === 1 ? "" : "s"} open`, href: "/threats" });
  const t = portfolio?.totals;
  if (t?.networksUnavailable) out.push({ id: "net-down", tone: "warning", text: `${t.networksUnavailable} wallet network${t.networksUnavailable === 1 ? "" : "s"} could not be read`, href: "/portfolio" });
  if (t?.networksPartial) out.push({ id: "net-partial", tone: "warning", text: `${t.networksPartial} wallet network${t.networksPartial === 1 ? " was" : "s were"} only partly read`, href: "/portfolio" });
  if (t?.unpricedAssets) out.push({ id: "unpriced", tone: "unavailable", text: `${t.unpricedAssets} asset${t.unpricedAssets === 1 ? " has" : "s have"} no price and ${t.unpricedAssets === 1 ? "is" : "are"} left out of the total`, href: "/portfolio" });
  if (monitoring?.attention) out.push({ id: "mon", tone: "warning", text: `Monitoring is delayed or degraded on ${monitoring.attention} network${monitoring.attention === 1 ? "" : "s"}`, href: "/wallets" });
  const failed = (investigations ?? []).filter((i) => i.status === "failed").length;
  if (failed) out.push({ id: "inv", tone: "danger", text: `${failed} investigation${failed === 1 ? "" : "s"} failed`, href: "/investigator" });
  return out;
}

// "5m ago", "3h ago", "2d ago", then a date. `now` is passed in so it can be tested.
export function timeAgo(iso, now = Date.now()) {
  const t = new Date(iso).getTime();
  if (!iso || Number.isNaN(t)) return null;
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
