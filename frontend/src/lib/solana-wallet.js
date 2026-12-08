// The user's own Solana wallet, found through the Wallet Standard (the protocol that
// Phantom, Solflare, Backpack and others register with). CUPA asks it to sign a plain
// message (ownership proof) or to sign and send a transaction the user approves in the
// wallet. CUPA never sees a key and never signs anything itself. No extra dependency:
// the discovery handshake is two window events.

export const SOLANA_CHAIN = "solana:mainnet";
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = `1${out}`;
  }
  return out;
}

export const bytesToBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
export const base64ToBytes = (text) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

const usable = (w) =>
  Array.isArray(w?.chains) &&
  w.chains.includes(SOLANA_CHAIN) &&
  w.features?.["standard:connect"] &&
  w.features?.["solana:signMessage"] &&
  w.features?.["solana:signAndSendTransaction"];

// Wallets that registered with the page, and can connect, sign a message and send on mainnet.
export function discoverWallets() {
  if (typeof window === "undefined") return [];
  const found = [];
  const register = (...wallets) => {
    for (const w of wallets) if (usable(w) && !found.includes(w)) found.push(w);
    return () => {};
  };
  const api = { register };
  const onRegister = (e) => e.detail?.(api);
  window.addEventListener("wallet-standard:register-wallet", onRegister);
  try {
    window.dispatchEvent(
      new CustomEvent("wallet-standard:app-ready", { detail: api }),
    );
  } finally {
    window.removeEventListener("wallet-standard:register-wallet", onRegister);
  }
  return found;
}

export const isUserRejection = (err) =>
  err?.code === 4001 ||
  /reject|declin|denied|cancel/i.test(String(err?.message ?? ""));

export async function connect(wallet) {
  const r = await wallet.features["standard:connect"].connect();
  return (r?.accounts ?? wallet.accounts ?? []).filter(
    (a) => a.chains?.includes?.(SOLANA_CHAIN) ?? true,
  );
}

// Signature over the exact challenge text, returned as base64 (64 bytes).
export async function signMessage(wallet, account, message) {
  const [out] = await wallet.features["solana:signMessage"].signMessage({
    account,
    message: new TextEncoder().encode(message),
  });
  if (!out?.signature || out.signature.length !== 64)
    throw new Error("The wallet returned no signature.");
  return bytesToBase64(out.signature);
}

// Opens the unsigned transaction in the wallet. Returns the base58 transaction signature.
export async function signAndSendTransaction(
  wallet,
  account,
  transactionBase64,
) {
  const [out] = await wallet.features[
    "solana:signAndSendTransaction"
  ].signAndSendTransaction({
    account,
    chain: SOLANA_CHAIN,
    transaction: base64ToBytes(transactionBase64),
  });
  if (!out?.signature || out.signature.length !== 64)
    throw new Error("The wallet returned no transaction signature.");
  return base58Encode(out.signature);
}
