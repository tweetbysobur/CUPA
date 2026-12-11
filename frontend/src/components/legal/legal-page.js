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

// A plain facts table: what is shared, with whom, and when. Stacks into labelled rows on phones.
export function DataTable({ caption, columns, rows }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="hidden bg-surface sm:table-header-group">
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col" className="border-b border-border px-4 py-2.5 font-medium text-fg">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="block border-b border-border last:border-b-0 sm:table-row">
              {r.map((cell, j) => (
                <td key={j} className="block px-4 py-1.5 align-top leading-6 text-fg-2 first:pt-3 last:pb-3 sm:table-cell sm:py-3 sm:first:text-fg">
                  <span className="block text-xs font-medium text-fg-3 sm:hidden">{columns[j]}</span>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
