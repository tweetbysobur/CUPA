import { Hero } from "@/components/landing/hero";
import { Networks } from "@/components/landing/networks";
import { SiteHeader } from "@/components/landing/site-header";
import "./landing.css";

// The landing page. Signed-out visitors see it at "/" (the proxy rewrites "/" here when there is no session
// cookie); signed-in visitors get the Overview at "/". More sections follow down to the footer.
export const metadata = {
  title: "CUPA: know what your wallet is exposed to",
  description: "CUPA scores your wallet's risk, flags risky token approvals and checks a transaction before you sign it. It never holds your keys or signs for you.",
};

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader />
      <main id="main">
        <Hero />
        <Networks />
      </main>
    </div>
  );
}
