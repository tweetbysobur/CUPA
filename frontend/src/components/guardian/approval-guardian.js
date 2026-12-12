"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { ResultSummary } from "@/components/ui/result-summary";
import { Status } from "@/components/ui/status";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet, apiRequest } from "@/lib/api";
import { currentWalletConnect } from "@/lib/appkit";
import { connectedAccounts, ensureChain, isUserRejection, provider, sendTransaction, setWalletConnectProvider } from "@/lib/evm-wallet";
import * as sol from "@/lib/solana-wallet";
import { actionStatus, allowanceText, APPROVAL_STATE, newIdempotencyKey, TERMINAL, unitsText } from "@/lib/guardian";
import { guardianSummary } from "@/lib/result-summary";
import { formatDateTime, reasonText, shortAddress, walletFailure } from "@/lib/wallets";

const SLOW = 30000;

function Row({ label, children }) {
  return (
    <div className="flex flex-col gap-1 py-2 text-sm sm:flex-row sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-fg-2">{label}</dt>
      <dd className="min-w-0 break-all font-mono text-xs text-fg sm:text-right">{children}</dd>
    </div>
  );
}

// Step 5 to 9 for one approval: preview, explicit confirmation, the user's wallet, verification.
function RevokeFlow({ approval, walletAddress, connector, onDone }) {
  const session = useSession();
  const key = useRef(newIdempotencyKey());
  const [action, setAction] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);

  const post = (path, body = {}) => apiRequest("POST", path, { body, csrfToken: session.csrfToken, timeoutMs: SLOW });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await post("/v1/actions/revocations", { approvalId: approval.id, idempotencyKey: key.current });
      if (cancelled) return;
      if (r.kind === "ok") setAction(r.data);
      else setMessage({ tone: "danger", text: walletFailure(r, session, "The revocation could not be prepared.") });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approval.id]);

  // Poll while CUPA checks the transaction on-chain.
  useEffect(() => {
    if (!action || TERMINAL.has(action.status) || !["submitted_by_owner", "verification_pending"].includes(action.status)) return;
    const t = setInterval(async () => {
      const r = await apiGet(`/v1/actions/${action.id}`);
      if (r.kind === "ok") {
        setAction(r.data);
        if (TERMINAL.has(r.data.status)) onDone?.();
      }
    }, 5000);
    return () => clearInterval(t);
  }, [action, onDone]);

  // Solana: a fresh unsigned Revoke from CUPA, signed and sent by the user's own wallet.
  async function openInSolanaWallet() {
    setMessage(null);
    const [w] = sol.discoverWallets();
    if (!w) return setMessage({ tone: "danger", text: "No Solana wallet was found. Open CUPA in a browser with your Solana wallet extension." });
    let account;
    try {
      setBusy(`Open ${w.name} and choose this address`);
      account = (await sol.connect(w)).find((a) => a.address === walletAddress);
    } catch {
      setBusy(null);
      return setMessage({ tone: "danger", text: "Your wallet did not connect. Nothing was sent." });
    }
    if (!account) {
      setBusy(null);
      return setMessage({ tone: "danger", text: `${w.name} did not share ${walletAddress}. Switch to that account and try again.` });
    }
    setBusy("Preparing a fresh transaction");
    const p = await post(`/v1/actions/${action.id}/present`);
    if (p.kind !== "ok") {
      setBusy(null);
      return setMessage({ tone: "danger", text: walletFailure(p, session, "The action could not be opened.") });
    }
    setAction(p.data);
    let signature;
    try {
      setBusy("Approve or reject the transaction in your wallet");
      signature = await sol.signAndSendTransaction(w, account, p.data.transaction.transactionBase64);
    } catch (err) {
      setBusy(null);
      if (sol.isUserRejection(err)) {
        const r = await post(`/v1/actions/${action.id}/reject`);
        if (r.kind === "ok") setAction(r.data);
        return setMessage({ tone: "info", text: "You rejected it in your wallet. Nothing was sent." });
      }
      return setMessage({ tone: "danger", text: "Your wallet did not send the transaction. Nothing was recorded as sent. You can try again or cancel." });
    }
    setBusy("Recording the transaction");
    const s = await post(`/v1/actions/${action.id}/submission`, { txHash: signature });
    setBusy(null);
    if (s.kind === "ok") setAction(s.data);
    else setMessage({ tone: "danger", text: `Your wallet sent transaction ${signature}, but CUPA could not record it. Keep this signature.` });
  }

  async function openInWallet() {
    setMessage(null);
    if (approval.kind === "delegate") return openInSolanaWallet();
    // Use the route that proved ownership. A WalletConnect session is restored by AppKit. If it has ended, the user reconnects.
    if (connector === "walletconnect") {
      const wc = await currentWalletConnect().catch(() => null);
      if (!wc) return setMessage({ tone: "danger", text: "Your WalletConnect session has ended. Reconnect this wallet in Wallet Intelligence, then try again. Nothing was sent." });
      setWalletConnectProvider(wc.provider);
    } else {
      setWalletConnectProvider(null);
    }
    if (!provider()) return setMessage({ tone: "danger", text: "No browser wallet was found. Open CUPA in a browser with your wallet extension." });
    // The wallet that will send must be the wallet that proved ownership.
    if (!(await connectedAccounts().catch(() => [])).includes(String(walletAddress).toLowerCase())) {
      return setMessage({ tone: "danger", text: `Your wallet is not on ${walletAddress}. Switch to that account in your wallet and try again. Nothing was sent.` });
    }
    setBusy("Opening in your wallet");
    const p = await post(`/v1/actions/${action.id}/present`);
    if (p.kind !== "ok") {
      setBusy(null);
      return setMessage({ tone: "danger", text: walletFailure(p, session, "The action could not be opened.") });
    }
    setAction(p.data);
    let hash;
    try {
      await ensureChain(p.data.transaction.chainId);
      setBusy("Approve or reject the transaction in your wallet");
      hash = await sendTransaction(p.data.transaction);
    } catch (err) {
      setBusy(null);
      if (isUserRejection(err)) {
        const r = await post(`/v1/actions/${action.id}/reject`);
        if (r.kind === "ok") setAction(r.data);
        return setMessage({ tone: "info", text: "You rejected it in your wallet. Nothing was sent." });
      }
      return setMessage({ tone: "danger", text: "Your wallet did not send the transaction. Nothing was recorded as sent. You can try again or cancel." });
    }
    setBusy("Recording the transaction");
    const s = await post(`/v1/actions/${action.id}/submission`, { txHash: hash });
    setBusy(null);
    if (s.kind === "ok") setAction(s.data);
    else setMessage({ tone: "danger", text: `Your wallet sent transaction ${hash}, but CUPA could not record it. Keep this hash.` });
  }

  async function cancel() {
    const r = await post(`/v1/actions/${action.id}/cancel`);
    if (r.kind === "ok") {
      setAction(r.data);
      onDone?.();
    } else setMessage({ tone: "danger", text: walletFailure(r, session, "The action could not be cancelled.") });
  }

  if (!action) return message ? <FormMessage tone={message.tone}>{message.text}</FormMessage> : <p role="status" className="text-sm text-fg-2">Reading the allowance on-chain and preparing the revocation</p>;

  const pv = action.preview;
  const st = actionStatus(action.status);
  const unsent = ["prepared", "presented"].includes(action.status);
  const solana = approval.kind === "delegate";
  return (
    <div className="mt-3 space-y-3 rounded-md border border-border bg-surface-2 p-4">
      <Status tone={st.tone}>{st.label}</Status>
      <dl className="divide-y divide-border">
        {solana ? (
          <>
            <Row label="Network">{pv.network.name} ({pv.network.cluster})</Row>
            <Row label="Program">{pv.program.name} {pv.program.id}</Row>
            <Row label="Instruction">{pv.function}</Row>
            <Row label="Token account">{pv.parameters.tokenAccount}</Row>
            <Row label="Mint">{pv.token.mint}</Row>
            <Row label="Delegate removed">{pv.parameters.delegate}</Row>
            <Row label="Delegated now">{unitsText(pv.currentDelegatedRaw, pv.decimals)} of {unitsText(pv.balanceRaw, pv.decimals)}, read at slot {pv.readAtSlot}</Row>
            <Row label="SOL sent">0</Row>
          </>
        ) : (
          <>
            <Row label="Network">{pv.network.name} (chain {pv.network.chainId})</Row>
            <Row label="Contract">{pv.target.address}</Row>
            <Row label="Function">{pv.function}</Row>
            <Row label="Spender">{pv.parameters.spender}</Row>
            <Row label="New allowance">0</Row>
            <Row label="Current allowance">{pv.currentAllowanceUnlimited ? "Unlimited" : `${pv.currentAllowanceRaw} base units`}, read at block {pv.allowanceReadAtBlock ?? "unknown"}</Row>
            <Row label="Coin sent">0</Row>
          </>
        )}
        <Row label="Estimated fee">Shown by your wallet</Row>
        {action.txHash && <Row label="Transaction">{action.txHash}</Row>}
      </dl>
      <p className="text-sm text-fg">{pv.expectedEffect}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-fg-2">
        {[...pv.warnings, ...pv.limitations].map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      {action.verificationNote && <p className="text-sm text-fg-2">{action.verificationNote}</p>}
      {unsent && (
        <>
          <label className="flex items-start gap-2 text-sm text-fg">
            <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>
              {solana
                ? "I checked the program, token account and delegate above. I want to revoke this delegate and pay the network fee."
                : "I checked the contract, function and spender above. I want to revoke this approval and pay the network fee."}
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" disabled={!confirmed || Boolean(busy)} onClick={openInWallet}>
              Open in my wallet
            </Button>
            <Button disabled={Boolean(busy)} onClick={cancel}>
              Cancel
            </Button>
            {busy && (
              <span role="status" className="text-sm text-fg-2">
                {busy}
              </span>
            )}
          </div>
        </>
      )}
      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
    </div>
  );
}

