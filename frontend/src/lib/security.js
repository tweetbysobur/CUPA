// Display rules for Threat Detection and Risk Assessment. Plain functions, no imports, so they can be tested with node --test.

export const CATEGORY_LABEL = { critical: "Critical", high: "High", medium: "Medium", low: "Low", informational: "No indicators" };
export const CATEGORY_TONE = { critical: "danger", high: "danger", medium: "warning", low: "info", informational: "success" };
export const SEVERITY_LABEL = { critical: "Critical", high: "High", medium: "Medium", low: "Low", informational: "Informational" };
export const CLASS_LABEL = { confirmed_finding: "Confirmed finding", potential_risk: "Potential risk" };

export const CHECK_LABEL = {
  wallet_address_reputation: "Address reputation",
  approval_spender_risk: "Token approvals",
  held_token_security: "Held token contracts",
  solana_token_delegate: "Token account delegates",
  solana_mint_authority: "Mint authorities and extensions",
};

export const checkLabel = (id) => CHECK_LABEL[id] ?? id;

// What an unavailable check means for the score, in plain words (PRD 8.3).
export function unavailableMeaning(check) {
  const scope = check.detail?.scope;
  if (scope === "approval_list") return "Approvals were not checked. Risky approvals may exist that this score does not reflect.";
  if (scope === "token_inventory") return "Held tokens were not checked. Risky tokens may exist that this score does not reflect.";
  if (scope === "token_accounts") return "Token accounts were not read on-chain. Delegates or risky mint authorities may exist that this score does not reflect.";
  if (check.checkId === "wallet_address_reputation") return "The address reputation was not checked, so it is not part of this score.";
  if (check.checkId === "approval_spender_risk") return "This approval could not be checked, so it is not part of this score.";
  if (check.checkId === "held_token_security") return "This token could not be checked, so it is not part of this score.";
  if (check.checkId === "solana_token_delegate") return "This token account could not be checked, so it is not part of this score.";
  if (check.checkId === "solana_mint_authority") return "This mint could not be checked, so it is not part of this score.";
  return "This check is not part of this score.";
}

// What an area of checks is called in the coverage list.
export const DOMAIN_LABEL = {
  address_reputation: "Address reputation",
  approvals: "Token approvals",
  token_security: "Held token contracts",
  token_accounts: "Token account delegates",
  mint_authorities: "Mint authorities and extensions",
};
export const COVERAGE_STATE_LABEL = {
  completed: "Checked",
  partial: "Partly checked",
  unavailable: "Could not be checked",
  notApplicable: "Not applicable on this network",
};
export const domainLabel = (d) => DOMAIN_LABEL[d] ?? d;

// Facts a contribution can name, in plain words. Unknown names fall back to the raw name with spaces.
export const factorLabel = (f) => String(f ?? "").replace(/^check:/, "").replace(/^address:/, "").replaceAll("_", " ");

// The headline for one network. Never says "safe". A zero without full coverage is neutral, never green (D-19).
// New assessments carry `state`. An older one without it keeps the previous rules, but a zero is still neutral
// when the API says the coverage was not recorded.
export function scoreHeadline(network) {
  const a = network.assessment;
  if (!a) {
    if (network.unavailableChecks?.length) return { text: "Not assessed: every check was unavailable", tone: "unavailable" };
    return { text: "Not assessed yet", tone: "unavailable" };
  }
  if (a.score === 0) {
    if (a.state === "no_indicators_full") return { text: "No risk indicators in completed checks", tone: CATEGORY_TONE.informational };
    if (a.state === "no_indicators_partial") return { text: "No risk indicators in the checks that ran, but coverage is incomplete", tone: "unavailable" };
    if (a.state === "no_indicators_unknown_coverage") return { text: "No risk indicators in completed checks. Coverage was not recorded for this assessment", tone: "unavailable" };
    return { text: "No risk indicators in completed checks", tone: CATEGORY_TONE.informational };
  }
  const bound = a.atLeast ? "at least " : "";
  return { text: `${CATEGORY_LABEL[a.category]} risk, ${bound}${a.score} of 100`, tone: CATEGORY_TONE[a.category] };
}

// One line for the coverage: how many checks completed, could not run, or do not apply.
export function coverageLine(coverage) {
  if (!coverage) return null;
  const parts = [`${coverage.completed} completed`];
  if (coverage.unavailable) parts.push(`${coverage.unavailable} could not run`);
  if (coverage.notApplicable) parts.push(`${coverage.notApplicable} not applicable`);
  const t = coverage.tokens;
  if (t?.skipped) parts.push(`${t.skipped} of ${t.held} held tokens not checked (limit ${t.limit} per run${t.pricedFirst ? ", highest value first" : ""})`);
  return parts.join(", ");
}

// The evidence line of one contribution. A carried-forward finding keeps its original times.
export function contributionTime(c) {
  if (c.carriedForward) return { carried: true, firstSeenAt: c.carriedForward.firstSeenAt, lastSeenAt: c.carriedForward.lastSeenAt };
  return { carried: false, retrievedAt: c.retrievedAt ?? null };
}
