"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { FormMessage } from "@/components/ui/field";
import { apiGet } from "@/lib/api";
import { walletFailure, WALLET_DATA_TIMEOUT_MS } from "@/lib/wallets";
import { ActivityPanel } from "./activity-panel";
import { BalancesPanel } from "./balances-panel";
import { ConnectPanel } from "./connect-panel";
import { MonitoringPanel } from "./monitoring-panel";
import { SecurityPanel } from "./security-panel";
import { VerifyEmailNotice } from "./verify-email-notice";
import { WalletHeader } from "./wallet-header";

export function WalletDetail() {
  const { walletId } = useParams();
  const session = useSession();
  const verified = session.user?.emailVerified === true;
  const [wallet, setWallet] = useState(null);
  const [error, setError] = useState(null);
  const [blocked, setBlocked] = useState(false);
  const [balances, setBalances] = useState({ loading: true, data: null, error: null });

  const loadBalances = useCallback(async () => {
    setBalances((b) => ({ ...b, loading: true, error: null }));
    const res = await apiGet(`/v1/wallets/${walletId}/balances`, { timeoutMs: WALLET_DATA_TIMEOUT_MS });
    if (res.kind === "ok") setBalances({ loading: false, data: res.data, error: null });
    else setBalances((b) => ({ ...b, loading: false, error: walletFailure(res, session, "Balances could not be loaded.") }));
  }, [walletId, session]);

  useEffect(() => {
    if (!verified) return;
    let cancelled = false;
    (async () => {
      const res = await apiGet(`/v1/wallets/${walletId}`, { timeoutMs: WALLET_DATA_TIMEOUT_MS });
      if (cancelled) return;
      if (res.kind === "ok") {
        setWallet(res.data);
        loadBalances();
      } else if (res.error?.code === "EMAIL_NOT_VERIFIED") setBlocked(true);
      else if (res.status === 404 || res.error?.code === "VALIDATION_ERROR") setError("This wallet was not found. It may have been removed.");
      else setError(walletFailure(res, session, "This wallet could not be loaded."));
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletId, verified]);

  if (!session.user) return null;
  if (!verified || blocked) return <VerifyEmailNotice />;

  return (
    <div className="space-y-4">
      <Link href="/wallets" className="inline-block rounded text-sm text-fg-2 hover:text-fg">
        ← All wallets
      </Link>
      {error && <FormMessage>{error}</FormMessage>}
      {!wallet && !error && <p className="text-sm text-fg-2" role="status">Loading wallet</p>}
      {wallet && (
        <>
          <h2 className="text-lg font-semibold tracking-tight text-fg">{wallet.label ?? "Unlabelled wallet"}</h2>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
            <WalletHeader wallet={wallet} onChange={setWallet} />
            <div className="min-w-0 space-y-4">
              <SecurityPanel wallet={wallet} />
              <ConnectPanel wallet={wallet} onChange={setWallet} />
              <MonitoringPanel
                wallet={wallet}
                onEnabledChange={(list) =>
                  setWallet((w) => ({ ...w, networks: w.networks.map((n) => ({ ...n, monitoringEnabled: list.find((m) => m.networkId === n.networkId)?.enabled ?? n.monitoringEnabled })) }))
                }
              />
              <BalancesPanel wallet={wallet} state={balances} onReload={loadBalances} />
              <ActivityPanel wallet={wallet} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
