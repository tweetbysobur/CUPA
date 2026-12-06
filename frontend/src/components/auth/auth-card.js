export function AuthCard({ title, description, children, footer }) {
  return (
    <>
      <div className="rounded-lg border border-border bg-surface p-6 sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight text-fg">{title}</h1>
        {description && <p className="mt-1.5 text-sm text-fg-2">{description}</p>}
        <div className="mt-6">{children}</div>
      </div>
      {footer && <p className="mt-6 text-center text-sm text-fg-2">{footer}</p>}
    </>
  );
}

export const linkClass = "rounded text-fg underline decoration-border underline-offset-4 hover:decoration-fg";
