"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { apiGet } from "@/lib/api";
import { Icon } from "@/components/ui/icon";
import { NAVIGATION } from "@/lib/navigation";

const ROW = "flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px]";

const UNREAD_POLL_MS = 60_000;

// Unread notification count for verified users. Refreshes on an interval and when the notification page changes it.
function useUnread() {
  const session = useSession();
  const verified = session.user?.emailVerified === true;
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

// collapsed: icons only. The label stays for screen readers and shows as a tooltip.
export function NavList({ onNavigate, collapsed = false }) {
  const pathname = usePathname();
  const unread = useUnread();
  return (
    <ul className="space-y-0.5">
      {NAVIGATION.map((item) => {
        if (!item.available) {
          return (
            <li key={item.label}>
              <span aria-disabled="true" title={collapsed ? `${item.label} (soon)` : undefined} className={`${ROW} cursor-not-allowed text-fg-3 ${collapsed ? "justify-center" : ""}`}>
                <Icon name={item.icon} />
                <span className={collapsed ? "sr-only" : "min-w-0 flex-1 leading-snug"}>{item.label}</span>
                {!collapsed && <span className="text-xs">Soon</span>}
              </span>
            </li>
          );
        }
        const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <li key={item.label}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={collapsed ? item.label : undefined}
              className={`${ROW} relative transition-colors ${collapsed ? "justify-center" : ""} ${active ? "bg-brand-soft font-medium text-brand-strong" : "text-fg-2 hover:bg-surface-2 hover:text-fg"}`}
            >
              <Icon name={item.icon} className="size-4" />
              <span className={collapsed ? "sr-only" : "min-w-0 flex-1 leading-snug"}>{item.label}</span>
              {item.href === "/notifications" && unread > 0 && (
                <span className={collapsed ? "absolute right-1.5 top-1.5 size-2 rounded-full bg-brand" : "rounded-full bg-brand px-2 text-xs tabular-nums text-on-brand"}>
                  {!collapsed && (unread > 99 ? "99+" : unread)}
                  <span className="sr-only">{collapsed ? `${unread} ` : ""} unread</span>
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
