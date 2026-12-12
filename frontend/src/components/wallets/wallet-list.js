"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { apiGet } from "@/lib/api";
import { formatDate, walletFailure, WALLET_DATA_TIMEOUT_MS } from "@/lib/wallets";
import { NetworkMark } from "@/components/landing/network-mark";
import { AddWalletForm } from "./add-wallet-form";
import { VerifyEmailNotice } from "./verify-email-notice";

export function WalletList() {
  const session = useSession();
  const verified = session.user?.verified === true;
  const [networks, setNetworks] = useState(null);
  const [wallets, setWallets] = useState(null);
  const [nextCursor, setNextCursor] = useState(null);
  const [error, setError] = useState(null);
  const [blocked, setBlocked] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [added, setAdded] = useState(null);

  const load = useCallback(
    async (cursor) => {
      const qs = cursor ? `?limit=20&cursor=${encodeURIComponent(cursor)}` : "?limit=20";
      const res = await apiGet(`/v1/wallets${qs}`, { timeoutMs: WALLET_DATA_TIMEOUT_MS });
      if (res.kind === "ok") {
        setWallets((prev) => (cursor ? [...(prev ?? []), ...res.data.items] : res.data.items));
        setNextCursor(res.data.nextCursor);
        setError(null);
      } else if (res.error?.code === "EMAIL_NOT_VERIFIED") {
        setBlocked(true);
      } else if (res.kind !== "aborted") {
        setError(walletFailure(res, session, "Your wallets could not be loaded."));
      }
    },
    [session],
  );

  useEffect(() => {
    if (!verified) return;
    let cancelled = false;
    (async () => {
      const [res] = await Promise.all([apiGet("/v1/networks"), load(null)]);
      if (cancelled) return;
      if (res.kind === "ok") setNetworks(res.data.items);
      else setError(walletFailure(res, session, "The network list could not be loaded."));
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verified]);

  if (!session.user) return null;
  if (!verified || blocked) return <VerifyEmailNotice />;

  async function more() {
    setLoadingMore(true);
    await load(nextCursor);
    setLoadingMore(false);
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <Panel id="wallets" title="Your wallets" description="CUPA reads public onchain data when you open a wallet. Connect one to prepare protective actions.">
        {error && <FormMessage>{error}</FormMessage>}
        {added && (
          <div className="mb-3">
            <FormMessage tone="success">
              Wallet added. <Link href={`/wallets/${added.id}`} className="underline underline-offset-4">Open it</Link> to view balances and activity.
            </FormMessage>
          </div>
        )}
        {wallets === null && !error ? (
          <p className="text-sm text-fg-2" role="status">Loading wallets</p>
        ) : wallets?.length === 0 ? (
          <EmptyState title="No wallets added yet.">Add a public address to view its balances, token transfers and DEX trades.</EmptyState>
        ) : wallets ? (
          <ul className="-my-2 divide-y divide-border">
            {wallets.map((w) => (
              <li key={w.id}>
                <Link href={`/wallets/${w.id}`} className="-mx-2 flex flex-col gap-1 rounded-md px-2 py-3 hover:bg-surface-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-fg">{w.label ?? "Unlabelled wallet"}</span>
                    <span className="block truncate font-mono text-xs text-fg-2 tabular-nums">{w.address}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3 text-xs text-fg-2">
                    <span className="flex items-center gap-1.5" title={w.networks.map((n) => n.name).join(", ")}>
                      {w.networks.map((n) => (
                        <NetworkMark key={n.networkId} id={n.networkId} className="size-4 text-fg-2" />
                      ))}
                      <span className="sr-only">{w.networks.map((n) => n.name).join(", ")}</span>
                      {w.networks.length === 1 && <span aria-hidden="true">{w.networks[0].name}</span>}
                    </span>
                    <span>Added {formatDate(w.createdAt)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        {nextCursor && (
          <div className="mt-4">
            <Button onClick={more} disabled={loadingMore}>{loadingMore ? "Loading" : "Load more"}</Button>
          </div>
        )}
      </Panel>
      <Panel id="add-wallet" title="Add a wallet">
        {networks === null ? (
          <p className="text-sm text-fg-2" role="status">Loading networks</p>
        ) : (
          <AddWalletForm
            networks={networks}
            onAdded={(w) => {
              setAdded(w);
              setWallets((prev) => [w, ...(prev ?? [])]);
            }}
          />
        )}
      </Panel>
    </div>
  );
}
