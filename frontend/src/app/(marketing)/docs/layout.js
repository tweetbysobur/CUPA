import { DocsNav } from "@/components/docs/docs-nav";

// Every Docs page shares the menu: down the side on wide screens, a drop-down menu on phones.
export default function DocsLayout({ children }) {
  return (
    <div className="landing-band border-t border-[var(--landing-line)]">
      <div className="mx-auto grid max-w-[1200px] gap-6 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-14 lg:py-16">
        <DocsNav />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
