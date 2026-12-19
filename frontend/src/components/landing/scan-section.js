import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { QuickScan } from "@/components/landing/quick-scan";

// What an account adds on top of the quick scan. Each line is a part of the app that works today.
const ACCOUNT = [
  { icon: "network", text: "All seven networks, Solana first" },
  { icon: "threat", text: "A risk score with every check and finding behind it" },
  { icon: "bell", text: "Background checks, with an alert in the app or on Telegram when something critical changes" },
  { icon: "investigator", text: "Ask the AI Investigator about your own addresses and download its report" },
  { icon: "approval", text: "Revoke a risky approval by signing in your own wallet" },
];

export function ScanSection() {
  return (
    <section id="scan" aria-labelledby="scan-title" className="scroll-mt-6 px-4 py-20 sm:px-6 sm:py-28">
      <div className="mx-auto grid max-w-[1200px] gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16">
        <div>
          <h2 id="scan-title" className="font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--landing-ink)] sm:text-[44px]">
            Scan an address or transaction
          </h2>
          <p className="mt-4 max-w-[540px] text-[16px] leading-relaxed text-[var(--landing-slate)] sm:text-[17px]">
            Paste a wallet, a token or contract address, or a transaction hash, on Solana or an EVM network. CUPA tells you which one it is and checks it. No account needed.
          </p>
          <div className="mt-8">
            <QuickScan />
          </div>
        </div>

        <div className="lg:pt-[88px]">
          <div className="rounded-2xl border border-[var(--landing-line)] bg-[#f6f7ff] p-6 sm:p-8">
            <h3 className="text-[20px] font-semibold tracking-tight text-[var(--landing-ink)]">With an account</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-[var(--landing-slate)]">Add the addresses you care about and CUPA keeps watching them.</p>
            <ul className="mt-6 space-y-4">
              {ACCOUNT.map((a) => (
                <li key={a.text} className="flex gap-3 text-[15px] leading-relaxed text-[var(--landing-ink)]">
                  <Icon name={a.icon} className="mt-0.5 size-5 shrink-0 text-brand" />
                  {a.text}
                </li>
              ))}
            </ul>
            <Link href="/sign-up" className="mt-8 inline-flex h-11 w-full items-center justify-center rounded-md bg-brand px-5 text-[15px] font-medium text-on-brand transition-colors hover:bg-brand-strong sm:w-auto">
              Create an account
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
