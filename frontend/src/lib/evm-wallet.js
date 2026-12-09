// The user's own injected EVM wallet (window.ethereum, EIP-1193). CUPA asks it to
// sign a plain message (ownership proof) or to send a transaction the user approves
// in the wallet. CUPA never sees a key and never signs anything itself.

const injected = () => (typeof window !== "undefined" && typeof window.ethereum?.request === "function" ? window.ethereum : null);

// A WalletConnect (Reown AppKit) provider set by the connect flow. Same EIP-1193 interface as the injected wallet,
// so the ownership proof and the approval revocation go through one code path. Null means the injected wallet.
let walletConnect = null;
export const setWalletConnectProvider = (p) => {
  walletConnect = p && typeof p.request === "function" ? p : null;
};

export const provider = () => walletConnect ?? injected();
export const injectedProvider = injected;

// WalletConnect relays a wallet refusal as an Error with only a message, so the text is checked too.
export const isUserRejection = (err) => err?.code === 4001 || err?.code === "ACTION_REJECTED" || /user (rejected|denied|declined)/i.test(String(err?.message ?? ""));

function utf8Hex(text) {
  return `0x${[...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function requestAccounts() {
  const p = provider();
  if (!p) throw new Error("No browser wallet found.");
  const accounts = await p.request({ method: "eth_requestAccounts" });
  return (accounts ?? []).map((a) => String(a).toLowerCase());
}

export async function signMessage(message, address) {
  return provider().request({ method: "personal_sign", params: [utf8Hex(message), address] });
}

// Asks the wallet to switch to the chain the transaction was prepared for.
export async function ensureChain(chainIdHex) {
  const p = provider();
  const current = await p.request({ method: "eth_chainId" });
  if (String(current).toLowerCase() === chainIdHex.toLowerCase()) return;
  await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] });
  const after = await p.request({ method: "eth_chainId" });
  if (String(after).toLowerCase() !== chainIdHex.toLowerCase()) throw new Error("The wallet is on a different network.");
}

// Opens the unsigned transaction in the wallet. The user approves or rejects it there.
export async function sendTransaction(tx) {
  return provider().request({ method: "eth_sendTransaction", params: [{ from: tx.from, to: tx.to, value: tx.value, data: tx.data }] });
}

// The accounts a provider currently exposes, lower case. Used to check that the wallet that will send a
// transaction is the wallet that proved ownership.
export async function connectedAccounts() {
  const p = provider();
  if (!p) return [];
  return ((await p.request({ method: "eth_accounts" })) ?? []).map((a) => String(a).toLowerCase());
}
