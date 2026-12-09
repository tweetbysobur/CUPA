// Display rules for the AI Security Investigator. Plain functions, so they can be tested with node --test.

export const STATUS_LABEL = { queued: "Queued", running: "Running", completed: "Completed", failed: "Failed" };
export const STATUS_TONE = { queued: "info", running: "info", completed: "unavailable", failed: "danger" };
export const TOOL_LABEL = {
  list_my_wallets: "List my wallets",
  wallet_security: "Wallet security assessment",
  wallet_portfolio: "Wallet portfolio",
  token_lookup: "Token and contract lookup",
  finding_detail: "Finding detail",
  check_transaction: "Transaction check",
};
export const TOOL_STATUS_LABEL = { completed: "Completed", unavailable: "Unavailable", rejected: "Rejected", failed: "Failed" };
export const TOOL_STATUS_TONE = { completed: "success", unavailable: "unavailable", rejected: "warning", failed: "danger" };

export const isActive = (inv) => inv?.status === "queued" || inv?.status === "running";

// The three classes stay apart. "None found" never reads as "safe".
export function classSummary(report) {
  if (!report) return null;
  const c = report.confirmed.length;
  const p = report.potential.length;
  const u = report.unavailable.length;
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return {
    confirmed: plural(c, "confirmed finding"),
    potential: plural(p, "potential risk"),
    unavailable: plural(u, "unavailable check"),
    note: u > 0 ? "Some checks were unavailable, so this is not a statement that the subject is safe." : c + p === 0 ? "Nothing was found in the data that was read. That is not a guarantee." : null,
  };
}

// Who wrote what. Evidence comes from tools. The explanation comes from a model.
export function explanationLabel(inv) {
  if (inv.explanation) return `Written by ${inv.modelName ?? "the configured model"}. It explains the evidence below and is not a source of facts.`;
  return "No written explanation. This is the deterministic evidence CUPA collected.";
}

export function failureText(inv) {
  return inv.failureReason ?? "The investigation did not finish.";
}

export const EXAMPLES = [
  "Which of my wallets has the most serious open finding, and why?",
  "Is this token risky to hold? Paste its address and name the network.",
];
