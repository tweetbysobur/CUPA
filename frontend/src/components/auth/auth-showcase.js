import { TokenLogo } from "@/components/ui/token-logo";

// The brand side of the sign-in pages: a picture of what CUPA shows once a wallet is added. It is marked
// "Example" on the card itself, because nothing on this page belongs to a real account. The figures add up:
// the three holdings sum to the total, and the ring shares match the holdings.
const HOLDINGS = [
  { symbol: "SOL", name: "Solana", amount: "62.40 SOL", usd: "$13,140.12", share: 0.53, color: "#5158DC", logo: "https://coin-images.coingecko.com/coins/images/4128/large/solana.png" },
  { symbol: "USDC", name: "USD Coin", amount: "6,250.00 USDC", usd: "$6,250.00", share: 0.25, color: "#0284C7", logo: "https://coin-images.coingecko.com/coins/images/6319/large/usdc.png" },
  { symbol: "WBTC", name: "Wrapped Bitcoin", amount: "0.08 WBTC", usd: "$5,426.28", share: 0.22, color: "#8B91EE", logo: "https://coin-images.coingecko.com/coins/images/7598/large/wrapped_bitcoin_wbtc.png" },
];

const STATS = [
  { label: "Wallets", value: "3" },
  { label: "Valued assets", value: "8" },
  { label: "Networks", value: "4 of 4" },
];

// Each slice starts where the ones before it end.
const STARTS = HOLDINGS.map((_, i) => HOLDINGS.slice(0, i).reduce((sum, h) => sum + h.share * 100, 0));

function Ring() {
  return (
    <svg viewBox="0 0 42 42" className="size-16 shrink-0 -rotate-90">
      <circle cx="21" cy="21" r="15.915" fill="none" stroke="var(--surface-elevated)" strokeWidth="5" />
      {HOLDINGS.map((h, i) => (
        <circle key={h.symbol} cx="21" cy="21" r="15.915" fill="none" stroke={h.color} strokeWidth="5" strokeDasharray={`${Math.max(0, h.share * 100 - 1)} 100`} strokeDashoffset={-STARTS[i]} />
      ))}
    </svg>
  );
}

function Dot({ tone }) {
  return <span className={`size-2 shrink-0 rounded-full ${tone}`} />;
}

function ProductPreview() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-[400px] text-left text-fg">
      <div className="rounded-2xl bg-surface p-5 shadow-[0_24px_60px_-20px_rgba(20,27,77,0.45)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-fg-3">Portfolio value · Example</p>
            <p className="num mt-1.5 text-[28px] font-semibold leading-none tracking-tight">$24,816.40</p>
            <p className="num mt-2 text-xs text-success">▲ $312.08 (1.27%) over 7 days</p>
          </div>
          <Ring />
        </div>

        <dl className="mt-4 grid grid-cols-3 divide-x divide-border-soft rounded-xl bg-surface-2">
          {STATS.map((s) => (
            <div key={s.label} className="px-3 py-2.5">
              <dt className="text-[11px] text-fg-3">{s.label}</dt>
              <dd className="num mt-0.5 text-sm font-semibold">{s.value}</dd>
            </div>
          ))}
        </dl>

        <ul className="mt-3 divide-y divide-border-soft">
          {HOLDINGS.map((h) => (
            <li key={h.symbol} className="flex items-center gap-3 py-2.5">
              <TokenLogo url={h.logo} symbol={h.symbol} size={28} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium leading-tight">{h.symbol}</p>
                <p className="text-[11px] text-fg-3">{h.name}</p>
              </div>
              <div className="text-right">
                <p className="num text-[13px] font-medium leading-tight">{h.usd}</p>
                <p className="num text-[11px] text-fg-3">{h.amount}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="absolute -right-8 -top-6 flex items-center gap-2.5 rounded-xl bg-surface px-3.5 py-2.5 shadow-[0_16px_40px_-16px_rgba(20,27,77,0.45)]">
        <Dot tone="bg-success" />
        <div>
          <p className="text-xs font-medium leading-tight">Transaction checked</p>
          <p className="text-[11px] text-fg-3">No known risks found</p>
        </div>
      </div>

      <div className="absolute -bottom-7 -left-10 flex items-center gap-3 rounded-xl bg-surface px-4 py-3 shadow-[0_16px_40px_-16px_rgba(20,27,77,0.45)]">
        {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
        <img src="/brand/cupa-mark.svg" alt="" width={28} height={28} className="size-7" />
        <div>
          <p className="flex items-center gap-1.5 text-xs font-medium leading-tight">
            <Dot tone="bg-danger" /> Token with a permanent delegate
          </p>
          <p className="text-[11px] text-fg-3">Flagged as high risk. Another address can move your balance.</p>
        </div>
      </div>
    </div>
  );
}

export function AuthShowcase() {
  return (
    <aside className="relative hidden overflow-hidden rounded-2xl bg-brand text-on-brand lg:flex lg:min-h-0 lg:flex-col lg:items-center lg:justify-center lg:gap-14 lg:px-12 lg:py-12">
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative brand mark */}
      <img src="/brand/cupa-mark.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 size-[420px] opacity-[0.12] brightness-0 invert" />
      <ProductPreview />
      <div className="relative text-center">
        <h2 className="mx-auto max-w-md font-display text-[34px] font-semibold leading-tight tracking-tight">Know what your wallet is exposed to</h2>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-on-brand/80">
          CUPA watches your wallets, flags risky token delegates and approvals and checks a transaction before you sign it. It never holds your keys or signs for you.
        </p>
      </div>
    </aside>
  );
}
