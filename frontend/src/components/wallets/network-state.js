import { Status } from "@/components/ui/status";
import { formatDateTime, reasonText, STATUS_LABEL, STATUS_TONE } from "@/lib/wallets";

const PROVIDER_NAMES = { coingecko: "CoinGecko", alchemy: "Alchemy", goplus: "GoPlus" };

// Status line for one network's result: dot, label, reason, provider, retrieval time.
export function NetworkState({ result }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-2">
      <Status tone={STATUS_TONE[result.status] ?? "unavailable"}>
        <span className="text-fg">{STATUS_LABEL[result.status] ?? "Unavailable"}</span>
      </Status>
      {result.status !== "available" && result.reason && <span>{reasonText(result.reason)}</span>}
      {result.providerId && <span>Source: {PROVIDER_NAMES[result.providerId] ?? result.providerId}</span>}
      {result.retrievedAt && <span>Retrieved {formatDateTime(result.retrievedAt)}</span>}
    </div>
  );
}
