"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import { SUPPORTED_NETWORKS } from "@/lib/networks";

// The quick scan runs on every network, Solana first. Solana is read on-chain (token account
// delegates and mint authorities). EVM uses GoPlus's address reputation and approval index.
const SCAN_NETWORKS = SUPPORTED_NETWORKS;
const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
const SOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ecosystemOf = (id) => SCAN_NETWORKS.find((n) => n.id === id)?.ecosystem;
const SHOWN = 8;
const TONE = { critical: "bg-danger", high: "bg-danger", medium: "bg-warning", low: "bg-info", informational: "bg-unavailable" };
const REASON = {
  rate_limited: "the data provider is busy",
  provider_timeout: "the data provider took too long",
  missing_data: "the data provider returned no usable signals",
  unsupported_network: "it is not available on this network",
};
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const why = (c) => REASON[c.unavailableReason] ?? "the data provider could not be reached";

function Dot({ tone }) {
  return <span aria-hidden="true" className={`mt-[7px] size-2 shrink-0 rounded-full ${tone}`} />;
}

function Reputation({ check }) {
  if (check.status === "unavailable") return <Line tone="bg-unavailable" text={`Address reputation could not be checked, because ${why(check)}. That is not a sign of safety.`} />;
  if (check.outcome === "potential_risk") return <Line tone={TONE[check.severity]} text={check.title} note={check.uncertaintyNote} />;
  return <Line tone="bg-success" text="GoPlus reports no risk flags for this address." />;
}

function Line({ tone, text, note }) {
  return (
    <div className="flex gap-2.5">
      <Dot tone={tone} />
      <div className="min-w-0">
        <p className="text-[14px] text-[var(--landing-ink)]">{text}</p>
        {note && <p className="mt-0.5 text-[13px] text-[var(--landing-slate)]">{note}</p>}
      </div>
    </div>
  );
}

function Summary({ cells, blank }) {
  return (
    <dl className="grid grid-cols-3 gap-2">
      {cells.map(([label, n]) => (
        <div key={label} className="rounded-xl border border-[var(--landing-line)] px-3 py-2.5">
          <dt className="text-[12px] text-[var(--landing-slate)]">{label}</dt>
          <dd className="num mt-0.5 text-[20px] font-semibold text-[var(--landing-ink)]">{blank ? "–" : n}</dd>
        </div>
      ))}
    </dl>
  );
}

function SolanaResult({ r }) {
  const s = r.summary;
  const rest = r.delegates.length - SHOWN;
  return (
    <div className="lp-in mt-5 space-y-5 border-t border-[var(--landing-line)] pt-5" aria-live="polite">
      <p className="text-[13px] text-[var(--landing-slate)]">
        <span className="num">{short(r.address)}</span> on {r.network.name}
      </p>
      <Summary blank={!!r.accountList} cells={[["Token accounts", s.accounts], ["Delegated", s.delegated], ["Risky tokens", s.riskyTokens]]} />

      {r.accountList ? (
        <Line tone="bg-unavailable" text={`Token accounts could not be read, because ${why(r.accountList)}. That is not a sign of safety. Try again in a minute.`} />
      ) : (
        <>
          {s.delegated === 0 ? (
            <Line tone="bg-success" text="No token account has a delegate, so no other address can move these tokens for you." />
          ) : (
            <ul className="space-y-3">
              {r.delegates.slice(0, SHOWN).map((d) => (
                <li key={d.tokenAccount} className="rounded-xl border border-[var(--landing-line)] p-3">
                  <Line tone={TONE[d.severity] ?? "bg-unavailable"} text={d.title ?? "Not enough data to check this token account."} />
                </li>
              ))}
              {rest > 0 && <li className="text-[13px] text-[var(--landing-slate)]">{rest} more token accounts. Add this address to your account to see them all.</li>}
            </ul>
          )}
          {r.tokens.length === 0 ? (
            <Line tone="bg-success" text="No held token lets another address move or pause your balance." />
          ) : (
            <ul className="space-y-3">
              {r.tokens.slice(0, SHOWN).map((t) => (
                <li key={t.token.address} className="rounded-xl border border-[var(--landing-line)] p-3">
                  <Line tone={TONE[t.severity]} text={t.title} />
                </li>
              ))}
            </ul>
          )}
          {s.tokenNotes > 0 && (
            <p className="text-[13px] text-[var(--landing-slate)]">
              {s.tokenNotes} held {s.tokenNotes === 1 ? "token has" : "tokens have"} a lower-level note, such as a freeze authority. Add this address to your account to see them.
            </p>
          )}
        </>
      )}

      <p className="text-[13px] leading-relaxed text-[var(--landing-slate)]">
        Read on-chain just now. Address reputation is not checked on Solana, no score is given and nothing is saved.
      </p>
    </div>
  );
}

