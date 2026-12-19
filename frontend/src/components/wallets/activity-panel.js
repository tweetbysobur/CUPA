"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { apiGet } from "@/lib/api";
import { formatDate, formatDateTime, formatUnits, formatUsd, reasonText, shortAddress, shortAmount, walletFailure, WALLET_DATA_TIMEOUT_MS } from "@/lib/wallets";
import { NetworkState } from "./network-state";

const TABS = [
  { id: "activity", label: "Token transfers" },
  { id: "native-transfers", label: "Native coin" },
  { id: "trades", label: "DEX trades" },
];

const DAY = 24 * 60 * 60 * 1000;

// Dates in the user's local time zone, matching the local timestamps shown in each row.
function toInputDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Inclusive local date range, sent to the API as an ISO (UTC) window.
// Starts at local midnight on the first day and ends at the end of the last day, or now if sooner.
function windowFromInputs(from, to) {
  const start = new Date(`${from}T00:00:00`);
  let end = new Date(`${to}T23:59:59.999`);
  const now = new Date();
  if (end > now) end = now;
  return { from: start.toISOString(), to: end.toISOString() };
}

const TIME_ZONE = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;

function TxHash({ hash }) {
  return <span className="font-mono text-xs text-fg-2" title={hash}>{shortAddress(hash)}</span>;
}

function TransferRow({ t }) {
  const amount = t.token.decimalsKnown ? formatUnits(t.rawAmount, t.token.decimals) : null;
  const other = t.direction === "in" ? t.from : t.to;
  return (
    <li className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="text-fg">
          {t.direction === "in" ? "Received" : "Sent"}{" "}
          {amount !== null ? (
            <span className="tabular-nums" title={`${amount} ${t.token.symbol ?? ""}`}>{shortAmount(amount)}</span>
          ) : (
            <span className="text-fg-2">{t.rawAmount} raw units (decimals unknown)</span>
          )}{" "}
          {t.token.symbol ?? shortAddress(t.token.address)}
        </p>
        <p className="mt-0.5 text-xs text-fg-2">
          {t.direction === "in" ? "From" : "To"} <span className="font-mono" title={other}>{shortAddress(other)}</span>
        </p>
      </div>
      <div className="shrink-0 text-xs text-fg-2 sm:text-right">
        <p>{formatDateTime(t.timestamp) ?? "Time not reported"}</p>
        <TxHash hash={t.txHash} />
      </div>
    </li>
  );
}

// Native coin rows. EVM rows are transfers with a counterparty. Solana rows are
// balance changes of the wallet account, which include fees it paid.
function NativeRow({ t, symbol }) {
  const amount = formatUnits(t.rawAmount, t.decimals);
  const change = t.kind === "balance_change";
  const other = t.direction === "in" ? t.from : t.to;
  const verb = change ? (t.direction === "in" ? "Balance up" : "Balance down") : t.direction === "self" ? "Sent to itself" : t.direction === "in" ? "Received" : "Sent";
  return (
    <li className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="text-fg">
          {verb} <span className="tabular-nums" title={`${amount} ${symbol}`}>{shortAmount(amount)}</span> {symbol}
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-fg-2">
          {!change && other && t.direction !== "self" && (
            <span>
              {t.direction === "in" ? "From" : "To"} <span className="font-mono" title={other}>{shortAddress(other)}</span>
            </span>
          )}
          {t.kind === "internal" && <span>Sent by a contract call</span>}
          {change && t.feePaid !== "0" && <span>Includes fee of {formatUnits(t.feePaid, t.decimals)} {symbol}</span>}
          {t.failed && <span className="text-fg">Transaction failed</span>}
        </p>
      </div>
      <div className="shrink-0 text-xs text-fg-2 sm:text-right">
        <p>{formatDateTime(t.timestamp) ?? "Time not reported"}</p>
        <TxHash hash={t.txHash} />
      </div>
    </li>
  );
}

const EMPTY = {
  activity: "No token transfers found in this window.",
  "native-transfers": "No native coin movements found in this window.",
  trades: "No DEX trades found in this window.",
};

function TradeSide({ side }) {
  return (
    <span>
      <span className="tabular-nums" title={side.amount ?? ""}>{side.amount ? shortAmount(side.amount) : "Amount not reported"}</span>{" "}
      <span className="font-mono text-xs text-fg-2" title={side.token}>{shortAddress(side.token)}</span>
    </span>
  );
}

