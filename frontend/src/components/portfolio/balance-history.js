"use client";

import { useEffect, useState } from "react";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { apiGet } from "@/lib/api";
import { coverageText, excludedText, formatSignedAmount, formatSignedPct, formatSignedUsd, holdingsText, notComparableText, PERIODS, STATUS_LABEL, valueReason } from "@/lib/history";
import { formatDateTime, formatUsd, walletFailure } from "@/lib/wallets";
import { useSession } from "@/components/session-provider";
import { networkName } from "@/lib/networks";

const th = "py-2 pr-4 text-left text-xs font-normal text-fg-3";
const td = "py-2 pr-4 align-top";
const ASSET_ROWS = 25;
const NOT_COMPARED_ROWS = 10;
// The largest changes first, then a few assets that could not be compared so the reason stays visible.
function visibleAssets(assets, all) {
  if (all) return assets;
  const compared = assets.filter((a) => a.status !== "not_comparable");
  return [...compared.slice(0, ASSET_ROWS), ...assets.filter((a) => a.status === "not_comparable").slice(0, NOT_COMPARED_ROWS)];
}

// Balance history from stored daily snapshots. No provider is called for it.
export function BalanceHistory({ walletId, labelOf }) {
  const session = useSession();
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let off = false;
    queueMicrotask(() => {
      if (off) return;
      setData(null);
      setError(null);
      apiGet(`/v1/portfolio/history?days=${days}${walletId ? `&walletId=${encodeURIComponent(walletId)}` : ""}`).then((r) => {
        if (off) return;
        if (r.kind === "ok") setData(r.data);
        else setError(walletFailure(r, session, "Balance history could not be loaded."));
      });
    });
    return () => {
      off = true;
    };
  }, [days, walletId, session]);

  const c = data?.changes;
  const t = c?.totals;
  return (
    <Panel id="pf-changes" title="Balance history" description={`From daily snapshots. Kept for ${data?.retentionDays ?? 90} days. Values are USD at the time of each snapshot.`}>
      <div className="mb-3 flex items-center gap-2 text-sm">
        <label htmlFor="pf-period" className="text-fg-2">Period</label>
        <select id="pf-period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-md border border-border bg-surface-2 px-2 py-1 text-fg">
          {PERIODS.map((p) => (
            <option key={p.days} value={p.days}>{p.label}</option>
          ))}
        </select>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      {!data && !error && <p className="text-sm text-fg-2">Loading history.</p>}
      {data && c.status !== "available" && (
        <p className="text-sm text-fg-2" data-testid="pf-history-unavailable">
          <Status tone="unavailable">Unavailable</Status> Balance changes need two snapshots of the same wallet network inside this period. Nothing is shown as zero.
        </p>
      )}
      {data && c.status === "available" && (
        <div data-testid="pf-history">
          {!t && (
            <p className="text-sm text-fg-2" data-testid="pf-history-no-total">
              <Status tone="unavailable">Unavailable</Status> No portfolio total or percentage change. Every wallet network in this period has a partial snapshot, which holds only the largest holdings.
            </p>
          )}
          {c.partial && (
            <div className="mb-3 text-sm text-fg-2" data-testid="pf-history-partial">
              <Status tone="warning">Partial</Status> {c.partial.networks} wallet network{c.partial.networks === 1 ? "" : "s"} with a partial snapshot. {c.partial.comparedAssets} asset{c.partial.comparedAssets === 1 ? "" : "s"} captured in both snapshots changed by {formatSignedUsd(c.partial.changeUsd)} ({formatSignedUsd(c.partial.balanceEffectUsd)} from balance changes, {formatSignedUsd(c.partial.priceEffectUsd)} from price moves). {c.partial.notComparableAssets} asset{c.partial.notComparableAssets === 1 ? "" : "s"} not compared. This is not a portfolio total.
            </div>
          )}
          {t && (
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-4"><dt className="text-fg-3">Value at start</dt><dd className="tabular-nums text-fg">{formatUsd(t.startValueUsd)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-fg-3">Value at end</dt><dd className="tabular-nums text-fg">{formatUsd(t.endValueUsd)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-fg-3">Change</dt><dd className="tabular-nums text-fg" data-testid="pf-history-change">{formatSignedUsd(t.changeUsd)}{formatSignedPct(t.changePct) ? ` (${formatSignedPct(t.changePct)})` : ""}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-fg-3">From balance changes</dt><dd className="tabular-nums text-fg" data-testid="pf-history-balance">{formatSignedUsd(t.balanceEffectUsd)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-fg-3">From price moves</dt><dd className="tabular-nums text-fg" data-testid="pf-history-price">{formatSignedUsd(t.priceEffectUsd)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-fg-3">Not explained</dt><dd className="tabular-nums text-fg">{formatSignedUsd(t.unexplainedUsd)}</dd></div>
          </dl>
          )}
          <p className="mt-2 text-xs text-fg-3">
            {t ? `Snapshots from ${formatDateTime(t.oldestStartAt)} to ${formatDateTime(t.latestEndAt)}.` : ""}
            {t && c.basis === "partial" ? ` Partial: ${t.unpricedAssets} unpriced asset reading${t.unpricedAssets === 1 ? "" : "s"}, ${t.networksExcluded} network${t.networksExcluded === 1 ? "" : "s"} without enough history, ${t.networksPartial} network${t.networksPartial === 1 ? "" : "s"} with partial snapshots left out of these totals. Totals cover priced assets on complete networks only.` : ""}
            {" "}{c.counts.new} new, {c.counts.removed} removed, {c.counts.changed} changed, {c.counts.notComparable} not compared. New means new in the snapshots, not proof of a purchase.
          </p>

          {c.assets.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[44rem] text-sm" data-testid="pf-history-assets">
                <thead>
                  <tr><th className={th}>Asset</th><th className={th}>Balance</th><th className={th}>Balance change</th><th className={th}>Value change</th><th className={th}>Balance effect</th><th className={th}>Price effect</th></tr>
                </thead>
                <tbody>
                  {visibleAssets(c.assets, showAll).map((a) => (
                    <tr key={a.key} className="border-t border-border" data-testid="pf-history-asset">
                      <td className={td}><span className="text-fg">{a.symbol ?? "Unnamed token"}</span> <span className="text-fg-3">on {networkName(a.networkId)}</span><br /><span className="text-xs text-fg-3">{STATUS_LABEL[a.status]}</span></td>
                      {a.status !== "not_comparable" && <td className={`${td} tabular-nums`}>{a.balance.start ?? "-"} to {a.balance.end ?? "-"}</td>}
                      {a.status !== "not_comparable" && <td className={`${td} tabular-nums`}>{formatSignedAmount(a.balance.change) ?? "-"}{formatSignedPct(a.balance.changePct) ? ` (${formatSignedPct(a.balance.changePct)})` : ""}</td>}
                      {a.status === "not_comparable" ? (
                        <td className={`${td} text-fg-3`} colSpan={4} data-testid="pf-history-not-compared">{notComparableText(a.reason)}</td>
                      ) : a.value.status === "available" ? (
                        <>
                          <td className={`${td} tabular-nums`}>{formatSignedUsd(a.value.changeUsd)}{formatSignedPct(a.value.changePct) ? ` (${formatSignedPct(a.value.changePct)})` : ""}</td>
                          <td className={`${td} tabular-nums`}>{formatSignedUsd(a.value.balanceEffectUsd)}</td>
                          <td className={`${td} tabular-nums`}>{formatSignedUsd(a.value.priceEffectUsd)}{formatSignedPct(a.value.priceChangePct) ? ` (${formatSignedPct(a.value.priceChangePct)} price)` : ""}</td>
                        </>
                      ) : (
                        <td className={`${td} text-fg-3`} colSpan={3}>Not available. {valueReason(a.value.reason)}.</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {c.assets.length > visibleAssets(c.assets, false).length && (
                <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-sm text-fg-2 underline" data-testid="pf-history-toggle">
                  {showAll ? `Show the largest ${ASSET_ROWS}` : `Showing ${visibleAssets(c.assets, false).length} of ${c.assets.length} assets. Show all`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {data && (
        <div className="mt-4 border-t border-border pt-3" data-testid="pf-history-coverage">
          <h3 className="text-xs text-fg-3">Coverage</h3>
          <ul className="mt-1 space-y-1 text-sm text-fg-2">
            {data.coverage.map((cv) => {
              const excluded = c.networks.find((n) => n.walletId === cv.walletId && n.networkId === cv.networkId && !n.included);
              return (
                <li key={`${cv.walletId}|${cv.networkId}`}>
                  {labelOf(cv.walletId)} on {networkName(cv.networkId)}: {coverageText(cv)}
                  {cv.last ? ` Latest ${formatDateTime(cv.last)}.` : ""}
                  {cv.latest?.completeness === "partial" && <span data-testid="pf-history-coverage-partial"> {holdingsText(cv.latest)}</span>}
                  {cv.partialSnapshots > 0 && cv.latest?.completeness !== "partial" ? ` ${cv.partialSnapshots} earlier snapshot${cv.partialSnapshots === 1 ? " is" : "s are"} partial.` : ""}
                  {excluded ? ` ${excludedText(excluded.reason)}` : ""}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Panel>
  );
}
