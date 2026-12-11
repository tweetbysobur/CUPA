import Link from "next/link";
import { ProductShot } from "@/components/landing/product-shot";

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="px-4 pb-0 pt-16 sm:px-6 sm:pt-24">
      <div className="mx-auto max-w-[760px] text-center">
        <h1 id="hero-title" className="font-display text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] text-fg sm:text-[60px]">
          Know what your wallet <br className="hidden sm:block" />
          is exposed to
        </h1>
        <p className="mx-auto mt-5 max-w-[540px] text-[16px] leading-relaxed text-fg-2 sm:text-[17px]">
          CUPA scores your wallet&apos;s risk, flags risky token approvals and checks a transaction before you sign it. It never holds your keys or signs for you.
        </p>
        <div className="mt-8 flex flex-col-reverse items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          <a
            href="#networks"
            className="inline-flex h-11 items-center justify-center rounded-md border border-border bg-surface px-5 text-[15px] font-medium text-fg shadow-[0_1px_2px_rgba(20,27,77,0.06)] transition-colors hover:bg-surface-2"
          >
            See networks
          </a>
          <Link
            href="/sign-up"
            className="inline-flex h-11 items-center justify-center rounded-md bg-brand px-5 text-[15px] font-medium text-on-brand shadow-[0_1px_2px_rgba(20,27,77,0.12)] transition-colors hover:bg-brand-strong"
          >
            Get started
          </Link>
        </div>
      </div>
      <ProductShot />
    </section>
  );
}