function ApprovalItem({ a, connected, walletAddress, connector, onDone }) {
  const [open, setOpen] = useState(false);
  const s = APPROVAL_STATE[a.state];
  return (
    <li className="py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 text-sm">
          {a.kind === "delegate" ? (
            <>
              <p className="text-fg">
                Token account <span className="font-mono text-xs text-fg-2">{shortAddress(a.token.address)}</span>
                {a.token.mint && (
                  <>
                    {" "}
                    · mint <span className="font-mono text-xs text-fg-2">{shortAddress(a.token.mint)}</span>
                  </>
                )}
              </p>
              <p className="text-fg-2">
                Delegate <span className="font-mono text-xs">{shortAddress(a.spender.address)}</span>
              </p>
            </>
          ) : (
            <>
              <p className="text-fg">
                {a.token.symbol ?? "Token"} <span className="font-mono text-xs text-fg-2">{shortAddress(a.token.address)}</span>
              </p>
              <p className="text-fg-2">
                Spender {a.spender.name ? `${a.spender.name} ` : ""}
                <span className="font-mono text-xs">{shortAddress(a.spender.address)}</span>
              </p>
            </>
          )}
          <p className="text-fg-2">
            <Status tone={s.tone}>{s.label}</Status> · {allowanceText(a)}
          </p>
          {a.openAction && <p className="text-fg-2">{actionStatus(a.openAction.status).label}</p>}
        </div>
        {a.state === "active" && connected && !open && (
          <Button onClick={() => setOpen(true)}>{a.openAction ? "Continue" : "Revoke"}</Button>
        )}
      </div>
      {open && <RevokeFlow approval={a} walletAddress={walletAddress} connector={connector} onDone={onDone} />}
    </li>
  );
}

