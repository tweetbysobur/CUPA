import { Investigator } from "@/components/investigator/investigator";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "AI Security Investigator · CUPA" };

export default function InvestigatorPage() {
  return (
    <>
      <PageHeader title="AI Security Investigator" description="Ask a security question about your wallets, a token, a contract or a transaction. Deterministic checks produce the evidence. A model, when one is configured, explains it." />
      <Investigator />
    </>
  );
}
