// Reown AppKit, used only as the WalletConnect option for EVM wallets. It is loaded on demand, in the browser,
// so no other page carries it. CUPA keeps its own injected-wallet path and its own ownership proof: AppKit supplies
// an EIP-1193 provider, and the same personal_sign challenge and server-side signature check apply.
// Disabled on purpose: email and social login (embedded wallets), on-ramp, swaps, and any send or pay feature.
// The project id is public configuration, NEXT_PUBLIC_PROJECT_ID. It carries no signing authority.
import { isProjectId } from "@/lib/walletconnect";

const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID;

export const walletConnectConfigured = () => isProjectId(PROJECT_ID);

let loading = null;

// Creates the AppKit instance once. Rejects when the project id is missing or malformed.
export function loadAppKit() {
  if (typeof window === "undefined") return Promise.reject(new Error("AppKit runs in the browser only."));
  if (!walletConnectConfigured()) return Promise.reject(new Error("WalletConnect is not configured."));
  loading ??= (async () => {
    const [{ createAppKit }, { EthersAdapter }, nets] = await Promise.all([
      import("@reown/appkit"),
      import("@reown/appkit-adapter-ethers"),
      import("@reown/appkit/networks"),
    ]);
    return createAppKit({
      adapters: [new EthersAdapter()],
      networks: [nets.mainnet, nets.base, nets.arbitrum, nets.polygon, nets.bsc, nets.monad],
      projectId: PROJECT_ID,
      metadata: {
        name: "CUPA",
        description: "Wallet security. CUPA never holds keys and never signs for you.",
        url: window.location.origin,
        icons: [`${window.location.origin}/brand/cupa-app-icon.svg`],
      },
      allowUnsupportedChain: false,
      themeMode: "light",
      themeVariables: { "--w3m-accent": "#5158dc" },
      features: { analytics: false, email: false, socials: false, onramp: false, swaps: false, send: false, history: false, receive: false, pay: false, legalCheckbox: false },
    });
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

// Opens the wallet list. Resolves with { address, chainId, providerType, provider } once a wallet connects,
// or rejects with an Error whose `code` is "MODAL_CLOSED" when the user closes the window first.
export async function connectWithWalletConnect() {
  const kit = await loadAppKit();
  const read = () => {
    const address = kit.getAddress("eip155");
    if (!kit.getIsConnectedState() || !address) return null;
    const provider = kit.getWalletProvider();
    // AppKit falls back to its default network when the wallet approved none of the configured ones.
    // The approved chains in the session are the truth, so a wallet that shares only an unsupported chain is not mistaken for Ethereum.
    const approved = (provider?.session?.namespaces?.eip155?.accounts ?? []).map((a) => Number(String(a).split(":")[1])).filter(Number.isFinite);
    const active = kit.getChainId();
    const chainId = approved.length && !approved.includes(Number(active)) ? approved[0] : active;
    return { address: address.toLowerCase(), chainId, providerType: kit.getWalletProviderType(), provider };
  };
  const existing = read();
  if (existing) return existing;
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      offA();
      offS();
      fn(v);
    };
    const offA = kit.subscribeAccount((a) => {
      const r = a?.isConnected ? read() : null;
      if (r) finish(resolve, r);
    }, "eip155");
    const offS = kit.subscribeState((s) => {
      if (s.open !== false || read()) return;
      // The window also closes when a wallet approves. Give the connection a moment to land before calling it a cancel.
      let waited = 0;
      const t = setInterval(() => {
        waited += 200;
        const r = read();
        if (done) return clearInterval(t);
        if (r) {
          clearInterval(t);
          finish(resolve, r);
        } else if (waited >= 3000) {
          clearInterval(t);
          finish(reject, Object.assign(new Error("The wallet window was closed."), { code: "MODAL_CLOSED" }));
        }
      }, 200);
    });
    kit.open({ view: "Connect", namespace: "eip155" }).catch((e) => finish(reject, e));
  });
}

// Restores the WalletConnect provider of an existing session, for example after a page reload. Null when there is none.
export async function currentWalletConnect() {
  if (!walletConnectConfigured()) return null;
  const kit = await loadAppKit();
  const address = kit.getAddress("eip155");
  if (!kit.getIsConnectedState() || !address) return null;
  return { address: address.toLowerCase(), chainId: kit.getChainId(), providerType: kit.getWalletProviderType(), provider: kit.getWalletProvider() };
}

export async function disconnectWalletConnect() {
  if (!walletConnectConfigured()) return;
  const kit = await loadAppKit();
  // A restored session can take a moment to attach after a page load, so wait briefly before ending it.
  for (let i = 0; i < 15 && !kit.getIsConnectedState(); i++) await new Promise((r) => setTimeout(r, 200));
  const provider = kit.getWalletProvider();
  await kit.disconnect("eip155").catch(() => {});
  // Make sure the relay session itself ends, so the wallet is told and no live session remains.
  if (provider?.session) await provider.disconnect?.().catch(() => {});
}
