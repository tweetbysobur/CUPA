import { errorMessage } from "@/lib/api";

// Wallet Intelligence helpers. Formatting and labels only: every value shown
// comes from the CUPA API. Nothing here creates, rounds or fills in data.

// The backend runs each network concurrently with a 10 s provider budget, and
// /balances runs native and token requests concurrently. 20 s covers that
// budget plus database and cold-start time.
export const WALLET_DATA_TIMEOUT_MS = 20000;

// Rough local check to filter the network list and catch typos early.
// The API makes the real decision (EIP-55 checksum, Solana key length).
export function detectEcosystem(address) {
  const a = address.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return "evm";
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return "solana";
  return null;
}

// Exact decimal string from an integer string and decimals. No floats.
export function formatUnits(raw, decimals) {
  if (typeof raw !== "string" || !/^\d+$/.test(raw) || !Number.isInteger(decimals)) return null;
  if (decimals === 0) return groupThousands(raw);
  const padded = raw.padStart(decimals + 1, "0");
  const whole = padded.slice(0, -decimals);
  const fraction = padded.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${groupThousands(whole)}.${fraction}` : groupThousands(whole);
}

function groupThousands(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

// Shortens a long exact amount for display. The full value goes in a title attribute.
export function shortAmount(value, maxFraction = 6) {
  if (!value) return value;
  const [whole, fraction] = value.split(".");
  if (!fraction || fraction.length <= maxFraction) return value;
  const cut = fraction.slice(0, maxFraction).replace(/0+$/, "");
  return cut ? `${whole}.${cut}…` : `${whole}…`;
}

// USD from a provider decimal string. null stays null: unavailable, never $0.
export function formatUsd(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (n !== 0 && Math.abs(n) < 0.01) return "< $0.01";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatDateTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function shortAddress(a) {
  return typeof a === "string" && a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

// Unavailable reasons from the API, in plain words.
const REASONS = {
  unsupported_capability: "No data provider covers this network.",
  provider_timeout: "The data provider did not answer in time.",
  rate_limited: "The data provider is rate limiting requests. Try again in a minute.",
  provider_error: "The data provider returned an error.",
  invalid_response: "The data provider returned data CUPA could not verify.",
  unsupported_network: "The data provider does not support this network.",
  unsupported_asset: "The data provider does not support this asset.",
  missing_data: "The data provider did not return complete data.",
  stale_data: "The data provider returned outdated data.",
  incomplete_indexing: "The data provider returned an incomplete history.",
};

export function reasonText(reason) {
  return REASONS[reason] ?? "The data could not be retrieved.";
}

export const STATUS_TONE = { available: "success", partial: "warning", unavailable: "unavailable" };
export const STATUS_LABEL = { available: "Available", partial: "Partial", unavailable: "Unavailable" };

// One message for a failed wallet API call. Handles session failures too:
// 401 reloads the session, so the app sends the user to sign-in.
// 403 CSRF_REJECTED reloads the session to get a fresh token for the retry.
export function walletFailure(res, session, fallback) {
  if (res.kind === "http_error") {
    const code = res.error?.code;
    if (res.status === 401) {
      session.refresh();
      return "Your session ended. Sign in again.";
    }
    if (code === "CSRF_REJECTED") {
      session.refresh();
      return "Your session was refreshed. Try again.";
    }
    if (code === "EMAIL_NOT_VERIFIED") return "Verify your email address to use Wallet Intelligence.";
    if (code === "DUPLICATE_WALLET") return "This address is already in your wallets.";
    const detail = res.error?.details?.[0];
    if (detail?.code === "NETWORK_ECOSYSTEM_MISMATCH") return "One or more selected networks do not match this address.";
    if (detail?.code === "UNKNOWN_NETWORK") return "One or more selected networks are not supported.";
  }
  return errorMessage(res, fallback);
}
