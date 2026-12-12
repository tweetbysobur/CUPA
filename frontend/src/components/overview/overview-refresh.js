"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";

// Reads every Overview card again: portfolio, findings, wallets, investigations. The cards keep
// their last answer on screen until the new one lands.
export function OverviewRefresh() {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const done = () => setBusy(false);
    window.addEventListener("cupa:overview-refreshed", done);
    return () => window.removeEventListener("cupa:overview-refreshed", done);
  }, []);
  return (
    <button
      type="button"
      onClick={() => {
        setBusy(true);
        // Never spin forever: the portfolio read gives up after 45 seconds.
        setTimeout(() => setBusy(false), 50000);
        window.dispatchEvent(new Event("cupa:overview-refresh"));
      }}
      disabled={busy}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-[13px] font-medium text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-60"
    >
      <Icon name="refresh" className={`size-4 ${busy ? "animate-spin motion-reduce:animate-none" : ""}`} />
      <span role={busy ? "status" : undefined}>{busy ? "Refreshing" : "Refresh"}</span>
    </button>
  );
}
