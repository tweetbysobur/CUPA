"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { docHref } from "@/lib/docs";
import { FEATURES } from "@/lib/features";

// Absolute links, so they work from the Docs pages too.
const LINKS = [
  { label: "Scan", href: "/#scan" },
  { label: "FAQ", href: "/#faq" },
  { label: "Docs", href: "/docs" },
];

function FeatureList({ onPick, compact = false }) {
  return (
    <ul className={compact ? "space-y-1" : "grid grid-cols-2 gap-1"}>
      {FEATURES.map((f) => (
        <li key={f.slug}>
          <Link href={docHref(f.slug)} onClick={onPick} className="group flex gap-3 rounded-lg p-2.5 transition-colors hover:bg-brand-soft">
            <Icon name={f.icon} className="mt-0.5 size-5 shrink-0 text-brand" />
            <span className="min-w-0">
              <span className="block text-[14px] font-medium text-[var(--landing-ink)] group-hover:text-brand">{f.name}</span>
              {!compact && <span className="mt-0.5 block text-[13px] leading-snug text-[var(--landing-slate)]">{f.summary}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// Close a panel on Escape or on a click outside it.
function useDismiss(open, setOpen, ref) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    const onClick = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open, setOpen, ref]);
}

// Desktop: a Features drop-down with every feature, then the other links.
export function DesktopNav() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const panelId = useId();
  useDismiss(open, setOpen, ref);
  return (
    <nav aria-label="Page" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 text-[14px] text-[var(--landing-slate)] md:flex">
      <div ref={ref} className="relative">
        <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1 rounded transition-colors hover:text-brand aria-expanded:text-brand">
          Features
          <Icon name="chevron" className={`size-3.5 transition-transform duration-200 motion-reduce:transition-none ${open ? "-rotate-90" : "rotate-90"}`} />
        </button>
        {open && (
          <div id={panelId} className="lp-in absolute left-1/2 top-[calc(100%+18px)] z-30 w-[640px] -translate-x-1/2 rounded-2xl border border-[var(--landing-line)] bg-surface p-3 shadow-[0_12px_32px_rgba(43,49,144,0.12)]">
            <FeatureList onPick={() => setOpen(false)} />
            <Link href="/docs" onClick={() => setOpen(false)} className="mt-2 flex items-center justify-between rounded-lg border-t border-[var(--landing-line)] px-2.5 pb-1 pt-3 text-[13px] font-medium text-brand-strong">
              How each one works, in Docs <Icon name="chevron" className="size-3.5" />
            </Link>
          </div>
        )}
      </div>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="rounded transition-colors hover:text-brand">
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

// Phone and tablet: one menu button that opens the links and the features.
export function MobileNav() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const panelId = useId();
  useDismiss(open, setOpen, ref);
  return (
    <div ref={ref} className="md:hidden">
      <button type="button" aria-expanded={open} aria-controls={panelId} aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((v) => !v)} className="flex size-10 items-center justify-center rounded-md text-brand">
        <Icon name={open ? "close" : "menu"} className="size-5" />
      </button>
      {open && (
        <div id={panelId} className="lp-in absolute left-0 right-0 top-[calc(100%+8px)] z-30 max-h-[75dvh] overflow-y-auto rounded-2xl border border-[var(--landing-line)] bg-surface p-3 shadow-[0_12px_32px_rgba(43,49,144,0.12)]">
          <ul className="border-b border-[var(--landing-line)] pb-2">
            {LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} onClick={() => setOpen(false)} className="block rounded-lg px-2.5 py-2.5 text-[15px] font-medium text-[var(--landing-ink)] hover:bg-brand-soft">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
          <p className="px-2.5 pb-1 pt-3 text-[12px] font-medium text-[var(--landing-slate)]">Features</p>
          <FeatureList compact onPick={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
