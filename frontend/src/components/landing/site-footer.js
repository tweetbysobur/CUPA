import Link from "next/link";
import { FooterWordmark } from "@/components/landing/footer-wordmark";
import { Icon } from "@/components/ui/icon";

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
      { label: "Adding wallets", href: "/docs/adding-wallets" },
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

// The closing call to act, then the footer sheet. The page ends on the CUPA wordmark, which rises out of the
// sheet's bottom edge and is read once by the scan line, the same line that reads the wallet in the product picture.
export function SiteFooter() {
  return (
    <footer className="landing-field relative overflow-hidden px-4 pt-20 sm:px-6 sm:pt-28">
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative brand mark */}
      <img src="/brand/cupa-mark.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-40 -top-24 size-[520px] opacity-[0.10] brightness-0 invert" />

      <div className="relative mx-auto max-w-[1200px]">
        <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div className="max-w-[620px]">
            <h2 className="font-display text-[36px] font-semibold leading-[1.05] tracking-[-0.035em] text-white sm:text-[56px]">Check your first wallet</h2>
            <p className="mt-4 max-w-[520px] text-[16px] leading-relaxed text-white/85 sm:text-[17px]">Sign up with Google or a wallet, then add a wallet to watch.</p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
            <Link href="/sign-up" className="inline-flex h-11 items-center justify-center rounded-md bg-white px-5 text-[15px] font-medium text-brand-strong transition-colors hover:bg-brand-soft">
              Get started
            </Link>
            <Link href="/docs" className="inline-flex h-11 items-center justify-center rounded-md border border-white/50 px-5 text-[15px] font-medium text-white transition-colors hover:bg-white/10">
              Read the docs
            </Link>
          </div>
        </div>

        <div className="mt-16 overflow-hidden rounded-t-[24px] border border-b-0 border-white/40 bg-surface sm:mt-24">
          <div className="px-6 pt-10 sm:px-10 sm:pt-12">
            <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]">
              <div className="col-span-2 md:col-span-1">
                <Link href="/" className="inline-flex w-fit items-center gap-2 rounded-md">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
                  <img src="/brand/cupa-mark.svg" alt="" width={28} height={28} className="size-7" />
                  <span className="font-display text-[16px] font-semibold tracking-[0.08em] text-brand">CUPA</span>
                </Link>
                <p className="mt-4 max-w-[280px] text-[14px] leading-relaxed text-[var(--landing-slate)]">Wallet security for Solana and EVM networks. You keep your keys and sign every transaction.</p>
              </div>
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

            <div className="mt-12 flex items-center justify-between gap-4 border-t border-[var(--landing-line)] pt-6 text-[13px] text-[var(--landing-slate)]">
              <p>© 2026 CUPA</p>
              <a href="#main" className="inline-flex items-center gap-1.5 rounded transition-colors hover:text-brand">
                Back to top
                <Icon name="send" className="size-3.5" />
              </a>
            </div>
          </div>

          <FooterWordmark />
        </div>
      </div>
    </footer>
  );
}
