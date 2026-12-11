// The brand side of the sign-in pages. A drawing of the product, not a screenshot: it carries no balances,
// names or findings, because nothing on this page belongs to a real account.
const RING = [
  { color: "#9472FF", dash: "34 100", offset: "0" },
  { color: "#4C62F4", dash: "26 100", offset: "-34" },
  { color: "#28A8FF", dash: "22 100", offset: "-60" },
  { color: "#0AD5FD", dash: "18 100", offset: "-82" },
];

function Bar({ className = "" }) {
  return <span className={`block h-2 rounded-full bg-surface-3 ${className}`} />;
}

function ProductSketch() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-[380px]">
      <div className="rounded-2xl bg-surface p-5 shadow-[0_24px_60px_-20px_rgba(20,27,77,0.45)]">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Bar className="w-20" />
            <span className="block h-4 w-32 rounded-full bg-fg/80" />
          </div>
          <svg viewBox="0 0 42 42" className="size-16 -rotate-90">
            <circle cx="21" cy="21" r="15.915" fill="none" stroke="var(--surface-elevated)" strokeWidth="5" />
            {RING.map((s) => (
              <circle key={s.color} cx="21" cy="21" r="15.915" fill="none" stroke={s.color} strokeWidth="5" strokeDasharray={s.dash} strokeDashoffset={s.offset} />
            ))}
          </svg>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-2 rounded-xl bg-surface-2 p-3">
              <Bar className="w-10" />
              <Bar className="w-14 bg-fg/15" />
            </div>
          ))}
        </div>
        <div className="mt-5 divide-y divide-border-soft">
          {["bg-[#9472FF]", "bg-[#28A8FF]", "bg-brand"].map((c) => (
            <div key={c} className="flex items-center gap-3 py-3">
              <span className={`size-7 shrink-0 rounded-full ${c}`} />
              <div className="flex-1 space-y-1.5">
                <Bar className="w-24 bg-fg/15" />
                <Bar className="w-16" />
              </div>
              <Bar className="w-12" />
            </div>
          ))}
        </div>
      </div>
      <div className="absolute -bottom-6 -left-10 flex items-center gap-3 rounded-xl bg-surface px-4 py-3 shadow-[0_16px_40px_-16px_rgba(20,27,77,0.45)]">
        {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
        <img src="/brand/cupa-mark.svg" alt="" width={28} height={28} className="size-7" />
        <div className="space-y-1.5">
          <Bar className="w-24 bg-fg/15" />
          <Bar className="w-14" />
        </div>
      </div>
    </div>
  );
}

export function AuthShowcase() {
  return (
    <aside className="relative hidden overflow-hidden rounded-2xl bg-brand text-on-brand lg:flex lg:flex-col">
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative brand mark */}
      <img src="/brand/cupa-mark.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 size-[420px] opacity-[0.12] brightness-0 invert" />
      <div className="flex flex-1 items-center justify-center px-12 pt-16">
        <ProductSketch />
      </div>
      <div className="px-12 pb-14 pt-16 text-center">
        <h2 className="mx-auto max-w-md font-display text-[34px] font-semibold leading-tight tracking-tight">Know what your wallet is exposed to</h2>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-on-brand/80">
          CUPA watches your wallets, flags risky token approvals and checks a transaction before you sign it. It never holds your keys or signs for you.
        </p>
      </div>
    </aside>
  );
}
