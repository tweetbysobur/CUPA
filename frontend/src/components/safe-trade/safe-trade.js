"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet, apiRequest } from "@/lib/api";
import { SEVERITY_LABEL } from "@/lib/security";
import { reasonText, walletFailure } from "@/lib/wallets";

const TONE = { critical: "danger", high: "danger", medium: "warning", low: "info" };

function unavailableText(u) {
  if (u.role === "simulation") return "CUPA does not simulate transactions, so the exact outcome is not checked.";
  return reasonText(u.reason);
}

export function SafeTrade() {
  const session = useSession();
  const verified = session.user?.emailVerified === true;
  const [networks, setNetworks] = useState([]);
  const [form, setForm] = useState({ networkId: "ethereum", to: "", value: "", data: "" });
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      const r = await apiGet("/v1/networks");
      if (r.kind === "ok") setNetworks(r.data.items.filter((n) => n.ecosystem === "evm"));
    })();
  }, []);

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;

  async function submit(e) {
    e.preventDefault();
    setPending(true);
    setError(null);
    setResult(null);
    const body = { networkId: form.networkId, to: form.to.trim() };
    if (form.value.trim()) body.value = form.value.trim();
    if (form.data.trim()) body.data = form.data.trim();
    const r = await apiRequest("POST", "/v1/safe-trade/check", { body, csrfToken: session.csrfToken, timeoutMs: 30000 });
    setPending(false);
    if (r.kind === "ok") setResult(r.data);
    else setError(walletFailure(r, session, "The transaction could not be checked."));
  }

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <div className="space-y-4">
      <Panel id="safe-trade-form" title="Check a transaction" description="Paste the transaction your wallet or a site asks you to sign. CUPA decodes it and checks the addresses. It does not sign or send anything.">
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label htmlFor="st-network" className="mb-1 block text-sm text-fg">
              Network
            </label>
            <select id="st-network" value={form.networkId} onChange={set("networkId")} className="min-h-9 w-full rounded-md border border-border bg-surface-2 px-2 text-sm text-fg">
              {networks.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>
          <Field id="st-to" label="To (contract or recipient)" value={form.to} onChange={set("to")} placeholder="0x…" autoComplete="off" spellCheck={false} required />
          <Field id="st-value" label="Value in wei" hint="Optional. Decimal or 0x hex. Leave empty for 0." value={form.value} onChange={set("value")} autoComplete="off" spellCheck={false} />
          <div>
            <label htmlFor="st-data" className="mb-1 block text-sm text-fg">
              Data
            </label>
            <textarea id="st-data" value={form.data} onChange={set("data")} rows={4} spellCheck={false} placeholder="0x…" className="w-full rounded-md border border-border bg-surface-2 px-3 py-2 font-mono text-xs text-fg" />
          </div>
          <Button type="submit" variant="primary" disabled={pending || !form.to.trim()}>
            {pending ? "Checking" : "Check transaction"}
          </Button>
          {error && <FormMessage>{error}</FormMessage>}
        </form>
      </Panel>

      {result && (
        <Panel id="safe-trade-result" title={`What this transaction does on ${result.network.name}`} description={result.note}>
          <div className="space-y-4 text-sm">
            <div>
              <p className="text-fg">{result.decoded.function ? result.decoded.function.signature : result.decoded.kind === "native_transfer" ? "Plain transfer, no function call" : `Unknown function ${result.decoded.selector}`}</p>
              <ul className="mt-1 list-disc pl-5 text-fg-2">
                {result.decoded.facts.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </div>
            <section aria-label="Confirmed from the transaction data">
              <h3 className="font-medium text-fg">Confirmed from the transaction data</h3>
              {result.confirmed.length === 0 ? <p className="text-fg-2">Nothing risky was read from the data itself.</p> : result.confirmed.map((c) => (
                <div key={c.title} className="mt-2">
                  <Status tone={TONE[c.severity]}>{SEVERITY_LABEL[c.severity]}: {c.title}</Status>
                  <p className="text-fg-2">{c.note}</p>
                </div>
              ))}
            </section>
            <section aria-label="Potential risks">
              <h3 className="font-medium text-fg">Potential risks reported by providers</h3>
              {result.potentialRisks.length === 0 ? <p className="text-fg-2">None reported by the checks that completed.</p> : result.potentialRisks.map((p) => (
                <div key={`${p.role}-${p.title}`} className="mt-2">
                  <Status tone={TONE[p.severity]}>{p.roleLabel}: {p.title}</Status>
                  <p className="break-all font-mono text-xs text-fg-2">{p.address}</p>
                  <p className="text-fg-2">{p.note}</p>
                </div>
              ))}
            </section>
            <section aria-label="Checks with no issue detected">
              <h3 className="font-medium text-fg">No issue detected</h3>
              {result.noIssueDetected.length === 0 ? <p className="text-fg-2">No check completed without an issue.</p> : (
                <ul className="mt-1 space-y-1 text-fg-2">
                  {result.noIssueDetected.map((c) => (
                    <li key={`${c.role}-${c.address}`}>{c.roleLabel}: no issue in GoPlus data</li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-label="Unavailable checks">
              <h3 className="font-medium text-fg">Unavailable checks</h3>
              <ul className="mt-1 space-y-1">
                {result.unavailableChecks.map((u) => (
                  <li key={`${u.role}-${u.address}`}>
                    <Status tone="unavailable">{u.roleLabel}: {unavailableText(u)}</Status>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </Panel>
      )}
    </div>
  );
}
