"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { Status } from "@/components/ui/status";
import { Switch } from "@/components/ui/switch";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet, apiRequest } from "@/lib/api";
import { channelBlocker, channelSummary, CHANNEL_LABEL } from "@/lib/channels";
import { alertActions, alertLabel, bodyLines, formatTime, groupByDay } from "@/lib/notifications";
import { SEVERITY_LABEL } from "@/lib/security";
import { walletFailure } from "@/lib/wallets";

const SEVERITIES = ["low", "medium", "high", "critical"];
const CARD = "min-w-0 rounded-2xl border border-border bg-surface";
const SELECT = "h-8 rounded-md border border-border bg-surface-2 px-2 text-[13px] text-fg disabled:cursor-not-allowed disabled:opacity-50";

function SeveritySelect({ label, value, onChange, disabled }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={SELECT}>
      {SEVERITIES.map((s) => (
        <option key={s} value={s}>
          {SEVERITY_LABEL[s]} and above
        </option>
      ))}
    </select>
  );
}

// One delivery channel: name and state on the left, the switch on the right, the threshold under it.
function ChannelRow({ name, summary, checked, onToggle, disabled, severity, onSeverity, children, testId }) {
  return (
    <div className="px-5 py-4" data-testid={testId}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-fg">{name}</p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-fg-3">{summary}</p>
        </div>
        <Switch checked={checked} onChange={onToggle} disabled={disabled} label={`${name} alerts`} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <SeveritySelect label={`${name} minimum severity`} value={severity} onChange={onSeverity} disabled={disabled || !checked} />
        {children}
      </div>
    </div>
  );
}

