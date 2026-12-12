"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { Status } from "@/components/ui/status";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet } from "@/lib/api";
import { actionStatus } from "@/lib/guardian";
import { formatDateTime, shortAddress, walletFailure } from "@/lib/wallets";

function Detail({ id }) {
  const session = useSession();
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    (async () => {
      const r = await apiGet(`/v1/actions/${id}`);
      if (r.kind === "ok") setD(r.data);
      else setError(walletFailure(r, session, "This action could not be loaded."));
    })();
  }, [id, session]);
  if (error) return <FormMessage>{error}</FormMessage>;
  if (!d) return <p role="status" className="text-sm text-fg-2">Loading</p>;
  return (
    <div className="mt-2 space-y-2 text-sm">
      <ol className="space-y-1">
        {d.events.map((e, i) => (
          <li key={i} className="text-fg-2">
            {formatDateTime(e.at)} · {actionStatus(e.to).label} · {e.actor === "user" ? "by you" : "by CUPA"}
          </li>
        ))}
      </ol>
      {d.txHash && <p className="break-all font-mono text-xs text-fg-2">Transaction {d.txHash}</p>}
      {d.payloadMismatch === true && <p className="text-danger">The transaction sent was not the revocation CUPA prepared.</p>}
      {d.verificationNote && <p className="text-fg-2">{d.verificationNote}</p>}
    </div>
  );
}

// Protective action history across the user's wallets (lifecycle step 10).
export function ActionHistory() {
  const session = useSession();
  const verified = session.user?.verified === true;
  const [state, setState] = useState({ loading: true, items: null, error: null });
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    const r = await apiGet("/v1/actions");
    if (r.kind === "ok") setState({ loading: false, items: r.data.items, error: null });
    else setState({ loading: false, items: null, error: walletFailure(r, session, "Actions could not be loaded.") });
  }, [session]);

  useEffect(() => {
    if (!verified) return;
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load, verified]);

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;
  if (state.error) return <FormMessage>{state.error}</FormMessage>;
  if (state.loading) return <p role="status" className="text-sm text-fg-2">Loading actions</p>;
  if (!state.items.length)
    return (
      <div className="rounded-lg border border-border bg-surface p-5">
        <EmptyState title="No protective actions yet">
          Each revoke you sign appears here with its status, transaction and on-chain check.
        </EmptyState>
        <ol className="mt-4 space-y-2 text-sm text-fg-2">
          <li><span className="mr-2 font-medium text-fg tabular-nums">1</span>Connect the wallet you own on its wallet page.</li>
          <li><span className="mr-2 font-medium text-fg tabular-nums">2</span>Open Approval Guardian and press Revoke on an approval or delegate.</li>
          <li><span className="mr-2 font-medium text-fg tabular-nums">3</span>Sign the revoke in your own wallet. CUPA then checks the chain to confirm it.</li>
        </ol>
        <Link href="/guardian" className="mt-4 inline-block text-sm font-medium text-accent hover:underline">Open Approval Guardian</Link>
      </div>
    );
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-surface px-5">
      {state.items.map((a) => {
        const st = actionStatus(a.status);
        return (
          <li key={a.id} className="py-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 text-sm">
                <p className="text-fg">
                  {a.preview.parameters.delegate ? (
                    <>
                      Revoke delegate <span className="font-mono text-xs">{shortAddress(a.preview.parameters.delegate)}</span> on token account <span className="font-mono text-xs">{shortAddress(a.preview.parameters.tokenAccount)}</span>
                    </>
                  ) : (
                    <>
                      Revoke {a.preview.token.symbol ?? "token"} approval for <span className="font-mono text-xs">{shortAddress(a.preview.parameters.spender)}</span>
                    </>
                  )}
                </p>
                <p className="text-fg-2">
                  {a.walletLabel ?? shortAddress(a.walletAddress)} · {a.networkName} · prepared {formatDateTime(a.preparedAt)}
                </p>
                <Status tone={st.tone}>{st.label}</Status>
              </div>
              <Button variant="ghost" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)}>
                {open === a.id ? "Hide history" : "Show history"}
              </Button>
            </div>
            {open === a.id && <Detail id={a.id} />}
          </li>
        );
      })}
    </ul>
  );
}
