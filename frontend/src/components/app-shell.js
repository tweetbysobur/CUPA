"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { MotionConfig } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { AccountMenu } from "@/components/account-menu";
import { TourLauncher } from "@/components/tour";
import { NavFooter, NavList } from "@/components/nav-list";

const COLLAPSE_KEY = "cupa:sidebar-collapsed";

// The CUPA mark from the brand file, with the wordmark in periwinkle.
// One click opens the Overview. A double click opens the CUPA home page (the landing page).
function Logo({ showWord = true }) {
  const router = useRouter();
  return (
    <Link href="/" onDoubleClick={() => router.push("/home")} title="Overview. Double-click for the CUPA home page." className="inline-flex items-center gap-2.5 rounded-lg">
      {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
      <img src="/brand/cupa-mark.svg" alt="" width={28} height={28} className="size-7 shrink-0" />
      <span className={showWord ? "font-display text-[17px] font-semibold tracking-[0.08em] text-brand" : "sr-only"}>CUPA</span>
    </Link>
  );
}

function CollapseButton({ collapsed, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={!collapsed}
      title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      className="inline-flex size-9 items-center justify-center rounded-lg text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
    >
      <Icon name="sidebar" className={`size-4 transition-transform motion-reduce:transition-none ${collapsed ? "rotate-180" : ""}`} />
      <span className="sr-only">{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
    </button>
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

      {/* Desktop sidebar: Overview, groups that fold open, then notifications, settings, help and the account.
          The button beside the logo folds the whole sidebar to icons and back. */}
      <aside className={`hidden bg-surface transition-[width] duration-200 motion-reduce:transition-none md:flex md:h-full md:shrink-0 md:flex-col ${collapsed ? "md:w-[64px]" : "md:w-[248px]"}`}>
        <div className={`flex h-14 shrink-0 items-center ${collapsed ? "justify-center" : "justify-between pl-3 pr-1.5"}`}>
          <Logo showWord={!collapsed} />
          {!collapsed && <CollapseButton collapsed={false} onClick={toggleCollapsed} />}
        </div>
        <nav aria-label="Primary" className="flex min-h-0 flex-1 flex-col px-3">
          <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-3">
            <NavList collapsed={collapsed} />
          </div>
          <div className="border-t border-border-soft pt-2">
            <NavFooter collapsed={collapsed} />
          </div>
        </nav>
        <div className="space-y-2 px-3 pb-1 pt-3">
          {collapsed && (
            <div className="flex justify-center">
              <CollapseButton collapsed onClick={toggleCollapsed} />
            </div>
          )}
          <AccountMenu collapsed={collapsed} />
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
          <div className="mt-2 border-t border-border-soft pt-2">
            <NavFooter onNavigate={() => setOpen(false)} />
          </div>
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
    <TourLauncher />
    </MotionConfig>
  );
}