function TradeRow({ t }) {
  const volume = formatUsd(t.volumeUsd);
  return (
    <li className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="text-fg">
          <TradeSide side={t.from} /> <span className="text-fg-2">to</span> <TradeSide side={t.to} />
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-fg-2">
          <span>{t.walletRole === "tx_sender" ? "Sent by this wallet" : "Sender not confirmed"}</span>
          {volume && <span>Volume {volume}</span>}
          {t.pool?.dex && <span>{t.pool.dex}</span>}
          {t.providerFlags?.anomalous && <span className="text-fg-3">Flagged anomalous by CoinGecko</span>}
        </p>
      </div>
      <div className="shrink-0 text-xs text-fg-2 sm:text-right">
        <p>{formatDateTime(t.timestamp) ?? "Time not reported"}</p>
        <TxHash hash={t.txHash} />
      </div>
    </li>
  );
}

function NetworkHistory({ name, result, kind, onMore, loadingMore }) {
  const d = result.data;
  const [all, setAll] = useState(false);
  const rows = d ? (all ? d.items : d.items.slice(0, 10)) : [];
  return (
    <section aria-label={name} className="py-4 first:pt-0 last:pb-0">
      <h3 className="text-sm font-medium text-fg">{name}</h3>
      <div className="mt-2">
        <NetworkState result={result} />
      </div>
      {d && (
        <>
          <p className="mt-2 text-xs text-fg-2">
            {formatDate(d.window.from)} to {formatDate(d.window.to)}.
            {d.malformedRows > 0 && ` ${d.malformedRows} rows could not be verified and are not shown.`}
            {d.unrelatedRows > 0 && ` ${d.unrelatedRows} rows did not involve this wallet and are not shown.`}
          </p>
          {d.limitations?.includes("internal_transfers_not_covered") && (
            <p className="mt-1 text-xs text-fg-2">Coin sent to this wallet by contracts is not covered on this network, so this list can be incomplete.</p>
          )}
          {d.items.length === 0 ? (
            <p className="mt-2 text-sm text-fg-2">{EMPTY[kind]}</p>
          ) : (
            <ul className="mt-1 divide-y divide-border">
              {rows.map((t, i) =>
                kind === "activity" ? (
                  <TransferRow key={`${t.txHash}-${i}`} t={t} />
                ) : kind === "native-transfers" ? (
                  <NativeRow key={`${t.uniqueId ?? t.txHash}-${i}`} t={t} symbol={d.symbol} />
                ) : (
                  <TradeRow key={`${t.txHash}-${i}`} t={t} />
                ),
              )}
            </ul>
          )}
          {d.items.length > 10 && (
            <Button variant="ghost" onClick={() => setAll((v) => !v)} className="mt-2 text-xs">
              {all ? "Show first 10" : `Show all ${d.items.length}`}
            </Button>
          )}
          {(all || d.items.length <= 10) && d.nextCursor && (
            <div className="mt-2">
              <Button variant="ghost" onClick={onMore} disabled={loadingMore} className="text-xs">
                {loadingMore ? "Loading" : "Load more"}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function ActivityPanel({ wallet }) {
  const session = useSession();
  const names = Object.fromEntries(wallet.networks.map((n) => [n.networkId, n.name]));
  const today = new Date();
  const [tab, setTab] = useState("activity");
  const [network, setNetwork] = useState("");
  const [from, setFrom] = useState(toInputDate(new Date(today.getTime() - 7 * DAY)));
  const [to, setTo] = useState(toInputDate(today));
  const [query, setQuery] = useState(() => ({ tab: "activity", network: "", ...windowFromInputs(toInputDate(new Date(today.getTime() - 7 * DAY)), toInputDate(today)) }));
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [loadingMore, setLoadingMore] = useState(null);
  const [formError, setFormError] = useState(null);

  const fetchPage = useCallback(
    async (params) => {
      const qs = new URLSearchParams(params).toString();
      return apiGet(`/v1/wallets/${wallet.id}/${query.tab}?${qs}`, { timeoutMs: WALLET_DATA_TIMEOUT_MS });
    },
    [wallet.id, query.tab],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setState((s) => ({ ...s, loading: true, error: null }));
      const params = { from: query.from, to: query.to };
      if (query.network) params.network = query.network;
      const res = await fetchPage(params);
      if (cancelled) return;
      if (res.kind === "ok") setState({ loading: false, data: res.data, error: null });
      else setState({ loading: false, data: null, error: walletFailure(res, session, "Activity could not be loaded.") });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, fetchPage]);

  function apply(e) {
    e.preventDefault();
    setFormError(null);
    if (!from || !to || from > to) {
      setFormError("Choose a start date on or before the end date.");
      return;
    }
    const w = windowFromInputs(from, to);
    if (new Date(w.to) - new Date(w.from) > 30 * DAY) {
      setFormError("The date range cannot exceed 30 days.");
      return;
    }
    setQuery({ tab, network, ...w });
  }

  function onTabKey(e) {
    const i = TABS.findIndex((t) => t.id === query.tab);
    const next = { ArrowRight: (i + 1) % TABS.length, ArrowLeft: (i - 1 + TABS.length) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    switchTab(TABS[next].id);
    document.getElementById(`activity-tab-${TABS[next].id}`)?.focus();
  }

  function switchTab(id) {
    setTab(id);
    setQuery((q) => ({ ...q, tab: id }));
  }

  async function more(networkId, cursor) {
    setLoadingMore(networkId);
    const res = await fetchPage({ cursor });
    setLoadingMore(null);
    if (res.kind !== "ok") {
      setState((s) => ({ ...s, error: walletFailure(res, session, "More activity could not be loaded.") }));
      return;
    }
    const page = res.data.networks.find((n) => n.networkId === networkId);
    // A failed next page keeps what is already shown and its cursor, so the user can retry.
    if (!page?.data) {
      setState((s) => ({ ...s, error: `More activity for ${names[networkId] ?? networkId} could not be loaded. ${page?.reason ? reasonText(page.reason) : ""}`.trim() }));
      return;
    }
    setState((s) => ({
      ...s,
      error: null,
      data: {
        ...s.data,
        networks: s.data.networks.map((n) => {
          if (n.networkId !== networkId) return n;
          return { ...page, data: { ...page.data, items: [...n.data.items, ...page.data.items] } };
        }),
      },
    }));
  }

  return (
    <Panel id="activity" title="Activity" description="Read on demand from the data provider. Not a security assessment.">
      <div role="tablist" aria-label="Activity type" onKeyDown={onTabKey} className="mb-4 flex gap-1 border-b border-border">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            id={`activity-tab-${t.id}`}
            aria-controls="activity-tabpanel"
            tabIndex={query.tab === t.id ? 0 : -1}
            aria-selected={query.tab === t.id}
            onClick={() => switchTab(t.id)}
            className={`-mb-px min-h-9 border-b-2 px-3 text-sm ${query.tab === t.id ? "border-accent text-fg" : "border-transparent text-fg-2 hover:text-fg"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="activity-tabpanel" aria-labelledby={`activity-tab-${query.tab}`}>
      <form onSubmit={apply} className="mb-2 flex flex-wrap items-end gap-3" aria-describedby="activity-range-hint">
        <label className="text-xs text-fg-2">
          From
          <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="mt-1 block min-h-9 rounded-md border border-border bg-surface-2 px-2 text-sm text-fg" />
        </label>
        <label className="text-xs text-fg-2">
          To
          <input type="date" value={to} max={toInputDate(today)} onChange={(e) => setTo(e.target.value)} className="mt-1 block min-h-9 rounded-md border border-border bg-surface-2 px-2 text-sm text-fg" />
        </label>
        <label className="text-xs text-fg-2">
          Network
          <select value={network} onChange={(e) => setNetwork(e.target.value)} className="mt-1 block min-h-9 rounded-md border border-border bg-surface-2 px-2 text-sm text-fg">
            <option value="">All networks</option>
            {wallet.networks.map((n) => (
              <option key={n.networkId} value={n.networkId}>{n.name}</option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={state.loading}>Apply</Button>
      </form>
      <p id="activity-range-hint" className="mb-4 text-xs text-fg-2">
        Dates and times use your time zone{TIME_ZONE ? ` (${TIME_ZONE})` : ""}. Each range runs from the start of the first day to the end of the last, up to 30 days.
      </p>
      {formError && <div className="mb-3"><FormMessage>{formError}</FormMessage></div>}

      {query.tab === "activity" && (
        <p className="mb-4 text-xs text-fg-2">Token transfers only. Native coin movements are in the Native coin tab.</p>
      )}
      {query.tab === "native-transfers" && (
        <p className="mb-4 text-xs text-fg-2">Native coin only, such as ETH, BNB, POL, MON and SOL. On Solana each row is the change in the wallet balance, which includes fees it paid.</p>
      )}

      {state.error && <FormMessage>{state.error}</FormMessage>}
      {state.loading && <p className="text-sm text-fg-2" role="status">Loading activity. This can take up to 20 seconds.</p>}
      {!state.loading && state.data && (
        <div className="divide-y divide-border">
          {state.data.networks.map((n) => (
            <NetworkHistory
              key={n.networkId}
              name={names[n.networkId] ?? n.networkId}
              result={n}
              kind={query.tab}
              loadingMore={loadingMore === n.networkId}
              onMore={() => more(n.networkId, n.data.nextCursor)}
            />
          ))}
        </div>
      )}
      </div>
    </Panel>
  );
}
