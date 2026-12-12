"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Panel } from "@/components/ui/panel";
import { formatDateTime, formatUnits, formatUsd, shortAddress, shortAmount } from "@/lib/wallets";
import { NetworkState } from "./network-state";

const PREVIEW = 10;

function Amount({ raw, decimals, symbol }) {
  const exact = formatUnits(raw, decimals);
  if (exact === null) {
    return <span className="text-fg-2" title={`Raw amount ${raw}. Decimals not reported.`}>{raw} raw units · decimals unknown</span>;
  }
  return (
    <span title={`${exact} ${symbol ?? ""}`.trim()} className="tabular-nums">
      {shortAmount(exact)} {symbol}
    </span>
  );
}

function Usd({ valuation }) {
  const v = valuation?.status === "available" ? formatUsd(valuation.valueUsd) : null;
  return v ? <span className="tabular-nums">{v}</span> : <span className="text-fg-3">USD unavailable</span>;
}

function Freshness({ data }) {
  return data.freshness === "unknown" || !data.dataTimestamp ? (
    <span className="text-warning">Freshness unknown</span>
  ) : (
    <span>Data as of {formatDateTime(data.dataTimestamp)}</span>
  );
}

function TokenTable({ tokens }) {
  const [all, setAll] = useState(false);
  const items = tokens.items;
  const shown = all ? items : items.slice(0, PREVIEW);
  if (items.length === 0) return <p className="text-sm text-fg-2">No token holdings reported.</p>;
  return (
    <>
      <div className="-mx-5 overflow-x-auto px-5">
        <table className="w-full min-w-[18rem] text-sm">
          <caption className="sr-only">Token holdings</caption>
          <thead>
            <tr className="text-left text-xs text-fg-2">
              <th scope="col" className="py-2 pr-4 font-normal">Token</th>
              <th scope="col" className="py-2 pr-4 text-right font-normal">Amount</th>
              <th scope="col" className="py-2 text-right font-normal">Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((t) => (
              <tr key={t.contract ?? t.providerTokenAddress}>
                <td className="py-2 pr-4">
                  <span className="block text-fg">{t.symbol ?? "Unknown"}</span>
                  <span className="block font-mono text-xs text-fg-3" title={t.contract ?? t.providerTokenAddress}>
                    {t.isNative ? "Native" : shortAddress(t.contract ?? t.providerTokenAddress)}
                  </span>
                </td>
                <td className="py-2 pr-4 text-right">
                  <Amount raw={t.rawAmount} decimals={t.decimalsKnown ? t.decimals : null} symbol={t.symbol} />
                </td>
                <td className="py-2 text-right">
                  <Usd valuation={t.valuation} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.length > PREVIEW && (
        <div className="mt-3">
          <Button variant="ghost" onClick={() => setAll((v) => !v)} className="text-xs">
            {all ? `Show first ${PREVIEW}` : `Show all ${items.length}`}
          </Button>
        </div>
      )}
    </>
  );
}

function NetworkBalances({ name, native, tokens }) {
  return (
    <section aria-label={name} className="py-4 first:pt-0 last:pb-0">
      <h3 className="text-sm font-medium text-fg">{name}</h3>

      <div className="mt-3">
        <p className="mb-1 text-xs text-fg-2">Native balance</p>
        <NetworkState result={native} />
        {native.data && (
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
            <span className="text-base text-fg">
              <Amount raw={native.data.rawAmount} decimals={native.data.decimals} symbol={native.data.symbol} />
            </span>
            <span className="text-xs text-fg-2">
              <Usd valuation={native.data.valuation} /> · <Freshness data={native.data} />
            </span>
          </div>
        )}
      </div>

      {tokens && <div className="mt-4">
        <p className="mb-1 text-xs text-fg-2">Token holdings</p>
        <NetworkState result={tokens} />
        {tokens.data && (
          <div className="mt-2 space-y-2">
            <p className="text-xs text-fg-2">
              {tokens.data.holdingsStatus === "partial"
                ? `Showing ${tokens.data.holdingsReturned} of ${tokens.data.holdingsReported ?? "an unknown number of"} holdings reported by the provider.`
                : `${tokens.data.holdingsReturned} holdings.`}{" "}
              {tokens.data.malformedRows > 0 && `${tokens.data.malformedRows} rows could not be verified and are not shown. `}
              <Freshness data={tokens.data} />
            </p>
            <TokenTable tokens={tokens.data} />
          </div>
        )}
      </div>}
    </section>
  );
}

export function BalancesPanel({ wallet, state, onReload }) {
  const names = Object.fromEntries(wallet.networks.map((n) => [n.networkId, n.name]));
  const action = (
    <Button variant="ghost" onClick={onReload} disabled={state.loading} aria-label="Reload balances">
      <Icon name="refresh" className={`size-4 ${state.loading ? "motion-safe:animate-spin" : ""}`} />
    </Button>
  );
  return (
    <Panel id="balances" title="Balances" description="Read on demand from the data provider. Not a security assessment." action={action}>
      {state.error && <FormMessage>{state.error}</FormMessage>}
      {state.loading && !state.data && <p className="text-sm text-fg-2" role="status">Loading balances. This can take up to 20 seconds.</p>}
      {state.data && (
        <div className="divide-y divide-border">
          {state.data.native.networks.map((native) => {
            const tokens = state.data.tokens.networks.find((t) => t.networkId === native.networkId);
            return <NetworkBalances key={native.networkId} name={names[native.networkId] ?? native.networkId} native={native} tokens={tokens} />;
          })}
        </div>
      )}
    </Panel>
  );
}
