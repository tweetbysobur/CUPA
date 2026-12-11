import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { DOC_GROUPS, docHref } from "@/lib/docs";

export const metadata = {
  title: "Docs · CUPA",
  description: "How to use CUPA: adding wallets, the risk score, findings, each feature, and your keys and data.",
};

// The Docs front page: every page as a card, grouped, so a reader goes straight to the part they want.
export default function DocsOverview() {
  return (
    <article>
      <h1 className="lp-rise font-display text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] text-[var(--landing-ink)] sm:text-[48px]">Docs</h1>
      <p className="lp-rise mt-4 max-w-[600px] text-[16px] leading-relaxed text-[var(--landing-slate)] sm:text-[17px]" style={{ animationDelay: "90ms" }}>
        How to use CUPA, what its results mean and where its checks stop. Pick the part you want to read.
      </p>

      <div className="mt-10 space-y-10">
        {DOC_GROUPS.map((g) => (
          <section key={g.title} aria-labelledby={`group-${g.title}`}>
            <h2 id={`group-${g.title}`} className="text-[15px] font-semibold text-[var(--landing-ink)]">
              {g.title}
            </h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {g.pages.map((p) => (
                <li key={p.slug} className="lp-reveal">
                  <Link href={docHref(p.slug)} className="group flex h-full flex-col rounded-2xl border border-[var(--landing-line)] bg-surface p-5 transition-colors hover:border-brand">
                    <span className="text-[16px] font-semibold tracking-tight text-[var(--landing-ink)] transition-colors group-hover:text-brand">{p.title}</span>
                    <span className="mt-1.5 flex-1 text-[14px] leading-relaxed text-[var(--landing-slate)]">{p.summary}</span>
                    <span className="mt-4 inline-flex items-center gap-1 text-[13px] font-medium text-brand-strong">
                      Read <Icon name="chevron" className="size-3.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </article>
  );
}
