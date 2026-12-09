"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { apiGet, apiRequest } from "@/lib/api";
import { checkLabel, CLASS_LABEL, COVERAGE_STATE_LABEL, contributionTime, coverageLine, domainLabel, factorLabel, scoreHeadline, SEVERITY_LABEL, unavailableMeaning } from "@/lib/security";
import { formatDateTime, reasonText, shortAddress, walletFailure } from "@/lib/wallets";

const POLL_MS = 5000;
const SEVERITY_TONE = { critical: "danger", high: "danger", medium: "warning", low: "info", informational: "unavailable" };

function targetText(f) {
  if (f.checkId === "approval_spender_risk") {
    const [token, spender] = f.targetRef.split("|");
    return `Token ${shortAddress(token)}, spender ${shortAddress(spender)}`;
  }
  if (f.targetType === "token_account") return `Token account ${shortAddress(f.targetRef)}`;
  if (f.checkId === "solana_mint_authority") return `Mint ${shortAddress(f.targetRef)}`;
  return shortAddress(f.targetRef);
}

export function FindingRow({ f, showWallet = false }) {
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <Status tone={SEVERITY_TONE[f.severity]}>
          <span className="text-fg">{SEVERITY_LABEL[f.severity]}</span>
        </Status>
        <span className="text-fg-2">{CLASS_LABEL[f.classification]}</span>
        <span className="text-fg-2">{checkLabel(f.checkId)}</span>
        {showWallet && <span className="text-fg-2">{f.walletLabel ?? shortAddress(f.walletAddress)} · {f.networkName ?? f.networkId}</span>}
      </div>
      <p className="mt-1 text-sm text-fg">{f.title}</p>
      {f.uncertaintyNote && <p className="mt-1 text-xs text-fg-2">{f.uncertaintyNote}</p>}
      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-fg-2">
        <span className="font-mono">{targetText(f)}</span>
        <span>First seen {formatDateTime(f.firstSeenAt)}</span>
        {f.lastSeenAt !== f.firstSeenAt && <span>Last seen {formatDateTime(f.lastSeenAt)}</span>}
        {f.resolvedAt && <span>Resolved {formatDateTime(f.resolvedAt)}</span>}
      </p>
    </li>
  );
}

