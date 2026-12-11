// The top card of a feature page: the brand field with the ring from the CUPA mark, like the sign-in panel.
export function PageHeader({ title, description }) {
  return (
    <header className="hero-field relative isolate mb-5 overflow-hidden rounded-2xl px-5 py-5 text-on-brand sm:px-6">
      <svg viewBox="0 0 200 200" aria-hidden="true" className="pointer-events-none absolute -right-14 -top-24 -z-10 size-64 opacity-45">
        <defs>
          <linearGradient id="page-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0AD5FD" />
            <stop offset="1" stopColor="#9472FF" />
          </linearGradient>
        </defs>
        <circle cx="100" cy="100" r="72" fill="none" stroke="url(#page-ring)" strokeWidth="26" />
      </svg>
      <h1 className="text-[24px] font-semibold tracking-tight">{title}</h1>
      {description && <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-on-brand/90">{description}</p>}
    </header>
  );
}
