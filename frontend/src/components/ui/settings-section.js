// A settings block: the section's name and what it covers on the left, its rows in a card on the right.
// On phones the label sits above the card.
export function SettingsSection({ id, title, description, children }) {
  const headingId = `${id}-heading`;
  return (
    <section aria-labelledby={headingId} className="grid gap-3 py-6 first:pt-0 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:gap-10">
      <div>
        <h2 id={headingId} className="font-display text-[17px] font-semibold tracking-tight text-fg">{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-fg-3">{description}</p>}
      </div>
      <div className="min-w-0 divide-y divide-border-soft rounded-2xl border border-border bg-surface">{children}</div>
    </section>
  );
}

// One row in a settings card: a label with an optional hint, and the value or control on the right.
export function SettingsRow({ label, hint, children }) {
  return (
    <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-medium text-fg">{label}</p>
        {hint && <p className="mt-0.5 text-[13px] leading-relaxed text-fg-3">{hint}</p>}
      </div>
      <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-3 text-sm sm:justify-end">{children}</div>
    </div>
  );
}
