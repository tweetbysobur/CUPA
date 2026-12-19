import Link from "next/link";
import { NetworkMark } from "@/components/landing/network-mark";
import { SUPPORTED_NETWORKS } from "@/lib/networks";

// The providers CUPA reads onchain data from. Named in text until their official logo files are added.
const PROVIDERS = ["CoinGecko", "GoPlus", "Alchemy"];

// Grid lines per cell: 2 columns on phones, 3 from md. A last item alone on its row spans
// the row, so the grid never ends on a half-empty line.
const COUNT = SUPPORTED_NETWORKS.length;
function cellClass(i) {
  const last = i === COUNT - 1;
  const phoneSpan = last && COUNT % 2 === 1;
  const wideSpan = last && COUNT % 3 === 1;
  return [
    phoneSpan ? "max-md:col-span-2" : i % 2 === 0 ? "max-md:border-r" : "",
    wideSpan ? "md:col-span-3" : i % 3 !== 2 ? "md:border-r" : "",
  ].join(" ");
}

// The networks a wallet can be added on, from the same list the app offers.
export function Networks() {
  return (
    <section id="networks" aria-labelledby="networks-title" className="scroll-mt-6 border-y border-border bg-surface">
      <div className="mx-auto max-w-[1200px] px-4 pt-14 text-center sm:px-6 sm:pt-16">
        <h2 id="networks-title" className="font-sans text-[15px] font-normal text-fg-2">
          Add wallets on seven networks
        </h2>
      </div>
      <ul className="mx-auto mt-8 grid max-w-[1200px] grid-cols-2 border-t border-border sm:mt-10 md:grid-cols-3">
        {SUPPORTED_NETWORKS.map((n, i) => (
          <li
            key={n.id}
            className={`group flex h-24 items-center justify-center gap-3 border-b border-border px-3 text-fg-2 transition-colors hover:text-brand md:h-28 ${cellClass(i)}`}
          >
            <NetworkMark id={n.id} className="size-7 shrink-0 md:size-8" />
            <span className="font-display text-[15px] font-semibold tracking-tight text-fg-2 transition-colors group-hover:text-brand md:text-[17px]">{n.name}</span>
          </li>
        ))}
      </ul>
      <div className="mx-auto flex max-w-[1200px] flex-col items-center gap-3 px-4 py-6 text-center sm:px-6">
        <p className="text-[13px] text-fg-3">Connect a wallet you control, or add any public address to watch.</p>
        <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[13px] text-fg-2">
          <span>Onchain data from</span>
          {PROVIDERS.map((p, i) => (
            <span key={p} className="font-display font-semibold tracking-tight text-fg">
              {p}
              {i < PROVIDERS.length - 1 ? <span className="font-sans font-normal text-fg-3">{i === PROVIDERS.length - 2 ? " and" : ","}</span> : null}
            </span>
          ))}
          <Link href="/docs/data-providers" className="font-medium text-brand-strong underline decoration-[var(--landing-line)] underline-offset-4 hover:decoration-brand">
            What each one does
          </Link>
        </p>
      </div>
    </section>
  );
}
