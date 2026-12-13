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
  if (a.kind === "delegate") return `Delegated ${BigInt(a.amountRaw).toLocaleString("en-US")} base units`;
  if (a.isUnlimited) return "Unlimited";
  return `${BigInt(a.amountRaw).toLocaleString("en-US")} base units`;
}

// A raw token amount with its decimals, for Solana where decimals are read on-chain.
export function unitsText(raw, decimals) {
  if (raw === null || raw === undefined) return "Unknown";
  if (!Number.isInteger(decimals)) return `${BigInt(raw).toLocaleString("en-US")} base units`;
  const v = BigInt(raw);
  const base = 10n ** BigInt(decimals);
  const frac = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${(v / base).toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
}

export function newIdempotencyKey() {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-key`;
}

// The approval an alert points at, from the /guardian/<wallet>[/<network>/<token>[/<spender>]]
// path segments. Null parts stay null. Anything that is not a plain segment is ignored.
const SEG = /^[A-Za-z0-9_-]{1,100}$/;
export function targetFromSegments(segments) {
  const s = (Array.isArray(segments) ? segments : []).map((x) => decodeURIComponent(String(x)));
  if (!s.length || !SEG.test(s[0])) return null;
  const ok = (i) => (s[i] && SEG.test(s[i]) ? s[i] : null);
  const networkId = ok(1);
  const token = networkId ? ok(2) : null;
  return { walletId: s[0], networkId: token ? networkId : null, token, spender: token ? ok(3) : null };
}

const same = (a, b, evm) => (evm ? String(a).toLowerCase() === String(b).toLowerCase() : String(a) === String(b));

// Where the approval named by an alert stands in what Approval Guardian read just now:
//   wallet:      the link names only the wallet
//   found:       the approval, active, with or without an open action
//   not_active:  read on-chain at zero, so already revoked
//   unknown:     listed but its allowance could not be read now
//   gone:        a complete read no longer lists it
//   unreadable:  the network could not be read, so CUPA cannot tell
//   no_network:  the wallet does not watch that network
export function findTarget(data, target) {
  if (!target?.token || !data) return { status: "wallet" };
  const n = data.networks?.find((x) => x.networkId === target.networkId);
  if (!n) return { status: "no_network" };
  const evm = n.ecosystem !== "solana";
  const item = n.items.find((a) => same(a.token.address, target.token, evm) && (!target.spender || same(a.spender.address, target.spender, evm)));
  if (item) {
    if (item.state === "active") return { status: "found", item, network: n };
    if (item.state === "revoked") return { status: "not_active", item, network: n };
    return { status: "unknown", item, network: n };
  }
  if (n.list?.status === "unavailable") return { status: "unreadable", network: n };
  return { status: "gone", network: n };
}
