// Account activity history. Plain functions, no React.
export const OUTCOME_LABEL = { success: "Succeeded", failure: "Failed", refused: "Refused" };
export const OUTCOME_TONE = { success: "success", failure: "danger", refused: "warning" };
export const ACTOR_LABEL = { user: "You", system: "CUPA", worker: "CUPA background check", operator: "CUPA operator" };

// Query string for the list endpoint. Empty filters are left out. The cursor comes from the last page.
export function auditQuery({ category, action, outcome, from, to, cursor, limit = 25 } = {}) {
  const p = new URLSearchParams();
  if (category) p.set("category", category);
  if (action) p.set("action", action);
  if (outcome) p.set("outcome", outcome);
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  if (cursor) p.set("cursor", cursor);
  p.set("limit", String(limit));
  return p.toString();
}

// A date input gives YYYY-MM-DD. "to" covers the whole day.
export const dayStart = (d) => (d ? `${d}T00:00:00.000Z` : "");
export const dayEnd = (d) => (d ? `${d}T23:59:59.999Z` : "");

// Actions that belong to the chosen category. With no category, every action.
export function actionsFor(types, category) {
  const all = types?.actions ?? [];
  return category ? all.filter((a) => a.category === category) : all;
}

// A short line for the detail field. Only known keys, only plain values. Unknown keys are not shown.
const DETAIL_LABEL = { reason: "Reason", networkCount: "Networks", network: "Network", provider: "Sign-in method", status: "Status", txHash: "Transaction", enabled: "Enabled", channel: "Channel", kind: "Kind" };
export function detailLines(detail) {
  if (!detail || typeof detail !== "object") return [];
  return Object.entries(detail)
    .filter(([k, v]) => k in DETAIL_LABEL && ["string", "number", "boolean"].includes(typeof v))
    .map(([k, v]) => `${DETAIL_LABEL[k]}: ${String(v)}`);
}

export const actorLabel = (item) => ACTOR_LABEL[item.actorType] ?? "CUPA";
