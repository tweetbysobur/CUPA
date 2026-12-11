// The opening of a public page and its side index, shared by Features and Docs.
export function PageIntro({ title, children }) {
  return (
    <section className="landing-wash border-b border-[var(--landing-line)] px-4 pb-14 pt-12 sm:px-6 sm:pb-20 sm:pt-20">
      <div className="mx-auto max-w-[1200px]">
        <h1 className="lp-rise font-display text-[40px] font-semibold leading-[1.05] tracking-[-0.035em] text-[var(--landing-ink)] sm:text-[60px]">{title}</h1>
        <p className="lp-rise mt-5 max-w-[620px] text-[16px] leading-relaxed text-[var(--landing-slate)] sm:text-[17px]" style={{ animationDelay: "90ms" }}>
          {children}
        </p>
      </div>
    </section>
  );
}

// Anchor links down the side on wide screens. Hidden on phones, where the sections simply follow.
export function SideIndex({ label, items }) {
  return (
    <nav aria-label={label} className="hidden lg:block">
      <ul className="sticky top-8 space-y-1 border-l border-[var(--landing-line)]">
        {items.map((i) => (
          <li key={i.id}>
            <a href={`#${i.id}`} className="-ml-px block border-l border-transparent py-1.5 pl-4 text-[14px] text-[var(--landing-slate)] transition-colors hover:border-brand hover:text-brand">
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
