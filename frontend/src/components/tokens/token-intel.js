"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { ResultSummary } from "@/components/ui/result-summary";
import { Status } from "@/components/ui/status";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet, apiRequest } from "@/lib/api";
import { ANALYSIS_STATUS_LABEL, ANALYSIS_STATUS_TONE, analysisHeadline, isActive } from "@/lib/contract-analysis";
import { capabilityText, capabilityTone, formatSupply, lookupHeadline, OUTCOME_LABEL, OUTCOME_TONE, outcomeNote, SOURCE_LABEL } from "@/lib/token-intel";
import { BASIS_NOTE, formatCap, formatPrice, marketReason, marketSourceNote, marketTimes } from "@/lib/market";
import { tokenSummary } from "@/lib/result-summary";
import { SEVERITY_LABEL } from "@/lib/security";
import { formatDateTime, formatUsd, reasonText, shortAddress, walletFailure } from "@/lib/wallets";

// Slither analysis of verified EVM source. Requested on demand and polled while it runs.
function Market({ market }) {
  const available = market?.status === "available";
  const times = available ? marketTimes(market) : null;
  return (
    <Panel id="tk-market" title="Market" description="Price and market cap from CoinGecko. Informational. Not a security signal.">
      <div data-testid="tk-market" className="text-sm">
        {available ? (
          <>
            <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              <div className="flex justify-between gap-4"><dt className="text-fg-3">Price</dt><dd className="text-fg tabular-nums" data-testid="tk-market-price">{formatPrice(market.priceUsd) ?? "Not available"}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-fg-3">Market cap</dt><dd className="text-fg tabular-nums" data-testid="tk-market-cap">{formatCap(market.marketCapUsd) ?? "Not reported"}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-fg-3">Fully diluted value</dt><dd className="text-fg tabular-nums">{formatCap(market.fullyDilutedValueUsd) ?? "Not reported"}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-fg-3">{times.label}</dt><dd className="text-fg">{formatDateTime(times.at)}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-fg-3">Source: CoinGecko. {marketSourceNote(market)} {market.marketCapBasis ? BASIS_NOTE[market.marketCapBasis] : ""}</p>
          </>
        ) : (
          <p className="text-fg-2" data-testid="tk-market-unavailable">
            <Status tone="unavailable">Unavailable</Status> {market?.note ?? marketReason(market?.reason)}
          </p>
        )}
      </div>
    </Panel>
  );
}

function ContractAnalysis({ result, session }) {
  const [analysis, setAnalysis] = useState(null);
  const [error, setError] = useState(null);
  const path = `/v1/tokens/${result.networkId}/${result.address}/analysis`;
  useEffect(() => {
    let off = false;
    queueMicrotask(() => {
      if (off) return;
      setAnalysis(null);
      setError(null);
      apiGet(path).then((r) => !off && r.kind === "ok" && setAnalysis(r.data));
    });
    return () => {
      off = true;
    };
  }, [path]);
  useEffect(() => {
    if (!isActive(analysis)) return undefined;
    const t = setTimeout(() => apiGet(path).then((r) => r.kind === "ok" && setAnalysis(r.data)), 4000);
    return () => clearTimeout(t);
  }, [analysis, path]);
  async function request() {
    setError(null);
    const r = await apiRequest("POST", path, { body: {}, csrfToken: session.csrfToken });
    if (r.kind === "ok") setAnalysis(r.data);
    else setError(walletFailure(r, session, "The analysis could not be requested."));
  }
  return (
    <Panel id="tk-analysis" title="Contract analysis" description="Slither, run on verified source. Findings are Potential risks, not confirmed findings.">
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="tk-analysis">
        {analysis && <Status tone={ANALYSIS_STATUS_TONE[analysis.status]}>{ANALYSIS_STATUS_LABEL[analysis.status]}</Status>}
        <span className="text-fg-2">{analysisHeadline(analysis)}</span>
        {!isActive(analysis) && <Button onClick={request}>{analysis ? "Run again" : "Analyse contract"}</Button>}
      </div>
      {analysis?.status === "completed" && analysis.findings.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {analysis.findings.map((f, i) => (
            <li key={`${f.check}-${i}`} className="py-2 text-sm">
              <span className="text-fg">{f.check}</span> <span className="text-fg-3">{SEVERITY_LABEL[f.severity]}, Potential risk</span>
              <p className="text-fg-2">{f.description}</p>
            </li>
          ))}
        </ul>
      )}
      {analysis?.status === "completed" && <p className="mt-2 text-xs text-fg-3">Slither {analysis.slitherVersion}, compiler {analysis.compiler}.</p>}
    </Panel>
  );
}

