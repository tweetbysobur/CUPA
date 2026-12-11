import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import "./landing.css";

// Shared frame for the public pages: landing, Features and Docs.
export default function MarketingLayout({ children }) {
  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
    </div>
  );
}
