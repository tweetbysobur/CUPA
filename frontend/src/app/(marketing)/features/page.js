import Link from "next/link";
import { PageIntro, SideIndex } from "@/components/landing/page-shell";
import { Icon } from "@/components/ui/icon";
import { FEATURES } from "@/lib/features";

export const metadata = {
  title: "Features · CUPA",
  description: "What each part of CUPA does, how it works and where it stops.",
};

export default function FeaturesPage() {
  return (
    <>
      <PageIntro title="Features">What each part of CUPA does, how it works and where it stops.</PageIntro>

      <div className="mx-auto grid max-w-[1200px] gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-16">
        <SideIndex label="Features" items={FEATURES.map((f) => ({ id: f.slug, label: f.name }))} />

        <div className="space-y-5">
          {FEATURES.map((f) => (
            <article key={f.slug} id={f.slug} aria-labelledby={`${f.slug}-title`} className="scroll-mt-8 rounded-2xl border border-[var(--landing-line)] bg-surface p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Icon name={f.icon} className="size-6 text-brand" />
                  <h2 id={`${f.slug}-title`} className="text-[22px] font-semibold tracking-tight text-[var(--landing-ink)]">
                    {f.name}
                  </h2>
                </div>
                <Link href={f.href} className="inline-flex h-9 items-center gap-1 rounded-md border border-[var(--landing-line)] px-3 text-[14px] font-medium text-brand-strong transition-colors hover:bg-brand-soft">
                  Open in CUPA <Icon name="chevron" className="size-3.5" />
                </Link>
              </div>
              <p className="mt-3 text-[16px] leading-relaxed text-[var(--landing-slate)]">{f.summary}</p>

              <div className="mt-6 grid gap-6 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                <div>
                  <h3 className="text-[13px] font-medium text-[var(--landing-ink)]">How it works</h3>
                  <ol className="mt-3 space-y-3">
                    {f.how.map((step, i) => (
                      <li key={step} className="flex gap-3 text-[14px] leading-relaxed text-[var(--landing-slate)]">
                        <span className="num mt-px flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[12px] font-semibold text-brand-strong">{i + 1}</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="rounded-xl bg-[#f6f7ff] p-4">
                  <h3 className="text-[13px] font-medium text-[var(--landing-ink)]">Where it stops</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-[var(--landing-slate)]">{f.limit}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </>
  );
}
