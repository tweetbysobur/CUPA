import Link from "next/link";
import { LinkWalletShortcut } from "@/components/overview/link-wallet-shortcut";
import { Overview } from "@/components/overview/overview";
import { OverviewRefresh } from "@/components/overview/overview-refresh";
import { Icon } from "@/components/ui/icon";

// The pages people open most from the Overview, one tap away.
const JUMPS = [
  { href: "/portfolio", label: "Portfolio", icon: "portfolio" },
  { href: "/tokens", label: "Tokens and contracts", icon: "contract" },
  { href: "/investigator", label: "AI Investigator", icon: "investigator" },
  { href: "/guardian", label: "Approval Guardian", icon: "approval" },
];

export const metadata = { title: "Overview · CUPA" };

export default function OverviewPage() {
  return (
    <>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-fg">Overview</h1>
          <p className="mt-1 text-sm text-fg-3">Every part of CUPA as a card. Open one to see more, or go to its page.</p>
          <nav aria-label="Go to" className="mt-2.5 flex flex-wrap gap-1.5">
            {JUMPS.map((j) => (
              <Link
                key={j.href}
                href={j.href}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[12.5px] font-medium text-fg-2 transition-colors hover:border-brand/40 hover:text-brand-strong"
              >
                <Icon name={j.icon} className="size-3.5" />
                {j.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <OverviewRefresh />
          <LinkWalletShortcut />
          <Link href="/wallets" className="inline-flex min-h-9 items-center rounded-lg bg-brand px-3.5 text-[13px] font-medium text-on-brand hover:bg-brand-strong">
            Add a wallet
          </Link>
        </div>
      </header>
      <Overview />
    </>
  );
}
