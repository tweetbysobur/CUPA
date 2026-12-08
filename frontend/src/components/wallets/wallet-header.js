"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { apiRequest } from "@/lib/api";
import { enabledSummary } from "@/lib/monitoring";
import { formatDateTime, walletFailure } from "@/lib/wallets";

function Row({ label, children }) {
  return (
    <div className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-fg-2">{label}</dt>
      <dd className="min-w-0 break-words text-fg sm:text-right">{children}</dd>
    </div>
  );
}

export function WalletHeader({ wallet, onChange }) {
  const session = useSession();
  const router = useRouter();
  const [mode, setMode] = useState(null); // null | "rename" | "remove"
  const [label, setLabel] = useState(wallet.label ?? "");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(null);
  const [copied, setCopied] = useState(false);
  const removeButton = useRef(null);

  // Closing the confirmation returns focus to the Remove button that opened it.
  function closeRemove() {
    setMode(null);
    requestAnimationFrame(() => removeButton.current?.focus());
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage({ tone: "danger", text: "The address could not be copied." });
    }
  }

  async function rename(e) {
    e.preventDefault();
    setPending(true);
    setMessage(null);
    const next = label.trim() ? label.trim() : null;
    const res = await apiRequest("PATCH", `/v1/wallets/${wallet.id}`, { body: { label: next }, csrfToken: session.csrfToken });
    setPending(false);
    if (res.kind === "ok") {
      onChange(res.data);
      setMode(null);
    } else {
      setMessage({ tone: "danger", text: walletFailure(res, session, "The label could not be saved.") });
    }
  }

  async function remove() {
    setPending(true);
    setMessage(null);
    const res = await apiRequest("DELETE", `/v1/wallets/${wallet.id}`, { csrfToken: session.csrfToken });
    if (res.kind === "ok") {
      router.push("/wallets");
      return;
    }
    setPending(false);
    setMessage({ tone: "danger", text: walletFailure(res, session, "The wallet could not be removed.") });
  }

  return (
    <Panel id="wallet-summary" title="Wallet">
      <dl className="-my-3 divide-y divide-border">
        <Row label="Address">
          <span className="flex flex-wrap items-center gap-3 sm:justify-end">
            <span className="break-all font-mono text-xs tabular-nums">{wallet.address}</span>
            <Button variant="ghost" onClick={copy} className="min-h-8 px-2 text-xs" aria-live="polite">
              {copied ? "Copied" : "Copy"}
            </Button>
          </span>
        </Row>
        <Row label="Type">{wallet.ecosystem === "evm" ? "EVM" : "Solana"} · {wallet.accessType === "connected" && wallet.connection?.status === "connected" ? "Connected" : "Watch-only"}</Row>
        <Row label="Networks">{wallet.networks.map((n) => n.name).join(", ")}</Row>
        <Row label="Monitoring">
          <a href="#monitoring" className="rounded hover:underline">
            <Status tone={wallet.networks.some((n) => n.monitoringEnabled) ? "info" : "unavailable"}>{enabledSummary(wallet.networks)}</Status>
          </a>
        </Row>
        <Row label="Added">{formatDateTime(wallet.createdAt)}</Row>
      </dl>

      <div className="mt-4 border-t border-border pt-4">
        {message && (
          <div className="mb-3">
            <FormMessage tone={message.tone}>{message.text}</FormMessage>
          </div>
        )}
        {mode === "rename" ? (
          <form onSubmit={rename} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field id="rename-label" label="Label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={64} hint="Leave empty to clear the label." className="flex-1" />
            <div className="flex gap-2">
              <Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving" : "Save"}</Button>
              <Button variant="ghost" onClick={() => setMode(null)} disabled={pending}>Cancel</Button>
            </div>
          </form>
        ) : mode === "remove" ? (
          <div
            role="alertdialog"
            aria-labelledby="remove-title"
            aria-describedby="remove-desc"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !pending) {
                e.stopPropagation();
                closeRemove();
              }
            }}
            className="rounded-md border border-danger/40 bg-surface-2 p-4">
            <p id="remove-title" className="text-sm font-medium text-fg">Remove this wallet?</p>
            <p id="remove-desc" className="mt-1 text-sm text-fg-2">
              It leaves your wallet list. CUPA keeps the record and its history, so this is not a permanent delete. You can add the same address again at any time.
            </p>
            <div className="mt-3 flex gap-2">
              <Button onClick={remove} disabled={pending} className="border-danger/60 text-danger">{pending ? "Removing" : "Remove wallet"}</Button>
              <Button variant="ghost" onClick={closeRemove} disabled={pending} autoFocus>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { setLabel(wallet.label ?? ""); setMode("rename"); }}>Rename</Button>
            <Button variant="ghost" ref={removeButton} onClick={() => setMode("remove")}>Remove</Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
