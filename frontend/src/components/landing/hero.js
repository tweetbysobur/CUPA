import Link from "next/link";
import { ProductShot } from "@/components/landing/product-shot";

// The headline sits left and the promise sits right, over a light periwinkle wash. No black anywhere:
// the headline is in the brand's deep ink and brand periwinkle, the body copy in a periwinkle slate.
export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="landing-wash px-4 pt-12 sm:px-6 sm:pt-20">
      <div className="mx-auto grid max-w-[1200px] gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-end lg:gap-16">
        <h1 id="hero-title" className="font-display text-[40px] font-semibold leading-[1.04] tracking-[-0.035em] sm:text-[56px] md:text-[64px] lg:text-[52px] xl:text-[64px]">
          <span className="lp-rise block text-[var(--landing-ink)]">Know what your wallet</span>
          <span className="lp-rise block text-brand" style={{ animationDelay: "90ms" }}>
            is exposed to
          </span>
        </h1>

        <div className="lg:pb-2">
          <p className="lp-rise max-w-[460px] text-[16px] leading-relaxed text-[var(--landing-slate)] sm:text-[17px]" style={{ animationDelay: "180ms" }}>
            CUPA scores your wallet&apos;s risk, flags risky token delegates and approvals and checks a transaction before you sign it. It never holds your keys or signs for you.
          </p>
          <div className="lp-rise mt-6 flex flex-col gap-3 sm:flex-row sm:items-center" style={{ animationDelay: "260ms" }}>
            <Link
              href="/sign-up"
              className="inline-flex h-11 items-center justify-center rounded-md bg-brand px-5 text-[15px] font-medium text-on-brand shadow-[0_1px_2px_rgba(65,72,200,0.25)] transition-colors hover:bg-brand-strong"
            >
              Get started
            </Link>
            <a
              href="#scan"
              className="inline-flex h-11 items-center justify-center rounded-md border border-[var(--landing-line)] bg-surface px-5 text-[15px] font-medium text-brand-strong transition-colors hover:bg-brand-soft"
            >
              Scan an address
            </a>
          </div>
        </div>
      </div>
      <ProductShot />
    </section>
  );
}
