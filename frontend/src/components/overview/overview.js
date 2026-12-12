"use client";

import Link from "next/link";
import { AnimatePresence, LayoutGroup } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { SystemHealth } from "@/components/system-health";
import { EmptyState } from "@/components/ui/empty-state";
import { Status } from "@/components/ui/status";
import { TokenLogo } from "@/components/ui/token-logo";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { Arrow, DeckCard, DoorCard, Figure, Unfolded } from "@/components/overview/deck";
import { apiGet } from "@/lib/api";
import { checkReadiness } from "@/lib/health";
import { formatSignedPct, formatSignedUsd } from "@/lib/history";
import { STATUS_LABEL as INV_LABEL, STATUS_TONE as INV_TONE } from "@/lib/investigator";
import { MONITORING_LABEL, MONITORING_TONE } from "@/lib/monitoring";
import { allocationSlices, approvalFindings, monitoringSummary, needsAttention, networkCoverage, openCount, SEVERITY_ORDER, SEVERITY_TONE, timeAgo } from "@/lib/overview";
import { basisText, formatShare, networkStatusTone } from "@/lib/portfolio";
import { checkLabel, SEVERITY_LABEL } from "@/lib/security";
import { formatDateTime, formatUsd, shortAddress, shortAmount, walletFailure } from "@/lib/wallets";

const RANGES = [
  { days: 1, label: "1D", long: "24 hours" },
  { days: 7, label: "7D", long: "7 days" },
  { days: 30, label: "30D", long: "30 days" },
  { days: 90, label: "90D", long: "90 days" },
];
const MONITOR_WALLETS = 12;
const SLICE_COLORS = ["#5158DC", "#8B91EE", "#0284C7", "#38BDF8", "#C7CAF7"];
const OTHER_COLOR = "#A3A8BD";
const COVERAGE_LABEL = { complete: "Complete", partial: "Partial", unavailable: "Unavailable" };
const HEALTH = {
  operational: { tone: "success", label: "Operational" },
  degraded: { tone: "warning", label: "Degraded" },
  unavailable: { tone: "danger", label: "Unavailable" },
};
const USD = { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 };

// The cards that unfold, in the order the unfolded view steps through them.
const ORDER = ["portfolio", "attention", "threats", "wallets", "approvals", "investigations", "coverage", "health"];

const DOT = { danger: "bg-danger", warning: "bg-warning", info: "bg-info", success: "bg-success", unavailable: "bg-unavailable" };
const bigFigure = "num text-[30px] font-semibold leading-none tracking-tight text-fg";
// Short desktop rows leave room for one line; the unfolded card shows the rest.
const cardNote = "mt-2.5 line-clamp-2 text-[13px] text-fg-2 lg:line-clamp-1 xl:line-clamp-2";

function Muted({ children, role }) {
  return <p role={role} className="py-2 text-[13px] text-fg-3">{children}</p>;
}

function Section({ title, children }) {
  return (
    <section className="min-w-0">
      <h3 className="mb-1 text-[13px] font-medium text-fg-3">{title}</h3>
      {children}
    </section>
  );
}

