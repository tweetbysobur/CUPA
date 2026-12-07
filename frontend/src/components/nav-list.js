"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { NAVIGATION } from "@/lib/navigation";

const ROW = "flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm";

export function NavList({ onNavigate }) {
  const pathname = usePathname();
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
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
