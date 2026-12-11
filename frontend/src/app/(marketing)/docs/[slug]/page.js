import Link from "next/link";
import { notFound } from "next/navigation";
import { DOC_CONTENT, FEATURE_DETAILS, H2 } from "@/components/docs/doc-content";
import { Icon } from "@/components/ui/icon";
import { DOC_PAGES, docHref } from "@/lib/docs";
import { FEATURES } from "@/lib/features";

export function generateStaticParams() {
  return DOC_PAGES.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const page = DOC_PAGES.find((p) => p.slug === slug);
  return page ? { title: `${page.title} · CUPA Docs`, description: page.summary } : {};
}

function FeatureBody({ feature }) {
  return (
    <>
      <H2>How it works</H2>
      <ol className="space-y-3">
        {feature.how.map((step, i) => (
          <li key={step} className="flex gap-3">
            <span className="num flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--landing-line)] bg-surface text-[12px] font-medium text-brand">{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      {FEATURE_DETAILS[feature.slug]}
      <div className="flex gap-3 rounded-xl border border-[var(--landing-line)] bg-surface p-4">
        <Icon name="alert" className="mt-0.5 size-5 shrink-0 text-brand" />
        <div>
          <p className="font-medium text-[var(--landing-ink)]">Where it stops</p>
          <p className="mt-1 text-[14px]">{feature.limit}</p>
        </div>
      </div>
      <Link href={feature.href} className="inline-flex h-11 w-fit items-center gap-1.5 rounded-md bg-brand px-5 text-[15px] font-medium text-on-brand transition-colors hover:bg-brand-strong">
        Open {feature.name} <Icon name="chevron" className="size-4" />
      </Link>
    </>
  );
}

function PrevNext({ index }) {
  const prev = DOC_PAGES[index - 1];
  const next = DOC_PAGES[index + 1];
  const card = (p, label, align) => (
    <Link href={docHref(p.slug)} className={`group flex flex-col rounded-xl border border-[var(--landing-line)] bg-surface p-4 transition-colors hover:border-brand ${align}`}>
      <span className="text-[12px] text-[var(--landing-slate)]">{label}</span>
      <span className="mt-0.5 font-medium text-[var(--landing-ink)] transition-colors group-hover:text-brand">{p.title}</span>
    </Link>
  );
  return (
    <nav aria-label="Previous and next" className="mt-12 grid gap-3 border-t border-[var(--landing-line)] pt-8 sm:grid-cols-2">
      {prev ? card(prev, "Previous", "") : <span className="hidden sm:block" />}
      {next && card(next, "Next", "sm:items-end sm:text-right")}
    </nav>
  );
}

// One Docs page: a feature and how it works, or a guide such as the risk score.
export default async function DocPage({ params }) {
  const { slug } = await params;
  const index = DOC_PAGES.findIndex((p) => p.slug === slug);
  if (index === -1) notFound();
  const page = DOC_PAGES[index];
  const feature = page.feature ? FEATURES.find((f) => f.slug === slug) : null;
  const Body = DOC_CONTENT[slug];

  return (
    <article>
      <p className="text-[13px] text-[var(--landing-slate)]">
        <Link href="/docs" className="transition-colors hover:text-brand">
          Docs
        </Link>
        <span aria-hidden="true" className="px-1.5">/</span>
        {page.group}
      </p>
      <div className="mt-3 flex items-center gap-3">
        {feature && <Icon name={feature.icon} className="size-7 shrink-0 text-brand" />}
        <h1 className="font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--landing-ink)] sm:text-[40px]">{page.title}</h1>
      </div>
      <p className="mt-3 max-w-[640px] text-[17px] leading-relaxed text-[var(--landing-slate)]">{page.summary}</p>

      <div className="mt-8 max-w-[720px] space-y-4 text-[15px] leading-relaxed text-[var(--landing-slate)]">{feature ? <FeatureBody feature={feature} /> : <Body />}</div>

      <PrevNext index={index} />
    </article>
  );
}
