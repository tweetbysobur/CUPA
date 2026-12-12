"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { Status } from "@/components/ui/status";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet } from "@/lib/api";
import { actionsFor, actorLabel, auditQuery, dayEnd, dayStart, detailLines, OUTCOME_LABEL, OUTCOME_TONE } from "@/lib/audit";
import { formatTime, groupByDay } from "@/lib/notifications";
import { walletFailure } from "@/lib/wallets";
import Link from "next/link";

const SELECT = "h-9 rounded-md border border-border bg-surface-2 px-2 text-[13px] text-fg";
const LABEL = "flex flex-col gap-1.5 text-xs font-medium text-fg-3";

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

  const groups = groupByDay(state.items, new Date(), (i) => i.occurredAt);
  return (
    <section aria-labelledby="activity-heading" className="min-w-0 rounded-2xl border border-border bg-surface">
      <div className="px-5 pb-4 pt-5">
        <Link href="/settings" className="text-[13px] text-fg-3 hover:text-fg">Settings</Link>
        <h2 id="activity-heading" className="mt-1 font-display text-[17px] font-semibold tracking-tight text-fg">Events</h2>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-fg-3">
          Security-relevant events on your account, kept for <span className="num">{state.retentionDays}</span> days. This lists what CUPA recorded. A gap does not prove nothing happened.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3 border-t border-border-soft bg-surface-2/50 px-5 py-4" data-testid="audit-filters">
        <label className={LABEL}>
          Category
          <select value={filters.category} onChange={set("category")} className={SELECT}>
            <option value="">All</option>
            {types?.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className={LABEL}>
          Event
          <select value={filters.action} onChange={set("action")} className={SELECT}>
            <option value="">All</option>
            {actionsFor(types, filters.category).map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </label>
        <label className={LABEL}>
          Outcome
          <select value={filters.outcome} onChange={set("outcome")} className={SELECT}>
            <option value="">All</option>
            {Object.entries(OUTCOME_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className={LABEL}>
          From
          <input type="date" value={filters.from} onChange={set("from")} className={SELECT} />
        </label>
        <label className={LABEL}>
          To
          <input type="date" value={filters.to} onChange={set("to")} className={SELECT} />
        </label>
      </div>
      <div className="border-t border-border-soft">
        {state.error && <div className="px-5 py-4"><FormMessage>{state.error}</FormMessage></div>}
        {state.loading && <p role="status" className="px-5 py-4 text-sm text-fg-2">Loading activity</p>}
        {!state.loading && !state.error && state.items.length === 0 && (
          <div className="px-5 py-12 text-center">
            <EmptyState title="No events match.">Events appear here as you sign in, connect wallets and change settings.</EmptyState>
          </div>
        )}
        {state.items.length > 0 && (
          <div data-testid="audit-list">
            {groups.map((g) => (
              <div key={g.key}>
                <h3 className="bg-surface-2 px-5 py-1.5 text-xs font-medium text-fg-3">{g.label}</h3>
                <ul className="divide-y divide-border-soft">
                  {g.items.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1.5 px-5 py-3.5 text-sm" data-testid="audit-item">
                      <div className="min-w-0">
                        <p className="font-medium text-fg">{i.label}</p>
                        <p className="mt-0.5 text-[13px] text-fg-3">{[actorLabel(i), ...detailLines(i.detail)].join(" · ")}</p>
                      </div>
                      <div className="flex items-center gap-5 text-[13px] text-fg-2">
                        <Status tone={OUTCOME_TONE[i.outcome] ?? "unavailable"}>{OUTCOME_LABEL[i.outcome] ?? i.outcome}</Status>
                        <time dateTime={i.occurredAt} className="num w-11 text-right text-xs text-fg-3">{formatTime(i.occurredAt)}</time>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        {state.nextCursor && (
          <div className="border-t border-border-soft px-5 py-3">
            <Button variant="ghost" onClick={() => load(state.nextCursor)} className="min-h-8 text-[13px]">Load more</Button>
          </div>
        )}
      </div>
    </section>
  );
}
