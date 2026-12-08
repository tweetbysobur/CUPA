// Display rules for Continuous Monitoring. Plain functions, no imports, so they can be tested with node --test.

export const MONITORING_LABEL = {
  off: "Off",
  not_started: "Starting",
  active: "Active",
  delayed: "Delayed",
  degraded: "Degraded",
  unavailable: "Unavailable",
  unsupported: "Not supported",
  paused: "Paused",
};

// Grey for anything that is not working, so no state reads as "clean".
export const MONITORING_TONE = {
  off: "unavailable",
  not_started: "info",
  active: "success",
  delayed: "warning",
  degraded: "warning",
  unavailable: "danger",
  unsupported: "unavailable",
  paused: "unavailable",
};

export const COVERAGE_LABEL = { complete: "Complete", partial: "Partial", unavailable: "Unavailable" };

const CAPABILITY_LABEL = {
  native_transfers: "Native coin",
  activity: "Token transfers",
  dex_trades: "DEX trades",
  approvals: "Approvals",
  token_accounts: "Token account delegates",
};
export const capabilityLabel = (c) => CAPABILITY_LABEL[c] ?? c;

export function formatRaw(raw, decimals) {
  if (typeof raw !== "string" || !/^\d+$/.test(raw) || !Number.isInteger(decimals) || decimals < 0) return null;
  if (decimals === 0) return raw;
  const padded = raw.padStart(decimals + 1, "0");
  const whole = padded.slice(0, -decimals);
  const fraction = padded.slice(-decimals).replace(/0+$/, "").slice(0, 6);
  return fraction ? `${whole}.${fraction}` : whole;
}

const verb = (d) => (d === "in" ? "Received" : d === "out" ? "Sent" : d === "self" ? "Sent to itself" : "Moved");

/** One-line description of an observed event, from its stored evidence only. Unknown values stay unknown. */
export function eventSummary(event, { nativeCurrency } = {}) {
  const e = event.evidence ?? {};
  switch (event.type) {
    case "native_transfer": {
      const amount = formatRaw(e.rawAmount, e.decimals);
      const unit = nativeCurrency ?? "native coin";
      if (e.kind === "balance_change") return `Balance ${event.direction === "in" ? "up" : "down"} ${amount ?? "amount not reported"} ${unit}`;
      return `${verb(event.direction)} ${amount ?? "amount not reported"} ${unit}`;
    }
    case "token_transfer": {
      const amount = e.token?.decimalsKnown ? formatRaw(e.rawAmount, e.token.decimals) : null;
      const unit = e.token?.symbol ?? "token";
      return `${verb(event.direction)} ${amount ?? `${e.rawAmount ?? "?"} raw units of`} ${unit}`;
    }
    case "dex_trade":
      return `Trade: ${e.from?.amount ?? "?"} → ${e.to?.amount ?? "?"}${e.pool?.dex ? ` on ${e.pool.dex}` : ""}`;
    case "approval_observed":
      return `${e.baseline ? "Existing approval" : "New approval"}: ${e.token?.symbol ?? "token"} to ${e.spender?.name ?? "a spender"}`;
    case "approval_removed":
      return "Approval no longer listed by the provider";
    case "delegate_observed": {
      const amount = formatRaw(e.delegatedAmount, e.decimals);
      return `${e.baseline ? "Existing delegate" : "New delegate"} on a token account: ${amount ?? `${e.delegatedAmount ?? "?"} raw units`} delegated`;
    }
    case "delegate_removed":
      return "Delegate no longer set on the token account, read on-chain";
    default:
      return "Observed activity";
  }
}

/** Header summary, for example "On for 2 of 3 networks". */
export function enabledSummary(networks) {
  const on = networks.filter((n) => n.monitoringEnabled ?? n.enabled).length;
  if (on === 0) return "Off";
  if (on === networks.length) return networks.length === 1 ? "On" : `On for all ${networks.length} networks`;
  return `On for ${on} of ${networks.length} networks`;
}
