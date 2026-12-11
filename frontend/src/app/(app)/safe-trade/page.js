import { Suspense } from "react";
import { SafeTrade } from "@/components/safe-trade/safe-trade";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Safe Trade · CUPA" };

export default function SafeTradePage() {
  return (
    <>
      <PageHeader title="Safe Trade Engine" description="Check a transaction before you sign it. CUPA decodes a Solana transaction or an EVM call and checks what it can. Nothing is simulated." />
      <Suspense>
        <SafeTrade />
      </Suspense>
    </>
  );
}