function Result({ r }) {
  if (r.ecosystem === "solana") return <SolanaResult r={r} />;
  const rest = r.approvals.length - SHOWN;
  return (
    <div className="lp-in mt-5 space-y-5 border-t border-[var(--landing-line)] pt-5" aria-live="polite">
      <p className="text-[13px] text-[var(--landing-slate)]">
        <span className="num">{short(r.address)}</span> on {r.network.name}
      </p>
      <Summary blank={!!r.approvalList} cells={[["Approvals", r.summary.approvals], ["Flagged", r.summary.flagged], ["Unlimited", r.summary.unlimited]]} />

      <Reputation check={r.reputation} />

      {r.approvalList ? (
        <Line tone="bg-unavailable" text={`Token approvals could not be checked, because ${why(r.approvalList)}. Try again in a minute.`} />
      ) : r.approvals.length === 0 ? (
        <Line tone="bg-unavailable" text="GoPlus lists no token approvals for this address. Its index may miss some, so this is not proof there are none." />
      ) : (
        <ul className="space-y-3">
          {r.approvals.slice(0, SHOWN).map((a) => (
            <li key={`${a.token.address}|${a.spender.address}`} className="rounded-xl border border-[var(--landing-line)] p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="text-[14px] font-medium text-[var(--landing-ink)]">
                  {a.token.symbol ?? short(a.token.address)} <span className="font-normal text-[var(--landing-slate)]">to</span> {a.spender.name ?? <span className="num">{short(a.spender.address)}</span>}
                </p>
                <p className="num text-[13px] text-[var(--landing-slate)]">{a.unlimited ? "Unlimited" : a.amountAsReported ?? "–"}</p>
              </div>
              {a.outcome === "potential_risk" ? (
                <div className="mt-2">
                  <Line tone={TONE[a.severity]} text={a.title.replace(/^Approval of [^:]+: /, "")} />
                </div>
              ) : (
                <p className="mt-1.5 text-[13px] text-[var(--landing-slate)]">{a.status === "unavailable" ? "Not enough data to check this approval." : "No risk signals reported."}</p>
              )}
            </li>
          ))}
          {rest > 0 && <li className="text-[13px] text-[var(--landing-slate)]">{rest} more approvals. Add this address to your account to see them all.</li>}
        </ul>
      )}

      <p className="text-[13px] leading-relaxed text-[var(--landing-slate)]">
        Based on GoPlus&apos;s data. Allowances were not read on-chain, no score is given and nothing is saved.
      </p>
    </div>
  );
}

// Paste an address, pick a network, see its approvals and reputation. No account needed.
export function QuickScan() {
  const [network, setNetwork] = useState(SCAN_NETWORKS[0].id);
  const [address, setAddress] = useState("");
  const [state, setState] = useState({ status: "idle" });

  async function scan(e) {
    e.preventDefault();
    const a = address.trim();
    const solana = ecosystemOf(network) === "solana";
    if (solana ? !SOL_RE.test(a) : !EVM_RE.test(a)) {
      setState({ status: "error", message: solana ? "Enter a Solana address, or pick an EVM network for a 0x address." : "Enter an EVM address: 0x followed by 40 letters and numbers." });
      return;
    }
    setState({ status: "loading" });
    try {
      const res = await fetch(`/api/v1/scan/${network}/${a}`, { headers: { Accept: "application/json" } });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.data) return setState({ status: "done", result: body.data });
      if (res.status === 429) {
        const mins = Math.max(1, Math.ceil((body?.error?.details?.retryAfterSeconds ?? 600) / 60));
        return setState({ status: "error", message: `You have used the quick scans for now. Try again in ${mins} minutes, or create an account.` });
      }
      const own = res.status < 500 ? body?.error?.message : null;
      setState({ status: "error", message: own ?? "The scan could not run just now. Try again in a minute." });
    } catch {
      setState({ status: "error", message: "The scan could not run just now. Check your connection and try again." });
    }
  }

  return (
    <div className="rounded-2xl border border-[var(--landing-line)] bg-surface p-5 shadow-[0_1px_2px_rgba(43,49,144,0.06)] sm:p-6">
      <form onSubmit={scan} className="space-y-3">
        <label htmlFor="scan-address" className="block text-[14px] font-medium text-[var(--landing-ink)]">
          Wallet address
        </label>
        <input
          id="scan-address"
          value={address}
          onChange={(e) => {
            const v = e.target.value;
            setAddress(v);
            // A pasted address picks its own kind of network: 0x moves to Ethereum, base58 to Solana.
            const t = v.trim();
            if (EVM_RE.test(t) && ecosystemOf(network) !== "evm") setNetwork("ethereum");
            else if (SOL_RE.test(t) && ecosystemOf(network) !== "solana") setNetwork("solana-mainnet");
          }}
          placeholder="Solana or 0x… address"
          autoComplete="off"
          spellCheck={false}
          inputMode="text"
          className="num h-12 w-full rounded-lg border border-[var(--landing-line)] bg-surface px-3.5 text-[15px] text-[var(--landing-ink)] outline-none transition-colors placeholder:text-[var(--landing-slate)]/60 focus:border-brand"
        />
        <div className="flex flex-col gap-3 sm:flex-row">
          <label htmlFor="scan-network" className="sr-only">
            Network
          </label>
          <select
            id="scan-network"
            value={network}
            onChange={(e) => setNetwork(e.target.value)}
            className="h-12 rounded-lg border border-[var(--landing-line)] bg-surface px-3 text-[15px] text-[var(--landing-ink)] outline-none focus:border-brand sm:w-[200px]"
          >
            {SCAN_NETWORKS.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={state.status === "loading"}
            className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-brand px-5 text-[15px] font-medium text-on-brand transition-colors hover:bg-brand-strong disabled:opacity-70"
          >
            <Icon name="threat" className="size-4" />
            {state.status === "loading" ? "Scanning…" : "Scan for threats"}
          </button>
        </div>
      </form>
      {state.status === "error" && (
        <p role="alert" className="mt-4 text-[14px] text-danger">
          {state.message}
        </p>
      )}
      {state.status === "done" && <Result r={state.result} />}
      {state.status === "done" && (
        <Link href="/sign-up" className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-lg border border-[var(--landing-line)] text-[15px] font-medium text-brand-strong transition-colors hover:bg-brand-soft">
          Watch this address with an account
        </Link>
      )}
    </div>
  );
}
