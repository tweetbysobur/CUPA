import { Suspense } from "react";
import { SafeTrade } from "@/components/safe-trade/safe-trade";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Safe Trade · CUPA" };

export default function SafeTradePage() {
  return (
    <>
      <PageHeader title="Safe Trade Engine" description="Check a transaction before you sign it. CUPA decodes it and checks the addresses involved." />
      <Suspense>
        <SafeTrade />
      </Suspense>
    </>
  );
}
