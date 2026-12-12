"use client";

import Link from "next/link";

// The top of every check result: a plain verdict, what it means, the counts, and what to do next.
// Matches the free scan's verdict on the landing page: a dot and a short line, then counts in cells.
const DOT = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  unavailable: "bg-unavailable",
};

export function ResultSummary({ summary, change, aside, onAction, actionLabel = "Check again", testId }) {
  const { tone, title, meaning, steps = [], counts = [] } = summary;
  return (
    <div className="space-y-4" data-testid={testId}>
      {change && (
        <p role="status" aria-live="polite" className="rounded-xl bg-brand-soft px-3 py-2 text-[13px] font-medium text-brand-strong">
          {change}
        </p>
      )}
      <div className="space-y-1.5">
        <p className="flex items-center gap-2.5 font-display text-[20px] font-semibold leading-tight tracking-[-0.01em] text-fg">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${DOT[tone] ?? DOT.unavailable}`} />
          {title}
        </p>
        <p className="text-[14px] leading-relaxed text-fg-2">{meaning}</p>
        {aside && <p className="text-[13px] text-fg-3">{aside}</p>}
      </div>
      {counts.length > 0 && (
        <dl className={`grid gap-2 ${counts.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
          {counts.map((c) => (
            <div key={c.label} className="rounded-xl border border-border px-3 py-2.5">
              <dt className="text-[12px] text-fg-3">{c.label}</dt>
              <dd className="num mt-0.5 text-[20px] font-semibold text-fg">{c.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {steps.length > 0 && (
        <div>
          <h3 className="text-[13px] font-semibold text-fg">What to do next</h3>
          <ol className="mt-2 space-y-2">
            {steps.map((s, i) => (
              <li key={s.key} className="flex gap-3 text-[14px] text-fg-2">
                <span className="num mt-px flex size-5 shrink-0 items-center justify-center rounded-full border border-border text-[11px] font-semibold text-fg-3">{i + 1}</span>
                <span className="min-w-0">
                  {s.text}
                  {s.href && (
                    <>
                      {" "}
                      {s.href.startsWith("#") ? (
                        <a href={s.href} className="font-medium text-brand-strong underline-offset-4 hover:underline">{s.action}</a>
                      ) : (
                        <Link href={s.href} className="font-medium text-brand-strong underline-offset-4 hover:underline">{s.action}</Link>
                      )}
                    </>
                  )}
                  {s.action === "check" && onAction && (
                    <>
                      {" "}
                      <button type="button" onClick={onAction} className="font-medium text-brand-strong underline-offset-4 hover:underline">{actionLabel}</button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

// Technical detail sits under the verdict, closed by default.
export function ResultDetails({ label = "How CUPA got this result", children }) {
  return (
    <details className="group rounded-xl border border-border-soft">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-[13px] font-medium text-fg-2 [&::-webkit-details-marker]:hidden">
        {label}
        <span aria-hidden="true" className="text-fg-3 transition-transform group-open:rotate-90 motion-reduce:transition-none">›</span>
      </summary>
      <div className="space-y-4 border-t border-border-soft px-3 py-3">{children}</div>
    </details>
  );
}
