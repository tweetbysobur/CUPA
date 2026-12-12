"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { ChainMark } from "@/components/ui/chain-marks";
import { FormMessage } from "@/components/ui/field";
import { ECOSYSTEM_LABEL, walletAuth } from "@/lib/wallet-sign-in";

const item =
  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-fg transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60";

// Overview shortcut for an account with no sign-in wallet, usually one made with Google: link a
// Solana or EVM wallet so it can sign in too. The same flow as the Settings rows. It goes once a
// wallet is linked.
export function LinkWalletShortcut() {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(null);
  const [message, setMessage] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => !ref.current?.contains(e.target) && !step && setOpen(false);
    const onKey = (e) => e.key === "Escape" && !step && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, step]);

  const user = session.user;
  const linked = (user?.wallets?.length ?? 0) > 0;
  if (!user || user.verified !== true || (linked && !message)) return null;

  async function link(ecosystem) {
    setMessage(null);
    const r = await walletAuth(ecosystem, { intent: "link", csrfToken: session.csrfToken, onStep: setStep });
    if (!r.ok) return setMessage({ tone: "danger", text: r.text });
    setMessage({ tone: "success", text: `${ECOSYSTEM_LABEL[ecosystem]} wallet linked. You can sign in with it now.` });
    session.setUser(r.data.user);
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          setMessage(null);
        }}
        aria-expanded={open}
        aria-controls="link-wallet-menu"
        title="Link a wallet to sign in"
        className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
      >
        <svg viewBox="0 0 20 20" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M3.5 6.5A2 2 0 0 1 5.5 4.5h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z" />
          <path d="M15.5 8.5h-3a1.5 1.5 0 0 0 0 3h3" />
          <path d="M3.5 7.5h7" />
        </svg>
        <span className="sr-only">Link a wallet to sign in</span>
      </button>
      {open && (
        <div id="link-wallet-menu" className="absolute right-0 top-11 z-20 w-72 rounded-xl border border-border bg-surface p-2 shadow-[0_12px_32px_-12px_rgba(20,22,60,0.25)]">
          <div className="px-2.5 pb-2 pt-1.5">
            <p className="font-display text-[15px] font-semibold tracking-tight text-fg">Sign in with a wallet too</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-fg-3">You sign one message. It sends nothing and costs no fee. This is separate from the wallets you monitor.</p>
          </div>
          {!linked && (
            <div className="space-y-0.5">
              {["solana", "evm"].map((ecosystem) => (
                <button key={ecosystem} type="button" className={item} onClick={() => link(ecosystem)} disabled={Boolean(step)}>
                  <ChainMark ecosystem={ecosystem} className={`size-4 ${ecosystem === "evm" ? "text-fg-2" : ""}`} />
                  Link {ECOSYSTEM_LABEL[ecosystem]} wallet
                </button>
              ))}
            </div>
          )}
          {step && (
            <p role="status" className="px-2.5 py-2 text-[13px] text-fg-2">
              {step}
            </p>
          )}
          {message && (
            <div className="px-1 pt-1">
              <FormMessage tone={message.tone}>{message.text}</FormMessage>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
