"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { apiGet } from "@/lib/api";
import { Icon } from "@/components/ui/icon";
import { startTour } from "@/components/tour";
import { NAV_BOTTOM, NAV_GROUPS, NAV_TOP, isActive } from "@/lib/navigation";

const ROW = "flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px]";
const IDLE = "text-fg-2 hover:bg-surface-2 hover:text-fg";
const ON = "bg-brand-soft font-medium text-brand-strong";
const GROUPS_KEY = "cupa:nav-groups";
const UNREAD_POLL_MS = 60_000;
const EASE = [0.22, 1, 0.36, 1];

// Unread notification count for verified users. Refreshes on an interval and when the notification page changes it.
function useUnread() {
  const session = useSession();
  const verified = session.user?.verified === true;
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!verified) return;
    let off = false;
    const load = () => apiGet("/v1/notifications/unread-count").then((r) => !off && r.kind === "ok" && setCount(r.data.unread));
    const first = setTimeout(load, 0);
    const t = setInterval(() => document.visibilityState === "visible" && load(), UNREAD_POLL_MS);
    window.addEventListener("cupa:notifications", load);
    return () => {
      off = true;
      clearTimeout(first);
      clearInterval(t);
      window.removeEventListener("cupa:notifications", load);
    };
  }, [verified]);
  return verified ? count : 0;
}

// Which groups are folded, kept on this device. Every group starts open.
// `ready` turns on just after the saved choice is applied, so a page load shows it without a folding animation.
function useFolded() {
  const [folded, setFolded] = useState({});
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let frame;
    const t = setTimeout(() => {
      try {
        setFolded(JSON.parse(window.localStorage.getItem(GROUPS_KEY) ?? "{}") ?? {});
      } catch {
        setFolded({});
      }
      frame = requestAnimationFrame(() => setReady(true));
    }, 0);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(frame);
    };
  }, []);
  const toggle = (id) =>
    setFolded((f) => {
      const next = { ...f, [id]: !f[id] };
      window.localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
      return next;
    });
  return [folded, toggle, ready];
}

function UnreadBadge({ unread, collapsed }) {
  if (unread <= 0) return null;
  return (
    <span className={collapsed ? "absolute right-1.5 top-1.5 size-2 rounded-full bg-brand" : "rounded-full bg-brand px-2 text-xs tabular-nums text-on-brand"}>
      {!collapsed && (unread > 99 ? "99+" : unread)}
      <span className="sr-only">{collapsed ? `${unread} ` : ""} unread</span>
    </span>
  );
}

// One link with its icon. Used for the top and bottom rows, and for every row when the sidebar is folded to icons.
function NavLink({ item, pathname, collapsed, onNavigate, unread = 0 }) {
  if (!item.available) {
    return (
      <span aria-disabled="true" title={collapsed ? `${item.label} (soon)` : undefined} className={`${ROW} cursor-not-allowed text-fg-3 ${collapsed ? "justify-center" : ""}`}>
        <Icon name={item.icon} />
        <span className={collapsed ? "sr-only" : "min-w-0 flex-1 leading-snug"}>{item.label}</span>
        {!collapsed && <span className="text-xs">Soon</span>}
      </span>
    );
  }
  const active = isActive(item.href, pathname);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      title={collapsed ? item.label : undefined}
      data-tour={item.href === "/" ? "overview" : item.href === "/notifications" ? "notifications" : undefined}
      className={`${ROW} relative transition-colors ${collapsed ? "justify-center" : ""} ${active ? ON : IDLE}`}
    >
      <Icon name={item.icon} className="size-4" />
      <span className={collapsed ? "sr-only" : "min-w-0 flex-1 leading-snug"}>{item.label}</span>
      {item.href === "/notifications" && <UnreadBadge unread={unread} collapsed={collapsed} />}
    </Link>
  );
}

