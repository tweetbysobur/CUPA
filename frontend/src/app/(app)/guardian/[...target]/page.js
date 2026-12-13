import { Suspense } from "react";
import { ApprovalGuardian } from "@/components/guardian/approval-guardian";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Approval Guardian · CUPA" };

// Approval Guardian opened from an alert: /guardian/<wallet>[/<network>/<token>[/<spender>]].
// The component reads the segments and opens on that wallet and approval.
export default function GuardianTargetPage() {
  return (
    <>
      <PageHeader title="Approval Guardian" description="ERC-20 approvals and Solana token account delegates your wallets have granted, read on-chain. Revoke one by approving the transaction in your own wallet." />
      <Suspense>
        <ApprovalGuardian />
      </Suspense>
    </>
  );
}
