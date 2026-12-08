import { Suspense } from "react";
import { ActionHistory } from "@/components/guardian/action-history";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Wallet Guardian · CUPA" };

export default function ActionsPage() {
  return (
    <>
      <PageHeader title="Wallet Guardian" description="Protective actions you approved, and what CUPA verified on-chain afterwards." />
      <Suspense>
        <ActionHistory />
      </Suspense>
    </>
  );
}
