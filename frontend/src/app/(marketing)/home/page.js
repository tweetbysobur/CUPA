import { Faq } from "@/components/landing/faq";
import { FeaturesGrid } from "@/components/landing/features-grid";
import { Hero } from "@/components/landing/hero";
import { HowItWorks } from "@/components/landing/how-it-works";
import { Networks } from "@/components/landing/networks";
import { Safety } from "@/components/landing/safety";
import { ScanSection } from "@/components/landing/scan-section";

// The landing page. Signed-out visitors see it at "/" (the proxy rewrites "/" here when there is no session
// cookie); signed-in visitors get the Overview at "/".
export const metadata = {
  title: "CUPA: know what your wallet is exposed to",
  description: "CUPA scores your wallet's risk, flags risky token approvals and checks a transaction before you sign it. It never holds your keys or signs for you.",
};

export default function LandingPage() {
  return (
    <>
      <Hero />
      <Networks />
      <ScanSection />
      <HowItWorks />
      <FeaturesGrid />
      <Safety />
      <Faq />
    </>
  );
}