export function TokenIntel() {
  const session = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const verified = session.user?.verified === true;
  const [networks, setNetworks] = useState([]);
  const [networkId, setNetworkId] = useState(params.get("network") ?? "solana-mainnet");
  const [address, setAddress] = useState(params.get("address") ?? "");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const latest = useRef(0);
  const resultRef = useRef(null);

  // Bring a new result into view, so it is clear the page changed below the form.
  useEffect(() => {
    if (!result || !resultRef.current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    resultRef.current.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [result]);

  useEffect(() => {
    (async () => {
      const r = await apiGet("/v1/networks");
      if (r.kind === "ok") setNetworks(r.data.items.filter((n) => ["evm", "solana"].includes(n.ecosystem)));
    })();
  }, []);

  const run = useCallback(
    async (net, addr) => {
      const n = ++latest.current;
      setPending(true);
      setError(null);
      setResult(null);
      const r = await apiGet(`/v1/tokens/${encodeURIComponent(net)}/${encodeURIComponent(addr)}`, { timeoutMs: 30000 });
      if (n !== latest.current) return;
      setPending(false);
      if (r.kind === "ok") setResult(r.data);
      else setError(walletFailure(r, session, "The token could not be looked up."));
    },
    [session],
  );

  // A link from the portfolio opens with the network and address filled in and runs once.
  const auto = useRef(false);
  useEffect(() => {
    if (auto.current || !verified || !session.user) return;
    const net = params.get("network");
    const addr = params.get("address");
    if (net && addr) {
      auto.current = true;
      queueMicrotask(() => run(net, addr.trim()));
    }
  }, [verified, session.user, params, run]);

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;

  function submit(e) {
    e.preventDefault();
    const addr = address.trim();
    if (!addr) {
      setError("Enter a token or contract address.");
      return;
    }
    router.replace(`/tokens?network=${encodeURIComponent(networkId)}&address=${encodeURIComponent(addr)}`);
    run(networkId, addr);
  }

  const head = result ? lookupHeadline(result) : null;
  return (
    <div className="space-y-4">
      <Panel id="tk-form" title="Look up a token or contract" description="Read only. CUPA does not sign or send anything.">
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label htmlFor="tk-network" className="mb-1 block text-sm text-fg">
              Network
            </label>
            <select id="tk-network" value={networkId} onChange={(e) => setNetworkId(e.target.value)} className="min-h-9 w-full rounded-md border border-border bg-surface-2 px-2 text-sm text-fg">
              {networks.length === 0 && <option value={networkId}>{networkId}</option>}
              {networks.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>
          <Field id="tk-address" label="Token or contract address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Solana mint or 0x…" autoComplete="off" spellCheck={false} />
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Looking up" : "Look up"}
          </Button>
        </form>
      </Panel>

      {pending && (
        <Panel id="tk-loading" title="Looking up">
          <p role="status" className="text-sm text-fg-2">Asking GoPlus and reading the chain. This can take up to 30 seconds.</p>
        </Panel>
      )}
      {error && (
        <Panel id="tk-error" title="Lookup failed">
          <p role="alert" className="text-sm text-danger">{error}</p>
        </Panel>
      )}

      {result && (
        <>
          <div ref={resultRef} className="scroll-mt-6" />
          <Panel id="tk-summary" title={result.identity.symbol ? `${result.identity.symbol}${result.identity.name ? `, ${result.identity.name}` : ""}` : "Token"} description={`${result.networkId} · ${result.address}`}>
            <ResultSummary summary={tokenSummary(result, head)} testId="tk-headline" />
            <p className="mt-4 text-xs text-fg-3">
              Read {formatDateTime(result.asOf)}. Sources: {result.providers.security ?? "GoPlus unavailable"}, {result.providers.chain ? `${result.providers.chain} on-chain read` : "on-chain read unavailable"}.
            </p>
            <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <div className="flex justify-between gap-4"><dt className="text-fg-2">Total supply</dt><dd className="tabular-nums text-fg">{formatSupply(result.identity.totalSupply, result.identity.decimals) ?? "Unavailable"}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-fg-2">Decimals</dt><dd className="tabular-nums text-fg">{result.identity.decimals ?? "Unavailable"}</dd></div>
              {result.identity.ownerAddress && <div className="flex justify-between gap-4"><dt className="text-fg-2">Owner (GoPlus)</dt><dd className="font-mono text-xs text-fg">{shortAddress(result.identity.ownerAddress)}</dd></div>}
              {result.identity.creatorAddress && <div className="flex justify-between gap-4"><dt className="text-fg-2">Creator (GoPlus)</dt><dd className="font-mono text-xs text-fg">{shortAddress(result.identity.creatorAddress)}</dd></div>}
            </dl>
          </Panel>

          <Panel id="tk-checks" title="Checks" description="Each one says where it came from. A confirmed finding is a fact CUPA read from the chain. A provider report is a potential risk at most.">
            <ul className="divide-y divide-border">
              {result.checks.map((c) => (
                <li key={c.id} className="py-3 text-sm" data-testid="tk-check">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-fg">{c.label}</span>
                    <Status tone={OUTCOME_TONE[c.outcome]}>
                      {OUTCOME_LABEL[c.outcome]}
                      {c.severity ? `, ${SEVERITY_LABEL[c.severity]}` : ""}
                    </Status>
                  </div>
                  {c.title && <p className="mt-1 text-fg-2">{c.title}</p>}
                  {c.outcome === "unavailable" && c.reason && <p className="mt-1 text-fg-2">{reasonText(c.reason)}</p>}
                  {outcomeNote(c) && <p className="mt-1 text-fg-3">{outcomeNote(c)}</p>}
                  <p className="mt-1 text-xs text-fg-3">{SOURCE_LABEL[c.source] ?? "Unknown source"}{c.retrievedAt ? `, ${formatDateTime(c.retrievedAt)}` : ""}</p>
                </li>
              ))}
            </ul>
          </Panel>

          <Market market={result.market} />

          {result.onChain.status === "available" && result.ecosystem === "solana" && (
            <Panel id="tk-onchain" title="On-chain mint" description={`Read from the chain at slot ${result.onChain.slot}.`}>
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div className="flex justify-between gap-4"><dt className="text-fg-2">Program</dt><dd className="text-fg">{result.onChain.program}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-fg-2">Mint authority</dt><dd className="font-mono text-xs text-fg">{result.onChain.mintAuthority ? shortAddress(result.onChain.mintAuthority) : "None"}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-fg-2">Freeze authority</dt><dd className="font-mono text-xs text-fg">{result.onChain.freezeAuthority ? shortAddress(result.onChain.freezeAuthority) : "None"}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-fg-2">Permanent delegate</dt><dd className="font-mono text-xs text-fg">{result.onChain.permanentDelegate ? shortAddress(result.onChain.permanentDelegate) : "None"}</dd></div>
              </dl>
              {result.onChain.extensions.length > 0 && <p className="mt-2 text-sm text-fg-2">Token-2022 extensions: {result.onChain.extensions.join(", ")}.</p>}
            </Panel>
          )}
          {result.onChain.status === "unavailable" && (
            <Panel id="tk-onchain" title="On-chain read">
              <p className="text-sm text-fg-2">{result.onChain.note ?? reasonText(result.onChain.reason)}</p>
            </Panel>
          )}

          <Panel id="tk-capabilities" title="Contract powers" description="From GoPlus. Unknown means GoPlus did not say, not that the power is absent.">
            <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {result.capabilities.map((c) => (
                <li key={c.id} className="flex justify-between gap-4">
                  <span className="text-fg-2">{c.label}</span>
                  <Status tone={capabilityTone(c)}>{capabilityText(c)}</Status>
                </li>
              ))}
            </ul>
          </Panel>

          <div className="grid gap-4 md:grid-cols-2">
            <Panel id="tk-holders" title="Holders" description="From GoPlus.">
              {result.holders.status !== "available" ? (
                <p className="text-sm text-fg-2">{reasonText(result.holders.reason)}</p>
              ) : (
                <div className="space-y-2 text-sm">
                  <p className="text-fg-2">
                    {result.holders.holderCount !== null && <>{result.holders.holderCount.toLocaleString("en-US")} holders. </>}
                    Top {Math.min(10, result.holders.listed)} listed hold {(result.holders.topTenShare * 100).toFixed(1)}% of the supply.
                  </p>
                  <ul className="space-y-1">
                    {result.holders.top.map((h) => (
                      <li key={h.address} className="flex justify-between gap-4">
                        <span className="font-mono text-xs text-fg-2">{shortAddress(h.address)}{h.isContract ? " (contract)" : ""}{h.isLocked ? " (locked)" : ""}</span>
                        <span className="tabular-nums text-fg">{(h.percent * 100).toFixed(2)}%</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Panel>
            <Panel id="tk-liquidity" title="Liquidity" description="Pools GoPlus knows. Not a price.">
              {result.liquidity.status !== "available" ? (
                <p className="text-sm text-fg-2">{reasonText(result.liquidity.reason)}</p>
              ) : (
                <div className="space-y-2 text-sm">
                  <p className="text-fg-2">
                    {result.liquidity.totalLiquidityUsd !== null ? <>Reported liquidity {formatUsd(result.liquidity.totalLiquidityUsd)} across {result.liquidity.pools.length} pool{result.liquidity.pools.length === 1 ? "" : "s"}.</> : <>{result.liquidity.pools.length} pool{result.liquidity.pools.length === 1 ? "" : "s"} listed with no liquidity figure.</>}
                    {result.liquidity.poolsWithoutLiquidity > 0 && result.liquidity.totalLiquidityUsd !== null && <> {result.liquidity.poolsWithoutLiquidity} had no figure.</>}
                  </p>
                  <ul className="space-y-1">
                    {result.liquidity.pools.slice(0, 8).map((p, i) => (
                      <li key={i} className="flex justify-between gap-4">
                        <span className="text-fg-2">{p.name ?? "Unnamed pool"}</span>
                        <span className="tabular-nums text-fg">{p.liquidityUsd === null ? "No figure" : formatUsd(p.liquidityUsd)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Panel>
          </div>

          {result.ecosystem === "evm" && <ContractAnalysis result={result} session={session} />}

          <Panel id="tk-not-covered" title="Not covered">
            <ul className="list-disc space-y-1 pl-5 text-sm text-fg-2">
              {result.notCovered.map((n) => (
                <li key={n.id}>{n.text}</li>
              ))}
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
}
