// Plain helpers for the notification inbox. No React.

export const SEVERITY_TONE = { critical: "danger", high: "danger", medium: "warning", low: "info" };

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
