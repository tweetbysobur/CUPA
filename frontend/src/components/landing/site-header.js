import Link from "next/link";

// Absolute links, so they work from the Features and Docs pages too.
const LINKS = [
  { label: "How it works", href: "/#how-it-works" },
  { label: "Features", href: "/features" },
  { label: "Docs", href: "/docs" },
];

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
    <header className="px-4 pt-4 sm:px-6 sm:pt-6">
      <div className="relative mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-4 border border-border bg-surface pl-4 pr-2 sm:pl-5">
        <Ticks />
        <Link href="/" className="inline-flex items-center gap-2 rounded-md">
          {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
          <img src="/brand/cupa-mark.svg" alt="" width={26} height={26} className="size-[26px]" />
          <span className="font-display text-[15px] font-semibold tracking-[0.08em] text-brand">CUPA</span>
        </Link>
        <nav aria-label="Page" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 text-[14px] text-[var(--landing-slate)] sm:flex">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="rounded transition-colors hover:text-brand">
              {l.label}
            </Link>
          ))}
        </nav>
        <Link href="/sign-in" className="inline-flex h-10 items-center rounded-md bg-brand px-4 text-[14px] font-medium text-on-brand transition-colors hover:bg-brand-strong">
          Sign in
        </Link>
      </div>
    </header>
  );
}
