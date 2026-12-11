// A titled card on a feature page, in the same card pattern as the Overview. `action` sits at the top right.
export function Panel({ id, title, description, action, className = "", children }) {
  const headingId = `${id}-heading`;
  return (
    <section aria-labelledby={headingId} className={`min-w-0 rounded-2xl border border-border bg-surface ${className}`}>
      <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-4">
        <div className="min-w-0">
          <h2 id={headingId} className="text-[15px] font-semibold text-fg">{title}</h2>
          {description && <p className="mt-1 text-[13px] text-fg-3">{description}</p>}
        </div>
        {action}
      </div>
      <div className="border-t border-border-soft px-5 py-4">{children}</div>
    </section>
  );
}
