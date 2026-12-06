import Link from "next/link";
import { NAVIGATION } from "@/lib/navigation";

export function AppShell({ children }) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-border bg-surface md:w-60 md:shrink-0 md:border-b-0 md:border-r">
        <div className="px-5 py-4 font-mono text-sm font-semibold tracking-widest">CUPA</div>
        <nav aria-label="Primary" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-6">
          {NAVIGATION.map((item) =>
            item.available ? (
              <Link key={item.label} href={item.href} className="whitespace-nowrap rounded-md px-3 py-2 text-sm hover:bg-border">
                {item.label}
              </Link>
            ) : (
              <span key={item.label} aria-disabled="true" className="flex items-center justify-between gap-3 whitespace-nowrap rounded-md px-3 py-2 text-sm text-muted">
                {item.label}
                <span className="text-[11px] uppercase tracking-wide">Not built</span>
              </span>
            ),
          )}
        </nav>
      </aside>
      <main className="flex-1 px-5 py-6 md:px-10 md:py-10">{children}</main>
    </div>
  );
}
