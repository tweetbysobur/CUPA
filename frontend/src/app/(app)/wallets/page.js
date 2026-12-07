import { Suspense } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { WalletList } from "@/components/wallets/wallet-list";

export const metadata = { title: "Wallet Intelligence · CUPA" };

export default function WalletsPage() {
  return (
    <>
      <PageHeader title="Wallet Intelligence" description="Balances, token transfers and DEX trades for public addresses you watch." />
      <Suspense>
        <WalletList />
      </Suspense>
    </>
  );
}
