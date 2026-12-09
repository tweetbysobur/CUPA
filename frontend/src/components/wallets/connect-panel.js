"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { apiRequest } from "@/lib/api";
import { connectWithWalletConnect, disconnectWalletConnect, walletConnectConfigured } from "@/lib/appkit";
import { injectedProvider, isUserRejection, requestAccounts, signMessage, setWalletConnectProvider } from "@/lib/evm-wallet";
import { connectionProblem, connectorFor } from "@/lib/walletconnect";
import * as sol from "@/lib/solana-wallet";
import { formatDateTime, walletFailure } from "@/lib/wallets";

// Connects a watch-only wallet by proving control: the user signs a one-time
// message in their own wallet. Needed before CUPA can prepare a protective action.
// EVM uses the injected browser wallet, or WalletConnect through Reown AppKit. Solana uses the Wallet Standard.
// Every route ends in the same signed one-time message that the server checks. A connection alone proves nothing.
export function ConnectPanel({ wallet, onChange }) {
  const session = useSession();
  const [hasWallet, setHasWallet] = useState(null);
  const [step, setStep] = useState(null);
  const [message, setMessage] = useState(null);
  const connected = wallet.accessType === "connected" && wallet.connection?.status === "connected";

  useEffect(() => {
    const t = setTimeout(() => setHasWallet(wallet.ecosystem === "solana" ? sol.discoverWallets().length > 0 : Boolean(injectedProvider())), 0);
    return () => clearTimeout(t);
  }, [wallet.ecosystem]);

  if (!["evm", "solana"].includes(wallet.ecosystem)) return null;
  const solana = wallet.ecosystem === "solana";
  const wcAvailable = walletConnectConfigured();

  async function connectSolana() {
    const [w] = sol.discoverWallets();
    if (!w) return setMessage({ tone: "danger", text: "No Solana wallet was found in this browser." });
    setStep(`Open ${w.name} and choose this address`);
    const account = (await sol.connect(w)).find((a) => a.address === wallet.address);
    if (!account) return setMessage({ tone: "danger", text: `${w.name} did not share ${wallet.address}. Switch to that account in your wallet and try again.` });
    setStep("Preparing the message");
    const c = await apiRequest("POST", `/v1/wallets/${wallet.id}/ownership/challenge`, { body: {}, csrfToken: session.csrfToken });
    if (c.kind !== "ok") return setMessage({ tone: "danger", text: walletFailure(c, session, "The message could not be prepared.") });
    setStep("Sign the message in your wallet");
    const signature = await sol.signMessage(w, account, c.data.message);
    setStep("Checking the signature");
    const v = await apiRequest("POST", `/v1/wallets/${wallet.id}/ownership/verify`, {
      body: { challengeId: c.data.challengeId, signature, connector: "wallet_standard" },
      csrfToken: session.csrfToken,
    });
    if (v.kind !== "ok") return setMessage({ tone: "danger", text: walletFailure(v, session, "The signature could not be checked.") });
    const r = await apiRequest("GET", `/v1/wallets/${wallet.id}`);
    if (r.kind === "ok") onChange(r.data);
    setMessage({ tone: "success", text: "Wallet connected. You can now prepare delegate revocations in Approval Guardian." });
  }

  // WalletConnect: AppKit shows the wallet list and QR code. The address and network are checked before anything is
  // signed. Nothing is signed or sent until the same ownership message is approved in the wallet.
  async function connectWalletConnect() {
    setMessage(null);
    try {
      setStep("Choose your wallet in the window that opened");
      const conn = await connectWithWalletConnect();
      const problem = connectionProblem({ address: conn.address, chainId: conn.chainId, wallet });
      if (problem) {
        await disconnectWalletConnect().catch(() => {});
        setWalletConnectProvider(null);
        return setMessage({ tone: "danger", text: problem });
      }
      setWalletConnectProvider(conn.provider);
      setStep("Preparing the message");
      const c = await apiRequest("POST", `/v1/wallets/${wallet.id}/ownership/challenge`, { body: {}, csrfToken: session.csrfToken });
      if (c.kind !== "ok") return setMessage({ tone: "danger", text: walletFailure(c, session, "The message could not be prepared.") });
      setStep("Sign the message in your wallet");
      const signature = await signMessage(c.data.message, wallet.address.toLowerCase());
      setStep("Checking the signature");
      const v = await apiRequest("POST", `/v1/wallets/${wallet.id}/ownership/verify`, {
        body: { challengeId: c.data.challengeId, signature, connector: connectorFor(conn.providerType) },
        csrfToken: session.csrfToken,
      });
      if (v.kind !== "ok") {
        await disconnectWalletConnect().catch(() => {});
        setWalletConnectProvider(null);
        return setMessage({ tone: "danger", text: walletFailure(v, session, "The signature could not be checked.") });
      }
      const w = await apiRequest("GET", `/v1/wallets/${wallet.id}`);
      if (w.kind === "ok") onChange(w.data);
      setMessage({ tone: "success", text: "Wallet connected. You can now prepare revocations in Approval Guardian." });
    } catch (err) {
      setWalletConnectProvider(null);
      await disconnectWalletConnect().catch(() => {});
      setMessage({
        tone: err?.code === "MODAL_CLOSED" ? "info" : "danger",
        text: err?.code === "MODAL_CLOSED" ? "The wallet window was closed. Nothing changed." : isUserRejection(err) ? "You declined in your wallet. Nothing changed." : "Your wallet did not complete the request. Nothing changed.",
      });
    } finally {
      setStep(null);
    }
  }

  async function connect() {
    setMessage(null);
    setWalletConnectProvider(null);
    if (solana) {
      try {
        await connectSolana();
      } catch (err) {
        setMessage({ tone: "danger", text: sol.isUserRejection(err) ? "You declined in your wallet. Nothing changed." : "Your wallet did not complete the request. Nothing changed." });
      } finally {
        setStep(null);
      }
      return;
    }
    try {
      setStep("Open your wallet and choose this address");
      const accounts = await requestAccounts();
      if (!accounts.includes(wallet.address.toLowerCase())) {
        setMessage({ tone: "danger", text: `Your wallet did not share ${wallet.address}. Switch to that account in your wallet and try again.` });
        return;
      }
      setStep("Preparing the message");
      const c = await apiRequest("POST", `/v1/wallets/${wallet.id}/ownership/challenge`, { body: {}, csrfToken: session.csrfToken });
      if (c.kind !== "ok") return setMessage({ tone: "danger", text: walletFailure(c, session, "The message could not be prepared.") });
      setStep("Sign the message in your wallet");
      const signature = await signMessage(c.data.message, wallet.address.toLowerCase());
      setStep("Checking the signature");
      const v = await apiRequest("POST", `/v1/wallets/${wallet.id}/ownership/verify`, {
        body: { challengeId: c.data.challengeId, signature, connector: "injected" },
        csrfToken: session.csrfToken,
      });
      if (v.kind !== "ok") return setMessage({ tone: "danger", text: walletFailure(v, session, "The signature could not be checked.") });
      const w = await apiRequest("GET", `/v1/wallets/${wallet.id}`);
      if (w.kind === "ok") onChange(w.data);
      setMessage({ tone: "success", text: "Wallet connected. You can now prepare revocations in Approval Guardian." });
    } catch (err) {
      setMessage({ tone: "danger", text: isUserRejection(err) ? "You declined in your wallet. Nothing changed." : "Your wallet did not complete the request. Nothing changed." });
    } finally {
      setStep(null);
    }
  }

  async function disconnect() {
    setMessage(null);
    const r = await apiRequest("POST", `/v1/wallets/${wallet.id}/disconnect`, { body: {}, csrfToken: session.csrfToken });
    if (r.kind === "ok") {
      // End the WalletConnect session too, so no live session outlives the CUPA connection.
      if (wallet.connection?.connector === "walletconnect") {
        setWalletConnectProvider(null);
        await disconnectWalletConnect().catch(() => {});
      }
      onChange(r.data);
    }
    else setMessage({ tone: "danger", text: walletFailure(r, session, "The wallet could not be disconnected.") });
  }

  return (
    <Panel
      id="connection"
      title="Wallet connection"
      description="Connecting proves you control this address. You sign a message; it sends no transaction and costs no fee."
    >
      <div className="space-y-3 text-sm">
        {connected ? (
          <>
            <Status tone="success">Connected with {solana ? "a Solana wallet" : wallet.connection?.connector === "walletconnect" ? "WalletConnect" : "a browser wallet"} since {formatDateTime(wallet.connection.connectedAt)}</Status>
            <div>
              <Button onClick={disconnect}>Disconnect</Button>
            </div>
          </>
        ) : (
          <>
            <Status tone="unavailable">Watch-only. CUPA can read this wallet but cannot prepare protective actions for it.</Status>
            {hasWallet === false && (!wcAvailable || solana) && (
              <p className="text-fg-2">
                {solana
                  ? "No Solana wallet was found in this browser. Connecting needs a wallet extension that supports the Wallet Standard, such as Phantom, Solflare or Backpack."
                  : "No browser wallet was found in this browser, and WalletConnect is not configured, so connecting needs a browser wallet extension."}
              </p>
            )}
            {(hasWallet || (wcAvailable && !solana)) && (
              <div className="flex flex-wrap items-center gap-3">
                {hasWallet && (
                  <Button variant="primary" onClick={connect} disabled={Boolean(step)}>
                    {solana ? "Connect with Solana wallet" : "Connect with browser wallet"}
                  </Button>
                )}
                {wcAvailable && !solana && (
                  <Button variant={hasWallet ? "ghost" : "primary"} onClick={connectWalletConnect} disabled={Boolean(step)}>
                    Connect with WalletConnect
                  </Button>
                )}
                {step && (
                  <span role="status" className="text-fg-2">
                    {step}
                  </span>
                )}
              </div>
            )}
          </>
        )}
        {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
      </div>
    </Panel>
  );
}
