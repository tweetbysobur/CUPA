"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/session-provider";
import { ChainMark } from "@/components/ui/chain-marks";
import { FormMessage } from "@/components/ui/field";
import { safeNext } from "@/lib/auth-messages";
import { walletAuth } from "@/lib/wallet-sign-in";

const buttonClass =
  "inline-flex min-h-10 w-full items-center justify-center gap-2.5 rounded-md border border-border bg-surface-2 px-3 text-sm text-fg transition-colors hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-60";

// Sign in or sign up with a wallet, Solana first. A wallet that has no account gets a new one;
// a wallet that already signs in to an account opens it. The wallet prompt opens inside the tap.
export function WalletButtons({ verb = "Continue" }) {
  const router = useRouter();
  const params = useSearchParams();
  const session = useSession();
  const [step, setStep] = useState(null);
  const [error, setError] = useState(null);

  async function go(ecosystem) {
    setError(null);
    const r = await walletAuth(ecosystem, { onStep: setStep });
    if (!r.ok) return setError(r.text);
    session.signedIn(r.data.user, r.data.csrfToken);
    // A new account also lands on the page the visitor was opening, when there is one.
    router.replace(safeNext(params.get("next")));
  }

  return (
    <div className="space-y-2.5">
      <button type="button" className={buttonClass} onClick={() => go("solana")} disabled={Boolean(step)}>
        <ChainMark ecosystem="solana" className="size-4" />
        {verb} with Solana wallet
      </button>
      <button type="button" className={buttonClass} onClick={() => go("evm")} disabled={Boolean(step)}>
        <ChainMark ecosystem="evm" className="size-4 text-fg-2" />
        {verb} with EVM wallet
      </button>
      {step && (
        <p role="status" className="pt-1 text-center text-sm text-fg-2">
          {step}
        </p>
      )}
      <FormMessage>{error}</FormMessage>
    </div>
  );
}
