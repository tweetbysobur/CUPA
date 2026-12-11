"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { SystemHealth } from "@/components/system-health";
import { EmptyState } from "@/components/ui/empty-state";
import { Status } from "@/components/ui/status";
import { TokenLogo } from "@/components/ui/token-logo";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { Sheet } from "@/components/overview/sheet";
import { apiGet } from "@/lib/api";
import { formatSignedPct, formatSignedUsd } from "@/lib/history";
import { STATUS_LABEL as INV_LABEL, STATUS_TONE as INV_TONE } from "@/lib/investigator";
import { MONITORING_LABEL, MONITORING_TONE } from "@/lib/monitoring";
import { allocationSlices, approvalFindings, monitoringSummary, needsAttention, networkCoverage, openCount, recentFindings, SEVERITY_ORDER, SEVERITY_TONE, timeAgo } from "@/lib/overview";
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

const card = "min-w-0 rounded-xl border border-border bg-surface";
const linkCls = "inline-flex min-h-8 items-center gap-1.5 text-[13px] font-medium text-brand-strong hover:text-brand";

function Arrow() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-3.5">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function CardHead({ id, title, meta, action }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border-soft px-5 py-4">
      <div className="min-w-0">
        <h2 id={id} className="text-[15px] font-medium text-fg">{title}</h2>
        {meta && <p className="mt-0.5 text-[13px] text-fg-3">{meta}</p>}
      </div>
      {action}
    </div>
  );
}

function Muted({ children, role }) {
  return <p role={role} className="py-3 text-[13px] text-fg-3">{children}</p>;
}

// Loads one endpoint into { data, error }. data stays null until it answers; an error is a sentence.
function useResource(path, session, fallback, enabled, timeoutMs) {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    if (!enabled || !path) return;
    let off = false;
    const t = setTimeout(async () => {
      setState({ data: null, error: null });
      const r = await apiGet(path, timeoutMs ? { timeoutMs } : undefined);
      if (off) return;
      if (r.kind === "ok") setState({ data: r.data, error: null });
      else if (r.kind !== "aborted") setState({ data: null, error: walletFailure(r, session, fallback) });
    }, 0);
    return () => {
      off = true;
      clearTimeout(t);
    };
    // session changes identity on refresh; the path is the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, enabled]);
  return state;
}

const DOT = { danger: "bg-danger", warning: "bg-warning", info: "bg-info", success: "bg-success", unavailable: "bg-unavailable" };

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

