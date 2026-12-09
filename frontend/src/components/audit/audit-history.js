"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet } from "@/lib/api";
import { actionsFor, actorLabel, auditQuery, dayEnd, dayStart, detailLines, OUTCOME_LABEL, OUTCOME_TONE } from "@/lib/audit";
import { formatDateTime, walletFailure } from "@/lib/wallets";

const SELECT = "rounded-md border border-border bg-surface-2 px-2 py-1 text-fg";

export function AuditHistory() {
  const session = useSession();
  const verified = session.user?.emailVerified === true;
  const [types, setTypes] = useState(null);
  const [filters, setFilters] = useState({ category: "", action: "", outcome: "", from: "", to: "" });
  const [state, setState] = useState({ items: [], nextCursor: null, loading: true, error: null, retentionDays: 365 });

  useEffect(() => {
    if (!verified) return;
    let off = false;
    apiGet("/v1/account/audit/types").then((r) => !off && r.kind === "ok" && setTypes(r.data));
    return () => {
      off = true;
    };
  }, [verified]);

  const load = useCallback(async (cursor = null) => {
    const q = auditQuery({ ...filters, from: dayStart(filters.from), to: dayEnd(filters.to), cursor });
    const r = await apiGet(`/v1/account/audit?${q}`);
    if (r.kind === "ok") setState((s) => ({ items: cursor ? [...s.items, ...r.data.items] : r.data.items, nextCursor: r.data.nextCursor, loading: false, error: null, retentionDays: r.data.retentionDays }));
    else setState((s) => ({ ...s, loading: false, error: walletFailure(r, session, "Activity could not be loaded.") }));
  }, [filters, session]);

  useEffect(() => {
    if (!verified) return;
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load, verified]);

  if (!verified) return <VerifyEmailNotice />;
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, ...(key === "category" ? { action: "" } : {}) }));

  return (
    <Panel title="Account activity" description={`Security-relevant events on your account. Kept for ${state.retentionDays} days, then deleted. This history lists what CUPA recorded. A gap does not prove nothing happened.`}>
      <div className="flex flex-wrap items-end gap-3 text-sm" data-testid="audit-filters">
        <label className="flex flex-col gap-1 text-fg-2">
          Category
          <select value={filters.category} onChange={set("category")} className={SELECT}>
            <option value="">All</option>
            {types?.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-fg-2">
          Event
          <select value={filters.action} onChange={set("action")} className={SELECT}>
            <option value="">All</option>
            {actionsFor(types, filters.category).map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-fg-2">
          Outcome
          <select value={filters.outcome} onChange={set("outcome")} className={SELECT}>
            <option value="">All</option>
            {Object.entries(OUTCOME_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-fg-2">
          From
          <input type="date" value={filters.from} onChange={set("from")} className={SELECT} />
        </label>
        <label className="flex flex-col gap-1 text-fg-2">
          To
          <input type="date" value={filters.to} onChange={set("to")} className={SELECT} />
        </label>
      </div>
      {state.error && <FormMessage>{state.error}</FormMessage>}
      {state.loading && <p className="mt-4 text-sm text-fg-2">Loading activity.</p>}
      {!state.loading && !state.error && state.items.length === 0 && (
        <div className="mt-4"><EmptyState title="No events match.">Events appear here as you sign in, connect wallets and change settings.</EmptyState></div>
      )}
      {state.items.length > 0 && (
        <ul className="mt-4 divide-y divide-border" data-testid="audit-list">
          {state.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm" data-testid="audit-item">
              <div>
                <p className="text-fg">{i.label}</p>
                <p className="text-fg-3">{[actorLabel(i), ...detailLines(i.detail)].join(" · ")}</p>
              </div>
              <div className="flex items-center gap-4 text-fg-2">
                <Status tone={OUTCOME_TONE[i.outcome] ?? "unavailable"}>{OUTCOME_LABEL[i.outcome] ?? i.outcome}</Status>
                <time dateTime={i.occurredAt} className="tabular-nums">{formatDateTime(i.occurredAt)}</time>
              </div>
            </li>
          ))}
        </ul>
      )}
      {state.nextCursor && <div className="mt-4"><Button onClick={() => load(state.nextCursor)}>Load more</Button></div>}
    </Panel>
  );
}
