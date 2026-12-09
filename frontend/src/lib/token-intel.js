// Display rules for Token and Contract Intelligence. Plain functions, so they can be tested with node --test.

export const OUTCOME_LABEL = {
  confirmed_finding: "Confirmed finding",
  potential_risk: "Potential risk",
  no_issue_detected: "No issue detected",
  unavailable: "Unavailable",
};
export const OUTCOME_TONE = { confirmed_finding: "danger", potential_risk: "warning", no_issue_detected: "success", unavailable: "unavailable" };
export const SOURCE_LABEL = { goplus: "GoPlus", on_chain: "Read from the chain" };

// "No issue detected" is not "safe". This is the sentence shown beside it.
export function outcomeNote(check) {
  if (check.outcome === "no_issue_detected") return "Nothing was found in the data that was read. That is not a guarantee.";
  if (check.outcome === "unavailable") return "This was not checked, so nothing can be said about it.";
  return check.uncertaintyNote ?? null;
}

export function lookupHeadline(r) {
  if (r.status === "unavailable") return { text: "Could not be checked: every source was unavailable", tone: "unavailable" };
  const o = r.outcomes;
  if (o.confirmed_finding) return { text: `${o.confirmed_finding} confirmed finding${o.confirmed_finding === 1 ? "" : "s"}${o.potential_risk ? `, ${o.potential_risk} potential risk${o.potential_risk === 1 ? "" : "s"}` : ""}`, tone: "danger" };
  if (o.potential_risk) return { text: `${o.potential_risk} potential risk${o.potential_risk === 1 ? "" : "s"} reported`, tone: "warning" };
  if (r.status === "partial") return { text: "No issue detected in the part that was read. Some checks were unavailable", tone: "unavailable" };
  return { text: "No issue detected in the data that was read", tone: "unavailable" };
}

// A capability row as a short phrase. Unknown is shown as unknown, never as "no".
export function capabilityText(c) {
  if (c.value === null) return "Unknown";
  return c.value ? "Yes" : "No";
}
export function capabilityTone(c) {
  if (c.concern === null) return "unavailable";
  return c.concern ? "warning" : "success";
}

export function formatSupply(raw, decimals) {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return null;
  if (!Number.isInteger(decimals) || decimals < 0) return raw;
  const p = raw.padStart(decimals + 1, "0");
  const whole = p.slice(0, p.length - decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = decimals ? p.slice(-decimals).replace(/0+$/, "") : "";
  return frac ? `${whole}.${frac}` : whole;
}
