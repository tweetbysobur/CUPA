import { Suspense } from "react";
import { ThreatCentre } from "@/components/threats/threat-centre";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Threat Centre · CUPA" };

export default function ThreatsPage() {
  return (
    <>
      <PageHeader title="Threat Centre" description="Findings and potential risks across your wallets, from CUPA's deterministic checks." />
      <Suspense>
        <ThreatCentre />
      </Suspense>
    </>
  );
}
