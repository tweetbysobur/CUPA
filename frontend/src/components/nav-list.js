"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/components/session-provider";
import { apiGet } from "@/lib/api";
import { Icon } from "@/components/ui/icon";
import { NAVIGATION } from "@/lib/navigation";

const ROW = "flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm";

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

export function NavList({ onNavigate }) {
  const pathname = usePathname();
  const unread = useUnread();
  return (
    <ul className="space-y-0.5">
      {NAVIGATION.map((item) => {
        if (!item.available) {
          return (
            <li key={item.label}>
              <span aria-disabled="true" className={`${ROW} cursor-not-allowed text-fg-3`}>
                <Icon name={item.icon} />
                <span className="min-w-0 flex-1 leading-snug">{item.label}</span>
                <span className="text-xs">Soon</span>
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
              className={`${ROW} transition-colors ${active ? "bg-surface-2 text-fg" : "text-fg-2 hover:bg-surface-2 hover:text-fg"}`}
            >
              <Icon name={item.icon} className={`size-4 ${active ? "text-accent" : ""}`} />
              <span className="min-w-0 flex-1 leading-snug">{item.label}</span>
              {item.href === "/notifications" && unread > 0 && (
                <span className="rounded-full bg-surface-3 px-2 text-xs tabular-nums text-fg">
                  {unread > 99 ? "99+" : unread}
                  <span className="sr-only"> unread</span>
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
