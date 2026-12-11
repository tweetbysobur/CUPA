import { NetworkMark } from "@/components/landing/network-mark";
import { SUPPORTED_NETWORKS } from "@/lib/networks";

// The networks a wallet can be added on, from the same list the app offers. No partner or customer logos.
export function Networks() {
  return (
    <section id="networks" aria-labelledby="networks-title" className="scroll-mt-6 border-y border-border bg-surface">
      <div className="mx-auto max-w-[1200px] px-4 pt-14 text-center sm:px-6 sm:pt-16">
        <h2 id="networks-title" className="font-sans text-[15px] font-normal text-fg-2">
          Add wallets on six networks
        </h2>
      </div>
      <ul className="mx-auto mt-8 grid max-w-[1200px] grid-cols-2 border-t border-border sm:mt-10 md:grid-cols-3">
        {SUPPORTED_NETWORKS.map((n) => (
          <li
            key={n.id}
            className="group flex h-24 items-center justify-center gap-3 border-b border-border px-3 text-fg-2 transition-colors hover:text-brand max-md:odd:border-r md:h-28 md:[&:not(:nth-child(3n))]:border-r"
          >
            <NetworkMark id={n.id} className="size-7 shrink-0 md:size-8" />
            <span className="font-display text-[15px] font-semibold tracking-tight text-fg-2 transition-colors group-hover:text-brand md:text-[17px]">{n.name}</span>
          </li>
        ))}
      </ul>
      <p className="mx-auto max-w-[1200px] px-4 py-6 text-center text-[13px] text-fg-3 sm:px-6">
        Connect a wallet you control, or add any public address to watch.
      </p>
    </section>
  );
}
