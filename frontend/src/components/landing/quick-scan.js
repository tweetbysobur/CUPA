"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import { SUPPORTED_NETWORKS } from "@/lib/networks";

// The quick scan runs on every network, Solana first. It takes a wallet, a token or contract address,
// or a transaction, and the server says which one it was. Solana is read on-chain (token account
// delegates, mint authorities, transactions). EVM transactions and contract code are read on-chain;
// address reputation, approvals and token reports come from GoPlus.
const SCAN_NETWORKS = SUPPORTED_NETWORKS;
const EVM_RE = /^0x([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/;
const SOL_RE = /^([1-9A-HJ-NP-Za-km-z]{32,44}|[1-9A-HJ-NP-Za-km-z]{64,88})$/;
const networkOf = (id) => SCAN_NETWORKS.find((n) => n.id === id);
const ecosystemOf = (id) => networkOf(id)?.ecosystem;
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

function Dot({ tone, className = "mt-[7px]" }) {
  return <span aria-hidden="true" className={`${className} size-2 shrink-0 rounded-full ${tone}`} />;
}

// Raw integer units as a readable amount: 1500000000 with 9 decimals reads 1.5.
function units(raw, decimals) {
  if (raw === null || raw === undefined || decimals === null || decimals === undefined) return null;
  let n;
  try {
    n = BigInt(raw);
  } catch {
    return null;
  }
  const base = 10n ** BigInt(decimals);
  const whole = (n / base).toLocaleString("en-US");
  const frac = (n % base).toString().padStart(Number(decimals), "0").slice(0, 6).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

const explorerLink = (r, path) => {
  const ex = networkOf(r.network.id)?.explorer;
  return ex ? { name: ex.name, href: `${ex.url}/${path}` } : null;
};

// How serious a check is: 3 high, 2 to review, 1 a note, 0 nothing, null when it could not run.
const LEVEL = { critical: 3, high: 3, medium: 2, low: 1, informational: 0 };
const levelOf = (c) => (c.status === "unavailable" ? null : c.outcome === "potential_risk" || c.outcome === "confirmed_finding" ? LEVEL[c.severity] ?? 0 : 0);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// One line that sums up every check above the facts. The worst finding decides it.
function verdictOf(levels) {
  const high = levels.filter((l) => l === 3).length;
  const review = levels.filter((l) => l === 2).length;
  const notes = levels.filter((l) => l === 1).length;
  if (high) return { tone: "bg-danger", text: plural(high, "high-risk flag", "high-risk flags") };
  if (review) return { tone: "bg-warning", text: plural(review, "flag to review", "flags to review") };
  if (levels.some((l) => l === null)) return { tone: "bg-unavailable", text: "Some checks could not run" };
  if (notes) return { tone: "bg-info", text: `No serious flags, ${plural(notes, "note", "notes")}` };
  return { tone: "bg-success", text: "No risk flags found" };
}

function Reputation({ check }) {
  if (check.status === "unavailable") return <Line tone="bg-unavailable" text={`Address reputation could not be checked, because ${why(check)}. That is not a sign of safety.`} />;
  if (check.outcome === "potential_risk") return <Line tone={TONE[check.severity]} text={check.title} note={check.uncertaintyNote} />;
  return <Line tone="bg-success" text="GoPlus reports no risk flags for this address." />;
}

// Addresses inside a sentence use the figures font, so Inter never draws 0x as a times sign.
const ADDRESS = /(0x[0-9a-fA-F]{8,}|[1-9A-HJ-NP-Za-km-z]{32,44})/;
function withAddresses(text) {
  if (typeof text !== "string") return text;
  return text.split(ADDRESS).map((part, i) => (i % 2 ? <span key={i} className="num break-all">{part}</span> : part));
}

function Line({ tone, text, note }) {
  return (
    <div className="flex gap-2.5">
      <Dot tone={tone} />
      <div className="min-w-0">
        <p className="text-[14px] text-[var(--landing-ink)]">{text}</p>
        {note && <p className="mt-0.5 break-words text-[13px] text-[var(--landing-slate)]">{withAddresses(note)}</p>}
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

// The top of every result: what was scanned and where, the verdict, and the full address or hash.
function Heading({ r, verdict, link }) {
  const what = {
    transaction: "Transaction",
    token: "token",
    contract: r.contract?.isToken ? "token contract" : "Contract",
    wallet: r.kindChecked === false ? "Address" : "Wallet",
  }[r.kind ?? "wallet"];
  const symbol = r.report?.symbol;
  const label = r.kind === "token" || (r.kind === "contract" && r.contract?.isToken) ? (symbol ? `${symbol} ${what}` : what[0].toUpperCase() + what.slice(1)) : what;
  return (
    <header className="space-y-2">
      <p className="text-[13px] text-[var(--landing-slate)]">
        <span className="font-medium text-[var(--landing-ink)]">{label}</span> on {r.network.name}
      </p>
      {verdict && (
        <p className="flex items-center gap-2.5 font-display text-[20px] font-semibold leading-tight tracking-[-0.01em] text-[var(--landing-ink)]">
          <Dot tone={verdict.tone} className="" />
          {verdict.text}
        </p>
      )}
      <p className="num break-all text-[13px] leading-relaxed text-[var(--landing-slate)]">{r.hash ?? r.address}</p>
      {link && (
        <a href={link.href} target="_blank" rel="noopener noreferrer" className="inline-block text-[13px] font-medium text-brand-strong underline-offset-4 hover:underline">
          View on {link.name}
        </a>
      )}
      {r.kindChecked === false && <p className="text-[13px] text-[var(--landing-slate)]">CUPA could not tell whether this is a wallet or a {r.ecosystem === "solana" ? "token" : "contract"}, so it was checked as a wallet.</p>}
    </header>
  );
}

// Facts read like a document: label on the left, the value in full on the right.
function Facts({ rows }) {
  return (
    <dl className="divide-y divide-[var(--landing-line)] border-y border-[var(--landing-line)]">
      {rows.filter(Boolean).map(([label, value]) => (
        <div key={label} className="grid grid-cols-[104px_1fr] gap-3 py-2.5 sm:grid-cols-[136px_1fr]">
          <dt className="text-[13px] text-[var(--landing-slate)]">{label}</dt>
          <dd className="num min-w-0 break-all text-[14px] text-[var(--landing-ink)]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const Addresses = ({ list }) => (list.length ? list.map((a) => <span key={a} className="block">{a}</span>) : "–");
const Status = ({ ok, text }) => (
  <span className="inline-flex items-center gap-2 font-sans">
    <Dot tone={ok ? "bg-success" : "bg-danger"} className="" />
    {text}
  </span>
);

function Checks({ children }) {
  return <div className="space-y-3">{children}</div>;
}

function Footnote({ children }) {
  return <p className="text-[13px] leading-relaxed text-[var(--landing-slate)]">{children}</p>;
}

function Shell({ children }) {
  return (
    <div className="lp-in mt-5 space-y-5 border-t border-[var(--landing-line)] pt-5" aria-live="polite">
      {children}
    </div>
  );
}

function TokenReport({ check }) {
  if (check.status === "unavailable") return <Line tone="bg-unavailable" text={`The GoPlus token report could not be read, because ${why(check)}. That is not a sign of safety.`} />;
  if (check.outcome === "potential_risk") return <Line tone={TONE[check.severity]} text={check.title} note={check.uncertaintyNote} />;
  return <Line tone="bg-success" text="GoPlus reports no token risk flags, such as a honeypot, hidden owner or sell block." />;
}

function TransactionResult({ r }) {
  const solana = r.ecosystem === "solana";
  const link = explorerLink(r, `tx/${r.hash}`);
  if (r.lookup.status !== "available") {
    const unavailable = r.lookup.status === "unavailable";
    return (
      <Shell>
        <Heading r={r} verdict={{ tone: "bg-unavailable", text: unavailable ? "Could not read this transaction" : "Transaction not found" }} />
        <Footnote>
          {unavailable
            ? `The transaction could not be read, because ${why({ unavailableReason: r.lookup.reason })}. Try again in a minute.`
            : `${r.network.name} has no transaction with this ${solana ? "signature" : "hash"}. If it is on another network, pick that network and scan again.`}
        </Footnote>
      </Shell>
    );
  }
  const currency = networkOf(r.network.id)?.currency ?? "";
  const failed = r.executionStatus === "reverted" || r.executionStatus === "failed";
  const pending = r.executionStatus === "pending";
  const unknownStatus = r.executionStatus === "unknown";
  const status = pending ? <span className="font-sans">Pending, no receipt yet</span> : unknownStatus ? <span className="font-sans">Mined, result unknown</span> : <Status ok={!failed} text={failed ? (solana ? "Failed" : "Reverted") : "Succeeded"} />;
  const amount = !solana && r.valueWei && r.valueWei !== "0" ? units(r.valueWei, 18) : null;
  const rows = solana
    ? [
        ["Status", status],
        ["Fee", r.feeLamports === null ? "–" : `${units(String(r.feeLamports), 9)} SOL`],
        ["Signed by", <Addresses key="s" list={r.signers} />],
        ["Programs", <Addresses key="p" list={r.programs} />],
        ["Instructions", r.instructionCount],
        ["Slot", r.slot === null ? "–" : Number(r.slot).toLocaleString("en-US")],
        r.blockTime && ["Time", `${r.blockTime.slice(0, 16).replace("T", " ")} UTC`],
      ]
    : [
        ["Status", status],
        ["From", r.from],
        ["To", r.to ?? <span className="font-sans">New contract</span>],
        r.decoded?.function?.name && ["Call", r.decoded.function.name],
        ["Block", r.blockNumber === null || r.blockNumber === undefined ? "–" : Number(r.blockNumber).toLocaleString("en-US")],
      ];
  return (
    <Shell>
      <Heading r={r} verdict={verdictOf(r.findings.map((f) => LEVEL[f.severity] ?? 0))} link={link} />
      {amount && (
        <div>
          <p className="text-[13px] text-[var(--landing-slate)]">Value sent</p>
          <p className="num mt-0.5 text-[28px] font-semibold leading-tight text-[var(--landing-ink)]">
            {amount} <span className="text-[18px] font-medium text-[var(--landing-slate)]">{currency}</span>
          </p>
        </div>
      )}
      <Facts rows={rows} />
      <Checks>
        {r.findings.length ? (
          r.findings.map((f) => <Line key={f.title} tone={TONE[f.severity]} text={f.title} note={f.note} />)
        ) : solana ? (
          <Line tone="bg-success" text="Nothing in this transaction matched a known risk. Check the programs above are ones you meant to use." />
        ) : (
          <Line tone="bg-success" text="This transaction granted no unlimited approval or collection-wide operator." />
        )}
      </Checks>
      <Footnote>Read on-chain just now. No score is given and nothing is saved.</Footnote>
    </Shell>
  );
}

function TokenResult({ r }) {
  const a = r.authority;
  const m = r.mint;
  const supply = units(m.supply, m.decimals);
  return (
    <Shell>
      <Heading r={r} verdict={verdictOf([levelOf(a), levelOf(r.report)])} link={explorerLink(r, `token/${r.address}`)} />
      <Facts
        rows={[
          r.report.name && ["Name", <span key="n" className="font-sans">{r.report.name}</span>],
          ["Supply", supply ? `${supply}${r.report.symbol ? ` ${r.report.symbol}` : ""}` : "–"],
          ["Decimals", m.decimals ?? "–"],
          ["Program", <span key="p" className="font-sans">{m.program === "token-2022" ? "Token-2022" : "SPL Token"}</span>],
          ["Mint authority", m.mintAuthority ?? <span className="font-sans">None, supply is fixed</span>],
          ["Freeze authority", m.freezeAuthority ?? <span className="font-sans">None</span>],
          m.permanentDelegate && ["Permanent delegate", m.permanentDelegate],
        ]}
      />
      <Checks>
        {a.status === "unavailable" ? (
          <Line tone="bg-unavailable" text={`The mint's authorities could not be read, because ${why(a)}.`} />
        ) : a.outcome === "confirmed_finding" ? (
          <Line tone={TONE[a.severity]} text={a.title} />
        ) : (
          <Line tone="bg-success" text="No authority can freeze holders, move their balance or pause transfers." />
        )}
        <TokenReport check={r.report} />
      </Checks>
      <Footnote>Authorities read on-chain just now. The token report is GoPlus&apos;s and CUPA has not confirmed it. No score is given and nothing is saved.</Footnote>
    </Shell>
  );
}

function ContractResult({ r }) {
  const c = r.contract;
  const supply = c.isToken ? units(c.totalSupply, c.decimals) : null;
  const levels = [levelOf(r.reputation), ...(c.isToken ? [levelOf(r.report)] : [])];
  return (
    <Shell>
      <Heading r={r} verdict={verdictOf(levels)} link={explorerLink(r, `address/${r.address}`)} />
      <Facts
        rows={[
          r.report.name && c.isToken && ["Name", <span key="n" className="font-sans">{r.report.name}</span>],
          c.isToken && ["Total supply", supply ? `${supply}${r.report.symbol ? ` ${r.report.symbol}` : ""}` : "–"],
          c.isToken && ["Decimals", c.decimals],
          ["Proxy", c.proxy ? (c.proxy.implementation ?? <span className="font-sans">Yes</span>) : <span className="font-sans">No</span>],
          c.codeBytes ? ["Code size", `${Number(c.codeBytes).toLocaleString("en-US")} bytes`] : null,
        ]}
      />
      <Checks>
        {c.proxy && <Line tone="bg-info" text="This contract is a proxy, so whoever controls it can change the code behind it." note={c.proxy.implementation ? "The address above is the code it runs today." : null} />}
        {c.isToken && <TokenReport check={r.report} />}
        <Reputation check={r.reputation} />
      </Checks>
      <Footnote>Code read on-chain just now. {c.isToken ? "The token report and reputation are" : "Reputation is"} GoPlus&apos;s and CUPA has not confirmed {c.isToken ? "them" : "it"}. No score is given and nothing is saved.</Footnote>
    </Shell>
  );
}

function SolanaResult({ r }) {
  const s = r.summary;
  const rest = r.delegates.length - SHOWN;
  return (
    <div className="lp-in mt-5 space-y-5 border-t border-[var(--landing-line)] pt-5" aria-live="polite">
      <Heading r={r} link={explorerLink(r, `account/${r.address}`)} verdict={verdictOf(r.accountList ? [null] : [...r.delegates.map(levelOf), ...r.tokens.map(levelOf)])} />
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
  if (r.kind === "transaction") return <TransactionResult r={r} />;
  if (r.kind === "token") return <TokenResult r={r} />;
  if (r.kind === "contract") return <ContractResult r={r} />;
  if (r.ecosystem === "solana") return <SolanaResult r={r} />;
  const rest = r.approvals.length - SHOWN;
  return (
    <div className="lp-in mt-5 space-y-5 border-t border-[var(--landing-line)] pt-5" aria-live="polite">
      <Heading r={r} link={explorerLink(r, `address/${r.address}`)} verdict={verdictOf([levelOf(r.reputation), ...(r.approvalList ? [null] : r.approvals.map(levelOf))])} />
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

// Paste an address or a transaction, pick a network, see what it is and what to watch for. No account needed.
export function QuickScan() {
  const [network, setNetwork] = useState(SCAN_NETWORKS[0].id);
  const [address, setAddress] = useState("");
  const [state, setState] = useState({ status: "idle" });

  async function scan(e) {
    e.preventDefault();
    const a = address.trim();
    const solana = ecosystemOf(network) === "solana";
    if (solana ? !SOL_RE.test(a) : !EVM_RE.test(a)) {
      setState({ status: "error", message: solana ? "Enter a Solana address or transaction signature, or pick an EVM network for a 0x address or hash." : "Enter an EVM address or transaction hash, starting with 0x." });
      return;
    }
    setState({ status: "loading" });
    // One automatic retry when the server or a provider fails for a moment. A slow read stops after 50 seconds.
    const attempt = async () => {
      const res = await fetch(`/api/v1/scan/${network}/${a}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(50000) });
      return { res, body: await res.json().catch(() => null) };
    };
    try {
      let { res, body } = await attempt().catch(() => ({ res: null, body: null }));
      if (!res || res.status >= 500) ({ res, body } = await attempt());
      if (res.ok && body?.data) return setState({ status: "done", result: body.data });
      if (res.status === 429) {
        const mins = Math.max(1, Math.ceil((body?.error?.details?.retryAfterSeconds ?? 600) / 60));
        return setState({ status: "error", message: `You have used the quick scans for now. Try again in ${mins} minutes, or create an account.` });
      }
      const own = res.status < 500 ? body?.error?.message : null;
      setState({ status: "error", message: own ?? "The scan could not run just now. Try again in a minute." });
    } catch (err) {
      setState({
        status: "error",
        message: err?.name === "TimeoutError" ? "The providers took too long to answer. Nothing was found or cleared. Try again in a minute." : "The scan could not run just now. Check your connection and try again.",
      });
    }
  }

  return (
    <div className="rounded-2xl border border-[var(--landing-line)] bg-surface p-5 shadow-[0_1px_2px_rgba(43,49,144,0.06)] sm:p-6">
      <form onSubmit={scan} className="space-y-3">
        <label htmlFor="scan-address" className="block text-[14px] font-medium text-[var(--landing-ink)]">
          Address or transaction
        </label>
        <input
          id="scan-address"
          value={address}
          onChange={(e) => {
            const v = e.target.value;
            setAddress(v);
            // Pasted input picks its own kind of network: 0x moves to Ethereum, base58 to Solana.
            const t = v.trim();
            if (EVM_RE.test(t) && ecosystemOf(network) !== "evm") setNetwork("ethereum");
            else if (SOL_RE.test(t) && ecosystemOf(network) !== "solana") setNetwork("solana-mainnet");
          }}
          placeholder="Wallet, token, contract or transaction"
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
      {state.status === "done" && state.result.kind !== "transaction" && (
        <Link href="/sign-up" className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-lg border border-[var(--landing-line)] text-[15px] font-medium text-brand-strong transition-colors hover:bg-brand-soft">
          Watch this address with an account
        </Link>
      )}
    </div>
  );
}
