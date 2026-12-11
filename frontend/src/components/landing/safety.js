import Link from "next/link";
import { Icon } from "@/components/ui/icon";

// What CUPA will never do with a wallet or an account. Each line is backed by the Privacy policy and
// by how the app works today.
const POINTS = [
  {
    icon: "guardian",
    title: "No seed phrase, no private keys",
    text: "CUPA never asks for, receives or stores them. If anyone asks for them in CUPA's name, do not share them.",
  },
  {
    icon: "approval",
    title: "You sign every transaction",
    text: "CUPA never signs, submits or executes one. When you revoke an approval, CUPA prepares it and you sign it in your own wallet.",
  },
  {
    icon: "health",
    title: "Your data is not for sale",
    text: "No advertising or analytics cookies. Public wallet addresses go to blockchain data providers only to read the chain.",
  },
];

export function Safety() {
  return (
    <section id="safety" aria-labelledby="safety-title" className="scroll-mt-6 px-4 py-20 sm:px-6 sm:py-28">
      <div className="mx-auto max-w-[1200px]">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[620px]">
            <h2 id="safety-title" className="font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--landing-ink)] sm:text-[44px]">
              What stays with you
            </h2>
            <p className="mt-4 text-[16px] leading-relaxed text-[var(--landing-slate)] sm:text-[17px]">CUPA reads public chain data. Control of your wallet never leaves your hands.</p>
          </div>
          <Link href="/docs/keys-and-data" className="inline-flex h-11 w-fit items-center gap-1.5 rounded-md border border-[var(--landing-line)] bg-surface px-5 text-[15px] font-medium text-brand-strong transition-colors hover:bg-brand-soft">
            Your keys and data <Icon name="chevron" className="size-4" />
          </Link>
        </div>

        <ul className="mt-12 grid gap-4 md:grid-cols-3 lg:mt-14">
          {POINTS.map((p) => (
            <li key={p.title} className="lp-reveal rounded-2xl border border-[var(--landing-line)] bg-surface p-6">
              <Icon name={p.icon} className="size-6 text-brand" />
              <h3 className="mt-5 text-[17px] font-semibold tracking-tight text-[var(--landing-ink)]">{p.title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--landing-slate)]">{p.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
