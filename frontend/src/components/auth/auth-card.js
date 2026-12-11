export function AuthCard({ title, description, children, footer }) {
  return (
    <>
      <div className="text-center">
        <h1 className="font-display text-[28px] font-semibold tracking-tight text-fg">{title}</h1>
        {description && <p className="mt-2 text-sm text-fg-2">{description}</p>}
      </div>
      {children && <div className="mt-8">{children}</div>}
      {footer && <p className="mt-8 text-center text-sm text-fg-2">{footer}</p>}
    </>
  );
}

export const linkClass = "rounded font-medium text-fg underline decoration-border underline-offset-4 hover:decoration-fg";
