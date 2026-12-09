"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet, apiRequest } from "@/lib/api";
import { channelBlocker, channelSummary, CHANNEL_LABEL } from "@/lib/channels";
import { SEVERITY_LABEL } from "@/lib/security";
import { formatDateTime, walletFailure } from "@/lib/wallets";

const SEVERITIES = ["low", "medium", "high", "critical"];

function Preferences({ session }) {
  const [prefs, setPrefs] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let off = false;
    apiGet("/v1/notifications/preferences").then((r) => !off && (r.kind === "ok" ? setPrefs(r.data) : setError(walletFailure(r, session, "Preferences could not be loaded."))));
    return () => {
      off = true;
    };
  }, [session]);
  async function save(change) {
    const r = await apiRequest("PATCH", "/v1/notifications/preferences", { body: change, csrfToken: session.csrfToken });
    if (r.kind === "ok") setPrefs(r.data);
    else setError(walletFailure(r, session, "Preferences could not be saved."));
  }
  const [linkUrl, setLinkUrl] = useState(null);
  async function startLink() {
    const r = await apiRequest("POST", "/v1/notifications/telegram/link", { body: {}, csrfToken: session.csrfToken });
    if (r.kind === "ok") setLinkUrl(r.data.url);
    else setError(walletFailure(r, session, "The Telegram link could not be created."));
  }
  async function unlink() {
    const r = await apiRequest("DELETE", "/v1/notifications/telegram", { csrfToken: session.csrfToken });
    if (r.kind !== "ok") return setError(walletFailure(r, session, "Telegram could not be unlinked."));
    setLinkUrl(null);
    const p = await apiGet("/v1/notifications/preferences");
    if (p.kind === "ok") setPrefs(p.data);
  }
  async function refresh() {
    const p = await apiGet("/v1/notifications/preferences");
    if (p.kind === "ok") setPrefs(p.data);
  }
  return (
    <Panel id="notification-prefs" title="Preferences" description="In-app, email and Telegram. Email and Telegram are off until you turn them on.">
      {error && <FormMessage>{error}</FormMessage>}
      {prefs && (
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2 text-fg">
            <input type="checkbox" checked={prefs.enabled} onChange={(e) => save({ enabled: e.target.checked })} className="size-4 accent-accent" />
            In-app alerts
          </label>
          <label className="flex items-center gap-2 text-fg-2">
            Alert from
            <select value={prefs.minSeverity} onChange={(e) => save({ minSeverity: e.target.value })} disabled={!prefs.enabled} className="rounded-md border border-border bg-surface-2 px-2 py-1 text-fg">
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>{SEVERITY_LABEL[s]} and above</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {prefs?.externalChannels?.map((c) => {
        const blocker = channelBlocker(c);
        return (
          <div key={c.channel} className="mt-4 flex flex-wrap items-center gap-4 border-t border-border pt-4 text-sm" data-testid={`channel-${c.channel}`}>
            <label className="flex items-center gap-2 text-fg">
              <input type="checkbox" checked={c.enabled} disabled={Boolean(blocker)} onChange={(e) => save({ channel: c.channel, enabled: e.target.checked })} className="size-4 accent-accent" />
              {CHANNEL_LABEL[c.channel]} alerts
            </label>
            <select aria-label={`${CHANNEL_LABEL[c.channel]} minimum severity`} value={c.minSeverity} onChange={(e) => save({ channel: c.channel, minSeverity: e.target.value })} disabled={Boolean(blocker)} className="rounded-md border border-border bg-surface-2 px-2 py-1 text-fg">
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>{SEVERITY_LABEL[s]} and above</option>
              ))}
            </select>
            <span className="text-fg-3">{channelSummary(c)}</span>
            {c.channel === "telegram" && c.available && !c.linked && (
              <>
                <Button onClick={startLink}>Link Telegram</Button>
                {linkUrl && (
                  <>
                    <a href={linkUrl} target="_blank" rel="noreferrer" className="text-accent underline">Open Telegram and press Start</a>
                    <Button onClick={refresh}>I pressed Start</Button>
                  </>
                )}
              </>
            )}
            {c.channel === "telegram" && c.linked && <Button onClick={unlink}>Unlink</Button>}
          </div>
        );
      })}
    </Panel>
  );
}

export function NotificationCentre() {
  const session = useSession();
  const verified = session.user?.emailVerified === true;
  const [state, setState] = useState({ items: [], nextCursor: null, loading: true, error: null });

  const load = useCallback(async (cursor = null) => {
    const r = await apiGet(`/v1/notifications?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (r.kind === "ok") setState((s) => ({ items: cursor ? [...s.items, ...r.data.items] : r.data.items, nextCursor: r.data.nextCursor, loading: false, error: null }));
    else setState((s) => ({ ...s, loading: false, error: walletFailure(r, session, "Notifications could not be loaded.") }));
  }, [session]);

  useEffect(() => {
    if (!verified) return;
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load, verified]);

  async function markRead(id) {
    const r = await apiRequest("POST", `/v1/notifications/${id}/read`, { body: {}, csrfToken: session.csrfToken });
    if (r.kind === "ok") {
      setState((s) => ({ ...s, items: s.items.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
      window.dispatchEvent(new Event("cupa:notifications"));
    }
  }
  async function markAll() {
    const r = await apiRequest("POST", "/v1/notifications/read-all", { body: {}, csrfToken: session.csrfToken });
    if (r.kind === "ok") {
      setState((s) => ({ ...s, items: s.items.map((n) => ({ ...n, read: true })) }));
      window.dispatchEvent(new Event("cupa:notifications"));
    }
  }

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;
  const unread = state.items.some((n) => !n.read);

  return (
    <div className="space-y-4">
      <Panel id="notifications" title="Alerts" action={unread ? <Button variant="ghost" onClick={markAll} className="shrink-0 text-xs">Mark all read</Button> : null}>
        {state.error && <FormMessage>{state.error}</FormMessage>}
        {state.loading && <p className="text-sm text-fg-2" role="status">Loading notifications</p>}
        {!state.loading && state.items.length === 0 && !state.error && (
          <EmptyState title="No notifications yet.">Alerts appear when a security check opens, escalates or resolves a finding on one of your wallets.</EmptyState>
        )}
        <ul className="divide-y divide-border">
          {state.items.map((n) => (
            <li key={n.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <Status tone={n.read ? "unavailable" : n.severity === "critical" || n.severity === "high" ? "danger" : "warning"}>
                  <span className={n.read ? "text-fg-2" : "text-fg"}>{n.title}</span>
                </Status>
                <span className="text-fg-2">{formatDateTime(n.createdAt)}</span>
              </div>
              <p className="mt-1 text-sm text-fg-2">{n.body}</p>
              <div className="mt-1 flex gap-3 text-xs">
                {n.link && <Link href={n.link} className="text-fg-2 hover:text-fg">Open wallet</Link>}
                {!n.read && <button type="button" onClick={() => markRead(n.id)} className="text-fg-2 hover:text-fg">Mark read</button>}
              </div>
            </li>
          ))}
        </ul>
        {state.nextCursor && <Button variant="ghost" onClick={() => load(state.nextCursor)} className="mt-2 text-xs">Load more</Button>}
      </Panel>
      <Preferences session={session} />
    </div>
  );
}
