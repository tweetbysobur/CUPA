// Sign in, sign up or link a sign-in wallet. The wallet signs one plain-text message that the server
// issued; the server checks the signature. Nothing is sent on-chain and CUPA never sees a key.
// Solana uses the Wallet Standard (Phantom, Solflare, Backpack). EVM uses the browser wallet, or
// WalletConnect when no browser wallet is present.
import { apiRequest, errorMessage } from "@/lib/api";
import { connectWithWalletConnect, disconnectWalletConnect, walletConnectConfigured } from "@/lib/appkit";
import * as evm from "@/lib/evm-wallet";
import * as sol from "@/lib/solana-wallet";

export const ECOSYSTEM_LABEL = { solana: "Solana", evm: "EVM" };

// Short form for buttons and rows: 7xKX…3fPa.
export const shortAddress = (address) => (address && address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address ?? "");

// What this browser can use. Read after mount: wallets register with the page on load.
export function availableWallets() {
  return {
    solana: sol.discoverWallets().length > 0,
    evm: Boolean(evm.injectedProvider()) || walletConnectConfigured(),
  };
}

export const NO_WALLET = {
  solana: "No Solana wallet was found in this browser. On a computer, install Phantom, Solflare or Backpack. On a phone, open CUPA in your wallet app's own browser.",
  evm: "No EVM wallet was found in this browser. Install a browser wallet such as MetaMask, then try again.",
};

const SERVER_MESSAGES = {
  WALLET_IN_USE: "This wallet already signs in to another CUPA account. Sign in there and unlink it in Settings first.",
  ALREADY_LINKED: "This wallet is already linked to your account.",
  ECOSYSTEM_LINKED: null, // the server's message names the ecosystem
  LAST_SIGN_IN_METHOD: null,
};

// Connects the wallet and returns { address, sign(message) }. Throws { code: "NO_WALLET" } when none.
async function openWallet(ecosystem, onStep) {
  if (ecosystem === "solana") {
    const [w] = sol.discoverWallets();
    if (!w) throw Object.assign(new Error(NO_WALLET.solana), { code: "NO_WALLET" });
    onStep(`Open ${w.name} and choose an account`);
    const [account] = await sol.connect(w);
    if (!account) throw new Error(`${w.name} did not share an account.`);
    return { address: account.address, sign: (message) => sol.signMessage(w, account, message), close: async () => {} };
  }
  evm.setWalletConnectProvider(null);
  if (evm.injectedProvider()) {
    onStep("Open your wallet and choose an account");
    const [address] = await evm.requestAccounts();
    if (!address) throw new Error("Your wallet did not share an account.");
    return { address, sign: (message) => evm.signMessage(message, address), close: async () => {} };
  }
  if (!walletConnectConfigured()) throw Object.assign(new Error(NO_WALLET.evm), { code: "NO_WALLET" });
  onStep("Choose your wallet in the window that opened");
  const conn = await connectWithWalletConnect();
  evm.setWalletConnectProvider(conn.provider);
  const close = async () => {
    evm.setWalletConnectProvider(null);
    await disconnectWalletConnect().catch(() => {});
  };
  return { address: conn.address, sign: (message) => evm.signMessage(message, conn.address), close };
}

function walletFailure(err) {
  if (err?.code === "NO_WALLET") return err.message;
  if (err?.code === "MODAL_CLOSED") return "The wallet window was closed. Nothing changed.";
  if (sol.isUserRejection(err) || evm.isUserRejection(err)) return "You declined in your wallet. Nothing changed.";
  return "Your wallet did not complete the request. Nothing changed.";
}

/**
 * Runs the whole flow. intent: "sign_in" (no session needed) or "link" (needs csrfToken).
 * Resolves { ok: true, data } with the server's answer, or { ok: false, text } with a message to show.
 */
export async function walletAuth(ecosystem, { intent = "sign_in", csrfToken, onStep = () => {} } = {}) {
  let wallet;
  try {
    try {
      wallet = await openWallet(ecosystem, onStep);
    } catch (err) {
      return { ok: false, text: walletFailure(err) };
    }
    onStep("Preparing the message");
    const base = intent === "link" ? "/v1/auth/wallet/link" : "/v1/auth/wallet";
    const c = await apiRequest("POST", `${base}/challenge`, { body: { ecosystem, address: wallet.address }, csrfToken });
    if (c.kind !== "ok") return { ok: false, text: errorMessage(c, "The message could not be prepared.") };
    onStep("Sign the message in your wallet");
    let signature;
    try {
      signature = await wallet.sign(c.data.message);
    } catch (err) {
      return { ok: false, text: walletFailure(err) };
    }
    onStep("Checking the signature");
    const v = await apiRequest("POST", intent === "link" ? base : `${base}/sign-in`, { body: { challengeId: c.data.challengeId, signature }, csrfToken });
    if (v.kind !== "ok") return { ok: false, text: SERVER_MESSAGES[v.error?.code] ?? errorMessage(v, "The signature could not be checked.") };
    return { ok: true, data: v.data };
  } finally {
    // A WalletConnect session is only needed for this one signature. The step always clears, so the
    // buttons work again after a closed window or a declined prompt.
    await wallet?.close();
    onStep(null);
  }
}
