// Pure rules for the WalletConnect (Reown AppKit) option. No imports, so they run under node --test.
// AppKit only brings a connection. Ownership still needs a signed one-time message that the server checks.

// The EVM networks CUPA supports, by chain id. Anything else is refused before an address is accepted.
export const SUPPORTED_CHAINS = {
  1: { id: "ethereum", name: "Ethereum" },
  8453: { id: "base", name: "Base" },
  42161: { id: "arbitrum", name: "Arbitrum" },
  137: { id: "polygon", name: "Polygon" },
  56: { id: "bnb-smart-chain", name: "BNB Smart Chain" },
  143: { id: "monad", name: "Monad" },
};

// A Reown project id is 32 hex characters. It is public by design (it ships to the browser) and grants no signing authority.
export const isProjectId = (v) => typeof v === "string" && /^[0-9a-f]{32}$/i.test(v);

export function chainOf(chainId) {
  const n = typeof chainId === "string" ? (chainId.startsWith("0x") ? parseInt(chainId, 16) : Number(chainId)) : Number(chainId);
  return Number.isInteger(n) ? { chainId: n, ...(SUPPORTED_CHAINS[n] ?? {}), supported: Boolean(SUPPORTED_CHAINS[n]) } : { chainId: null, supported: false };
}

// The connector name the server records. Only a real WalletConnect session is recorded as walletconnect.
export const connectorFor = (providerType) => (providerType === "WALLET_CONNECT" ? "walletconnect" : "injected");

export const sameAddress = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

// Why a connection cannot be used for this wallet, or null when it can.
export function connectionProblem({ address, chainId, wallet }) {
  if (!address) return "Your wallet did not share an address.";
  if (!sameAddress(address, wallet.address)) return `Your wallet shared a different address than ${wallet.address}. Switch to that account in your wallet and try again.`;
  const c = chainOf(chainId);
  if (!c.supported) return "Your wallet is on a network CUPA does not support. Switch to Ethereum, Base, Arbitrum, Polygon, BNB Smart Chain or Monad.";
  return null;
}
