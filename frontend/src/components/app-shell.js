"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { AccountMenu } from "@/components/account-menu";
import { NavList } from "@/components/nav-list";

function Logo() {
  return (
    <Link href="/" className="rounded font-mono text-sm font-semibold tracking-[0.2em] text-fg">
      CUPA
    </Link>
  );
}

export function AppShell({ children }) {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="min-h-screen md:flex">
      <a href="#main" className="sr-only rounded-md bg-surface-3 px-3 py-2 text-sm text-fg focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden border-r border-border bg-surface md:sticky md:top-0 md:flex md:h-screen md:w-72 md:shrink-0 md:flex-col">
        <div className="px-6 py-5"><Logo /></div>
        <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 pb-6">
          <NavList />
        </nav>
        <div className="pb-4">
          <AccountMenu />
        </div>
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 border-b border-border bg-surface md:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <Logo />
          <button
            ref={toggleRef}
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            className="inline-flex size-10 items-center justify-center rounded-md text-fg-2 hover:bg-surface-2 hover:text-fg"
          >
            <Icon name={open ? "close" : "menu"} className="size-5" />
            <span className="sr-only">{open ? "Close navigation" : "Open navigation"}</span>
          </button>
        </div>
        <nav id="mobile-nav" aria-label="Primary" hidden={!open} className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-border px-3 py-3">
          <NavList onNavigate={() => setOpen(false)} />
          <div className="mt-3 pb-1">
            <AccountMenu />
          </div>
        </nav>
      </header>

      <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 md:px-10 md:py-10">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>
    </div>
  );
}
