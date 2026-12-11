"use client";

import Link from "next/link";
import { MotionConfig } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { AccountMenu } from "@/components/account-menu";
import { NavList } from "@/components/nav-list";

const COLLAPSE_KEY = "cupa:sidebar-collapsed";

// The CUPA mark from the brand file, with the wordmark in periwinkle.
function Logo({ showWord = true }) {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5 rounded-lg">
      {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
      <img src="/brand/cupa-mark.svg" alt="" width={28} height={28} className="size-7 shrink-0" />
      <span className={showWord ? "font-display text-[17px] font-semibold tracking-[0.08em] text-brand" : "sr-only"}>CUPA</span>
    </Link>
  );
}

export function AppShell({ children }) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const toggleRef = useRef(null);

  // The collapsed choice is a display preference only, kept on this device.
  useEffect(() => {
    const t = setTimeout(() => setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1"), 0);
    return () => clearTimeout(t);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((v) => {
      window.localStorage.setItem(COLLAPSE_KEY, v ? "0" : "1");
      return !v;
    });
  };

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
    <MotionConfig reducedMotion="user">
    {/* On desktop the app sits in one framed panel that fits the screen, like the sign-in: a grey surround,
        a white panel with the sidebar, and a tinted pane where the page scrolls. Tall windows do not stretch it. */}
    <div className="min-h-dvh md:flex md:h-dvh md:items-center md:justify-center md:bg-surface-2 md:p-3 lg:p-4">
    <div className="md:flex md:h-full md:max-h-[1040px] md:w-full md:max-w-[1600px] md:gap-3 md:overflow-hidden md:rounded-3xl md:bg-surface md:p-3 md:shadow-[0_24px_64px_-32px_rgba(20,27,77,0.25)]">
      <a href="#main" className="sr-only rounded-md bg-surface px-3 py-2 text-sm text-fg focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50">
        Skip to content
      </a>

      {/* Desktop sidebar. The button at the bottom folds it to icons and back. */}
      <aside className={`hidden bg-surface transition-[width] duration-200 md:flex md:h-full md:shrink-0 md:flex-col ${collapsed ? "md:w-[64px]" : "md:w-[248px]"}`}>
        <div className={`flex h-14 items-center ${collapsed ? "justify-center" : "px-3"}`}>
          <Logo showWord={!collapsed} />
        </div>
        <nav aria-label="Primary" className={`flex-1 overflow-y-auto pb-4 ${collapsed ? "px-3" : "px-3"}`}>
          <NavList collapsed={collapsed} />
        </nav>
        <div className="pb-3">
          <AccountMenu collapsed={collapsed} />
          <div className={`mt-2 ${collapsed ? "flex justify-center" : "px-3"}`}>
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-expanded={!collapsed}
              title={collapsed ? "Expand sidebar" : undefined}
              className={`flex min-h-9 items-center gap-2.5 rounded-lg text-[13px] text-fg-2 hover:bg-surface-2 hover:text-fg ${collapsed ? "size-9 justify-center" : "w-full px-2.5"}`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`size-4 shrink-0 transition-transform ${collapsed ? "rotate-180" : ""}`}>
                <path d="M4 5h16v14H4zM9 5v14M15 10l-2 2 2 2" />
              </svg>
              <span className={collapsed ? "sr-only" : ""}>{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
            </button>
          </div>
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
            className="inline-flex size-10 items-center justify-center rounded-lg text-fg-2 hover:bg-surface-2 hover:text-fg"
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

      <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 md:h-full md:overflow-y-auto md:rounded-2xl md:border md:border-border-soft md:bg-bg md:px-6 md:py-6 xl:px-7">
        <div className="mx-auto flex w-full max-w-[1320px] flex-col md:min-h-full md:has-[[data-fill]]:h-full">{children}</div>
      </main>
    </div>
    </div>
    </MotionConfig>
  );
}
