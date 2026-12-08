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

// The headline for one network. Never says "safe": 0 means only that completed checks found nothing.
export function scoreHeadline(network) {
  const a = network.assessment;
  if (!a) {
    if (network.unavailableChecks?.length) return { text: "Not assessed: every check was unavailable", tone: "unavailable" };
    return { text: "Not assessed yet", tone: "unavailable" };
  }
  if (a.score === 0) return { text: "No risk indicators in completed checks", tone: CATEGORY_TONE.informational };
  return { text: `${CATEGORY_LABEL[a.category]} risk, ${a.score} of 100`, tone: CATEGORY_TONE[a.category] };
}
