import { Suspense } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { WalletDetail } from "@/components/wallets/wallet-detail";

export const metadata = { title: "Wallet · CUPA" };

export default function WalletPage() {
  return (
    <>
      <PageHeader title="Wallet Intelligence" />
      <Suspense>
        <WalletDetail />
      </Suspense>
    </>
  );
}
