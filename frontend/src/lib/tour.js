// The product tour: its steps and whether this device has seen it.
// Copy describes what is built today. Nothing here is a number or a promise.

export const TOUR_KEY = "cupa:tour-done";
export const TOUR_VERSION = "1";
export const TOUR_EVENT = "cupa:tour";

// `target` names a data-tour attribute in the sidebar. A step with no target shows as a centred card.
export const TOUR_STEPS = [
  {
    id: "welcome",
    title: "Welcome to CUPA",
    body: "CUPA watches your wallets for the things that drain them: risky approvals, malicious tokens and bad contracts. This tour takes about a minute.",
  },
  {
    id: "overview",
    target: "overview",
    title: "Overview",
    body: "Start here. It shows the state of your wallets and what needs your attention first.",
  },
  {
    id: "intelligence",
    target: "intelligence",
    title: "Intelligence",
    body: "Add a wallet by address, watch only. CUPA reads balances, activity and holdings. Look up any token or contract before you touch it.",
  },
  {
    id: "protection",
    target: "protection",
    title: "Protection",
    body: "Review approvals and revoke the ones you do not need. Check a trade before you sign it. You approve every move. CUPA never holds your keys.",
  },
  {
    id: "investigate",
    target: "investigate",
    title: "Investigate",
    body: "Ask the AI Security Investigator a question about a wallet, token or transaction. The Threat Centre lists what CUPA found.",
  },
  {
    id: "notifications",
    target: "notifications",
    title: "Notifications",
    body: "Alerts land here. Connect Telegram or email in Settings to get them elsewhere.",
  },
  {
    id: "done",
    title: "You are ready",
    body: "Add your first wallet to begin. You can replay this tour any time from the sidebar.",
  },
];

export function hasSeenTour(storage) {
  try {
    return storage?.getItem(TOUR_KEY) === TOUR_VERSION;
  } catch {
    return false;
  }
}

export function markTourSeen(storage) {
  try {
    storage?.setItem(TOUR_KEY, TOUR_VERSION);
  } catch {
    // Storage can be blocked. The tour then shows again next visit, which is harmless.
  }
}

export function clampStep(index, length = TOUR_STEPS.length) {
  if (!Number.isFinite(index)) return 0;
  return Math.min(Math.max(Math.trunc(index), 0), length - 1);
}
