"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { DOC_GROUPS, DOC_PAGES, docHref } from "@/lib/docs";

function NavLinks({ pathname, onPick }) {
  const item = (href, label) => {
    const active = pathname === href;
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        onClick={onPick}
        className={`-ml-px block border-l py-1.5 pl-4 text-[14px] transition-colors ${
          active ? "border-brand font-medium text-brand" : "border-transparent text-[var(--landing-slate)] hover:border-brand/50 hover:text-brand"
        }`}
      >
        {label}
      </Link>
    );
  };

  return (
    <div className="space-y-6">
      <ul className="border-l border-[var(--landing-line)]">
        <li>{item("/docs", "Overview")}</li>
      </ul>
      {DOC_GROUPS.map((g) => (
        <div key={g.title}>
          <p className="text-[13px] font-semibold text-[var(--landing-ink)]">{g.title}</p>
          <ul className="mt-2 border-l border-[var(--landing-line)]">
            {g.pages.map((p) => (
              <li key={p.slug}>{item(docHref(p.slug), p.title)}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// The Docs menu: a sticky list down the side on wide screens, a menu that drops down on phones.
export function DocsNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const current = DOC_PAGES.find((p) => docHref(p.slug) === pathname)?.title ?? "Overview";

  return (
    <>
      <div className="lg:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className="flex h-12 w-full items-center justify-between gap-3 rounded-xl border border-[var(--landing-line)] bg-surface px-4 text-left"
        >
          <span className="min-w-0">
            <span className="block text-[12px] text-[var(--landing-slate)]">Docs menu</span>
            <span className="block truncate text-[14px] font-medium text-[var(--landing-ink)]">{current}</span>
          </span>
          <Icon name={open ? "close" : "menu"} className="size-5 shrink-0 text-brand" />
        </button>
        {open && (
          <nav id={panelId} aria-label="Docs" className="lp-in mt-2 rounded-xl border border-[var(--landing-line)] bg-surface p-5">
            <NavLinks pathname={pathname} onPick={() => setOpen(false)} />
          </nav>
        )}
      </div>

      <nav aria-label="Docs" className="hidden lg:block">
        <div className="sticky top-8">
          <NavLinks pathname={pathname} />
        </div>
      </nav>
    </>
  );
}