function Hero({ portfolio, portfolioError, range, setRange, history }) {
  const t = portfolio?.totals;
  const change = history.data?.changes;
  const totals = change?.status === "available" ? change.totals : null;
  const current = RANGES.find((r) => r.days === range);
  const up = totals && Number(totals.changeUsd) > 0;
  const down = totals && Number(totals.changeUsd) < 0;
  return (
    <section aria-labelledby="ov-value" className="hero-field relative isolate min-w-0 overflow-hidden rounded-xl p-5 text-on-brand lg:col-span-8">
      {/* The ring from the CUPA mark, drawn behind the glass. Decorative. */}
      <svg viewBox="0 0 200 200" aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 -z-10 size-80 opacity-60">
        <defs>
          <linearGradient id="hero-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0AD5FD" />
            <stop offset="1" stopColor="#9472FF" />
          </linearGradient>
        </defs>
        <circle cx="100" cy="100" r="72" fill="none" stroke="url(#hero-ring)" strokeWidth="26" />
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="ov-value" className="text-[13px] font-medium text-on-brand">Portfolio value</h2>
        <div role="group" aria-label="Change period" className="glass flex gap-0.5 rounded-lg p-1">
          {RANGES.map((r) => (
            <button
              key={r.days}
              type="button"
              aria-pressed={range === r.days}
              onClick={() => setRange(r.days)}
              className={`min-h-7 min-w-10 rounded-md px-2.5 text-xs font-medium tabular-nums transition-colors ${range === r.days ? "bg-surface text-brand-strong" : "text-on-brand hover:bg-on-brand/15"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <p className="num mt-3 text-[44px] font-semibold leading-none tracking-tight">
        {t ? formatUsd(t.valuedUsd) : portfolioError ? "Unavailable" : <span className="text-on-brand/80">Loading</span>}
      </p>
      <p className="mt-2.5 flex flex-wrap items-center gap-2 text-[13px] text-on-brand" aria-live="polite">
        {totals ? (
          <>
            <span className="glass num rounded-md px-2 py-0.5 font-medium">
              {up ? "▲ " : down ? "▼ " : ""}
              {formatSignedUsd(totals.changeUsd)}
              {formatSignedPct(totals.changePct) ? ` (${formatSignedPct(totals.changePct)})` : ""}
            </span>
            <span>over {current.long}</span>
          </>
        ) : history.error ? (
          "The change for this period could not be loaded."
        ) : !history.data ? (
          `Change over ${current.long}: loading`
        ) : (
          `No change figure for ${current.long} yet. It needs two daily snapshots.`
        )}
      </p>

      <dl className="glass mt-5 grid grid-cols-3 divide-x divide-on-brand/20 rounded-xl">
        <div className="px-4 py-3">
          <dt className="text-xs text-on-brand">Wallets</dt>
          <dd className="num mt-1 text-lg font-semibold">{t ? t.wallets : "-"}</dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-xs text-on-brand">Valued assets</dt>
          <dd className="num mt-1 text-lg font-semibold">{t ? t.valuedAssets : "-"}</dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-xs text-on-brand">Networks read in full</dt>
          <dd className="num mt-1 text-lg font-semibold">{t ? `${t.networksComplete} of ${t.networks}` : "-"}</dd>
        </div>
      </dl>
      {(portfolio || portfolioError) && <p className="mt-3 text-xs text-on-brand/90">{portfolioError ?? basisText(portfolio)}</p>}
    </section>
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

export function Overview() {
  const session = useSession();
  const verified = session.user?.emailVerified === true;
  const [range, setRange] = useState(7);
  const [sheet, setSheet] = useState(null);
  const [monitoring, setMonitoring] = useState(null);
  const closeSheet = useCallback(() => setSheet(null), []);

  const portfolio = useResource("/v1/portfolio", session, "The portfolio could not be loaded.", verified, 45000);
  const history = useResource(`/v1/portfolio/history?days=${range}`, session, "History could not be loaded.", verified);
  const threats = useResource("/v1/threats?status=open", session, "Findings could not be loaded.", verified);
  const wallets = useResource("/v1/wallets?limit=100", session, "Wallets could not be loaded.", verified);
  const investigations = useResource("/v1/investigations", session, "Investigations could not be loaded.", verified);
  const networks = useResource("/v1/networks", session, "Networks could not be loaded.", verified);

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

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;

  const p = portfolio.data;
  const counts = threats.data?.counts ?? null;
  const findings = threats.data?.items ?? [];
  const approvals = approvalFindings(findings);
  const open = openCount(counts);
  const mon = monitoring ? monitoringSummary(monitoring) : null;
  const invs = investigations.data?.items ?? null;
  const netName = Object.fromEntries((networks.data?.items ?? []).map((n) => [n.id, n.name]));
  const coverage = p ? networkCoverage(p.networkStatus, p.byNetwork) : [];
  const slices = p ? allocationSlices(p.assets) : [];
  // Ready once every read has answered or failed. A failed read adds nothing and is said under the list.
  const settled = (threats.data || threats.error) && (p || portfolio.error) && (monitoring || wallets.error) && (invs || investigations.error);
  const partialRead = Boolean(threats.error || portfolio.error || wallets.error || investigations.error);
  const attention = settled ? needsAttention({ counts, portfolio: p, monitoring: mon, investigations: invs ?? [] }) : null;
  const walletCount = wallets.data?.items?.length;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <Hero portfolio={p} portfolioError={portfolio.error} range={range} setRange={setRange} history={history} />

      <section aria-labelledby="ov-attention" className={`${card} lg:col-span-4`}>
        <CardHead id="ov-attention" title="Needs attention" meta="From the latest reads of your wallets" />
        <div className="px-5 py-1">
          {attention === null ? (
            <Muted role="status">Checking</Muted>
          ) : attention.length === 0 && partialRead ? (
            <Muted>Some reads failed, so CUPA cannot say what needs a look right now.</Muted>
          ) : attention.length === 0 ? (
            <div className="py-3">
              <Status tone="success" className="text-[13px] font-medium text-fg">Nothing needs a look</Status>
              <p className="mt-1 text-xs text-fg-3">In what CUPA read. Checks that could not run are listed on each wallet.</p>
            </div>
          ) : (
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
          )}
          {attention?.length > 0 && partialRead && <p className="pb-3 text-xs text-fg-3">Some reads failed, so this list may be incomplete.</p>}
        </div>
      </section>

      {/* Security: findings, approvals and monitoring in one card. */}
      <section aria-labelledby="ov-security" className={`${card} flex flex-col lg:col-span-12`}>
        <CardHead id="ov-security" title="Security" meta="Open findings from completed checks, risky token approvals and live monitoring" />
        <div className="grid flex-1 grid-cols-1 md:grid-cols-3">
          <div className="flex flex-col px-5 py-4">
            <h3 className="text-[13px] text-fg-3">Open findings</h3>
            <p className="num mt-2 text-[28px] font-semibold leading-none text-fg">{threats.error ? "-" : open ?? "…"}</p>
            {threats.error ? (
              <p className="mt-3 text-[13px] text-danger">{threats.error}</p>
            ) : counts ? (
              <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-fg-2">
                {SEVERITY_ORDER.map((s) => (
                  <li key={s}><Status tone={SEVERITY_TONE[s]}><span className="tabular-nums">{counts[s] ?? 0}</span> {SEVERITY_LABEL[s].toLowerCase()}</Status></li>
                ))}
              </ul>
            ) : null}
            <div className="mt-auto pt-3">
              <button type="button" className={linkCls} onClick={() => setSheet("findings")} disabled={!threats.data}>View findings <Arrow /></button>
            </div>
          </div>
          <div className="flex flex-col border-t border-border-soft px-5 py-4 md:border-l md:border-t-0">
            <h3 className="text-[13px] text-fg-3">Risky token approvals</h3>
            <p className="num mt-2 text-[28px] font-semibold leading-none text-fg">{threats.error ? "-" : threats.data ? approvals.length : "…"}</p>
            <p className="mt-3 text-[13px] text-fg-2">Spenders that completed checks flagged. Revoke them in Approval Guardian.</p>
            <div className="mt-auto flex flex-wrap gap-x-4 pt-3">
              <button type="button" className={linkCls} onClick={() => setSheet("approvals")} disabled={!threats.data}>View approvals <Arrow /></button>
              <Link href="/guardian" className={linkCls}>Approval Guardian <Arrow /></Link>
            </div>
          </div>
          <div className="flex flex-col border-t border-border-soft px-5 py-4 md:border-l md:border-t-0">
            <h3 className="text-[13px] text-fg-3">Monitoring</h3>
            <p className="num mt-2 text-[28px] font-semibold leading-none text-fg">
              {wallets.error ? "-" : mon ? <>{mon.active}<span className="text-lg text-fg-3"> of {mon.networks} active</span></> : "…"}
            </p>
            {wallets.error ? (
              <p className="mt-3 text-[13px] text-danger">{wallets.error}</p>
            ) : mon ? (
              <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-fg-2">
                <li><Status tone="warning"><span className="tabular-nums">{mon.attention}</span> delayed or degraded</Status></li>
                <li><Status tone="unavailable"><span className="tabular-nums">{mon.off}</span> off</Status></li>
                {mon.unknown > 0 && <li><Status tone="unavailable"><span className="tabular-nums">{mon.unknown}</span> not read</Status></li>}
              </ul>
            ) : null}
            <div className="mt-auto pt-3">
              <button type="button" className={linkCls} onClick={() => setSheet("monitoring")} disabled={!monitoring}>View monitoring <Arrow /></button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-soft px-5 py-3 text-xs text-fg-3">
          <span>No open findings is not a guarantee of safety. Each wallet lists the checks that could not run.</span>
          <Link href="/threats" className={linkCls}>Threat Centre <Arrow /></Link>
        </div>
      </section>

      <section aria-labelledby="ov-holdings" className={`${card} lg:col-span-7`}>
        <CardHead id="ov-holdings" title="Top holdings" meta={p ? `${p.assetsTotal} asset${p.assetsTotal === 1 ? "" : "s"} across your wallets` : undefined} action={<Link href="/portfolio" className={linkCls}>Portfolio <Arrow /></Link>} />
        <div className="px-5 py-1">
          {portfolio.error ? (
            <p className="py-3 text-[13px] text-danger">{portfolio.error}</p>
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
                {p.assets.slice(0, 6).map((a) => (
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
        </div>
      </section>

      <section aria-labelledby="ov-allocation" className={`${card} lg:col-span-5`}>
        <CardHead id="ov-allocation" title="Allocation" meta="Share of the valued total" />
        <div className="px-5 py-4">
          {portfolio.error ? (
            <p className="text-[13px] text-danger">{portfolio.error}</p>
          ) : !p ? (
            <Muted role="status">Loading allocation</Muted>
          ) : slices.length === 0 ? (
            <Muted>No valued assets yet, so there is nothing to divide.</Muted>
          ) : (
            <div className="flex items-center gap-5">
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
          {p?.concentration?.insights?.length > 0 && <p className="mt-4 border-t border-border-soft pt-3 text-[13px] text-fg-2">{p.concentration.insights[0].text}</p>}
        </div>
      </section>

      <section aria-labelledby="ov-findings" className={`${card} lg:col-span-6 xl:col-span-4`}>
        <CardHead id="ov-findings" title="Recent findings" meta="Open findings, newest first" action={<Link href="/threats" className={linkCls}>All findings <Arrow /></Link>} />
        <div className="px-5 py-1">
          {threats.error ? (
            <p className="py-3 text-[13px] text-danger">{threats.error}</p>
          ) : !threats.data ? (
            <Muted role="status">Loading findings</Muted>
          ) : findings.length === 0 ? (
            <Muted>Completed checks found no open findings on your wallets.</Muted>
          ) : (
            <ul className="divide-y divide-border-soft">
              {recentFindings(findings).map((f) => <FindingLine key={f.id} f={f} />)}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="ov-investigations" className={`${card} lg:col-span-6 xl:col-span-4`}>
        <CardHead id="ov-investigations" title="Recent investigations" action={<Link href="/investigator" className={linkCls}>Investigator <Arrow /></Link>} />
        <div className="px-5 py-1">
          {investigations.error ? (
            <p className="py-3 text-[13px] text-danger">{investigations.error}</p>
          ) : !invs ? (
            <Muted role="status">Loading investigations</Muted>
          ) : invs.length === 0 ? (
            <Muted>No investigations yet. Ask a security question in the AI Security Investigator.</Muted>
          ) : (
            <ul className="divide-y divide-border-soft">
              {invs.slice(0, 5).map((i) => (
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
          )}
        </div>
      </section>

      <div className="lg:col-span-4 [&>*]:h-full">
        <SystemHealth />
      </div>

      <section aria-labelledby="ov-networks" className={`${card} lg:col-span-8 xl:col-span-12`}>
        <CardHead id="ov-networks" title="Network coverage" meta="How fully each network was read for your wallets" />
        <div className="px-5 py-1">
          {portfolio.error ? (
            <p className="py-3 text-[13px] text-danger">{portfolio.error}</p>
          ) : !p ? (
            <Muted role="status">Loading networks</Muted>
          ) : coverage.length === 0 ? (
            <Muted>No networks read yet. They appear once a wallet is added.</Muted>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-2">
              {coverage.map((n) => (
                <li key={n.networkId} className="flex items-center justify-between gap-3 border-t border-border-soft py-3 text-[13px] first:border-t-0 sm:[&:nth-child(2)]:border-t-0 sm:odd:pr-4 sm:even:pl-4">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-fg">{netName[n.networkId] ?? n.networkId}</span>
                    <span className="block text-xs text-fg-3">{n.wallets} wallet{n.wallets === 1 ? "" : "s"}{n.share != null ? ` · ${formatShare(n.share)} of value` : ""}</span>
                  </span>
                  <Status tone={networkStatusTone(n.status)} className="shrink-0 text-fg-2">{COVERAGE_LABEL[n.status]}</Status>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <Sheet open={sheet === "findings"} title="Open findings" description={counts ? `${open} open across your wallets` : undefined} onClose={closeSheet}>
        {findings.length === 0 ? <Muted>Completed checks found no open findings.</Muted> : <ul className="divide-y divide-border-soft">{findings.map((f) => <FindingLine key={f.id} f={f} />)}</ul>}
        <div className="border-t border-border-soft py-3"><Link href="/threats" className={linkCls}>Open Threat Centre <Arrow /></Link></div>
      </Sheet>
      <Sheet open={sheet === "approvals"} title="Risky token approvals" description="Flagged by the approval spender check" onClose={closeSheet}>
        {approvals.length === 0 ? <Muted>Completed checks flagged no approvals. Approval Guardian lists every approval on your wallets.</Muted> : <ul className="divide-y divide-border-soft">{approvals.map((f) => <FindingLine key={f.id} f={f} />)}</ul>}
        <div className="border-t border-border-soft py-3"><Link href="/guardian" className={linkCls}>Open Approval Guardian <Arrow /></Link></div>
      </Sheet>
      <Sheet open={sheet === "monitoring"} title="Monitoring" description={walletCount > MONITOR_WALLETS ? `Your ${MONITOR_WALLETS} newest wallets` : "Each wallet and network"} onClose={closeSheet}>
        {!monitoring || monitoring.length === 0 ? (
          <Muted>No wallets yet. Add one in Wallet Intelligence and turn on monitoring on its page.</Muted>
        ) : (
          <ul className="divide-y divide-border-soft">
            {monitoring.map(({ wallet, networks: nets }) => (
              <li key={wallet.id} className="py-3">
                <Link href={`/wallets/${wallet.id}`} className="text-[13px] font-medium text-fg hover:text-brand-strong">{wallet.label ?? shortAddress(wallet.address)}</Link>
                {nets ? (
                  <ul className="mt-1.5 space-y-1 text-xs">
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
        )}
      </Sheet>
    </div>
  );
}
