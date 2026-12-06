import Link from "next/link";
import { CONTACT_EMAIL, LEGAL_UPDATED } from "@/lib/legal";

export function LegalPage({ title, intro, sections, children }) {
  return (
    <article>
      <header className="border-b border-border pb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-fg">{title}</h1>
        <p className="mt-2 text-sm text-fg-3">Last updated {LEGAL_UPDATED}</p>
        <p className="mt-6 text-base leading-7 text-fg-2">{intro}</p>
      </header>

      <nav aria-label="On this page" className="mt-8 rounded-lg border border-border bg-surface p-5">
        <p className="text-sm font-medium text-fg">Contents</p>
        <ol className="mt-3 grid gap-x-8 gap-y-1.5 text-sm text-fg-2 sm:grid-cols-2">
          {sections.map((s, i) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="rounded hover:text-fg">
                {i + 1}. {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-10 space-y-10">
        {sections.map((s, i) => (
          <section key={s.id} id={s.id} className="scroll-mt-8">
            <h2 className="text-lg font-semibold tracking-tight text-fg">
              {i + 1}. {s.title}
            </h2>
            <div className="mt-3 space-y-3 text-sm leading-7 text-fg-2">{s.body}</div>
          </section>
        ))}
        {children}
      </div>
    </article>
  );
}

export function List({ items }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-fg-3">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

export function ContactLine() {
  return CONTACT_EMAIL ? (
    <p>
      Write to us at{" "}
      <a href={`mailto:${CONTACT_EMAIL}`} className="rounded text-fg underline decoration-border underline-offset-4 hover:decoration-fg">
        {CONTACT_EMAIL}
      </a>
      .
    </p>
  ) : (
    <p>A contact address has not been published yet.</p>
  );
}

export function LegalFooter() {
  return (
    <footer className="mt-16 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6 text-sm text-fg-3">
      <span>CUPA</span>
      <nav aria-label="Legal" className="flex gap-5">
        <Link href="/privacy" className="rounded hover:text-fg">
          Privacy Policy
        </Link>
        <Link href="/terms" className="rounded hover:text-fg">
          Terms of Service
        </Link>
      </nav>
    </footer>
  );
}