// Loads one endpoint into { data, error }. data stays null until it answers; an error is a sentence.
// version changes on Refresh: the endpoint is read again, and the last answer stays on screen until the new one lands.
function useResource(path, session, fallback, enabled, timeoutMs, version = 0) {
  const [state, setState] = useState({ data: null, error: null, version: -1 });
  const lastPath = useRef(null);
  useEffect(() => {
    if (!enabled || !path) return;
    let off = false;
    const t = setTimeout(async () => {
      if (lastPath.current !== path) setState({ data: null, error: null, version: -1 });
      lastPath.current = path;
      const r = await apiGet(path, timeoutMs ? { timeoutMs } : undefined);
      if (off) return;
      if (r.kind === "ok") setState({ data: r.data, error: null, version });
      else if (r.kind !== "aborted") setState({ data: null, error: walletFailure(r, session, fallback), version });
    }, 0);
    return () => {
      off = true;
      clearTimeout(t);
    };
    // session changes identity on refresh; the path and the refresh version are the real dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, enabled, version]);
  return state;
}

// Readiness for the System Health card. The unfolded card runs the full check with the worker.
function useHealth() {
  const [h, setH] = useState(null);
  useEffect(() => {
    const ctrl = new AbortController();
    checkReadiness({ signal: ctrl.signal }).then((r) => r && setH(r));
    return () => ctrl.abort();
  }, []);
  return h;
}

// One finding: severity in a fixed column, then what it is and where, then when it was last seen.
function FindingLine({ f }) {
  return (
    <li className="grid grid-cols-[76px_minmax(0,1fr)_auto] items-start gap-3 py-3">
      <span className="flex items-center gap-1.5 pt-px text-xs font-medium text-fg">
        <span className={`size-2 shrink-0 rounded-full ${DOT[SEVERITY_TONE[f.severity]] ?? "bg-unavailable"}`} aria-hidden="true" />
        {SEVERITY_LABEL[f.severity]}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium leading-snug text-fg">{f.title}</span>
        <span className="mt-0.5 block truncate text-xs text-fg-3">
          {checkLabel(f.checkId)} · {f.walletLabel ?? shortAddress(f.walletAddress)} · {f.networkName ?? f.networkId}
        </span>
      </span>
      <time dateTime={f.lastSeenAt} title={formatDateTime(f.lastSeenAt) ?? undefined} className="pt-px text-xs text-fg-3 tabular-nums">{timeAgo(f.lastSeenAt)}</time>
    </li>
  );
}

function Donut({ slices }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const starts = slices.map((_, i) => slices.slice(0, i).reduce((sum, x) => sum + x.share * c, 0));
  return (
    <svg viewBox="0 0 140 140" className="size-36 shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="70" cy="70" r={r} fill="none" stroke="var(--surface-elevated)" strokeWidth="18" />
      {slices.map((s, i) => (
        <circle key={s.key} cx="70" cy="70" r={r} fill="none" stroke={s.key === "other" ? OTHER_COLOR : SLICE_COLORS[i]} strokeWidth="18" strokeDasharray={`${Math.max(0, s.share * c - 1.5)} ${c}`} strokeDashoffset={-starts[i]} />
      ))}
    </svg>
  );
}

function SeverityRow({ counts }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-2">
      {SEVERITY_ORDER.map((s) => (
        <li key={s}><Status tone={SEVERITY_TONE[s]}><span className="tabular-nums">{counts[s] ?? 0}</span> {SEVERITY_LABEL[s].toLowerCase()}</Status></li>
      ))}
    </ul>
  );
}

const Reading = ({ children }) => <span role="status" className="text-fg-3">{children}</span>;
const Unit = ({ children }) => <span className="text-sm font-normal text-fg-3">{children}</span>;

export function Overview() {
  const session = useSession();
  const verified = session.user?.verified === true;
  const [range, setRange] = useState(7);
  const [monitoring, setMonitoring] = useState(null);
  const [open, setOpen] = useState(null); // { origin, current, dir }
  const wrapRef = useRef(null);

  // Refresh reads every card again. The Refresh button lives in the page header and sends this event.
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const onRefresh = () => setVersion((v) => v + 1);
    window.addEventListener("cupa:overview-refresh", onRefresh);
    return () => window.removeEventListener("cupa:overview-refresh", onRefresh);
  }, []);

  const portfolio = useResource("/v1/portfolio", session, "The portfolio could not be loaded.", verified, 45000, version);
  const history = useResource(`/v1/portfolio/history?days=${range}`, session, "History could not be loaded.", verified, undefined, version);
  const threats = useResource("/v1/threats?status=open", session, "Findings could not be loaded.", verified, undefined, version);
  const wallets = useResource("/v1/wallets?limit=100", session, "Wallets could not be loaded.", verified, undefined, version);
  const investigations = useResource("/v1/investigations", session, "Investigations could not be loaded.", verified, undefined, version);

  // Tell the header button when the slowest read (the portfolio) has answered this refresh.
  useEffect(() => {
    if (!version || portfolio.version !== version) return;
    window.dispatchEvent(new CustomEvent("cupa:overview-refreshed", { detail: { ok: !portfolio.error } }));
  }, [version, portfolio.version, portfolio.error]);
  const networks = useResource("/v1/networks", session, "Networks could not be loaded.", verified);
  const health = useHealth();

  // Monitoring status is per wallet. Read the newest wallets; a failed read stays unknown.
  useEffect(() => {
    const list = wallets.data?.items;
    if (!list) return;
    let off = false;
    Promise.all(
      list.slice(0, MONITOR_WALLETS).map(async (w) => {
        const r = await apiGet(`/v1/wallets/${w.id}/monitoring`);
        return { wallet: w, networks: r.kind === "ok" ? r.data.networks : null };
      }),
    ).then((rows) => !off && setMonitoring(rows));
    return () => {
      off = true;
    };
  }, [wallets.data]);

  const unfold = useCallback((id) => {
    wrapRef.current?.scrollIntoView({ block: "nearest" });
    setOpen({ origin: id, current: id, dir: 1 });
  }, []);
  const switchCard = useCallback((step) => {
    setOpen((o) => (o ? { ...o, current: ORDER[(ORDER.indexOf(o.current) + step + ORDER.length) % ORDER.length], dir: step } : o));
  }, []);
  const fold = useCallback(() => {
    setOpen((o) => {
      // Focus goes back to the card the view grew out of.
      if (o) setTimeout(() => document.getElementById(`unfold-${o.origin}`)?.focus(), 0);
      return null;
    });
  }, []);

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;

  const p = portfolio.data;
  const t = p?.totals;
  const counts = threats.data?.counts ?? null;
  const findings = threats.data?.items ?? [];
  const approvals = approvalFindings(findings);
  const openFindings = openCount(counts);
  const mon = monitoring ? monitoringSummary(monitoring) : null;
  const invs = investigations.data?.items ?? null;
  const walletList = wallets.data?.items ?? null;
  const netName = Object.fromEntries((networks.data?.items ?? []).map((n) => [n.id, n.name]));
  const coverage = p ? networkCoverage(p.networkStatus, p.byNetwork) : [];
  const fullRead = coverage.filter((n) => n.status === "complete").length;
  const slices = p ? allocationSlices(p.assets) : [];
  // Ready once every read has answered or failed. A failed read adds nothing and is said under the list.
  const settled = (threats.data || threats.error) && (p || portfolio.error) && (monitoring || wallets.error) && (invs || investigations.error);
  const partialRead = Boolean(threats.error || portfolio.error || wallets.error || investigations.error);
  const attention = settled ? needsAttention({ counts, portfolio: p, monitoring: mon, investigations: invs ?? [] }) : null;

  const change = history.data?.changes;
  const changeTotals = change?.status === "available" ? change.totals : null;
  const currentRange = RANGES.find((r) => r.days === range);
  const up = changeTotals && Number(changeTotals.changeUsd) > 0;
  const down = changeTotals && Number(changeTotals.changeUsd) < 0;
  const healthState = health ? HEALTH[health.overall] : null;

  const reading = {
    portfolio: !p && !portfolio.error,
    threats: !threats.data && !threats.error,
    wallets: !monitoring && !wallets.error,
    investigations: !invs && !investigations.error,
  };

  // What each card shows once unfolded.
  const cards = {
    portfolio: {
      title: "Portfolio value",
      href: "/portfolio",
      pageLabel: "Portfolio Intelligence",
      body: (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Section title={p ? `Top holdings · ${p.assetsTotal} asset${p.assetsTotal === 1 ? "" : "s"}` : "Top holdings"}>
            {portfolio.error ? (
              <p className="py-2 text-[13px] text-danger">{portfolio.error}</p>
            ) : !p ? (
              <Muted role="status">Loading holdings</Muted>
            ) : p.assets.length === 0 ? (
              <EmptyState title="No holdings yet.">Add a wallet in Wallet Intelligence and its balances appear here.</EmptyState>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-fg-3">
                    <th className="py-2 font-normal">Asset</th>
                    <th className="py-2 text-right font-normal">Amount</th>
                    <th className="py-2 text-right font-normal">Value</th>
                    <th className="hidden py-2 text-right font-normal sm:table-cell">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {p.assets.slice(0, 8).map((a) => (
                    <tr key={a.key} className="border-t border-border-soft">
                      <td className="py-2.5">
                        <span className="flex items-center gap-2.5">
                          <TokenLogo url={a.logoUrl} symbol={a.symbol} size={28} />
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-fg">{a.symbol ?? "Unnamed token"}</span>
                            <span className="block truncate text-xs text-fg-3">{netName[a.networkId] ?? a.networkId}</span>
                          </span>
                        </span>
                      </td>
                      <td className="num py-2.5 text-right text-fg-2" title={a.amount ?? undefined}>{a.amount ? shortAmount(a.amount, 4) : "-"}</td>
                      <td className="num py-2.5 text-right font-medium text-fg">{a.valued ? formatUsd(a.valueUsd) : <span className="font-normal text-fg-3">No price</span>}</td>
                      <td className="num hidden py-2.5 text-right text-fg-2 sm:table-cell">{a.valued ? formatShare(a.share) : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
          <Section title="Allocation">
            {portfolio.error ? null : !p ? (
              <Muted role="status">Loading allocation</Muted>
            ) : slices.length === 0 ? (
              <Muted>No valued assets yet, so there is nothing to divide.</Muted>
            ) : (
              <div className="flex items-center gap-5 py-2">
                <Donut slices={slices} />
                <ul className="min-w-0 flex-1 space-y-2 text-[13px]">
                  {slices.map((s, i) => (
                    <li key={s.key} className="flex items-center gap-2.5">
                      <span className="size-2.5 shrink-0 rounded-sm" style={{ background: s.key === "other" ? OTHER_COLOR : SLICE_COLORS[i] }} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-fg">{s.label}{s.networkId && <span className="text-fg-3"> · {netName[s.networkId] ?? s.networkId}</span>}</span>
                      <span className="num text-fg-2">{formatShare(s.share)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {p?.concentration?.insights?.length > 0 && <p className="mt-3 border-t border-border-soft pt-3 text-[13px] text-fg-2">{p.concentration.insights[0].text}</p>}
          </Section>
        </div>
      ),
    },
    attention: {
      title: "Needs attention",
      body:
        attention === null ? (
          <Muted role="status">Checking</Muted>
        ) : attention.length === 0 && partialRead ? (
          <Muted>Some reads failed, so CUPA cannot say what needs a look right now.</Muted>
        ) : attention.length === 0 ? (
          <div className="py-2">
            <Status tone="success" className="text-[13px] font-medium text-fg">Nothing needs a look</Status>
            <p className="mt-1 text-xs text-fg-3">In what CUPA read. Checks that could not run are listed on each wallet.</p>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-border-soft">
              {attention.map((a) => (
                <li key={a.id}>
                  <Link href={a.href} className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 text-[13px] text-fg hover:bg-surface-2">
                    <span className={`size-2 shrink-0 rounded-full ${DOT[a.tone]}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 leading-snug">{a.text}</span>
                    <span className="text-fg-3 group-hover:text-brand-strong"><Arrow /></span>
                  </Link>
                </li>
              ))}
            </ul>
            {partialRead && <p className="pt-2 text-xs text-fg-3">Some reads failed, so this list may be incomplete.</p>}
          </>
        ),
    },
    threats: {
      title: "Threat Centre",
      href: "/threats",
      body: threats.error ? (
        <p className="text-[13px] text-danger">{threats.error}</p>
      ) : !threats.data ? (
        <Muted role="status">Loading findings</Muted>
      ) : (
        <>
          {counts && <SeverityRow counts={counts} />}
          {findings.length === 0 ? <Muted>Completed checks found no open findings on your wallets.</Muted> : <ul className="mt-2 divide-y divide-border-soft">{findings.map((f) => <FindingLine key={f.id} f={f} />)}</ul>}
          <p className="mt-2 text-xs text-fg-3">No open findings is not a guarantee of safety. Each wallet lists the checks that could not run.</p>
        </>
      ),
    },
    wallets: {
      title: "Wallet Intelligence",
      href: "/wallets",
      body: wallets.error ? (
        <p className="text-[13px] text-danger">{wallets.error}</p>
      ) : !monitoring ? (
        <Muted role="status">Loading wallets</Muted>
      ) : monitoring.length === 0 ? (
        <Muted>No wallets yet. Add one in Wallet Intelligence and turn on monitoring on its page.</Muted>
      ) : (
        <>
          {walletList?.length > MONITOR_WALLETS && <p className="text-xs text-fg-3">Monitoring for your {MONITOR_WALLETS} newest wallets.</p>}
          <ul className="divide-y divide-border-soft">
            {monitoring.map(({ wallet, networks: nets }) => (
              <li key={wallet.id} className="py-3">
                <Link href={`/wallets/${wallet.id}`} className="text-[13px] font-medium text-fg hover:text-brand-strong">{wallet.label ?? shortAddress(wallet.address)}</Link>
                {nets ? (
                  <ul className="mt-1.5 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                    {nets.map((n) => (
                      <li key={n.networkId} className="flex items-center justify-between gap-3">
                        <span className="text-fg-2">{netName[n.networkId] ?? n.networkId}</span>
                        <Status tone={MONITORING_TONE[n.status] ?? "unavailable"} className="text-fg-2">{MONITORING_LABEL[n.status] ?? n.status}</Status>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-fg-3">Monitoring status could not be read.</p>
                )}
              </li>
            ))}
          </ul>
        </>
      ),
    },
    approvals: {
      title: "Approval Guardian",
      href: "/guardian",
      body: threats.error ? (
        <p className="text-[13px] text-danger">{threats.error}</p>
      ) : !threats.data ? (
        <Muted role="status">Loading approvals</Muted>
      ) : approvals.length === 0 ? (
        <Muted>Completed checks flagged no approvals. Approval Guardian lists every approval on your wallets.</Muted>
      ) : (
        <ul className="divide-y divide-border-soft">{approvals.map((f) => <FindingLine key={f.id} f={f} />)}</ul>
      ),
    },
    investigations: {
      title: "AI Security Investigator",
      href: "/investigator",
      pageLabel: "Investigator",
      body: investigations.error ? (
        <p className="text-[13px] text-danger">{investigations.error}</p>
      ) : !invs ? (
        <Muted role="status">Loading investigations</Muted>
      ) : invs.length === 0 ? (
        <Muted>No investigations yet. Ask a security question in the AI Security Investigator.</Muted>
      ) : (
        <ul className="divide-y divide-border-soft">
          {invs.slice(0, 10).map((i) => (
            <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-3">
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-fg">{i.question}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-fg-3">
                  <span className={`size-1.5 rounded-full ${DOT[INV_TONE[i.status]] ?? "bg-unavailable"}`} aria-hidden="true" />
                  {INV_LABEL[i.status] ?? i.status}
                </span>
              </span>
              <time dateTime={i.createdAt} title={formatDateTime(i.createdAt) ?? undefined} className="pt-px text-xs text-fg-3 tabular-nums">{timeAgo(i.createdAt)}</time>
            </li>
          ))}
        </ul>
      ),
    },
    coverage: {
      title: "Network coverage",
      href: "/portfolio",
      pageLabel: "Portfolio Intelligence",
      body: portfolio.error ? (
        <p className="text-[13px] text-danger">{portfolio.error}</p>
      ) : !p ? (
        <Muted role="status">Loading networks</Muted>
      ) : coverage.length === 0 ? (
        <Muted>No networks read yet. They appear once a wallet is added.</Muted>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 sm:gap-x-8">
          {coverage.map((n) => (
            <li key={n.networkId} className="flex items-center justify-between gap-3 border-t border-border-soft py-3 text-[13px] first:border-t-0 sm:[&:nth-child(2)]:border-t-0">
              <span className="min-w-0">
                <span className="block truncate font-medium text-fg">{netName[n.networkId] ?? n.networkId}</span>
                <span className="block text-xs text-fg-3">{n.wallets} wallet{n.wallets === 1 ? "" : "s"}{n.share != null ? ` · ${formatShare(n.share)} of value` : ""}</span>
              </span>
              <Status tone={networkStatusTone(n.status)} className="shrink-0 text-fg-2">{COVERAGE_LABEL[n.status]}</Status>
            </li>
          ))}
        </ul>
      ),
    },
    health: { title: "System Health", body: <SystemHealth embedded /> },
  };

  return (
    <LayoutGroup>
      <div ref={wrapRef} data-fill className="relative flex-1 scroll-mt-4 md:min-h-0">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:h-full lg:grid-cols-3 lg:grid-rows-[repeat(4,minmax(176px,1fr))] xl:grid-cols-4 xl:grid-rows-[repeat(3,minmax(184px,1fr))]">
          <DeckCard
            id="portfolio"
            title="Portfolio value"
            href="/portfolio"
            pageLabel="Portfolio Intelligence"
            onUnfold={unfold}
            reading={reading.portfolio}
            brand
            className="sm:col-span-2"
            foot={p || portfolio.error ? portfolio.error ?? basisText(p) : null}
            head={
              <div role="group" aria-label="Change period" className="glass pointer-events-auto relative flex gap-0.5 rounded-lg p-0.5">
                {RANGES.map((r) => (
                  <button
                    key={r.days}
                    type="button"
                    aria-pressed={range === r.days}
                    onClick={() => setRange(r.days)}
                    className={`min-h-7 min-w-9 rounded-md px-2 text-xs font-medium tabular-nums transition-colors ${range === r.days ? "bg-surface text-brand-strong" : "text-on-brand hover:bg-on-brand/15"}`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            }
            backdrop={
              // The ring from the CUPA mark, behind the figures. Decorative.
              <svg viewBox="0 0 200 200" aria-hidden="true" className="pointer-events-none absolute -bottom-24 -right-10 -z-10 size-72 opacity-50">
                <defs>
                  <linearGradient id="deck-ring" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#0AD5FD" />
                    <stop offset="1" stopColor="#9472FF" />
                  </linearGradient>
                </defs>
                <circle cx="100" cy="100" r="72" fill="none" stroke="url(#deck-ring)" strokeWidth="26" />
              </svg>
            }
          >
            <p className="text-[34px] font-semibold leading-none tracking-tight xl:text-[40px]">
              {t ? <Figure value={t.valuedUsd} format={USD} className="num" /> : portfolio.error ? "Unavailable" : "-"}
            </p>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-on-brand" aria-live="polite">
              {changeTotals ? (
                <>
                  <span className="glass num rounded-md px-2 py-0.5 font-medium">
                    {up ? "▲ " : down ? "▼ " : ""}
                    {formatSignedUsd(changeTotals.changeUsd)}
                    {formatSignedPct(changeTotals.changePct) ? ` (${formatSignedPct(changeTotals.changePct)})` : ""}
                  </span>
                  <span>over {currentRange.long}</span>
                </>
              ) : history.error ? (
                "The change for this period could not be loaded."
              ) : !history.data ? (
                <span role="status">Reading the change over {currentRange.long}</span>
              ) : (
                `No change figure for ${currentRange.long} yet. It needs two daily snapshots.`
              )}
            </p>
          </DeckCard>

          <DeckCard id="attention" title="Needs attention" icon="alert" onUnfold={unfold} reading={attention === null}>
            <p className={bigFigure}><Figure value={attention?.length} /></p>
            <div className="mt-2.5 text-[13px] text-fg-2">
              {attention === null ? (
                <Reading>Reading your wallets</Reading>
              ) : attention.length === 0 ? (
                partialRead ? "Some reads failed." : <Status tone="success">Nothing needs a look</Status>
              ) : (
                <span className="line-clamp-2 lg:line-clamp-1 xl:line-clamp-2">{attention[0].text}</span>
              )}
            </div>
          </DeckCard>

          <DeckCard id="threats" title="Threat Centre" icon="threat" href="/threats" onUnfold={unfold} reading={reading.threats}>
            <p className={bigFigure}><Figure value={threats.error ? null : openFindings} /> <Unit>open</Unit></p>
            <div className="mt-2.5">
              {threats.error ? <p className="text-[13px] text-danger">{threats.error}</p> : counts ? <SeverityRow counts={counts} /> : <p className="text-[13px]"><Reading>Reading findings</Reading></p>}
            </div>
          </DeckCard>

          <DeckCard id="wallets" title="Wallet Intelligence" icon="wallet" href="/wallets" onUnfold={unfold} reading={reading.wallets}>
            <p className={bigFigure}><Figure value={walletList?.length} /> <Unit>wallet{walletList?.length === 1 ? "" : "s"}</Unit></p>
            <p className={cardNote}>
              {wallets.error ? (
                <span className="text-danger">{wallets.error}</span>
              ) : mon ? (
                mon.networks === 0 ? "No networks monitored yet" : <><span className="num">{mon.active} of {mon.networks}</span> networks monitored{mon.attention > 0 ? `, ${mon.attention} delayed` : ""}</>
              ) : (
                <Reading>Reading monitoring</Reading>
              )}
            </p>
          </DeckCard>

          <DeckCard id="approvals" title="Approval Guardian" icon="approval" href="/guardian" onUnfold={unfold} reading={reading.threats}>
            <p className={bigFigure}><Figure value={threats.error ? null : threats.data ? approvals.length : null} /> <Unit>risky</Unit></p>
            <p className={cardNote}>Flagged by completed approval checks.</p>
          </DeckCard>

          <DoorCard title="Wallet Guardian" icon="guardian" href="/actions">Protective actions you approved, and what CUPA verified on-chain afterwards.</DoorCard>

          <DeckCard id="investigations" title="AI Security Investigator" icon="investigator" href="/investigator" pageLabel="Investigator" onUnfold={unfold} reading={reading.investigations}>
            <p className={bigFigure}><Figure value={investigations.error ? null : invs?.length} /> <Unit>asked</Unit></p>
            <p className={cardNote}>
              {investigations.error ? <span className="text-danger">{investigations.error}</span> : invs?.length ? invs[0].question : invs ? "Ask a security question about a wallet, token or transaction." : <Reading>Reading investigations</Reading>}
            </p>
          </DeckCard>

          <DoorCard title="Token and Contract Intelligence" icon="contract" href="/tokens">Look up a token or contract before you interact with it.</DoorCard>

          <DoorCard title="Safe Trade Engine" icon="trade" href="/safe-trade">Check a transaction before you sign it.</DoorCard>

          <DeckCard id="coverage" title="Network coverage" icon="network" onUnfold={unfold} reading={reading.portfolio}>
            <p className={bigFigure}>{p && coverage.length ? <><Figure value={fullRead} /> <Unit>of {coverage.length}</Unit></> : "-"}</p>
            <p className="mt-2.5 line-clamp-2 text-[13px] text-fg-2">
              {portfolio.error ? <span className="text-danger">{portfolio.error}</span> : p ? (coverage.length ? "Networks read in full for your wallets" : "Appears once a wallet is added") : <Reading>Reading networks</Reading>}
            </p>
          </DeckCard>

          <DeckCard id="health" title="System Health" icon="health" onUnfold={unfold} reading={!health}>
            <p className="text-lg font-semibold text-fg">{healthState ? <Status tone={healthState.tone}>{healthState.label}</Status> : "-"}</p>
            <p className="mt-2.5 line-clamp-2 text-[13px] text-fg-2">
              {health ? <>API and database, checked <time dateTime={health.checkedAt.toISOString()} className="num">{health.checkedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time></> : <Reading>Checking</Reading>}
            </p>
          </DeckCard>
        </div>

        <AnimatePresence>
          {open && <Unfolded key="unfolded" origin={open.origin} current={open.current} dir={open.dir} order={ORDER} cards={cards} onSwitch={switchCard} onClose={fold} />}
        </AnimatePresence>
      </div>
    </LayoutGroup>
  );
}
