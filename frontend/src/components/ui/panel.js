// A titled section of a page. `action` sits at the top right (for example a refresh button).
export function Panel({ id, title, description, action, className = "", children }) {
  const headingId = `${id}-heading`;
  return (
    <section aria-labelledby={headingId} className={`min-w-0 rounded-xl border border-border bg-surface ${className}`}>
      <div className="flex items-start justify-between gap-4 border-b border-border-soft px-5 py-4">
        <div className="min-w-0">
          <h2 id={headingId} className="text-[15px] font-medium text-fg">{title}</h2>
          {description && <p className="mt-1 text-sm text-fg-2">{description}</p>}
        </div>
        {action}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}
