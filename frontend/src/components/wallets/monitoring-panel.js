"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { apiGet, apiRequest } from "@/lib/api";
import { capabilityLabel, COVERAGE_LABEL, eventSummary, MONITORING_LABEL, MONITORING_TONE } from "@/lib/monitoring";
import { formatDateTime, reasonText, shortAddress, walletFailure } from "@/lib/wallets";

const REFRESH_MS = 30_000;
const PROVIDER_NAMES = { coingecko: "CoinGecko", alchemy: "Alchemy", goplus: "GoPlus" };

function Detail({ label, children }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-fg-2">{label}</dt>
      <dd className="text-right text-fg">{children}</dd>
    </div>
  );
}

function NetworkMonitoring({ n, onToggle, busy }) {
  const caps = n.latestRun?.capabilities ?? {};
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-fg">{n.name ?? n.networkId}</h3>
          <p className="mt-1 text-xs">
            <Status tone={MONITORING_TONE[n.status] ?? "unavailable"}>
              <span className="text-fg">{MONITORING_LABEL[n.status] ?? n.status}</span>
            </Status>
          </p>
        </div>
        <Button variant={n.enabled ? "ghost" : "primary"} onClick={() => onToggle(n.networkId, !n.enabled)} disabled={busy} className="text-xs" aria-label={`${n.enabled ? "Turn off" : "Turn on"} monitoring for ${n.name ?? n.networkId}`}>
          {n.enabled ? "Turn off" : "Turn on"}
        </Button>
      </div>
      {n.enabled && (
        <dl className="mt-3 space-y-1 text-xs">
          {n.statusReason && <p className="text-fg-2">{n.statusReason}</p>}
          <Detail label="Last successful check">{formatDateTime(n.lastSuccessfulCheckAt) ?? "None yet"}</Detail>
          <Detail label="Next check">{formatDateTime(n.nextScheduledCheckAt) ?? "Not scheduled"}</Detail>
          <Detail label="Coverage">{n.coverage ? COVERAGE_LABEL[n.coverage] : "Not known yet"}</Detail>
          {n.coverageReason && <p className="text-fg-2">{n.coverageReason}</p>}
          {n.consecutiveFailures > 0 && <Detail label="Failed checks in a row">{n.consecutiveFailures}</Detail>}
          {n.lastError && (
            <p className="text-fg-2">
              Last error {formatDateTime(n.lastError.at)}: {n.lastError.message ?? reasonText(n.lastError.type)}
            </p>
          )}
          {Object.keys(caps).length > 0 && (
            <div className="pt-1">
              <p className="text-fg-2">Latest run, {formatDateTime(n.latestRun.finishedAt)}</p>
              <ul className="mt-1 space-y-0.5">
                {Object.entries(caps).map(([c, r]) => (
                  <li key={c} className="flex justify-between gap-4">
                    <span className="text-fg-2">{capabilityLabel(c)}</span>
                    <span className="text-fg">
                      {r.status === "available" ? "Checked" : r.status === "partial" ? "Partly checked" : reasonText(r.reason)}
                      {r.providerId ? ` · ${PROVIDER_NAMES[r.providerId] ?? r.providerId}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </dl>
      )}
    </li>
  );
}

function EventRow({ e, network }) {
  return (
    <li className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="text-fg">{eventSummary(e, { nativeCurrency: network?.nativeCurrency })}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-fg-2">
          <span>{network?.name ?? e.networkId}</span>
          <span>Source: {PROVIDER_NAMES[e.providerId] ?? e.providerId}</span>
          {e.evidence?.baseline && <span>Present when monitoring started</span>}
        </p>
      </div>
      <div className="shrink-0 text-xs text-fg-2 sm:text-right">
        <p>{e.occurredAt ? formatDateTime(e.occurredAt) : `Seen ${formatDateTime(e.observedAt)}`}</p>
        {e.txHash && <span className="font-mono" title={e.txHash}>{shortAddress(e.txHash)}</span>}
      </div>
    </li>
  );
}

export function MonitoringPanel({ wallet, onEnabledChange }) {
  const session = useSession();
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [events, setEvents] = useState({ items: [], nextCursor: null, error: null });
  const [busy, setBusy] = useState(false);
  const networks = Object.fromEntries(wallet.networks.map((n) => [n.networkId, n]));

  const load = useCallback(async () => {
    const [s, ev] = await Promise.all([apiGet(`/v1/wallets/${wallet.id}/monitoring`), apiGet(`/v1/wallets/${wallet.id}/monitoring/events?limit=20`)]);
    if (s.kind === "ok") setState({ loading: false, data: s.data, error: null });
    else setState((x) => ({ ...x, loading: false, error: walletFailure(s, session, "Monitoring status could not be loaded.") }));
    if (ev.kind === "ok") setEvents({ items: ev.data.items, nextCursor: ev.data.nextCursor, error: null });
    else setEvents((x) => ({ ...x, error: walletFailure(ev, session, "Observed activity could not be loaded.") }));
  }, [wallet.id, session]);

  // First load right away, then refresh while the page is visible.
  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  async function setEnabled(enabled, networkIds) {
    setBusy(true);
    const res = await apiRequest("PATCH", `/v1/wallets/${wallet.id}/monitoring`, { body: { enabled, ...(networkIds ? { networks: networkIds } : {}) }, csrfToken: session.csrfToken });
    setBusy(false);
    if (res.kind === "ok") {
      setState({ loading: false, data: res.data, error: null });
      onEnabledChange?.(res.data.networks);
    } else setState((x) => ({ ...x, error: walletFailure(res, session, "Monitoring could not be changed.") }));
  }

  async function more() {
    const res = await apiGet(`/v1/wallets/${wallet.id}/monitoring/events?limit=20&cursor=${encodeURIComponent(events.nextCursor)}`);
    if (res.kind === "ok") setEvents((x) => ({ items: [...x.items, ...res.data.items], nextCursor: res.data.nextCursor, error: null }));
    else setEvents((x) => ({ ...x, error: walletFailure(res, session, "More activity could not be loaded.") }));
  }

  const list = state.data?.networks ?? [];
  const anyOn = list.some((n) => n.enabled);
  const allOn = list.length > 0 && list.every((n) => n.enabled);
  const anyChecked = list.some((n) => n.enabled && n.lastSuccessfulCheckAt);
  // Never read an empty list as "nothing happened" unless a check actually succeeded.
  const emptyText = !anyOn
    ? "Turn on monitoring to record new activity."
    : !anyChecked
      ? "No successful check yet, so no activity can be reported."
      : "No new activity in the checks that succeeded. Coverage can be partial; see each network.";

  return (
    <Panel
      id="monitoring"
      title="Monitoring"
      description="Checks this wallet in the background on a schedule. Separate from the on-demand data below. Observed activity is not a security finding."
    >
      {state.error && <div className="mb-3"><FormMessage>{state.error}</FormMessage></div>}
      {state.loading && <p className="text-sm text-fg-2" role="status">Loading monitoring status</p>}
      {state.data && (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {!allOn && <Button variant="primary" onClick={() => setEnabled(true)} disabled={busy}>Turn on for all networks</Button>}
            {anyOn && <Button variant="ghost" onClick={() => setEnabled(false)} disabled={busy}>Turn off for all</Button>}
          </div>
          <ul className="divide-y divide-border">
            {list.map((n) => (
              <NetworkMonitoring key={n.networkId} n={n} busy={busy} onToggle={(id, on) => setEnabled(on, [id])} />
            ))}
          </ul>
        </>
      )}

      <div className="mt-6 border-t border-border pt-4">
        <h3 className="text-sm font-medium text-fg">Observed activity</h3>
        <p className="mt-1 text-xs text-fg-2">New activity seen by monitoring, newest first. Shown as the data provider reported it.</p>
        {events.error && <div className="mt-2"><FormMessage>{events.error}</FormMessage></div>}
        {events.items.length === 0 ? (
          <p className="mt-3 text-sm text-fg-2">{emptyText}</p>
        ) : (
          <ul className="mt-1 divide-y divide-border">
            {events.items.map((e) => (
              <EventRow key={e.id} e={e} network={networks[e.networkId]} />
            ))}
          </ul>
        )}
        {events.nextCursor && (
          <Button variant="ghost" onClick={more} className="mt-2 text-xs">Load more</Button>
        )}
      </div>
    </Panel>
  );
}
