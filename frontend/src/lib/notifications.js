// Plain helpers for the notification inbox. No React.

export const SEVERITY_TONE = { critical: "danger", high: "danger", medium: "warning", low: "info" };

// The label on an inbox row. Routine wallet activity has no risk level, so it reads "Activity".
export function alertLabel(n, severityLabel) {
  if (n.kind === "activity" && (n.severity === "informational" || !n.severity)) return { text: "Activity", tone: "info" };
  return { text: severityLabel[n.severity] ?? n.severity, tone: SEVERITY_TONE[n.severity] ?? "unavailable" };
}

const EXPLORER_HOSTS = new Set(["solscan.io", "etherscan.io", "basescan.org", "arbiscan.io", "bscscan.com", "polygonscan.com"]);

// Splits an alert body into lines. A "View on <explorer>: <url>" line becomes a link, only for
// the block explorers CUPA itself writes; every other line stays plain text.
export function bodyLines(body) {
  return String(body ?? "")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const m = /^View on ([A-Za-z]+): (https:\/\/([a-z.]+)\/tx\/[A-Za-z0-9]+)$/.exec(line);
      return m && EXPLORER_HOSTS.has(m[3]) ? { text: `View on ${m[1]}`, href: m[2] } : { text: line };
    });
}

function dayKey(d) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

// Groups items (newest first) under Today, Yesterday or the date, keeping their order.
// `at` reads an item's ISO time; notifications use createdAt, account activity occurredAt.
export function groupByDay(items, now = new Date(), at = (n) => n.createdAt) {
  const today = dayKey(now);
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const yesterday = dayKey(y);
  const groups = [];
  for (const n of items) {
    const d = new Date(at(n));
    const key = Number.isNaN(d.getTime()) ? "unknown" : dayKey(d);
    const label =
      key === today ? "Today" : key === yesterday ? "Yesterday" : key === "unknown" ? "Earlier" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(n);
    else groups.push({ key, label, items: [n] });
  }
  return groups;
}

export function formatTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
