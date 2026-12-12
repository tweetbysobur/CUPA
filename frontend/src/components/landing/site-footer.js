import Link from "next/link";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Scan an address", href: "/#scan" },
      { label: "How it works", href: "/#how-it-works" },
      { label: "Networks", href: "/#networks" },
      { label: "FAQ", href: "/#faq" },
    ],
  },
  {
    title: "Docs",
    links: [
      { label: "Getting started", href: "/docs/getting-started" },
      { label: "Risk score", href: "/docs/risk-score" },
      { label: "Your keys and data", href: "/docs/keys-and-data" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
];

// The closing call to act and the footer, on the same periwinkle to sky field as the product picture.
export function SiteFooter() {
  return (
    <footer className="landing-field relative overflow-hidden px-4 pt-20 sm:px-6 sm:pt-28">
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative brand mark */}
      <img src="/brand/cupa-mark.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-40 -top-24 size-[520px] opacity-[0.10] brightness-0 invert" />

      <div className="relative mx-auto max-w-[1200px]">
        <div className="max-w-[640px]">
          <h2 className="font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-white sm:text-[48px]">Check your first wallet</h2>
          <p className="mt-4 text-[16px] leading-relaxed text-white/85 sm:text-[17px]">Sign up with Google or a wallet, then add a wallet to watch.</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/sign-up" className="inline-flex h-11 items-center justify-center rounded-md bg-white px-5 text-[15px] font-medium text-brand-strong transition-colors hover:bg-brand-soft">
              Get started
            </Link>
            <Link href="/docs" className="inline-flex h-11 items-center justify-center rounded-md border border-white/50 px-5 text-[15px] font-medium text-white transition-colors hover:bg-white/10">
              Read the docs
            </Link>
          </div>
        </div>

        <div className="mt-16 rounded-t-[20px] border border-b-0 border-white/40 bg-surface px-6 pb-8 pt-10 sm:mt-24 sm:px-10">
          <div className="grid gap-10 md:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
            <Link href="/" className="inline-flex h-fit w-fit items-center gap-2 rounded-md">
              {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
              <img src="/brand/cupa-mark.svg" alt="" width={28} height={28} className="size-7" />
              <span className="font-display text-[16px] font-semibold tracking-[0.08em] text-brand">CUPA</span>
            </Link>
            {COLUMNS.map((c) => (
              <nav key={c.title} aria-label={c.title}>
                <p className="text-[13px] font-medium text-[var(--landing-ink)]">{c.title}</p>
                <ul className="mt-4 space-y-3">
                  {c.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="rounded text-[14px] text-[var(--landing-slate)] transition-colors hover:text-brand">
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          <p className="mt-12 border-t border-[var(--landing-line)] pt-6 text-[13px] text-[var(--landing-slate)]">© 2026 CUPA</p>
        </div>
      </div>
    </footer>
  );
}
