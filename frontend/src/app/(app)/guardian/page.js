import { Suspense } from "react";
import { ApprovalGuardian } from "@/components/guardian/approval-guardian";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Approval Guardian · CUPA" };

export default function GuardianPage() {
  return (
    <>
      <PageHeader title="Approval Guardian" description="ERC-20 approvals and Solana token account delegates your wallets have granted, read on-chain. Revoke one by approving the transaction in your own wallet." />
      <Suspense>
        <ApprovalGuardian />
      </Suspense>
    </>
  );
}
