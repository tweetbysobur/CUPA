export function PageHeader({ title, description }) {
  return (
    <header className="mb-8">
      <h1 className="text-[26px] font-semibold tracking-tight text-fg">{title}</h1>
      {description && <p className="mt-1 text-sm text-fg-2">{description}</p>}
    </header>
  );
}
