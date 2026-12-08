"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { FindingRow } from "@/components/wallets/security-panel";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet } from "@/lib/api";
import { SEVERITY_LABEL } from "@/lib/security";
import { shortAddress, walletFailure } from "@/lib/wallets";

const ORDER = ["critical", "high", "medium", "low"];

// Group by wallet, keeping the API's worst-first order inside each group (PRD 7.9).
function byWallet(items) {
  const groups = new Map();
  for (const f of items) {
    const g = groups.get(f.walletId) ?? { walletId: f.walletId, label: f.walletLabel ?? shortAddress(f.walletAddress), items: [] };
    g.items.push(f);
    groups.set(f.walletId, g);
  }
  return [...groups.values()];
}

export function ThreatCentre() {
  const session = useSession();
  const verified = session.user?.emailVerified === true;
  const [status, setStatus] = useState("open");
  const [state, setState] = useState({ loading: true, data: null, error: null });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    const res = await apiGet(`/v1/threats?status=${status}`);
    if (res.kind === "ok") setState({ loading: false, data: res.data, error: null });
    else setState({ loading: false, data: null, error: walletFailure(res, session, "Threats could not be loaded.") });
  }, [status, session]);

  useEffect(() => {
    if (!verified) return;
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load, verified]);

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;

  const groups = state.data ? byWallet(state.data.items) : [];
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Finding status" className="flex gap-1">
        {["open", "resolved"].map((s) => (
          <button
            key={s}
            role="tab"
            type="button"
            aria-selected={status === s}
            onClick={() => setStatus(s)}
            className={`rounded-md px-3 py-1.5 text-sm ${status === s ? "bg-surface-2 text-fg" : "text-fg-2 hover:text-fg"}`}
          >
            {s === "open" ? "Open" : "Resolved"}
          </button>
        ))}
      </div>
      {state.error && <FormMessage>{state.error}</FormMessage>}
      {state.loading && !state.data && <p className="text-sm text-fg-2" role="status">Loading threats</p>}
      {state.data && status === "open" && (
        <p className="text-sm text-fg-2">
          {ORDER.filter((s) => state.data.counts[s]).map((s) => `${state.data.counts[s]} ${SEVERITY_LABEL[s].toLowerCase()}`).join(", ") || "No open findings"}
        </p>
      )}
      {state.data && groups.length === 0 && (
        <Panel id="threats-empty" title={status === "open" ? "No open findings" : "No resolved findings"}>
          <EmptyState title={status === "open" ? "Completed checks found no open findings on your wallets." : "Nothing has been resolved yet."}>
            {status === "open" ? "This is not a guarantee of safety. Each wallet's Security panel lists the checks that were unavailable." : "A finding resolves when a later completed check no longer shows it."}
          </EmptyState>
        </Panel>
      )}
      {groups.map((g) => (
        <Panel key={g.walletId} id={`w-${g.walletId}`} title={g.label} action={<Link href={`/wallets/${g.walletId}`} className="shrink-0 text-xs text-fg-2 hover:text-fg">Open wallet</Link>}>
          <ul className="divide-y divide-border">
            {g.items.map((f) => (
              <FindingRow key={f.id} f={f} showWallet />
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}
