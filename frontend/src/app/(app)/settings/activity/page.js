import { Suspense } from "react";
import { AuditHistory } from "@/components/audit/audit-history";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Account activity · CUPA" };

export default function ActivityPage() {
  return (
    <>
      <PageHeader title="Account activity" description="What happened on your account, and when." />
      <Suspense>
        <AuditHistory />
      </Suspense>
    </>
  );
}
