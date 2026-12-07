"use client";

import { useMemo, useState } from "react";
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

  function toggle(id) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function submit(e) {
    e.preventDefault();
    setMessage(null);
    setAddressError(null);
    if (!ecosystem) {
      setAddressError("Enter a public EVM (0x…) or Solana address.");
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
        onChange={(e) => setAddress(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        placeholder="0x… or Solana address"
        className="[&_input]:font-mono"
        hint="Watch-only. CUPA reads public data and never asks for a seed phrase or private key."
        error={addressError}
      />
      <fieldset>
        <legend className="mb-1.5 text-sm text-fg">Networks</legend>
        {!ecosystem ? (
          <p className="text-xs text-fg-2">Enter an address to see the networks you can select.</p>
        ) : options.length === 0 ? (
          <p className="text-xs text-fg-2">No supported networks for this address type.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {options.map((n) => {
              const on = chosen.includes(n.id);
              return (
                <label
                  key={n.id}
                  className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm ${on ? "border-accent text-fg" : "border-border text-fg-2 hover:text-fg"}`}
                >
                  <input type="checkbox" checked={on} onChange={() => toggle(n.id)} className="accent-accent" />
                  {n.name}
                </label>
              );
            })}
          </div>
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