// A row inside an open group. The elbow line joins it to the group heading, like a folder tree.
function TreeRow({ item, pathname, onNavigate, first, last }) {
  const active = item.available && isActive(item.href, pathname);
  const elbow = (
    <>
      <span aria-hidden="true" className={`pointer-events-none absolute -left-[13px] w-[11px] rounded-bl-[7px] border-b border-l ${first ? "-top-2.5 h-7" : "top-0 h-[18px]"} ${active ? "border-brand/50" : "border-fg-3/30"}`} />
      {!last && <span aria-hidden="true" className={`pointer-events-none absolute -bottom-0.5 -left-[13px] border-l border-fg-3/30 ${first ? "-top-2.5" : "top-0"}`} />}
    </>
  );
  if (!item.available) {
    return (
      <li className="relative">
        {elbow}
        <span aria-disabled="true" className="flex min-h-9 cursor-not-allowed items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-fg-3">
          <span className="min-w-0 flex-1 leading-snug">{item.short}</span>
          <span className="text-xs">Soon</span>
        </span>
      </li>
    );
  }
  return (
    <li className="relative">
      {elbow}
      <Link
        href={item.href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        title={item.short !== item.label ? item.label : undefined}
        className={`flex min-h-9 items-center rounded-lg px-2.5 py-2 text-[13px] leading-snug transition-colors ${active ? ON : IDLE}`}
      >
        {item.short}
      </Link>
    </li>
  );
}

function Group({ group, pathname, onNavigate, folded, onToggle, animate }) {
  const reduce = useReducedMotion();
  const open = !folded;
  const holdsActive = group.items.some((i) => i.available && isActive(i.href, pathname));
  const listId = `nav-group-${group.id}`;
  return (
    <li data-tour={group.id}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={listId}
        className={`${ROW} w-full text-left transition-colors ${IDLE} ${holdsActive && !open ? "font-medium text-fg" : ""}`}
      >
        <Icon name={group.icon} className="size-4" />
        <span className="min-w-0 flex-1 leading-snug">{group.label}</span>
        {holdsActive && !open && <span aria-hidden="true" className="size-1.5 rounded-full bg-brand" />}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`size-3.5 shrink-0 text-fg-3 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-0" : "-rotate-90"}`}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="items"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduce || !animate ? { duration: 0 } : { duration: 0.22, ease: EASE }}
            className="overflow-hidden"
          >
            <ul id={listId} className="ml-[30px] space-y-0.5 pb-1 pt-0.5">
              {group.items.map((item, i) => (
                <TreeRow key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} first={i === 0} last={i === group.items.length - 1} />
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

// The main places: Overview, then groups that fold open. Folded to icons, every place shows as its own icon.
export function NavList({ onNavigate, collapsed = false }) {
  const pathname = usePathname();
  const [folded, toggle, ready] = useFolded();
  if (collapsed) {
    return (
      <ul className="space-y-0.5">
        {NAV_TOP.map((item) => (
          <li key={item.href}>
            <NavLink item={item} pathname={pathname} collapsed />
          </li>
        ))}
        {NAV_GROUPS.map((group) => (
          <li key={group.id} data-tour={group.id} className="border-t border-border-soft pt-1.5 mt-1.5">
            <ul aria-label={group.label} className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.href}>
                  <NavLink item={item} pathname={pathname} collapsed />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="space-y-0.5">
      {NAV_TOP.map((item) => (
        <li key={item.href}>
          <NavLink item={item} pathname={pathname} onNavigate={onNavigate} />
        </li>
      ))}
      {NAV_GROUPS.map((group) => (
        <Group key={group.id} group={group} pathname={pathname} onNavigate={onNavigate} folded={!!folded[group.id]} onToggle={() => toggle(group.id)} animate={ready} />
      ))}
    </ul>
  );
}

// Notifications, settings and help, kept at the foot of the sidebar.
export function NavFooter({ onNavigate, collapsed = false }) {
  const pathname = usePathname();
  const unread = useUnread();
  return (
    <ul className="space-y-0.5">
      {NAV_BOTTOM.map((item) => (
        <li key={item.href}>
          <NavLink item={item} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} unread={unread} />
        </li>
      ))}
      <li>
        <NavLink item={{ label: "Help and docs", href: "/docs", icon: "help", available: true }} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} />
      </li>
      <li>
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            startTour();
          }}
          title={collapsed ? "Take the tour" : undefined}
          className={`${ROW} w-full text-left transition-colors ${IDLE} ${collapsed ? "justify-center" : ""}`}
        >
          <Icon name="sidebar" className="size-4" />
          <span className={collapsed ? "sr-only" : "min-w-0 flex-1 leading-snug"}>Take the tour</span>
        </button>
      </li>
    </ul>
  );
}
