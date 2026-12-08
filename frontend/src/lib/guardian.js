// Display rules for Approval Guardian and protective actions. Plain functions, no imports.

export const ACTION_STATUS = {
  prepared: { label: "Prepared, not sent", tone: "info" },
  presented: { label: "Waiting for your wallet", tone: "info" },
  submitted_by_owner: { label: "Sent from your wallet", tone: "info" },
  verification_pending: { label: "Checking on-chain", tone: "info" },
  verified_successful: { label: "Revoked, verified on-chain", tone: "success" },
  verified_failed: { label: "Not verified: failed or did not match", tone: "danger" },
  unverified: { label: "Could not be verified", tone: "warning" },
  rejected: { label: "Rejected in your wallet", tone: "unavailable" },
  cancelled: { label: "Cancelled", tone: "unavailable" },
  expired: { label: "Expired", tone: "unavailable" },
};

export const TERMINAL = new Set(["verified_successful", "verified_failed", "unverified", "rejected", "cancelled", "expired"]);

export const actionStatus = (s) => ACTION_STATUS[s] ?? { label: s, tone: "unavailable" };

export const APPROVAL_STATE = {
  active: { label: "Active on-chain", tone: "warning" },
  revoked: { label: "Zero on-chain", tone: "success" },
  unknown: { label: "Not read on-chain", tone: "unavailable" },
};

// Raw token units, because decimals are not stored with the approval.
export function allowanceText(a) {
  if (a.state === "unknown" || a.amountRaw === null) return "Unknown";
  if (a.isUnlimited) return "Unlimited";
  return `${BigInt(a.amountRaw).toLocaleString("en-US")} base units`;
}

export function newIdempotencyKey() {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-key`;
}
