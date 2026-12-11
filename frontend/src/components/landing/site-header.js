import Link from "next/link";
import { DesktopNav, MobileNav } from "@/components/landing/header-nav";

// Small corner ticks on the bar, as on a cropped frame.
function Ticks() {
  const base = "pointer-events-none absolute size-2 border-fg-3/50";
  return (
    <>
      <span aria-hidden="true" className={`${base} -left-px -top-px border-l border-t`} />
      <span aria-hidden="true" className={`${base} -right-px -top-px border-r border-t`} />
      <span aria-hidden="true" className={`${base} -bottom-px -left-px border-b border-l`} />
      <span aria-hidden="true" className={`${base} -bottom-px -right-px border-b border-r`} />
    </>
  );
}

export function SiteHeader() {
  return (
    <header className="relative z-40 px-4 pt-4 sm:px-6 sm:pt-6">
      <div className="relative mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-4 border border-border bg-surface pl-4 pr-2 sm:pl-5">
        <Ticks />
        <Link href="/" className="inline-flex items-center gap-2 rounded-md">
          {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
          <img src="/brand/cupa-mark.svg" alt="" width={26} height={26} className="size-[26px]" />
          <span className="font-display text-[15px] font-semibold tracking-[0.08em] text-brand">CUPA</span>
        </Link>
        <DesktopNav />
        <div className="flex items-center gap-1">
          <Link href="/sign-in" className="inline-flex h-10 items-center rounded-md bg-brand px-4 text-[14px] font-medium text-on-brand transition-colors hover:bg-brand-strong">
            Sign in
          </Link>
          <MobileNav />
        </div>
      </div>
    </header>
  );
}
