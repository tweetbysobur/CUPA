import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { docHref } from "@/lib/docs";
import { FEATURES } from "@/lib/features";

// Every part of CUPA as a card. Each card opens that feature's page in Docs.
export function FeaturesGrid() {
  return (
    <section id="features" aria-labelledby="features-title" className="landing-band scroll-mt-6 border-y border-[var(--landing-line)] px-4 py-20 sm:px-6 sm:py-28">
      <div className="mx-auto max-w-[1200px]">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[620px]">
            <h2 id="features-title" className="font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--landing-ink)] sm:text-[44px]">
              Nine tools, one record
            </h2>
            <p className="mt-4 text-[16px] leading-relaxed text-[var(--landing-slate)] sm:text-[17px]">
              Each one shows what it checked, what it found and what it could not check.
            </p>
          </div>
          <Link href="/docs" className="inline-flex h-11 w-fit items-center gap-1.5 rounded-md border border-[var(--landing-line)] bg-surface px-5 text-[15px] font-medium text-brand-strong transition-colors hover:bg-brand-soft">
            Read the docs <Icon name="chevron" className="size-4" />
          </Link>
        </div>

        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:mt-14 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <li key={f.slug} className="lp-reveal">
              {/* The card opens the feature in the app. Signed out, the app asks to sign up or sign in first, then opens it. */}
              <div className="group relative flex h-full flex-col rounded-2xl border border-[var(--landing-line)] bg-surface p-6 transition-colors hover:border-brand">
                <Icon name={f.icon} className="size-6 text-brand" />
                <h3 className="mt-5 text-[17px] font-semibold tracking-tight text-[var(--landing-ink)] transition-colors group-hover:text-brand">
                  <Link href={f.href} className="after:absolute after:inset-0 after:rounded-2xl">
                    {f.name}
                  </Link>
                </h3>
                <p className="mt-2 flex-1 text-[14px] leading-relaxed text-[var(--landing-slate)]">{f.summary}</p>
                <span className="mt-5 flex items-center justify-between gap-3 text-[14px] font-medium">
                  <span className="inline-flex items-center gap-1 text-brand-strong">
                    Open <Icon name="chevron" className="size-3.5" />
                  </span>
                  <Link href={docHref(f.slug)} className="relative z-10 rounded text-[13px] text-[var(--landing-slate)] underline-offset-4 hover:text-brand hover:underline">
                    How it works
                  </Link>
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
