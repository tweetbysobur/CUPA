"use client";

import { useMemo, useState } from "react";
import { NetworkMark } from "@/components/landing/network-mark";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { apiRequest } from "@/lib/api";
import { detectEcosystem, walletFailure, WALLET_DATA_TIMEOUT_MS } from "@/lib/wallets";

// Registers a watch-only wallet. Only a public address is asked for:
// CUPA never asks for a seed phrase or private key.
export function AddWalletForm({ networks, onAdded }) {
  const session = useSession();
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [selected, setSelected] = useState([]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(null);
  const [addressError, setAddressError] = useState(null);

  const ecosystem = detectEcosystem(address);
  const options = useMemo(() => networks.filter((n) => n.ecosystem === ecosystem), [networks, ecosystem]);
  const chosen = selected.filter((id) => options.some((n) => n.id === id));

  // A Solana address has one network, so it is picked for the user as the address is typed.
  function changeAddress(value) {
    setAddress(value);
    const eco = detectEcosystem(value);
    if (eco && eco !== ecosystem) {
      const only = networks.filter((n) => n.ecosystem === eco);
      if (only.length === 1) setSelected([only[0].id]);
    }
  }

  const allOn = options.length > 0 && options.every((n) => chosen.includes(n.id));
  function toggleAll() {
    setSelected(allOn ? [] : options.map((n) => n.id));
  }

  function toggle(id) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function submit(e) {
    e.preventDefault();
    setMessage(null);
    setAddressError(null);
    if (!ecosystem) {
      setAddressError("Enter a public Solana or EVM (0x…) address.");
      return;
    }
    if (chosen.length === 0) {
      setMessage("Select at least one network.");
      return;
    }
    setPending(true);
    const body = { address: address.trim(), accessType: "watch_only", networks: chosen };
    if (label.trim()) body.label = label.trim();
    const res = await apiRequest("POST", "/v1/wallets", { body, csrfToken: session.csrfToken, timeoutMs: WALLET_DATA_TIMEOUT_MS });
    setPending(false);
    if (res.kind === "ok") {
      setAddress("");
      setLabel("");
      setSelected([]);
      onAdded(res.data);
      return;
    }
    const text = walletFailure(res, session, "The wallet could not be added. Try again.");
    if (res.error?.details?.[0]?.field === "address") setAddressError(text);
    else setMessage(text);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field
        id="wallet-address"
        label="Public address"
        value={address}
        onChange={(e) => changeAddress(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        placeholder="Solana or 0x… address"
        className="[&_input]:font-mono"
        hint="Watch-only. CUPA reads public data and never asks for a seed phrase or private key."
        error={addressError}
      />
      <fieldset>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <legend className="text-sm text-fg">Networks</legend>
          {options.length > 1 && (
            <button type="button" onClick={toggleAll} className="text-xs font-medium text-accent hover:underline">
              {allOn ? "Clear all" : `Select all ${options.length}`}
            </button>
          )}
        </div>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {networks.map((n) => {
            const usable = n.ecosystem === ecosystem;
            const on = usable && chosen.includes(n.id);
            const hint = usable ? `${n.ecosystem === "solana" ? "Solana" : "EVM"} · ${n.nativeCurrency}` : !ecosystem ? "Enter an address first" : n.ecosystem === "solana" ? "Needs a Solana address" : "Needs a 0x address";
            return (
              <li key={n.id}>
                <label
                  className={`flex min-h-14 items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                    !usable
                      ? "cursor-not-allowed border-border text-fg-3"
                      : on
                        ? "cursor-pointer border-accent bg-accent/5 text-fg"
                        : "cursor-pointer border-border text-fg hover:border-fg-3"
                  }`}
                >
                  <input type="checkbox" checked={on} disabled={!usable} onChange={() => toggle(n.id)} className="sr-only peer" />
                  <NetworkMark id={n.id} className={`size-6 shrink-0 ${usable ? "text-fg" : "text-fg-3"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{n.name}</span>
                    <span className={`block text-xs ${usable ? "text-fg-2" : "text-fg-3"}`}>{hint}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={`grid size-5 shrink-0 place-items-center rounded-full border peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${
                      on ? "border-accent bg-accent text-white" : "border-border"
                    }`}
                  >
                    {on && (
                      <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m3.5 8.5 3 3 6-7" />
                      </svg>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {ecosystem && options.length > 0 && (
          <p className="mt-2 text-xs text-fg-2">
            {chosen.length === 0 ? "Pick at least one network." : `${chosen.length} of ${options.length} selected. First checks start as soon as the wallet is added.`}
          </p>
        )}
      </fieldset>
      <Field id="wallet-label" label="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={64} autoComplete="off" />
      <FormMessage>{message}</FormMessage>
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? "Adding wallet" : "Add wallet"}
      </Button>
    </form>
  );
}