function CoverageList({ coverage }) {
  return (
    <div className="mt-3">
      <p className="text-xs font-medium text-fg">Coverage</p>
      <ul className="mt-1 space-y-1">
        {coverage.domains.map((d) => (
          <li key={d.domain} className="text-xs text-fg-2">
            <span className="text-fg">{domainLabel(d.domain)}</span>: {COVERAGE_STATE_LABEL[d.state] ?? d.state}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Contributions({ items }) {
  return (
    <div className="mt-3">
      <p className="text-xs font-medium text-fg">What the score counts</p>
      <ul className="mt-1 divide-y divide-border">
        {items.map((c) => {
          const t = contributionTime(c);
          return (
            <li key={`${c.group}:${c.factor ?? c.checkId}`} className="py-2 text-xs first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Status tone={SEVERITY_TONE[c.severity]}>
                  <span className="text-fg">{SEVERITY_LABEL[c.severity]}</span>
                </Status>
                <span className="text-fg-2">{CLASS_LABEL[c.classification] ?? c.classification}</span>
                <span className="text-fg">{factorLabel(c.factor ?? c.checkId)}</span>
                <span className="text-fg-2">{c.points} points{c.counted === "extra" ? " (adds to the highest)" : ""}</span>
              </div>
              <p className="mt-0.5 flex flex-wrap gap-x-3 text-fg-2">
                <span>{checkLabel(c.checkId)}</span>
                {t.carried ? (
                  <span>Carried forward, not re-checked this run. First seen {formatDateTime(t.firstSeenAt)}, last confirmed {formatDateTime(t.lastSeenAt)}</span>
                ) : (
                  t.retrievedAt && <span>Evidence {formatDateTime(t.retrievedAt)}</span>
                )}
                {c.facts?.length > 1 && <span>{c.facts.length} related facts counted once</span>}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function NetworkSecurity({ n }) {
  const head = scoreHeadline(n);
  const a = n.assessment;
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium text-fg">{n.name ?? n.networkId}</h3>
        {a && <span className="text-xs text-fg-2">Assessed {formatDateTime(a.calculatedAt)}</span>}
      </div>
      <p className="mt-1 text-sm">
        <Status tone={head.tone}>
          <span className="text-fg">{head.text}</span>
        </Status>
      </p>
      {a && (
        <p className="mt-1 text-xs text-fg-2">
          {a.score === 0 ? "This is not a guarantee of safety. " : ""}
          Scoring {a.scoringVersion}{a.provisional ? ", provisional until calibrated" : ""}.
          {a.supersededByActiveVersion ? ` Calculated under an older scoring version. The active version is ${a.activeScoringVersion}. Run a new check.` : ""}
          {a.coverage ? ` ${coverageLine(a.coverage)}.` : ` ${n.completedChecks} checks completed, ${n.unavailableChecks.length} unavailable${a.explanation?.tokensNotChecked ? `, ${a.explanation.tokensNotChecked} held tokens not checked in this run` : ""}.`}
        </p>
      )}
      {a?.coverageNote && <p className="mt-1 text-xs text-fg-2">{a.coverageNote} The score covers only what ran.</p>}
      {a?.capApplied && <p className="mt-1 text-xs text-fg-2">Highest category without a confirmed finding is High, so this score stops there.</p>}
      {a?.coverage && <CoverageList coverage={a.coverage} />}
      {a?.contributions?.length > 0 && <Contributions items={a.contributions} />}
      {a?.expiredContributions?.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-fg">Open findings no longer counted</p>
          <ul className="mt-1 space-y-1">
            {a.expiredContributions.map((c) => (
              <li key={`${c.checkId}:${c.targetRef}`} className="text-xs text-fg-2">
                {checkLabel(c.checkId)} <span className="font-mono">{shortAddress(c.targetRef.split("|")[0])}</span>: last seen {formatDateTime(c.lastSeenAt)}. {c.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {n.assessmentPending && <p className="mt-1 text-xs text-fg-2" role="status">A new check is {n.assessmentPending === "running" ? "running" : "queued"}.</p>}

      {n.findings.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {n.findings.map((f) => (
            <FindingRow key={f.id} f={f} />
          ))}
        </ul>
      )}

      {n.notApplicableChecks?.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-fg">Not applicable on this network</p>
          <ul className="mt-1 space-y-1">
            {n.notApplicableChecks.map((c) => (
              <li key={c.id} className="text-xs text-fg-2">{checkLabel(c.checkId)}: not offered for this network, so it is not part of the score and not counted against coverage.</li>
            ))}
          </ul>
        </div>
      )}

      {n.unavailableChecks.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-fg">Unavailable checks</p>
          <ul className="mt-1 space-y-2">
            {n.unavailableChecks.map((c) => (
              <li key={c.id} className="text-xs">
                <Status tone="unavailable">
                  <span className="text-fg">{checkLabel(c.checkId)}</span>
                </Status>
                <p className="mt-0.5 text-fg-2">{reasonText(c.unavailableReason)} {unavailableMeaning(c)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

export function SecurityPanel({ wallet }) {
  const session = useSession();
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiGet(`/v1/wallets/${wallet.id}/security`);
    if (res.kind === "ok") setState({ loading: false, data: res.data, error: null });
    else setState((x) => ({ ...x, loading: false, error: walletFailure(res, session, "Security results could not be loaded.") }));
  }, [wallet.id, session]);

  const pending = state.data?.networks.some((n) => n.assessmentPending);
  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = pending ? setInterval(() => document.visibilityState === "visible" && load(), POLL_MS) : null;
    return () => {
      clearTimeout(first);
      if (t) clearInterval(t);
    };
  }, [load, pending]);

  async function checkNow() {
    setBusy(true);
    const res = await apiRequest("POST", `/v1/wallets/${wallet.id}/security/assess`, { body: {}, csrfToken: session.csrfToken });
    setBusy(false);
    if (res.kind === "ok") load();
    else setState((x) => ({ ...x, error: walletFailure(res, session, "The check could not be started.") }));
  }

  return (
    <Panel
      id="security"
      title="Security"
      description={
        wallet.ecosystem === "solana"
          ? "Deterministic checks of this wallet's token accounts, read on-chain: delegates, and each mint's authorities and extensions, plus GoPlus reports on held tokens. On-chain facts are confirmed findings. GoPlus has no Solana address check, so address reputation is not part of this score."
          : "Deterministic checks of this wallet's address, ERC-20 approvals and held tokens. Allowances are read on-chain. Provider reports are shown as potential risks until CUPA can confirm them."
      }
      action={
        <Button variant="ghost" onClick={checkNow} disabled={busy || pending} className="shrink-0 text-xs">
          {pending ? "Checking" : "Check now"}
        </Button>
      }
    >
      {state.error && <div className="mb-3"><FormMessage>{state.error}</FormMessage></div>}
      {state.loading && <p className="text-sm text-fg-2" role="status">Loading security results</p>}
      {state.data && (
        <ul className="divide-y divide-border">
          {state.data.networks.map((n) => (
            <NetworkSecurity key={n.networkId} n={n} />
          ))}
        </ul>
      )}
    </Panel>
  );
}
