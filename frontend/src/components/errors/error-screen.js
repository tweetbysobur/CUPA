import Link from "next/link";

const PRIMARY = "inline-flex min-h-9 items-center rounded-md bg-accent px-3 text-sm font-medium text-on-brand transition-colors hover:bg-brand-strong";
const SECONDARY = "inline-flex min-h-9 items-center rounded-md border border-border bg-surface-2 px-3 text-sm text-fg transition-colors hover:bg-surface-3";

// One card for every page-level error: the CUPA mark, what happened, and the ways out.
// `page` fills the screen (not found, a crash outside the app shell); without it the card
// sits inside the app shell's main area.
export function ErrorScreen({ title, children, actions, reference, footer, page = false }) {
  return (
    <div className={page ? "flex min-h-dvh items-center justify-center bg-bg px-5 py-10" : "flex min-h-[60vh] items-center justify-center py-10"}>
      <div className="w-full max-w-md rounded-3xl border border-border bg-surface px-8 py-10 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
        <img src="/brand/cupa-mark.svg" alt="" width={48} height={48} className="mx-auto size-12" />
        <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight text-fg">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-fg-2">{children}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div>
        {footer && <p className="mt-6 text-xs leading-relaxed text-fg-3">{footer}</p>}
        {reference && <p className="mt-6 font-mono text-xs text-fg-3">Error reference {reference}</p>}
      </div>
    </div>
  );
}

export function ErrorLink({ href, primary = false, children }) {
  return (
    <Link href={href} className={primary ? PRIMARY : SECONDARY}>
      {children}
    </Link>
  );
}

export function ErrorButton({ onClick, primary = false, children }) {
  return (
    <button type="button" onClick={onClick} className={primary ? PRIMARY : SECONDARY}>
      {children}
    </button>
  );
}
