"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { ResultSummary } from "@/components/ui/result-summary";
import { Status } from "@/components/ui/status";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet, apiRequest } from "@/lib/api";
import { tradeSummary } from "@/lib/result-summary";
import { SEVERITY_LABEL } from "@/lib/security";
import { reasonText, walletFailure } from "@/lib/wallets";
import { changeText, simulationHeadline, simulationUnavailableText } from "@/lib/simulation";

const TONE = { critical: "danger", high: "danger", medium: "warning", low: "info" };

function unavailableText(u, solana) {
  if (u.role === "simulation") return simulationUnavailableText(u, solana);
  if (u.role === "addresses") return "GoPlus has no address reputation check for Solana, so no address was checked.";
  if (u.role === "lookup_table") return `${u.address} could not be read: ${reasonText(u.reason)}`;
  return reasonText(u.reason);
}

const lamportsText = (l) => {
  const v = BigInt(l);
  const frac = (v % 1000000000n).toString().padStart(9, "0").replace(/0+$/, "");
  return `${(v / 1000000000n).toLocaleString("en-US")}${frac ? `.${frac}` : ""} SOL`;
};

// The instructions as read from the bytes, in order. Not simulated.
function SolanaDecoded({ d }) {
  return (
    <div className="space-y-2">
      <p className="text-fg">
        Solana {d.version === "legacy" ? "legacy" : `v${d.version}`} transaction, {d.instructions.length} instruction{d.instructions.length === 1 ? "" : "s"}
      </p>
      <p className="break-all text-fg-2">
        Fee payer <span className="font-mono text-xs">{d.feePayer}</span>
        {d.signers.length > 1 && <> · {d.signers.length} signers</>}
        {d.lookupTables.length > 0 && <> · {d.lookupTables.length} address lookup table{d.lookupTables.length === 1 ? "" : "s"}</>}
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-fg-2">
        {d.instructions.map((ix) => (
          <li key={ix.index} className="break-all">
            <span className="text-fg">{ix.programName ?? <span className="font-mono text-xs">{ix.programId ?? "Unresolved program"}</span>}</span>
            {": "}
            {ix.instruction ?? "not decoded"}
            {ix.instruction === "Transfer" && ix.args.lamports && <> {lamportsText(ix.args.lamports)} to <span className="font-mono text-xs">{ix.args.to}</span></>}
            {["Approve", "ApproveChecked"].includes(ix.instruction) && <> delegate <span className="font-mono text-xs">{ix.args.delegate}</span></>}
            {ix.instruction === "SetAuthority" && <> {ix.args.authorityType} to <span className="font-mono text-xs">{ix.args.newAuthority ?? "none"}</span></>}
          </li>
        ))}
      </ol>
      {d.outflows.length > 0 && (
        <div>
          <p className="text-fg">Moves out of your wallet, as written</p>
          <ul className="list-disc pl-5 text-fg-2">
            {d.outflows.map((o) => (
              <li key={o.instruction} className="break-all">
                {o.kind === "SOL" ? lamportsText(o.lamports) : `${o.amount} base units${o.mint ? ` of mint ${o.mint}` : ""}`} to <span className="font-mono text-xs">{o.to}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function SafeTrade() {
  const session = useSession();
  const verified = session.user?.verified === true;
  const [networks, setNetworks] = useState([]);
  const [form, setForm] = useState({ networkId: "solana-mainnet", to: "", value: "", data: "", transaction: "", wallet: "", from: "" });
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState(null);
  const [checks, setChecks] = useState(0);
  const resultRef = useRef(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      const r = await apiGet("/v1/networks");
      if (r.kind === "ok") setNetworks(r.data.items.filter((n) => ["evm", "solana"].includes(n.ecosystem)));
    })();
  }, []);

  // Bring a new result into view, so it is clear the page changed below the form.
  useEffect(() => {
    if (!checks || !resultRef.current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    resultRef.current.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    resultRef.current.focus({ preventScroll: true });
  }, [checks]);

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;
  const solana = networks.find((n) => n.id === form.networkId)?.ecosystem === "solana";

  async function submit(e) {
    e.preventDefault();
    setPending(true);
    setError(null);
    setResult(null);
    let body;
    if (solana) {
      body = { networkId: form.networkId, transaction: form.transaction.trim() };
      if (form.wallet.trim()) body.wallet = form.wallet.trim();
    } else {
      body = { networkId: form.networkId, to: form.to.trim() };
      if (form.value.trim()) body.value = form.value.trim();
      if (form.data.trim()) body.data = form.data.trim();
      if (form.from.trim()) body.from = form.from.trim();
    }
    const r = await apiRequest("POST", "/v1/safe-trade/check", { body, csrfToken: session.csrfToken, timeoutMs: 30000 });
    setPending(false);
    if (r.kind === "ok") {
      setResult(r.data);
      setChecks((n) => n + 1);
    } else setError(walletFailure(r, session, "The transaction could not be checked."));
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
          {solana ? (
            <>
              <div>
                <label htmlFor="st-tx" className="mb-1 block text-sm text-fg">
                  Serialized transaction
                </label>
                <textarea id="st-tx" value={form.transaction} onChange={set("transaction")} rows={5} spellCheck={false} placeholder="Base64 or base58, as the site passes it to your wallet" className="w-full rounded-md border border-border bg-surface-2 px-3 py-2 font-mono text-xs text-fg" />
              </div>
              <Field id="st-wallet" label="Your wallet address" hint="Optional. Without it, every signer is treated as your wallet." value={form.wallet} onChange={set("wallet")} autoComplete="off" spellCheck={false} />
            </>
          ) : (
            <>
              <Field id="st-to" label="To (contract or recipient)" value={form.to} onChange={set("to")} placeholder="0x…" autoComplete="off" spellCheck={false} required />
              <Field id="st-from" label="Your wallet address" hint="Optional. Needed to simulate the transaction." value={form.from} onChange={set("from")} placeholder="0x…" autoComplete="off" spellCheck={false} />
              <Field id="st-value" label="Value in wei" hint="Optional. Decimal or 0x hex. Leave empty for 0." value={form.value} onChange={set("value")} autoComplete="off" spellCheck={false} />
              <div>
                <label htmlFor="st-data" className="mb-1 block text-sm text-fg">
                  Data
                </label>
                <textarea id="st-data" value={form.data} onChange={set("data")} rows={4} spellCheck={false} placeholder="0x…" className="w-full rounded-md border border-border bg-surface-2 px-3 py-2 font-mono text-xs text-fg" />
              </div>
            </>
          )}
          <Button type="submit" variant="primary" disabled={pending || !(solana ? form.transaction.trim() : form.to.trim())}>
            {pending ? "Checking" : "Check transaction"}
          </Button>
          {error && <FormMessage>{error}</FormMessage>}
        </form>
      </Panel>

      {result && (
        <div ref={resultRef} tabIndex={-1} className="scroll-mt-6 outline-none">
        <Panel id="safe-trade-result" title={`What this transaction does on ${result.network.name}`} description={result.note}>
          <div className="space-y-4 text-sm">
            <ResultSummary summary={tradeSummary(result)} change={checks > 1 ? "Result updated for the transaction you just checked." : null} testId="st-summary" />
            <h3 className="border-t border-border-soft pt-4 text-[13px] font-semibold text-fg">The details</h3>
            {result.decoded.kind === "solana_transaction" ? (
              <SolanaDecoded d={result.decoded} />
            ) : (
            <div>
              <p className="text-fg">{result.decoded.function ? result.decoded.function.signature : result.decoded.kind === "native_transfer" ? "Plain transfer, no function call" : `Unknown function ${result.decoded.selector}`}</p>
              <ul className="mt-1 list-disc pl-5 text-fg-2">
                {result.decoded.facts.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </div>
            )}
            <section aria-label="Confirmed from the transaction data">
              <h3 className="font-medium text-fg">Confirmed from the transaction data</h3>
              {result.confirmed.length === 0 ? <p className="text-fg-2">Nothing risky was read from the data itself.</p> : result.confirmed.map((c, i) => (
                <div key={`${i}-${c.title}`} className="mt-2">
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
            {result.simulation && (
              <section aria-label="Simulation" data-testid="st-simulation">
                <h3 className="font-medium text-fg">Simulation</h3>
                <p className="mt-1"><Status tone={result.simulation.success ? "unavailable" : "warning"}>{simulationHeadline(result.simulation)}</Status></p>
                {result.simulation.error && <p className="mt-1 text-fg-2">Provider message: {result.simulation.error}</p>}
                {result.simulation.changes.length > 0 && (
                  <ul className="mt-2 space-y-1 text-fg-2">
                    {result.simulation.changes.map((c, i) => (
                      <li key={i}>{changeText(c)}</li>
                    ))}
                  </ul>
                )}
                {result.simulation.changes.length === 0 && result.simulation.ecosystem === "evm" && result.simulation.success && <p className="mt-1 text-fg-2">{result.simulation.changesUnavailable ? "Asset changes were not available, so what this moves is not shown." : "The provider listed no asset changes."}</p>}
                {result.simulation.unitsConsumed !== null && <p className="mt-1 text-xs text-fg-3">{result.simulation.ecosystem === "solana" ? "Compute units" : "Gas"}: {result.simulation.unitsConsumed.toLocaleString("en-US")}</p>}
                {result.simulation.logs.length > 0 && (
                  <details className="mt-2"><summary className="cursor-pointer text-fg-2">Program logs ({result.simulation.logs.length})</summary><pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all text-xs text-fg-3">{result.simulation.logs.join("\n")}</pre></details>
                )}
                <p className="mt-2 text-xs text-fg-3">{result.simulation.note} Source: {result.simulation.providerId}.</p>
              </section>
            )}
            <section aria-label="Unavailable checks">
              <h3 className="font-medium text-fg">Unavailable checks</h3>
              <ul className="mt-1 space-y-1">
                {result.unavailableChecks.map((u) => (
                  <li key={`${u.role}-${u.address}`}>
                    <Status tone="unavailable">{u.roleLabel}: {unavailableText(u, result.decoded.kind === "solana_transaction")}</Status>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </Panel>
        </div>
      )}
    </div>
  );
}