function Delivery({ session }) {
  const [prefs, setPrefs] = useState(null);
  const [error, setError] = useState(null);
  const [linkUrl, setLinkUrl] = useState(null);

  const refresh = useCallback(async () => {
    const r = await apiGet("/v1/notifications/preferences");
    if (r.kind === "ok") setPrefs(r.data);
    else setError(walletFailure(r, session, "Preferences could not be loaded."));
  }, [session]);

  useEffect(() => {
    const t = setTimeout(refresh, 0);
    return () => clearTimeout(t);
  }, [refresh]);

  async function save(change) {
    setError(null);
    const r = await apiRequest("PATCH", "/v1/notifications/preferences", { body: change, csrfToken: session.csrfToken });
    if (r.kind === "ok") setPrefs(r.data);
    else setError(walletFailure(r, session, "Preferences could not be saved."));
  }
  async function startLink() {
    const r = await apiRequest("POST", "/v1/notifications/telegram/link", { body: {}, csrfToken: session.csrfToken });
    if (r.kind === "ok") setLinkUrl(r.data.url);
    else setError(walletFailure(r, session, "The Telegram link could not be created."));
  }
  async function unlink() {
    const r = await apiRequest("DELETE", "/v1/notifications/telegram", { csrfToken: session.csrfToken });
    if (r.kind !== "ok") return setError(walletFailure(r, session, "Telegram could not be unlinked."));
    setLinkUrl(null);
    refresh();
  }

  return (
    <section aria-labelledby="delivery-heading" className={`${CARD} xl:sticky xl:top-0`}>
      <div className="px-5 pb-4 pt-5">
        <h2 id="delivery-heading" className="font-display text-[17px] font-semibold tracking-tight text-fg">Delivery</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-fg-3">Where CUPA sends alerts. Telegram stays off until you turn it on. Email alerts are coming soon.</p>
      </div>
      {error && (
        <div className="px-5 pb-3">
          <FormMessage>{error}</FormMessage>
        </div>
      )}
      {!prefs && !error && <p role="status" className="border-t border-border-soft px-5 py-4 text-sm text-fg-2">Loading preferences</p>}
      {prefs && (
        <div className="divide-y divide-border-soft border-t border-border-soft">
          <ChannelRow
            name="In-app"
            testId="channel-in_app"
            summary={prefs.enabled ? "Shows here and as the count in the menu." : "Off. New alerts are not added to this inbox."}
            checked={prefs.enabled}
            onToggle={(v) => save({ enabled: v })}
            severity={prefs.minSeverity}
            onSeverity={(v) => save({ minSeverity: v })}
          />
          <div className="flex items-start justify-between gap-4 px-5 py-4" data-testid="activity-switch">
            <div className="min-w-0">
              <p className="text-sm font-medium text-fg">Wallet activity</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-fg-3">
                {prefs.activity
                  ? "An alert each time a monitored wallet receives, sends, swaps or approves. Risky ones are marked high."
                  : "Off. Only risky transactions alert you."}
              </p>
            </div>
            <Switch checked={prefs.activity !== false} onChange={(v) => save({ activity: v })} disabled={!prefs.enabled} label="Wallet activity alerts" />
          </div>
          {prefs.externalChannels?.map((c) => {
            const blocker = channelBlocker(c);
            const telegram = c.channel === "telegram";
            return (
              <ChannelRow
                key={c.channel}
                name={CHANNEL_LABEL[c.channel]}
                testId={`channel-${c.channel}`}
                summary={channelSummary(c)}
                checked={c.enabled}
                onToggle={(v) => save({ channel: c.channel, enabled: v })}
                disabled={Boolean(blocker)}
                severity={c.minSeverity}
                onSeverity={(v) => save({ channel: c.channel, minSeverity: v })}
              >
                {telegram && c.available && !c.linked && !linkUrl && <Button onClick={startLink} className="min-h-8">Link Telegram</Button>}
                {telegram && c.available && !c.linked && linkUrl && (
                  <>
                    <a href={linkUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center rounded-md bg-accent px-3 text-[13px] font-medium text-on-brand hover:bg-brand-strong">
                      Open Telegram and press Start
                    </a>
                    <Button onClick={refresh} className="min-h-8">I pressed Start</Button>
                  </>
                )}
                {telegram && c.linked && (
                  <Button variant="ghost" onClick={unlink} className="min-h-8">Unlink</Button>
                )}
              </ChannelRow>
            );
          })}
        </div>
      )}
    </section>
  );
}

function AlertRow({ n, onRead }) {
  const label = alertLabel(n, SEVERITY_LABEL);
  const actions = alertActions(n);
  return (
    <li className="relative flex gap-4 px-5 py-4">
      {!n.read && <span aria-hidden="true" className="absolute inset-y-4 left-0 w-0.5 rounded-full bg-brand" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3 text-xs text-fg-3">
          <Status tone={label.tone}>{label.text}</Status>
          {!n.read && <span className="font-medium text-brand-strong">New</span>}
        </div>
        <p className={`mt-1.5 text-[15px] leading-snug ${n.read ? "text-fg-2" : "font-medium text-fg"}`}>{n.title}</p>
        {n.body && (
          <div className="mt-1 space-y-0.5 text-sm leading-relaxed text-fg-2">
            {bodyLines(n.body).map((l, i) =>
              l.href ? (
                <p key={i}>
                  <a href={l.href} target="_blank" rel="noreferrer" className="font-medium text-brand-strong hover:underline">{l.text}</a>
                </p>
              ) : (
                <p key={i} className="break-words">{l.text}</p>
              ),
            )}
          </div>
        )}
        {(actions.length > 0 || !n.read) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[13px]">
            {actions.map((a) =>
              a.primary ? (
                <Link key={a.href} href={a.href} data-testid="alert-revoke" className="inline-flex min-h-8 items-center rounded-md bg-accent px-3 font-medium text-on-brand transition-colors hover:bg-brand-strong">
                  {a.label}
                </Link>
              ) : (
                <Link key={a.href} href={a.href} className="font-medium text-brand-strong hover:underline">
                  {a.label}
                </Link>
              ),
            )}
            {!n.read && (
              <button type="button" onClick={() => onRead(n.id)} className="text-fg-2 hover:text-fg">
                Mark read
              </button>
            )}
          </div>
        )}
      </div>
      <time dateTime={n.createdAt} className="num shrink-0 pt-px text-xs text-fg-3">{formatTime(n.createdAt)}</time>
    </li>
  );
}

function Inbox({ session }) {
  const [view, setView] = useState("all");
  const [state, setState] = useState({ items: [], nextCursor: null, loading: true, error: null });
  const [unread, setUnread] = useState(null);

  const loadCount = useCallback(async () => {
    const r = await apiGet("/v1/notifications/unread-count");
    if (r.kind === "ok") setUnread(r.data.unread);
  }, []);

  const load = useCallback(
    async (cursor = null) => {
      const q = `limit=20${view === "unread" ? "&unread=true" : ""}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const r = await apiGet(`/v1/notifications?${q}`);
      if (r.kind === "ok") setState((s) => ({ items: cursor ? [...s.items, ...r.data.items] : r.data.items, nextCursor: r.data.nextCursor, loading: false, error: null }));
      else setState((s) => ({ ...s, loading: false, error: walletFailure(r, session, "Notifications could not be loaded.") }));
    },
    [session, view],
  );

  useEffect(() => {
    const t = setTimeout(() => {
      load();
      loadCount();
    }, 0);
    return () => clearTimeout(t);
  }, [load, loadCount]);

  function changed() {
    loadCount();
    window.dispatchEvent(new Event("cupa:notifications"));
  }
  async function markRead(id) {
    const r = await apiRequest("POST", `/v1/notifications/${id}/read`, { body: {}, csrfToken: session.csrfToken });
    if (r.kind !== "ok") return;
    setState((s) => ({ ...s, items: s.items.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
    changed();
  }
  async function markAll() {
    const r = await apiRequest("POST", "/v1/notifications/read-all", { body: {}, csrfToken: session.csrfToken });
    if (r.kind !== "ok") return;
    setState((s) => ({ ...s, items: s.items.map((n) => ({ ...n, read: true })) }));
    changed();
  }
  function switchView(v) {
    setState({ items: [], nextCursor: null, loading: true, error: null });
    setView(v);
  }

  const groups = groupByDay(state.items);
  return (
    <section aria-labelledby="inbox-heading" className={CARD}>
      <div className="flex flex-wrap items-end justify-between gap-4 px-5 pb-4 pt-5">
        <div>
          <h2 id="inbox-heading" className="font-display text-[17px] font-semibold tracking-tight text-fg">Inbox</h2>
          <p className="mt-1 text-[13px] text-fg-3">
            {unread === null ? "Alerts when a check opens, escalates or resolves a finding." : unread === 0 ? "Nothing unread." : <><span className="num text-fg">{unread}</span> unread</>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {unread > 0 && (
            <Button variant="ghost" onClick={markAll} className="min-h-8 text-[13px]">
              Mark all read
            </Button>
          )}
          <Segmented label="Show" value={view} onChange={switchView} options={[{ value: "all", label: "All" }, { value: "unread", label: "Unread" }]} />
        </div>
      </div>
      <div className="border-t border-border-soft">
        {state.error && (
          <div className="px-5 py-4">
            <FormMessage>{state.error}</FormMessage>
          </div>
        )}
        {state.loading && <p role="status" className="px-5 py-4 text-sm text-fg-2">Loading notifications</p>}
        {!state.loading && !state.error && state.items.length === 0 && (
          <div className="px-5 py-14 text-center">
            <p className="font-display text-[17px] font-semibold text-fg">{view === "unread" ? "You're all caught up" : "No alerts yet"}</p>
            <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-fg-2">
              {view === "unread" ? "Every alert has been read." : "Alerts appear here when a security check opens, escalates or resolves a finding on one of your wallets."}
            </p>
          </div>
        )}
        {groups.map((g) => (
          <div key={g.key}>
            <h3 className="bg-surface-2 px-5 py-1.5 text-xs font-medium text-fg-3">{g.label}</h3>
            <ul className="divide-y divide-border-soft">
              {g.items.map((n) => (
                <AlertRow key={n.id} n={n} onRead={markRead} />
              ))}
            </ul>
          </div>
        ))}
        {state.nextCursor && (
          <div className="border-t border-border-soft px-5 py-3">
            <Button variant="ghost" onClick={() => load(state.nextCursor)} className="min-h-8 text-[13px]">
              Load more
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

export function NotificationCentre() {
  const session = useSession();
  if (!session.user) return null;
  if (session.user.verified !== true) return <VerifyEmailNotice />;
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Inbox session={session} />
      <Delivery session={session} />
    </div>
  );
}
