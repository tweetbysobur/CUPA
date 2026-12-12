"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { TokenLogo } from "@/components/ui/token-logo";
import { BalanceHistory } from "@/components/portfolio/balance-history";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet } from "@/lib/api";
import { networkName } from "@/lib/networks";
import { basisText, formatShare, investigateHref, issueText, networkStatusTone } from "@/lib/portfolio";
import { formatDateTime, formatUsd, reasonText, shortAddress, walletFailure } from "@/lib/wallets";

const NETWORK_STATUS_LABEL = { complete: "Complete", partial: "Partial", unavailable: "Unavailable" };
const th = "py-2 pr-4 text-left text-xs font-normal text-fg-3";
const td = "py-2 pr-4 align-top";

export function Portfolio() {
  const session = useSession();
  const verified = session.user?.verified === true;
  const [walletId, setWalletId] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showUnpriced, setShowUnpriced] = useState(false);
  const latest = useRef(0);

  const load = useCallback(
    async (id) => {
      const n = ++latest.current;
      setLoading(true);
      setError(null);
      const r = await apiGet(`/v1/portfolio${id ? `?walletId=${encodeURIComponent(id)}` : ""}`, { timeoutMs: 45000 });
      if (n !== latest.current) return; // a newer request replaced this one
      setLoading(false);
      if (r.kind === "ok") setData(r.data);
      else {
        setData(null);
        setError(walletFailure(r, session, "The portfolio could not be loaded.") || "The portfolio could not be loaded. Press Refresh to try again.");
      }
    },
    [session],
  );

  useEffect(() => {
    if (session.user && verified) queueMicrotask(() => load(walletId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletId, verified, session.user?.id]);

  // Never a blank page: while the session is read, say so.
  if (!session.user) return <p role="status" className="text-sm text-fg-2">Loading your account</p>;
  if (!verified) return <VerifyEmailNotice />;

  const wallets = data?.wallets ?? [];
  // Tokens with no market price (often airdropped or spam tokens) are folded away until asked for.
  const assets = data?.assets ?? [];
  const unpriced = assets.filter((a) => !a.valued);
  const shownAssets = showUnpriced || unpriced.length === assets.length ? assets : assets.filter((a) => a.valued);
  const labelOf = (id) => {
    const w = wallets.find((x) => x.id === id);
    return w ? w.label || shortAddress(w.address) : shortAddress(id);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="pf-wallet" className="mb-1 block text-sm text-fg">
            Wallets
          </label>
          <select id="pf-wallet" value={walletId} onChange={(e) => setWalletId(e.target.value)} className="min-h-9 min-w-48 rounded-md border border-border bg-surface-2 px-2 text-sm text-fg">
            <option value="">All wallets</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label || shortAddress(w.address)}
              </option>
            ))}
          </select>
        </div>
        <Button onClick={() => load(walletId)} disabled={loading}>
          {loading ? "Reading balances" : "Refresh"}
        </Button>
      </div>

      {loading && !data && (
        <Panel id="pf-loading" title="Reading balances">
          <p role="status" className="text-sm text-fg-2">
            Asking the data providers for balances on every selected network. This can take up to 30 seconds.
          </p>
        </Panel>
      )}
      {error && (
        <Panel id="pf-error" title="Portfolio unavailable">
          <p role="alert" className="text-sm text-danger">{error}</p>
        </Panel>
      )}

      {!loading && !data && !error && (
        <Panel id="pf-idle" title="Portfolio not read yet">
          <p className="text-sm text-fg-2">Press Refresh to read the balances of your wallets now.</p>
        </Panel>
      )}

      {data && data.wallets.length === 0 && (
        <Panel id="pf-empty" title="No wallets yet">
          <EmptyState title="There is nothing to show.">
            Add a wallet in <Link href="/wallets" className="underline">Wallet Intelligence</Link>. The portfolio is built from the balances of your wallets.
          </EmptyState>
        </Panel>
      )}

      {data && data.wallets.length > 0 && (
        <>
          <Panel id="pf-summary" title="Valued portfolio" description="Informational. A value is not a security verdict.">
            <p className="text-3xl font-medium tabular-nums text-fg" data-testid="pf-total">
              {data.totals.valuedAssets > 0 ? formatUsd(data.totals.valuedUsd) : "No value"}
            </p>
            <p className="mt-2 text-sm text-fg-2" data-testid="pf-basis">{basisText(data)}</p>
            <p className="mt-1 text-xs text-fg-3">
              {data.totals.wallets} wallet{data.totals.wallets === 1 ? "" : "s"} · {data.totals.networksComplete} of {data.totals.networks} network reads complete · oldest data {formatDateTime(data.oldestDataAt) ?? "unknown"}
            </p>
          </Panel>

          <Panel id="pf-assets" title="Assets" description="Across the selected wallets, one line per asset per network. Most valuable first.">
            {data.assetsOmitted > 0 && (
              <p className="mb-3 text-sm text-fg-2" data-testid="pf-omitted">
                Showing the {data.assets.length} largest of {data.assetsTotal} assets. The totals, shares and concentration cover all {data.assetsTotal}.
              </p>
            )}
            {data.assets.length === 0 ? (
              <EmptyState title="No balances were read.">Every network read failed or the wallets are empty. See the status below.</EmptyState>
            ) : (
              <>
              {/* On a phone each asset is a short card: name and value on top, amount and share under it. */}
              <ul className="divide-y divide-border sm:hidden" data-testid="pf-asset-list">
                {shownAssets.map((a) => {
                  const href = investigateHref(a);
                  return (
                    <li key={a.key} className="py-3 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <span className="flex min-w-0 items-start gap-2">
                          <TokenLogo url={a.logoUrl} symbol={a.symbol} size={24} className="mt-0.5" />
                          <span className="min-w-0">
                            <span className="block truncate text-fg">{a.symbol ?? "Unnamed token"}</span>
                            <span className="block text-xs text-fg-3">{networkName(a.networkId)}{a.contract ? <> · <span className="font-mono">{shortAddress(a.contract)}</span></> : null}</span>
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block tabular-nums text-fg">{a.valued ? formatUsd(a.valueUsd) : "No value"}</span>
                          <span className="block text-xs tabular-nums text-fg-3">{formatShare(a.share)}</span>
                        </span>
                      </div>
                      <p className="mt-1 break-all pl-8 text-xs tabular-nums text-fg-2">{a.amount ?? "Unknown"}</p>
                      {(a.issues.length > 0 || href) && (
                        <div className="mt-1 pl-8 text-xs text-fg-2">
                          {a.issues.map((i) => (
                            <span key={i} className="block">{issueText(i)}</span>
                          ))}
                          {href && <Link href={href} className="underline">Investigate token</Link>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead>
                    <tr>
                      <th className={th}>Asset</th>
                      <th className={th}>Network</th>
                      <th className={`${th} text-right`}>Amount</th>
                      <th className={`${th} text-right`}>Value</th>
                      <th className={`${th} text-right`}>Share</th>
                      <th className={th}>Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {shownAssets.map((a) => {
                      const href = investigateHref(a);
                      return (
                        <tr key={a.key} data-testid="pf-asset">
                          <td className={td}>
                            <span className="flex items-start gap-2">
                              <TokenLogo url={a.logoUrl} symbol={a.symbol} size={24} className="mt-0.5" />
                              <span>
                                <span className="text-fg">{a.symbol ?? "Unnamed token"}</span>
                                {a.contract && <span className="block font-mono text-xs text-fg-3">{shortAddress(a.contract)}</span>}
                              </span>
                            </span>
                          </td>
                          <td className={`${td} text-fg-2`}>{networkName(a.networkId)}</td>
                          <td className={`${td} text-right tabular-nums text-fg-2`}>{a.amount ?? "Unknown"}</td>
                          <td className={`${td} text-right tabular-nums text-fg`}>{a.valued ? formatUsd(a.valueUsd) : "No value"}</td>
                          <td className={`${td} text-right tabular-nums text-fg-2`}>{formatShare(a.share)}</td>
                          <td className={`${td} text-fg-2`}>
                            {a.issues.map((i) => (
                              <span key={i} className="block">{issueText(i)}</span>
                            ))}
                            {href && (
                              <Link href={href} className="underline">
                                Investigate token
                              </Link>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {unpriced.length > 0 && unpriced.length < assets.length && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-sm text-fg-2">
                  <p>
                    {unpriced.length} {unpriced.length === 1 ? "token has" : "tokens have"} no market price, so {unpriced.length === 1 ? "it is" : "they are"} not in the total. Unpriced tokens are often airdrops or spam. Never approve or trade one you don&apos;t recognise.
                  </p>
                  <Button onClick={() => setShowUnpriced((v) => !v)}>{showUnpriced ? "Hide unpriced tokens" : "Show unpriced tokens"}</Button>
                </div>
              )}
              </>
            )}
          </Panel>

          <div className="grid gap-4 md:grid-cols-2">
            <Panel id="pf-networks" title="By network" description="Share of the valued total.">
              {data.byNetwork.length === 0 ? (
                <EmptyState title="No valued assets." />
              ) : (
                <ul className="space-y-1 text-sm">
                  {data.byNetwork.map((n) => (
                    <li key={n.networkId} className="flex justify-between gap-4">
                      <span className="text-fg-2">{networkName(n.networkId)}</span>
                      <span className="tabular-nums text-fg">{formatUsd(n.valueUsd)} · {formatShare(n.share)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel id="pf-wallets" title="By wallet" description="Share of the valued total.">
              {data.byWallet.length === 0 ? (
                <EmptyState title="No valued assets." />
              ) : (
                <ul className="space-y-1 text-sm">
                  {data.byWallet.map((w) => (
                    <li key={w.walletId} className="flex justify-between gap-4">
                      <span className="min-w-0 truncate text-fg-2">{labelOf(w.walletId)}</span>
                      <span className="tabular-nums text-fg">{formatUsd(w.valueUsd)} · {formatShare(w.share)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <Panel id="pf-concentration" title="Concentration" description="How much of the valued portfolio sits in a few places. Thresholds are provisional.">
            {data.concentration.status === "unavailable" ? (
              <EmptyState title="Concentration cannot be measured.">No asset has both a price and a value.</EmptyState>
            ) : (
              <div className="space-y-3 text-sm">
                <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                  <div className="flex justify-between gap-4"><dt className="text-fg-2">Largest asset</dt><dd className="tabular-nums text-fg" data-testid="pf-top-share">{formatShare(data.concentration.topAssetShare)}</dd></div>
                  <div className="flex justify-between gap-4"><dt className="text-fg-2">Top three assets</dt><dd className="tabular-nums text-fg">{formatShare(data.concentration.topThreeShare)}</dd></div>
                  <div className="flex justify-between gap-4"><dt className="text-fg-2">Largest network</dt><dd className="tabular-nums text-fg">{formatShare(data.concentration.topNetworkShare)}</dd></div>
                  <div className="flex justify-between gap-4"><dt className="text-fg-2">Effective number of assets</dt><dd className="tabular-nums text-fg">{data.concentration.effectiveAssets}</dd></div>
                </dl>
                {data.concentration.insights.length === 0 ? (
                  <p className="text-fg-2">No single asset or network passes the provisional thresholds.</p>
                ) : (
                  <ul className="space-y-1">
                    {data.concentration.insights.map((i) => (
                      <li key={i.code}><Status tone="warning">{i.text}</Status></li>
                    ))}
                  </ul>
                )}
                {data.concentration.basis === "partial" && <p className="text-fg-3">Measured over valued assets only. Unpriced assets and unavailable networks are not in these numbers.</p>}
              </div>
            )}
          </Panel>

          <Panel id="pf-status" title="Data status" description="What each network read returned.">
            <ul className="space-y-1 text-sm">
              {data.networkStatus.map((n) => (
                <li key={`${n.walletId}|${n.networkId}`}>
                  <Status tone={networkStatusTone(n.status)}>
                    {labelOf(n.walletId)} on {networkName(n.networkId)}: {NETWORK_STATUS_LABEL[n.status]}
                  </Status>
                </li>
              ))}
            </ul>
            {data.issues.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm text-fg-2">
                {data.issues.map((i, k) => (
                  <li key={k}>{labelOf(i.walletId)} on {networkName(i.networkId)}, {i.part === "native" ? "native balance" : "token balances"}: {reasonText(i.reason)}</li>
                ))}
              </ul>
            )}
          </Panel>

          <BalanceHistory walletId={walletId} labelOf={labelOf} />
        </>
      )}
    </div>
  );
}
