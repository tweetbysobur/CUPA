// Balance history as shown on the portfolio page. Plain functions, no React.
// A missing value is a dash or a stated reason. It is never zero.
export const PERIODS = [
  { days: 1, label: "24 hours" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

export const EXCLUDED_REASON = {
  no_snapshots: "No snapshot yet. Snapshots start the day a network is first monitored. They are stored only when the provider returns every holding, so a wallet with more than 500 token holdings, or with no native balance row, is not snapshotted.",
  one_snapshot: "Only one snapshot so far. A change needs two.",
  no_snapshot_in_period: "No earlier snapshot inside this period.",
};
export const excludedText = (reason) => EXCLUDED_REASON[reason] ?? "Not enough history.";

export const VALUE_REASON = {
  no_price: "No price at one end",
  unknown_decimals: "Unknown decimals",
};
export const valueReason = (reason) => VALUE_REASON[reason] ?? "Not available";

export const STATUS_LABEL = { new: "New in snapshots", removed: "Removed", changed: "Changed", unchanged: "Unchanged" };

export function formatSignedUsd(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const abs = Math.abs(n).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n === 0) return abs;
  return `${n > 0 ? "+" : "-"}${abs}`;
}

export function formatSignedPct(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (n === 0) return "0%";
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}

export function formatSignedAmount(value) {
  if (value === null || value === undefined) return null;
  if (value === "0") return "0";
  return value.startsWith("-") ? value : `+${value}`;
}

// The line that says how much history stands behind a number.
export function coverageText(c) {
  if (c.status === "none") return "No snapshots yet.";
  const parts = [`${c.snapshots} snapshot${c.snapshots === 1 ? "" : "s"}`];
  if (c.spanDays > 0) parts.push(`over ${c.spanDays} day${c.spanDays === 1 ? "" : "s"}`);
  if (c.missingDays > 0) parts.push(`${c.missingDays} day${c.missingDays === 1 ? "" : "s"} missing`);
  if (c.stale) parts.push("latest snapshot is more than 2 days old");
  return `${parts.join(", ")}.`;
}
