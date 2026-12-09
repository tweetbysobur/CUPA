// Balance history as shown on the portfolio page. Plain functions, no React.
// A missing value is a dash or a stated reason. It is never zero.
export const PERIODS = [
  { days: 1, label: "24 hours" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

export const EXCLUDED_REASON = {
  no_snapshots: "No snapshot yet. Snapshots start the day a network is first monitored. A wallet with more than 500 token holdings gets a partial snapshot of its top 500. A wallet with no native balance row is not snapshotted.",
  one_snapshot: "Only one snapshot so far. A change needs two.",
  no_snapshot_in_period: "No earlier snapshot inside this period.",
};
export const excludedText = (reason) => EXCLUDED_REASON[reason] ?? "Not enough history.";

export const VALUE_REASON = {
  no_price: "No price at one end",
  unknown_decimals: "Unknown decimals",
  not_captured_end: "Not captured in the latest partial snapshot",
  not_captured_start: "Not captured in the earlier partial snapshot",
};
export const valueReason = (reason) => VALUE_REASON[reason] ?? "Not available";

export const STATUS_LABEL = { new: "New in snapshots", removed: "Removed", changed: "Changed", unchanged: "Unchanged", not_comparable: "Not compared" };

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

// Explains why an asset has no change. Missing from a partial snapshot is not the same as sold or bought.
export const NOT_COMPARABLE_TEXT = {
  not_captured_end: "Held earlier. Not in the latest snapshot, which is partial, so it may still be held. It is not reported as removed.",
  not_captured_start: "In the latest snapshot. The earlier snapshot was partial and did not capture it, so it is not reported as new.",
};
export const notComparableText = (reason) => NOT_COMPARABLE_TEXT[reason] ?? "Not comparable.";

const count = (n) => Number(n).toLocaleString("en-US");

// "Partial: 500 of 8,536 holdings captured." Says what was captured and where the cut is.
export function holdingsText(h) {
  if (!h || h.completeness !== "partial") return null;
  const floor = h.captureFloorUsd === null || h.captureFloorUsd === undefined ? "" : ` Holdings worth less than about ${Number(h.captureFloorUsd).toLocaleString("en-US", { style: "currency", currency: "USD" })} may be missing.`;
  return `Partial: ${count(h.holdingsCaptured)} of ${count(h.holdingsDiscovered)} holdings captured, highest USD value first.${floor}`;
}