export function ApprovalGuardian() {
  const session = useSession();
  const verified = session.user?.verified === true;
  const [wallets, setWallets] = useState(null);
  const [walletId, setWalletId] = useState(null);
  const [state, setState] = useState({ loading: false, data: null, error: null });

  useEffect(() => {
    if (!verified) return;
    (async () => {
      const r = await apiGet("/v1/wallets?limit=100");
      const list = r.kind === "ok" ? r.data.items.filter((w) => ["evm", "solana"].includes(w.ecosystem)) : [];
      setWallets(list);
      if (list.length) setWalletId(list[0].id);
    })();
  }, [verified]);

  const latest = useRef(0);
  const load = useCallback(async () => {
    if (!walletId) return;
    // Never show one wallet's approvals under another wallet's name while the new read runs,
    // and drop a slower answer for a wallet that is no longer selected.
    const n = ++latest.current;
    setState((s) => ({ loading: true, error: null, data: s.data?.walletId === walletId ? s.data : null }));
    const r = await apiGet(`/v1/wallets/${walletId}/guardian`, { timeoutMs: SLOW });
    if (n !== latest.current) return;
    if (r.kind === "ok") setState({ loading: false, data: r.data, error: null });
    else setState({ loading: false, data: null, error: walletFailure(r, session, "Approvals could not be loaded.") });
  }, [walletId, session]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;
  if (wallets === null) return <p role="status" className="text-sm text-fg-2">Loading wallets</p>;
  if (!wallets.length)
    return (
      <EmptyState title="No wallets yet">
        Add a Solana or EVM address in <Link href="/wallets" className="underline">Wallet Intelligence</Link>. Approval Guardian checks token account delegates on Solana and ERC-20 approvals on EVM networks.
      </EmptyState>
    );

  const d = state.data;
  const current = wallets.find((w) => w.id === walletId);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="guardian-wallet" className="text-sm text-fg-2">
          Wallet
        </label>
        <select id="guardian-wallet" value={walletId ?? ""} onChange={(e) => setWalletId(e.target.value)} className="min-h-9 max-w-full rounded-md border border-border bg-surface-2 px-2 text-sm text-fg">
          {wallets.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label ?? shortAddress(w.address)}
            </option>
          ))}
        </select>
        <Button onClick={load} disabled={state.loading}>
          Read again
        </Button>
      </div>
      {d && !d.connected && (
        <FormMessage tone="info">
          This wallet is watch-only. To revoke, open the wallet in <Link href={`/wallets/${d.walletId}`} className="underline">Wallet Intelligence</Link> and connect it with your {d.ecosystem === "solana" ? "Solana" : "browser"} wallet.
        </FormMessage>
      )}
      {state.error && <FormMessage>{state.error}</FormMessage>}
      {state.loading && !d && <p role="status" className="text-sm text-fg-2">{current?.ecosystem === "solana" ? "Reading token accounts and delegates on-chain" : "Reading approvals and on-chain allowances"}</p>}
      {d?.networks.length === 0 && <EmptyState title="No networks selected">Select a network for this wallet to check its approvals.</EmptyState>}
      {d?.networks.map((n) => (
        <Panel
          key={n.networkId}
          id={`guardian-${n.networkId}`}
          title={n.name}
          description={
            n.ecosystem === "solana"
              ? n.list.status === "unavailable"
                ? `The token accounts could not be read: ${reasonText(n.list.reason)} Nothing is shown as safe.`
                : `${n.list.tokenAccounts} token account${n.list.tokenAccounts === 1 ? "" : "s"} (SPL Token and Token-2022) read on-chain at slot ${n.list.slot}${n.list.retrievedAt ? `, ${formatDateTime(n.list.retrievedAt)}` : ""}. A delegate can move tokens from that account up to its delegated amount.`
              : n.list.status === "unavailable"
              ? `The approval list is unavailable: ${reasonText(n.list.reason)} Approvals CUPA saw before are still read on-chain.`
              : `Approvals listed by GoPlus${n.list.retrievedAt ? ` at ${formatDateTime(n.list.retrievedAt)}` : ""}. Each allowance is read on-chain${n.allowanceRead.status === "unavailable" ? `, but that read failed: ${reasonText(n.allowanceRead.reason)}` : ""}.`
          }
        >
          <div className="space-y-4">
            <ResultSummary
              summary={guardianSummary(n, { connected: d.connected, walletId: d.walletId })}
              onAction={state.loading ? null : load}
              actionLabel="Read again"
              testId="guardian-summary"
            />
            {n.items.length > 0 && (
              <div>
                <h3 className="text-[13px] font-semibold text-fg">{n.ecosystem === "solana" ? "Token accounts with a delegate" : "Approvals"}</h3>
                <ul className="mt-1 divide-y divide-border">
                  {n.items.map((a) => (
                    <ApprovalItem key={a.id} a={a} connected={d.connected} walletAddress={current?.address} connector={current?.connection?.connector} onDone={load} />
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Panel>
      ))}
    </div>
  );
}
